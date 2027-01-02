import { emitTo, listen, type UnlistenFn } from '@tauri-apps/api/event'
import type { DanmakuItem } from '@/core/danmaku/danmaku'
import {
  cancelVideoExportFile,
  cancelFfmpegVideoExport,
  captureWebviewSnapshot,
  checkFfmpegVideoEncoder,
  chooseVideoExportPath,
  createVideoExportRenderWindow,
  finishVideoExportRenderWindow,
  finishFfmpegVideoExport,
  finishVideoExportFile,
  isTauriRuntime,
  getVideoExportRenderJob,
  repeatFfmpegVideoFrame,
  startFfmpegVideoExport,
  startVideoExportFile,
  writeFfmpegVideoFrame,
  writeVideoExportChunk
} from '@/platform/tauriBackend'
import {
  clonePlainDanmakus,
  DanmakuTimelineIndex,
  type ActiveDanmakuDrawState
} from '../render/danmakuRenderer'
import {
  getDefaultCodecForContainer,
  getExportContainerShortLabel,
  getExportVideoCodecLabel,
  inferExportContainerFromPath,
  isCodecCompatibleWithContainer,
  isValidExportContainer,
  isValidExportEncoderMode,
  isValidExportQuality,
  isValidExportVideoCodec,
  resolveDirectVideoEncodingTarget,
  type ExportContainer,
  type ExportEncoderMode,
  type ExportQuality,
  type ExportVideoCodec,
  type ResolvedVideoEncoder
} from './quality'
import { tryRunDirectFfmpegVideoExport, tryRunDirectVideoExport } from './directExportHost'
import {
  tryRunDirectDomCanvasFfmpegExport,
  tryRunDirectDomCanvasVideoExport
} from './directDomExportHost'
import type { ExportOutputDelivery } from './outputSink'
import {
  chooseBrowserExportOutputSink,
  createBlobDownloadOutputSink,
  formatDefaultVideoExportFilename,
} from './outputSink'

export type ExportBounds = {
  x: number
  y: number
  width: number
  height: number
  viewportWidth: number
  viewportHeight: number
}

export type ExportRenderStage = {
  renderAt: (timeMs: number, snapshotDanmakus: DanmakuItem[]) => Promise<ExportBounds>
  endRenderSession: () => Promise<void>
}

export type FrameCaptureSpec = {
  timeMs?: number
  timesMs?: number[]
  columns?: number
  showTimestamp?: boolean
  maxDimension?: number
}

export type CapturedFrameTile = {
  index: number
  timeMs: number
  row: number
  col: number
  x: number
  y: number
  width: number
  height: number
}

export type ExportJob = {
  startMs: number
  endMs: number
  fps: number
  quality: ExportQuality
  container?: ExportContainer
  codec?: ExportVideoCodec
  encoderMode?: ExportEncoderMode
  width: number
  height: number
  screenWidth: number
  screenHeight: number
  mediaDuration: number
  mediaUrl: string
  mediaFilePath: string
  danmakus: DanmakuItem[]
  outputPath?: string
  defaultOutputFilename?: string
  useWebgl?: boolean
  frameCapture?: FrameCaptureSpec
}

export type CapturedVideoFrame = {
  dataBase64: string
  mimeType: 'image/jpeg'
  width: number
  height: number
  timeMs?: number
  timesMs?: number[]
  columns?: number
  rows?: number
  frames?: CapturedFrameTile[]
}

export const VIDEO_EXPORT_RENDER_LABEL = 'video-export-render'
export const VIDEO_EXPORT_RENDER_READY_EVENT = 'm7-video-export-render-ready'
export const VIDEO_EXPORT_RENDER_PROGRESS_EVENT = 'm7-video-export-render-progress'
export const VIDEO_EXPORT_RENDER_FINISHED_EVENT = 'm7-video-export-render-finished'
export const VIDEO_EXPORT_RENDER_CANCEL_EVENT = 'm7-video-export-render-cancel'
const RENDER_WINDOW_READY_TIMEOUT_MS = 60_000
const RENDER_WINDOW_CANCEL_TIMEOUT_MS = 8_000
const FRAME_RENDER_WINDOW_READY_TIMEOUT_MS = 45_000
const FRAME_CAPTURE_FINISHED_TIMEOUT_MS = 35_000

type RenderEventPayload = { jobId: string }
type RenderProgressPayload = RenderEventPayload & { progress: ExportProgress }
type RenderFinishedPayload = RenderEventPayload & {
  result?: {
    canceledByUser: boolean
    path?: string
    encoder?: ResolvedVideoEncoder
    totalFrames?: number
    frame?: CapturedVideoFrame
  }
  error?: string
}

export type ExportProgress = {
  completedFrames: number
  totalFrames: number
  percent: number
  stage: 'preparing' | 'rendering' | 'finalizing'
  detail?: string
}

type ResolvedExportEncodingOptions = {
  container: ExportContainer
  codec: ExportVideoCodec
  encoderMode: ExportEncoderMode
}

function resolveJobEncodingOptions(job: ExportJob): ResolvedExportEncodingOptions {
  const inferredFromPath = job.outputPath ? inferExportContainerFromPath(job.outputPath) : null
  const container: ExportContainer = job.container !== undefined
    ? job.container
    : (inferredFromPath ?? 'mp4')
  if (!isValidExportContainer(container)) {
    throw new Error(`不支持的视频封装格式: ${String(job.container)}`)
  }
  if (job.outputPath && inferredFromPath !== container) {
    throw new Error(
      `导出文件扩展名与所选封装格式 (${getExportContainerShortLabel(container)}) 不一致，请使用 .${container} 扩展名`
    )
  }

  const codec: ExportVideoCodec = job.codec !== undefined
    ? job.codec
    : getDefaultCodecForContainer(container)
  if (!isValidExportVideoCodec(codec)) {
    throw new Error(`不支持的视频编码格式: ${String(job.codec)}`)
  }
  if (!isCodecCompatibleWithContainer(container, codec)) {
    throw new Error(
      `封装格式 ${getExportContainerShortLabel(container)} 不支持视频编码 ${getExportVideoCodecLabel(codec)}`
    )
  }

  const encoderMode: ExportEncoderMode = job.encoderMode !== undefined ? job.encoderMode : 'auto'
  if (!isValidExportEncoderMode(encoderMode)) {
    throw new Error(`不支持的编码器选项: ${String(job.encoderMode)}`)
  }

  return { container, codec, encoderMode }
}

type SnapshotDanmakuState = {
  entry: ActiveDanmakuDrawState['entry']
  x: number
  y: number
  opacity: number
}

function isSameDanmakuFrameState(
  prev: readonly SnapshotDanmakuState[],
  curr: readonly ActiveDanmakuDrawState[]
): boolean {
  if (prev.length !== curr.length) return false
  for (let i = 0; i < curr.length; i += 1) {
    const a = prev[i]
    const b = curr[i]
    if (
      a.entry !== b.entry ||
      Math.abs(a.x - b.x) > 1e-4 ||
      Math.abs(a.y - b.y) > 1e-4 ||
      Math.abs(a.opacity - b.opacity) > 1e-4
    ) {
      return false
    }
  }
  return true
}

function copyDanmakuFrameState(
  dst: SnapshotDanmakuState[],
  src: readonly ActiveDanmakuDrawState[]
): void {
  if (dst.length > src.length) {
    dst.length = src.length
  }
  for (let i = 0; i < src.length; i += 1) {
    const item = src[i]
    if (i < dst.length) {
      dst[i].entry = item.entry
      dst[i].x = item.x
      dst[i].y = item.y
      dst[i].opacity = item.opacity
    } else {
      dst.push({
        entry: item.entry,
        x: item.x,
        y: item.y,
        opacity: item.opacity
      })
    }
  }
}

