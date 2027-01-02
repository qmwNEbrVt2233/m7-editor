import { ALL_FORMATS, Input, UrlSource, VideoSample, VideoSampleSink } from 'mediabunny'
import {
  cancelFfmpegVideoExport,
  cancelVideoExportFile,
  finishFfmpegVideoExport,
  finishVideoExportFile,
  repeatFfmpegVideoFrame,
  startFfmpegVideoExport,
  startVideoExportFile,
  writeFfmpegVideoFrame,
  writeVideoExportChunk,
} from '@/platform/tauriBackend'
import {
  clonePlainDanmakus,
  DanmakuTimelineIndex,
  type ActiveDanmakuDrawState,
  type DanmakuSpriteSpec,
} from '../render/danmakuRenderer'
import {
  buildDomSpriteKey,
  Canvas2dDomCompositor,
  DomSpriteAtlasBuilder,
  hasNonZeroYRotate,
  probeDomSvgForeignObjectSupport,
  type DirectDomLayerItem,
  type DomAtlasBatchResult,
} from './domCanvasRenderer'
import type {
  DirectExportAttemptResult,
  DirectExportJob,
  DirectExportProgress,
  DirectFfmpegExportJob,
} from './directExportHost'
import type { DirectExportOutputSink } from './outputSink'
import { getExportContainerShortLabel } from './quality'

type WorkerIncomingDomEvent =
  | { type: 'direct-ready'; hasAudio: boolean }
  | { type: 'ready'; hasAudio: boolean }
  | { type: 'direct-fallback'; reason: string }
  | {
      type: 'request-dom-atlas'
      requestId: number
      items: Array<{ key: string; spec: DanmakuSpriteSpec }>
    }
  | {
      type: 'request-dom-layer'
      requestId: number
      items: DirectDomLayerItem[]
    }
  | {
      type: 'direct-progress'
      phase: 'rendering' | 'finalizing'
      completedFrames: number
      totalFrames: number
    }
  | { type: 'finalizing-stage'; stage: string }
  | { type: 'frame-added'; index: number }
  | { type: 'chunk'; position: number; data: ArrayBuffer }
  | { type: 'complete' }
  | { type: 'canceled' }
  | { type: 'error'; message: string }

const MAIN_THREAD_DOM_CANVAS_ELIGIBLE_FALLBACKS = new Set([
  'offscreen-canvas-or-videoframe-unavailable',
  'worker-canvas2d-unavailable',
  'webkit-videoframe-offscreen-unsupported',
])

const FFMPEG_REPEAT_FLUSH_INTERVAL = 120

function makeAbortError(): DOMException {
  return new DOMException('视频导出已取消', 'AbortError')
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

async function waitForDocumentFontsOnce(): Promise<void> {
  try {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      await document.fonts.ready
    }
  } catch {
    // Ignore font readiness failures and proceed with available system fonts
  }
}

function createTauriOutputSink(outputPath: string): DirectExportOutputSink {
  return {
    displayPath: outputPath,
    delivery: 'file',
    start: () => startVideoExportFile(outputPath),
    writeChunk: (position, bytes) => writeVideoExportChunk(outputPath, position, bytes),
    finish: (fileSize) => finishVideoExportFile(outputPath, fileSize),
    cancel: () => cancelVideoExportFile(outputPath),
  }
}

function createQueuedSinkWriter(
  sink: DirectExportOutputSink,
  onWriteError: (error: unknown) => void
) {
  let fileStarted = false
  let fileSize = 0
  let finished = false
  let writeChain: Promise<void> = Promise.resolve()

  return {
    get displayPath() {
      return sink.displayPath
    },
    get delivery() {
      return sink.delivery
    },
    get isFinished() {
      return finished
    },
    start() {
      fileStarted = true
      writeChain = writeChain.then(() => sink.start())
      writeChain.catch(onWriteError)
    },
    write(position: number, bytes: Uint8Array<ArrayBuffer>) {
      if (!Number.isFinite(position) || position < 0) {
        onWriteError(new Error('无效的写入偏移位置'))
        return
      }
      const safePos = Math.trunc(position)
      fileSize = Math.max(fileSize, safePos + bytes.byteLength)
      writeChain = writeChain.then(() => sink.writeChunk(safePos, bytes))
      writeChain.catch(onWriteError)
    },
    async finish() {
      await writeChain
      await sink.finish(fileSize)
      finished = true
    },
    async cleanup() {
      await writeChain.catch(() => undefined)
      if (fileStarted && !finished) {
        await sink.cancel().catch(() => undefined)
      }
    },
  }
}

