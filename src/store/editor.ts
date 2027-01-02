import { defineStore } from 'pinia'
import { markRaw } from 'vue'
import { useNoticeStore } from './notice'
import { writeText, readText } from '@tauri-apps/plugin-clipboard-manager'
import type { DanmakuItem } from '@/core/danmaku/danmaku'
import { saveProject, loadProject, clearProject } from '@/storage/projectStorage'
import {
  checkWebProjectNameExists,
  createWebProject,
  deleteWebProject,
  editWebProject,
  listWebProjects,
  loadWebProject,
  saveWebProject
} from '@/storage/webProjectStorage'
import { historyManager, type HistorySnapshotSummary } from '@/core/editor/history'
import {
  buildDanmakuToGroupMap,
  cleanTrackMeta,
  createGroupFromSelection,
  formatLockedTracksSummary,
  getLockedDanmakusFromIds,
  getTrackDisplayName,
  hasAnyHiddenTrack,
  hasAnyLockedTrack,
  hasAnySoloTrack,
  inheritGroupsForDerivedDanmakus,
  isLayerLocked,
  isLayerVisible,
  pruneGroupsByExistingIds,
  sanitizeDanmakuGroups,
  sanitizeTrackSettings,
  serializeDanmakuGroups,
  serializeTrackSettings,
  ungroupSelectedIds,
  type DanmakuGroup,
  type TrackMeta,
  type TrackSettingsMap
} from '@/core/timeline/trackWorkflow'
import {
  clearAutoSaveSnapshot,
  LEGACY_AUTOSAVE_INTERVAL_KEY,
  loadAutoSaveSnapshot,
  parseAutoSaveInterval,
  saveAutoSaveSnapshot,
  type AutoSaveIntervalOption,
  type AutoSaveRecoverySnapshot
} from '@/storage/autoSaveStorage'
import {
  buildMediaBaseline,
  captureWorkspaceProgressBaseline,
  hasWorkspaceProgressChanges,
  type WorkspaceProgressBaseline
} from '@/core/editor/workspaceProgress'
import type { TimelineDragPreview } from '@/core/timeline/timelineDragPreview'
import { parseXML, toXML } from '@/core/danmaku/converter'
import { exportM7ToBas, type BasExportOptions } from '@/core/danmaku/basExporter'
import {
  applyEditorApi,
  parseSelectionCommand,
  rotatedBox,
  type EditorApiMethod,
  type EditorApiResult
} from '@/core/editor/editorApi'
import { measureDanmakus } from '@/core/danmaku/danmakuMeasurement'
import { runPreflightCheck } from '@/utils/io/preflightChecker'
import {
  convertSubtitleCuesToDanmakus,
  parseSubtitleBytes,
  parseSubtitleText,
  type LrcKaraokeMode,
  type SubtitleFormatInput,
  type SubtitlePositionMode
} from '@/utils/io/subtitleImporter'
import {
  runVideoExportInRenderWindow,
  type ExportProgress
} from '@/core/videoExport/exportCoordinator'
import {
  resolveDefaultVideoExportFilename,
  type ExportOutputDelivery,
} from '@/core/videoExport/outputSink'
import {
  getExportContainerShortLabel,
  getExportVideoCodecLabel,
  inferExportContainerFromPath,
  isCodecCompatibleWithContainer,
  isValidExportContainer,
  isValidExportEncoderMode,
  isValidExportVideoCodec,
  normalizeExportContainer,
  normalizeExportEncoderMode,
  normalizeVideoCodecForContainer,
  type ExportContainer,
  type ExportEncoderMode,
  type ExportQuality,
  type ExportVideoCodec,
  type ResolvedVideoEncoder
} from '@/core/videoExport/quality'
import { formatDuration } from '@/utils/common/time'
import { normalizeAngle, normalizeColor, roundOpacityValue, roundToInteger } from '@/utils/common/validation'
import {
  DEFAULT_LOOP_SPAN_MS,
  DEFAULT_MARKER_COLOR,
  DEFAULT_WAVEFORM_COLOR,
  clampBeatsPerBar,
  clampBpmOffsetMs,
  clampBpmValue,
  createDefaultTimelineBpm,
  createDefaultTimelineLoop,
  findNextMarker,
  findPreviousMarker,
  getBpmSegmentAtTime,
  normalizeBeatSubdivision,
  normalizeLoopRangeOnSetA,
  normalizeLoopRangeOnSetB,
  queryBeatGridTimes,
  sanitizeBpmSegmentLabel,
  sanitizeBpmSegments,
  sanitizeMarkerColor,
  sanitizeMarkerLabel,
  sanitizeTimelineBpm,
  sanitizeTimelineLoop,
  sanitizeTimelineMarkers,
  sanitizeWaveformColor,
  sortTimelineMarkers,
  type BeatGridLineKind,
  type BeatSubdivision,
  type TimelineBpmConfig,
  type TimelineBpmSegment,
  type TimelineLoopRange,
  type TimelineMarker
} from '@/core/timeline/timelineRhythm'
import {
  backupFolderProject,
  checkFolderProjectPath,
  chooseSaveFilePath,
  convertMediaPathToUrl,
  createFolderProject,
  editFolderProject,
  getFileSystemState,
  importFolderProject,
  type SaveFileFilter,
  writeSavedFile,
  isSameFsPath,
  loadFolderProject,
  readProjectJsonFile,
  readXmlFile,
  removeFolderProject,
  type EditFolderProjectInput,
  type FileSystemState,
  type GlobalSettings,
  type PreviewRendererMode,
  type FolderProjectConfig,
  type FolderProjectPayload,
  type ProjectPathCheck,
  getProjectMediaPath,
  isTauriRuntime,
  prepareVideoExportPath,
  registerMediaPath,
  saveFolderProject,
  updateGlobalSettings,
  listDanmakuTemplates,
  createDanmakuTemplate,
  updateDanmakuTemplate,
  renameDanmakuTemplate,
  deleteDanmakuTemplate,
  type DanmakuTemplateRecord,
  listCreationPresets,
  createCreationPreset,
  updateCreationPreset,
  renameCreationPreset,
  deleteCreationPreset,
  readMcpJsonFile,
  writeMcpJsonFile,
  writeMcpTextFile,
  readMcpFileBytes,
  type CreationToolPresetBackendRecord
} from '@/platform/tauriBackend'
import {
  backupAndClearLegacyLocalPresets,
  clearLocalCreationToolPresets,
  deduplicatePresetName,
  normalizeCreationPresetName,
  readRawLegacyLocalPresets,
  sanitizeCreationPanelState,
  writeLocalCreationToolPresets,
  type CreationToolPanelState,
  type CreationToolPresetRecord
} from '@/utils/creation/toolPresets'

export type VideoExportStatus = 'running' | 'completed' | 'failed' | 'canceled'
export type SettingsPanelTab = 'general' | 'player' | 'timeline' | 'xml-export'

export type VideoExportOptions = {
  outputPath?: string
  startMs?: number
  endMs?: number
  width?: number
  height?: number
  fps?: number
  quality?: ExportQuality
  container?: ExportContainer
  codec?: ExportVideoCodec
  encoder?: ExportEncoderMode
  useWebgl?: boolean
  waitMs?: number
}

export type VideoExportJobSnapshot = {
  jobId: string
  source: 'ui' | 'mcp'
  status: VideoExportStatus
  outputPath: string | null
  delivery: ExportOutputDelivery | null
  encoder: ResolvedVideoEncoder | null
  encoderMode: ExportEncoderMode
  container: ExportContainer
  codec: ExportVideoCodec
  startMs: number
  endMs: number
  durationMs: number
  fps: number
  quality: ExportQuality
  width: number
  height: number
  useWebgl: boolean
  startedAt: string
  finishedAt: string | null
  elapsedMs: number
  completedFrames: number
  totalFrames: number
  percent: number
  stage: ExportProgress['stage']
  detail: string | null
  averageFrameMs: number | null
  estimatedRemainingMs: number | null
  error: string | null
}

type VideoExportSpec = {
  source: 'ui' | 'mcp'
  outputPath?: string
  startMs: number
  endMs: number
  fps: number
  quality: ExportQuality
  container: ExportContainer
  codec: ExportVideoCodec
  encoderMode: ExportEncoderMode
  width: number
  height: number
  useWebgl: boolean
}

type ActiveVideoExportRuntime = {
  jobId: string
  mediaUrl: string
  abortController: AbortController
  renderTimer: number | undefined
  renderStartedAt: number
  completionPromise: Promise<VideoExportJobSnapshot>
  resolveCompletion: (snapshot: VideoExportJobSnapshot) => void
}

const MAX_VIDEO_EXPORT_HISTORY = 20
const MAX_MCP_LOG_EXTRA_CHARS = 8192
const VALID_EXPORT_FPS = new Set([24, 30, 60, 120])
const VALID_EXPORT_QUALITIES = new Set<ExportQuality>(['low', 'high', 'very-high', 'near-lossless'])

let activeVideoExportRuntime: ActiveVideoExportRuntime | null = null
let videoExportPreflightBusy = false
const videoExportJobs = new Map<string, VideoExportJobSnapshot>()
let latestVideoExportJobId: string | null = null
let nextVideoExportSequence = 0
let playbackRafId: number | null = null
let playbackAnchorTimeMs = 0
let playbackAnchorPerfMs = 0
let lastLoopSeekPerfMs = -Infinity
let playheadMoveTimer: ReturnType<typeof setTimeout> | null = null
let creationPresetsLoadPromise: Promise<void> | null = null
const deferredRevokeBlobUrls = new Set<string>()

export const MIN_PLAYBACK_RATE = 0.25
export const MAX_PLAYBACK_RATE = 4

export function clampPlaybackRate(rate: number): number {
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
    return 1
  }
  return Math.max(MIN_PLAYBACK_RATE, Math.min(MAX_PLAYBACK_RATE, Math.round(rate * 100) / 100))
}

export type PlaybackTickListener = (timeMs: number, isSeek: boolean) => void
const playbackTickListeners = new Set<PlaybackTickListener>()

export function subscribePlaybackTick(listener: PlaybackTickListener): () => void {
  playbackTickListeners.add(listener)
  return () => {
    playbackTickListeners.delete(listener)
  }
}

function notifyPlaybackTick(timeMs: number, isSeek: boolean) {
  for (const listener of playbackTickListeners) {
    listener(timeMs, isSeek)
  }
}

const MEDIA_PREFS_STORAGE_KEY = 'm7-editor-media-prefs'

function readSavedPlaybackRate(): number {
  try {
    const raw = localStorage.getItem(MEDIA_PREFS_STORAGE_KEY)
    if (!raw) return 1
    const parsed = JSON.parse(raw) as { playbackRate?: unknown }
    return typeof parsed?.playbackRate === 'number' ? clampPlaybackRate(parsed.playbackRate) : 1
  } catch {
    return 1
  }
}

function revokeBlobUrlSafely(url: string) {
  if (!url || !url.startsWith('blob:')) return
  if (activeVideoExportRuntime && activeVideoExportRuntime.mediaUrl === url) {
    deferredRevokeBlobUrls.add(url)
    return
  }
  try {
    URL.revokeObjectURL(url)
  } catch {
    // 忽略无效或已释放的 Blob URL
  }
}

function flushDeferredBlobUrlRevocations(activeUrl: string) {
  for (const url of Array.from(deferredRevokeBlobUrls)) {
    if (url !== activeUrl && (!activeVideoExportRuntime || activeVideoExportRuntime.mediaUrl !== url)) {
      deferredRevokeBlobUrls.delete(url)
      try {
        URL.revokeObjectURL(url)
      } catch {
        // ignore
      }
    }
  }
}

function cloneDanmakuShallowDeep(d: DanmakuItem): DanmakuItem {
  return {
    id: String(d.id ?? ''),
    layer: Number.isFinite(d.layer) ? d.layer : 0,
    startTime: Number.isFinite(d.startTime) ? d.startTime : 0,
    content: {
      text: String(d.content?.text ?? ''),
      font: String(d.content?.font ?? 'Microsoft YaHei'),
      size: Number.isFinite(d.content?.size) ? d.content.size : 60,
      color: String(d.content?.color ?? '#ffffff'),
      stroke: Boolean(d.content?.stroke)
    },
    transform: {
      start: {
        x: Number.isFinite(d.transform?.start?.x) ? d.transform.start.x : 0,
        y: Number.isFinite(d.transform?.start?.y) ? d.transform.start.y : 0
      },
      end: {
        x: Number.isFinite(d.transform?.end?.x) ? d.transform.end.x : 0,
        y: Number.isFinite(d.transform?.end?.y) ? d.transform.end.y : 0
      },
      zRotate: Number.isFinite(d.transform?.zRotate) ? d.transform.zRotate : 0,
      yRotate: Number.isFinite(d.transform?.yRotate) ? d.transform.yRotate : 0
    },
    opacity: {
      from: Number.isFinite(d.opacity?.from) ? d.opacity.from : 1,
      to: Number.isFinite(d.opacity?.to) ? d.opacity.to : 1
    },
    animation: {
      duration: Number.isFinite(d.animation?.duration) ? d.animation.duration : 1000,
      moveDuration: Number.isFinite(d.animation?.moveDuration) ? d.animation.moveDuration : 500,
      delay: Number.isFinite(d.animation?.delay) ? d.animation.delay : 0,
      easing: d.animation?.easing === 'speeddown' ? 'speeddown' : 'speedup'
    }
  }
}

function serializeBoundedLogExtra(value: unknown): unknown {
  if (value === undefined) return undefined
  const seen = new WeakSet<object>()
  let json: string
  try {
    json = JSON.stringify(value, (_key, currentValue) => {
      if (typeof currentValue === 'bigint') return `${currentValue}n`
      if (currentValue instanceof Error) {
        return {
          name: currentValue.name,
          message: currentValue.message,
          stack: currentValue.stack
        }
      }
      if (currentValue && typeof currentValue === 'object') {
        if (seen.has(currentValue)) return '[Circular]'
        seen.add(currentValue)
      }
      return currentValue
    })
  } catch {
    const text = String(value)
    return text.length > MAX_MCP_LOG_EXTRA_CHARS
      ? `${text.slice(0, MAX_MCP_LOG_EXTRA_CHARS)}... [truncated]`
      : text
  }
  if (json === undefined) return undefined
  if (json.length <= MAX_MCP_LOG_EXTRA_CHARS) {
    try {
      return JSON.parse(json) as unknown
    } catch {
      return json
    }
  }
  return `${json.slice(0, MAX_MCP_LOG_EXTRA_CHARS)}... [truncated ${json.length - MAX_MCP_LOG_EXTRA_CHARS} chars]`
}

export function computeVideoExportStats(progress: ExportProgress, elapsedMs: number) {
  const safeElapsedMs = typeof elapsedMs === 'number' && Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0
  const safeCompleted = typeof progress?.completedFrames === 'number' && Number.isFinite(progress.completedFrames)
    ? Math.max(0, progress.completedFrames)
    : 0
  const safeTotal = typeof progress?.totalFrames === 'number' && Number.isFinite(progress.totalFrames)
    ? Math.max(0, progress.totalFrames)
    : 0

  const averageFrameMs = safeCompleted > 0
    ? safeElapsedMs / safeCompleted
    : null
  let estimatedRemainingMs: number | null = null
  if (
    progress?.stage !== 'preparing' &&
    progress?.stage !== 'finalizing' &&
    safeTotal > 0 &&
    safeCompleted > 0 &&
    averageFrameMs !== null &&
    Number.isFinite(averageFrameMs)
  ) {
    estimatedRemainingMs = safeCompleted >= safeTotal
      ? 0
      : Math.max(0, averageFrameMs * (safeTotal - safeCompleted))
  }
  return { averageFrameMs, estimatedRemainingMs }
}

export function normalizeEvenVideoDimension(value: number, min = 16): number {
  const safeMin = Number.isFinite(min) ? Math.max(2, Math.round(min / 2) * 2) : 16
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return safeMin
  }
  return Math.max(safeMin, Math.round(value / 2) * 2)
}

export function resolveVideoExportDimensions(
  screenWidth: number,
  screenHeight: number,
  widthInput?: number,
  heightInput?: number
): { width: number; height: number } {
  const aspectRatio = screenWidth / screenHeight
  if (!Number.isFinite(aspectRatio) || aspectRatio <= 0) {
    throw new Error('当前工程画布尺寸无效')
  }

  let width: number
  let height: number
  if (widthInput === undefined && heightInput === undefined) {
    width = normalizeEvenVideoDimension(screenWidth)
    height = normalizeEvenVideoDimension(screenHeight)
  } else if (widthInput !== undefined && heightInput === undefined) {
    if (!Number.isInteger(widthInput) || widthInput < 16 || widthInput > 7680) {
      throw new Error('导出宽度必须是 16 到 7680 之间的整数')
    }
    if (widthInput % 2 !== 0) {
      throw new Error('H.264 视频的宽度和高度需要是偶数')
    }
    width = widthInput
    height = normalizeEvenVideoDimension(widthInput / aspectRatio)
  } else if (widthInput === undefined && heightInput !== undefined) {
    if (!Number.isInteger(heightInput) || heightInput < 16 || heightInput > 4320) {
      throw new Error('导出高度必须是 16 到 4320 之间的整数')
    }
    if (heightInput % 2 !== 0) {
      throw new Error('H.264 视频的宽度和高度需要是偶数')
    }
    height = heightInput
    width = normalizeEvenVideoDimension(heightInput * aspectRatio)
  } else {
    width = widthInput!
    height = heightInput!
  }

  if (!Number.isInteger(width) || width < 16 || width > 7680) {
    throw new Error('导出宽度必须是 16 到 7680 之间的偶数')
  }
  if (!Number.isInteger(height) || height < 16 || height > 4320) {
    throw new Error('导出高度必须是 16 到 4320 之间的偶数')
  }
  if (width % 2 !== 0 || height % 2 !== 0) {
    throw new Error('H.264 视频的宽度和高度需要是偶数')
  }
  const outputAspectRatio = width / height
  if (Math.abs(outputAspectRatio - aspectRatio) / aspectRatio > 0.002) {
    throw new Error('导出宽高比例需要与工程画布一致')
  }
  return { width, height }
}

function recordVideoExportSnapshot(snapshot: VideoExportJobSnapshot) {
  if (videoExportJobs.has(snapshot.jobId)) {
    videoExportJobs.delete(snapshot.jobId)
  }
  videoExportJobs.set(snapshot.jobId, snapshot)
  latestVideoExportJobId = snapshot.jobId
  while (videoExportJobs.size > MAX_VIDEO_EXPORT_HISTORY) {
    const oldestKey = videoExportJobs.keys().next().value as string | undefined
    if (!oldestKey) break
    if (oldestKey === activeVideoExportRuntime?.jobId) {
      const active = videoExportJobs.get(oldestKey)!
      videoExportJobs.delete(oldestKey)
      videoExportJobs.set(oldestKey, active)
      continue
    }
    videoExportJobs.delete(oldestKey)
  }
}

async function waitForPromiseWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T | null> {
  if (timeoutMs <= 0) return null
  let timer: number | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<null>((resolve) => {
        timer = window.setTimeout(() => resolve(null), timeoutMs)
      })
    ])
  } finally {
    if (timer !== undefined) {
      window.clearTimeout(timer)
    }
  }
}

let editorApiQueue: Promise<void> = Promise.resolve()
let savedWorkspaceBaseline: WorkspaceProgressBaseline | null = null
let unsubscribeHistoryManager: (() => void) | null = null

async function withEditorOperationLock<T>(task: () => Promise<T>): Promise<T> {
  const previousOperation = editorApiQueue
  let releaseOperation!: () => void
  editorApiQueue = new Promise<void>((resolve) => {
    releaseOperation = resolve
  })
  await previousOperation
  try {
    return await task()
  } finally {
    releaseOperation()
  }
}

type SavePickerAcceptType = {
  description: string
  accept: Record<string, string[]>
}

type SavePickerWindow = Window & {
  showSaveFilePicker?: (options?: {
    suggestedName?: string
    types?: SavePickerAcceptType[]
  }) => Promise<{
    createWritable: () => Promise<{
      write: (data: Blob | string) => Promise<void>
      close: () => Promise<void>
    }>
  }>
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)

  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()

  URL.revokeObjectURL(url)
}

function acceptTypeToSaveFileFilters(acceptType: SavePickerAcceptType): SaveFileFilter[] {
  const extensions = Array.from(
    new Set(
      Object.values(acceptType.accept ?? {})
        .flat()
        .map(ext => ext.trim().replace(/^\./, ''))
        .filter(Boolean)
    )
  )
  if (extensions.length === 0) return []
  return [
    {
      description: acceptType.description,
      extensions
    }
  ]
}

export async function saveBlobWithFallback(
  blob: Blob,
  filename: string,
  acceptType: SavePickerAcceptType
): Promise<boolean> {
  if (isTauriRuntime()) {
    let targetPath: string | null = null
    let dialogSucceeded = false

    try {
      targetPath = await chooseSaveFilePath({
        defaultFileName: filename,
        filters: acceptTypeToSaveFileFilters(acceptType)
      })
      dialogSucceeded = true
    } catch (error) {
      useNoticeStore().log('[保存] 原生保存对话框不可用，回退到浏览器保存', 'warn', error)
    }

    if (dialogSucceeded) {
      if (!targetPath) {
        return false
      }

      try {
        const bytes = new Uint8Array(await blob.arrayBuffer())
        await writeSavedFile(targetPath, bytes)
        return true
      } catch (error) {
        useNoticeStore().alert('保存文件失败:', 'error', '保存失败', error)
        return false
      }
    }
  }

  const savePickerWindow = window as SavePickerWindow

  if (typeof savePickerWindow.showSaveFilePicker !== 'function') {
    triggerBlobDownload(blob, filename)
    return true
  }

  try {
    const fileHandle = await savePickerWindow.showSaveFilePicker({
      suggestedName: filename,
      types: [acceptType]
    })
    const writable = await fileHandle.createWritable()
    await writable.write(blob)
    await writable.close()
    return true
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return false
    }

    useNoticeStore().log(`'[保存] File System Access API 保存失败，回退到 Blob 下载'`, 'warn', error)
    triggerBlobDownload(blob, filename)
    return true
  }
}

function isDanmakuLike(value: unknown): value is DanmakuItem {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false

  const candidate = value as Record<string, any>
  return (
    typeof candidate.startTime === 'number' &&
    Number.isFinite(candidate.startTime) &&
    candidate.content && typeof candidate.content === 'object' && !Array.isArray(candidate.content) &&
    candidate.transform && typeof candidate.transform === 'object' && !Array.isArray(candidate.transform) &&
    candidate.transform.start && typeof candidate.transform.start === 'object' &&
    candidate.transform.end && typeof candidate.transform.end === 'object' &&
    candidate.opacity && typeof candidate.opacity === 'object' && !Array.isArray(candidate.opacity) &&
    candidate.animation && typeof candidate.animation === 'object' && !Array.isArray(candidate.animation)
  )
}

function extractDanmakusFromParsedJson(parsed: unknown): DanmakuItem[] | null {
  if (Array.isArray(parsed)) {
    const danmakus = parsed.filter(isDanmakuLike)
    return danmakus.length > 0 ? (danmakus as DanmakuItem[]) : null
  }

  if (parsed && typeof parsed === 'object') {
    const record = parsed as Record<string, any>

    if (Array.isArray(record.danmakus)) {
      const danmakus = record.danmakus.filter(isDanmakuLike)
      return danmakus.length > 0 ? (danmakus as DanmakuItem[]) : null
    }

    if (isDanmakuLike(record)) {
      return [record as DanmakuItem]
    }
  }

  return null
}

function tryParseDanmakusJson(text: string): DanmakuItem[] | null {
  const parsed = JSON.parse(text)
  return extractDanmakusFromParsedJson(parsed)
}

const DANMAKU_TEMPLATES_STORAGE_KEY = 'm7-editor-danmaku-templates'
const GLOBAL_SETTINGS_STORAGE_KEY = 'm7-editor-global-settings'
const LEGACY_TEMPLATE_REPLACEMENT_KEY = 'm7-editor-danmaku-template-replacement'
let globalSettingsSaveQueue = Promise.resolve()

function readLocalDanmakuTemplates(): DanmakuTemplateRecord[] {
  try {
    const saved = localStorage.getItem(DANMAKU_TEMPLATES_STORAGE_KEY)
    const parsed: unknown = saved ? JSON.parse(saved) : []
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is DanmakuTemplateRecord => (
      Boolean(item) &&
      typeof item === 'object' &&
      !Array.isArray(item) &&
      typeof (item as DanmakuTemplateRecord).name === 'string' &&
      Array.isArray((item as DanmakuTemplateRecord).danmakus)
    ))
  } catch {
    return []
  }
}

function writeLocalDanmakuTemplates(templates: DanmakuTemplateRecord[]) {
  try {
    localStorage.setItem(DANMAKU_TEMPLATES_STORAGE_KEY, JSON.stringify(templates))
  } catch (error) {
    throw new Error(`保存本地弹幕模板失败: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function readLocalGlobalSettings(): Partial<GlobalSettings> {
  try {
    const raw = localStorage.getItem(GLOBAL_SETTINGS_STORAGE_KEY)
    const parsed: unknown = JSON.parse(raw || '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const record = parsed as Record<string, unknown>
    let needsCleanup = false
    if ('aggressiveOptimization' in record) {
      delete record.aggressiveOptimization
      needsCleanup = true
    }
    const settings = record as Partial<GlobalSettings>
    if (typeof settings.replaceDefaultDanmakuWithTemplate !== 'boolean') {
      const legacyFlag = localStorage.getItem(LEGACY_TEMPLATE_REPLACEMENT_KEY)
      settings.replaceDefaultDanmakuWithTemplate = legacyFlag === 'true'
      if (legacyFlag !== null) {
        try {
          localStorage.removeItem(LEGACY_TEMPLATE_REPLACEMENT_KEY)
        } catch {
          // ignore
        }
        needsCleanup = true
      }
    }
    if (settings.autoSaveInterval === undefined) {
      const legacyInterval = localStorage.getItem(LEGACY_AUTOSAVE_INTERVAL_KEY)
      if (legacyInterval !== null) {
        settings.autoSaveInterval = parseAutoSaveInterval(legacyInterval)
        try {
          localStorage.removeItem(LEGACY_AUTOSAVE_INTERVAL_KEY)
        } catch {
          // ignore
        }
        needsCleanup = true
      }
    }
    if (needsCleanup && raw !== null) {
      try {
        localStorage.setItem(GLOBAL_SETTINGS_STORAGE_KEY, JSON.stringify(record))
      } catch {
        // 忽略存储配额错误
      }
    }
    return settings
  } catch {
    try {
      const legacyInterval = localStorage.getItem(LEGACY_AUTOSAVE_INTERVAL_KEY)
      return {
        replaceDefaultDanmakuWithTemplate: localStorage.getItem(LEGACY_TEMPLATE_REPLACEMENT_KEY) === 'true',
        ...(legacyInterval !== null ? { autoSaveInterval: parseAutoSaveInterval(legacyInterval) } : {})
      }
    } catch {
      return {}
    }
  }
}

function buildLocalGlobalSettings(): GlobalSettings {
  const saved = readLocalGlobalSettings()
  const mode = saved.danmakuDuration?.mode === 'multiplier' ? 'multiplier' : 'ms'
  const durationValue = typeof saved.danmakuDuration?.value === 'number'
    && Number.isFinite(saved.danmakuDuration.value)
    && saved.danmakuDuration.value > 0
    ? saved.danmakuDuration.value
    : 1000
  const videoExportContainer = normalizeExportContainer(saved.videoExportContainer)
  return {
    playheadStepMs: typeof saved.playheadStepMs === 'number'
      && Number.isFinite(saved.playheadStepMs)
      && saved.playheadStepMs > 0
      ? saved.playheadStepMs
      : 16.666667,
    danmakuDuration: {
      mode,
      value: durationValue
    },
    selectedDanmakuTemplateName: saved.selectedDanmakuTemplateName || null,
    replaceDefaultDanmakuWithTemplate: Boolean(saved.replaceDefaultDanmakuWithTemplate),
    useWebglVideoExport: typeof saved.useWebglVideoExport === 'boolean'
      ? saved.useWebglVideoExport
      : true,
    videoExportEncoder: normalizeExportEncoderMode(saved.videoExportEncoder),
    videoExportContainer,
    videoExportCodec: normalizeVideoCodecForContainer(videoExportContainer, saved.videoExportCodec),
    previewRenderer: saved.previewRenderer === 'dom' ? 'dom' : 'webgl',
    autoSaveInterval: parseAutoSaveInterval(saved.autoSaveInterval)
  }
}

function sanitizeJsonExportFilename(name?: string | null): string {
  if (typeof name !== 'string') return 'project.json'
  const trimmed = name.trim().replace(/\.json$/i, '')
  const sanitized = trimmed.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/^[.\s]+|[.\s]+$/g, '')
  return sanitized ? `${sanitized}.json` : 'project.json'
}

function normalizeDanmakuTemplateName(name: string): string {
  return name
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .trim()
    .replace(/^\.+|\.+$/g, '')
}

function isValidTemplateDanmaku(value: unknown): value is DanmakuItem {
  if (!isDanmakuLike(value)) return false
  const danmaku = value as Record<string, any>
  const isFiniteNumber = (candidate: unknown) => typeof candidate === 'number' && Number.isFinite(candidate)
  const content = danmaku.content
  const transform = danmaku.transform
  const opacity = danmaku.opacity
  const animation = danmaku.animation

  return typeof danmaku.id === 'string' && isFiniteNumber(danmaku.startTime) && isFiniteNumber(danmaku.layer) &&
    typeof content.text === 'string' && typeof content.font === 'string' &&
    isFiniteNumber(content.size) && typeof content.color === 'string' && typeof content.stroke === 'boolean' &&
    isFiniteNumber(transform.start?.x) && isFiniteNumber(transform.start?.y) &&
    isFiniteNumber(transform.end?.x) && isFiniteNumber(transform.end?.y) &&
    isFiniteNumber(transform.zRotate) && isFiniteNumber(transform.yRotate) &&
    isFiniteNumber(opacity.from) && isFiniteNumber(opacity.to) &&
    (animation.duration === undefined || isFiniteNumber(animation.duration)) &&
    isFiniteNumber(animation.moveDuration) && isFiniteNumber(animation.delay) &&
    (animation.easing === 'speedup' || animation.easing === 'speeddown')
}

function normalizeMcpDanmakuDrafts(input: unknown, defaultDuration: number): DanmakuItem[] {
  if (!Array.isArray(input) || input.length === 0) throw new Error('请提供至少一条弹幕对象')
  return input.map((value, index) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error(`第 ${index + 1} 条弹幕必须是对象`)
    }
    let draft: Record<string, any>
    try {
      draft = JSON.parse(JSON.stringify(value)) as Record<string, any>
    } catch {
      throw new Error(`第 ${index + 1} 条弹幕无法序列化`)
    }
    if (!draft.animation || typeof draft.animation !== 'object' || Array.isArray(draft.animation)) {
      throw new Error(`第 ${index + 1} 条弹幕缺少 animation 对象`)
    }
    if (!Number.isFinite(draft.animation.duration)) draft.animation.duration = defaultDuration
    draft.id = '__mcp_pending_id__'
    if (!isValidTemplateDanmaku(draft)) {
      throw new Error(`第 ${index + 1} 条弹幕结构无效；需要 content、transform、opacity 和完整的 animation 字段`)
    }
    if (draft.startTime < 0 || draft.layer < 0 || draft.animation.duration <= 0) {
      throw new Error(`第 ${index + 1} 条弹幕的时间、层级和持续时间必须是有效的非负值，持续时间须大于 0`)
    }
    if (draft.content.size <= 0 || Math.round(draft.content.size) < 1) {
      throw new Error(`第 ${index + 1} 条弹幕的字体大小必须大于 0`)
    }
    const normalizedColor = normalizeColor(draft.content.color)
    if (!normalizedColor) {
      throw new Error(`第 ${index + 1} 条弹幕的颜色格式无效，应为 #RRGGBB 或 rgb(...)`)
    }
    if (draft.opacity.from < 0 || draft.opacity.from > 1 || draft.opacity.to < 0 || draft.opacity.to > 1) {
      throw new Error(`第 ${index + 1} 条弹幕的透明度必须在 0 到 1 之间`)
    }
    if (draft.animation.moveDuration < 0 || draft.animation.delay < 0) {
      throw new Error(`第 ${index + 1} 条弹幕的运动时间和延迟不能为负数`)
    }
    draft.id = ''
    draft.startTime = Math.round(draft.startTime)
    draft.layer = Math.round(draft.layer)
    draft.content.size = Math.round(draft.content.size)
    draft.content.color = normalizedColor
    return draft as DanmakuItem
  })
}