async function runFfmpegExport(
  job: ExportJob,
  encoding: ResolvedExportEncodingOptions,
  stage: ExportRenderStage,
  signal: AbortSignal,
  onProgress: (progress: ExportProgress) => void,
  path: string,
  totalFrames: number
) {
  let sessionStarted = false
  let completed = false
  let onAbortFfmpeg: (() => void) | null = null
  const snapshotDanmakus = clonePlainDanmakus(job.danmakus)
  const canDeduplicateFrames = !job.mediaUrl
  const timeline = canDeduplicateFrames ? new DanmakuTimelineIndex(snapshotDanmakus) : null
  const activeBuffer: ActiveDanmakuDrawState[] = []
  const prevActiveStates: SnapshotDanmakuState[] = []
  let hasCapturedFrame = false
  let pendingRepeatCount = 0
  let frameCanvas: OffscreenCanvas | HTMLCanvasElement
  if (typeof OffscreenCanvas !== 'undefined') {
    frameCanvas = new OffscreenCanvas(job.width, job.height)
  } else {
    const el = document.createElement('canvas')
    el.width = job.width
    el.height = job.height
    frameCanvas = el
  }
  const frameContext = frameCanvas.getContext('2d', { alpha: false, willReadFrequently: true }) as
    | OffscreenCanvasRenderingContext2D
    | CanvasRenderingContext2D
    | null
  if (!frameContext) throw new Error('无法创建 FFmpeg 帧画布')

  const flushPendingRepeats = async () => {
    if (pendingRepeatCount <= 0) return
    const count = pendingRepeatCount
    pendingRepeatCount = 0
    if (signal.aborted) throw makeAbortError()
    try {
      await repeatFfmpegVideoFrame(path, count)
    } catch (error) {
      if (signal.aborted) throw makeAbortError()
      throw error
    }
  }

  try {
    await startFfmpegVideoExport({
      outputPath: path,
      mediaPath: job.mediaFilePath || null,
      container: encoding.container,
      codec: encoding.codec,
      quality: job.quality,
      fps: job.fps,
      startMs: job.startMs,
      endMs: job.endMs,
      frameCount: totalFrames,
      width: job.width,
      height: job.height,
      pixelFormat: 'rgba',
      flipY: false
    })
    sessionStarted = true

    onAbortFfmpeg = () => {
      if (sessionStarted && !completed) {
        void cancelFfmpegVideoExport(path).catch(() => undefined)
      }
    }
    signal.addEventListener('abort', onAbortFfmpeg, { once: true })
    if (signal.aborted) {
      onAbortFfmpeg()
      throw makeAbortError()
    }

    for (let index = 0; index < totalFrames; index += 1) {
      if (signal.aborted) throw makeAbortError()
      const frameOffsetMs = index * 1000 / job.fps
      const sourceTimeMs = Math.max(job.startMs, Math.min(job.startMs + frameOffsetMs, job.endMs - 0.001))

      if (timeline) {
        timeline.evaluateAt(sourceTimeMs, activeBuffer)
        if (hasCapturedFrame && isSameDanmakuFrameState(prevActiveStates, activeBuffer)) {
          pendingRepeatCount += 1
          if (pendingRepeatCount >= 120) {
            await flushPendingRepeats()
          }
          onProgress({
            completedFrames: index + 1,
            totalFrames,
            percent: Math.min(1, (index + 1) / totalFrames),
            stage: 'rendering'
          })
          continue
        }
        await flushPendingRepeats()
      }

      const bounds = await stage.renderAt(sourceTimeMs, snapshotDanmakus)
      if (signal.aborted) throw makeAbortError()
      const png = await captureWebviewSnapshot()
      if (signal.aborted) throw makeAbortError()
      const bitmap = await cropExportFrame(png, bounds, job.width, job.height)
      try {
        frameContext.drawImage(bitmap, 0, 0, job.width, job.height)
      } finally {
        bitmap.close()
      }

      const imageData = frameContext.getImageData(0, 0, job.width, job.height)
      const rgba = new Uint8Array(
        imageData.data.buffer,
        imageData.data.byteOffset,
        imageData.data.byteLength
      )
      if (signal.aborted) throw makeAbortError()
      try {
        await writeFfmpegVideoFrame(path, rgba)
        hasCapturedFrame = true
        if (timeline) {
          copyDanmakuFrameState(prevActiveStates, activeBuffer)
        }
      } catch (error) {
        if (signal.aborted) throw makeAbortError()
        throw error
      }

      onProgress({
        completedFrames: index + 1,
        totalFrames,
        percent: Math.min(1, (index + 1) / totalFrames),
        stage: 'rendering'
      })
    }

    await flushPendingRepeats()
    if (signal.aborted) throw makeAbortError()

    onProgress({
      completedFrames: totalFrames,
      totalFrames,
      percent: 1,
      stage: 'finalizing',
      detail: `正在通过 FFmpeg 完成 ${getExportContainerShortLabel(encoding.container)} 封装...`
    })
    try {
      await finishFfmpegVideoExport(path)
    } catch (error) {
      if (signal.aborted) throw makeAbortError()
      throw error
    }
    completed = true
    return { canceledByUser: false, path, totalFrames, encoder: 'ffmpeg' as const }
  } finally {
    if (onAbortFfmpeg) {
      signal.removeEventListener('abort', onAbortFfmpeg)
    }
    frameCanvas.width = 0
    frameCanvas.height = 0
    await stage.endRenderSession().catch(() => undefined)
    if (!completed && sessionStarted) {
      await cancelFfmpegVideoExport(path).catch(() => undefined)
    }
  }
}

type WorkerMessage = {
  type: string
  index?: number
  position?: number
  data?: ArrayBuffer
  stage?: string
  message?: string
  hasAudio?: boolean
}

function makeAbortError() {
  return new DOMException('视频导出已取消', 'AbortError')
}

function raceAbort<T>(promise: Promise<T>, signal: AbortSignal) {
  if (signal.aborted) return Promise.reject(makeAbortError())

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(makeAbortError())
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      }
    )
  })
}

async function cropExportFrame(png: Uint8Array, bounds: ExportBounds, width: number, height: number) {
  const image = await createImageBitmap(new Blob([png as BlobPart], { type: 'image/png' }))
  let keepOriginal = false
  try {
    if (
      !Number.isFinite(bounds.x) ||
      !Number.isFinite(bounds.y) ||
      !Number.isFinite(bounds.width) ||
      !Number.isFinite(bounds.height) ||
      !Number.isFinite(bounds.viewportWidth) ||
      !Number.isFinite(bounds.viewportHeight) ||
      bounds.width <= 0 ||
      bounds.height <= 0 ||
      bounds.viewportWidth <= 0 ||
      bounds.viewportHeight <= 0 ||
      bounds.x < 0 ||
      bounds.y < 0 ||
      bounds.x + bounds.width > bounds.viewportWidth + 0.5 ||
      bounds.y + bounds.height > bounds.viewportHeight + 0.5
    ) {
      throw new Error('导出画布超出 WebView 可见区域。请缩小画布尺寸或扩大应用窗口后重试。')
    }

    const scaleX = image.width / bounds.viewportWidth
    const scaleY = image.height / bounds.viewportHeight
    const x = Math.max(0, Math.min(image.width - 1, Math.round(bounds.x * scaleX)))
    const y = Math.max(0, Math.min(image.height - 1, Math.round(bounds.y * scaleY)))
    const sourceWidth = Math.max(1, Math.min(image.width - x, Math.round(bounds.width * scaleX)))
    const sourceHeight = Math.max(1, Math.min(image.height - y, Math.round(bounds.height * scaleY)))

    if (
      x === 0 &&
      y === 0 &&
      sourceWidth === image.width &&
      sourceHeight === image.height &&
      sourceWidth === width &&
      sourceHeight === height
    ) {
      keepOriginal = true
      return image
    }

    if (sourceWidth === width && sourceHeight === height) {
      return await createImageBitmap(image, x, y, sourceWidth, sourceHeight)
    }

    return await createImageBitmap(image, x, y, sourceWidth, sourceHeight, {
      resizeWidth: width,
      resizeHeight: height,
      resizeQuality: 'high'
    })
  } finally {
    if (!keepOriginal) {
      image.close()
    }
  }
}