function isValidDirectDimensions(job: {
  width: number
  height: number
  screenWidth: number
  screenHeight: number
  fps: number
  startMs: number
  endMs: number
}): boolean {
  return (
    Number.isInteger(job.width) &&
    Number.isInteger(job.height) &&
    job.width >= 16 &&
    job.width <= 7680 &&
    job.height >= 16 &&
    job.height <= 4320 &&
    job.width % 2 === 0 &&
    job.height % 2 === 0 &&
    Number.isFinite(job.screenWidth) &&
    Number.isFinite(job.screenHeight) &&
    job.screenWidth > 0 &&
    job.screenHeight > 0 &&
    Number.isFinite(job.fps) &&
    job.fps > 0 &&
    job.fps <= 120 &&
    Number.isFinite(job.startMs) &&
    Number.isFinite(job.endMs) &&
    job.startMs >= 0 &&
    job.endMs > job.startMs
  )
}

function collectUniqueDomSpritesInRange(
  timeline: DanmakuTimelineIndex,
  startTimeMs: number,
  endTimeMs: number,
  excludeDomKeys: Set<string>
): Array<{ key: string; spec: DanmakuSpriteSpec }> {
  const result: Array<{ key: string; spec: DanmakuSpriteSpec }> = []
  const entries = timeline.entries
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]
    if (entry.startTime > endTimeMs) break
    if (entry.endTime < startTimeMs || entry.spriteSpec.size <= 0 || !entry.spriteSpec.text) {
      continue
    }
    if (hasNonZeroYRotate(entry)) continue
    const domKey = buildDomSpriteKey(entry.spriteSpec)
    if (excludeDomKeys.has(domKey)) continue
    excludeDomKeys.add(domKey)
    result.push({ key: domKey, spec: entry.spriteSpec })
  }
  return result
}

async function runWorkerDirectDomExport(
  job: DirectExportJob,
  sink: DirectExportOutputSink,
  totalFrames: number,
  signal: AbortSignal,
  onProgress: (progress: DirectExportProgress) => void
): Promise<DirectExportAttemptResult> {
  if (signal.aborted) {
    throw makeAbortError()
  }

  const worker = new Worker(new URL('./videoEncoder.worker.ts', import.meta.url), { type: 'module' })
  const atlasBuilder = new DomSpriteAtlasBuilder(
    job.width,
    job.height,
    job.screenWidth,
    job.screenHeight
  )

  let notifyWriteError = (_error: unknown) => {}
  const writer = createQueuedSinkWriter(sink, (error) => notifyWriteError(error))
  let domTaskChain: Promise<void> = Promise.resolve()
  const abortController = new AbortController()
  let abortHandler: (() => void) | null = null

  try {
    return await new Promise<DirectExportAttemptResult>((resolve, reject) => {
      let settled = false
      const settleResolve = (value: DirectExportAttemptResult) => {
        if (settled) return
        settled = true
        resolve(value)
      }
      const settleReject = (err: unknown) => {
        if (settled) return
        settled = true
        reject(err)
      }
      notifyWriteError = settleReject

      abortHandler = () => {
        abortController.abort()
        worker.postMessage({ type: 'cancel' })
        settleReject(makeAbortError())
      }

      if (signal.aborted) {
        abortHandler()
        return
      }
      signal.addEventListener('abort', abortHandler, { once: true })

      worker.onerror = (event) => {
        settleReject(new Error(event.message || 'DOM 离屏导出工作线程异常'))
      }

      worker.onmessage = (event: MessageEvent<WorkerIncomingDomEvent>) => {
        const msg = event.data
        if (settled) return

        if (msg.type === 'direct-fallback') {
          settleResolve({ status: 'fallback', reason: msg.reason })
          return
        }

        if (msg.type === 'direct-ready') {
          writer.start()
          return
        }

        if (msg.type === 'chunk') {
          if (msg.data instanceof ArrayBuffer) {
            writer.write(msg.position ?? 0, new Uint8Array(msg.data))
          }
          return
        }

        if (msg.type === 'request-dom-atlas') {
          domTaskChain = domTaskChain
            .then(async () => {
              if (abortController.signal.aborted || settled) return
              const batch: DomAtlasBatchResult = await atlasBuilder.buildAtlasBatch(
                msg.items,
                abortController.signal
              )
              if (abortController.signal.aborted || settled) {
                for (let i = 0; i < batch.pages.length; i += 1) {
                  batch.pages[i].bitmap.close()
                }
                return
              }
              const transferList: Transferable[] = batch.pages.map((p) => p.bitmap)
              try {
                worker.postMessage(
                  { type: 'dom-atlas-response', requestId: msg.requestId, batch },
                  transferList
                )
              } catch (error) {
                for (let i = 0; i < batch.pages.length; i += 1) {
                  batch.pages[i].bitmap.close()
                }
                throw error
              }
            })
            .catch((error) => {
              if (!abortController.signal.aborted) {
                settleReject(error)
              }
            })
          return
        }

        if (msg.type === 'request-dom-layer') {
          domTaskChain = domTaskChain
            .then(async () => {
              if (abortController.signal.aborted || settled) return
              const bitmap = await atlasBuilder.renderDirectDomLayer(
                msg.items,
                abortController.signal
              )
              if (abortController.signal.aborted || settled) {
                bitmap.close()
                return
              }
              try {
                worker.postMessage(
                  { type: 'dom-layer-response', requestId: msg.requestId, bitmap },
                  [bitmap]
                )
              } catch (error) {
                bitmap.close()
                throw error
              }
            })
            .catch((error) => {
              if (!abortController.signal.aborted) {
                settleReject(error)
              }
            })
          return
        }

        if (msg.type === 'direct-progress') {
          const frameCount = Math.max(
            1,
            Number.isFinite(msg.totalFrames) && msg.totalFrames > 0 ? msg.totalFrames : totalFrames
          )
          if (msg.phase === 'finalizing') {
            onProgress({
              completedFrames: frameCount,
              totalFrames: frameCount,
              percent: 1,
              stage: 'finalizing',
              detail: `正在封装 ${getExportContainerShortLabel(job.container)}...`,
            })
          } else {
            const safeCompleted = Number.isFinite(msg.completedFrames)
              ? Math.max(0, Math.min(frameCount, msg.completedFrames))
              : 0
            onProgress({
              completedFrames: safeCompleted,
              totalFrames: frameCount,
              percent: Math.max(0, Math.min(1, safeCompleted / frameCount)),
              stage: 'rendering',
            })
          }
          return
        }

        if (msg.type === 'finalizing-stage') {
          onProgress({
            completedFrames: totalFrames,
            totalFrames,
            percent: 1,
            stage: 'finalizing',
            detail: msg.stage,
          })
          return
        }

        if (msg.type === 'complete') {
          writer
            .finish()
            .then(() => {
              settleResolve({
                status: 'completed',
                path: writer.displayPath,
                delivery: writer.delivery,
                totalFrames,
              })
            })
            .catch((error) => settleReject(error))
          return
        }

        if (msg.type === 'canceled') {
          settleReject(makeAbortError())
          return
        }

        if (msg.type === 'error') {
          settleReject(new Error(msg.message || 'DOM 离屏视频导出失败'))
        }
      }

      worker.postMessage({
        type: 'start-direct-dom',
        width: job.width,
        height: job.height,
        screenWidth: job.screenWidth,
        screenHeight: job.screenHeight,
        fps: job.fps,
        container: job.container,
        codec: job.codec,
        quality: job.quality,
        startMs: job.startMs,
        endMs: job.endMs,
        mediaDuration: job.mediaDuration,
        mediaUrl: job.mediaUrl,
        danmakus: job.danmakus,
      })
    })
  } finally {
    if (abortHandler) {
      signal.removeEventListener('abort', abortHandler)
    }
    abortController.abort()
    worker.terminate()
    atlasBuilder.dispose()
    await writer.cleanup()
  }
}