export function parsePastedDanmakusText(text: string): DanmakuItem[] {
  const trimmed = text.trim().replace(/^\uFEFF/, '')
  if (!trimmed) {
    throw new Error('剪贴板内容为空')
  }

  const sanitized = trimmed.replace(/,\s*([}\]])/g, '$1')
  const wrappedAsArray = `[${sanitized.replace(/^\s*,+|,+\s*$/g, '')}]`

  const candidates = Array.from(new Set([
    trimmed,
    sanitized,
    wrappedAsArray
  ]))

  let lastError: unknown = null

  for (const candidate of candidates) {
    try {
      const danmakus = tryParseDanmakusJson(candidate)
      if (danmakus && danmakus.length > 0) {
        return JSON.parse(JSON.stringify(danmakus)) as DanmakuItem[]
      }
    } catch (error) {
      lastError = error
    }
  }

  if (lastError instanceof Error) {
    throw lastError
  }

  throw new Error('粘贴数据中未找到可用的弹幕')
}

export const useEditorStore = defineStore('editor', {
  state: () => {
    const savedGlobalSettings = isTauriRuntime() ? null : buildLocalGlobalSettings()
    const defaultDanmakus: DanmakuItem[] = [
      {
        id: '1',
        layer: 0,
        startTime: 0,
        content: {
          text: '欢迎使用m7编辑器',
          font: 'Microsoft YaHei',
          size: 60,
          color: '#ffffff',
          stroke: false
        },
        transform: {
          start: { x: 130, y: 180 },
          end: { x: 130, y: 180 },
          zRotate: 0,
          yRotate: 0
        },
        opacity: { from: 1, to: 1 },
        animation: {
          duration: 2000,
          moveDuration: 500,
          delay: 0,
          easing: 'speedup'
        }
      },
      {
        id: '2',
        layer: 0,
        startTime: 2000,
        content: {
          text: '欢迎使用m7编辑器',
          font: 'Microsoft YaHei',
          size: 60,
          color: '#ffffff',
          stroke: false
        },
        transform: {
          start: { x: 130, y: 180 },
          end: { x: 800, y: 180 },
          zRotate: 0,
          yRotate: 0
        },
        opacity: { from: 1, to: 0 },
        animation: {
          duration: 500,
          moveDuration: 500,
          delay: 0,
          easing: 'speedup'
        }
      }
    ]
    const initialScreenWidth = 800
    const initialScreenHeight = 450
    const initialScreenScale = Math.max(10, Math.round(window.innerHeight / initialScreenHeight * 100 * 0.55))
    const initialMaxLayers = 100
    const initialTimelineScale = 0.1

    return {
      version: '2.1.0',
      InitializationPhase: true,
      showProjectManager: true,
      projectMode: 'single' as 'single' | 'folder',
      activeFolderProjectPath: '',
      activeFolderProjectConfig: null as FolderProjectConfig | null,
      pendingFolderMediaPath: '',
      fileSystemState: null as FileSystemState | null,
      mediaUrl: '',
      mediaDuration: 0,
      mediaElement: null as HTMLMediaElement | null,
      mediaFilePath: '',

      danmakus: defaultDanmakus,
      danmakusRevision: 0,
      selectedIds: [] as string[],
      currentTime: 0,
      seekVersion: 0,
      timelineScale: initialTimelineScale,
      timelineOffset: 0,
      timelineScrollTop: 0,
      playing: false,
      playbackRate: readSavedPlaybackRate(),
      previewRenderer: (savedGlobalSettings?.previewRenderer === 'dom' ? 'dom' : 'webgl') as PreviewRendererMode,
      // 屏幕录制模式
      screenRecordingMode: false,
      // 快捷键配置：播放头移动的步长（毫秒）
      playheadStepMs: savedGlobalSettings?.playheadStepMs ?? 16.666667,  // 默认60fps对应的毫秒值
      globalSettingsLoaded: false,
      // 弹幕生存时间配置
      danmakuDuration: savedGlobalSettings
        ? { ...savedGlobalSettings.danmakuDuration }
        : {
            mode: 'ms' as 'ms' | 'multiplier',
            value: 1000
          },
      // 播放器与 XML 导出设置
      screenWidth: initialScreenWidth,
      screenHeight: initialScreenHeight,
      screenScale: initialScreenScale,
      maxLayers: initialMaxLayers,
      exportXmlAsRatio: false,
      importXmlDurationOffsetEnabled: true,
      exportXmlDurationOffsetEnabled: true,
      allowNegativeValues: false,
      showCreationTools: false,
      showCharArtGenerator: false,
      showAnimationBaker: false,
      showTemplateManager: false,
      showSpecialCharPicker: false,
      showSubtitleImporter: false,
      showSettingsPanel: false,
      activeSettingsTab: 'general' as SettingsPanelTab,
      showBasExport: false,
      showHistoryPanel: false,
      showOutlineDrawer: false,
      trackSettings: {} as TrackSettingsMap,
      trackSettingsRevision: 0,
      danmakuGroups: [] as DanmakuGroup[],
      groupsRevision: 0,
      historySnapshotsMeta: historyManager.listSnapshots() as HistorySnapshotSummary[],
      historyCurrentIndex: historyManager.getState().currentIndex,
      autoSaveInterval: parseAutoSaveInterval(savedGlobalSettings?.autoSaveInterval) as AutoSaveIntervalOption,
      lastAutoSavedAt: 0,
      pendingRecoverySnapshot: null as AutoSaveRecoverySnapshot | null,
      danmakuTemplates: [] as DanmakuTemplateRecord[],
      selectedDanmakuTemplateName: savedGlobalSettings?.selectedDanmakuTemplateName || '',
      replaceDefaultDanmakuWithTemplate: savedGlobalSettings?.replaceDefaultDanmakuWithTemplate || false,
      useWebglVideoExport: typeof savedGlobalSettings?.useWebglVideoExport === 'boolean'
        ? savedGlobalSettings.useWebglVideoExport
        : true,
      videoExportEncoder: normalizeExportEncoderMode(savedGlobalSettings?.videoExportEncoder) as ExportEncoderMode,
      videoExportContainer: normalizeExportContainer(savedGlobalSettings?.videoExportContainer) as ExportContainer,
      videoExportCodec: normalizeVideoCodecForContainer(
        normalizeExportContainer(savedGlobalSettings?.videoExportContainer),
        savedGlobalSettings?.videoExportCodec
      ) as ExportVideoCodec,
      videoExport: {
        activeJobId: null as string | null,
        source: null as 'ui' | 'mcp' | null,
        status: 'idle' as 'idle' | VideoExportStatus,
        outputPath: '' as string,
        delivery: null as ExportOutputDelivery | null,
        encoder: null as ResolvedVideoEncoder | null,
        encoderMode: 'auto' as ExportEncoderMode,
        container: 'mp4' as ExportContainer,
        codec: 'avc' as ExportVideoCodec,
        useWebgl: true,
        startMs: 0,
        endMs: 0,
        fps: 60,
        quality: 'very-high' as ExportQuality,
        width: 1920,
        height: 1080,
        progress: {
          completedFrames: 0,
          totalFrames: 0,
          percent: 0,
          stage: 'preparing'
        } as ExportProgress,
        elapsedMs: 0,
        startedAt: 0,
        finishedAt: 0,
        error: ''
      },
      danmakuTemplatesLoaded: false,
      creationToolPresets: [] as CreationToolPresetRecord[],
      creationToolPresetsLoaded: false,
      showSpectrogram: false,
      spectrogramColorScheme: 'default',
      spectrogramCustomColor: '#00bbff',
      danmakuColorForBlock: false,
      timelineMarkers: [] as TimelineMarker[],
      timelineBpm: createDefaultTimelineBpm() as TimelineBpmConfig,
      timelineLoop: createDefaultTimelineLoop() as TimelineLoopRange,
      showWaveform: false,
      waveformColor: DEFAULT_WAVEFORM_COLOR,
      // 导入完成时间戳：用于触发缓冲池重构
      importTimestamp: 0,
      // 时间轴拖动/缩放期间的轻量实时预览覆盖层（markRaw，避免触发 danmakus 深度响应式）
      timelineDragPreview: null as TimelineDragPreview | null,
      // _applyDeepPatch 防抖计时器
      _applyDeepPatchDebounceTimer: null as ReturnType<typeof setTimeout> | null,
      // moveSelectedLayers 防抖计时器
      _moveSelectedLayersDebounceTimer: null as ReturnType<typeof setTimeout> | null
    }
  },

  getters: {
    /**
     * 获取选中的弹幕列表
     */
    getSelectedDanmakus(): DanmakuItem[] {
      if (this.selectedIds.length === 0 || this.danmakus.length === 0) return []
      const selectedSet = new Set(this.selectedIds)
      return this.danmakus.filter((d: DanmakuItem) => selectedSet.has(d.id))
    },

    /**
     * 获取选中弹幕的数量
     */
    selectedCount(): number {
      return this.selectedIds.length
    },

    danmakuGroupMap(): Map<string, DanmakuGroup> {
      void this.groupsRevision
      return buildDanmakuToGroupMap(this.danmakuGroups)
    },

    hasAnySoloTrack(): boolean {
      void this.trackSettingsRevision
      return hasAnySoloTrack(this.trackSettings)
    },

    hasAnyHiddenTrack(): boolean {
      void this.trackSettingsRevision
      return hasAnyHiddenTrack(this.trackSettings)
    },

    hasAnyLockedTrack(): boolean {
      void this.trackSettingsRevision
      return hasAnyLockedTrack(this.trackSettings)
    },

    canUndo(): boolean {
      return this.historyCurrentIndex > 0
    },

    canRedo(): boolean {
      return this.historyCurrentIndex >= 0 && this.historyCurrentIndex < this.historySnapshotsMeta.length - 1
    },

    hasLockedSelectedDanmakus(): boolean {
      void this.trackSettingsRevision
      return getLockedDanmakusFromIds(this.danmakus, this.selectedIds, this.trackSettings).length > 0
    }
  },

  actions: {
    resolveMcpTargetIds(
      target?: { select?: string; ids?: string[] },
      options?: { requireTarget?: boolean; allowMissingIds?: boolean }
    ): string[] {
      const hasSelect = typeof target?.select === 'string' && target.select.trim().length > 0
      const hasIds = target?.ids !== undefined
      if (hasSelect && hasIds) {
        throw new Error('select 与 ids 不能同时传入')
      }
      if (hasIds) {
        if (!Array.isArray(target!.ids) || !target!.ids.every((id) => typeof id === 'string')) {
          throw new Error('弹幕 ID 必须是字符串数组')
        }
        const unique = [...new Set(target!.ids.map((id) => id.trim()).filter(Boolean))]
        if (!unique.length) {
          throw new Error('弹幕 ID 列表不能为空')
        }
        const existing = new Set<string>(this.danmakus.map((item: DanmakuItem) => item.id))
        if (!options?.allowMissingIds) {
          const missing = unique.filter((id) => !existing.has(id))
          if (missing.length > 0) {
            const sample = missing.slice(0, 5).join(', ')
            throw new Error(`指定的部分弹幕不存在（${sample}${missing.length > 5 ? ' 等' : ''}），未执行操作`)
          }
          return unique
        }
        return unique.filter((id) => existing.has(id))
      }
      if (hasSelect) {
        const matches = parseSelectionCommand(target!.select!, {
          groups: this.danmakuGroups,
          trackSettings: this.trackSettings
        })
        const uiSelecting = new Set<string>(this.selectedIds)
        return (this.danmakus as DanmakuItem[])
          .filter((item) => matches(item, uiSelecting))
          .map((item) => item.id)
      }
      if (options?.requireTarget) {
        throw new Error('请传入 select 筛选命令或 ids / idsPath 指定操作目标弹幕')
      }
      return (this.danmakus as DanmakuItem[]).map((item) => item.id)
    },

    async applyFieldUpdate(
      field: string,
      method: EditorApiMethod,
      options?: { fromMcp?: boolean; select?: string; ids?: string[]; allowNegative?: boolean }
    ): Promise<EditorApiResult> {
      return withEditorOperationLock(async () => {
      this._flushPendingHistoryTimers()
      const fromMcp = options?.fromMcp === true
      const emptyResult = {
        changedIds: [],
        createdIds: [],
        selectedIds: fromMcp ? [] : [...this.selectedIds],
        warnings: [] as string[]
      }

      if (field === '@history.undo' || field === '@history.redo') {
        const historyState = historyManager.getState()
        if (field === '@history.undo' && !historyState.canUndo) {
          return { ok: false, code: 'NO_UNDO', message: '没有可撤销的操作', ...emptyResult }
        }
        if (field === '@history.redo' && !historyState.canRedo) {
          return { ok: false, code: 'NO_REDO', message: '没有可重做的操作', ...emptyResult }
        }
        const prevHumanSelection = [...this.selectedIds]
        const before = new Map<string, string>(this.danmakus.map((item: DanmakuItem) => [item.id, JSON.stringify(item)] as [string, string]))
        field === '@history.undo' ? this.undo() : this.redo()
        if (fromMcp) {
          const validIds = new Set<string>(this.danmakus.map((item: DanmakuItem) => item.id))
          this.selectedIds = prevHumanSelection.filter((id) => validIds.has(id))
        }
        const after = new Map<string, string>(this.danmakus.map((item: DanmakuItem) => [item.id, JSON.stringify(item)] as [string, string]))
        const changedIds = [...new Set([...before.keys(), ...after.keys()])].filter((id) => before.get(id) !== after.get(id))
        return {
          ok: true,
          changedIds,
          createdIds: [...after.keys()].filter((id) => !before.has(id)),
          selectedIds: fromMcp ? [] : [...this.selectedIds],
          warnings: []
        }
      }

      try {
        const methodParams = method && typeof method === 'object' ? method as Record<string, unknown> : {}

        if (field === '@danmaku.create') {
          if (methodParams.relativeToCurrentTime !== undefined) {
            throw new Error('不再支持 relativeToCurrentTime，请改为传入具体的 alignToTimeMs（毫秒）或省略以保留绝对 startTime')
          }
          if (
            methodParams.alignToTimeMs !== undefined &&
            (typeof methodParams.alignToTimeMs !== 'number' || !Number.isFinite(methodParams.alignToTimeMs) || methodParams.alignToTimeMs < 0)
          ) {
            throw new Error('alignToTimeMs 必须是非负有限数字')
          }
          const drafts = normalizeMcpDanmakuDrafts(methodParams.danmakus, this.getDefaultDanmakuDuration())
          historyManager.ensureBaseline(this.danmakus, 'MCP 编辑前的状态')
          const alignToTimeMs = methodParams.alignToTimeMs as number | undefined
          let created: DanmakuItem[]
          if (alignToTimeMs !== undefined) {
            created = this.insertDanmakus(drafts, 'MCP 创建弹幕', true, alignToTimeMs, !fromMcp)
          } else {
            const usedIds = new Set(this.danmakus.map((item: DanmakuItem) => item.id))
            let nextId = this.danmakus.reduce((max: number, item: DanmakuItem) => {
              const numericId = /^\d+$/.test(item.id) ? Number.parseInt(item.id, 10) : NaN
              return Number.isFinite(numericId) ? Math.max(max, numericId) : max
            }, 0)
            created = drafts.map((draft) => {
              do {
                ++nextId
              } while (usedIds.has(String(nextId)))
              const id = String(nextId)
              usedIds.add(id)
              return { ...draft, id }
            })
            this.danmakus.push(...created)
            this.markDanmakusDirty()
            if (!fromMcp) {
              this.selectedIds = created.map((item) => item.id)
            }
            historyManager.recordSnapshot(this.danmakus, `MCP 创建弹幕${created.length}条`, true)
          }
          return {
            ok: true,
            changedIds: [],
            createdIds: created.map((item) => item.id),
            selectedIds: fromMcp ? [] : [...this.selectedIds],
            warnings: []
          }
        }

        if (field === '@danmaku.delete') {
          let requestedIds: string[]
          if (fromMcp) {
            const explicitIds = options?.ids ?? (methodParams.ids !== undefined ? methodParams.ids as string[] : undefined)
            const explicitSelect = options?.select ?? (typeof methodParams.select === 'string' ? methodParams.select : undefined)
            requestedIds = this.resolveMcpTargetIds(
              { select: explicitSelect, ids: explicitIds },
              { requireTarget: true }
            )
            if (!requestedIds.length) {
              return { ok: false, code: 'NO_MATCH', message: '目标筛选条件未匹配到任何弹幕，未删除任何弹幕', ...emptyResult }
            }
          } else {
            const resolved = methodParams.ids === undefined
              ? [...this.selectedIds]
              : Array.isArray(methodParams.ids) && methodParams.ids.every((id) => typeof id === 'string')
                ? [...new Set(methodParams.ids as string[])]
                : null
            if (resolved === null) throw new Error('弹幕 ID 必须是字符串数组')
            if (!resolved.length) throw new Error('没有指定要删除的弹幕，也没有选中弹幕')
            requestedIds = resolved
          }
          const requested = new Set(requestedIds)
          const found = this.danmakus.filter((item: DanmakuItem) => requested.has(item.id))
          if (found.length !== requested.size) throw new Error('指定的部分弹幕不存在，未删除任何弹幕')
          if (!fromMcp) {
            const lockedItems = getLockedDanmakusFromIds(this.danmakus, requestedIds, this.trackSettings)
            if (lockedItems.length > 0) {
              return {
                ok: false,
                code: 'TRACK_LOCKED',
                message: `所选弹幕位于已锁定轨道（${formatLockedTracksSummary(lockedItems, this.trackSettings)}），无法删除，请先解锁对应轨道`,
                ...emptyResult
              }
            }
          }
          historyManager.ensureBaseline(this.danmakus, 'MCP 删除前的状态')
          this.danmakus = this.danmakus.filter((item: DanmakuItem) => !requested.has(item.id))
          this.markDanmakusDirty()
          this.selectedIds = this.selectedIds.filter((id: string) => !requested.has(id))
          this.pruneDanmakuGroups()
          historyManager.recordSnapshot(this.danmakus, `MCP 删除弹幕${found.length}条`, true)
          return {
            ok: true,
            changedIds: found.map((item: DanmakuItem) => item.id),
            createdIds: [],
            selectedIds: fromMcp ? [] : [...this.selectedIds],
            warnings: []
          }
        }

        if (field === '@editor.settings') {
          if (!method || typeof method !== 'object' || Array.isArray(method)) throw new Error('编辑器设置必须是对象')
          const settings = method as Record<string, unknown>
          const numericKeys = new Set(['screenWidth', 'screenHeight', 'maxLayers'])
          const booleanKeys = new Set(['exportXmlAsRatio', 'exportXmlDurationOffsetEnabled', 'allowNegativeValues'])
          const unknownKey = Object.keys(settings).find((key) => !numericKeys.has(key) && !booleanKeys.has(key))
          if (unknownKey) throw new Error(`不支持的编辑器设置：${unknownKey}`)
          if (!Object.keys(settings).length) {
            throw new Error('请至少提供 screenWidth、screenHeight、maxLayers、exportXmlAsRatio、exportXmlDurationOffsetEnabled 或 allowNegativeValues')
          }
          for (const [key, value] of Object.entries(settings)) {
            if (numericKeys.has(key)) {
              if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${key} 必须是有限数字`)
            } else if (booleanKeys.has(key)) {
              if (typeof value !== 'boolean') throw new Error(`${key} 必须是布尔值`)
            }
          }

          const warnings: string[] = []
          const width = typeof settings.screenWidth === 'number' ? settings.screenWidth : this.screenWidth
          const height = typeof settings.screenHeight === 'number' ? settings.screenHeight : this.screenHeight
          if (width < 10 || height < 10) warnings.push('屏幕宽高最小值为 10')
          if (typeof settings.screenWidth === 'number' || typeof settings.screenHeight === 'number') {
            this.setScreenSize(width, height)
          }
          if (typeof settings.maxLayers === 'number') {
            if (settings.maxLayers < 1) warnings.push('最大层数最小值为 1')
            this.setMaxLayers(settings.maxLayers)
            if (this.maxLayers > Math.max(1, Math.round(settings.maxLayers))) {
              warnings.push(`当前已有弹幕使用到第 ${this.maxLayers} 层，最大层数未能调低到请求值`)
            }
          }
          if (typeof settings.exportXmlAsRatio === 'boolean') {
            this.exportXmlAsRatio = settings.exportXmlAsRatio
          }
          if (typeof settings.exportXmlDurationOffsetEnabled === 'boolean') {
            this.exportXmlDurationOffsetEnabled = settings.exportXmlDurationOffsetEnabled
          }
          if (typeof settings.allowNegativeValues === 'boolean') {
            this.allowNegativeValues = settings.allowNegativeValues
          }
          return { ok: true, ...emptyResult, warnings }
        }

        if (fromMcp && field === '@selection.filter') {
          throw new Error('MCP 已移除界面选区修改接口，请在具体编辑/查询工具中直接传入 select 或 ids')
        }

        const isSelectionOnlyCommand = field === '@selection.filter' || (
          field === '@toolbar.command' &&
          typeof methodParams.command === 'string' &&
          /^\/s\b/i.test(methodParams.command.trim())
        )
        if (!fromMcp && !isSelectionOnlyCommand && this.selectedIds.length > 0) {
          const lockedItems = getLockedDanmakusFromIds(this.danmakus, this.selectedIds, this.trackSettings)
          if (lockedItems.length > 0) {
            return {
              ok: false,
              code: 'TRACK_LOCKED',
              message: `所选弹幕位于已锁定轨道（${formatLockedTracksSummary(lockedItems, this.trackSettings)}），无法编辑，请先解锁对应轨道`,
              ...emptyResult
            }
          }
        }

        let workingTargetIds: string[]
        if (fromMcp) {
          workingTargetIds = this.resolveMcpTargetIds(
            { select: options?.select, ids: options?.ids },
            { requireTarget: true }
          )
          if (workingTargetIds.length === 0) {
            return {
              ok: false,
              code: 'NO_MATCH',
              message: '目标筛选条件未匹配到任何弹幕',
              ...emptyResult
            }
          }
        } else {
          workingTargetIds = [...this.selectedIds]
        }

        const awaitsMeasurement = field === '@toolbar.center'
          || (field === '@toolbar.split' && methodParams.mode === 'letter')
        const startingDanmakus = awaitsMeasurement ? JSON.stringify(this.danmakus) : null
        const startingSelection = awaitsMeasurement && !fromMcp ? JSON.stringify(this.selectedIds) : null
        const outcome = await applyEditorApi({
          danmakus: this.danmakus,
          selectedIds: workingTargetIds,
          ...(fromMcp ? {} : { currentTime: this.currentTime }),
          screenWidth: this.screenWidth,
          screenHeight: this.screenHeight,
          maxLayers: this.maxLayers,
          allowNegativeValues: fromMcp && typeof options?.allowNegative === 'boolean'
            ? options.allowNegative
            : this.allowNegativeValues,
          groups: this.danmakuGroups,
          trackSettings: this.trackSettings,
          generateId: () => this.generateNewId(),
          measureDanmakus
        }, field, method)

        if (awaitsMeasurement && (
          JSON.stringify(this.danmakus) !== startingDanmakus
          || (!fromMcp && JSON.stringify(this.selectedIds) !== startingSelection)
        )) {
          return {
            ok: false,
            code: 'CONCURRENT_MODIFICATION',
            message: '编辑期间工程或选择发生变化，请重试',
            changedIds: [],
            createdIds: [],
            selectedIds: fromMcp ? [] : [...this.selectedIds],
            warnings: []
          }
        }

        if (outcome.changedIds.length > 0 || outcome.createdIds.length > 0) {
          historyManager.ensureBaseline(this.danmakus)
          historyManager.recordSnapshot(this.danmakus, '统一 API 操作前的编辑', true)
          this.danmakus = outcome.danmakus
          this.markDanmakusDirty()
          if (outcome.createdSourceIds) {
            this.inheritDanmakuGroups(outcome.createdSourceIds)
          }
          historyManager.recordSnapshot(this.danmakus, outcome.historyLabel || `字段更新：${field}`, true)
          const fieldsToCheck = outcome.changedFields?.length
            ? outcome.changedFields
            : outcome.changedField
              ? [outcome.changedField]
              : []
          if (!fromMcp && fieldsToCheck.length && outcome.changedIds.length > 0) {
            const danmakuMap = new Map<string, DanmakuItem>(
              (this.danmakus as DanmakuItem[]).map((danmaku) => [danmaku.id, danmaku])
            )
            for (let i = outcome.changedIds.length - 1; i >= 0; i -= 1) {
              const id = outcome.changedIds[i]
              const item = danmakuMap.get(id)
              if (item) {
                const patch: Record<string, unknown> = {}
                for (const changedPath of fieldsToCheck) {
                  patch[changedPath] = changedPath.split('.').reduce((current: any, key) => current?.[key], item as any)
                }
                this._checkAndMovePlayhead(patch, id)
                break
              }
            }
          }
        }
        if (!fromMcp) {
          this.selectedIds = outcome.selectedIds
        }
        return {
          ok: true,
          changedIds: outcome.changedIds,
          createdIds: outcome.createdIds,
          selectedIds: fromMcp ? outcome.selectedIds : [...this.selectedIds],
          warnings: outcome.warnings
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        const code = message.includes('测量')
          ? 'MEASUREMENT_FAILED'
          : message.includes('没有选中') || message.includes('未匹配到')
            ? 'NO_SELECTION'
            : message.includes('表达式')
              ? 'INVALID_EXPRESSION'
              : message.includes('字段或操作') || message.includes('字段不存在') || message.includes('字段不支持') || message.includes('不支持的字段') || message.includes('不支持的编辑操作')
                ? 'INVALID_FIELD'
                : field === '@selection.filter' || message.includes('筛选')
                  ? 'INVALID_FILTER'
                  : 'INVALID_OPERATION'
        return { ok: false, code, message, ...emptyResult }
      }
      })
    },

    getMcpEditorState() {
      const history = historyManager.getState()
      let timelineRange: { minStartTime: number; maxEndTime: number; spanMs: number } | null = null
      if (this.danmakus.length > 0) {
        let minStartTime = Infinity
        let maxEndTime = -Infinity
        for (const item of this.danmakus as DanmakuItem[]) {
          const start = Number.isFinite(item?.startTime) ? item.startTime : 0
          const dur = Number.isFinite(item?.animation?.duration) ? Math.max(0, item.animation.duration) : 0
          if (start < minStartTime) minStartTime = start
          const endTime = start + dur
          if (endTime > maxEndTime) maxEndTime = endTime
        }
        if (Number.isFinite(minStartTime) && Number.isFinite(maxEndTime)) {
          timelineRange = {
            minStartTime,
            maxEndTime,
            spanMs: Math.max(0, maxEndTime - minStartTime)
          }
        }
      }
      return {
        version: this.version,
        ready: !this.InitializationPhase,
        projectMode: this.projectMode,
        activeFolderProject: this.projectMode === 'folder' && this.activeFolderProjectPath
          ? {
              path: this.activeFolderProjectPath,
              name: this.activeFolderProjectConfig?.name || ''
            }
          : null,
        showProjectManager: this.showProjectManager,
        danmakuCount: this.danmakus.length,
        timelineRange,
        uiSelectedIds: [...this.selectedIds],
        uiSelectedCount: this.selectedIds.length,
        screen: { width: this.screenWidth, height: this.screenHeight },
        maxLayers: this.maxLayers,
        projectSettings: {
          exportXmlAsRatio: this.exportXmlAsRatio,
          exportXmlDurationOffsetEnabled: this.exportXmlDurationOffsetEnabled,
          allowNegativeValues: this.allowNegativeValues
        },
        groupsCount: this.danmakuGroups.length,
        groups: this.danmakuGroups.map((g: DanmakuGroup) => ({
          id: g.id,
          name: g.name,
          color: g.color,
          count: g.danmakuIds.length
        })),
        customTracksCount: Object.keys(this.trackSettings).length,
        markersCount: this.timelineMarkers.length,
        bpm: {
          enabled: this.timelineBpm.enabled,
          snapEnabled: this.timelineBpm.snapEnabled,
          segmentCount: this.timelineBpm.segments.length,
          segments: this.timelineBpm.segments.map((seg: TimelineBpmSegment) => ({
            id: seg.id,
            timeMs: seg.timeMs,
            bpm: seg.bpm,
            beatsPerBar: seg.beatsPerBar,
            subdivisions: seg.subdivisions,
            ...(seg.label ? { label: seg.label } : {})
          }))
        },
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        media: {
          hasMedia: Boolean(this.mediaUrl),
          filePath: this.mediaFilePath || null,
          durationMs: this.getCachedMediaDurationMs()
        },
        useWebglVideoExport: this.useWebglVideoExport,
        videoExportEncoder: this.videoExportEncoder,
        videoExportContainer: this.videoExportContainer,
        videoExportCodec: this.videoExportCodec,
        videoExport: this.getVideoExportJobSnapshot() ?? { status: 'idle' as const }
      }
    },

    async measureTextForMcp(items: Array<{ text: string; font?: string; size?: number; zRotate?: number; stroke?: boolean }>) {
      if (!Array.isArray(items) || items.length === 0) {
        throw new Error('测量条目不能为空')
      }
      const normalized = items.map((entry, index) => {
        if (!entry || typeof entry !== 'object') throw new Error('测量条目无效')
        if (typeof entry.text !== 'string') throw new Error('测量文本必须是字符串')
        const font = typeof entry.font === 'string' && entry.font.trim() ? entry.font : 'Microsoft YaHei'
        const size = entry.size ?? 60
        if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) {
          throw new Error('字号 size 必须是大于 0 的有限数字')
        }
        const zRotate = entry.zRotate ?? 0
        if (typeof zRotate !== 'number' || !Number.isFinite(zRotate)) {
          throw new Error('zRotate 必须是有限数字')
        }
        const stroke = Boolean(entry.stroke ?? false)
        const danmaku: DanmakuItem = {
          id: `mcp-measure-${index}`,
          layer: 0,
          startTime: 0,
          content: {
            text: entry.text,
            font,
            size: Math.max(1, Math.round(size)),
            color: '#FFFFFF',
            stroke
          },
          transform: {
            start: { x: 0, y: 0 },
            end: { x: 0, y: 0 },
            zRotate,
            yRotate: 0
          },
          opacity: { from: 1, to: 1 },
          animation: {
            duration: 1000,
            moveDuration: 1,
            delay: 0,
            easing: 'speedup'
          }
        }
        return { danmaku, zRotate }
      })

      const measurements = await measureDanmakus(normalized.map((entry) => entry.danmaku))
      const results = normalized.map(({ danmaku, zRotate }) => {
        const measure = measurements[danmaku.id]
        if (!measure) throw new Error(`文字测量结果缺失：${danmaku.id}`)
        const box = rotatedBox(measure.rawWidth, measure.rawHeight, zRotate)
        const round2 = (value: number) => Math.round(value * 100) / 100
        return {
          rawWidth: measure.rawWidth,
          rawHeight: measure.rawHeight,
          width: round2(measure.width),
          height: round2(measure.height),
          centerX: Math.round(((this.screenWidth - box.width) / 2) - box.minX),
          centerY: Math.round(((this.screenHeight - box.height) / 2) - box.minY)
        }
      })

      return {
        screen: { width: this.screenWidth, height: this.screenHeight },
        items: results
      }
    },

    getMcpDanmakus(options: { select?: string; ids?: string[]; offset?: number; limit?: number; idsOnly?: boolean } = {}) {
      const targetIds = this.resolveMcpTargetIds(
        { select: options.select, ids: options.ids },
        { requireTarget: false, allowMissingIds: true }
      )
      const targetSet = new Set(targetIds)
      const filtered = (this.danmakus as DanmakuItem[]).filter((item) => targetSet.has(item.id))
      if (options.idsOnly) {
        return {
          total: filtered.length,
          ids: filtered.map((item: DanmakuItem) => item.id)
        }
      }
      const offset = Number.isFinite(options.offset) ? Math.max(0, Math.trunc(options.offset as number)) : 0
      const limit = Number.isFinite(options.limit) ? Math.max(1, Math.min(500, Math.trunc(options.limit as number))) : 100
      return {
        total: filtered.length,
        offset,
        items: filtered.slice(offset, offset + limit).map(cloneDanmakuShallowDeep)
      }
    },

    async exportMcpDanmakusToFile(options: { outputPath: string; select?: string; ids?: string[]; offset?: number; limit?: number }) {
      const targetIds = this.resolveMcpTargetIds(
        { select: options.select, ids: options.ids },
        { requireTarget: false, allowMissingIds: true }
      )
      const targetSet = new Set(targetIds)
      const filtered = (this.danmakus as DanmakuItem[]).filter((item) => targetSet.has(item.id))
      const offset = Number.isFinite(options.offset) ? Math.max(0, Math.trunc(options.offset as number)) : 0
      const slice = options.limit === undefined
        ? filtered.slice(offset)
        : filtered.slice(offset, offset + Math.max(1, Math.trunc(options.limit)))
      const items = slice.map(cloneDanmakuShallowDeep)
      await writeMcpJsonFile(options.outputPath, {
        total: filtered.length,
        offset,
        count: items.length,
        screen: { width: this.screenWidth, height: this.screenHeight },
        danmakus: items
      })
      return {
        ok: true,
        outputPath: options.outputPath,
        total: filtered.length,
        offset,
        exportedCount: items.length,
        ids: items.map((item: DanmakuItem) => item.id)
      }
    },

    async runPreflightForMcp(options: {
      exportXmlAsRatio?: boolean
      exportXmlDurationOffsetEnabled?: boolean
      allowNegativeValues?: boolean
      densityWarningThreshold?: number
      outputPath?: string
    } = {}) {
      const effectiveOptions = {
        screenWidth: this.screenWidth,
        screenHeight: this.screenHeight,
        exportXmlAsRatio: typeof options.exportXmlAsRatio === 'boolean' ? options.exportXmlAsRatio : this.exportXmlAsRatio,
        exportXmlDurationOffsetEnabled: typeof options.exportXmlDurationOffsetEnabled === 'boolean'
          ? options.exportXmlDurationOffsetEnabled
          : this.exportXmlDurationOffsetEnabled,
        allowNegativeValues: typeof options.allowNegativeValues === 'boolean'
          ? options.allowNegativeValues
          : this.allowNegativeValues,
        densityWarningThreshold: typeof options.densityWarningThreshold === 'number' && Number.isFinite(options.densityWarningThreshold)
          ? Math.max(1, Math.round(options.densityWarningThreshold))
          : 100,
        mediaDurationMs: this.getCachedMediaDurationMs()
      }
      const report = runPreflightCheck(this.danmakus, effectiveOptions)
      if (options.outputPath) {
        const byteSize = await writeMcpJsonFile(options.outputPath, {
          effectiveOptions,
          ...report
        })
        return {
          ok: true,
          outputPath: options.outputPath,
          byteSize,
          effectiveOptions,
          totalDanmakus: report.totalDanmakus,
          summary: report.summary,
          density: {
            timelineEndMs: report.density.timelineEndMs,
            peakCount: report.density.peakCount,
            peakTimeMs: report.density.peakTimeMs,
            averageConcurrent: report.density.averageConcurrent,
            threshold: report.density.threshold,
            exceedsThreshold: report.density.exceedsThreshold,
            topSpikes: report.density.topSpikes
          },
          fixableCounts: report.fixableCounts
        }
      }
      return {
        effectiveOptions,
        totalDanmakus: report.totalDanmakus,
        summary: report.summary,
        issues: report.issues,
        fontInventory: report.fontInventory,
        density: {
          timelineEndMs: report.density.timelineEndMs,
          peakCount: report.density.peakCount,
          peakTimeMs: report.density.peakTimeMs,
          averageConcurrent: report.density.averageConcurrent,
          threshold: report.density.threshold,
          exceedsThreshold: report.density.exceedsThreshold,
          topSpikes: report.density.topSpikes
        },
        fixableCounts: report.fixableCounts
      }
    },

    async exportXmlForMcp(options: {
      outputPath: string
      asRatio?: boolean
      durationOffsetEnabled?: boolean
      allowNegativeValues?: boolean
      strict?: boolean
    }) {
      const asRatio = typeof options.asRatio === 'boolean' ? options.asRatio : this.exportXmlAsRatio
      const durationOffsetEnabled = typeof options.durationOffsetEnabled === 'boolean'
        ? options.durationOffsetEnabled
        : this.exportXmlDurationOffsetEnabled
      const durationOffsetMs = durationOffsetEnabled ? 50 : 0
      const allowNegativeValues = typeof options.allowNegativeValues === 'boolean'
        ? options.allowNegativeValues
        : this.allowNegativeValues

      const preflight = runPreflightCheck(this.danmakus, {
        screenWidth: this.screenWidth,
        screenHeight: this.screenHeight,
        exportXmlAsRatio: asRatio,
        exportXmlDurationOffsetEnabled: durationOffsetEnabled,
        allowNegativeValues,
        densityWarningThreshold: 100,
        mediaDurationMs: this.getCachedMediaDurationMs()
      })

      if (options.strict === true && preflight.summary.errorCount > 0) {
        const errorIssues = preflight.issues
          .filter((issue) => issue.severity === 'error')
          .slice(0, 10)
          .map((issue) => `${issue.ruleId}: ${issue.title}`)
        return {
          ok: false,
          code: 'PREFLIGHT_FAILED',
          message: `严格合规模式拦截 XML 导出：发现 ${preflight.summary.errorCount} 项错误（${errorIssues.join('；')}）`,
          appliedOptions: { asRatio, durationOffsetEnabled, durationOffsetMs, allowNegativeValues },
          preflight: preflight.summary
        }
      }

      const xml = toXML(this.danmakus, {
        useRatioPosition: asRatio,
        screenWidth: this.screenWidth,
        screenHeight: this.screenHeight,
        durationOffsetMs
      })
      const byteSize = await writeMcpTextFile(options.outputPath, xml)
      const warnings = preflight.issues
        .filter((issue) => issue.severity === 'error' || issue.severity === 'warning')
        .slice(0, 8)
        .map((issue) => `[${issue.severity}] ${issue.title}`)
      useNoticeStore().log(`[MCP] 已导出 XML 到 ${options.outputPath}（${this.danmakus.length} 条）`, 'success')
      return {
        ok: true,
        outputPath: options.outputPath,
        byteSize,
        danmakuCount: this.danmakus.length,
        appliedOptions: { asRatio, durationOffsetEnabled, durationOffsetMs, allowNegativeValues },
        preflight: preflight.summary,
        ...(warnings.length > 0 ? { warnings } : {})
      }
    },

    async exportBasForMcp(options: BasExportOptions & {
      outputPath: string
      select?: string
      ids?: string[]
    }) {
      const targetIds = this.resolveMcpTargetIds(
        { select: options.select, ids: options.ids },
        { requireTarget: false, allowMissingIds: false }
      )
      const targetSet = new Set(targetIds)
      const targetDanmakus = (this.danmakus as DanmakuItem[]).filter((item) => targetSet.has(item.id))
      if (targetDanmakus.length === 0) {
        throw new Error('没有可导出的弹幕')
      }
      const result = exportM7ToBas(targetDanmakus, {
        screenWidth: this.screenWidth,
        screenHeight: this.screenHeight,
        coordinateMode: options.coordinateMode,
        timeOrigin: options.timeOrigin,
        format: options.format,
        mergeChains: options.mergeChains,
        includeComments: options.includeComments,
        splitScenes: options.splitScenes,
        sceneGapThresholdMs: options.sceneGapThresholdMs,
        maxSceneBytes: options.maxSceneBytes
      })
      const byteSize = await writeMcpTextFile(options.outputPath, result.output)
      useNoticeStore().log(`[MCP] 已导出 BAS 到 ${options.outputPath}（${result.stats.exportedSourceCount} 条源弹幕 → ${result.stats.basObjectCount} 个 BAS 对象）`, 'success')
      return {
        ok: true,
        outputPath: options.outputPath,
        byteSize,
        format: options.format ?? 'bas',
        stats: result.stats,
        diagnostics: result.diagnostics
      }
    },

    async importSubtitlesForMcp(options: {
      filePath?: string
      content?: string
      format?: SubtitleFormatInput
      mode?: 'merge' | 'replace'
      positionMode?: SubtitlePositionMode
      defaultFont?: string
      defaultSize?: number
      defaultColor?: string
      defaultStroke?: boolean
      scaleFromSourceResolution?: boolean
      overrideSourceStyle?: boolean
      timeOffsetMs?: number
      alignEarliestToMs?: number
      splitMultiline?: boolean
      lrcDefaultDurationMs?: number
      lrcMaxDurationMs?: number
      lrcKaraokeMode?: LrcKaraokeMode
    }) {
      const format: SubtitleFormatInput = options.format ?? 'auto'
      const parseOpts = {
        ...(options.lrcDefaultDurationMs !== undefined ? { lrcDefaultDurationMs: options.lrcDefaultDurationMs } : {}),
        ...(options.lrcMaxDurationMs !== undefined ? { lrcMaxDurationMs: options.lrcMaxDurationMs } : {}),
        ...(options.lrcKaraokeMode !== undefined ? { lrcKaraokeMode: options.lrcKaraokeMode } : {})
      }

      let parsed
      if (typeof options.filePath === 'string' && options.filePath.trim()) {
        const bytes = await readMcpFileBytes(options.filePath)
        const fileName = options.filePath.split(/[\\/]/).pop() || ''
        parsed = parseSubtitleBytes(bytes, fileName, format, parseOpts)
      } else if (typeof options.content === 'string') {
        parsed = parseSubtitleText(options.content, format, '', parseOpts)
      } else {
        throw new Error('请传入 filePath 或 content')
      }

      if (parsed.cues.length === 0) {
        throw new Error('未能从字幕/工程内容中解析出任何有效条目')
      }

      const defaultPosMode: SubtitlePositionMode = options.positionMode
        ?? (parsed.metadata.hasSourceCoords ? 'preserve-source' : 'bottom-center')
      const converted = convertSubtitleCuesToDanmakus(parsed, {
        screenWidth: this.screenWidth,
        screenHeight: this.screenHeight,
        defaultFont: options.defaultFont || 'Microsoft YaHei',
        defaultSize: options.defaultSize ?? 36,
        defaultColor: options.defaultColor || '#FFFFFF',
        defaultStroke: options.defaultStroke ?? true,
        positionMode: defaultPosMode,
        scaleFromSourceResolution: options.scaleFromSourceResolution ?? true,
        overrideSourceStyle: options.overrideSourceStyle ?? false,
        timeOffsetMs: options.timeOffsetMs ?? 0,
        ...(options.alignEarliestToMs !== undefined ? { alignEarliestToMs: options.alignEarliestToMs } : {}),
        splitMultiline: options.splitMultiline ?? false,
        allowNegativeCoords: this.allowNegativeValues
      })

      if (converted.danmakus.length === 0) {
        throw new Error('转换后没有可导入的弹幕条目')
      }

      const mode = options.mode === 'replace' ? 'replace' : 'merge'
      const imported = await this.importSubtitleDanmakus(converted.danmakus, {
        mode,
        historyLabel: `MCP ${mode === 'replace' ? '替换' : ''}导入 ${parsed.format.toUpperCase()} (${converted.danmakus.length}条)`,
        selectCreated: false
      })
      const warnings = [...parsed.warnings, ...converted.warnings]
      useNoticeStore().log(`[MCP] 已导入 ${parsed.format.toUpperCase()}（${imported.count} 条弹幕，模式：${mode}）`, 'success')
      return {
        ok: true,
        format: parsed.format,
        ...(parsed.encoding ? { encoding: parsed.encoding } : {}),
        mode,
        createdCount: imported.count,
        createdIds: imported.createdIds,
        minStartTime: converted.minStartTime,
        maxEndTime: converted.maxEndTime,
        metadata: parsed.metadata,
        ...(warnings.length > 0 ? { warnings } : {})
      }
    },

    async jumpToHistorySnapshotForMcp(options: { snapshotId?: string; index?: number }) {
      return withEditorOperationLock(async () => {
        this._flushPendingHistoryTimers()
        const snapshots = historyManager.listSnapshots()
        if (snapshots.length === 0) {
          throw new Error('当前没有可跳转的历史快照')
        }
        let targetIndex: number
        if (typeof options.index === 'number') {
          if (!Number.isInteger(options.index) || options.index < 0 || options.index >= snapshots.length) {
            throw new Error(`历史快照索引超出范围（有效范围 0..${snapshots.length - 1}）`)
          }
          targetIndex = options.index
        } else if (typeof options.snapshotId === 'string' && options.snapshotId.trim()) {
          const matched = snapshots.find((snap) => snap.snapshotId === options.snapshotId!.trim())
          if (!matched) {
            throw new Error(`未找到历史快照：${options.snapshotId}`)
          }
          targetIndex = matched.index
        } else {
          throw new Error('请在 snapshotId 和 index 中二选一')
        }

        const prevHumanSelection = [...this.selectedIds]
        const before = new Map<string, string>(
          (this.danmakus as DanmakuItem[]).map((item) => [item.id, JSON.stringify(item)] as [string, string])
        )
        const jumped = historyManager.jumpToIndex(targetIndex)
        if (!jumped) {
          throw new Error('无法跳转到目标历史快照')
        }
        this.danmakus = jumped.danmakus
        this.markDanmakusDirty()
        const validIds = new Set<string>((this.danmakus as DanmakuItem[]).map((item) => item.id))
        this.selectedIds = prevHumanSelection.filter((id) => validIds.has(id))
        this.pruneDanmakuGroups()
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('danmaku-update-buffer', { detail: { time: this.currentTime } }))
        }
        const after = new Map<string, string>(
          (this.danmakus as DanmakuItem[]).map((item) => [item.id, JSON.stringify(item)] as [string, string])
        )
        const changedIds = [...new Set([...before.keys(), ...after.keys()])].filter((id) => before.get(id) !== after.get(id))
        const createdIds = [...after.keys()].filter((id) => !before.has(id))
        useNoticeStore().log(`[MCP] 已跳转至历史快照 #${targetIndex} (${jumped.snapshotId})`, 'info')
        return {
          ok: true,
          snapshotId: jumped.snapshotId,
          index: targetIndex,
          danmakuCount: this.danmakus.length,
          changedIds,
          createdIds
        }
      })
    },

    async manageGroupsForMcp(options: {
      operations?: Array<
        | { op: 'create'; name?: string; color?: string; select?: string; ids?: string[] }
        | { op: 'ungroup'; select?: string; ids?: string[] }
        | { op: 'rename'; groupId: string; name: string }
        | { op: 'setColor'; groupId: string; color: string }
        | { op: 'dissolve'; groupId: string }
      >
      outputPath?: string
    } = {}) {
      return withEditorOperationLock(async () => {
        const ops = options.operations
        const validIds = new Set<string>((this.danmakus as DanmakuItem[]).map((d) => d.id))
        let draftGroups: DanmakuGroup[] = this.danmakuGroups.map((g: DanmakuGroup) => ({
          ...g,
          danmakuIds: [...g.danmakuIds]
        }))
        const results: Array<Record<string, unknown>> = []

        if (Array.isArray(ops) && ops.length > 0) {
          const resolveAgainstDraft = (target: { select?: string; ids?: string[] }): string[] => {
            const hasSelect = typeof target.select === 'string' && target.select.trim().length > 0
            const hasIds = target.ids !== undefined
            if (hasSelect && hasIds) throw new Error('select 与 ids 不能同时传入')
            if (hasIds) {
              const unique = [...new Set(target.ids!.map((id) => id.trim()).filter(Boolean))]
              const missing = unique.filter((id) => !validIds.has(id))
              if (missing.length > 0) {
                throw new Error(`指定的部分弹幕不存在（${missing.slice(0, 5).join(', ')}）`)
              }
              return unique
            }
            if (hasSelect) {
              const matches = parseSelectionCommand(target.select!, {
                groups: draftGroups,
                trackSettings: this.trackSettings
              })
              const uiSelecting = new Set<string>(this.selectedIds)
              return (this.danmakus as DanmakuItem[])
                .filter((item) => matches(item, uiSelecting))
                .map((item) => item.id)
            }
            throw new Error('请通过 select 或 ids 指定弹幕')
          }

          for (let i = 0; i < ops.length; i += 1) {
            const op = ops[i]
            if (op.op === 'create') {
              const memberIds = resolveAgainstDraft({ select: op.select, ids: op.ids })
              const created = createGroupFromSelection(draftGroups, memberIds, validIds, op.name)
              if (!created.createdGroup) {
                throw new Error(`第 ${i + 1} 项 create 失败：${created.error || '至少需要 2 条弹幕才能创建编组'}`)
              }
              draftGroups = created.groups
              if (typeof op.color === 'string' && op.color.trim()) {
                const normalized = normalizeColor(op.color)
                if (!normalized) throw new Error(`第 ${i + 1} 项 create 的颜色格式无效：${op.color}`)
                draftGroups = draftGroups.map((g) => (
                  g.id === created.createdGroup!.id ? { ...g, color: normalized } : g
                ))
              }
              const finalGroup = draftGroups.find((g) => g.id === created.createdGroup!.id)!
              results.push({ op: 'create', groupId: finalGroup.id, name: finalGroup.name, color: finalGroup.color, count: finalGroup.danmakuIds.length })
            } else if (op.op === 'ungroup') {
              const memberIds = resolveAgainstDraft({ select: op.select, ids: op.ids })
              const ungrouped = ungroupSelectedIds(draftGroups, memberIds)
              draftGroups = ungrouped.groups
              results.push({
                op: 'ungroup',
                removedMembersCount: ungrouped.removedMembersCount,
                dissolvedGroupsCount: ungrouped.dissolvedGroupsCount
              })
            } else if (op.op === 'rename') {
              const idx = draftGroups.findIndex((g) => g.id === op.groupId)
              if (idx < 0) throw new Error(`第 ${i + 1} 项 rename 失败：未找到编组 ${op.groupId}`)
              const trimmed = op.name.trim().slice(0, 64)
              if (!trimmed) throw new Error(`第 ${i + 1} 项 rename 失败：编组名称不能为空`)
              draftGroups[idx] = { ...draftGroups[idx], name: trimmed }
              results.push({ op: 'rename', groupId: op.groupId, name: trimmed })
            } else if (op.op === 'setColor') {
              const idx = draftGroups.findIndex((g) => g.id === op.groupId)
              if (idx < 0) throw new Error(`第 ${i + 1} 项 setColor 失败：未找到编组 ${op.groupId}`)
              const normalized = normalizeColor(op.color)
              if (!normalized) throw new Error(`第 ${i + 1} 项 setColor 失败：颜色格式无效（${op.color}）`)
              draftGroups[idx] = { ...draftGroups[idx], color: normalized }
              results.push({ op: 'setColor', groupId: op.groupId, color: normalized })
            } else if (op.op === 'dissolve') {
              const idx = draftGroups.findIndex((g) => g.id === op.groupId)
              if (idx < 0) throw new Error(`第 ${i + 1} 项 dissolve 失败：未找到编组 ${op.groupId}`)
              draftGroups = draftGroups.filter((g) => g.id !== op.groupId)
              results.push({ op: 'dissolve', groupId: op.groupId })
            }
          }

          this.danmakuGroups = draftGroups
          this.groupsRevision += 1
          useNoticeStore().log(`[MCP] 已批量执行 ${ops.length} 项编组操作（当前共 ${draftGroups.length} 个编组）`, 'success')
        }

        if (options.outputPath) {
          await writeMcpJsonFile(options.outputPath, {
            groupsCount: draftGroups.length,
            groups: draftGroups
          })
          return {
            ok: true,
            outputPath: options.outputPath,
            appliedCount: results.length,
            ...(results.length > 0 ? { results } : {}),
            groupsCount: draftGroups.length
          }
        }
        return {
          ok: true,
          ...(results.length > 0 ? { appliedCount: results.length, results } : {}),
          groupsCount: draftGroups.length,
          groups: draftGroups
        }
      })
    },

    async manageTracksForMcp(options: {
      operations?: Array<
        | { op: 'set'; layer?: number; layers?: number[]; name?: string | null; color?: string | null; locked?: boolean; hidden?: boolean; solo?: boolean }
        | { op: 'clear'; layers?: number[] }
        | { op: 'resetHidden' }
        | { op: 'resetSolo' }
        | { op: 'resetLocked' }
        | { op: 'resetVisibility' }
      >
    } = {}) {
      return withEditorOperationLock(async () => {
        const ops = options.operations
        const draftSettings: TrackSettingsMap = {}
        for (const [k, v] of Object.entries(this.trackSettings)) {
          if (v) draftSettings[Number(k)] = { ...v }
        }
        let appliedCount = 0

        if (Array.isArray(ops) && ops.length > 0) {
          for (let i = 0; i < ops.length; i += 1) {
            const op = ops[i]
            if (op.op === 'set') {
              const targetLayers: number[] = []
              if (typeof op.layer === 'number') targetLayers.push(op.layer)
              if (Array.isArray(op.layers)) targetLayers.push(...op.layers)
              const uniqueLayers = [...new Set(targetLayers)]
              if (uniqueLayers.length === 0) {
                throw new Error(`第 ${i + 1} 项 set 缺少有效的 layer 或 layers`)
              }
              if (op.color !== undefined && op.color !== null && op.color.trim() !== '' && !normalizeColor(op.color)) {
                throw new Error(`第 ${i + 1} 项 set 的颜色格式无效：${op.color}`)
              }
              for (const layer of uniqueLayers) {
                if (!Number.isInteger(layer) || layer < 0) {
                  throw new Error(`第 ${i + 1} 项 set 包含无效轨道号：${layer}`)
                }
                const prev = draftSettings[layer] ? { ...draftSettings[layer] } : {}
                const next: TrackMeta = { ...prev }
                if (op.name !== undefined) next.name = op.name === null ? '' : op.name
                if (op.color !== undefined) next.color = op.color === null ? '' : op.color
                if (op.locked !== undefined) next.locked = op.locked
                if (op.hidden !== undefined) next.hidden = op.hidden
                if (op.solo !== undefined) next.solo = op.solo
                const cleaned = cleanTrackMeta(next)
                if (cleaned) draftSettings[layer] = cleaned
                else delete draftSettings[layer]
              }
              appliedCount += 1
            } else if (op.op === 'clear') {
              if (Array.isArray(op.layers) && op.layers.length > 0) {
                for (const layer of op.layers) {
                  delete draftSettings[layer]
                }
              } else {
                for (const key of Object.keys(draftSettings)) {
                  delete draftSettings[Number(key)]
                }
              }
              appliedCount += 1
            } else if (op.op === 'resetHidden' || op.op === 'resetSolo' || op.op === 'resetLocked' || op.op === 'resetVisibility') {
              for (const key of Object.keys(draftSettings)) {
                const layer = Number(key)
                const prev = draftSettings[layer]
                if (!prev) continue
                const next: TrackMeta = { ...prev }
                if (op.op === 'resetHidden' || op.op === 'resetVisibility') next.hidden = false
                if (op.op === 'resetSolo' || op.op === 'resetVisibility') next.solo = false
                if (op.op === 'resetLocked') next.locked = false
                const cleaned = cleanTrackMeta(next)
                if (cleaned) draftSettings[layer] = cleaned
                else delete draftSettings[layer]
              }
              appliedCount += 1
            }
          }

          this.trackSettings = draftSettings
          this.trackSettingsRevision += 1
          useNoticeStore().log(`[MCP] 已批量执行 ${appliedCount} 项轨道配置操作`, 'success')
        }

        const usedLayerSet = new Set<number>()
        for (const item of this.danmakus as DanmakuItem[]) {
          if (Number.isFinite(item.layer) && item.layer >= 0) {
            usedLayerSet.add(Math.trunc(item.layer))
          }
        }
        const tracks = Object.keys(draftSettings)
          .map((k) => Number(k))
          .sort((a, b) => a - b)
          .map((layer) => ({
            layer,
            displayName: getTrackDisplayName(layer, draftSettings),
            ...draftSettings[layer]
          }))
        return {
          ok: true,
          ...(appliedCount > 0 ? { appliedCount } : {}),
          tracks,
          hasAnyHidden: hasAnyHiddenTrack(draftSettings),
          hasAnySolo: hasAnySoloTrack(draftSettings),
          hasAnyLocked: hasAnyLockedTrack(draftSettings),
          usedLayersCount: usedLayerSet.size,
          maxUsedLayer: usedLayerSet.size > 0 ? Math.max(...usedLayerSet) : -1
        }
      })
    },

    async manageMarkersForMcp(options: {
      operations?: Array<
        | { op: 'add'; time: number; label?: string; color?: string }
        | { op: 'update'; id: string; time?: number; label?: string; color?: string }
        | { op: 'remove'; ids: string[] }
        | { op: 'clear' }
        | { op: 'replaceAll'; markers: Array<{ time: number; label?: string; color?: string }> }
      >
      outputPath?: string
    } = {}) {
      return withEditorOperationLock(async () => {
        const ops = options.operations
        let draftMarkers: TimelineMarker[] = this.timelineMarkers.map((m: TimelineMarker) => ({ ...m }))
        let appliedCount = 0

        const allocMarkerId = (): string => {
          const used = new Set(draftMarkers.map((m) => m.id))
          let seq = draftMarkers.length + 1
          while (used.has(`marker_${seq}`)) seq += 1
          return `marker_${seq}`
        }

        if (Array.isArray(ops) && ops.length > 0) {
          for (let i = 0; i < ops.length; i += 1) {
            const op = ops[i]
            if (op.op === 'add') {
              const id = allocMarkerId()
              const marker: TimelineMarker = {
                id,
                time: Math.max(0, Math.round(op.time)),
                label: op.label === undefined ? `M${draftMarkers.length + 1}` : sanitizeMarkerLabel(op.label),
                color: sanitizeMarkerColor(op.color, DEFAULT_MARKER_COLOR)
              }
              draftMarkers.push(marker)
              appliedCount += 1
            } else if (op.op === 'update') {
              const idx = draftMarkers.findIndex((m) => m.id === op.id)
              if (idx < 0) throw new Error(`第 ${i + 1} 项 update 失败：未找到标记 ${op.id}`)
              const cur = draftMarkers[idx]
              draftMarkers[idx] = {
                id: cur.id,
                time: typeof op.time === 'number' && Number.isFinite(op.time) ? Math.max(0, Math.round(op.time)) : cur.time,
                label: op.label !== undefined ? sanitizeMarkerLabel(op.label) : cur.label,
                color: op.color !== undefined ? sanitizeMarkerColor(op.color, cur.color) : cur.color
              }
              appliedCount += 1
            } else if (op.op === 'remove') {
              const removeSet = new Set(op.ids)
              draftMarkers = draftMarkers.filter((m) => !removeSet.has(m.id))
              appliedCount += 1
            } else if (op.op === 'clear') {
              draftMarkers = []
              appliedCount += 1
            } else if (op.op === 'replaceAll') {
              draftMarkers = []
              for (const entry of op.markers) {
                const id = allocMarkerId()
                draftMarkers.push({
                  id,
                  time: Math.max(0, Math.round(entry.time)),
                  label: entry.label === undefined ? `M${draftMarkers.length + 1}` : sanitizeMarkerLabel(entry.label),
                  color: sanitizeMarkerColor(entry.color, DEFAULT_MARKER_COLOR)
                })
              }
              appliedCount += 1
            }
          }

          draftMarkers = sortTimelineMarkers(draftMarkers)
          this.timelineMarkers = draftMarkers
          useNoticeStore().log(`[MCP] 已批量执行 ${appliedCount} 项时间轴标记操作（当前共 ${draftMarkers.length} 个标记）`, 'success')
        }

        if (options.outputPath) {
          await writeMcpJsonFile(options.outputPath, {
            count: draftMarkers.length,
            markers: draftMarkers
          })
          return {
            ok: true,
            outputPath: options.outputPath,
            ...(appliedCount > 0 ? { appliedCount } : {}),
            count: draftMarkers.length
          }
        }
        return {
          ok: true,
          ...(appliedCount > 0 ? { appliedCount } : {}),
          count: draftMarkers.length,
          markers: draftMarkers
        }
      })
    },

    async manageBpmForMcp(options: {
      operations?: Array<
        | { op: 'setConfig'; enabled?: boolean; snapEnabled?: boolean }
        | { op: 'add'; timeMs: number; bpm: number; beatsPerBar?: number; subdivisions?: BeatSubdivision; label?: string }
        | { op: 'update'; id: string; timeMs?: number; bpm?: number; beatsPerBar?: number; subdivisions?: BeatSubdivision; label?: string | null }
        | { op: 'remove'; ids: string[] }
        | { op: 'replaceSegments'; segments: Array<{ timeMs: number; bpm: number; beatsPerBar?: number; subdivisions?: BeatSubdivision; label?: string }> }
      >
      queryBeats?: {
        startMs: number
        endMs: number
        level?: BeatGridLineKind
        maxCount?: number
      }
      outputPath?: string
    } = {}) {
      return withEditorOperationLock(async () => {
        const ops = options.operations
        let draftEnabled = this.timelineBpm.enabled
        let draftSnapEnabled = this.timelineBpm.snapEnabled
        let draftSegments: TimelineBpmSegment[] = this.timelineBpm.segments.map((seg: TimelineBpmSegment) => ({ ...seg }))
        let appliedCount = 0

        const allocSegId = (): string => {
          const used = new Set(draftSegments.map((s) => s.id))
          let seq = draftSegments.length + 1
          while (used.has(`bpm_${seq}`)) seq += 1
          return `bpm_${seq}`
        }

        if (Array.isArray(ops) && ops.length > 0) {
          for (let i = 0; i < ops.length; i += 1) {
            const op = ops[i]
            if (op.op === 'setConfig') {
              if (typeof op.enabled === 'boolean') draftEnabled = op.enabled
              if (typeof op.snapEnabled === 'boolean') draftSnapEnabled = op.snapEnabled
              appliedCount += 1
            } else if (op.op === 'add') {
              const safeTime = clampBpmOffsetMs(op.timeMs, 0)
              const base = getBpmSegmentAtTime(
                sanitizeTimelineBpm({ enabled: draftEnabled, snapEnabled: draftSnapEnabled, segments: draftSegments }),
                safeTime
              ).segment
              const label = sanitizeBpmSegmentLabel(op.label)
              const nextSeg: TimelineBpmSegment = {
                id: allocSegId(),
                timeMs: safeTime,
                bpm: clampBpmValue(op.bpm, base.bpm),
                beatsPerBar: op.beatsPerBar !== undefined ? clampBeatsPerBar(op.beatsPerBar, base.beatsPerBar) : base.beatsPerBar,
                subdivisions: op.subdivisions !== undefined ? normalizeBeatSubdivision(op.subdivisions, base.subdivisions) : base.subdivisions,
                ...(label ? { label } : {})
              }
              draftSegments = sanitizeBpmSegments([...draftSegments, nextSeg])
              appliedCount += 1
            } else if (op.op === 'update') {
              const idx = draftSegments.findIndex((s) => s.id === op.id)
              if (idx < 0) throw new Error(`第 ${i + 1} 项 update 失败：未找到 BPM 分段 ${op.id}`)
              const cur = draftSegments[idx]
              const nextLabel = op.label === undefined
                ? cur.label
                : op.label === null
                  ? undefined
                  : sanitizeBpmSegmentLabel(op.label)
              draftSegments[idx] = {
                id: cur.id,
                timeMs: op.timeMs !== undefined ? clampBpmOffsetMs(op.timeMs, cur.timeMs) : cur.timeMs,
                bpm: op.bpm !== undefined ? clampBpmValue(op.bpm, cur.bpm) : cur.bpm,
                beatsPerBar: op.beatsPerBar !== undefined ? clampBeatsPerBar(op.beatsPerBar, cur.beatsPerBar) : cur.beatsPerBar,
                subdivisions: op.subdivisions !== undefined ? normalizeBeatSubdivision(op.subdivisions, cur.subdivisions) : cur.subdivisions,
                ...(nextLabel ? { label: nextLabel } : {})
              }
              draftSegments = sanitizeBpmSegments(draftSegments)
              appliedCount += 1
            } else if (op.op === 'remove') {
              const removeSet = new Set(op.ids)
              const kept = draftSegments.filter((s) => !removeSet.has(s.id))
              if (kept.length === 0) {
                throw new Error(`第 ${i + 1} 项 remove 失败：至少需要保留 1 个基础 BPM 分段`)
              }
              draftSegments = sanitizeBpmSegments(kept)
              appliedCount += 1
            } else if (op.op === 'replaceSegments') {
              if (!Array.isArray(op.segments) || op.segments.length === 0) {
                throw new Error(`第 ${i + 1} 项 replaceSegments 失败：segments 至少需包含 1 个分段`)
              }
              draftSegments = sanitizeBpmSegments(op.segments)
              appliedCount += 1
            }
          }

          this.timelineBpm = sanitizeTimelineBpm({
            enabled: draftEnabled,
            snapEnabled: draftSnapEnabled,
            segments: draftSegments
          })
          useNoticeStore().log(`[MCP] 已批量执行 ${appliedCount} 项 BPM 分段操作（当前共 ${this.timelineBpm.segments.length} 段）`, 'success')
        }

        const currentBpm = this.timelineBpm
        const beatQuery = options.queryBeats
          ? queryBeatGridTimes(currentBpm, options.queryBeats)
          : null

        const payload = {
          enabled: currentBpm.enabled,
          snapEnabled: currentBpm.snapEnabled,
          segmentCount: currentBpm.segments.length,
          segments: currentBpm.segments.map((seg: TimelineBpmSegment) => ({
            id: seg.id,
            timeMs: seg.timeMs,
            bpm: seg.bpm,
            beatsPerBar: seg.beatsPerBar,
            subdivisions: seg.subdivisions,
            ...(seg.label ? { label: seg.label } : {})
          })),
          ...(beatQuery ? {
            beatsCount: beatQuery.beats.length,
            beatsTruncated: beatQuery.truncated,
            beats: beatQuery.beats
          } : {})
        }

        if (options.outputPath) {
          await writeMcpJsonFile(options.outputPath, payload)
          return {
            ok: true,
            outputPath: options.outputPath,
            ...(appliedCount > 0 ? { appliedCount } : {}),
            enabled: payload.enabled,
            snapEnabled: payload.snapEnabled,
            segmentCount: payload.segmentCount,
            ...(beatQuery ? { beatsCount: beatQuery.beats.length, beatsTruncated: beatQuery.truncated } : {})
          }
        }
        return {
          ok: true,
          ...(appliedCount > 0 ? { appliedCount } : {}),
          ...payload
        }
      })
    },

    async exportMcpHistorySnapshotToFile(
      snapshotId: string,
      options: { outputPath: string; offset?: number; limit?: number }
    ) {
      const result = historyManager.getSnapshotDanmakus(snapshotId, options.offset ?? 0, options.limit, Infinity)
      await writeMcpJsonFile(options.outputPath, {
        snapshotId: result.snapshotId,
        index: result.index,
        createdAt: result.createdAt,
        description: result.description,
        total: result.total,
        offset: result.offset,
        count: result.items.length,
        danmakus: result.items
      })
      return {
        ok: true,
        outputPath: options.outputPath,
        snapshotId: result.snapshotId,
        index: result.index,
        createdAt: result.createdAt,
        description: result.description,
        total: result.total,
        offset: result.offset,
        exportedCount: result.items.length
      }
    },

    async createDanmakusFromJsonFileForMcp(jsonPath: string, alignToTimeMs?: number) {
      const parsed = await readMcpJsonFile(jsonPath)
      let drafts: unknown[]
      if (Array.isArray(parsed)) {
        drafts = parsed
      } else if (parsed && typeof parsed === 'object') {
        const record = parsed as Record<string, unknown>
        if (Array.isArray(record.danmakus)) drafts = record.danmakus
        else if (Array.isArray(record.items)) drafts = record.items
        else drafts = [record]
      } else {
        throw new Error('JSON 文件必须包含弹幕对象、弹幕数组，或带 danmakus/items 数组的工程对象')
      }
      if (drafts.length === 0) {
        throw new Error('JSON 文件中没有有效的弹幕对象')
      }
      if (drafts.length > 10_000) {
        throw new Error('JSON 文件包含的弹幕数量超过单次上限（10000 条）')
      }
      return this.applyFieldUpdate('@danmaku.create', {
        danmakus: drafts,
        ...(alignToTimeMs !== undefined ? { alignToTimeMs } : {})
      }, { fromMcp: true })
    },

    getMcpLogs(options: { type?: string; offset?: number; limit?: number } = {}) {
      const logs = useNoticeStore().logList.filter((entry) => !options.type || entry.type === options.type)
      const offset = Number.isFinite(options.offset) ? Math.max(0, Math.trunc(options.offset as number)) : 0
      const limit = Number.isFinite(options.limit) ? Math.max(1, Math.min(500, Math.trunc(options.limit as number))) : 100
      const newestFirst = [...logs].reverse()
      const items = newestFirst.slice(offset, offset + limit).map((entry) => {
        const additionalInfo = serializeBoundedLogExtra(entry.AdditionalInfo)
        return {
          id: entry.id,
          timestamp: entry.timestamp,
          type: entry.type || 'info',
          message: entry.message,
          ...(additionalInfo !== undefined ? { additionalInfo } : {})
        }
      })
      return { total: logs.length, offset, items }
    },

    getMcpHistorySnapshots() {
      return historyManager.listSnapshots()
    },

    getMcpHistorySnapshot(snapshotId: string, options: { offset?: number; limit?: number } = {}) {
      return historyManager.getSnapshotDanmakus(snapshotId, options.offset, options.limit)
    },

    getCachedMediaDurationMs(): number {
      if (!this.mediaUrl) return 0
      if (Number.isFinite(this.mediaDuration) && this.mediaDuration > 0) {
        return this.mediaDuration
      }
      const elementDuration = this.mediaElement?.duration
      if (typeof elementDuration === 'number' && Number.isFinite(elementDuration) && elementDuration > 0) {
        this.mediaDuration = elementDuration * 1000
        return this.mediaDuration
      }
      return 0
    },

    async resolveEffectiveMediaDurationMs(timeoutMs = 5000): Promise<number> {
      const cached = this.getCachedMediaDurationMs()
      if (cached > 0 || !this.mediaUrl) return cached

      const element = this.mediaElement
      if (!element) return 0

      await new Promise<void>((resolve) => {
        let settled = false
        const finish = () => {
          if (settled) return
          settled = true
          window.clearTimeout(timer)
          element.removeEventListener('loadedmetadata', finish)
          element.removeEventListener('error', finish)
          resolve()
        }
        const timer = window.setTimeout(finish, timeoutMs)
        element.addEventListener('loadedmetadata', finish)
        element.addEventListener('error', finish)
        if (
          element.readyState >= 1 &&
          Number.isFinite(element.duration) &&
          element.duration > 0
        ) {
          finish()
        }
      })

      return this.getCachedMediaDurationMs()
    },

    getDefaultVideoExportEndMs(
      this: { getCachedMediaDurationMs: () => number; danmakus: DanmakuItem[]; mediaUrl: string },
      mediaDurationMs = this.getCachedMediaDurationMs()
    ): number {
      const initial = this.mediaUrl && Number.isFinite(mediaDurationMs)
        ? Math.max(0, mediaDurationMs)
        : 0
      return this.danmakus.reduce((latest: number, danmaku: any) => {
        const start = Number.isFinite(danmaku?.startTime) ? danmaku.startTime : 0
        const duration = Number.isFinite(danmaku?.animation?.duration) ? danmaku.animation.duration : 0
        const end = start + duration
        return Number.isFinite(end) ? Math.max(latest, end) : latest
      }, initial)
    },

    buildVideoExportSnapshot(): VideoExportJobSnapshot | null {
      const state = this.videoExport
      if (!state.activeJobId || state.status === 'idle') return null
      const liveElapsedMs = activeVideoExportRuntime &&
        activeVideoExportRuntime.jobId === state.activeJobId &&
        activeVideoExportRuntime.renderStartedAt > 0 &&
        state.status === 'running'
        ? Date.now() - activeVideoExportRuntime.renderStartedAt
        : state.elapsedMs
      const progress: ExportProgress = {
        completedFrames: state.progress.completedFrames,
        totalFrames: state.progress.totalFrames,
        percent: state.progress.percent,
        stage: state.progress.stage,
        ...(state.progress.detail ? { detail: state.progress.detail } : {})
      }
      const { averageFrameMs, estimatedRemainingMs } = computeVideoExportStats(progress, liveElapsedMs)
      return {
        jobId: state.activeJobId,
        source: state.source ?? 'ui',
        status: state.status as VideoExportStatus,
        outputPath: state.outputPath || null,
        delivery: state.delivery,
        encoder: state.encoder,
        encoderMode: state.encoderMode,
        container: state.container,
        codec: state.codec,
        startMs: state.startMs,
        endMs: state.endMs,
        durationMs: Math.max(0, state.endMs - state.startMs),
        fps: state.fps,
        quality: state.quality,
        width: state.width,
        height: state.height,
        useWebgl: state.useWebgl,
        startedAt: state.startedAt > 0 ? new Date(state.startedAt).toISOString() : new Date().toISOString(),
        finishedAt: state.finishedAt > 0 ? new Date(state.finishedAt).toISOString() : null,
        elapsedMs: liveElapsedMs,
        completedFrames: progress.completedFrames,
        totalFrames: progress.totalFrames,
        percent: progress.percent,
        stage: progress.stage,
        detail: progress.detail ?? null,
        averageFrameMs,
        estimatedRemainingMs,
        error: state.error || null
      }
    },

    getVideoExportJobSnapshot(jobId?: string): VideoExportJobSnapshot | null {
      if (jobId) {
        if (activeVideoExportRuntime && activeVideoExportRuntime.jobId === jobId) {
          return this.buildVideoExportSnapshot()
        }
        return videoExportJobs.get(jobId) ?? null
      }
      if (activeVideoExportRuntime) {
        return this.buildVideoExportSnapshot()
      }
      if (latestVideoExportJobId) {
        return videoExportJobs.get(latestVideoExportJobId) ?? null
      }
      return null
    },

    startVideoExportJob(spec: VideoExportSpec): ActiveVideoExportRuntime {
      if (activeVideoExportRuntime) {
        throw new Error('已有视频导出任务正在进行中，请等待完成或先取消后再试')
      }

      const notice = useNoticeStore()
      const jobId = `export_${Date.now()}_${++nextVideoExportSequence}`
      const abortController = new AbortController()
      let resolveCompletion!: (snapshot: VideoExportJobSnapshot) => void
      const completionPromise = new Promise<VideoExportJobSnapshot>((resolve) => {
        resolveCompletion = resolve
      })

      const runtime: ActiveVideoExportRuntime = {
        jobId,
        mediaUrl: this.mediaUrl,
        abortController,
        renderTimer: undefined,
        renderStartedAt: 0,
        completionPromise,
        resolveCompletion
      }
      activeVideoExportRuntime = runtime

      this.videoExport = {
        activeJobId: jobId,
        source: spec.source,
        status: 'running',
        outputPath: spec.outputPath ?? '',
        delivery: null,
        encoder: null,
        encoderMode: spec.encoderMode,
        container: spec.container,
        codec: spec.codec,
        useWebgl: spec.useWebgl,
        startMs: spec.startMs,
        endMs: spec.endMs,
        fps: spec.fps,
        quality: spec.quality,
        width: spec.width,
        height: spec.height,
        progress: {
          completedFrames: 0,
          totalFrames: 0,
          percent: 0,
          stage: 'preparing'
        },
        elapsedMs: 0,
        startedAt: Date.now(),
        finishedAt: 0,
        error: ''
      }
      recordVideoExportSnapshot(this.buildVideoExportSnapshot()!)
      notice.log('开始导出视频', 'info')

      const mediaDuration = this.mediaUrl ? this.getCachedMediaDurationMs() : 0
      const defaultOutputFilename = resolveDefaultVideoExportFilename(
        this.projectMode,
        this.activeFolderProjectConfig?.name,
        spec.container
      )
      let exportPromise: ReturnType<typeof runVideoExportInRenderWindow>
      try {
        exportPromise = runVideoExportInRenderWindow({
          startMs: spec.startMs,
          endMs: spec.endMs,
          fps: spec.fps,
          quality: spec.quality,
          container: spec.container,
          codec: spec.codec,
          encoderMode: spec.encoderMode,
          width: spec.width,
          height: spec.height,
          screenWidth: this.screenWidth,
          screenHeight: this.screenHeight,
          mediaUrl: this.mediaUrl,
          mediaFilePath: this.mediaUrl ? this.mediaFilePath : '',
          mediaDuration,
          danmakus: this.danmakus,
          outputPath: spec.outputPath,
          defaultOutputFilename,
          useWebgl: spec.useWebgl
        }, abortController.signal, (progress) => {
          if (activeVideoExportRuntime?.jobId !== jobId) return
          this.videoExport.progress = progress
          if (runtime.renderStartedAt === 0) {
            runtime.renderStartedAt = Date.now()
            this.videoExport.elapsedMs = 0
            if (runtime.renderTimer !== undefined) {
              window.clearInterval(runtime.renderTimer)
            }
            runtime.renderTimer = window.setInterval(() => {
              if (activeVideoExportRuntime?.jobId !== jobId || runtime.renderStartedAt <= 0) return
              this.videoExport.elapsedMs = Date.now() - runtime.renderStartedAt
            }, 500)
          }
        })
      } catch (error) {
        exportPromise = Promise.reject(error)
      }

      void (async () => {
        try {
          const result = await exportPromise
          if (runtime.renderTimer !== undefined) {
            window.clearInterval(runtime.renderTimer)
            runtime.renderTimer = undefined
          }
          if (runtime.renderStartedAt > 0) {
            this.videoExport.elapsedMs = Date.now() - runtime.renderStartedAt
            runtime.renderStartedAt = 0
          }
          this.videoExport.finishedAt = Date.now()

          if (result.canceledByUser) {
            this.videoExport.status = 'canceled'
            this.videoExport.error = ''
            if (abortController.signal.aborted) {
              notice.log('视频导出已取消', 'info')
            }
          } else {
            const finalTotalFrames = result.totalFrames ?? this.videoExport.progress.totalFrames
            this.videoExport.status = 'completed'
            this.videoExport.outputPath = result.path ?? this.videoExport.outputPath
            this.videoExport.delivery = result.delivery
            this.videoExport.encoder = result.encoder === 'ffmpeg' ? 'ffmpeg' : 'webcodecs'
            this.videoExport.error = ''
            if (finalTotalFrames > 0) {
              this.videoExport.progress = {
                completedFrames: finalTotalFrames,
                totalFrames: finalTotalFrames,
                percent: 1,
                stage: 'finalizing'
              }
            } else {
              this.videoExport.progress = {
                ...this.videoExport.progress,
                percent: 1,
                stage: 'finalizing'
              }
            }
            const durationText = formatDuration(this.videoExport.elapsedMs)
            const encoderLabel = this.videoExport.encoder === 'ffmpeg' ? 'FFmpeg' : 'WebCodecs'
            const codecLabel = getExportVideoCodecLabel(spec.codec)
            const doneMessage = result.delivery === 'download'
              ? `视频导出完成（${encoderLabel} / ${codecLabel}），已触发浏览器下载：${this.videoExport.outputPath} 耗时：${durationText}`
              : `视频导出完成（${encoderLabel} / ${codecLabel}）：${this.videoExport.outputPath} 耗时：${durationText}`
            notice.log(doneMessage, 'success')
            if (spec.source === 'ui') {
              notice.alert(doneMessage, 'success', '视频导出成功', result)
            }
          }
        } catch (error) {
          if (runtime.renderTimer !== undefined) {
            window.clearInterval(runtime.renderTimer)
            runtime.renderTimer = undefined
          }
          if (runtime.renderStartedAt > 0) {
            this.videoExport.elapsedMs = Date.now() - runtime.renderStartedAt
            runtime.renderStartedAt = 0
          }
          this.videoExport.finishedAt = Date.now()

          if (error instanceof DOMException && error.name === 'AbortError') {
            this.videoExport.status = 'canceled'
            this.videoExport.error = ''
            notice.log('视频导出已取消', 'info')
          } else {
            const message = error instanceof Error ? error.message : String(error)
            this.videoExport.status = 'failed'
            this.videoExport.error = message
            notice.log(`视频导出失败：${message}`, 'error')
            if (spec.source === 'ui') {
              notice.alert(message, 'error', '视频导出失败')
            }
          }
        } finally {
          const finalSnapshot = this.buildVideoExportSnapshot()!
          recordVideoExportSnapshot(finalSnapshot)
          if (activeVideoExportRuntime?.jobId === jobId) {
            activeVideoExportRuntime = null
          }
          flushDeferredBlobUrlRevocations(this.mediaUrl)
          resolveCompletion(finalSnapshot)
        }
      })()

      return runtime
    },

    startVideoExportFromDialog(options: {
      startMs: number
      endMs: number
      fps: number
      quality: ExportQuality
      container: ExportContainer
      codec: ExportVideoCodec
      encoderMode: ExportEncoderMode
      width: number
      height: number
      useWebgl: boolean
    }): Promise<VideoExportJobSnapshot> {
      if (activeVideoExportRuntime || videoExportPreflightBusy) {
        throw new Error('已有视频导出任务正在进行中，请等待完成或先取消后再试')
      }
      const runtime = this.startVideoExportJob({
        source: 'ui',
        startMs: options.startMs,
        endMs: options.endMs,
        fps: options.fps,
        quality: options.quality,
        container: options.container,
        codec: options.codec,
        encoderMode: options.encoderMode,
        width: options.width,
        height: options.height,
        useWebgl: options.useWebgl
      })
      return runtime.completionPromise
    },

    async exportVideoForMcp(options: VideoExportOptions = {}) {
      if (this.InitializationPhase) {
        throw new Error('编辑器尚未加载工程，暂不能导出视频')
      }
      if (!isTauriRuntime()) {
        throw new Error('MCP 视频导出仅支持桌面端（Tauri）运行环境')
      }
      if (activeVideoExportRuntime || videoExportPreflightBusy) {
        throw new Error('已有视频导出任务正在进行中，请等待完成或先取消后再试')
      }
      if (typeof options.outputPath !== 'string' || !options.outputPath.trim()) {
        throw new Error('outputPath 不能为空')
      }

      const trimmedOutputPath = options.outputPath.trim()
      const inferredContainer = inferExportContainerFromPath(trimmedOutputPath)
      if (!inferredContainer) {
        throw new Error('outputPath 必须以 .mp4、.webm、.mkv 或 .mov 结尾')
      }
      if (options.container !== undefined && !isValidExportContainer(options.container)) {
        throw new Error('不支持的视频封装格式选项')
      }
      if (options.container !== undefined && options.container !== inferredContainer) {
        throw new Error(
          `outputPath 扩展名 (.${inferredContainer}) 与指定的封装格式 (${getExportContainerShortLabel(options.container)}) 不一致`
        )
      }
      const container: ExportContainer = options.container ?? inferredContainer

      let codec: ExportVideoCodec
      if (options.codec !== undefined) {
        if (!isValidExportVideoCodec(options.codec)) {
          throw new Error('不支持的视频编码格式选项')
        }
        if (!isCodecCompatibleWithContainer(container, options.codec)) {
          throw new Error(
            `封装格式 ${getExportContainerShortLabel(container)} 不支持视频编码 ${getExportVideoCodecLabel(options.codec)}`
          )
        }
        codec = options.codec
      } else {
        codec = normalizeVideoCodecForContainer(container, this.videoExportCodec)
      }

      const encoderMode: ExportEncoderMode = options.encoder !== undefined
        ? options.encoder
        : this.videoExportEncoder
      if (!isValidExportEncoderMode(encoderMode)) {
        throw new Error('不支持的视频编码器选项（可选 auto、webcodecs、ffmpeg）')
      }
      if (codec === 'prores' && encoderMode === 'webcodecs') {
        throw new Error('Apple ProRes 编码不支持 WebCodecs，请将 encoder 设为 ffmpeg 或 auto')
      }

      const useWebgl = typeof options.useWebgl === 'boolean' ? options.useWebgl : this.useWebglVideoExport
      if (!useWebgl && this.mediaUrl && !this.mediaFilePath) {
        throw new Error('独立渲染窗口需要本地媒体文件路径，请从本地文件重新导入视频后再导出')
      }
      if (encoderMode === 'ffmpeg' && this.mediaUrl && !this.mediaFilePath) {
        throw new Error('FFmpeg 导出需要本地媒体文件路径，请从本地文件重新导入视频后再导出')
      }

      const fps = options.fps ?? 60
      if (!VALID_EXPORT_FPS.has(fps)) {
        throw new Error('导出帧率仅支持 24、30、60 或 120 fps')
      }

      const quality = options.quality ?? 'very-high'
      if (!VALID_EXPORT_QUALITIES.has(quality)) {
        throw new Error('不支持的导出画质选项')
      }

      const startMs = options.startMs ?? 0
      if (!Number.isFinite(startMs) || startMs < 0) {
        throw new Error('导出开始时间必须为大于等于 0 的有限数字')
      }

      if (options.endMs !== undefined && (!Number.isFinite(options.endMs) || options.endMs <= startMs)) {
        throw new Error('导出结束时间必须大于开始时间')
      }

      const waitMs = options.waitMs ?? 15000
      if (!Number.isFinite(waitMs) || waitMs < 0 || waitMs > 60000) {
        throw new Error('waitMs 必须在 0 到 60000 毫秒之间')
      }

      const { width, height } = resolveVideoExportDimensions(
        this.screenWidth,
        this.screenHeight,
        options.width,
        options.height
      )

      videoExportPreflightBusy = true
      let runtime: ActiveVideoExportRuntime
      try {
        const effectiveMediaDuration = this.mediaUrl
          ? await this.resolveEffectiveMediaDurationMs()
          : 0

        let endMs: number
        if (options.endMs !== undefined) {
          endMs = options.endMs
        } else {
          if (this.mediaUrl && effectiveMediaDuration <= 0) {
            throw new Error('未能获取当前视频时长，请确认媒体已加载完成或显式传入 endMs')
          }
          endMs = this.getDefaultVideoExportEndMs(effectiveMediaDuration)
          if (!Number.isFinite(endMs) || endMs <= startMs) {
            throw new Error('当前工程没有可用于推导默认时长的视频或弹幕范围，请显式传入 endMs')
          }
        }

        const preparedOutputPath = await prepareVideoExportPath(trimmedOutputPath, container)

        runtime = this.startVideoExportJob({
          source: 'mcp',
          outputPath: preparedOutputPath,
          startMs,
          endMs,
          fps,
          quality,
          container,
          codec,
          encoderMode,
          width,
          height,
          useWebgl
        })
      } finally {
        videoExportPreflightBusy = false
      }

      const settled = waitMs > 0
        ? await waitForPromiseWithTimeout(runtime.completionPromise, waitMs)
        : null

      if (!settled) {
        return {
          ok: true,
          completed: false,
          ...(this.getVideoExportJobSnapshot(runtime.jobId)!)
        }
      }

      if (settled.status === 'failed') {
        throw new Error(settled.error || '视频导出失败')
      }

      return {
        ok: true,
        completed: settled.status === 'completed',
        ...settled
      }
    },

    async getVideoExportStatusForMcp(options: { jobId?: string; waitMs?: number } = {}) {
      const waitMs = options.waitMs ?? 0
      if (!Number.isFinite(waitMs) || waitMs < 0 || waitMs > 60000) {
        throw new Error('waitMs 必须在 0 到 60000 毫秒之间')
      }

      if (options.jobId !== undefined) {
        if (typeof options.jobId !== 'string' || !options.jobId.trim()) {
          throw new Error('jobId 不能为空字符串')
        }
        const jobId = options.jobId.trim()
        let snapshot = this.getVideoExportJobSnapshot(jobId)
        if (!snapshot) {
          throw new Error(`未找到视频导出任务: ${jobId}`)
        }
        if (
          snapshot.status === 'running' &&
          waitMs > 0 &&
          activeVideoExportRuntime?.jobId === jobId
        ) {
          const finished = await waitForPromiseWithTimeout(activeVideoExportRuntime.completionPromise, waitMs)
          snapshot = finished ?? this.getVideoExportJobSnapshot(jobId)!
        }
        return {
          ok: true,
          hasActiveJob: activeVideoExportRuntime !== null,
          ...snapshot
        }
      }

      if (activeVideoExportRuntime && waitMs > 0) {
        const activeRuntime = activeVideoExportRuntime
        const finished = await waitForPromiseWithTimeout(activeRuntime.completionPromise, waitMs)
        const snapshot = finished ?? this.getVideoExportJobSnapshot(activeRuntime.jobId)
        if (!snapshot) {
          return {
            ok: true,
            hasActiveJob: false,
            status: 'idle' as const
          }
        }
        return {
          ok: true,
          hasActiveJob: activeVideoExportRuntime !== null,
          ...snapshot
        }
      }

      const snapshot = this.getVideoExportJobSnapshot()
      if (!snapshot) {
        return {
          ok: true,
          hasActiveJob: false,
          status: 'idle' as const
        }
      }

      return {
        ok: true,
        hasActiveJob: activeVideoExportRuntime !== null,
        ...snapshot
      }
    },

    async cancelVideoExport(jobId?: string) {
      if (jobId !== undefined) {
        if (typeof jobId !== 'string' || !jobId.trim()) {
          throw new Error('jobId 不能为空字符串')
        }
        const trimmed = jobId.trim()
        if (activeVideoExportRuntime && activeVideoExportRuntime.jobId === trimmed) {
          const runtime = activeVideoExportRuntime
          runtime.abortController.abort()
          const snapshot = await runtime.completionPromise
          return {
            ok: true,
            canceled: snapshot.status === 'canceled',
            alreadyFinished: false,
            ...snapshot
          }
        }
        const existing = videoExportJobs.get(trimmed)
        if (!existing) {
          throw new Error(`未找到视频导出任务: ${trimmed}`)
        }
        return {
          ok: true,
          canceled: false,
          alreadyFinished: true,
          ...existing
        }
      }

      if (!activeVideoExportRuntime) {
        const latest = this.getVideoExportJobSnapshot()
        return {
          ok: true,
          canceled: false,
          alreadyFinished: Boolean(latest),
          ...(latest ?? { status: 'idle' as const })
        }
      }

      const runtime = activeVideoExportRuntime
      runtime.abortController.abort()
      const snapshot = await runtime.completionPromise
      return {
        ok: true,
        canceled: snapshot.status === 'canceled',
        alreadyFinished: false,
        ...snapshot
      }
    },

    async cancelVideoExportForMcp(options: { jobId?: string } = {}) {
      return this.cancelVideoExport(options.jobId)
    },

    async saveFolderProjectForMcp(backup = false) {
      return withEditorOperationLock(async () => {
        if (this.projectMode !== 'folder' || !this.activeFolderProjectPath) {
          throw new Error('保存和备份仅支持已打开的文件夹工程')
        }
        const payload = backup
          ? await backupFolderProject(this.activeFolderProjectPath, this.exportProject(), this.pendingFolderMediaPath)
          : await saveFolderProject(this.activeFolderProjectPath, this.exportProject(), this.pendingFolderMediaPath)
        await this.applyFolderProjectPayload(payload, true)
        void this.clearAutoSaveRecovery()
        await this.refreshFileSystemState().catch((err) => console.warn('[MCP] 刷新工程列表失败:', err))
        useNoticeStore().log(backup ? '[MCP] 文件夹工程已保存并备份' : '[MCP] 文件夹工程已保存', 'success')
        return {
          ok: true,
          projectMode: this.projectMode,
          projectPath: this.activeFolderProjectPath,
          projectName: this.activeFolderProjectConfig?.name || '',
          lastBackUpAt: this.activeFolderProjectConfig?.lastBackUpAt || null
        }
      })
    },

    async refreshFileSystemState(): Promise<FileSystemState> {
      const fsState: FileSystemState = isTauriRuntime()
        ? await getFileSystemState()
        : {
            configPath: '',
            documentsDataDir: '',
            logsDir: '',
            defaultProjectsDir: '',
            projects: await listWebProjects(),
            globalSettings: buildLocalGlobalSettings()
          }
      this.fileSystemState = fsState
      if (!this.globalSettingsLoaded) {
        this.applyGlobalSettings(fsState.globalSettings)
      }
      return fsState
    },

    async checkFolderProjectPathState(name: string, parentDir?: string): Promise<ProjectPathCheck> {
      const trimmedName = name.trim()
      if (!trimmedName) {
        throw new Error('工程名称不能为空')
      }
      if (!isTauriRuntime()) {
        const exists = await checkWebProjectNameExists(trimmedName)
        return { path: trimmedName, exists }
      }
      const trimmedParent = parentDir?.trim()
      const resolvedParent = trimmedParent || (this.fileSystemState ?? (await this.refreshFileSystemState())).defaultProjectsDir
      return checkFolderProjectPath(resolvedParent, trimmedName)
    },

    async activateFolderProjectPayload(
      payload: FolderProjectPayload,
      options: { logMessage: string; closeManager?: boolean; preserveCurrentMedia?: boolean }
    ) {
      this.pausePlayback()
      await this.applyFolderProjectPayload(payload, false, options.preserveCurrentMedia === true)
      await this.refreshFileSystemState().catch((err) => console.warn('[工程] 刷新工程列表失败:', err))
      if (options.closeManager !== false) {
        this.showProjectManager = false
      }
      useNoticeStore().log(options.logMessage, 'success')
      if (payload.warnings?.length) {
        for (const warning of payload.warnings) {
          useNoticeStore().alert(warning, 'warn', '媒体文件警告')
        }
      }
      return {
        ok: true,
        projectMode: this.projectMode,
        projectPath: payload.path,
        projectName: payload.config.name,
        config: payload.config,
        mediaFile: payload.mediaFile ?? null,
        warnings: payload.warnings ?? [],
        danmakuCount: this.danmakus.length,
        screen: { width: this.screenWidth, height: this.screenHeight },
        ready: !this.InitializationPhase
      }
    },

    async createFolderProjectFromInput(input: {
      name: string
      parentDir?: string
      fromCurrent?: boolean
      fromProject?: any
      fromProjectPath?: string
      mediaPath?: string
      copyMedia?: boolean
      description?: string
      closeManager?: boolean
    }) {
      return withEditorOperationLock(async () => {
        const trimmedName = input.name?.trim() || ''
        if (!trimmedName) {
          throw new Error('工程名称不能为空')
        }
        const trimmedFromPath = input.fromProjectPath?.trim() || ''
        const sourceCount = (input.fromCurrent ? 1 : 0)
          + (input.fromProject !== undefined ? 1 : 0)
          + (trimmedFromPath ? 1 : 0)
        if (sourceCount > 1) {
          throw new Error('fromCurrent、fromProject 和 fromProjectPath 最多只能指定一个')
        }
        const fromProject = input.fromCurrent ? this.exportProject() : input.fromProject

        if (!isTauriRuntime()) {
          const payload = await createWebProject({
            name: trimmedName,
            version: this.version,
            fromProject,
            description: input.description ?? ''
          })
          return this.activateFolderProjectPayload(payload, {
            logMessage: `[工程] 本地工程已创建：${payload.config.name}`,
            closeManager: input.closeManager,
            preserveCurrentMedia: Boolean(input.fromCurrent && this.mediaUrl)
          })
        }

        const resolvedParent = input.parentDir?.trim()
          || (this.fileSystemState ?? (await this.refreshFileSystemState())).defaultProjectsDir
        const payload = await createFolderProject({
          parentDir: resolvedParent,
          name: trimmedName,
          fromProject,
          fromProjectPath: trimmedFromPath || undefined,
          mediaPath: input.mediaPath?.trim() || undefined,
          copyMedia: input.copyMedia ?? true,
          description: input.description ?? ''
        })
        return this.activateFolderProjectPayload(payload, {
          logMessage: '[工程] 文件夹工程已创建',
          closeManager: input.closeManager
        })
      })
    },

    async loadFolderProjectFromPath(projectPath: string, closeManager = true) {
      return withEditorOperationLock(async () => {
        const trimmedPath = projectPath?.trim() || ''
        if (!trimmedPath) {
          throw new Error(isTauriRuntime() ? '工程路径不能为空' : '工程标识不能为空')
        }
        const payload = isTauriRuntime()
          ? await loadFolderProject(trimmedPath)
          : await loadWebProject(trimmedPath)
        return this.activateFolderProjectPayload(payload, {
          logMessage: isTauriRuntime()
            ? '[工程] 文件夹工程已加载'
            : `[工程] 本地工程已加载：${payload.config.name}`,
          closeManager
        })
      })
    },

    async importFolderProjectFromPath(projectPath?: string, closeManager = true) {
      return withEditorOperationLock(async () => {
        if (projectPath !== undefined && !projectPath.trim()) {
          throw new Error('工程路径不能为空')
        }
        const payload = await importFolderProject(projectPath?.trim() || undefined)
        if (!payload) {
          return null
        }
        return this.activateFolderProjectPayload(payload, {
          logMessage: '[工程] 文件夹工程已导入',
          closeManager
        })
      })
    },

    async editFolderProjectByInput(input: EditFolderProjectInput) {
      return withEditorOperationLock(async () => {
        if (!input.projectPath?.trim()) {
          throw new Error(isTauriRuntime() ? '工程路径不能为空' : '工程标识不能为空')
        }
        const isEditingActive = this.projectMode === 'folder'
          && isSameFsPath(this.activeFolderProjectPath, input.projectPath)

        if (!isTauriRuntime()) {
          const summary = await editWebProject({
            projectId: input.projectPath,
            name: input.name,
            description: input.description
          })
          if (isEditingActive) {
            this.activeFolderProjectPath = summary.path
            this.activeFolderProjectConfig = summary.config
          }
          const fsState = await this.refreshFileSystemState()
          useNoticeStore().log('[工程] 工程信息已更新', 'success')
          return {
            ok: true,
            project: summary,
            isActiveProject: isEditingActive,
            projectsCount: fsState.projects.length
          }
        }

        const prevMediaConfig = JSON.stringify(this.activeFolderProjectConfig?.media ?? null)
        const summary = await editFolderProject(input)
        if (isEditingActive) {
          this.activeFolderProjectPath = summary.path
          this.activeFolderProjectConfig = summary.config
          const mediaConfigChanged = input.mediaUseExternalLink !== undefined
            || input.mediaExternalPath !== undefined
            || prevMediaConfig !== JSON.stringify(summary.config.media ?? null)
          if (mediaConfigChanged) {
            this.pendingFolderMediaPath = ''
            if (summary.mediaPath) {
              await this.resolveMediaPath(summary.mediaPath)
            } else {
              this.setMediaSource('', '')
            }
            this.syncSavedMediaBaseline()
          }
        }
        const fsState = await this.refreshFileSystemState()
        useNoticeStore().log('[工程] 工程配置已更新', 'success')
        return {
          ok: true,
          project: summary,
          isActiveProject: isEditingActive,
          projectsCount: fsState.projects.length
        }
      })
    },

    async deleteFolderProjectByPath(projectPath: string, requireRegistered = true) {
      return withEditorOperationLock(async () => {
        const trimmedPath = projectPath?.trim() || ''
        if (!trimmedPath) {
          throw new Error(isTauriRuntime() ? '工程路径不能为空' : '工程标识不能为空')
        }
        let resolvedPath = trimmedPath
        let deletedLabel = trimmedPath
        if (requireRegistered) {
          const fsState = await this.refreshFileSystemState()
          const matched = fsState.projects.find((item) => isSameFsPath(item.path, trimmedPath))
          if (!matched) {
            throw new Error(`未在已注册工程列表中找到该工程：${trimmedPath}`)
          }
          resolvedPath = matched.path
          deletedLabel = matched.config.name || matched.path
        } else if (!isTauriRuntime()) {
          const matched = this.fileSystemState?.projects.find((item) => isSameFsPath(item.path, trimmedPath))
          if (matched?.config.name) {
            deletedLabel = matched.config.name
          }
        }
        if (isTauriRuntime()) {
          await removeFolderProject(resolvedPath)
        } else {
          await deleteWebProject(resolvedPath)
        }
        const deletedActive = this.projectMode === 'folder'
          && isSameFsPath(this.activeFolderProjectPath, resolvedPath)
        if (deletedActive) {
          await this.enterSingleFileMode(false)
        }
        const fsState = await this.refreshFileSystemState()
        useNoticeStore().log(`[工程] 工程已删除：${deletedLabel}`, 'success')
        return {
          ok: true,
          deletedPath: resolvedPath,
          wasActiveProject: deletedActive,
          projectMode: this.projectMode,
          projectsCount: fsState.projects.length
        }
      })
    },

    async applyImportedProject(
      project: any,
      options: { closeManager?: boolean; logMessage?: string } = {}
    ) {
      if (!project || typeof project !== 'object' || Array.isArray(project)) {
        throw new Error('工程文件格式无效（根节点必须是对象）')
      }
      if (project.danmakus !== undefined && !Array.isArray(project.danmakus)) {
        throw new Error('工程文件格式无效（danmakus 必须是数组）')
      }
      this.pausePlayback()
      this._clearPendingEditTimers()
      await this.enterSingleFileMode(false)
      await this.applyProject(project)
      historyManager.clear()
      historyManager.recordSnapshot(this.danmakus, `导入工程(${this.danmakus.length}条弹幕)`, true)
      this.markWorkspaceSaved()
      // 标记导入完成，触发缓冲池重构
      this.importTimestamp = Date.now()
      if (options.closeManager) {
        this.showProjectManager = false
      }
      if (options.logMessage) {
        useNoticeStore().log(options.logMessage, 'success')
      }
      return {
        ok: true,
        projectMode: this.projectMode,
        danmakuCount: this.danmakus.length,
        screen: { width: this.screenWidth, height: this.screenHeight },
        mediaUrl: this.mediaUrl || null,
        ready: !this.InitializationPhase
      }
    },

    async importSingleProjectFromPath(jsonPath: string) {
      return withEditorOperationLock(async () => {
        const trimmedPath = jsonPath?.trim() || ''
        if (!trimmedPath) {
          throw new Error('工程文件路径不能为空')
        }
        const project = await readProjectJsonFile(trimmedPath)
        return this.applyImportedProject(project, {
          closeManager: true,
          logMessage: `[工程] 已导入单文件工程：${trimmedPath}`
        })
      })
    },

    async applyImportedXmlText(xml: string, options: { closeManager?: boolean } = {}) {
      const notice = useNoticeStore()
      const { danmakus, errors } = parseXML(xml, {
        screenWidth: this.screenWidth,
        screenHeight: this.screenHeight,
        durationOffsetMs: this.importXmlDurationOffsetEnabled ? -50 : 0,
        maxLayers: this.maxLayers
      })

      this.pausePlayback()
      this._clearPendingEditTimers()
      this.danmakus = danmakus
      this.markDanmakusDirty()
      this.selectedIds = []
      this.trackSettings = {}
      this.trackSettingsRevision += 1
      this.danmakuGroups = []
      this.groupsRevision += 1
      this.timelineMarkers = []
      this.timelineBpm = createDefaultTimelineBpm()
      this.timelineLoop = createDefaultTimelineLoop()
      this.setTime(0)

      await this.enterSingleFileMode(false)
      historyManager.clear()
      historyManager.recordSnapshot(this.danmakus, `导入 XML (${danmakus.length}条弹幕)`, true)
      this.markWorkspaceSaved()

      if (errors.length > 0) {
        console.warn(`[XML 导入] 共跳过 ${errors.length} 条异常弹幕`)
      }

      // 标记导入完成，触发缓冲池重构
      this.importTimestamp = Date.now()
      if (options.closeManager) {
        this.showProjectManager = false
      }

      const errorDetails = errors.map((error) => ({
        message: error.message,
        ...error.metadata
      }))
      notice.alert(
        errors.length === 0 ? `共 ${danmakus.length} 条，未见异常弹幕` : `共 ${danmakus.length} 条，共跳过 ${errors.length} 条异常弹幕，导出日志以查看详情`,
        errors.length === 0 ? 'success' : 'warn',
        'XML导入成功',
        errorDetails.length > 0 ? errorDetails : undefined
      )

      return {
        ok: true,
        projectMode: this.projectMode,
        danmakuCount: danmakus.length,
        skippedCount: errors.length,
        screen: { width: this.screenWidth, height: this.screenHeight },
        ready: !this.InitializationPhase
      }
    },

    async importXmlFromPath(xmlPath: string) {
      return withEditorOperationLock(async () => {
        const trimmedPath = xmlPath?.trim() || ''
        if (!trimmedPath) {
          throw new Error('XML 文件路径不能为空')
        }
        const xml = await readXmlFile(trimmedPath)
        return this.applyImportedXmlText(xml, { closeManager: true })
      })
    },

    async skipProjectManager() {
      return withEditorOperationLock(async () => {
        const wasInitializationPhase = this.InitializationPhase
        if (wasInitializationPhase) {
          this.pausePlayback()
          await this.enterSingleFileMode(true)
          useNoticeStore().log(
            isTauriRuntime() ? '[工程] 已跳过文件夹工程并进入单文件模式' : '[工程] 已跳过工程管理并进入单文件模式',
            'info'
          )
        }
        this.showProjectManager = false
        return {
          ok: true,
          enteredSingleFileMode: wasInitializationPhase,
          projectMode: this.projectMode,
          danmakuCount: this.danmakus.length,
          ready: !this.InitializationPhase
        }
      })
    },

    markDanmakusDirty() {
      this.danmakusRevision += 1
    },

    setTime(time: number) {
      if (typeof time !== 'number' || !Number.isFinite(time)) return
      const nextTime = Math.max(0, time)
      this.currentTime = nextTime
      this.seekVersion += 1
      if (this.playing) {
        playbackAnchorTimeMs = nextTime
        playbackAnchorPerfMs = performance.now()
      }
      notifyPlaybackTick(nextTime, true)
    },

    setPlaybackRate(rate: number) {
      if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) return
      const clamped = clampPlaybackRate(rate)
      if (this.playing) {
        const now = performance.now()
        const prevRate = Number.isFinite(this.playbackRate) && this.playbackRate > 0 ? this.playbackRate : 1
        const liveTime = Math.max(0, playbackAnchorTimeMs + (now - playbackAnchorPerfMs) * prevRate)
        playbackAnchorTimeMs = liveTime
        playbackAnchorPerfMs = now
        this.currentTime = liveTime
      }
      this.playbackRate = clamped
    },

    applyGlobalSettings(settings: GlobalSettings) {
      if (typeof settings.playheadStepMs === 'number' && Number.isFinite(settings.playheadStepMs) && settings.playheadStepMs > 0) {
        this.playheadStepMs = settings.playheadStepMs
      }
      if (settings.danmakuDuration && (settings.danmakuDuration.mode === 'ms' || settings.danmakuDuration.mode === 'multiplier')) {
        const val = settings.danmakuDuration.value
        this.danmakuDuration = {
          mode: settings.danmakuDuration.mode,
          value: typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : 1000
        }
      }
      this.selectedDanmakuTemplateName = settings.selectedDanmakuTemplateName || ''
      this.replaceDefaultDanmakuWithTemplate = settings.replaceDefaultDanmakuWithTemplate || false
      this.useWebglVideoExport = typeof settings.useWebglVideoExport === 'boolean'
        ? settings.useWebglVideoExport
        : true
      this.videoExportEncoder = normalizeExportEncoderMode(settings.videoExportEncoder)
      this.videoExportContainer = normalizeExportContainer(settings.videoExportContainer)
      this.videoExportCodec = normalizeVideoCodecForContainer(
        this.videoExportContainer,
        settings.videoExportCodec
      )
      this.previewRenderer = settings.previewRenderer === 'dom' ? 'dom' : 'webgl'
      this.autoSaveInterval = parseAutoSaveInterval(settings.autoSaveInterval)
      this.globalSettingsLoaded = true
      if (this.danmakuTemplatesLoaded && !this.danmakuTemplates.some(
        (template) => template.name === this.selectedDanmakuTemplateName
      )) {
        this.selectedDanmakuTemplateName = this.danmakuTemplates[0]?.name || ''
        this.persistGlobalSettings()
      }
    },

    persistGlobalSettings() {
      const settings: GlobalSettings = {
        playheadStepMs: this.playheadStepMs,
        danmakuDuration: { ...this.danmakuDuration },
        selectedDanmakuTemplateName: this.selectedDanmakuTemplateName || null,
        replaceDefaultDanmakuWithTemplate: this.replaceDefaultDanmakuWithTemplate,
        useWebglVideoExport: this.useWebglVideoExport,
        videoExportEncoder: this.videoExportEncoder,
        videoExportContainer: this.videoExportContainer,
        videoExportCodec: this.videoExportCodec,
        previewRenderer: this.previewRenderer,
        autoSaveInterval: this.autoSaveInterval
      }

      if (isTauriRuntime()) {
        globalSettingsSaveQueue = globalSettingsSaveQueue
          .then(() => updateGlobalSettings(settings))
          .catch((error) => useNoticeStore().log('[配置] 保存全局设置失败', 'error', error))
      } else {
        try {
          localStorage.setItem(GLOBAL_SETTINGS_STORAGE_KEY, JSON.stringify(settings))
        } catch (error) {
          useNoticeStore().log('[配置] 保存本地全局设置失败', 'warn', error)
        }
      }
    },

    setPlayheadStepMs(value: number) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return
      this.playheadStepMs = value
      this.persistGlobalSettings()
    },
     
    startPlayback() {
      if (playbackRafId !== null) {
        cancelAnimationFrame(playbackRafId)
        playbackRafId = null
      }
      this.playing = true
      let baseTime = Number.isFinite(this.currentTime) ? Math.max(0, this.currentTime) : 0
      const hasValidLoop = this.timelineLoop.enabled && this.timelineLoop.endMs > this.timelineLoop.startMs
      let wrappedOnStart = false
      if (hasValidLoop && baseTime >= this.timelineLoop.endMs) {
        baseTime = this.timelineLoop.startMs
        this.seekVersion += 1
        lastLoopSeekPerfMs = performance.now()
        wrappedOnStart = true
      }
      this.currentTime = baseTime
      playbackAnchorTimeMs = baseTime
      playbackAnchorPerfMs = performance.now()
      if (wrappedOnStart) {
        notifyPlaybackTick(baseTime, true)
      }

      const loop = () => {
        if (!this.playing) {
          playbackRafId = null
          return
        }
        const now = performance.now()
        const media = this.mediaElement
        const mediaPlaying = Boolean(
          media &&
          this.mediaUrl &&
          !media.paused &&
          !media.seeking &&
          !media.ended &&
          media.readyState >= 2 &&
          Number.isFinite(media.currentTime)
        )
        const rate = Number.isFinite(this.playbackRate) && this.playbackRate > 0
          ? this.playbackRate
          : 1
        let nextTime = playbackAnchorTimeMs + (now - playbackAnchorPerfMs) * rate
        const loopActive = this.timelineLoop.enabled && this.timelineLoop.endMs > this.timelineLoop.startMs
        const inLoopSeekCooldown = now - lastLoopSeekPerfMs < 140
        if (mediaPlaying && media && !inLoopSeekCooldown) {
          const mediaTimeMs = media.currentTime * 1000
          const drift = mediaTimeMs - nextTime
          const minDriftMs = Math.max(25, 40 * rate)
          const maxDriftMs = Math.max(500, 500 * rate)
          if (Math.abs(drift) > minDriftMs && Math.abs(drift) < maxDriftMs) {
            playbackAnchorTimeMs = mediaTimeMs
            playbackAnchorPerfMs = now
            nextTime = mediaTimeMs
          }
        }
        let clampedTime = Math.max(0, nextTime)
        let looped = false
        if (loopActive && clampedTime >= this.timelineLoop.endMs) {
          const loopStart = Math.max(0, this.timelineLoop.startMs)
          clampedTime = loopStart
          playbackAnchorTimeMs = loopStart
          playbackAnchorPerfMs = now
          lastLoopSeekPerfMs = now
          this.seekVersion += 1
          looped = true
        }
        this.currentTime = clampedTime
        notifyPlaybackTick(clampedTime, looped)
        playbackRafId = requestAnimationFrame(loop)
      }
      playbackRafId = requestAnimationFrame(loop)
    },

    pausePlayback() {
      this.playing = false
      if (playbackRafId !== null) {
        cancelAnimationFrame(playbackRafId)
        playbackRafId = null
      }
    },

    setTimelineDragPreview(preview: TimelineDragPreview | null) {
      this.timelineDragPreview = preview ? markRaw(preview) : null
    },

    markWorkspaceSaved() {
      savedWorkspaceBaseline = captureWorkspaceProgressBaseline({
        projectMode: this.projectMode,
        danmakus: this.danmakus,
        mediaFilePath: this.mediaFilePath,
        mediaUrl: this.mediaUrl,
        pendingFolderMediaPath: this.pendingFolderMediaPath,
        screenWidth: this.screenWidth,
        screenHeight: this.screenHeight,
        maxLayers: this.maxLayers,
        allowNegativeValues: this.allowNegativeValues,
        showSpectrogram: this.showSpectrogram,
        spectrogramColorScheme: this.spectrogramColorScheme,
        spectrogramCustomColor: this.spectrogramCustomColor,
        danmakuColorForBlock: this.danmakuColorForBlock,
        timelineMarkers: this.timelineMarkers,
        timelineBpm: this.timelineBpm,
        timelineLoop: this.timelineLoop,
        showWaveform: this.showWaveform,
        waveformColor: this.waveformColor,
        trackSettings: this.trackSettings,
        danmakuGroups: this.danmakuGroups,
        historySignature: historyManager.getHistorySignature()
      })
    },

    syncSavedMediaBaseline() {
      if (!savedWorkspaceBaseline) return
      savedWorkspaceBaseline = {
        ...savedWorkspaceBaseline,
        media: buildMediaBaseline(this)
      }
    },

    hasUnsavedWorkspaceChanges(): boolean {
      if (this.InitializationPhase) return false
      return hasWorkspaceProgressChanges({
        projectMode: this.projectMode,
        danmakus: this.danmakus,
        mediaFilePath: this.mediaFilePath,
        mediaUrl: this.mediaUrl,
        pendingFolderMediaPath: this.pendingFolderMediaPath,
        screenWidth: this.screenWidth,
        screenHeight: this.screenHeight,
        maxLayers: this.maxLayers,
        allowNegativeValues: this.allowNegativeValues,
        showSpectrogram: this.showSpectrogram,
        spectrogramColorScheme: this.spectrogramColorScheme,
        spectrogramCustomColor: this.spectrogramCustomColor,
        danmakuColorForBlock: this.danmakuColorForBlock,
        timelineMarkers: this.timelineMarkers,
        timelineBpm: this.timelineBpm,
        timelineLoop: this.timelineLoop,
        showWaveform: this.showWaveform,
        waveformColor: this.waveformColor,
        trackSettings: this.trackSettings,
        danmakuGroups: this.danmakuGroups,
        historySignature: historyManager.getHistorySignature()
      }, savedWorkspaceBaseline)
    },

    saveToLocal() {
      const notice = useNoticeStore()
      if (this.projectMode === 'folder') {
        notice.log(
          isTauriRuntime() ? '[缓存] 文件夹工程不会写入本地缓存，请使用保存工程' : '[缓存] 当前工程请使用 Ctrl+S 保存',
          'warn'
        )
        return
      }

      this._flushPendingHistoryTimers()
      const project = this.exportProject()
      if (saveProject(project)) {
        this.markWorkspaceSaved()
        void this.clearAutoSaveRecovery()
        console.log('已保存到本地')
      } else {
        notice.alert('保存到本地缓存失败（可能超出浏览器存储空间限制），请使用导出 JSON 文件保存工程', 'error', '保存失败')
      }
    },

    async loadFromLocal() {
      if (this.projectMode === 'folder') {
        useNoticeStore().log(
          isTauriRuntime() ? '[缓存] 文件夹工程不会从本地缓存恢复' : '[缓存] 请从工程管理加载已保存的工程',
          'warn'
        )
        return
      }

      const project = loadProject()

      if (!project) {
        console.warn('没有可加载的项目')
        return
      }

      this.pausePlayback()
      this._clearPendingEditTimers()
      await this.applyProject(project)
      historyManager.recordSnapshot(this.danmakus, `加载工程(${this.danmakus.length}条弹幕)`, true)
      this.markWorkspaceSaved()

      console.log('加载完成')
    },

    async exportProjectJsonFile(): Promise<boolean> {
      const project: Record<string, any> = this.exportProject()
      const activeName = this.projectMode === 'folder' ? this.activeFolderProjectConfig?.name : ''
      if (activeName) {
        project.meta = {
          ...project.meta,
          name: activeName
        }
      }
      if (!isTauriRuntime()) {
        project.media = { path: '', url: '' }
      }

      const blob = new Blob(
        [JSON.stringify(project, null, 2)],
        { type: 'application/json' }
      )

      return saveBlobWithFallback(blob, sanitizeJsonExportFilename(activeName), {
        description: 'JSON 工程文件',
        accept: {
          'application/json': ['.json']
        }
      })
    },

    async downloadProject() {
      if (this.projectMode === 'folder') {
        if (this.activeFolderProjectPath) {
          await this.saveActiveFolderProject()
        } else {
          useNoticeStore().log(
            isTauriRuntime() ? '[工程] 当前没有可保存的文件夹工程' : '[工程] 当前没有可保存的工程',
            'warn'
          )
        }
        return
      }

      this._flushPendingHistoryTimers()
      const saved = await this.exportProjectJsonFile()
      if (saved) {
        this.markWorkspaceSaved()
        void this.clearAutoSaveRecovery()
      }
    },

    async downloadXml() {
      const xml = toXML(this.danmakus, {
        useRatioPosition: this.exportXmlAsRatio,
        screenWidth: this.screenWidth,
        screenHeight: this.screenHeight,
        durationOffsetMs: this.exportXmlDurationOffsetEnabled ? 50 : 0
      })
      const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' })

      await saveBlobWithFallback(blob, 'danmaku.xml', {
        description: 'XML 弹幕文件',
        accept: {
          'application/xml': ['.xml'],
          'text/xml': ['.xml']
        }
      })
    },

    loadFromFile(file: File) {
      const notice = useNoticeStore()
      const reader = new FileReader()

      reader.onload = async () => {
        try {
          const project = JSON.parse(String(reader.result ?? ''))
          await withEditorOperationLock(() => this.applyImportedProject(project))
          console.log('文件加载成功')
        } catch (e) {
          console.error('文件解析失败', e)
          notice.alert((e instanceof Error ? e.message : String(e)), 'error', '文件解析失败: ', e)
        }
      }

      reader.onerror = () => {
        notice.alert('读取工程文件失败', 'error', '文件读取错误', reader.error)
      }

      reader.readAsText(file)
    },

    loadXmlFromFile(file: File) {
      const notice = useNoticeStore()
      const reader = new FileReader()

      reader.onload = async () => {
        try {
          const xml = String(reader.result ?? '')
          await withEditorOperationLock(() => this.applyImportedXmlText(xml))
        } catch (error) {
          notice.alert(error instanceof Error ? error.message : String(error), 'error', 'XML解析失败', error)
        }
      }

      reader.onerror = () => {
        notice.alert('读取 XML 文件失败', 'error', '文件读取错误', reader.error)
      }

      reader.readAsText(file)
    },

    selectDanmaku(id: string, multi = false) {
      if (multi) {
        if (this.selectedIds.includes(id)) {
          this.selectedIds = this.selectedIds.filter(i => i !== id)
        } else {
          this.selectedIds.push(id)
        }
      } else {
        this.selectedIds = [id]
      }
    },

    clearSelection() {
      this.selectedIds = []
    },
    
    _clearPendingEditTimers() {
      if (this._applyDeepPatchDebounceTimer) {
        clearTimeout(this._applyDeepPatchDebounceTimer)
        this._applyDeepPatchDebounceTimer = null
      }
      if (this._moveSelectedLayersDebounceTimer) {
        clearTimeout(this._moveSelectedLayersDebounceTimer)
        this._moveSelectedLayersDebounceTimer = null
      }
      if (playheadMoveTimer) {
        clearTimeout(playheadMoveTimer)
        playheadMoveTimer = null
      }
    },

    _flushPendingHistoryTimers() {
      if (playheadMoveTimer) {
        clearTimeout(playheadMoveTimer)
        playheadMoveTimer = null
      }
      let needsFlush = false
      if (this._applyDeepPatchDebounceTimer) {
        clearTimeout(this._applyDeepPatchDebounceTimer)
        this._applyDeepPatchDebounceTimer = null
        needsFlush = true
      }
      if (this._moveSelectedLayersDebounceTimer) {
        clearTimeout(this._moveSelectedLayersDebounceTimer)
        this._moveSelectedLayersDebounceTimer = null
        needsFlush = true
      }
      if (needsFlush) {
        historyManager.recordSnapshot(this.danmakus, '属性编辑', true)
      }
    },

    _mergePatchObject(obj: any, patch: any) {
      if (!obj || typeof obj !== 'object' || !patch || typeof patch !== 'object') return
      const blockedKeys = new Set(['__proto__', 'constructor', 'prototype'])

      for (const [key, value] of Object.entries(patch)) {
        if (blockedKeys.has(key)) continue

        // 情况1：路径写法（优先级最高）
        if (key.includes('.')) {
          const keys = key.split('.')
          if (keys.some((segment) => blockedKeys.has(segment))) continue
          let current = obj

          for (let i = 0; i < keys.length - 1; i++) {
            const k = keys[i]
            if (!current[k] || typeof current[k] !== 'object') {
              current[k] = {}
            }
            current = current[k]
          }

          current[keys[keys.length - 1]] = value
          continue
        }

        // 情况2：value 是对象 → 递归 merge
        if (
          value &&
          typeof value === 'object' &&
          !Array.isArray(value)
        ) {
          if (!obj[key] || typeof obj[key] !== 'object') {
            obj[key] = {}
          }

          this._mergePatchObject(obj[key], value)
          continue
        }

        // 情况3：普通值
        obj[key] = value
      }
    },

    _schedulePatchCommit(id: string, patch: any) {
      if (this._applyDeepPatchDebounceTimer) {
        clearTimeout(this._applyDeepPatchDebounceTimer)
      }

      this._applyDeepPatchDebounceTimer = setTimeout(() => {
        this._applyDeepPatchDebounceTimer = null
        historyManager.recordSnapshot(this.danmakus, undefined, true)
        this._checkAndMovePlayhead(patch, id)
      }, 100)
    },

    _applyDeepPatch(id: string, obj: any, patch: any) {
      this._mergePatchObject(obj, patch)
      this.markDanmakusDirty()
      this._schedulePatchCommit(id, patch)
    },

    updateDanmaku(id: string, patch: any) {
      const d = this.danmakus.find((d: any) => d.id === id)
      if (!d) return
      if (isLayerLocked(d.layer, this.trackSettings)) {
        useNoticeStore().alert(`弹幕所在轨道（${formatLockedTracksSummary([d], this.trackSettings)}）已锁定，无法编辑`, 'warn')
        return
      }

      this._mergePatchObject(d, patch)
      this.markDanmakusDirty()
      this._schedulePatchCommit(id, patch)
    },

    updateSelectedDanmakus(patch: any) {
      if (this.selectedIds.length === 0) return
      const lockedItems = getLockedDanmakusFromIds(this.danmakus, this.selectedIds, this.trackSettings)
      if (lockedItems.length > 0) {
        useNoticeStore().alert(
          `所选弹幕位于已锁定轨道（${formatLockedTracksSummary(lockedItems, this.trackSettings)}），无法编辑，请先解锁对应轨道`,
          'warn'
        )
        return
      }
      const selectedSet = new Set(this.selectedIds)
      let lastUpdatedId: string | null = null
      this.danmakus.forEach((d: any) => {
        if (selectedSet.has(d.id)) {
          this._mergePatchObject(d, patch)
          lastUpdatedId = d.id
        }
      })
      if (lastUpdatedId !== null) {
        this.markDanmakusDirty()
        this._schedulePatchCommit(lastUpdatedId, patch)
      }
    },
    
    /**
     * 检查是否需要移动播放头
     */
    _checkAndMovePlayhead(patch: any, danmakuId: string): void {
      if (!patch || typeof patch !== 'object') return
      const hasDuration = patch['animation.duration'] !== undefined || 
                      (patch.animation?.duration !== undefined)
      const hasStartTime = patch['startTime'] !== undefined || 
                      (patch.startTime !== undefined)
      const hasChangedGrop1 = patch['transform.end.x'] !== undefined || 
                      (patch.transform?.end?.x !== undefined) ||
                      patch['transform.end.y'] !== undefined || 
                      (patch.transform?.end?.y !== undefined) ||
                      patch['opacity.to'] !== undefined || 
                      (patch.opacity?.to !== undefined)
      const hasChangedGrop2 = !(hasChangedGrop1 || hasDuration || hasStartTime)
      const danmaku = this.danmakus.find((d: any) => d.id === danmakuId)
      if (!danmaku) return

      if (hasChangedGrop1) {
        const endTime = danmaku.startTime + danmaku.animation.duration
        this.setTime(endTime)
      }
      if (hasChangedGrop2) {
        this.setTime(danmaku.startTime)
      }
      if (hasDuration || hasStartTime) {
        if (playheadMoveTimer) {
          clearTimeout(playheadMoveTimer)
        }
        playheadMoveTimer = setTimeout(() => {
          playheadMoveTimer = null
          const target = this.danmakus.find((d: any) => d.id === danmakuId)
          if (!target) return
          const targetTime = hasDuration
            ? target.startTime + target.animation.duration
            : target.startTime
          this.setTime(targetTime)
        }, 10)
      }
    },

    setMediaSource(url: string, path = '') {
      const prevUrl = this.mediaUrl
      if (!url || prevUrl !== url) {
        this.mediaDuration = 0
      }
      this.mediaUrl = url
      this.mediaFilePath = path
      if (prevUrl && prevUrl !== url) {
        revokeBlobUrlSafely(prevUrl)
      }
    },

    setImportedMediaSource(url: string, path = '') {
      this.setMediaSource(url, path)
      if (this.projectMode === 'folder' && path) {
        this.pendingFolderMediaPath = path
      }
    },

    setMediaDuration(duration: number) {
      this.mediaDuration = duration
    },

    setMediaFilePath(path: string) {
      this.mediaFilePath = path
    },

    async resolveMediaPath(path?: string) {
      const notice = useNoticeStore()
      path = path ?? this.mediaFilePath
      if (!path) return

      this.mediaFilePath = path

      if (!isTauriRuntime()) {
        if (path.startsWith('file://')) {
          this.setMediaSource(path, path)
        }
        return
      }

      try {
        const media = await registerMediaPath(path)
        this.setMediaSource(media.url, media.path)
        notice.log('成功读取媒体文件', 'success')
      } catch (error) {
        notice.alert('无法读取工程中指向的媒体文件，请重新选择', 'error', '错误', path + error)
        this.setMediaSource('', this.mediaFilePath)
      }
    },

    setMediaElement(element: HTMLMediaElement | null) {
      this.mediaElement = element
    },

    async enterSingleFileMode(loadCached = true): Promise<void> {
      this._clearPendingEditTimers()
      this.InitializationPhase = false
      this.projectMode = 'single'
      this.activeFolderProjectPath = ''
      this.activeFolderProjectConfig = null
      this.pendingFolderMediaPath = ''

      if (loadCached) {
        const project = loadProject()
        if (project) {
          await this.applyProject(project)
          historyManager.clear()
          historyManager.recordSnapshot(this.danmakus, `加载工程(${this.danmakus.length}条弹幕)`, true)
        } else {
          historyManager.ensureBaseline(this.danmakus, '初始工程状态')
        }
        this.markWorkspaceSaved()
      }
    },

    async applyFolderProjectPayload(payload: FolderProjectPayload, isEditing = false, preserveCurrentMedia = false) {
      if (!isEditing) {
        this._clearPendingEditTimers()
      }
      this.InitializationPhase = false
      this.projectMode = 'folder'
      this.activeFolderProjectPath = payload.path
      this.activeFolderProjectConfig = payload.config
      this.pendingFolderMediaPath = ''

      await this.applyProject(payload.project, isEditing, preserveCurrentMedia)

      if (isTauriRuntime() && payload.mediaFile?.path) {
        this.setMediaSource(convertMediaPathToUrl(payload.mediaFile.path), payload.mediaFile.path)
      }

      historyManager.clear()
      historyManager.recordSnapshot(
        this.danmakus,
        `${isTauriRuntime() ? '加载文件夹工程' : '加载工程'}(${this.danmakus.length}条弹幕)`,
        true
      )
      this.markWorkspaceSaved()
      this.importTimestamp = Date.now()
    },

    async saveActiveFolderProject() {
      return withEditorOperationLock(async () => {
        const notice = useNoticeStore()
        if (this.projectMode !== 'folder' || !this.activeFolderProjectPath) {
          notice.log(
            isTauriRuntime() ? '[工程] 当前没有可保存的文件夹工程' : '[工程] 当前没有可保存的工程',
            'warn'
          )
          return
        }

        this._flushPendingHistoryTimers()

        if (!isTauriRuntime()) {
          try {
            const payload = await saveWebProject(
              this.activeFolderProjectPath,
              this.exportProject(),
              this.version
            )
            this.activeFolderProjectConfig = payload.config
            this.markWorkspaceSaved()
            void this.clearAutoSaveRecovery()
            void this.refreshFileSystemState().catch((err) => console.warn('[工程] 刷新工程列表失败:', err))
            notice.log(`[工程] 工程已保存：${payload.config.name}`, 'success')
          } catch (error) {
            notice.alert(error instanceof Error ? error.message : String(error), 'error', '保存工程失败', error)
          }
          return
        }

        try {
          const payload = await saveFolderProject(
            this.activeFolderProjectPath,
            this.exportProject(),
            this.pendingFolderMediaPath
          )
          await this.applyFolderProjectPayload(payload, true)
          void this.clearAutoSaveRecovery()
          void this.refreshFileSystemState().catch((err) => console.warn('[工程] 刷新工程列表失败:', err))
          notice.log('[工程] 文件夹工程已保存', 'success')
        } catch (error) {
          notice.alert(error instanceof Error ? error.message : String(error), 'error', '保存文件夹工程失败', error)
        }
      })
    },

    async backupActiveFolderProject() {
      const notice = useNoticeStore()
      if (!isTauriRuntime()) {
        notice.log('[工程] 网页版不支持文件夹备份，请使用导出工程', 'warn')
        return
      }
      if (this.projectMode !== 'folder' || !this.activeFolderProjectPath) {
        notice.log('[工程] 单文件工程不支持文件夹备份', 'warn')
        return
      }

      this._flushPendingHistoryTimers()

      try {
        const payload = await backupFolderProject(
          this.activeFolderProjectPath,
          this.exportProject(),
          this.pendingFolderMediaPath
        )
        await this.applyFolderProjectPayload(payload, true)
        void this.clearAutoSaveRecovery()
        void this.refreshFileSystemState().catch((err) => console.warn('[工程] 刷新工程列表失败:', err))
        notice.log('[工程] 文件夹工程已保存并备份', 'success')
      } catch (error) {
        notice.alert(error instanceof Error ? error.message : String(error), 'error', '备份文件夹工程失败', error)
      }
    },
    
    // 时间轴视图相关操作
    setTimelineView(scale: number, offset: number, scrollTop?: number) {
      if (Number.isFinite(scale)) {
        this.timelineScale = Math.max(0.01, Math.min(3, scale))
      }

      if (Number.isFinite(offset)) {
        this.timelineOffset = Math.max(0, offset)
      }

      if (Number.isFinite(scrollTop)) {
        this.timelineScrollTop = Math.max(0, scrollTop as number)
      }
    },

    // 工程参数加载
    async applyProject(project: any, isEditing = false, preserveCurrentMedia = false) {
      this.danmakus = Array.isArray(project?.danmakus) ? project.danmakus : []
      this.markDanmakusDirty()
      if (!isEditing) {
        this.selectedIds = []
      }

      if (!preserveCurrentMedia) {
        const mediaPath = getProjectMediaPath(project?.media)

        if (mediaPath) {
          await this.resolveMediaPath(mediaPath)
        } else if (typeof project?.media?.url === 'string' && project.media.url && !project.media.url.startsWith('blob:')) {
          this.setMediaSource(project.media.url, '')
        } else {
          this.setMediaSource('', '')
        }
      }

      if (typeof project?.player?.screenWidth === 'number' && Number.isFinite(project.player.screenWidth) && project.player.screenWidth > 0) {
        this.screenWidth = Math.max(10, Math.round(project.player.screenWidth))
      }
      if (typeof project?.player?.screenHeight === 'number' && Number.isFinite(project.player.screenHeight) && project.player.screenHeight > 0) {
        this.screenHeight = Math.max(10, Math.round(project.player.screenHeight))
      }
      if (typeof project?.player?.screenScale === 'number' && Number.isFinite(project.player.screenScale) && project.player.screenScale > 0) {
        this.setScreenScale(project.player.screenScale)
      }
      if (typeof project?.player?.maxLayers === 'number' && Number.isFinite(project.player.maxLayers)) {
        this.setMaxLayers(project.player.maxLayers)
      }
      if (typeof project?.preprocess?.allowNegativeValues === 'boolean') {
        this.allowNegativeValues = project.preprocess.allowNegativeValues
      }
      if (typeof project?.timeline?.showSpectrogram === 'boolean') {
        this.showSpectrogram = project.timeline.showSpectrogram
      }
      if (typeof project?.timeline?.spectrogramColorScheme === 'string') {
        this.spectrogramColorScheme = project.timeline.spectrogramColorScheme
      }
      if (typeof project?.timeline?.spectrogramCustomColor === 'string') {
        this.spectrogramCustomColor = project.timeline.spectrogramCustomColor
      }
      if (typeof project?.timeline?.danmakuColorForBlock === 'boolean') {
        this.danmakuColorForBlock = project.timeline.danmakuColorForBlock
      }
      if (project?.timeline?.markers !== undefined) {
        this.timelineMarkers = sanitizeTimelineMarkers(project.timeline.markers)
      } else {
        this.timelineMarkers = []
      }
      if (project?.timeline?.bpm !== undefined) {
        this.timelineBpm = sanitizeTimelineBpm(project.timeline.bpm)
      } else {
        this.timelineBpm = createDefaultTimelineBpm()
      }
      if (project?.timeline?.loopRange !== undefined) {
        this.timelineLoop = sanitizeTimelineLoop(project.timeline.loopRange)
      } else {
        this.timelineLoop = createDefaultTimelineLoop()
      }
      if (typeof project?.timeline?.showWaveform === 'boolean') {
        this.showWaveform = project.timeline.showWaveform
      } else {
        this.showWaveform = false
      }
      if (typeof project?.timeline?.waveformColor === 'string') {
        this.waveformColor = sanitizeWaveformColor(project.timeline.waveformColor, DEFAULT_WAVEFORM_COLOR)
      } else {
        this.waveformColor = DEFAULT_WAVEFORM_COLOR
      }

      this.setTime(
        typeof project?.timeline?.currentTime === 'number' && Number.isFinite(project.timeline.currentTime)
          ? Math.max(0, Math.round(project.timeline.currentTime))
          : 0
      )

      this.setTimelineView(
        typeof project?.timeline?.scale === 'number' ? project.timeline.scale : 0.1,
        typeof project?.timeline?.offset === 'number' ? project.timeline.offset : 0,
        typeof project?.timeline?.scrollTop === 'number' ? project.timeline.scrollTop : 0,
      )

      this.trackSettings = sanitizeTrackSettings(project?.tracks)
      this.trackSettingsRevision += 1
      const validIds = new Set<string>(this.danmakus.map((d: DanmakuItem) => d.id).filter(Boolean))
      this.danmakuGroups = sanitizeDanmakuGroups(project?.groups, validIds)
      this.groupsRevision += 1
    },

    // 导出时包含视频信息
    exportProject() {
      const persistedMediaUrl = this.mediaFilePath
        || (this.mediaUrl && !this.mediaUrl.startsWith('blob:') ? this.mediaUrl : '')
      const tracks = serializeTrackSettings(this.trackSettings)
      const groups = serializeDanmakuGroups(this.danmakuGroups)
      return {
        meta: {
          version: this.version,
          createdAt: Date.now()
        },
        timeline: {
          currentTime: this.currentTime,
          scale: this.timelineScale,
          offset: this.timelineOffset,
          scrollTop: this.timelineScrollTop,
          showSpectrogram: this.showSpectrogram,
          spectrogramColorScheme: this.spectrogramColorScheme,
          spectrogramCustomColor: this.spectrogramCustomColor,
          danmakuColorForBlock: this.danmakuColorForBlock,
          markers: this.timelineMarkers.map((marker) => ({
            id: marker.id,
            time: marker.time,
            label: marker.label,
            color: marker.color
          })),
          bpm: {
            enabled: this.timelineBpm.enabled,
            bpm: this.timelineBpm.bpm,
            offsetMs: this.timelineBpm.offsetMs,
            beatsPerBar: this.timelineBpm.beatsPerBar,
            subdivisions: this.timelineBpm.subdivisions,
            snapEnabled: this.timelineBpm.snapEnabled,
            segments: this.timelineBpm.segments.map((seg: TimelineBpmSegment) => ({
              id: seg.id,
              timeMs: seg.timeMs,
              bpm: seg.bpm,
              beatsPerBar: seg.beatsPerBar,
              subdivisions: seg.subdivisions,
              ...(seg.label ? { label: seg.label } : {})
            }))
          },
          loopRange: {
            enabled: this.timelineLoop.enabled,
            startMs: this.timelineLoop.startMs,
            endMs: this.timelineLoop.endMs
          },
          showWaveform: this.showWaveform,
          waveformColor: this.waveformColor
        },
        media: {
          path: this.mediaFilePath,
          url: persistedMediaUrl,
        },
        player: {
          screenWidth: this.screenWidth,
          screenHeight: this.screenHeight,
          screenScale: this.screenScale,
          maxLayers: this.maxLayers
        },
        preprocess: {
          allowNegativeValues: this.allowNegativeValues
        },
        ...(tracks ? { tracks } : {}),
        ...(groups ? { groups } : {}),
        danmakus: this.danmakus
      }
    },

    /**
     * 设置播放器 screen 尺寸
     */
    setScreenSize(width: number, height: number) {
      if (typeof width === 'number' && Number.isFinite(width)) {
        this.screenWidth = Math.max(10, Math.round(width))
      }
      if (typeof height === 'number' && Number.isFinite(height)) {
        this.screenHeight = Math.max(10, Math.round(height))
      }
    },

    setScreenScale(scale: number) {
      if (typeof scale !== 'number' || !Number.isFinite(scale)) return
      this.screenScale = Math.max(10, Math.round(scale))
    },

    /**
     * 设置 XML 导出是否使用比例坐标
     */
    setExportXmlAsRatio(enabled: boolean) {
      this.exportXmlAsRatio = enabled
    },

    setImportXmlDurationOffsetEnabled(enabled: boolean) {
      this.importXmlDurationOffsetEnabled = enabled
    },

    setExportXmlDurationOffsetEnabled(enabled: boolean) {
      this.exportXmlDurationOffsetEnabled = enabled
    },

    openSettingsPanel(tab?: SettingsPanelTab) {
      if (tab) {
        this.activeSettingsTab = tab
      }
      this.showCreationTools = false
      this.showCharArtGenerator = false
      this.showAnimationBaker = false
      this.showTemplateManager = false
      this.showSubtitleImporter = false
      this.showBasExport = false
      this.showSettingsPanel = true
    },

    closeSettingsPanel() {
      this.showSettingsPanel = false
    },

    setAllowNegativeValues(enabled: boolean) {
      this.allowNegativeValues = enabled
    },

    setMaxLayers(value: number) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return
      const normalized = Math.max(1, Math.round(value))
      const maxUsedLayer = this.danmakus.reduce((max: number, danmaku: any) => {
        const layer = typeof danmaku?.layer === 'number' && Number.isFinite(danmaku.layer) ? danmaku.layer : -1
        return Math.max(max, layer)
      }, -1)
      const minimumAllowed = Math.max(1, maxUsedLayer + 1)

      this.maxLayers = Math.max(normalized, minimumAllowed)
    },

    setUseWebglVideoExport(enabled: boolean) {
      this.useWebglVideoExport = enabled
      this.persistGlobalSettings()
    },

    setVideoExportEncoder(mode: ExportEncoderMode) {
      const normalized = normalizeExportEncoderMode(mode)
      if (this.videoExportEncoder === normalized) return
      this.videoExportEncoder = normalized
      this.persistGlobalSettings()
    },

    setVideoExportContainer(container: ExportContainer) {
      const normalizedContainer = normalizeExportContainer(container)
      const normalizedCodec = normalizeVideoCodecForContainer(normalizedContainer, this.videoExportCodec)
      if (
        this.videoExportContainer === normalizedContainer &&
        this.videoExportCodec === normalizedCodec
      ) {
        return
      }
      this.videoExportContainer = normalizedContainer
      this.videoExportCodec = normalizedCodec
      this.persistGlobalSettings()
    },

    setVideoExportCodec(codec: ExportVideoCodec) {
      const normalizedCodec = normalizeVideoCodecForContainer(this.videoExportContainer, codec)
      if (this.videoExportCodec === normalizedCodec) return
      this.videoExportCodec = normalizedCodec
      this.persistGlobalSettings()
    },

    setPreviewRenderer(mode: PreviewRendererMode) {
      const normalized: PreviewRendererMode = mode === 'dom' ? 'dom' : 'webgl'
      if (this.previewRenderer === normalized) return
      this.previewRenderer = normalized
      this.persistGlobalSettings()
    },

    setShowSpectrogram(enabled: boolean) {
      this.showSpectrogram = enabled
    },

    setSpectrogramColorScheme(scheme: string) {
      this.spectrogramColorScheme = scheme
    },

    setSpectrogramCustomColor(color: string) {
      this.spectrogramCustomColor = color
    },

    setdanmakuColorForBlock(enabled: boolean) {
      this.danmakuColorForBlock = enabled
    },

    setShowWaveform(enabled: boolean) {
      this.showWaveform = Boolean(enabled)
    },

    setWaveformColor(color: string) {
      const normalized = normalizeColor(color)
      if (!normalized) return
      this.waveformColor = normalized
    },

    generateNewMarkerId(): string {
      const used = new Set(this.timelineMarkers.map((m) => m.id))
      let seq = this.timelineMarkers.length + 1
      while (used.has(`marker_${seq}`)) {
        seq += 1
      }
      return `marker_${seq}`
    },

    addTimelineMarker(time?: number, label?: string, color?: string): TimelineMarker {
      const safeTime = typeof time === 'number' && Number.isFinite(time)
        ? Math.max(0, Math.round(time))
        : Math.max(0, Math.round(Number.isFinite(this.currentTime) ? this.currentTime : 0))
      const id = this.generateNewMarkerId()
      const defaultLabel = `M${this.timelineMarkers.length + 1}`
      const marker: TimelineMarker = {
        id,
        time: safeTime,
        label: label === undefined ? defaultLabel : sanitizeMarkerLabel(label),
        color: sanitizeMarkerColor(color, DEFAULT_MARKER_COLOR)
      }
      this.timelineMarkers = sortTimelineMarkers([...this.timelineMarkers, marker])
      return marker
    },

    updateTimelineMarker(
      id: string,
      patch: Partial<Pick<TimelineMarker, 'time' | 'label' | 'color'>>
    ): TimelineMarker | null {
      const index = this.timelineMarkers.findIndex((m) => m.id === id)
      if (index === -1) return null
      const current = this.timelineMarkers[index]
      const updated: TimelineMarker = {
        id: current.id,
        time: typeof patch.time === 'number' && Number.isFinite(patch.time)
          ? Math.max(0, Math.round(patch.time))
          : current.time,
        label: patch.label !== undefined ? sanitizeMarkerLabel(patch.label) : current.label,
        color: patch.color !== undefined ? sanitizeMarkerColor(patch.color, current.color) : current.color
      }
      const next = [...this.timelineMarkers]
      next[index] = updated
      this.timelineMarkers = sortTimelineMarkers(next)
      return updated
    },

    removeTimelineMarker(id: string): boolean {
      const prevLen = this.timelineMarkers.length
      this.timelineMarkers = this.timelineMarkers.filter((m) => m.id !== id)
      return this.timelineMarkers.length !== prevLen
    },

    clearTimelineMarkers() {
      this.timelineMarkers = []
    },

    jumpToPrevMarker(): TimelineMarker | null {
      const epsilon = this.playing ? 250 : 1
      const target = findPreviousMarker(this.timelineMarkers, this.currentTime, epsilon)
      if (!target) return null
      this.setTime(target.time)
      return target
    },

    jumpToNextMarker(): TimelineMarker | null {
      const target = findNextMarker(this.timelineMarkers, this.currentTime, 1)
      if (!target) return null
      this.setTime(target.time)
      return target
    },

    setTimelineBpm(patch: Partial<TimelineBpmConfig>) {
      let nextSegments = this.timelineBpm.segments.map((seg: TimelineBpmSegment) => ({ ...seg }))
      if (Array.isArray(patch.segments) && patch.segments.length > 0) {
        nextSegments = patch.segments.map((seg) => ({ ...seg }))
      } else if (
        patch.bpm !== undefined ||
        patch.offsetMs !== undefined ||
        patch.beatsPerBar !== undefined ||
        patch.subdivisions !== undefined
      ) {
        const first = nextSegments[0] ?? {
          id: 'bpm_1',
          timeMs: this.timelineBpm.offsetMs,
          bpm: this.timelineBpm.bpm,
          beatsPerBar: this.timelineBpm.beatsPerBar,
          subdivisions: this.timelineBpm.subdivisions
        }
        nextSegments[0] = {
          ...first,
          ...(patch.bpm !== undefined ? { bpm: clampBpmValue(patch.bpm, first.bpm) } : {}),
          ...(patch.offsetMs !== undefined ? { timeMs: clampBpmOffsetMs(patch.offsetMs, first.timeMs) } : {}),
          ...(patch.beatsPerBar !== undefined ? { beatsPerBar: clampBeatsPerBar(patch.beatsPerBar, first.beatsPerBar) } : {}),
          ...(patch.subdivisions !== undefined ? { subdivisions: normalizeBeatSubdivision(patch.subdivisions, first.subdivisions) } : {})
        }
      }
      this.timelineBpm = sanitizeTimelineBpm({
        ...this.timelineBpm,
        ...patch,
        segments: nextSegments
      })
    },

    addTimelineBpmSegment(input?: Partial<Omit<TimelineBpmSegment, 'id'>>): TimelineBpmSegment {
      const targetTime = input?.timeMs !== undefined
        ? clampBpmOffsetMs(input.timeMs, 0)
        : Math.max(0, Math.round(Number.isFinite(this.currentTime) ? this.currentTime : 0))
      const active = getBpmSegmentAtTime(this.timelineBpm, targetTime).segment
      const used = new Set(this.timelineBpm.segments.map((s: TimelineBpmSegment) => s.id))
      let seq = this.timelineBpm.segments.length + 1
      while (used.has(`bpm_${seq}`)) seq += 1
      const id = `bpm_${seq}`
      const label = sanitizeBpmSegmentLabel(input?.label)
      const created: TimelineBpmSegment = {
        id,
        timeMs: targetTime,
        bpm: input?.bpm !== undefined ? clampBpmValue(input.bpm, active.bpm) : active.bpm,
        beatsPerBar: input?.beatsPerBar !== undefined ? clampBeatsPerBar(input.beatsPerBar, active.beatsPerBar) : active.beatsPerBar,
        subdivisions: input?.subdivisions !== undefined ? normalizeBeatSubdivision(input.subdivisions, active.subdivisions) : active.subdivisions,
        ...(label ? { label } : {})
      }
      this.timelineBpm = sanitizeTimelineBpm({
        ...this.timelineBpm,
        segments: [...this.timelineBpm.segments, created]
      })
      return this.timelineBpm.segments.find((s: TimelineBpmSegment) => s.timeMs === created.timeMs) ?? created
    },

    updateTimelineBpmSegment(
      id: string,
      patch: Partial<Omit<TimelineBpmSegment, 'id'>> & { label?: string | null }
    ): TimelineBpmSegment | null {
      const idx = this.timelineBpm.segments.findIndex((s: TimelineBpmSegment) => s.id === id)
      if (idx < 0) return null
      const cur = this.timelineBpm.segments[idx]
      const nextLabel = patch.label === undefined
        ? cur.label
        : patch.label === null
          ? undefined
          : sanitizeBpmSegmentLabel(patch.label)
      const updated: TimelineBpmSegment = {
        id: cur.id,
        timeMs: patch.timeMs !== undefined ? clampBpmOffsetMs(patch.timeMs, cur.timeMs) : cur.timeMs,
        bpm: patch.bpm !== undefined ? clampBpmValue(patch.bpm, cur.bpm) : cur.bpm,
        beatsPerBar: patch.beatsPerBar !== undefined ? clampBeatsPerBar(patch.beatsPerBar, cur.beatsPerBar) : cur.beatsPerBar,
        subdivisions: patch.subdivisions !== undefined ? normalizeBeatSubdivision(patch.subdivisions, cur.subdivisions) : cur.subdivisions,
        ...(nextLabel ? { label: nextLabel } : {})
      }
      const nextList = this.timelineBpm.segments.map((s: TimelineBpmSegment, i: number) => (i === idx ? updated : s))
      this.timelineBpm = sanitizeTimelineBpm({
        ...this.timelineBpm,
        segments: nextList
      })
      return this.timelineBpm.segments.find((s: TimelineBpmSegment) => s.id === id) ?? updated
    },

    removeTimelineBpmSegment(id: string): boolean {
      if (this.timelineBpm.segments.length <= 1) return false
      const kept = this.timelineBpm.segments.filter((s: TimelineBpmSegment) => s.id !== id)
      if (kept.length === this.timelineBpm.segments.length || kept.length === 0) return false
      this.timelineBpm = sanitizeTimelineBpm({
        ...this.timelineBpm,
        segments: kept
      })
      return true
    },

    toggleTimelineBpmGrid(): boolean {
      this.timelineBpm = {
        ...this.timelineBpm,
        enabled: !this.timelineBpm.enabled
      }
      return this.timelineBpm.enabled
    },

    setTimelineBpmSnap(enabled: boolean) {
      this.timelineBpm = {
        ...this.timelineBpm,
        snapEnabled: Boolean(enabled)
      }
    },

    getLoopFallbackDurationMs(): number {
      const mediaDuration = this.getCachedMediaDurationMs()
      if (mediaDuration > 0) return mediaDuration
      return this.getDefaultVideoExportEndMs(0)
    },

    setTimelineLoop(patch: Partial<TimelineLoopRange>) {
      const merged = {
        ...this.timelineLoop,
        ...patch
      }
      const next = sanitizeTimelineLoop(merged)
      this.timelineLoop = next
      if (this.playing && next.enabled && next.endMs > next.startMs && this.currentTime >= next.endMs) {
        lastLoopSeekPerfMs = performance.now()
        this.setTime(next.startMs)
      }
    },

    setTimelineLoopStart(timeMs?: number): TimelineLoopRange {
      const safeTime = typeof timeMs === 'number' && Number.isFinite(timeMs)
        ? Math.max(0, Math.round(timeMs))
        : Math.max(0, Math.round(Number.isFinite(this.currentTime) ? this.currentTime : 0))
      const next = normalizeLoopRangeOnSetA(this.timelineLoop, safeTime, this.getLoopFallbackDurationMs())
      this.timelineLoop = next
      if (this.playing && next.enabled && next.endMs > next.startMs && this.currentTime >= next.endMs) {
        lastLoopSeekPerfMs = performance.now()
        this.setTime(next.startMs)
      }
      return next
    },

    setTimelineLoopEnd(timeMs?: number): TimelineLoopRange {
      const safeTime = typeof timeMs === 'number' && Number.isFinite(timeMs)
        ? Math.max(0, Math.round(timeMs))
        : Math.max(0, Math.round(Number.isFinite(this.currentTime) ? this.currentTime : 0))
      const next = normalizeLoopRangeOnSetB(this.timelineLoop, safeTime, this.getLoopFallbackDurationMs())
      this.timelineLoop = next
      if (this.playing && next.enabled && next.endMs > next.startMs && this.currentTime >= next.endMs) {
        lastLoopSeekPerfMs = performance.now()
        this.setTime(next.startMs)
      }
      return next
    },

    toggleTimelineLoop(): boolean {
      if (this.timelineLoop.enabled) {
        this.timelineLoop = {
          ...this.timelineLoop,
          enabled: false
        }
        return false
      }
      let { startMs, endMs } = this.timelineLoop
      if (endMs <= startMs) {
        const base = Math.max(0, Math.round(Number.isFinite(this.currentTime) ? this.currentTime : 0))
        const fallbackEnd = this.getLoopFallbackDurationMs()
        startMs = base
        endMs = fallbackEnd > base + 50
          ? Math.min(Math.round(fallbackEnd), base + DEFAULT_LOOP_SPAN_MS)
          : base + DEFAULT_LOOP_SPAN_MS
      }
      this.timelineLoop = {
        enabled: true,
        startMs,
        endMs
      }
      if (this.playing && this.currentTime >= endMs) {
        lastLoopSeekPerfMs = performance.now()
        this.setTime(startMs)
      }
      return true
    },

    clearTimelineLoop() {
      this.timelineLoop = createDefaultTimelineLoop()
    },

    /**
     * 生成新的弹幕ID
     * 确保ID在所有弹幕中是唯一的
     */
    generateNewId(): string {
      const usedIds = new Set<string>()
      let maxId = 0
      for (const d of this.danmakus as DanmakuItem[]) {
        if (!d?.id) continue
        usedIds.add(d.id)
        if (/^\d+$/.test(d.id)) {
          const id = Number.parseInt(d.id, 10)
          if (Number.isSafeInteger(id) && id > maxId) {
            maxId = id
          }
        }
      }
      let next = maxId + 1
      while (usedIds.has(String(next))) {
        next++
      }
      return String(next)
    },

    /**
     * 检查给定的时间段在某个layer上是否与其他弹幕冲突
     * 冲突判断：startTime1 < startTime2 + duration2 && startTime2 < startTime1 + duration1
     */
    isTimeConflict(startTime: number, duration: number, layer: number, excludeIds: string[] = []): boolean {
      const excludeSet = excludeIds.length > 0 ? new Set(excludeIds) : null
      return this.danmakus.some((d: DanmakuItem) => {
        if (d.layer !== layer) return false
        if (excludeSet && excludeSet.has(d.id)) return false
        const dDuration = Number.isFinite(d.animation?.duration) ? d.animation.duration : 0
        return startTime < d.startTime + dDuration && d.startTime < startTime + duration
      })
    },

    /**
     * 为多条弹幕分配合适的layer值，避免时间冲突
     * @param danmakusToAdd 要添加的弹幕数组
     */
    assignLayersForDanmakus(danmakusToAdd: DanmakuItem[]): void {
      if (danmakusToAdd.length === 0) return
      const maxLayers = Math.max(1, Math.round(Number.isFinite(this.maxLayers) ? this.maxLayers : 100))
      const excludedIds = new Set(danmakusToAdd.map((d) => d.id).filter(Boolean))
      const intervalsByLayer = new Map<number, Array<{ start: number; end: number }>>()

      for (const existing of this.danmakus as DanmakuItem[]) {
        if (excludedIds.has(existing.id)) continue
        const existingLayer = Number.isFinite(existing.layer) ? existing.layer : 0
        const existingStart = Number.isFinite(existing.startTime) ? existing.startTime : 0
        const existingDuration = Number.isFinite(existing.animation?.duration) ? existing.animation.duration : 0
        let bucket = intervalsByLayer.get(existingLayer)
        if (!bucket) {
          bucket = []
          intervalsByLayer.set(existingLayer, bucket)
        }
        bucket.push({ start: existingStart, end: existingStart + existingDuration })
      }

      for (const newDanmaku of danmakusToAdd) {
        let layer = Math.max(0, Math.round(Number.isFinite(newDanmaku.layer) ? newDanmaku.layer : 0))
        const start = Number.isFinite(newDanmaku.startTime) ? newDanmaku.startTime : 0
        const duration = Number.isFinite(newDanmaku.animation?.duration) ? Math.max(1, newDanmaku.animation.duration) : 1
        const end = start + duration

        while (layer < maxLayers) {
          const locked = isLayerLocked(layer, this.trackSettings)
          const bucket = intervalsByLayer.get(layer)
          const hasConflict = bucket ? bucket.some((iv) => start < iv.end && iv.start < end) : false
          if (!locked && !hasConflict) break
          layer++
        }

        const assignedLayer = Math.min(layer, maxLayers - 1)
        newDanmaku.layer = assignedLayer
        let bucket = intervalsByLayer.get(assignedLayer)
        if (!bucket) {
          bucket = []
          intervalsByLayer.set(assignedLayer, bucket)
        }
        bucket.push({ start, end })
      }
    },

    /**
     * 处理多条弹幕的startTime偏移
     * 将所有要创建的弹幕中最小的startTime作为基准，计算与目标时间（省略时为当前播放头）的差值，应用于所有弹幕
     * @param danmakusToAdd 要添加的弹幕数组
     * @param targetTime 可选目标基准时间（毫秒）；省略时使用当前播放头时间
     */
    adjustStartTimesForDanmakus(danmakusToAdd: DanmakuItem[], targetTime?: number): void {
      if (danmakusToAdd.length === 0) return

      // 找最小的startTime（避免大数组 spread 触发调用栈溢出）
      let minStartTime = Infinity
      for (const d of danmakusToAdd) {
        const start = Number.isFinite(d?.startTime) ? d.startTime : 0
        if (start < minStartTime) minStartTime = start
      }
      if (!Number.isFinite(minStartTime)) minStartTime = 0

      // 计算偏移量（目标基准时间或播放头位置 - 最小startTime）
      const baseTime = targetTime !== undefined ? targetTime : this.currentTime
      const safeBaseTime = Number.isFinite(baseTime) ? Math.max(0, baseTime) : 0
      const offset = safeBaseTime - minStartTime

      // 应用偏移到所有弹幕
      for (const d of danmakusToAdd) {
        const start = Number.isFinite(d.startTime) ? d.startTime : 0
        d.startTime = Math.round(Math.max(0, start + offset))
      }
    },

    /**
     * 创建单条弹幕
     */
    createSingleDanmaku(): void {
      this._flushPendingHistoryTimers()
      const duration = this.getDefaultDanmakuDuration()
      const safeCurrentTime = Number.isFinite(this.currentTime) ? Math.max(0, Math.round(this.currentTime)) : 0

      const newDanmaku: DanmakuItem = {
        id: this.generateNewId(),
        layer: 0,
        startTime: safeCurrentTime,
        content: {
          text: '',
          font: 'SimHei',
          size: 60,
          color: '#ffffff',
          stroke: false
        },
        transform: {
          start: { x: 0, y: 0 },
          end: { x: 0, y: 0 },
          zRotate: 0,
          yRotate: 0
        },
        opacity: { from: 1, to: 1 },
        animation: {
          duration,
          moveDuration: 500,
          delay: 0,
          easing: 'speedup'
        }
      }

      // 检查layer冲突并分配合适的layer
      this.assignLayersForDanmakus([newDanmaku])

      // 添加弹幕
      this.danmakus.push(newDanmaku)
      this.markDanmakusDirty()

      // 清空选择，并将新弹幕ID加入选择
      this.selectedIds = [newDanmaku.id]

      // 记录历史
      historyManager.recordSnapshot(this.danmakus, '创建弹幕', true)

      console.log('创建单条弹幕:', newDanmaku.id)
    },

    getDefaultDanmakuDuration(): number {
      const value = Number.isFinite(this.danmakuDuration.value) && this.danmakuDuration.value > 0
        ? this.danmakuDuration.value
        : 1000
      if (this.danmakuDuration.mode === 'multiplier') {
        const playheadStepMs = Number.isFinite(this.playheadStepMs) && this.playheadStepMs > 0
          ? this.playheadStepMs
          : 16.666667
        return Math.round(Math.max(100, playheadStepMs * value))
      }
      return Math.round(Math.max(100, value))
    },

    async loadDanmakuTemplates(): Promise<void> {
      if (this.danmakuTemplatesLoaded) return

      try {
        await this.refreshDanmakuTemplates()
      } catch (error) {
        this.danmakuTemplatesLoaded = false
        throw error
      }
    },

    async refreshDanmakuTemplates(): Promise<void> {
      const previousSelection = this.selectedDanmakuTemplateName
      this.danmakuTemplates = isTauriRuntime()
        ? await listDanmakuTemplates()
        : readLocalDanmakuTemplates()
      if (!this.danmakuTemplates.some((template) => template.name === previousSelection)) {
        this.selectedDanmakuTemplateName = this.danmakuTemplates[0]?.name || ''
      }
      this.danmakuTemplatesLoaded = true
      if (this.selectedDanmakuTemplateName !== previousSelection &&
          (!isTauriRuntime() || this.globalSettingsLoaded)) {
        this.persistGlobalSettings()
      }
    },

    selectDanmakuTemplate(name: string): void {
      if (!this.danmakuTemplates.some((template) => template.name === name)) return
      this.selectedDanmakuTemplateName = name
      this.persistGlobalSettings()
    },

    isValidDanmakuTemplateContent(danmakuList: unknown): boolean {
      return Array.isArray(danmakuList) && danmakuList.length > 0 && danmakuList.every(isValidTemplateDanmaku)
    },

    async createDanmakuTemplateFromSelection(): Promise<void> {
      const selected = this.getSelectedDanmakus
      if (selected.length === 0) throw new Error('请先选择要保存为模板的弹幕')
      await this.loadDanmakuTemplates()

      const baseName = `模板 ${Date.now()}`
      let name = normalizeDanmakuTemplateName(baseName)
      let suffix = 2
      while (this.danmakuTemplates.some((template) => template.name === name)) {
        name = `${baseName} (${suffix++})`
      }

      const now = Date.now()
      const template: DanmakuTemplateRecord = {
        name,
        createdAt: now,
        lastChangeAt: now,
        danmakus: JSON.parse(JSON.stringify(selected)) as DanmakuItem[]
      }
      if (isTauriRuntime()) {
        await createDanmakuTemplate(name, template.danmakus)
      } else {
        writeLocalDanmakuTemplates([...this.danmakuTemplates, template])
      }
      this.danmakuTemplates.push(template)
      this.selectedDanmakuTemplateName = name
      this.persistGlobalSettings()
    },

    async updateDanmakuTemplateContent(name: string, danmakus: unknown): Promise<void> {
      if (!Array.isArray(danmakus) || !danmakus.every(isValidTemplateDanmaku)) {
        throw new Error('模板内容必须是有效的弹幕对象数组')
      }
      const template = this.danmakuTemplates.find((item) => item.name === name)
      if (!template) throw new Error('模板不存在')

      const cloned = JSON.parse(JSON.stringify(danmakus)) as DanmakuItem[]
      if (isTauriRuntime()) {
        await updateDanmakuTemplate(name, cloned)
      } else {
        writeLocalDanmakuTemplates(this.danmakuTemplates.map((item) => item.name === name
          ? { ...item, danmakus: cloned, lastChangeAt: Date.now() }
          : item))
      }
      template.danmakus = cloned
      template.lastChangeAt = Date.now()
    },

    async renameDanmakuTemplateByName(name: string, newName: string): Promise<void> {
      const normalizedName = normalizeDanmakuTemplateName(newName)
      if (!normalizedName) throw new Error('模板名称不能为空')
      if (normalizedName === name) return
      if (this.danmakuTemplates.some((item) => item.name === normalizedName && item.name !== name)) {
        throw new Error('模板名称已存在')
      }
      const nextTemplates = this.danmakuTemplates.map((item) => item.name === name
        ? { ...item, name: normalizedName }
        : item)
      if (isTauriRuntime()) {
        await renameDanmakuTemplate(name, normalizedName)
      } else {
        writeLocalDanmakuTemplates(nextTemplates)
      }
      this.danmakuTemplates = nextTemplates
      if (this.selectedDanmakuTemplateName === name) {
        this.selectedDanmakuTemplateName = normalizedName
        this.persistGlobalSettings()
      }
    },

    async saveDanmakuTemplate(name: string, newName: string, danmakus: unknown): Promise<void> {
      if (!this.isValidDanmakuTemplateContent(danmakus)) {
        throw new Error('模板内容必须是有效的弹幕对象数组')
      }
      const normalizedName = normalizeDanmakuTemplateName(newName)
      if (!normalizedName) throw new Error('模板名称不能为空')
      if (this.danmakuTemplates.some((item) => item.name === normalizedName && item.name !== name)) {
        throw new Error('模板名称已存在')
      }
      const template = this.danmakuTemplates.find((item) => item.name === name)
      if (!template) throw new Error('模板不存在')
      const cloned = JSON.parse(JSON.stringify(danmakus)) as DanmakuItem[]

      if (isTauriRuntime()) {
        await updateDanmakuTemplate(name, cloned)
        template.danmakus = cloned
        template.lastChangeAt = Date.now()
        if (normalizedName !== name) {
          await renameDanmakuTemplate(name, normalizedName)
          template.name = normalizedName
        }
      } else {
        const now = Date.now()
        const updated = this.danmakuTemplates.map((item) => item.name === name
          ? { ...item, name: normalizedName, danmakus: cloned, lastChangeAt: now }
          : item)
        writeLocalDanmakuTemplates(updated)
        this.danmakuTemplates = updated
      }
      if (this.selectedDanmakuTemplateName === name) {
        this.selectedDanmakuTemplateName = normalizedName
        this.persistGlobalSettings()
      }
    },

    async deleteDanmakuTemplateByName(name: string): Promise<void> {
      const nextTemplates = this.danmakuTemplates.filter((item) => item.name !== name)
      if (isTauriRuntime()) {
        await deleteDanmakuTemplate(name)
      } else {
        writeLocalDanmakuTemplates(nextTemplates)
      }
      this.danmakuTemplates = nextTemplates
      if (this.selectedDanmakuTemplateName === name) {
        this.selectedDanmakuTemplateName = this.danmakuTemplates[0]?.name || ''
        this.persistGlobalSettings()
      }
    },

    setDanmakuTemplateReplacement(enabled: boolean): void {
      this.replaceDefaultDanmakuWithTemplate = enabled
      this.persistGlobalSettings()
    },

    async loadCreationToolPresets(): Promise<void> {
      if (this.creationToolPresetsLoaded) return
      if (creationPresetsLoadPromise) {
        return creationPresetsLoadPromise
      }
      creationPresetsLoadPromise = (async () => {
        try {
          if (isTauriRuntime()) {
            await this.migrateLegacyLocalCreationPresetsIfNeeded()
          }
          await this.refreshCreationToolPresets()
        } catch (error) {
          this.creationToolPresetsLoaded = false
          throw error
        } finally {
          creationPresetsLoadPromise = null
        }
      })()
      return creationPresetsLoadPromise
    },

    async migrateLegacyLocalCreationPresetsIfNeeded(): Promise<void> {
      const legacy = readRawLegacyLocalPresets()
      if (!legacy) return

      const diskPresets = await listCreationPresets()
      const existingNames = new Set(diskPresets.map((item) => item.name))
      const failed: CreationToolPresetRecord[] = []
      let migratedCount = 0

      for (const preset of legacy.presets) {
        const targetName = deduplicatePresetName(preset.name, existingNames)
        const sanitizedState = sanitizeCreationPanelState(preset.state, this.currentTime)
        try {
          await createCreationPreset(targetName, sanitizedState, preset.createdAt, preset.lastChangeAt)
          existingNames.add(targetName)
          migratedCount++
        } catch (error) {
          console.warn(`[预设] 迁移预设 ${preset.name} 失败:`, error)
          failed.push({
            ...preset,
            name: targetName,
            state: sanitizedState
          })
        }
      }

      if (failed.length === 0) {
        backupAndClearLegacyLocalPresets(legacy.raw)
        if (migratedCount > 0) {
          useNoticeStore().log(`[预设] 已将 ${migratedCount} 个旧版本地预设迁移至文件夹`, 'success')
        }
      } else {
        try {
          writeLocalCreationToolPresets(failed)
        } catch (error) {
          console.warn('[预设] 写回未迁移预设失败:', error)
        }
        useNoticeStore().alert(
          `部分旧版预设迁移失败（已迁移 ${migratedCount} 个，保留 ${failed.length} 个未迁移项在本地缓存）`,
          'warn',
          '预设迁移警告'
        )
      }
    },

    async refreshCreationToolPresets(): Promise<void> {
      if (isTauriRuntime()) {
        const records = await listCreationPresets()
        this.creationToolPresets = records
          .map((item: CreationToolPresetBackendRecord) => ({
            name: item.name,
            createdAt: item.createdAt,
            lastChangeAt: item.lastChangeAt,
            state: sanitizeCreationPanelState(item.state, this.currentTime)
          }))
          .sort((a, b) => a.name.localeCompare(b.name))
      } else {
        const local = readRawLegacyLocalPresets()
        const normalized = (local?.presets ?? [])
          .map((item) => ({
            ...item,
            state: sanitizeCreationPanelState(item.state, this.currentTime)
          }))
          .sort((a, b) => a.name.localeCompare(b.name))
        this.creationToolPresets = normalized
        if (local?.hadLegacyFieldsOrDuplicates) {
          try {
            writeLocalCreationToolPresets(normalized)
          } catch (error) {
            console.warn('[预设] 规范化本地缓存预设失败:', error)
          }
        }
      }
      this.creationToolPresetsLoaded = true
    },

    async createCreationToolPreset(name: string, state: CreationToolPanelState): Promise<CreationToolPresetRecord> {
      await this.loadCreationToolPresets()
      const normalizedName = normalizeCreationPresetName(name)
      if (!normalizedName) throw new Error('预设名称不能为空或仅含非法字符')
      if (this.creationToolPresets.some((item: CreationToolPresetRecord) => item.name.toLocaleLowerCase() === normalizedName.toLocaleLowerCase())) {
        throw new Error('同名预设已存在')
      }

      const sanitizedState = sanitizeCreationPanelState(state, this.currentTime)
      let record: CreationToolPresetRecord
      if (isTauriRuntime()) {
        const created = await createCreationPreset(normalizedName, sanitizedState)
        record = {
          name: created.name,
          createdAt: created.createdAt,
          lastChangeAt: created.lastChangeAt,
          state: sanitizeCreationPanelState(created.state, this.currentTime)
        }
      } else {
        const now = Date.now()
        record = {
          name: normalizedName,
          createdAt: now,
          lastChangeAt: now,
          state: sanitizedState
        }
        const nextList = [...this.creationToolPresets, record].sort((a, b) => a.name.localeCompare(b.name))
        writeLocalCreationToolPresets(nextList)
      }

      this.creationToolPresets = [...this.creationToolPresets, record].sort((a, b) => a.name.localeCompare(b.name))
      return record
    },

    async updateCreationToolPreset(name: string, state: CreationToolPanelState): Promise<CreationToolPresetRecord> {
      const existing = this.creationToolPresets.find((item: CreationToolPresetRecord) => item.name === name)
      if (!existing) throw new Error('预设不存在')

      const sanitizedState = sanitizeCreationPanelState(state, this.currentTime)
      let record: CreationToolPresetRecord
      if (isTauriRuntime()) {
        const updated = await updateCreationPreset(name, sanitizedState)
        record = {
          name: updated.name,
          createdAt: updated.createdAt,
          lastChangeAt: updated.lastChangeAt,
          state: sanitizeCreationPanelState(updated.state, this.currentTime)
        }
      } else {
        record = {
          ...existing,
          lastChangeAt: Date.now(),
          state: sanitizedState
        }
        const nextList = this.creationToolPresets.map((item: CreationToolPresetRecord) => item.name === name ? record : item)
        writeLocalCreationToolPresets(nextList)
      }

      this.creationToolPresets = this.creationToolPresets.map((item: CreationToolPresetRecord) => item.name === name ? record : item)
      return record
    },

    async renameCreationToolPreset(name: string, newName: string): Promise<string> {
      const normalizedName = normalizeCreationPresetName(newName)
      if (!normalizedName) throw new Error('预设名称不能为空或仅含非法字符')
      if (normalizedName === name) return name
      if (this.creationToolPresets.some((item: CreationToolPresetRecord) => item.name !== name && item.name.toLocaleLowerCase() === normalizedName.toLocaleLowerCase())) {
        throw new Error('同名预设已存在')
      }

      let actualName = normalizedName
      if (isTauriRuntime()) {
        actualName = await renameCreationPreset(name, normalizedName)
      } else {
        const nextList = this.creationToolPresets
          .map((item: CreationToolPresetRecord) => item.name === name ? { ...item, name: actualName } : item)
          .sort((a, b) => a.name.localeCompare(b.name))
        writeLocalCreationToolPresets(nextList)
      }

      this.creationToolPresets = this.creationToolPresets
        .map((item: CreationToolPresetRecord) => item.name === name ? { ...item, name: actualName } : item)
        .sort((a, b) => a.name.localeCompare(b.name))
      return actualName
    },

    async saveCreationToolPreset(
      oldName: string,
      newName: string,
      state: CreationToolPanelState
    ): Promise<CreationToolPresetRecord> {
      const normalizedName = normalizeCreationPresetName(newName)
      if (!normalizedName) throw new Error('预设名称不能为空或仅含非法字符')
      if (this.creationToolPresets.some((item: CreationToolPresetRecord) => item.name !== oldName && item.name.toLocaleLowerCase() === normalizedName.toLocaleLowerCase())) {
        throw new Error('同名预设已存在')
      }

      const updated = await this.updateCreationToolPreset(oldName, state)
      if (normalizedName !== oldName) {
        const actualName = await this.renameCreationToolPreset(oldName, normalizedName)
        return this.creationToolPresets.find((item: CreationToolPresetRecord) => item.name === actualName)
          ?? { ...updated, name: actualName }
      }
      return updated
    },

    async deleteCreationToolPreset(name: string): Promise<void> {
      const nextList = this.creationToolPresets.filter((item: CreationToolPresetRecord) => item.name !== name)
      if (isTauriRuntime()) {
        await deleteCreationPreset(name)
      } else {
        writeLocalCreationToolPresets(nextList)
      }
      this.creationToolPresets = nextList
    },

    async importCreationToolPresets(imported: CreationToolPresetRecord[]): Promise<CreationToolPresetRecord[]> {
      await this.loadCreationToolPresets()
      const existingNames = new Set(this.creationToolPresets.map((item: CreationToolPresetRecord) => item.name))
      const createdRecords: CreationToolPresetRecord[] = []

      for (const item of imported) {
        const targetName = deduplicatePresetName(item.name, existingNames)
        const sanitizedState = sanitizeCreationPanelState(item.state, this.currentTime)
        let record: CreationToolPresetRecord
        if (isTauriRuntime()) {
          const created = await createCreationPreset(targetName, sanitizedState, item.createdAt, item.lastChangeAt)
          record = {
            name: created.name,
            createdAt: created.createdAt,
            lastChangeAt: created.lastChangeAt,
            state: sanitizeCreationPanelState(created.state, this.currentTime)
          }
        } else {
          record = {
            name: targetName,
            createdAt: item.createdAt,
            lastChangeAt: item.lastChangeAt,
            state: sanitizedState
          }
        }
        existingNames.add(record.name)
        createdRecords.push(record)
      }

      const nextList = [...this.creationToolPresets, ...createdRecords].sort((a, b) => a.name.localeCompare(b.name))
      if (!isTauriRuntime()) {
        writeLocalCreationToolPresets(nextList)
      }
      this.creationToolPresets = nextList
      return createdRecords
    },

    async clearCreationToolPresets(): Promise<void> {
      if (isTauriRuntime()) {
        const targets = [...this.creationToolPresets]
        for (const preset of targets) {
          await deleteCreationPreset(preset.name)
        }
        await this.refreshCreationToolPresets()
      } else {
        clearLocalCreationToolPresets()
        this.creationToolPresets = []
      }
    },

    insertDanmakus(
      drafts: DanmakuItem[],
      historyLabel = '插入弹幕',
      _immediate = false,
      targetStartTime?: number,
      selectCreated = true
    ): DanmakuItem[] {
      if (!Array.isArray(drafts) || drafts.length === 0) return []
      this._flushPendingHistoryTimers()
      const duration = this.getDefaultDanmakuDuration()
      const danmakusToAdd = drafts.map((draft) => {
        const cloned = cloneDanmakuShallowDeep(draft)
        if (!Number.isFinite(draft?.animation?.duration) || draft.animation.duration <= 0) {
          cloned.animation.duration = duration
        }
        return cloned
      })

      const usedIds = new Set<string>()
      let currentMaxId = 0
      for (const danmaku of this.danmakus as DanmakuItem[]) {
        if (!danmaku?.id) continue
        usedIds.add(danmaku.id)
        if (/^\d+$/.test(danmaku.id)) {
          const id = Number.parseInt(danmaku.id, 10)
          if (Number.isSafeInteger(id) && id > currentMaxId) {
            currentMaxId = id
          }
        }
      }
      danmakusToAdd.forEach((danmaku) => {
        do {
          ++currentMaxId
        } while (usedIds.has(String(currentMaxId)))
        const nextId = String(currentMaxId)
        usedIds.add(nextId)
        danmaku.id = nextId
      })

      this.adjustStartTimesForDanmakus(danmakusToAdd, targetStartTime)
      this.assignLayersForDanmakusSequentially(danmakusToAdd)
      this.danmakus.push(...danmakusToAdd)
      this.markDanmakusDirty()
      if (selectCreated) {
        this.selectedIds = danmakusToAdd.map((danmaku) => danmaku.id)
      }
      historyManager.recordSnapshot(this.danmakus, `${historyLabel}${danmakusToAdd.length}条`, true)
      return danmakusToAdd
    },

    async importSubtitleDanmakus(
      drafts: DanmakuItem[],
      options: { mode: 'merge' | 'replace'; historyLabel?: string; selectCreated?: boolean }
    ): Promise<{ createdIds: string[]; count: number }> {
      return withEditorOperationLock(async () => {
        if (!Array.isArray(drafts) || drafts.length === 0) {
          return { createdIds: [], count: 0 }
        }
        this._flushPendingHistoryTimers()
        historyManager.ensureBaseline(this.danmakus)

        const defaultDuration = this.getDefaultDanmakuDuration()
        const prepared = drafts.map((draft) => {
          const cloned = cloneDanmakuShallowDeep(draft)
          cloned.startTime = Math.max(0, Math.round(cloned.startTime))
          cloned.layer = Math.max(0, Math.round(cloned.layer))
          cloned.content.size = Math.max(10, Math.min(127, Math.round(cloned.content.size)))
          cloned.content.color = normalizeColor(cloned.content.color) || '#FFFFFF'
          cloned.animation.duration = Math.max(
            1,
            Math.round(Number.isFinite(draft?.animation?.duration) && draft.animation.duration > 0
              ? draft.animation.duration
              : defaultDuration)
          )
          cloned.animation.moveDuration = Math.max(0, Math.round(cloned.animation.moveDuration))
          cloned.animation.delay = Math.max(0, Math.round(cloned.animation.delay))
          return cloned
        })

        if (options.mode === 'replace') {
          prepared.forEach((danmaku, index) => {
            danmaku.id = String(index + 1)
          })
          this.danmakus = []
          this.assignLayersForDanmakusSequentially(prepared)
          this.danmakus = prepared
        } else {
          const usedIds = new Set<string>()
          let currentMaxId = 0
          for (const danmaku of this.danmakus as DanmakuItem[]) {
            if (!danmaku?.id) continue
            usedIds.add(danmaku.id)
            if (/^\d+$/.test(danmaku.id)) {
              const id = Number.parseInt(danmaku.id, 10)
              if (Number.isSafeInteger(id) && id > currentMaxId) {
                currentMaxId = id
              }
            }
          }
          prepared.forEach((danmaku) => {
            do {
              ++currentMaxId
            } while (usedIds.has(String(currentMaxId)))
            const nextId = String(currentMaxId)
            usedIds.add(nextId)
            danmaku.id = nextId
          })
          this.assignLayersForDanmakusSequentially(prepared)
          this.danmakus.push(...prepared)
        }

        this.markDanmakusDirty()
        this.pruneDanmakuGroups()
        const createdIds = prepared.map((danmaku) => danmaku.id)
        if (options.selectCreated !== false) {
          this.selectedIds = createdIds
        } else if (options.mode === 'replace') {
          this.selectedIds = []
        }
        const label = options.historyLabel
          || (options.mode === 'replace'
            ? `替换导入字幕/工程(${prepared.length}条)`
            : `导入字幕/工程(${prepared.length}条)`)
        historyManager.recordSnapshot(this.danmakus, label, true)
        return { createdIds, count: prepared.length }
      })
    },

    async applyPreflightBatchMutation(
      mutator: (danmakus: readonly DanmakuItem[]) => { danmakus: DanmakuItem[]; affectedIds?: string[] },
      historyLabel: string
    ): Promise<{ changed: boolean; affectedIds: string[] }> {
      return withEditorOperationLock(async () => {
        this._flushPendingHistoryTimers()
        historyManager.ensureBaseline(this.danmakus)

        const result = mutator(this.danmakus)
        const affectedIds = result.affectedIds ?? []
        if (affectedIds.length === 0 && result.danmakus.length === this.danmakus.length) {
          return { changed: false, affectedIds: [] }
        }

        this.danmakus = result.danmakus
        const validIds = new Set(this.danmakus.map((d: DanmakuItem) => d.id))
        const remainingAffected = affectedIds.filter((id) => validIds.has(id))
        this.selectedIds = remainingAffected.length > 0
          ? remainingAffected
          : this.selectedIds.filter((id: string) => validIds.has(id))
        this.markDanmakusDirty()
        this.pruneDanmakuGroups()
        historyManager.recordSnapshot(this.danmakus, historyLabel, true)
        return { changed: true, affectedIds }
      })
    },

    commitBakedDanmakus(options: {
      drafts: DanmakuItem[]
      replaceIds?: string[]
      updateItems?: Array<{ id: string; layer: number }>
      historyLabel: string
      selectCreated?: boolean
    }): { createdIds: string[]; removedIds: string[]; updatedIds: string[] } {
      const drafts = Array.isArray(options.drafts) ? options.drafts : []
      const replaceSet = new Set(Array.isArray(options.replaceIds) ? options.replaceIds : [])
      const updateMap = new Map<string, number>()
      if (Array.isArray(options.updateItems)) {
        for (const item of options.updateItems) {
          if (item && typeof item.id === 'string' && Number.isFinite(item.layer)) {
            updateMap.set(item.id, item.layer)
          }
        }
      }
      if (drafts.length === 0 && replaceSet.size === 0 && updateMap.size === 0) {
        return { createdIds: [], removedIds: [], updatedIds: [] }
      }

      this._flushPendingHistoryTimers()
      historyManager.ensureBaseline(this.danmakus, '动画烘焙前的状态')

      const maxLayerIdx = Math.max(0, Math.round(Number.isFinite(this.maxLayers) ? this.maxLayers : 100) - 1)
      const allowNeg = Boolean(this.allowNegativeValues)
      const usedIds = new Set<string>()
      let currentMaxId = 0
      for (const danmaku of this.danmakus as DanmakuItem[]) {
        if (!danmaku?.id) continue
        usedIds.add(danmaku.id)
        if (/^\d+$/.test(danmaku.id)) {
          const parsed = Number.parseInt(danmaku.id, 10)
          if (Number.isSafeInteger(parsed) && parsed > currentMaxId) {
            currentMaxId = parsed
          }
        }
      }

      const removedIds: string[] = []
      const updatedIds: string[] = []
      const remaining: DanmakuItem[] = []
      for (const existing of this.danmakus as DanmakuItem[]) {
        if (replaceSet.has(existing.id)) {
          removedIds.push(existing.id)
          continue
        }
        const nextLayer = updateMap.get(existing.id)
        if (nextLayer !== undefined) {
          const clampedLayer = Math.max(0, Math.min(maxLayerIdx, Math.round(nextLayer)))
          if (clampedLayer !== existing.layer) {
            const updated = cloneDanmakuShallowDeep(existing)
            updated.layer = clampedLayer
            remaining.push(updated)
            updatedIds.push(existing.id)
            continue
          }
        }
        remaining.push(existing)
      }

      const created: DanmakuItem[] = drafts.map((draft) => {
        do {
          ++currentMaxId
        } while (usedIds.has(String(currentMaxId)))
        const id = String(currentMaxId)
        usedIds.add(id)

        const cloned = cloneDanmakuShallowDeep(draft)
        cloned.id = id
        cloned.layer = Math.max(0, Math.min(maxLayerIdx, Math.round(cloned.layer)))
        cloned.startTime = Math.max(0, Math.round(cloned.startTime))
        cloned.content.size = Math.max(10, Math.min(127, Math.round(cloned.content.size)))
        cloned.content.color = normalizeColor(cloned.content.color) || '#FFFFFF'
        cloned.transform.start.x = roundToInteger(cloned.transform.start.x, allowNeg)
        cloned.transform.start.y = roundToInteger(cloned.transform.start.y, allowNeg)
        cloned.transform.end.x = roundToInteger(cloned.transform.end.x, allowNeg)
        cloned.transform.end.y = roundToInteger(cloned.transform.end.y, allowNeg)
        cloned.transform.zRotate = roundToInteger(normalizeAngle(cloned.transform.zRotate), false)
        cloned.transform.yRotate = roundToInteger(normalizeAngle(cloned.transform.yRotate), false)
        cloned.opacity.from = roundOpacityValue(cloned.opacity.from)
        cloned.opacity.to = roundOpacityValue(cloned.opacity.to)
        cloned.animation.duration = Math.max(1, Math.round(cloned.animation.duration))
        cloned.animation.moveDuration = Math.max(0, Math.round(cloned.animation.moveDuration))
        cloned.animation.delay = Math.max(0, Math.round(cloned.animation.delay))
        return cloned
      })

      this.danmakus = [...remaining, ...created]
      this.markDanmakusDirty()
      this.pruneDanmakuGroups()

      const createdIds = created.map((item) => item.id)
      if (options.selectCreated !== false) {
        this.selectedIds = createdIds
      } else if (removedIds.length > 0) {
        this.selectedIds = this.selectedIds.filter((id: string) => !replaceSet.has(id))
      }

      historyManager.recordSnapshot(this.danmakus, options.historyLabel, true)
      return { createdIds, removedIds, updatedIds }
    },

    insertSelectedDanmakuTemplate(): boolean {
      const template = this.danmakuTemplates.find((item) => item.name === this.selectedDanmakuTemplateName)
      if (!template) return false
      this.insertDanmakus(template.danmakus, '插入模板', true)
      return true
    },

    /**
     * 删除选中的弹幕
     */
    deleteSelectedDanmakus(): void {
      if (this.selectedIds.length === 0) return
      const lockedItems = getLockedDanmakusFromIds(this.danmakus, this.selectedIds, this.trackSettings)
      if (lockedItems.length > 0) {
        useNoticeStore().alert(
          `所选弹幕位于已锁定轨道（${formatLockedTracksSummary(lockedItems, this.trackSettings)}），无法删除，请先解锁对应轨道`,
          'warn'
        )
        return
      }
      this._flushPendingHistoryTimers()
      const deleteSet = new Set(this.selectedIds)
      const nextDanmakus = this.danmakus.filter((d: DanmakuItem) => !deleteSet.has(d.id))
      const deletedCount = this.danmakus.length - nextDanmakus.length
      this.danmakus = nextDanmakus
      this.markDanmakusDirty()
      this.selectedIds = []
      this.pruneDanmakuGroups()

      if (deletedCount === 0) return

      // 记录历史
      historyManager.recordSnapshot(this.danmakus, `删除${deletedCount}条弹幕`, true)

      console.log('删除弹幕:', [...deleteSet])
    },

    deleteDanmakusByIds(ids: string[], historyLabel?: string): boolean {
      if (!Array.isArray(ids) || ids.length === 0) return false
      const uniqueIds = [...new Set(ids.filter(Boolean))]
      const lockedItems = getLockedDanmakusFromIds(this.danmakus, uniqueIds, this.trackSettings)
      if (lockedItems.length > 0) {
        useNoticeStore().alert(
          `目标弹幕包含已锁定轨道（${formatLockedTracksSummary(lockedItems, this.trackSettings)}），无法删除，请先解锁对应轨道`,
          'warn'
        )
        return false
      }
      this._flushPendingHistoryTimers()
      const deleteSet = new Set(uniqueIds)
      const nextDanmakus = this.danmakus.filter((d: DanmakuItem) => !deleteSet.has(d.id))
      const deletedCount = this.danmakus.length - nextDanmakus.length
      if (deletedCount === 0) return false
      this.danmakus = nextDanmakus
      this.markDanmakusDirty()
      this.selectedIds = this.selectedIds.filter((id: string) => !deleteSet.has(id))
      this.pruneDanmakuGroups()
      historyManager.recordSnapshot(this.danmakus, historyLabel || `删除${deletedCount}条弹幕`, true)
      return true
    },

    /**
     * 写入数据到剪贴板
     * 尝试使用Tauri剪贴板插件，回退到浏览器API
     */
    async _writeToClipboard(data: string): Promise<void> {
      const notice = useNoticeStore()
      try {
        // 尝试使用Tauri2剪贴板插件
        await writeText(data)
        console.log('[剪贴板] 已通过Tauri插件写入')
      } catch (error) {
        notice.log('[剪贴板] Tauri剪贴板插件不可用，回退到浏览器API', 'error', error)
        try {
          await navigator.clipboard.writeText(data)
          console.log('[剪贴板] 已通过浏览器API写入')
        } catch (fallbackError) {
          notice.alert('写入剪贴板的两种方法均失败，粘贴弹幕功能不可用', 'error', '剪贴板错误', fallbackError)
          throw new Error('复制到剪贴板失败')
        }
      }
    },

    /**
     * 从剪贴板读取数据
     * 尝试使用Tauri剪贴板插件，回退到浏览器API
     */
    async _readFromClipboard(): Promise<string> {
      const notice = useNoticeStore()
      try {
        // 尝试使用Tauri2剪贴板插件
        const data = await readText()
        console.log('[剪贴板] 已通过Tauri插件读取')
        return data
      } catch (error) {
        console.warn('[剪贴板] Tauri剪贴板插件不可用，回退到浏览器API', error)
        try {
          const data = await navigator.clipboard.readText()
          console.log('[剪贴板] 已通过浏览器API读取')
          return data
        } catch (fallbackError) {
          notice.alert('[剪贴板] 读取剪贴板的两种方法均失败，粘贴弹幕功能不可用', 'error', '剪贴板错误', fallbackError)
          throw new Error('从剪贴板读取失败')
        }
      }
    },

    /**
     * 复制当前帧弹幕
     */
    async copyCurrentFrameDanmakus(): Promise<void> {
      const notice = useNoticeStore()
      const time = this.currentTime

      // 获取当前可见的弹幕（在当前时间区间内）
      let visibleDanmakus = this.danmakus.filter((d: DanmakuItem) => {
        return time >= d.startTime && time <= d.startTime + d.animation.duration
      })

      // 如果有选中的弹幕，进一步过滤
      if (this.selectedIds.length > 0) {
        const selectedSet = new Set(this.selectedIds)
        visibleDanmakus = visibleDanmakus.filter((d: DanmakuItem) =>
          selectedSet.has(d.id)
        )
      }

      if (visibleDanmakus.length === 0) {
        notice.log('当前帧没有可复制的弹幕', 'warn')
        return
      }

      // 计算 duration（使用用户设置）
      const duration = this.getDefaultDanmakuDuration()

      // 计算渲染状态并创建新的弹幕对象
      const copiedDanmakus: DanmakuItem[] = visibleDanmakus.map((d: DanmakuItem) => {
        // 计算渲染进度
        const t = time - d.startTime
        const { delay, moveDuration, easing } = d.animation

        let progress = 0
        if (t < delay) {
          progress = 0
        } else if (moveDuration <= 0) {
          progress = 1
        } else {
          progress = (t - delay) / moveDuration
        }

        progress = Math.max(0, Math.min(1, progress))

        // 应用 easing 函数
        if (easing === 'speedup') {
          progress = progress * progress
        } else {
          progress = 1 - (1 - progress) * (1 - progress)
        }

        // 计算当前位置
        const x =
          Math.round(d.transform.start.x +
          (d.transform.end.x - d.transform.start.x) * progress)
        const y =
          Math.round(d.transform.start.y +
          (d.transform.end.y - d.transform.start.y) * progress)

        // 计算当前透明度（防止 duration <= 0 导致 0/0 = NaN）
        const lifeProgress = d.animation.duration > 0
          ? Math.max(0, Math.min(1, (time - d.startTime) / d.animation.duration))
          : 1
        const opacity =
          (d.opacity.from + (d.opacity.to - d.opacity.from) * lifeProgress).toFixed(2)
        const opacityValue = Number.isFinite(parseFloat(opacity)) ? parseFloat(opacity) : 1

        // 创建新的弹幕对象（没有变换，起始与结束相同）
        return {
          id: d.id,
          layer: d.layer,
          startTime: 0,
          content: { ...d.content },
          transform: {
            start: { x, y },
            end: { x, y },
            zRotate: d.transform.zRotate,
            yRotate: d.transform.yRotate
          },
          opacity: { from: opacityValue, to: opacityValue },
          animation: {
            duration,
            moveDuration: 500,
            delay: 0,
            easing: 'speedup'
          }
        }
      })

      const data = JSON.stringify(copiedDanmakus)
      try {
        await this._writeToClipboard(data)
        notice.log('复制当前帧弹幕:' + copiedDanmakus.length + '条', 'success')
      } catch (error) {
        notice.alert('复制到剪贴板失败:', 'error', '剪贴板错误', error)
      }
    },

    /**
     * 复制选中的弹幕数据到剪贴板
     */
    async copySelectedDanmakus(): Promise<void> {
      const notice = useNoticeStore()
      const selectedDanmakus = this.getSelectedDanmakus
      if (selectedDanmakus.length === 0) {
        notice.log('没有选中的弹幕', 'warn')
        return
      }

      const data = JSON.stringify(selectedDanmakus)
      try {
        await this._writeToClipboard(data)
        notice.log('复制弹幕:' + selectedDanmakus.length + '条', 'success')
      } catch (error) {
        notice.alert('复制到剪贴板失败:', 'error', '剪贴板错误', error)
      }
    },

    /**
     * 粘贴弹幕
     * 从剪贴板读取并创建多条弹幕
     * 依次逐个分配ID和layer
     */
    async pasteDanmakus(): Promise<void> {
      const notice = useNoticeStore()
      try {
        const text = await this._readFromClipboard()
        const danmakusToAdd = parsePastedDanmakusText(text)

        if (!Array.isArray(danmakusToAdd)) {
          notice.alert('粘贴数据格式错误: 未解析出弹幕数组', 'error', '剪贴板错误')
          return
        }

        this.insertDanmakus(danmakusToAdd, '粘贴')

        notice.log('粘贴弹幕:' + danmakusToAdd.length + '条', 'success')
      } catch (error) {
        notice.alert('粘贴失败:', 'error', '剪贴板错误', error)
      }
    },
    
    /**
     * 按layer排序后逐个分配layer
     * 这样可以确保粘贴的多条弹幕之间也能正确避让
     */
    assignLayersForDanmakusSequentially(danmakusToAdd: DanmakuItem[]): void {
      if (danmakusToAdd.length === 0) return
      const maxLayers = Math.max(1, Math.round(Number.isFinite(this.maxLayers) ? this.maxLayers : 100))
      const intervalsByLayer = new Map<number, Array<{ start: number; end: number }>>()

      for (const existing of this.danmakus as DanmakuItem[]) {
        const existingLayer = Number.isFinite(existing.layer) ? existing.layer : 0
        const existingStart = Number.isFinite(existing.startTime) ? existing.startTime : 0
        const existingDuration = Number.isFinite(existing.animation?.duration) ? existing.animation.duration : 0
        let bucket = intervalsByLayer.get(existingLayer)
        if (!bucket) {
          bucket = []
          intervalsByLayer.set(existingLayer, bucket)
        }
        bucket.push({ start: existingStart, end: existingStart + existingDuration })
      }

      // 按 layer 排序，同时避免 NaN 破坏排序稳定性
      const sorted = [...danmakusToAdd].sort((a, b) => {
        const layerA = Number.isFinite(a?.layer) ? a.layer : 0
        const layerB = Number.isFinite(b?.layer) ? b.layer : 0
        return layerA - layerB
      })

      for (const danmakuToProcess of sorted) {
        let layer = Math.max(0, Math.round(Number.isFinite(danmakuToProcess.layer) ? danmakuToProcess.layer : 0))
        const start = Number.isFinite(danmakuToProcess.startTime) ? danmakuToProcess.startTime : 0
        const duration = Number.isFinite(danmakuToProcess.animation?.duration)
          ? Math.max(1, danmakuToProcess.animation.duration)
          : 1
        const end = start + duration

        while (layer < maxLayers) {
          const locked = isLayerLocked(layer, this.trackSettings)
          const bucket = intervalsByLayer.get(layer)
          const hasConflict = bucket ? bucket.some((iv) => start < iv.end && iv.start < end) : false
          if (!locked && !hasConflict) {
            break
          }
          layer++
        }

        const assignedLayer = Math.min(layer, maxLayers - 1)
        danmakuToProcess.layer = assignedLayer
        let bucket = intervalsByLayer.get(assignedLayer)
        if (!bucket) {
          bucket = []
          intervalsByLayer.set(assignedLayer, bucket)
        }
        bucket.push({ start, end })
      }
    },

    /**
     * 撤销操作
     */
    undo(): void {
      this._flushPendingHistoryTimers()
      const result = historyManager.undo()
      if (result) {
        this.danmakus = result.danmakus
        this.markDanmakusDirty()
        this.selectedIds = result.selectedIds
        this.pruneDanmakuGroups()
      }
    },

    /**
     * 重做操作
     */
    redo(): void {
      this._flushPendingHistoryTimers()
      const result = historyManager.redo()
      if (result) {
        this.danmakus = result.danmakus
        this.markDanmakusDirty()
        this.selectedIds = result.selectedIds
        this.pruneDanmakuGroups()
      }
    },

    initHistorySync(): void {
      this.syncHistoryState()
      if (unsubscribeHistoryManager) return
      unsubscribeHistoryManager = historyManager.subscribe(() => {
        this.syncHistoryState()
      })
    },

    syncHistoryState(): void {
      this.historySnapshotsMeta = historyManager.listSnapshots()
      this.historyCurrentIndex = historyManager.getState().currentIndex
    },

    jumpToHistoryIndex(targetIndex: number): boolean {
      this._flushPendingHistoryTimers()
      const result = historyManager.jumpToIndex(targetIndex)
      if (!result) return false
      this.danmakus = result.danmakus
      this.markDanmakusDirty()
      this.selectedIds = result.selectedIds
      this.pruneDanmakuGroups()
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('danmaku-update-buffer', { detail: { time: this.currentTime } }))
      }
      return true
    },

    // ====== 轨道管理（命名 / 锁定 / 隐藏 / 独奏 / 颜色） ======

    isLayerVisible(layer: number): boolean {
      return isLayerVisible(layer, this.trackSettings)
    },

    isLayerLocked(layer: number): boolean {
      return isLayerLocked(layer, this.trackSettings)
    },

    getTrackDisplayName(layer: number): string {
      return getTrackDisplayName(layer, this.trackSettings)
    },

    _updateTrackMeta(layer: number, updater: (prev: TrackMeta) => TrackMeta): void {
      if (!Number.isInteger(layer) || layer < 0) return
      const current = this.trackSettings[layer] ? { ...this.trackSettings[layer] } : {}
      const updated = cleanTrackMeta(updater(current))
      const nextSettings: TrackSettingsMap = { ...this.trackSettings }
      if (updated) {
        nextSettings[layer] = updated
      } else {
        delete nextSettings[layer]
      }
      this.trackSettings = nextSettings
      this.trackSettingsRevision += 1
    },

    setTrackName(layer: number, name: string): void {
      this._updateTrackMeta(layer, (meta) => ({ ...meta, name }))
    },

    setTrackColor(layer: number, color: string): void {
      this._updateTrackMeta(layer, (meta) => ({ ...meta, color }))
    },

    toggleTrackLock(layer: number): void {
      this._updateTrackMeta(layer, (meta) => ({ ...meta, locked: !meta.locked }))
    },

    toggleTrackHide(layer: number): void {
      this._updateTrackMeta(layer, (meta) => ({ ...meta, hidden: !meta.hidden }))
    },

    toggleTrackSolo(layer: number): void {
      this._updateTrackMeta(layer, (meta) => ({ ...meta, solo: !meta.solo }))
    },

    clearAllTrackLocks(): void {
      const next: TrackSettingsMap = {}
      let changed = false
      for (const [key, meta] of Object.entries(this.trackSettings)) {
        const layer = Number(key)
        if (meta?.locked) changed = true
        const cleaned = cleanTrackMeta({ ...meta, locked: false })
        if (cleaned) next[layer] = cleaned
      }
      if (!changed) return
      this.trackSettings = next
      this.trackSettingsRevision += 1
    },

    clearAllTrackHides(): void {
      const next: TrackSettingsMap = {}
      let changed = false
      for (const [key, meta] of Object.entries(this.trackSettings)) {
        const layer = Number(key)
        if (meta?.hidden) changed = true
        const cleaned = cleanTrackMeta({ ...meta, hidden: false })
        if (cleaned) next[layer] = cleaned
      }
      if (!changed) return
      this.trackSettings = next
      this.trackSettingsRevision += 1
    },

    clearAllTrackSolos(): void {
      const next: TrackSettingsMap = {}
      let changed = false
      for (const [key, meta] of Object.entries(this.trackSettings)) {
        const layer = Number(key)
        if (meta?.solo) changed = true
        const cleaned = cleanTrackMeta({ ...meta, solo: false })
        if (cleaned) next[layer] = cleaned
      }
      if (!changed) return
      this.trackSettings = next
      this.trackSettingsRevision += 1
    },

    // ====== 逻辑弹幕编组 ======

    pruneDanmakuGroups(): void {
      if (this.danmakuGroups.length === 0) return
      const validIds = new Set<string>(this.danmakus.map((d: DanmakuItem) => d.id))
      const next = pruneGroupsByExistingIds(this.danmakuGroups, validIds)
      if (JSON.stringify(next) !== JSON.stringify(this.danmakuGroups)) {
        this.danmakuGroups = next
        this.groupsRevision += 1
      }
    },

    inheritDanmakuGroups(createdSourceIds?: Record<string, string>): number {
      if (!createdSourceIds || this.danmakuGroups.length === 0) return 0
      const validIds = new Set<string>(this.danmakus.map((d: DanmakuItem) => d.id))
      const result = inheritGroupsForDerivedDanmakus(this.danmakuGroups, createdSourceIds, validIds)
      if (result.addedCount > 0) {
        this.danmakuGroups = result.groups
        this.groupsRevision += 1
      }
      return result.addedCount
    },

    getGroupByDanmakuId(danmakuId: string): DanmakuGroup | null {
      return this.danmakuGroupMap.get(danmakuId) ?? null
    },

    groupSelectedDanmakus(name?: string): DanmakuGroup | null {
      const notice = useNoticeStore()
      const validIds = new Set<string>(this.danmakus.map((d: DanmakuItem) => d.id))
      const result = createGroupFromSelection(this.danmakuGroups, this.selectedIds, validIds, name)
      if (!result.createdGroup) {
        notice.log(result.error || '至少需要选中 2 条弹幕才能创建编组', 'warn')
        return null
      }
      this.danmakuGroups = result.groups
      this.groupsRevision += 1
      notice.log(`已创建编组「${result.createdGroup.name}」（${result.createdGroup.danmakuIds.length} 条弹幕）`, 'success')
      return result.createdGroup
    },

    ungroupSelectedDanmakus(): boolean {
      const notice = useNoticeStore()
      if (this.selectedIds.length === 0) {
        notice.log('没有选中的弹幕', 'warn')
        return false
      }
      const result = ungroupSelectedIds(this.danmakuGroups, this.selectedIds)
      if (result.removedMembersCount === 0) {
        notice.log('当前选中的弹幕不属于任何编组', 'warn')
        return false
      }
      this.danmakuGroups = result.groups
      this.groupsRevision += 1
      notice.log(
        result.dissolvedGroupsCount > 0
          ? `已取消编组（移除 ${result.removedMembersCount} 条成员，解散 ${result.dissolvedGroupsCount} 个编组）`
          : `已将 ${result.removedMembersCount} 条弹幕移出编组`,
        'success'
      )
      return true
    },

    renameGroup(groupId: string, name: string): void {
      const trimmed = name.trim().slice(0, 64)
      if (!trimmed) return
      const idx = this.danmakuGroups.findIndex((g: DanmakuGroup) => g.id === groupId)
      if (idx < 0 || this.danmakuGroups[idx].name === trimmed) return
      this.danmakuGroups = this.danmakuGroups.map((g: DanmakuGroup) => (
        g.id === groupId ? { ...g, name: trimmed } : g
      ))
      this.groupsRevision += 1
    },

    setGroupColor(groupId: string, color: string): void {
      const normalized = normalizeColor(color)
      if (!normalized) return
      const idx = this.danmakuGroups.findIndex((g: DanmakuGroup) => g.id === groupId)
      if (idx < 0 || this.danmakuGroups[idx].color === normalized) return
      this.danmakuGroups = this.danmakuGroups.map((g: DanmakuGroup) => (
        g.id === groupId ? { ...g, color: normalized } : g
      ))
      this.groupsRevision += 1
    },

    selectGroup(groupId: string, multi = false): void {
      const group = this.danmakuGroups.find((g: DanmakuGroup) => g.id === groupId)
      if (!group) return
      const validIds = new Set<string>(this.danmakus.map((d: DanmakuItem) => d.id))
      const members = group.danmakuIds.filter((id: string) => validIds.has(id))
      if (!members.length) return
      if (multi) {
        const selectedSet = new Set(this.selectedIds)
        const allSelected = members.every((id: string) => selectedSet.has(id))
        if (allSelected) {
          members.forEach((id: string) => selectedSet.delete(id))
        } else {
          members.forEach((id: string) => selectedSet.add(id))
        }
        this.selectedIds = Array.from(selectedSet)
      } else {
        this.selectedIds = [...members]
      }
    },

    dissolveGroup(groupId: string): void {
      const target = this.danmakuGroups.find((g: DanmakuGroup) => g.id === groupId)
      if (!target) return
      this.danmakuGroups = this.danmakuGroups.filter((g: DanmakuGroup) => g.id !== groupId)
      this.groupsRevision += 1
      useNoticeStore().log(`已解散编组「${target.name}」`, 'info')
    },

    // ====== 自动保存与崩溃恢复 ======

    setAutoSaveInterval(interval: AutoSaveIntervalOption): void {
      const parsed = parseAutoSaveInterval(interval)
      this.autoSaveInterval = parsed
      this.persistGlobalSettings()
    },

    async checkPendingAutoSaveRecovery(): Promise<AutoSaveRecoverySnapshot | null> {
      try {
        const snapshot = await loadAutoSaveSnapshot()
        this.pendingRecoverySnapshot = snapshot
        return snapshot
      } catch {
        this.pendingRecoverySnapshot = null
        return null
      }
    },

    async performAutoSaveIfDirty(): Promise<boolean> {
      if (this.InitializationPhase || this.pendingRecoverySnapshot || this.autoSaveInterval === 'off') {
        return false
      }
      if (!this.hasUnsavedWorkspaceChanges()) {
        return false
      }
      this._flushPendingHistoryTimers()
      const now = Date.now()
      const projectName = this.projectMode === 'folder'
        ? (this.activeFolderProjectConfig?.name || '文件夹工程')
        : '单文件工程'
      const saved = await saveAutoSaveSnapshot({
        savedAt: now,
        projectMode: this.projectMode,
        projectPath: this.projectMode === 'folder' ? this.activeFolderProjectPath : '',
        projectName,
        danmakuCount: this.danmakus.length,
        project: this.exportProject()
      })
      if (saved) {
        this.lastAutoSavedAt = now
        useNoticeStore().log(`[自动保存] 已保存恢复快照（${this.danmakus.length} 条弹幕）`, 'info')
      }
      return saved
    },

    async clearAutoSaveRecovery(): Promise<void> {
      this.pendingRecoverySnapshot = null
      this.lastAutoSavedAt = 0
      await clearAutoSaveSnapshot()
    },

    async restorePendingRecovery(): Promise<boolean> {
      const snapshot = this.pendingRecoverySnapshot
      if (!snapshot) return false
      const notice = useNoticeStore()

      return withEditorOperationLock(async () => {
        this.pausePlayback()
        this._clearPendingEditTimers()

        let restoredAsFolder = false
        if (snapshot.projectMode === 'folder' && snapshot.projectPath) {
          if (this.projectMode === 'folder' && isSameFsPath(this.activeFolderProjectPath, snapshot.projectPath)) {
            await this.applyProject(snapshot.project, false, Boolean(this.mediaUrl))
            restoredAsFolder = true
          } else {
            const fsState = await this.refreshFileSystemState().catch(() => null)
            const matched = fsState?.projects.find((item) => isSameFsPath(item.path, snapshot.projectPath))
            if (matched) {
              this.InitializationPhase = false
              this.projectMode = 'folder'
              this.activeFolderProjectPath = matched.path
              this.activeFolderProjectConfig = matched.config
              this.pendingFolderMediaPath = ''
              await this.applyProject(snapshot.project, false, false)
              if (isTauriRuntime() && matched.mediaPath && matched.mediaExists && !this.mediaUrl) {
                this.setMediaSource(convertMediaPathToUrl(matched.mediaPath), matched.mediaPath)
              }
              restoredAsFolder = true
            }
          }
        }

        if (!restoredAsFolder) {
          await this.enterSingleFileMode(false)
          await this.applyProject(snapshot.project, false, false)
        }

        this.InitializationPhase = false
        this.showProjectManager = false
        historyManager.clear()
        historyManager.recordSnapshot(this.danmakus, `从自动保存恢复(${this.danmakus.length}条弹幕)`, true)

        // 标记为未保存状态，提醒用户手动保存恢复后的工程
        savedWorkspaceBaseline = {
          danmakus: '__recovered_unsaved__',
          media: '',
          settings: '',
          tracks: '',
          groups: '',
          history: ''
        }
        this.importTimestamp = Date.now()
        await this.clearAutoSaveRecovery()
        notice.log(`[恢复] 已恢复上次未保存进度（${snapshot.projectName || '工程'}，${this.danmakus.length} 条弹幕）`, 'success')
        return true
      })
    },

    /**
     * 更新弹幕生存时间配置
     */
    setDanmakuDuration(mode: 'ms' | 'multiplier', value: number): void {
      if ((mode !== 'ms' && mode !== 'multiplier') || typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
        return
      }
      this.danmakuDuration.mode = mode
      this.danmakuDuration.value = value
      this.persistGlobalSettings()
    },
    
    /**
     * 清空缓存工程
     */
    async clearCache(): Promise<void> {
      const notice = useNoticeStore()
      if (this.projectMode === 'folder') {
        notice.log(
          isTauriRuntime() ? '[缓存] 文件夹工程不使用本地缓存' : '[缓存] 当前本地工程不使用单文件缓存',
          'warn'
        )
        return
      }

      const confirmed = await notice.confirm('确定要清空本地缓存的工程吗？此操作不可撤销')
      if (confirmed) {
        clearProject()
        notice.log('已清空缓存工程', 'success')
      }
    },

    moveSelectedLayers(delta: number): void {
      if (!Number.isFinite(delta) || delta === 0 || this.selectedIds.length === 0) {
        return
      }

      const selectedSet = new Set(this.selectedIds)
      const selectedDanmakus = this.danmakus.filter((d: DanmakuItem) => selectedSet.has(d.id))
      if (selectedDanmakus.length === 0) {
        return
      }
      const lockedItems = getLockedDanmakusFromIds(this.danmakus, this.selectedIds, this.trackSettings)
      if (lockedItems.length > 0) {
        useNoticeStore().log(
          `所选弹幕位于已锁定轨道（${formatLockedTracksSummary(lockedItems, this.trackSettings)}），无法移动层级`,
          'warn'
        )
        return
      }

      let minLayer = Infinity
      let maxLayer = -Infinity
      for (const d of selectedDanmakus as DanmakuItem[]) {
        const layer = Number.isFinite(d.layer) ? d.layer : 0
        if (layer < minLayer) minLayer = layer
        if (layer > maxLayer) maxLayer = layer
      }

      const maxLayers = Math.max(1, Math.round(Number.isFinite(this.maxLayers) ? this.maxLayers : 100))
      let appliedDelta = Math.trunc(delta)
      if (appliedDelta < 0) {
        appliedDelta = Math.max(appliedDelta, -minLayer)
      } else {
        appliedDelta = Math.min(appliedDelta, (maxLayers - 1) - maxLayer)
      }

      if (appliedDelta === 0) {
        return
      }

      selectedDanmakus.forEach((danmaku: DanmakuItem) => {
        const currentLayer = Number.isFinite(danmaku.layer) ? danmaku.layer : 0
        danmaku.layer = Math.max(0, Math.min(maxLayers - 1, currentLayer + appliedDelta))
      })
      this.markDanmakusDirty()

      // 防抖处理：清除之前的计时器，设置新的500ms延迟
      if (this._moveSelectedLayersDebounceTimer) {
        clearTimeout(this._moveSelectedLayersDebounceTimer)
      }

      this._moveSelectedLayersDebounceTimer = setTimeout(() => {
        this._moveSelectedLayersDebounceTimer = null
        historyManager.recordSnapshot(this.danmakus, '移动选中弹幕层级', true)
      }, 500)
    }
  }
})