export function fitVideoFrameSize(screenWidth: number, screenHeight: number, maxDimension: number) {
  if (
    !Number.isFinite(screenWidth) ||
    !Number.isFinite(screenHeight) ||
    screenWidth <= 0 ||
    screenHeight <= 0 ||
    !Number.isInteger(maxDimension) ||
    maxDimension < 16 ||
    maxDimension > 1920
  ) {
    throw new Error('截图尺寸无效；maxDimension 必须是 16 到 1920 之间的整数')
  }

  const scale = Math.min(1, maxDimension / Math.max(screenWidth, screenHeight))
  const even = (value: number) => Math.max(16, Math.round(value / 2) * 2)
  return {
    width: even(screenWidth * scale),
    height: even(screenHeight * scale)
  }
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)))
  }
  return btoa(binary)
}

async function hasVideoExportRenderJob(jobId: string) {
  try {
    await getVideoExportRenderJob(jobId)
    return true
  } catch {
    return false
  }
}

export type ContactSheetGridLayout = {
  columns: number
  rows: number
  cellWidth: number
  cellHeight: number
  gap: number
  sheetWidth: number
  sheetHeight: number
}

export function computeContactSheetGrid(
  frameCount: number,
  screenWidth: number,
  screenHeight: number,
  maxDimension: number,
  requestedColumns?: number
): ContactSheetGridLayout {
  const safeCount = Math.max(1, Math.trunc(frameCount))
  const safeW = Math.max(16, screenWidth)
  const safeH = Math.max(16, screenHeight)
  const safeMax = Math.max(64, Math.min(1920, Math.trunc(maxDimension)))
  const gap = safeCount > 1 ? 4 : 0

  const evaluateCols = (cols: number): ContactSheetGridLayout => {
    const rows = Math.ceil(safeCount / cols)
    const availW = Math.max(16 * cols, safeMax - (cols - 1) * gap)
    const availH = Math.max(16 * rows, safeMax - (rows - 1) * gap)
    const scale = Math.min(1, availW / (cols * safeW), availH / (rows * safeH))
    const cellWidth = Math.max(16, Math.floor((safeW * scale) / 2) * 2)
    const cellHeight = Math.max(16, Math.floor((safeH * scale) / 2) * 2)
    return {
      columns: cols,
      rows,
      cellWidth,
      cellHeight,
      gap,
      sheetWidth: cols * cellWidth + (cols - 1) * gap,
      sheetHeight: rows * cellHeight + (rows - 1) * gap
    }
  }

  if (typeof requestedColumns === 'number' && Number.isFinite(requestedColumns)) {
    const cols = Math.max(1, Math.min(safeCount, Math.trunc(requestedColumns)))
    return evaluateCols(cols)
  }

  let best = evaluateCols(1)
  let bestArea = best.cellWidth * best.cellHeight
  for (let cols = 2; cols <= safeCount; cols += 1) {
    const candidate = evaluateCols(cols)
    const area = candidate.cellWidth * candidate.cellHeight
    const bestUnused = best.columns * best.rows - safeCount
    const candUnused = candidate.columns * candidate.rows - safeCount
    if (
      area > bestArea ||
      (area === bestArea && (
        candUnused < bestUnused ||
        (candUnused === bestUnused && Math.abs(candidate.sheetWidth / candidate.sheetHeight - 16 / 9) < Math.abs(best.sheetWidth / best.sheetHeight - 16 / 9))
      ))
    ) {
      best = candidate
      bestArea = area
    }
  }
  return best
}

function resolveFrameCaptureTimes(spec: FrameCaptureSpec | number): number[] {
  if (typeof spec === 'number') {
    if (!Number.isFinite(spec) || spec < 0) throw new Error('截图时间必须是非负有限数字')
    return [spec]
  }
  if (Array.isArray(spec.timesMs) && spec.timesMs.length > 0) {
    if (spec.timesMs.length > 25) throw new Error('单次网格截图最多支持 25 帧')
    for (const t of spec.timesMs) {
      if (typeof t !== 'number' || !Number.isFinite(t) || t < 0) {
        throw new Error('截图时间必须是非负有限数字')
      }
    }
    return [...spec.timesMs]
  }
  if (typeof spec.timeMs === 'number' && Number.isFinite(spec.timeMs) && spec.timeMs >= 0) {
    return [spec.timeMs]
  }
  throw new Error('截图时间必须是非负有限数字')
}