/**
 * Fallback used when the Web Worker cannot create a 2D OffscreenCanvas / VideoFrame
 * while the main-thread HTMLCanvasElement 2D + SVG foreignObject works untainted.
 */
async function runMainThreadDomCanvasDirectExport(
  job: DirectExportJob,
  sink: DirectExportOutputSink,
  totalFrames: number,
  signal: AbortSignal,
  onProgress: (progress: DirectExportProgress) => void
): Promise<DirectExportAttemptResult> {
  if (typeof document === 'undefined' || typeof VideoFrame === 'undefined') {
    return { status: 'fallback', reason: 'main-thread-canvas-unavailable' }
  }

  const canvas = document.createElement('canvas')
  canvas.width = job.width
  canvas.height = job.height

  let compositor: Canvas2dDomCompositor
  try {
    compositor = new Canvas2dDomCompositor(
      canvas,
      job.width,
      job.height,
      job.screenWidth,
      job.screenHeight
    )
  } catch (error) {
    canvas.width = 0
    canvas.height = 0
    return {
      status: 'fallback',
      reason: error instanceof Error ? error.message : 'main-thread-canvas2d-unavailable',
    }
  }

  const atlasBuilder = new DomSpriteAtlasBuilder(
    job.width,
    job.height,
    job.screenWidth,
    job.screenHeight
  )
  let mediaInput: Input | null = null
  let sampleIterator: AsyncIterator<VideoSample, void, unknown> | null = null
  let currentSample: VideoSample | null = null
  let nextSample: VideoSample | null = null
  let videoDurationSec = Number.isFinite(job.mediaDuration) ? Math.max(0, job.mediaDuration) : 0
  let worker: Worker | null = null
  let notifyWriteError = (_err: unknown) => {}
  const writer = createQueuedSinkWriter(sink, (err) => notifyWriteError(err))
  let onAbortMain: (() => void) | null = null
  const inFlight: Promise<void>[] = []

  try {
    if (job.mediaUrl) {
      try {
        mediaInput = new Input({ source: new UrlSource(job.mediaUrl), formats: ALL_FORMATS })
        const videoTrack = await mediaInput.getPrimaryVideoTrack()
        if (videoTrack) {
          if (!(await videoTrack.canDecode())) {
            return { status: 'fallback', reason: 'video-track-undecodable' }
          }
          const trackDuration =
            (await videoTrack.computeDuration()) || (await videoTrack.getDurationFromMetadata())
          if (trackDuration !== null && Number.isFinite(trackDuration) && trackDuration > 0) {
            videoDurationSec = trackDuration
          }
          const sampleSink = new VideoSampleSink(videoTrack)
          const startSec = Math.max(0, job.startMs / 1000)
          const queryStartSec =
            videoDurationSec > 0
              ? Math.max(0, Math.min(startSec, Math.max(0, videoDurationSec - 0.1)))
              : startSec
          sampleIterator = sampleSink.samples(queryStartSec, Infinity)[Symbol.asyncIterator]()
          const first = await sampleIterator.next()
          if (first.done && videoDurationSec > 0) {
            return { status: 'fallback', reason: 'video-sample-stream-empty' }
          }
          nextSample = first.done ? null : first.value
        }
      } catch (error) {
        return {
          status: 'fallback',
          reason: error instanceof Error ? error.message : 'main-thread-dom-media-probe-failed',
        }
      }
    }

    if (signal.aborted) {
      throw makeAbortError()
    }

    worker = new Worker(new URL('./videoEncoder.worker.ts', import.meta.url), { type: 'module' })
    const frameWaiters = new Map<number, { resolve: () => void; reject: (err: unknown) => void }>()
    let workerError: Error | null = null
    let readyResolve!: () => void
    let readyReject!: (err: unknown) => void
    let completeResolve!: () => void
    let completeReject!: (err: unknown) => void

    const readyPromise = new Promise<void>((res, rej) => {
      readyResolve = res
      readyReject = rej
    })
    const completePromise = new Promise<void>((res, rej) => {
      completeResolve = res
      completeReject = rej
    })
    readyPromise.catch(() => undefined)
    completePromise.catch(() => undefined)

    const failAllWaiters = (err: unknown) => {
      readyReject(err)
      completeReject(err)
      for (const [, waiter] of frameWaiters) {
        waiter.reject(err)
      }
      frameWaiters.clear()
    }
    notifyWriteError = (err: unknown) => {
      workerError = err instanceof Error ? err : new Error(String(err))
      failAllWaiters(workerError)
    }

    onAbortMain = () => {
      worker?.postMessage({ type: 'cancel' })
      failAllWaiters(makeAbortError())
    }
    signal.addEventListener('abort', onAbortMain, { once: true })
    if (signal.aborted) {
      onAbortMain()
      throw makeAbortError()
    }

    worker.onerror = (e) => {
      workerError = new Error(e.message || '编码工作线程异常')
      failAllWaiters(workerError)
    }

    worker.onmessage = (event: MessageEvent<WorkerIncomingDomEvent>) => {
      const msg = event.data
      if (msg.type === 'ready') {
        writer.start()
        readyResolve()
      } else if (msg.type === 'chunk') {
        if (msg.data instanceof ArrayBuffer) {
          writer.write(msg.position ?? 0, new Uint8Array(msg.data))
        }
      } else if (msg.type === 'frame-added') {
        const waiter = frameWaiters.get(msg.index)
        if (waiter) {
          frameWaiters.delete(msg.index)
          waiter.resolve()
        }
      } else if (msg.type === 'finalizing-stage') {
        onProgress({
          completedFrames: totalFrames,
          totalFrames,
          percent: 1,
          stage: 'finalizing',
          detail: msg.stage,
        })
      } else if (msg.type === 'complete') {
        completeResolve()
      } else if (msg.type === 'canceled') {
        failAllWaiters(makeAbortError())
      } else if (msg.type === 'error') {
        workerError = new Error(msg.message || '编码失败')
        failAllWaiters(workerError)
      }
    }

    worker.postMessage({
      type: 'start',
      mediaUrl: job.mediaUrl,
      width: job.width,
      height: job.height,
      container: job.container,
      codec: job.codec,
      quality: job.quality,
      fps: job.fps,
      startMs: job.startMs,
      endMs: job.endMs,
    })

    await readyPromise

    const timeline = new DanmakuTimelineIndex(job.danmakus)
    const frameDurationMs = 1000 / job.fps
    const lookaheadFrames = Math.max(30, Math.min(120, Math.round(job.fps * 2)))
    const requestedInWindow = new Set<string>()
    const activeBuffer: ActiveDanmakuDrawState[] = []
    const activeDomKeys = new Set<string>()
    let uploadedThroughFrame = 0
    let supportsVideoFrameTransfer = true
    let sliceStart = performance.now()

    for (let index = 0; index < totalFrames; index += 1) {
      if (signal.aborted) throw makeAbortError()
      if (workerError) throw workerError

      const frameOffsetMs = index * frameDurationMs
      const durationMs = Math.max(
        0.001,
        Math.min(frameDurationMs, Math.max(0, job.endMs - job.startMs - frameOffsetMs))
      )
      const projectTimeMs = Math.max(job.startMs, Math.min(job.endMs - 0.001, job.startMs + frameOffsetMs))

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
          if (signal.aborted) throw makeAbortError()
        }
      }

      timeline.evaluateAt(projectTimeMs, activeBuffer)
      activeDomKeys.clear()
      for (let i = 0; i < activeBuffer.length; i += 1) {
        activeDomKeys.add(compositor.getDomKey(activeBuffer[i].entry))
      }

      if (index >= uploadedThroughFrame) {
        const clampedEndFrame = Math.min(totalFrames, index + lookaheadFrames)
        const rangeStartMs = job.startMs + index * frameDurationMs
        const rangeEndMs = Math.min(
          job.endMs,
          job.startMs + Math.max(index, clampedEndFrame - 1) * frameDurationMs
        )
        const candidates = collectUniqueDomSpritesInRange(
          timeline,
          rangeStartMs,
          rangeEndMs,
          requestedInWindow
        ).filter((item) => !compositor.hasSprite(item.key))
        if (candidates.length > 0) {
          const batch = await atlasBuilder.buildAtlasBatch(candidates, signal)
          compositor.uploadAtlasBatch(batch, activeDomKeys)
        }
        uploadedThroughFrame = clampedEndFrame
      }

      const activeVideoSample = currentSample ?? nextSample
      if (!compositor.isFrameUnchanged(activeVideoSample, activeBuffer)) {
        const missing2d = compositor.findMissing2dSprites(activeBuffer)
        if (missing2d.length > 0) {
          const batch = await atlasBuilder.buildAtlasBatch(missing2d, signal)
          compositor.uploadAtlasBatch(batch, activeDomKeys)
        }
        const plan = compositor.buildFramePlan(activeBuffer)
        if (plan.missing3dLayers.length > 0) {
          const protectedSigs = new Set<string>()
          for (let i = 0; i < plan.segments.length; i += 1) {
            const seg = plan.segments[i]
            if (seg.kind === 'layer3d') protectedSigs.add(seg.signature)
          }
          for (let i = 0; i < plan.missing3dLayers.length; i += 1) {
            const req = plan.missing3dLayers[i]
            const bmp = await atlasBuilder.renderDirectDomLayer(req.items, signal)
            compositor.upload3dLayer(req.signature, bmp, protectedSigs)
          }
        }
        compositor.renderFrame(activeVideoSample, activeBuffer, plan)
      }

      while (inFlight.length >= 2) {
        await inFlight.shift()
      }
      if (signal.aborted) throw makeAbortError()
      if (workerError) throw workerError

      const addedPromise = new Promise<void>((res, rej) =>
        frameWaiters.set(index, { resolve: res, reject: rej })
      )
      addedPromise.catch(() => undefined)
      inFlight.push(addedPromise)

      let transferred = false
      if (supportsVideoFrameTransfer) {
        let vf: VideoFrame | null = null
        try {
          vf = new VideoFrame(canvas, {
            timestamp: Math.round(frameOffsetMs * 1000),
            duration: Math.max(1, Math.round(durationMs * 1000)),
          })
          worker.postMessage(
            { type: 'frame', index, timestampMs: frameOffsetMs, durationMs, frame: vf },
            [vf as unknown as Transferable]
          )
          transferred = true
          vf = null
        } catch {
          vf?.close()
          supportsVideoFrameTransfer = false
        }
      }

      if (!transferred) {
        const bitmap = await createImageBitmap(canvas)
        if (signal.aborted || workerError) {
          bitmap.close()
          if (signal.aborted) throw makeAbortError()
          throw workerError!
        }
        try {
          worker.postMessage(
            { type: 'frame', index, timestampMs: frameOffsetMs, durationMs, bitmap },
            [bitmap]
          )
        } catch (error) {
          bitmap.close()
          throw error
        }
      }

      onProgress({
        completedFrames: index + 1,
        totalFrames,
        percent: Math.min(1, (index + 1) / totalFrames),
        stage: 'rendering',
      })

      if (performance.now() - sliceStart >= 16) {
        await yieldToEventLoop()
        sliceStart = performance.now()
      }
    }

    await Promise.all(inFlight)
    onProgress({
      completedFrames: totalFrames,
      totalFrames,
      percent: 1,
      stage: 'finalizing',
      detail: '正在完成封装...',
    })
    worker.postMessage({ type: 'finish' })
    await completePromise
    await writer.finish()
    return {
      status: 'completed',
      path: writer.displayPath,
      delivery: writer.delivery,
      totalFrames,
    }
  } finally {
    await Promise.allSettled(inFlight)
    if (onAbortMain) {
      signal.removeEventListener('abort', onAbortMain)
    }
    currentSample?.close()
    nextSample?.close()
    try {
      await sampleIterator?.return?.()
    } catch {
      // ignore
    }
    try {
      mediaInput?.dispose()
    } catch {
      // ignore
    }
    atlasBuilder.dispose()
    compositor.dispose()
    canvas.width = 0
    canvas.height = 0
    if (worker) {
      if (!writer.isFinished) {
        worker.postMessage({ type: 'cancel' })
      }
      worker.terminate()
    }
    await writer.cleanup()
  }
}

