import { ALL_FORMATS, Input, UrlSource, VideoSample, VideoSampleSink } from 'mediabunny'
import {
  DanmakuTimelineIndex,
  type ActiveDanmakuDrawState,
  type DanmakuSpriteSpec,
} from '../render/danmakuRenderer'
import {
  buildDomSpriteKey,
  Canvas2dDomCompositor,
  hasNonZeroYRotate,
  type DirectDomLayerItem,
  type DomAtlasBatchResult,
} from './domCanvasRenderer'
import type { DirectEncoderSink, DirectExportStartPayload } from './directExportSession'

export type DirectDomExportHooks = {
  encoderSink: DirectEncoderSink
  requestDomAtlas: (
    items: Array<{ key: string; spec: DanmakuSpriteSpec }>
  ) => Promise<DomAtlasBatchResult>
  requestDomLayer: (items: DirectDomLayerItem[]) => Promise<ImageBitmap>
  onFallback: (reason: string) => void
  onProgress: (phase: 'rendering' | 'finalizing', completedFrames: number, totalFrames: number) => void
  isAborted: () => boolean
}

function collectUniqueDomSpritesInRange(
  timeline: DanmakuTimelineIndex,
  startTimeMs: number,
  endTimeMs: number,
  excludeDomKeys: Set<string>
): Array<{ key: string; spec: DanmakuSpriteSpec }> {
  const result: Array<{ key: string; spec: DanmakuSpriteSpec }> = []
  const entries = timeline.entries
  if (
    entries.length === 0 ||
    !Number.isFinite(startTimeMs) ||
    !Number.isFinite(endTimeMs) ||
    endTimeMs < startTimeMs
  ) {
    return result
  }

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]
    if (entry.startTime > endTimeMs) {
      break
    }
    if (entry.endTime < startTimeMs || entry.spriteSpec.size <= 0 || !entry.spriteSpec.text) {
      continue
    }
    if (hasNonZeroYRotate(entry)) {
      continue
    }
    const domKey = buildDomSpriteKey(entry.spriteSpec)
    if (excludeDomKeys.has(domKey)) {
      continue
    }
    excludeDomKeys.add(domKey)
    result.push({ key: domKey, spec: entry.spriteSpec })
  }
  return result
}

/**
 * Runs the non-WebGL direct DOM-Atlas Canvas2D + WebCodecs export pipeline inside the worker.
 * Uses real Blink DOM SVG `<foreignObject>` atlases built on the main thread (zero WebGL,
 * zero render window, zero CapturePreview, zero PNG encode/decode, zero `<video>` seek).
 */