function drawTileTimestampBadge(
  context: OffscreenCanvasRenderingContext2D,
  tileX: number,
  tileY: number,
  cellWidth: number,
  cellHeight: number,
  label: string
) {
  const fontSize = Math.max(10, Math.min(18, Math.round(cellHeight * 0.075)))
  const padX = Math.max(4, Math.round(fontSize * 0.45))
  const padY = Math.max(2, Math.round(fontSize * 0.25))
  const margin = Math.max(3, Math.round(fontSize * 0.35))
  context.save()
  context.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`
  context.textBaseline = 'top'
  const textWidth = context.measureText(label).width
  const boxW = Math.min(cellWidth - margin * 2, Math.ceil(textWidth + padX * 2))
  const boxH = Math.min(cellHeight - margin * 2, Math.ceil(fontSize + padY * 2))
  if (boxW > 8 && boxH > 8) {
    const bx = tileX + margin
    const by = tileY + margin
    context.fillStyle = 'rgba(0, 0, 0, 0.72)'
    context.fillRect(bx, by, boxW, boxH)
    context.strokeStyle = 'rgba(255, 255, 255, 0.24)'
    context.lineWidth = 1
    context.strokeRect(bx + 0.5, by + 0.5, boxW - 1, boxH - 1)
    context.fillStyle = '#FFFFFF'
    context.fillText(label, bx + padX, by + padY, Math.max(4, boxW - padX * 2))
  }
  context.restore()
}

export async function captureVideoExportFrame(
  job: ExportJob,
  stage: ExportRenderStage,
  captureSpec: FrameCaptureSpec | number
): Promise<CapturedVideoFrame> {
  if (!isTauriRuntime()) throw new Error('帧截图需要 Tauri 桌面运行环境')
  const timesMs = resolveFrameCaptureTimes(captureSpec)
  const specObj: FrameCaptureSpec = typeof captureSpec === 'number'
    ? { timeMs: captureSpec }
    : captureSpec

  if (timesMs.length === 1) {
    const timeMs = timesMs[0]
    let bitmap: ImageBitmap | null = null
    let canvas: OffscreenCanvas | null = null
    try {
      const bounds = await stage.renderAt(timeMs, clonePlainDanmakus(job.danmakus))
      const png = await captureWebviewSnapshot()
      bitmap = await cropExportFrame(png, bounds, job.width, job.height)
      canvas = new OffscreenCanvas(job.width, job.height)
      const context = canvas.getContext('2d', { alpha: false })
      if (!context) throw new Error('无法创建帧图像画布')

      let width = job.width
      let height = job.height
      const qualities = [0.84, 0.74, 0.64, 0.54, 0.48]
      const maxBytes = 650 * 1024
      for (let attempt = 0; attempt < qualities.length; attempt += 1) {
        canvas.width = width
        canvas.height = height
        context.drawImage(bitmap, 0, 0, width, height)
        const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: qualities[attempt] })
        if (blob.size <= maxBytes) {
          return {
            dataBase64: bytesToBase64(new Uint8Array(await blob.arrayBuffer())),
            mimeType: 'image/jpeg',
            width,
            height,
            timeMs
          }
        }

        width = Math.max(16, Math.round(width * 0.75 / 2) * 2)
        height = Math.max(16, Math.round(height * 0.75 / 2) * 2)
      }
      throw new Error('帧图像过大，无法安全回传给 MCP；请降低 maxDimension 后重试')
    } finally {
      if (canvas) {
        canvas.width = 0
        canvas.height = 0
      }
      bitmap?.close()
      await stage.endRenderSession().catch(() => undefined)
    }
  }

  const maxDimension = specObj.maxDimension ?? 1600
  const showTimestamp = specObj.showTimestamp !== false
  const grid = computeContactSheetGrid(
    timesMs.length,
    job.screenWidth,
    job.screenHeight,
    maxDimension,
    specObj.columns
  )
  const snapshotDanmakus = clonePlainDanmakus(job.danmakus)
  let sheetCanvas: OffscreenCanvas | null = null
  let encodeCanvas: OffscreenCanvas | null = null
  try {
    sheetCanvas = new OffscreenCanvas(grid.sheetWidth, grid.sheetHeight)
    const sheetContext = sheetCanvas.getContext('2d', { alpha: false })
    if (!sheetContext) throw new Error('无法创建网格帧图像画布')
    sheetContext.fillStyle = '#111318'
    sheetContext.fillRect(0, 0, grid.sheetWidth, grid.sheetHeight)

    const tiles: CapturedFrameTile[] = []
    for (let index = 0; index < timesMs.length; index += 1) {
      const timeMs = timesMs[index]
      const col = index % grid.columns
      const row = Math.floor(index / grid.columns)
      const x = col * (grid.cellWidth + grid.gap)
      const y = row * (grid.cellHeight + grid.gap)

      const bounds = await stage.renderAt(timeMs, snapshotDanmakus)
      const png = await captureWebviewSnapshot()
      const bitmap = await cropExportFrame(png, bounds, grid.cellWidth, grid.cellHeight)
      try {
        sheetContext.drawImage(bitmap, x, y, grid.cellWidth, grid.cellHeight)
      } finally {
        bitmap.close()
      }

      if (showTimestamp) {
        drawTileTimestampBadge(
          sheetContext,
          x,
          y,
          grid.cellWidth,
          grid.cellHeight,
          `#${index + 1} ${Math.round(timeMs)}ms`
        )
      }

      tiles.push({
        index,
        timeMs,
        row,
        col,
        x,
        y,
        width: grid.cellWidth,
        height: grid.cellHeight
      })
    }

    encodeCanvas = new OffscreenCanvas(grid.sheetWidth, grid.sheetHeight)
    const encodeContext = encodeCanvas.getContext('2d', { alpha: false })
    if (!encodeContext) throw new Error('无法创建网格图像编码画布')

    let width = grid.sheetWidth
    let height = grid.sheetHeight
    const qualities = [0.84, 0.74, 0.64, 0.54, 0.46]
    const maxBytes = 650 * 1024
    for (let attempt = 0; attempt < qualities.length; attempt += 1) {
      encodeCanvas.width = width
      encodeCanvas.height = height
      encodeContext.drawImage(sheetCanvas, 0, 0, width, height)
      const blob = await encodeCanvas.convertToBlob({ type: 'image/jpeg', quality: qualities[attempt] })
      if (blob.size <= maxBytes) {
        const scaleX = width / grid.sheetWidth
        const scaleY = height / grid.sheetHeight
        const scaledTiles = tiles.map((tile) => ({
          ...tile,
          x: Math.round(tile.x * scaleX),
          y: Math.round(tile.y * scaleY),
          width: Math.max(1, Math.round(tile.width * scaleX)),
          height: Math.max(1, Math.round(tile.height * scaleY))
        }))
        return {
          dataBase64: bytesToBase64(new Uint8Array(await blob.arrayBuffer())),
          mimeType: 'image/jpeg',
          width,
          height,
          timesMs,
          columns: grid.columns,
          rows: grid.rows,
          frames: scaledTiles
        }
      }

      width = Math.max(32, Math.round(width * 0.78 / 2) * 2)
      height = Math.max(32, Math.round(height * 0.78 / 2) * 2)
    }
    throw new Error('网格帧图像过大，无法安全回传给 MCP；请减少帧数或降低 maxDimension 后重试')
  } finally {
    if (encodeCanvas) {
      encodeCanvas.width = 0
      encodeCanvas.height = 0
    }
    if (sheetCanvas) {
      sheetCanvas.width = 0
      sheetCanvas.height = 0
    }
    await stage.endRenderSession().catch(() => undefined)
  }
}

function validateExportJob(job: ExportJob): number {
  if (
    !Number.isFinite(job.startMs) ||
    !Number.isFinite(job.endMs) ||
    !Number.isFinite(job.fps) ||
    !Number.isFinite(job.screenWidth) ||
    !Number.isFinite(job.screenHeight) ||
    !Number.isInteger(job.width) ||
    !Number.isInteger(job.height) ||
    !isValidExportQuality(job.quality) ||
    job.startMs < 0 ||
    job.endMs <= job.startMs ||
    job.screenWidth <= 0 ||
    job.screenHeight <= 0 ||
    job.fps <= 0 ||
    job.fps > 120 ||
    job.width < 16 ||
    job.width > 7680 ||
    job.height < 16 ||
    job.height > 4320 ||
    job.width % 2 !== 0 ||
    job.height % 2 !== 0
  ) {
    throw new Error('视频导出参数无效')
  }

  const projectAspectRatio = job.screenWidth / job.screenHeight
  const outputAspectRatio = job.width / job.height
  if (Math.abs(outputAspectRatio - projectAspectRatio) / projectAspectRatio > 0.002) {
    throw new Error('导出宽高比例需要与工程画布一致')
  }

  const totalFrames = Math.ceil((job.endMs - job.startMs) * job.fps / 1000)
  if (!Number.isSafeInteger(totalFrames) || totalFrames <= 0) {
    throw new Error('导出帧数无效')
  }
  return totalFrames
}

async function checkWebCodecsEncodeAvailable(
  job: Pick<ExportJob, 'width' | 'height' | 'fps' | 'quality'>,
  codec: ExportVideoCodec
) {
  if (typeof Worker === 'undefined' || typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return false
  }
  const target = await resolveDirectVideoEncodingTarget(job.width, job.height, job.fps, job.quality, codec)
  return target !== null
}