/**
 * Non-WebGL direct DOM-Atlas Canvas2D + WebCodecs video export.
 * Preserves browser Blink DOM layout, typography, emoji, 8-way CSS `text-shadow`, and 3D perspective
 * while eliminating the render window, CapturePreview PNG roundtrip, `<video>` seeking, and rAF waits.
 * Automatically falls back before opening any output file if SVG `<foreignObject>` taints canvas
 * (e.g. macOS WKWebView / Linux WebKitGTK) or source video cannot be decoded via WebCodecs.
 */
export async function tryRunDirectDomCanvasVideoExport(
  job: DirectExportJob,
  signal: AbortSignal,
  onProgress: (progress: DirectExportProgress) => void
): Promise<DirectExportAttemptResult> {
  if (typeof Worker === 'undefined' || typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return { status: 'fallback', reason: 'webcodecs-or-worker-unavailable' }
  }
  if (!isValidDirectDimensions(job)) {
    return { status: 'fallback', reason: 'invalid-export-parameters' }
  }

  const sink = job.outputSink ?? (job.outputPath ? createTauriOutputSink(job.outputPath) : null)
  if (!sink) {
    throw new Error('缺少视频导出输出目标')
  }

  const plainJob: DirectExportJob = {
    ...job,
    danmakus: clonePlainDanmakus(job.danmakus),
  }
  const durationMs = Math.max(1, plainJob.endMs - plainJob.startMs)
  const totalFrames = Math.max(1, Math.ceil((durationMs * plainJob.fps) / 1000))

  onProgress({
    completedFrames: 0,
    totalFrames,
    percent: 0,
    stage: 'preparing',
    detail: '正在初始化 DOM 离屏渲染通道...',
  })

  await waitForDocumentFontsOnce()
  if (signal.aborted) {
    throw makeAbortError()
  }

  const svgSupported = await probeDomSvgForeignObjectSupport({ requireVideoFrame: true })
  if (signal.aborted) {
    throw makeAbortError()
  }
  if (!svgSupported) {
    return { status: 'fallback', reason: 'dom-svg-foreignobject-unsupported' }
  }

  const workerResult = await runWorkerDirectDomExport(plainJob, sink, totalFrames, signal, onProgress)
  if (workerResult.status === 'completed') {
    return workerResult
  }

  if (MAIN_THREAD_DOM_CANVAS_ELIGIBLE_FALLBACKS.has(workerResult.reason)) {
    return runMainThreadDomCanvasDirectExport(plainJob, sink, totalFrames, signal, onProgress)
  }

  return workerResult
}