export async function runDirectDomCanvasExportSession(
  payload: DirectExportStartPayload,
  hooks: DirectDomExportHooks
): Promise<'completed' | 'aborted' | 'fallback'> {
  if (typeof OffscreenCanvas === 'undefined' || typeof VideoFrame === 'undefined') {
    hooks.onFallback('offscreen-canvas-or-videoframe-unavailable')
    return 'fallback'
  }

  if (
    !Number.isInteger(payload.width) ||
    !Number.isInteger(payload.height) ||
    payload.width < 16 ||
    payload.width > 7680 ||
    payload.height < 16 ||
    payload.height > 4320 ||
    payload.width % 2 !== 0 ||
    payload.height % 2 !== 0 ||
    !Number.isFinite(payload.screenWidth) ||
    !Number.isFinite(payload.screenHeight) ||
    payload.screenWidth <= 0 ||
    payload.screenHeight <= 0 ||
    !Number.isFinite(payload.fps) ||
    payload.fps <= 0 ||
    payload.fps > 120 ||
    !Number.isFinite(payload.startMs) ||
    !Number.isFinite(payload.endMs) ||
    payload.startMs < 0 ||
    payload.endMs <= payload.startMs
  ) {
    hooks.onFallback('invalid-export-parameters')
    return 'fallback'
  }

  const canvas = new OffscreenCanvas(payload.width, payload.height)
  let compositor: Canvas2dDomCompositor
  try {
    compositor = new Canvas2dDomCompositor(
      canvas,
      payload.width,
      payload.height,
      payload.screenWidth,
      payload.screenHeight
    )
  } catch (error) {
    canvas.width = 0
    canvas.height = 0
    hooks.onFallback(error instanceof Error ? error.message : 'worker-canvas2d-unavailable')
    return 'fallback'
  }

  let mediaInput: Input | null = null
  let sampleIterator: AsyncIterator<VideoSample, void, unknown> | null = null
  let currentSample: VideoSample | null = null
  let nextSample: VideoSample | null = null
  let videoDurationSec = Number.isFinite(payload.mediaDuration) ? Math.max(0, payload.mediaDuration) : 0
  let pendingAtlasBatch: {
    endFrame: number
    promise: Promise<DomAtlasBatchResult>
  } | null = null

  const closeBatchBitmaps = (batch: DomAtlasBatchResult) => {
    for (let i = 0; i < batch.pages.length; i += 1) {
      batch.pages[i].bitmap.close()
    }
  }

  try {
    compositor.renderFrame(null, [])
    try {
      await hooks.encoderSink.probeCanvas(canvas)
    } catch (error) {
      hooks.onFallback(error instanceof Error ? error.message : 'direct-dom-encoder-probe-failed')
      return 'fallback'
    }

    if (hooks.isAborted()) {
      return 'aborted'
    }

    if (payload.mediaUrl) {
      try {
        mediaInput = new Input({
          source: new UrlSource(payload.mediaUrl),
          formats: ALL_FORMATS,
        })
        const videoTrack = await mediaInput.getPrimaryVideoTrack()
        if (videoTrack) {
          if (!(await videoTrack.canDecode())) {
            hooks.onFallback('video-track-undecodable')
            return 'fallback'
          }
          const trackDuration =
            (await videoTrack.computeDuration()) || (await videoTrack.getDurationFromMetadata())
          if (typeof trackDuration === 'number' && Number.isFinite(trackDuration) && trackDuration > 0) {
            videoDurationSec = trackDuration
          }

          const sink = new VideoSampleSink(videoTrack)
          const startSec = Math.max(0, payload.startMs / 1000)
          const queryStartSec =
            videoDurationSec > 0
              ? Math.max(0, Math.min(startSec, Math.max(0, videoDurationSec - 0.1)))
              : startSec
          sampleIterator = sink.samples(queryStartSec, Infinity)[Symbol.asyncIterator]()
          const firstResult = await sampleIterator.next()
          if (firstResult.done && videoDurationSec > 0) {
            hooks.onFallback('video-sample-stream-empty')
            return 'fallback'
          }
          nextSample = firstResult.done ? null : firstResult.value
        }
      } catch (error) {
        hooks.onFallback(error instanceof Error ? error.message : 'direct-dom-media-probe-failed')
        return 'fallback'
      }
    }

    if (hooks.isAborted()) {
      return 'aborted'
    }

    // All probes passed cleanly — open output file & start muxer now
    await hooks.encoderSink.startMuxer(canvas)

    const timeline = new DanmakuTimelineIndex(payload.danmakus)
    const durationMs = Math.max(1, payload.endMs - payload.startMs)
    const frameDurationMs = 1000 / payload.fps
    const totalFrames = Math.max(1, Math.ceil((durationMs * payload.fps) / 1000))
    const lookaheadFrames = Math.max(30, Math.min(120, Math.round(payload.fps * 2)))
    const progressStep = Math.max(1, Math.round(payload.fps / 20))

    const requestedInWindow = new Set<string>()
    const activeDrawBuffer: ActiveDanmakuDrawState[] = []
    const activeDomKeys = new Set<string>()
    let uploadedThroughFrame = 0

    const evaluateActiveAt = (timeMs: number) => {
      timeline.evaluateAt(timeMs, activeDrawBuffer)
      activeDomKeys.clear()
      for (let i = 0; i < activeDrawBuffer.length; i += 1) {
        activeDomKeys.add(compositor.getDomKey(activeDrawBuffer[i].entry))
      }
    }

    const launchAtlasBatch = (
      fromFrame: number,
      toFrameExclusive: number
    ): { endFrame: number; promise: Promise<DomAtlasBatchResult> } | null => {
      if (fromFrame >= totalFrames) {
        return null
      }
      const clampedEndFrame = Math.min(totalFrames, toFrameExclusive)
      const rangeStartMs = payload.startMs + fromFrame * frameDurationMs
      const rangeEndMs = Math.min(
        payload.endMs,
        payload.startMs + Math.max(fromFrame, clampedEndFrame - 1) * frameDurationMs
      )

      const candidates = collectUniqueDomSpritesInRange(
        timeline,
        rangeStartMs,
        rangeEndMs,
        requestedInWindow
      )
      const needed = candidates.filter((item) => !compositor.hasSprite(item.key))
      if (needed.length === 0) {
        return { endFrame: clampedEndFrame, promise: Promise.resolve({ pages: [], entries: [] }) }
      }
      const promise = hooks.requestDomAtlas(needed)
      promise.catch(() => undefined)
      return { endFrame: clampedEndFrame, promise }
    }

    // Preload initial DOM atlas window
    const initialBatch = launchAtlasBatch(0, lookaheadFrames)
    if (initialBatch) {
      const batchResult = await initialBatch.promise
      if (hooks.isAborted()) {
        closeBatchBitmaps(batchResult)
        return 'aborted'
      }
      evaluateActiveAt(Math.max(payload.startMs, Math.min(payload.endMs - 0.001, payload.startMs)))
      compositor.uploadAtlasBatch(batchResult, activeDomKeys)
      uploadedThroughFrame = initialBatch.endFrame
    }
    if (uploadedThroughFrame < totalFrames) {
      pendingAtlasBatch = launchAtlasBatch(
        uploadedThroughFrame,
        uploadedThroughFrame + lookaheadFrames
      )
    }

    for (let index = 0; index < totalFrames; index += 1) {
      if (hooks.isAborted()) {
        return 'aborted'
      }

      const frameOffsetMs = index * frameDurationMs
      const frameDuration = Math.max(
        0.001,
        Math.min(frameDurationMs, Math.max(0, payload.endMs - payload.startMs - frameOffsetMs))
      )
      const projectTimeMs = Math.max(
        payload.startMs,
        Math.min(payload.endMs - 0.001, payload.startMs + frameOffsetMs)
      )

      evaluateActiveAt(projectTimeMs)

      if (index >= uploadedThroughFrame) {
        if (pendingAtlasBatch) {
          const batchResult = await pendingAtlasBatch.promise
          const finishedEndFrame = pendingAtlasBatch.endFrame
          pendingAtlasBatch = null
          if (hooks.isAborted()) {
            closeBatchBitmaps(batchResult)
            return 'aborted'
          }
          compositor.uploadAtlasBatch(batchResult, activeDomKeys)
          uploadedThroughFrame = finishedEndFrame
        }
        if (uploadedThroughFrame < totalFrames) {
          pendingAtlasBatch = launchAtlasBatch(
            uploadedThroughFrame,
            uploadedThroughFrame + lookaheadFrames
          )
        }
      }

      if (sampleIterator) {
        const targetVideoSec =
          videoDurationSec > 0
            ? Math.max(0, Math.min(projectTimeMs / 1000, videoDurationSec))
            : Math.max(0, projectTimeMs / 1000)

        while (nextSample !== null && nextSample.timestamp <= targetVideoSec + 1e-4) {
          currentSample?.close()
          currentSample = nextSample
          const iter = await sampleIterator.next()
          nextSample = iter.done ? null : iter.value
          if (hooks.isAborted()) {
            return 'aborted'
          }
        }
      }

      const activeVideoSample = currentSample ?? nextSample

      // Fast path: if video sample and active danmaku states are completely unchanged, skip all
      // sprite/3D lookups and canvas redraws and re-encode the already-rendered OffscreenCanvas!
      if (!compositor.isFrameUnchanged(activeVideoSample, activeDrawBuffer)) {
        // Guard against LRU eviction in massive multi-hundred-megabyte sprite projects
        let missing2d = compositor.findMissing2dSprites(activeDrawBuffer)
        if (missing2d.length > 0 && pendingAtlasBatch) {
          const batchResult = await pendingAtlasBatch.promise
          const finishedEndFrame = pendingAtlasBatch.endFrame
          pendingAtlasBatch = null
          if (hooks.isAborted()) {
            closeBatchBitmaps(batchResult)
            return 'aborted'
          }
          compositor.uploadAtlasBatch(batchResult, activeDomKeys)
          uploadedThroughFrame = finishedEndFrame
          missing2d = compositor.findMissing2dSprites(activeDrawBuffer)
        }
        if (missing2d.length > 0) {
          const batchResult = await hooks.requestDomAtlas(missing2d)
          if (hooks.isAborted()) {
            closeBatchBitmaps(batchResult)
            return 'aborted'
          }
          compositor.uploadAtlasBatch(batchResult, activeDomKeys)
        }

        const plan = compositor.buildFramePlan(activeDrawBuffer)
        if (plan.missing3dLayers.length > 0) {
          const protectedSigs = new Set<string>()
          for (let i = 0; i < plan.segments.length; i += 1) {
            const seg = plan.segments[i]
            if (seg.kind === 'layer3d') protectedSigs.add(seg.signature)
          }
          for (let i = 0; i < plan.missing3dLayers.length; i += 1) {
            const req = plan.missing3dLayers[i]
            const bitmap = await hooks.requestDomLayer(req.items)
            if (hooks.isAborted()) {
              bitmap.close()
              return 'aborted'
            }
            compositor.upload3dLayer(req.signature, bitmap, protectedSigs)
          }
        }

        compositor.renderFrame(activeVideoSample, activeDrawBuffer, plan)
      }

      if (hooks.isAborted()) {
        return 'aborted'
      }

      await hooks.encoderSink.encodeCanvasFrame(canvas, index, frameOffsetMs, frameDuration)

      if (index === 0 || (index + 1) % progressStep === 0 || index === totalFrames - 1) {
        hooks.onProgress('rendering', index + 1, totalFrames)
      }
    }

    if (hooks.isAborted()) {
      return 'aborted'
    }

    hooks.onProgress('finalizing', totalFrames, totalFrames)
    await hooks.encoderSink.finish()
    return 'completed'
  } finally {
    if (pendingAtlasBatch) {
      await pendingAtlasBatch.promise.then(closeBatchBitmaps).catch(() => undefined)
    }
    currentSample?.close()
    nextSample?.close()
    try {
      await sampleIterator?.return?.()
    } catch {
      // ignore iterator close error
    }
    try {
      mediaInput?.dispose()
    } catch {
      // ignore input dispose error
    }
    compositor.dispose()
    canvas.width = 0
    canvas.height = 0
  }
}