async function resolveEffectiveVideoEncoder(
  job: ExportJob,
  encoding: ResolvedExportEncodingOptions
): Promise<ResolvedVideoEncoder> {
  const codecLabel = getExportVideoCodecLabel(encoding.codec)
  const native = isTauriRuntime()

  if (!native) {
    if (encoding.encoderMode === 'ffmpeg') {
      throw new Error('网页版不支持 FFmpeg 编码，请切换为 WebCodecs 或自动模式，或改用桌面端。')
    }
    if (typeof Worker === 'undefined' || typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
      throw new Error('当前浏览器不支持 WebCodecs 离线视频编码，请使用最新版 Chrome、Edge 或 Safari。')
    }
    if (encoding.codec === 'prores') {
      throw new Error('网页版仅支持 WebCodecs，不支持 Apple ProRes 编码；请更换编码格式或改用桌面端 FFmpeg。')
    }
    const supported = await checkWebCodecsEncodeAvailable(job, encoding.codec)
    if (!supported) {
      throw new Error(
        `当前浏览器或设备不支持使用 WebCodecs 导出 ${codecLabel}（${job.width}×${job.height} @ ${job.fps}fps），请尝试更换编码格式、降低分辨率/帧率或改用桌面端。`
      )
    }
    return 'webcodecs'
  }

  if (encoding.encoderMode === 'webcodecs') {
    const supported = await checkWebCodecsEncodeAvailable(job, encoding.codec)
    if (!supported) {
      throw new Error(
        `当前环境不支持使用 WebCodecs 导出 ${codecLabel}（${job.width}×${job.height} @ ${job.fps}fps），请将编码器切换为 FFmpeg 或自动模式，或更换编码格式。`
      )
    }
    return 'webcodecs'
  }

  if (encoding.encoderMode === 'ffmpeg') {
    if (job.mediaUrl && !job.mediaFilePath) {
      throw new Error('FFmpeg 导出需要本地源视频路径，请从本地文件重新导入视频后再导出。')
    }
    const check = await checkFfmpegVideoEncoder({
      container: encoding.container,
      codec: encoding.codec,
      hasAudio: Boolean(job.mediaUrl)
    })
    if (!check.available) {
      throw new Error(check.reason || `当前 FFmpeg 不支持导出 ${codecLabel}。`)
    }
    return 'ffmpeg'
  }

  // Auto mode: prefer WebCodecs, fall back to FFmpeg when WebCodecs cannot encode this configuration.
  const webCodecsAvailable = await checkWebCodecsEncodeAvailable(job, encoding.codec)
  if (webCodecsAvailable) {
    return 'webcodecs'
  }

  if (job.mediaUrl && !job.mediaFilePath) {
    throw new Error(
      `当前 WebView 不支持 WebCodecs 导出 ${codecLabel}，且回退 FFmpeg 需要本地源视频路径，请从本地文件重新导入视频后再导出。`
    )
  }
  const ffmpegCheck = await checkFfmpegVideoEncoder({
    container: encoding.container,
    codec: encoding.codec,
    hasAudio: Boolean(job.mediaUrl)
  })
  if (!ffmpegCheck.available) {
    throw new Error(
      `当前 WebView 不支持 WebCodecs 导出 ${codecLabel}，且 FFmpeg 不可用：${ffmpegCheck.reason || '未找到可用编码器'}`
    )
  }
  return 'ffmpeg'
}