/**
 * Non-WebGL direct DOM-Atlas Canvas2D + FFmpeg raw RGBA pipe export.
 * Uses cached background video frames, static-frame repeat coalescing (`repeatFfmpegVideoFrame`),
 * and Rust's async FIFO writer thread to avoid render-window PNG screenshots completely.
 */
export async function tryRunDirectDomCanvasFfmpegExport(
  job: DirectFfmpegExportJob,
  signal: AbortSignal,
  onProgress: (progress: DirectExportProgress) => void
): Promise<DirectExportAttemptResult> {
  if (!isValidDirectDimensions(job)) {
    return { status: 'fallback', reason: 'invalid-export-parameters' }
  }
  if (typeof document === 'undefined') {
    return { status: 'fallback', reason: 'document-unavailable' }
  }

  const plainDanmakus = clonePlainDanmakus(job.danmakus)
  const durationMs = Math.max(1, job.endMs - job.startMs)
  const totalFrames = Math.max(1, Math.ceil((durationMs * job.fps) / 1000))
  const containerLabel = getExportContainerShortLabel(job.container)

  onProgress({
    completedFrames: 0,
    totalFrames,
    percent: 0,
    stage: 'preparing',
    detail: '正在初始化 DOM 离屏 + FFmpeg 导出通道...',
  })

  await waitForDocumentFontsOnce()
  if (signal.aborted) {
    throw makeAbortError()
  }

  const svgSupported = await probeDomSvgForeignObjectSupport({ requireVideoFrame: false })
  if (signal.aborted) {
    throw makeAbortError()
  }
  if (!svgSupported) {
    return { status: 'fallback', reason: 'dom-svg-foreignobject-unsupported' }
  }

  const canvas = document.createElement('canvas')
  canvas.width = job.width
  canvas.height = job.height

  let compositor: Canvas2dDomCompositor
  try {
    compositor = new Canvas2dDomCompositor(
      canvas,
      job.width,
      job.height,
      job.screenWidth,
      job.screenHeight,
      { willReadFrequently: true }
    )
  } catch (error) {
    canvas.width = 0
    canvas.height = 0
    return {
      status: 'fallback',
      reason: error instanceof Error ? error.message : 'canvas2d-unavailable',
    }
  }

  const atlasBuilder = new DomSpriteAtlasBuilder(
    job.width,
    job.height,
    job.screenWidth,
    job.screenHeight
  )
  let mediaInput: Input | null = null
  let sampleIterator: AsyncIterator<VideoSample, void, unknown> | null = null
  let currentSample: VideoSample | null = null
  let nextSample: VideoSample | null = null
  let videoDurationSec = Number.isFinite(job.mediaDuration) ? Math.max(0, job.mediaDuration) : 0
  let sessionStarted = false
  let completed = false
  let onAbortFfmpeg: (() => void) | null = null

  try {
    if (job.mediaUrl) {
      try {
        mediaInput = new Input({ source: new UrlSource(job.mediaUrl), formats: ALL_FORMATS })
        const videoTrack = await mediaInput.getPrimaryVideoTrack()
        if (videoTrack) {
          if (!(await videoTrack.canDecode())) {
            return { status: 'fallback', reason: 'video-track-undecodable' }
          }
          const trackDuration =
            (await videoTrack.computeDuration()) || (await videoTrack.getDurationFromMetadata())
          if (trackDuration !== null && Number.isFinite(trackDuration) && trackDuration > 0) {
            videoDurationSec = trackDuration
          }
          const sampleSink = new VideoSampleSink(videoTrack)
          const startSec = Math.max(0, job.startMs / 1000)
          const queryStartSec =
            videoDurationSec > 0
              ? Math.max(0, Math.min(startSec, Math.max(0, videoDurationSec - 0.1)))
              : startSec
          sampleIterator = sampleSink.samples(queryStartSec, Infinity)[Symbol.asyncIterator]()
          const first = await sampleIterator.next()
          if (first.done && videoDurationSec > 0) {
            return { status: 'fallback', reason: 'video-sample-stream-empty' }
          }
          nextSample = first.done ? null : first.value
        }
      } catch (error) {
        return {
          status: 'fallback',
          reason: error instanceof Error ? error.message : 'ffmpeg-direct-dom-media-probe-failed',
        }
      }
    }

    if (signal.aborted) {
      throw makeAbortError()
    }

    await startFfmpegVideoExport({
      outputPath: job.outputPath,
      mediaPath: job.mediaFilePath || null,
      container: job.container,
      codec: job.codec,
      quality: job.quality,
      fps: job.fps,
      startMs: job.startMs,
      endMs: job.endMs,
      frameCount: totalFrames,
      width: job.width,
      height: job.height,
      pixelFormat: 'rgba',
      flipY: false,
    })
    sessionStarted = true

    onAbortFfmpeg = () => {
      if (sessionStarted && !completed) {
        void cancelFfmpegVideoExport(job.outputPath).catch(() => undefined)
      }
    }
    signal.addEventListener('abort', onAbortFfmpeg, { once: true })
    if (signal.aborted) {
      onAbortFfmpeg()
      throw makeAbortError()
    }

    const timeline = new DanmakuTimelineIndex(plainDanmakus)
    const frameDurationMs = 1000 / job.fps
    const lookaheadFrames = Math.max(30, Math.min(120, Math.round(job.fps * 2)))
    const progressStep = Math.max(1, Math.round(job.fps / 20))
    const requestedInWindow = new Set<string>()
    const activeBuffer: ActiveDanmakuDrawState[] = []
    const activeDomKeys = new Set<string>()
    let uploadedThroughFrame = 0
    let hasWrittenFrame = false
    let pendingRepeatCount = 0
    let sliceStart = performance.now()

    const flushPendingRepeats = async () => {
      if (pendingRepeatCount <= 0) return
      const count = pendingRepeatCount
      pendingRepeatCount = 0
      if (signal.aborted) throw makeAbortError()
      try {
        await repeatFfmpegVideoFrame(job.outputPath, count)
      } catch (error) {
        if (signal.aborted) throw makeAbortError()
        throw error
      }
    }

    for (let index = 0; index < totalFrames; index += 1) {
      if (signal.aborted) throw makeAbortError()

      const frameOffsetMs = index * frameDurationMs
      const projectTimeMs = Math.max(
        job.startMs,
        Math.min(job.endMs - 0.001, job.startMs + frameOffsetMs)
      )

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
          if (signal.aborted) throw makeAbortError()
        }
      }

      timeline.evaluateAt(projectTimeMs, activeBuffer)
      activeDomKeys.clear()
      for (let i = 0; i < activeBuffer.length; i += 1) {
        activeDomKeys.add(compositor.getDomKey(activeBuffer[i].entry))
      }

      if (index >= uploadedThroughFrame) {
        const clampedEndFrame = Math.min(totalFrames, index + lookaheadFrames)
        const rangeStartMs = job.startMs + index * frameDurationMs
        const rangeEndMs = Math.min(
          job.endMs,
          job.startMs + Math.max(index, clampedEndFrame - 1) * frameDurationMs
        )
        const candidates = collectUniqueDomSpritesInRange(
          timeline,
          rangeStartMs,
          rangeEndMs,
          requestedInWindow
        ).filter((item) => !compositor.hasSprite(item.key))
        if (candidates.length > 0) {
          const batch = await atlasBuilder.buildAtlasBatch(candidates, signal)
          compositor.uploadAtlasBatch(batch, activeDomKeys)
        }
        uploadedThroughFrame = clampedEndFrame
      }

      const activeVideoSample = currentSample ?? nextSample
      const unchanged = hasWrittenFrame && compositor.isFrameUnchanged(activeVideoSample, activeBuffer)

      if (unchanged) {
        pendingRepeatCount += 1
        if (pendingRepeatCount >= FFMPEG_REPEAT_FLUSH_INTERVAL) {
          await flushPendingRepeats()
        }
      } else {
        await flushPendingRepeats()

        const missing2d = compositor.findMissing2dSprites(activeBuffer)
        if (missing2d.length > 0) {
          const batch = await atlasBuilder.buildAtlasBatch(missing2d, signal)
          compositor.uploadAtlasBatch(batch, activeDomKeys)
        }

        const plan = compositor.buildFramePlan(activeBuffer)
        if (plan.missing3dLayers.length > 0) {
          const protectedSigs = new Set<string>()
          for (let i = 0; i < plan.segments.length; i += 1) {
            const seg = plan.segments[i]
            if (seg.kind === 'layer3d') protectedSigs.add(seg.signature)
          }
          for (let i = 0; i < plan.missing3dLayers.length; i += 1) {
            const req = plan.missing3dLayers[i]
            const bmp = await atlasBuilder.renderDirectDomLayer(req.items, signal)
            compositor.upload3dLayer(req.signature, bmp, protectedSigs)
          }
        }

        compositor.renderFrame(activeVideoSample, activeBuffer, plan)

        const imageData = compositor.ctx.getImageData(0, 0, job.width, job.height)
        const rgba = new Uint8Array(
          imageData.data.buffer,
          imageData.data.byteOffset,
          imageData.data.byteLength
        )
        if (signal.aborted) throw makeAbortError()
        try {
          await writeFfmpegVideoFrame(job.outputPath, rgba)
          hasWrittenFrame = true
        } catch (error) {
          if (signal.aborted) throw makeAbortError()
          throw error
        }
      }

      if (index === 0 || (index + 1) % progressStep === 0 || index === totalFrames - 1) {
        onProgress({
          completedFrames: index + 1,
          totalFrames,
          percent: Math.min(1, (index + 1) / totalFrames),
          stage: 'rendering',
        })
      }

      if (performance.now() - sliceStart >= 16) {
        await yieldToEventLoop()
        sliceStart = performance.now()
      }
    }

    await flushPendingRepeats()
    if (signal.aborted) throw makeAbortError()

    onProgress({
      completedFrames: totalFrames,
      totalFrames,
      percent: 1,
      stage: 'finalizing',
      detail: `正在通过 FFmpeg 完成 ${containerLabel} 封装...`,
    })
    try {
      await finishFfmpegVideoExport(job.outputPath)
    } catch (error) {
      if (signal.aborted) throw makeAbortError()
      throw error
    }
    completed = true
    return {
      status: 'completed',
      path: job.outputPath,
      delivery: 'file',
      totalFrames,
    }
  } finally {
    if (onAbortFfmpeg) {
      signal.removeEventListener('abort', onAbortFfmpeg)
    }
    currentSample?.close()
    nextSample?.close()
    try {
      await sampleIterator?.return?.()
    } catch {
      // ignore
    }
    try {
      mediaInput?.dispose()
    } catch {
      // ignore
    }
    atlasBuilder.dispose()
    compositor.dispose()
    canvas.width = 0
    canvas.height = 0
    if (sessionStarted && !completed) {
      await cancelFfmpegVideoExport(job.outputPath).catch(() => undefined)
    }
  }
}