export async function runVideoExport(
  job: ExportJob,
  stage: ExportRenderStage,
  signal: AbortSignal,
  onProgress: (progress: ExportProgress) => void
) {
  if (!isTauriRuntime()) {
    throw new Error('视频导出目前需要 Tauri 桌面运行环境')
  }

  const totalFrames = validateExportJob(job)
  const encoding = resolveJobEncodingOptions(job)
  onProgress({ completedFrames: 0, totalFrames, percent: 0, stage: 'preparing' })
  const resolvedEncoder = await resolveEffectiveVideoEncoder(job, encoding)

  const suggestedFilename = job.defaultOutputFilename || formatDefaultVideoExportFilename(encoding.container)

  if (resolvedEncoder === 'ffmpeg') {
    const ffmpegPath = job.outputPath ?? await chooseVideoExportPath(suggestedFilename, encoding.container)
    if (!ffmpegPath) return { canceledByUser: true }
    return runFfmpegExport(job, encoding, stage, signal, onProgress, ffmpegPath, totalFrames)
  }

  const path = job.outputPath ?? await chooseVideoExportPath(suggestedFilename, encoding.container)
  if (!path) return { canceledByUser: true }
  if (signal.aborted) throw makeAbortError()

  const snapshotDanmakus = clonePlainDanmakus(job.danmakus)
  const worker = new Worker(new URL('./videoEncoder.worker.ts', import.meta.url), { type: 'module' })
  const queue: WorkerMessage[] = []
  const waiters = new Set<{
    type: string
    index?: number
    resolve: (message: WorkerMessage) => void
    reject: (error: Error) => void
  }>()
  const pendingWrites = new Set<Promise<void>>()
  const pendingFrames: Array<{ completion: Promise<WorkerMessage> }> = []
  let fatalError: Error | null = null
  let fileSize = 0
  let completedFrames = 0
  let fileStarted = false
  let completed = false

  const rejectWaiters = (error: Error) => {
    fatalError = error
    waiters.forEach((waiter) => waiter.reject(error))
    waiters.clear()
  }

  const waitFor = (type: string, index?: number) => {
    if (fatalError) return Promise.reject(fatalError)
    const queuedIndex = queue.findIndex((message) => message.type === type && (index === undefined || message.index === index))
    if (queuedIndex >= 0) return Promise.resolve(queue.splice(queuedIndex, 1)[0])

    let entry!: {
      type: string
      index?: number
      resolve: (message: WorkerMessage) => void
      reject: (error: Error) => void
    }
    const promise = new Promise<WorkerMessage>((resolve, reject) => {
      entry = { type, index, resolve, reject }
      waiters.add(entry)
    })
    return raceAbort(promise, signal).catch((error) => {
      waiters.delete(entry)
      throw error
    })
  }

  worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
    const message = event.data
    if (message.type === 'chunk') {
      const write = (async () => {
        if (!(message.data instanceof ArrayBuffer)) return
        const data = new Uint8Array(message.data)
        const position = message.position ?? 0
        fileSize = Math.max(fileSize, position + data.byteLength)
        await writeVideoExportChunk(path, position, data)
      })()
      pendingWrites.add(write)
      void write.catch((error: unknown) => {
        const messageText = error instanceof Error ? error.message : String(error)
        rejectWaiters(error instanceof Error ? error : new Error(messageText))
      }).finally(() => pendingWrites.delete(write))
      return
    }

    if (message.type === 'error') {
      rejectWaiters(new Error(message.message || '视频编码失败'))
      return
    }

    if (message.type === 'canceled') {
      rejectWaiters(makeAbortError())
      return
    }

    if (message.type === 'finalizing-stage') {
      onProgress({
        completedFrames,
        totalFrames,
        percent: 1,
        stage: 'finalizing',
        detail: message.stage
      })
      return
    }

    const waiter = Array.from(waiters).find((item) => item.type === message.type && (item.index === undefined || item.index === message.index))
    if (waiter) {
      waiters.delete(waiter)
      waiter.resolve(message)
    } else {
      queue.push(message)
    }
  }

  worker.onerror = (event) => rejectWaiters(new Error(event.message || '视频编码 Worker 异常'))
  const abortWorker = () => {
    worker.postMessage({ type: 'cancel' })
  }
  signal.addEventListener('abort', abortWorker, { once: true })

  try {
    await startVideoExportFile(path)
    fileStarted = true

    const readyPromise = waitFor('ready')
    worker.postMessage({
      type: 'start',
      mediaUrl: job.mediaUrl,
      width: job.width,
      height: job.height,
      container: encoding.container,
      codec: encoding.codec,
      quality: job.quality,
      fps: job.fps,
      startMs: job.startMs,
      endMs: job.endMs
    })
    const readyMessage = await readyPromise
    if (readyMessage.hasAudio) {
      onProgress({ completedFrames: 0, totalFrames, percent: 0, stage: 'rendering' })
    }

    const completeFrame = async (frame: { completion: Promise<WorkerMessage> }) => {
      await frame.completion
      completedFrames += 1
      onProgress({
        completedFrames,
        totalFrames,
        percent: Math.min(1, completedFrames / totalFrames),
        stage: 'rendering'
      })
    }

    const canDeduplicateFrames = !job.mediaUrl
    const timeline = canDeduplicateFrames ? new DanmakuTimelineIndex(snapshotDanmakus) : null
    const activeBuffer: ActiveDanmakuDrawState[] = []
    const prevActiveStates: SnapshotDanmakuState[] = []
    let cachedFrameCanvas: OffscreenCanvas | HTMLCanvasElement | null = null
    let cachedFrameCtx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null = null
    let hasCachedFrame = false

    const ensureCachedFrameCanvas = () => {
      if (!cachedFrameCanvas) {
        if (typeof OffscreenCanvas !== 'undefined') {
          cachedFrameCanvas = new OffscreenCanvas(job.width, job.height)
        } else {
          const el = document.createElement('canvas')
          el.width = job.width
          el.height = job.height
          cachedFrameCanvas = el
        }
        cachedFrameCtx = cachedFrameCanvas.getContext('2d', { alpha: false }) as
          | OffscreenCanvasRenderingContext2D
          | CanvasRenderingContext2D
          | null
      }
      return { canvas: cachedFrameCanvas, ctx: cachedFrameCtx }
    }

    try {
      for (let index = 0; index < totalFrames; index += 1) {
        if (signal.aborted) throw makeAbortError()
        if (fatalError) throw fatalError
        const frameOffsetMs = index * 1000 / job.fps
        const sourceTimeMs = Math.max(job.startMs, Math.min(job.startMs + frameOffsetMs, job.endMs - 0.001))
        const durationMs = Math.max(0.001, Math.min(1000 / job.fps, Math.max(0, job.endMs - job.startMs - frameOffsetMs)))

        let bitmap: ImageBitmap
        if (timeline) {
          timeline.evaluateAt(sourceTimeMs, activeBuffer)
          if (hasCachedFrame && cachedFrameCanvas && isSameDanmakuFrameState(prevActiveStates, activeBuffer)) {
            bitmap = await createImageBitmap(cachedFrameCanvas)
          } else {
            const bounds = await stage.renderAt(sourceTimeMs, snapshotDanmakus)
            if (signal.aborted) throw makeAbortError()
            if (fatalError) throw fatalError
            const png = await captureWebviewSnapshot()
            if (signal.aborted) throw makeAbortError()
            if (fatalError) throw fatalError
            bitmap = await cropExportFrame(png, bounds, job.width, job.height)
            const { ctx } = ensureCachedFrameCanvas()
            if (ctx) {
              ctx.drawImage(bitmap, 0, 0, job.width, job.height)
              hasCachedFrame = true
              copyDanmakuFrameState(prevActiveStates, activeBuffer)
            }
          }
        } else {
          const bounds = await stage.renderAt(sourceTimeMs, snapshotDanmakus)
          if (signal.aborted) throw makeAbortError()
          if (fatalError) throw fatalError
          const png = await captureWebviewSnapshot()
          if (signal.aborted) throw makeAbortError()
          if (fatalError) throw fatalError
          bitmap = await cropExportFrame(png, bounds, job.width, job.height)
        }

        if (signal.aborted || fatalError) {
          bitmap.close()
          if (signal.aborted) throw makeAbortError()
          throw fatalError!
        }
        const frameAdded = waitFor('frame-added', index)
        frameAdded.catch(() => undefined)
        try {
          worker.postMessage({
            type: 'frame',
            index,
            timestampMs: frameOffsetMs,
            durationMs,
            bitmap
          }, [bitmap])
        } catch (error) {
          bitmap.close()
          throw error
        }
        pendingFrames.push({ completion: frameAdded })

        // Keep capture/seek ordered, while allowing the encoder worker to
        // process one frame as the next frame is being rendered and captured.
        if (pendingFrames.length >= 2) {
          const oldestFrame = pendingFrames.shift()
          if (oldestFrame) await completeFrame(oldestFrame)
        }
      }
    } finally {
      if (cachedFrameCanvas) {
        cachedFrameCanvas.width = 0
        cachedFrameCanvas.height = 0
      }
    }

    while (pendingFrames.length > 0) {
      const nextFrame = pendingFrames.shift()
      if (nextFrame) await completeFrame(nextFrame)
    }

    onProgress({ completedFrames: totalFrames, totalFrames, percent: 1, stage: 'finalizing' })
    const completePromise = waitFor('complete')
    worker.postMessage({ type: 'finish' })
    await completePromise
    await Promise.all(pendingWrites)
    await finishVideoExportFile(path, fileSize)
    completed = true
    return { canceledByUser: false, path, totalFrames, encoder: 'webcodecs' as const }
  } catch (error) {
    worker.postMessage({ type: 'cancel' })
    await Promise.allSettled(pendingFrames.map((item) => item.completion))
    await Promise.allSettled(pendingWrites)
    throw error
  } finally {
    signal.removeEventListener('abort', abortWorker)
    worker.terminate()
    await stage.endRenderSession().catch(() => undefined)
    if (fileStarted && !completed) {
      await cancelVideoExportFile(path).catch(() => undefined)
    }
  }
}

function formatBrowserDirectExportUnsupportedError(reason: string): Error {
  if (
    reason === 'video-track-undecodable' ||
    reason === 'video-sample-stream-empty' ||
    reason === 'main-thread-media-probe-failed'
  ) {
    return new Error('当前浏览器无法通过 WebCodecs 解码导入的视频轨道，请尝试转码为常见 MP4 (H.264/AAC) 或使用桌面端导出。')
  }
  if (reason === 'worker-webgl2-unavailable' || reason === 'main-thread-webgl2-unavailable') {
    return new Error('当前浏览器无法初始化 WebGL2 离屏渲染上下文，请检查硬件加速设置或更换浏览器。')
  }
  if (reason === 'webcodecs-or-worker-unavailable') {
    return new Error('当前浏览器不支持 WebCodecs 离线视频编码，请使用最新版 Chrome、Edge 或 Safari。')
  }
  if (reason === 'dom-svg-foreignobject-unsupported') {
    return new Error('当前浏览器不支持无 WebGL 的 DOM 离屏导出，请开启 WebGL 渲染或改用桌面端导出。')
  }
  return new Error(`当前浏览器暂不支持离线直出此视频（${reason}），请尝试更换浏览器或使用桌面端导出。`)
}

export async function runVideoExportInRenderWindow(
  job: ExportJob,
  signal: AbortSignal,
  onProgress: (progress: ExportProgress) => void
) {
  const jobSnapshot = { ...job, danmakus: clonePlainDanmakus(job.danmakus) }
  validateExportJob(jobSnapshot)
  const encoding = resolveJobEncodingOptions(jobSnapshot)
  const useWebgl = jobSnapshot.useWebgl === true

  const suggestedFilename = jobSnapshot.defaultOutputFilename || formatDefaultVideoExportFilename(encoding.container)

  if (!isTauriRuntime()) {
    await resolveEffectiveVideoEncoder(jobSnapshot, encoding)
    if (signal.aborted) throw makeAbortError()

    const outputSink = jobSnapshot.outputPath
      ? createBlobDownloadOutputSink(jobSnapshot.outputPath, encoding.container)
      : await chooseBrowserExportOutputSink(suggestedFilename, encoding.container)
    if (!outputSink) return { canceledByUser: true as const }
    if (signal.aborted) throw makeAbortError()

    const directResult = useWebgl
      ? await tryRunDirectVideoExport(
          { ...jobSnapshot, container: encoding.container, codec: encoding.codec, outputSink },
          signal,
          onProgress
        )
      : await tryRunDirectDomCanvasVideoExport(
          { ...jobSnapshot, container: encoding.container, codec: encoding.codec, outputSink },
          signal,
          onProgress
        )
    if (directResult.status === 'completed') {
      return {
        canceledByUser: false as const,
        path: directResult.path,
        delivery: directResult.delivery,
        encoder: 'webcodecs' as const,
        totalFrames: directResult.totalFrames
      }
    }
    if (signal.aborted) throw makeAbortError()
    throw formatBrowserDirectExportUnsupportedError(directResult.reason)
  }

  const resolvedEncoder = await resolveEffectiveVideoEncoder(jobSnapshot, encoding)
  if (signal.aborted) throw makeAbortError()

  const outputPath = jobSnapshot.outputPath ?? await chooseVideoExportPath(suggestedFilename, encoding.container)
  if (!outputPath) return { canceledByUser: true as const }
  if (signal.aborted) throw makeAbortError()

  const inferredSelected = inferExportContainerFromPath(outputPath)
  if (inferredSelected !== encoding.container) {
    throw new Error(
      `保存路径扩展名与所选封装格式 (${getExportContainerShortLabel(encoding.container)}) 不一致，请使用 .${encoding.container} 扩展名。`
    )
  }

  if (useWebgl) {
    if (resolvedEncoder === 'ffmpeg') {
      const directFfmpegResult = await tryRunDirectFfmpegVideoExport(
        {
          ...jobSnapshot,
          container: encoding.container,
          codec: encoding.codec,
          outputPath
        },
        signal,
        onProgress
      )
      if (directFfmpegResult.status === 'completed') {
        return {
          canceledByUser: false as const,
          path: directFfmpegResult.path,
          delivery: directFfmpegResult.delivery,
          encoder: 'ffmpeg' as const,
          totalFrames: directFfmpegResult.totalFrames
        }
      }
      if (signal.aborted) throw makeAbortError()
    } else {
      const directResult = await tryRunDirectVideoExport(
        {
          ...jobSnapshot,
          container: encoding.container,
          codec: encoding.codec,
          outputPath
        },
        signal,
        onProgress
      )
      if (directResult.status === 'completed') {
        return {
          canceledByUser: false as const,
          path: directResult.path,
          delivery: directResult.delivery,
          encoder: 'webcodecs' as const,
          totalFrames: directResult.totalFrames
        }
      }
      if (signal.aborted) throw makeAbortError()
    }
  } else {
    // Non-WebGL fast path: offscreen Blink DOM SVG <foreignObject> atlas + Canvas2D compositing
    // (zero WebGL, zero render window, zero CapturePreview PNG roundtrip, zero <video> seek).
    if (resolvedEncoder === 'ffmpeg') {
      const directDomFfmpegResult = await tryRunDirectDomCanvasFfmpegExport(
        {
          ...jobSnapshot,
          container: encoding.container,
          codec: encoding.codec,
          outputPath
        },
        signal,
        onProgress
      )
      if (directDomFfmpegResult.status === 'completed') {
        return {
          canceledByUser: false as const,
          path: directDomFfmpegResult.path,
          delivery: directDomFfmpegResult.delivery,
          encoder: 'ffmpeg' as const,
          totalFrames: directDomFfmpegResult.totalFrames
        }
      }
      if (signal.aborted) throw makeAbortError()
    } else {
      const directDomResult = await tryRunDirectDomCanvasVideoExport(
        {
          ...jobSnapshot,
          container: encoding.container,
          codec: encoding.codec,
          outputPath
        },
        signal,
        onProgress
      )
      if (directDomResult.status === 'completed') {
        return {
          canceledByUser: false as const,
          path: directDomResult.path,
          delivery: directDomResult.delivery,
          encoder: 'webcodecs' as const,
          totalFrames: directDomResult.totalFrames
        }
      }
      if (signal.aborted) throw makeAbortError()
    }
  }

  if (jobSnapshot.mediaUrl && !jobSnapshot.mediaFilePath) {
    throw new Error('独立渲染窗口需要本地媒体文件路径，请从本地文件重新导入视频后再导出。')
  }

  const jobId = crypto.randomUUID()
  const renderJob: ExportJob = {
    ...jobSnapshot,
    container: encoding.container,
    codec: encoding.codec,
    encoderMode: resolvedEncoder,
    outputPath
  }
  let resolveReady!: () => void
  let resolveFinished!: (payload: RenderFinishedPayload) => void
  const ready = new Promise<void>((resolve) => { resolveReady = resolve })
  const finished = new Promise<RenderFinishedPayload>((resolve) => { resolveFinished = resolve })
  const listeners: UnlistenFn[] = []
  let renderWindowCreated = false
  let cancelRequested = signal.aborted as boolean
  let keepOutput = false
  let readyTimeout: number | undefined
  let cancelTimeout: number | undefined
  const clearReadyTimeout = () => {
    if (readyTimeout === undefined) return
    window.clearTimeout(readyTimeout)
    readyTimeout = undefined
  }
  const clearCancelTimeout = () => {
    if (cancelTimeout === undefined) return
    window.clearTimeout(cancelTimeout)
    cancelTimeout = undefined
  }

  const sendCancel = () => {
    cancelRequested = true
    if (cancelTimeout === undefined) {
      cancelTimeout = window.setTimeout(() => {
        resolveFinished({ jobId, result: { canceledByUser: true } })
      }, RENDER_WINDOW_CANCEL_TIMEOUT_MS)
    }
    if (renderWindowCreated) {
      void emitTo(VIDEO_EXPORT_RENDER_LABEL, VIDEO_EXPORT_RENDER_CANCEL_EVENT, { jobId }).catch(() => undefined)
    }
  }
  const onAbort = () => sendCancel()

  try {
    listeners.push(await listen<RenderEventPayload>(VIDEO_EXPORT_RENDER_READY_EVENT, ({ payload }) => {
      if (payload?.jobId !== jobId) return
      clearReadyTimeout()
      resolveReady()
      if (cancelRequested) sendCancel()
    }))
    listeners.push(await listen<RenderProgressPayload>(VIDEO_EXPORT_RENDER_PROGRESS_EVENT, ({ payload }) => {
      if (payload?.jobId === jobId) onProgress(payload.progress)
    }))
    listeners.push(await listen<RenderFinishedPayload>(VIDEO_EXPORT_RENDER_FINISHED_EVENT, ({ payload }) => {
      if (payload?.jobId === jobId) resolveFinished(payload)
    }))

    signal.addEventListener('abort', onAbort, { once: true })
    if (signal.aborted) {
      throw makeAbortError()
    }
    readyTimeout = window.setTimeout(() => {
      resolveFinished({ jobId, error: '独立渲染窗口启动超时' })
    }, RENDER_WINDOW_READY_TIMEOUT_MS)
    try {
      await createVideoExportRenderWindow(jobId, renderJob)
      renderWindowCreated = true
    } catch (error) {
      renderWindowCreated = await hasVideoExportRenderJob(jobId)
      throw error
    }
    if (cancelRequested) sendCancel()

    await Promise.race([ready, finished.then(() => undefined)])
    clearReadyTimeout()
    const completion = await finished
    clearCancelTimeout()
    if (signal.aborted && (completion.error || completion.result?.canceledByUser)) {
      throw makeAbortError()
    }
    if (completion.error) throw new Error(completion.error)
    if (!completion.result) throw new Error('独立渲染窗口未返回导出结果')
    keepOutput = !completion.result.canceledByUser
    if (completion.result.canceledByUser) {
      return { canceledByUser: true as const }
    }
    return {
      ...completion.result,
      canceledByUser: false as const,
      delivery: 'file' as ExportOutputDelivery,
    }
  } finally {
    clearReadyTimeout()
    clearCancelTimeout()
    signal.removeEventListener('abort', onAbort)
    listeners.forEach((unlisten) => unlisten())
    if (renderWindowCreated) {
      await finishVideoExportRenderWindow(jobId, keepOutput).catch(() => undefined)
    }
  }
}

// The dedicated frame window has a fixed native label, so serialize MCP captures.
let frameCaptureQueue: Promise<void> = Promise.resolve()

export function runVideoFrameCaptureInRenderWindow(
  jobInput: Pick<ExportJob, 'screenWidth' | 'screenHeight' | 'mediaDuration' | 'mediaUrl' | 'mediaFilePath' | 'danmakus'>,
  captureInput: FrameCaptureSpec | number,
  maxDimension = 1280
): Promise<CapturedVideoFrame> {
  const snapshot = { ...jobInput, danmakus: clonePlainDanmakus(jobInput.danmakus) }
  const spec: FrameCaptureSpec = typeof captureInput === 'number'
    ? { timeMs: captureInput, maxDimension }
    : { ...captureInput, maxDimension: captureInput.maxDimension ?? maxDimension }
  const capture = frameCaptureQueue.then(() => captureVideoFrameInRenderWindow(snapshot, spec))
  frameCaptureQueue = capture.then(() => undefined, () => undefined)
  return capture
}

async function captureVideoFrameInRenderWindow(
  jobInput: Pick<ExportJob, 'screenWidth' | 'screenHeight' | 'mediaDuration' | 'mediaUrl' | 'mediaFilePath' | 'danmakus'>,
  spec: FrameCaptureSpec
): Promise<CapturedVideoFrame> {
  if (!isTauriRuntime()) throw new Error('帧截图需要 Tauri 桌面运行环境')
  const timesMs = resolveFrameCaptureTimes(spec)
  const isMulti = timesMs.length > 1
  const maxDimension = spec.maxDimension ?? (isMulti ? 1600 : 1280)

  let renderWidth: number
  let renderHeight: number
  if (isMulti) {
    const grid = computeContactSheetGrid(
      timesMs.length,
      jobInput.screenWidth,
      jobInput.screenHeight,
      maxDimension,
      spec.columns
    )
    const targetWindowMax = Math.min(
      Math.max(jobInput.screenWidth, jobInput.screenHeight),
      Math.max(grid.cellWidth, grid.cellHeight, 640)
    )
    const fitted = fitVideoFrameSize(jobInput.screenWidth, jobInput.screenHeight, targetWindowMax)
    renderWidth = fitted.width
    renderHeight = fitted.height
  } else {
    const fitted = fitVideoFrameSize(jobInput.screenWidth, jobInput.screenHeight, maxDimension)
    renderWidth = fitted.width
    renderHeight = fitted.height
  }

  const firstTimeMs = timesMs[0]
  const jobId = crypto.randomUUID()
  const renderJob: ExportJob = {
    ...jobInput,
    startMs: firstTimeMs,
    endMs: firstTimeMs + 1,
    fps: 1,
    quality: 'high',
    width: renderWidth,
    height: renderHeight,
    frameCapture: {
      timesMs,
      ...(spec.columns !== undefined ? { columns: spec.columns } : {}),
      ...(spec.showTimestamp !== undefined ? { showTimestamp: spec.showTimestamp } : {}),
      maxDimension
    }
  }
  let resolveReady!: () => void
  let finishedSettled = false
  let resolveFinishedRaw!: (payload: RenderFinishedPayload) => void
  const ready = new Promise<void>((resolve) => { resolveReady = resolve })
  const finished = new Promise<RenderFinishedPayload>((resolve) => { resolveFinishedRaw = resolve })
  const resolveFinished = (payload: RenderFinishedPayload) => {
    if (finishedSettled) return
    finishedSettled = true
    resolveFinishedRaw(payload)
  }
  const listeners: UnlistenFn[] = []
  let renderWindowCreated = false
  let readyTimeout: number | undefined
  let finishedTimeout: number | undefined

  const clearTimeouts = () => {
    if (readyTimeout !== undefined) window.clearTimeout(readyTimeout)
    if (finishedTimeout !== undefined) window.clearTimeout(finishedTimeout)
    readyTimeout = undefined
    finishedTimeout = undefined
  }

  try {
    listeners.push(await listen<RenderEventPayload>(VIDEO_EXPORT_RENDER_READY_EVENT, ({ payload }) => {
      if (payload?.jobId !== jobId) return
      if (readyTimeout !== undefined) window.clearTimeout(readyTimeout)
      readyTimeout = undefined
      resolveReady()
    }))
    listeners.push(await listen<RenderFinishedPayload>(VIDEO_EXPORT_RENDER_FINISHED_EVENT, ({ payload }) => {
      if (payload?.jobId === jobId) resolveFinished(payload)
    }))

    readyTimeout = window.setTimeout(() => {
      resolveFinished({ jobId, error: '帧截图渲染窗口启动超时' })
    }, FRAME_RENDER_WINDOW_READY_TIMEOUT_MS)
    try {
      await createVideoExportRenderWindow(jobId, renderJob)
      renderWindowCreated = true
    } catch (error) {
      renderWindowCreated = await hasVideoExportRenderJob(jobId)
      throw error
    }

    await Promise.race([ready, finished.then(() => undefined)])
    if (readyTimeout !== undefined) window.clearTimeout(readyTimeout)
    readyTimeout = undefined
    if (!finishedSettled) {
      const finishTimeoutMs = Math.min(110_000, FRAME_CAPTURE_FINISHED_TIMEOUT_MS + Math.max(0, timesMs.length - 1) * 4_000)
      finishedTimeout = window.setTimeout(() => {
        resolveFinished({ jobId, error: '等待帧截图完成超时' })
      }, finishTimeoutMs)
    }

    const completion = await finished
    if (completion.error) throw new Error(completion.error)
    const frame = completion.result?.frame
    if (!frame) throw new Error('独立渲染窗口没有返回帧图像')
    return frame
  } finally {
    clearTimeouts()
    listeners.forEach((unlisten) => unlisten())
    if (renderWindowCreated) await finishVideoExportRenderWindow(jobId, false).catch(() => undefined)
  }
}
