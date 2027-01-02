import { invoke } from '@tauri-apps/api/core'
import type {
  ExportContainer,
  ExportEncoderMode,
  ExportQuality,
  ExportVideoCodec
} from '@/core/videoExport/quality'
import type { AutoSaveIntervalOption } from '@/storage/autoSaveStorage'

type TauriInternals = {
  invoke?: <T>(command: string, payload?: Record<string, unknown>) => Promise<T>
  convertFileSrc?: (filePath: string, protocol?: string) => string
}

type TauriWindow = Window & {
  __TAURI_INTERNALS__?: TauriInternals
  isTauri?: boolean
}

export type RegisteredMediaFile = {
  path: string
  url: string
}

export type FolderProjectMediaConfig = {
  name?: string | null
  useExternalLink: boolean
  externalPath?: string | null
}

export type FolderProjectConfig = {
  version: string
  name: string
  createdAt: number
  lastChangeAt: number
  lastBackUpAt?: number | null
  projectFile: string
  media?: FolderProjectMediaConfig | null
  description: string
}

export type FolderProjectSummary = {
  path: string
  config: FolderProjectConfig
  projectExists: boolean
  mediaPath?: string | null
  mediaExists: boolean
}

export type FileSystemState = {
  configPath: string
  documentsDataDir: string
  logsDir: string
  defaultProjectsDir: string
  projects: FolderProjectSummary[]
  globalSettings: GlobalSettings
}

export type PreviewRendererMode = 'webgl' | 'dom'

export type GlobalSettings = {
  playheadStepMs: number
  danmakuDuration: {
    mode: 'ms' | 'multiplier'
    value: number
  }
  selectedDanmakuTemplateName?: string | null
  replaceDefaultDanmakuWithTemplate?: boolean
  videoExportEncoder?: ExportEncoderMode
  videoExportContainer?: ExportContainer
  videoExportCodec?: ExportVideoCodec
  autoSaveInterval?: AutoSaveIntervalOption
}

export type FfmpegEncoderCheckResult = {
  available: boolean
  ffmpegFound: boolean
  videoEncoder: string | null
  audioEncoder: string | null
  reason: string | null
}

export type FolderProjectPayload = {
  path: string
  config: FolderProjectConfig
  project: any
  mediaFile?: BackendMediaFile | null
  warnings: string[]
}

export type FolderProjectCreateInput = {
  parentDir: string
  name: string
  fromProject?: any
  fromProjectPath?: string
  mediaPath?: string
  copyMedia: boolean
  description?: string
}

export type ProjectPathCheck = {
  path: string
  exists: boolean
}

export type BackendMediaFile = {
  path: string
}

export type DanmakuTemplateRecord = {
  name: string
  createdAt: number
  lastChangeAt: number
  danmakus: any[]
}

export type CreationToolPresetBackendRecord = {
  name: string
  createdAt: number
  lastChangeAt: number
  state: any
}

function getTauriInternals(): TauriInternals | undefined {
  if (typeof window === 'undefined') return undefined
  return (window as TauriWindow).__TAURI_INTERNALS__
}

export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false
  const tauriWindow = window as TauriWindow
  return Boolean(tauriWindow.isTauri && getTauriInternals()?.invoke)
}

export async function captureWebviewSnapshot(): Promise<Uint8Array> {
  const result = await invokeTauri<Uint8Array | ArrayBuffer | number[]>('capture_webview_snapshot')
  if (result instanceof Uint8Array) return result
  if (result instanceof ArrayBuffer) return new Uint8Array(result)
  if (Array.isArray(result)) return new Uint8Array(result)
  throw new Error('Tauri 截图桥接返回了无效数据')
}

export async function chooseVideoExportPath(
  defaultFileName?: string,
  container?: ExportContainer
): Promise<string | null> {
  return invokeTauri<string | null>('choose_video_export_path', {
    defaultFileName,
    container: container ?? null
  })
}

export async function prepareVideoExportPath(
  path: string,
  container?: ExportContainer
): Promise<string> {
  return invokeTauri<string>('prepare_video_export_path', {
    path,
    container: container ?? null
  })
}

export async function createVideoExportRenderWindow(jobId: string, job: unknown): Promise<void> {
  const record = job && typeof job === 'object' ? (job as Record<string, unknown>) : {}
  await invokeTauri<void>('create_video_export_render_window', {
    jobId,
    job,
    width: record.width,
    height: record.height
  })
}

export async function getVideoExportRenderJob(jobId: string): Promise<any> {
  return invokeTauri<any>('get_video_export_render_job', { jobId })
}

export async function finishVideoExportRenderWindow(jobId: string, keepOutput: boolean): Promise<void> {
  await invokeTauri<void>('finish_video_export_render_window', { jobId, keepOutput })
}

const utf8Encoder = new TextEncoder()

function utf8ToHex(value: string): string {
  const bytes = utf8Encoder.encode(value)
  let hex = ''
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0')
  }
  return hex
}

function toExactUint8Array(data: Uint8Array): Uint8Array {
  if (!(data instanceof Uint8Array)) {
    throw new Error('导出写入数据必须是 Uint8Array')
  }
  return data.byteOffset === 0 && data.byteLength === data.buffer.byteLength
    ? data
    : data.slice()
}

export async function startVideoExportFile(path: string): Promise<void> {
  await invokeTauri<void>('start_video_export_file', { path })
}

export async function writeVideoExportChunk(path: string, position: number, data: Uint8Array): Promise<void> {
  if (!Number.isFinite(position) || position < 0) {
    throw new Error('写入文件位置必须是有效的非负数字')
  }
  await invokeTauriRaw<void>('write_video_export_chunk', data, {
    'x-export-path-hex': utf8ToHex(path),
    'x-position': String(Math.trunc(position))
  })
}

export async function finishVideoExportFile(path: string, fileSize: number): Promise<void> {
  await invokeTauri<void>('finish_video_export_file', { path, fileSize })
}

export async function cancelVideoExportFile(path: string): Promise<void> {
  await invokeTauri<void>('cancel_video_export_file', { path })
}

export async function checkFfmpegVideoEncoder(options: {
  container?: ExportContainer
  codec?: ExportVideoCodec
  hasAudio?: boolean
} = {}): Promise<FfmpegEncoderCheckResult> {
  return invokeTauri<FfmpegEncoderCheckResult>('check_ffmpeg_video_encoder', {
    container: options.container ?? null,
    codec: options.codec ?? null,
    hasAudio: options.hasAudio ?? false
  })
}

export async function canUseFfmpegVideoEncoder(options: {
  container?: ExportContainer
  codec?: ExportVideoCodec
  hasAudio?: boolean
} = {}): Promise<boolean> {
  return invokeTauri<boolean>('can_use_ffmpeg_video_encoder', {
    container: options.container ?? null,
    codec: options.codec ?? null,
    hasAudio: options.hasAudio ?? false
  })
}

export async function startFfmpegVideoExport(options: {
  outputPath: string
  mediaPath: string | null
  container?: ExportContainer
  codec?: ExportVideoCodec
  quality: ExportQuality
  fps: number
  startMs: number
  endMs: number
  frameCount: number
  width: number
  height: number
  pixelFormat?: 'png' | 'rgba'
  flipY?: boolean
}): Promise<void> {
  await invokeTauri<void>('start_ffmpeg_video_export', options)
}

export async function writeFfmpegVideoFrame(outputPath: string, frameBytes: Uint8Array): Promise<void> {
  await invokeTauriRaw<void>('write_ffmpeg_video_frame', frameBytes, {
    'x-output-path-hex': utf8ToHex(outputPath)
  })
}

export async function repeatFfmpegVideoFrame(outputPath: string, count = 1): Promise<void> {
  const safeCount = Math.trunc(count)
  if (!Number.isFinite(safeCount) || safeCount <= 0) {
    return
  }
  await invokeTauri<void>('repeat_ffmpeg_video_frame', {
    outputPath,
    count: safeCount
  })
}

export async function finishFfmpegVideoExport(outputPath: string): Promise<void> {
  await invokeTauri<void>('finish_ffmpeg_video_export', { outputPath })
}

export async function cancelFfmpegVideoExport(outputPath: string): Promise<void> {
  await invokeTauri<void>('cancel_ffmpeg_video_export', { outputPath })
}

async function invokeTauriRaw<T>(
  command: string,
  data: Uint8Array,
  headers: Record<string, string>
): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error('Tauri invoke API 不可用')
  }

  return invoke<T>(command, toExactUint8Array(data), { headers })
}

async function invokeTauri<T>(command: string, payload?: Record<string, unknown>): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error('Tauri invoke API 不可用')
  }

  return invoke<T>(command, payload)
}

function toFileUrl(path: string): string {
  const normalized = path.replace(/\\/g, '/')
  const prefixed = /^[a-zA-Z]:\//.test(normalized) ? `/${normalized}` : normalized
  return `file://${encodeURI(prefixed).replace(/#/g, '%23').replace(/\?/g, '%3F')}`
}

export function normalizeMediaPath(value: string): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()

  if (!trimmed) return ''

  if (!trimmed.startsWith('file://')) {
    return trimmed
  }

  try {
    const url = new URL(trimmed)
    const pathname = decodeURIComponent(url.pathname)
    if (url.hostname && url.hostname.toLowerCase() !== 'localhost') {
      return `//${url.hostname}${pathname}`
    }
    return pathname.replace(/^\/([a-zA-Z]:)/, '$1')
  } catch {
    return trimmed
      .replace(/^file:\/\/\//, '')
      .replace(/^file:\/\//, '')
  }
}

export function isPersistentMediaPath(value: unknown): value is string {
  if (typeof value !== 'string') return false

  const normalized = normalizeMediaPath(value)
  return Boolean(normalized && !normalized.startsWith('blob:') && !/^https?:\/\//i.test(normalized))
}

export function getProjectMediaPath(media: unknown): string {
  if (!media || typeof media !== 'object') return ''

  const record = media as Record<string, unknown>

  if (isPersistentMediaPath(record.path)) {
    return normalizeMediaPath(record.path)
  }

  if (isPersistentMediaPath(record.url)) {
    return normalizeMediaPath(record.url)
  }

  return ''
}

export function getFileInputPath(file: File): string {
  const nativeFile = file as File & { path?: unknown }
  return typeof nativeFile.path === 'string' ? nativeFile.path : ''
}

export function convertMediaPathToUrl(path: string): string {
  const normalized = normalizeMediaPath(path)
  const convertFileSrc = getTauriInternals()?.convertFileSrc
  return convertFileSrc ? convertFileSrc(normalized, 'asset') : toFileUrl(normalized)
}

export async function registerMediaPath(path: string): Promise<RegisteredMediaFile> {
  const normalized = normalizeMediaPath(path)
  const media = await invokeTauri<BackendMediaFile>('register_media_file', { path: normalized })

  return {
    path: media.path,
    url: convertMediaPathToUrl(media.path)
  }
}

export async function openMediaFileWithTauri(): Promise<RegisteredMediaFile | null> {
  const media = await invokeTauri<BackendMediaFile | null>('open_media_file')

  if (!media) return null

  return {
    path: media.path,
    url: convertMediaPathToUrl(media.path)
  }
}

function withRegisteredMedia(payload: FolderProjectPayload): FolderProjectPayload {
  if (!payload.mediaFile?.path) {
    return payload
  }

  return {
    ...payload,
    project: {
      ...payload.project,
      media: {
        path: payload.mediaFile.path,
        url: convertMediaPathToUrl(payload.mediaFile.path)
      }
    }
  }
}

export async function getFileSystemState(): Promise<FileSystemState> {
  return invokeTauri<FileSystemState>('get_file_system_state')
}

export async function updateGlobalSettings(settings: GlobalSettings): Promise<void> {
  await invokeTauri<void>('update_global_settings', { settings })
}

export async function listDanmakuTemplates(): Promise<DanmakuTemplateRecord[]> {
  return invokeTauri<DanmakuTemplateRecord[]>('list_danmaku_templates')
}

export async function createDanmakuTemplate(name: string, danmakus: any[]): Promise<void> {
  await invokeTauri<void>('create_danmaku_template', { name, danmakus })
}

export async function updateDanmakuTemplate(name: string, danmakus: any[]): Promise<void> {
  await invokeTauri<void>('update_danmaku_template', { name, danmakus })
}

export async function renameDanmakuTemplate(name: string, newName: string): Promise<void> {
  await invokeTauri<void>('rename_danmaku_template', { name, newName })
}

export async function deleteDanmakuTemplate(name: string): Promise<void> {
  await invokeTauri<void>('delete_danmaku_template', { name })
}

export async function listCreationPresets(): Promise<CreationToolPresetBackendRecord[]> {
  return invokeTauri<CreationToolPresetBackendRecord[]>('list_creation_presets')
}

export async function createCreationPreset(
  name: string,
  state: any,
  createdAt?: number,
  lastChangeAt?: number
): Promise<CreationToolPresetBackendRecord> {
  return invokeTauri<CreationToolPresetBackendRecord>('create_creation_preset', {
    name,
    state,
    createdAt: createdAt ?? null,
    lastChangeAt: lastChangeAt ?? null
  })
}

export async function updateCreationPreset(name: string, state: any): Promise<CreationToolPresetBackendRecord> {
  return invokeTauri<CreationToolPresetBackendRecord>('update_creation_preset', { name, state })
}

export async function renameCreationPreset(name: string, newName: string): Promise<string> {
  return invokeTauri<string>('rename_creation_preset', { name, newName })
}

export async function deleteCreationPreset(name: string): Promise<void> {
  await invokeTauri<void>('delete_creation_preset', { name })
}

export async function readMcpJsonFile(path: string): Promise<unknown> {
  return invokeTauri<unknown>('read_mcp_json_file', { path })
}

export async function writeMcpJsonFile(path: string, value: unknown): Promise<number> {
  return invokeTauri<number>('write_mcp_json_file', { path, value })
}

export async function writeMcpTextFile(path: string, content: string): Promise<number> {
  return invokeTauri<number>('write_mcp_text_file', { path, content })
}

export async function readMcpFileBytes(path: string): Promise<Uint8Array> {
  const result = await invokeTauri<Uint8Array | ArrayBuffer | number[]>('read_mcp_file_bytes', { path })
  if (result instanceof Uint8Array) return result
  if (result instanceof ArrayBuffer) return new Uint8Array(result)
  if (Array.isArray(result)) return new Uint8Array(result)
  throw new Error('读取 MCP 文件字节失败：返回了无效数据')
}

export async function checkFolderProjectPath(parentDir: string, name: string): Promise<ProjectPathCheck> {
  return invokeTauri<ProjectPathCheck>('check_folder_project_path', { parentDir, name })
}

export async function createFolderProject(input: FolderProjectCreateInput): Promise<FolderProjectPayload> {
  const payload = await invokeTauri<FolderProjectPayload>('create_folder_project', { request: input })
  return withRegisteredMedia(payload)
}

export async function loadFolderProject(projectPath: string): Promise<FolderProjectPayload> {
  const payload = await invokeTauri<FolderProjectPayload>('load_folder_project', { projectPath })
  return withRegisteredMedia(payload)
}

export async function saveFolderProject(
  projectPath: string,
  project: any,
  pendingMediaPath?: string
): Promise<FolderProjectPayload> {
  const payload = await invokeTauri<FolderProjectPayload>('save_folder_project', {
    request: {
      projectPath,
      project,
      pendingMediaPath: pendingMediaPath || null
    }
  })
  return withRegisteredMedia(payload)
}

export async function backupFolderProject(
  projectPath: string,
  project: any,
  pendingMediaPath?: string
): Promise<FolderProjectPayload> {
  const payload = await invokeTauri<FolderProjectPayload>('backup_folder_project', {
    request: {
      projectPath,
      project,
      pendingMediaPath: pendingMediaPath || null
    }
  })
  return withRegisteredMedia(payload)
}

export async function updateFolderProjectConfig(
  projectPath: string,
  config: FolderProjectConfig
): Promise<FolderProjectSummary> {
  return invokeTauri<FolderProjectSummary>('update_folder_project_config', { request: { projectPath, config } })
}

export async function removeFolderProject(projectPath: string): Promise<void> {
  await invokeTauri<void>('remove_folder_project', { projectPath })
}

export async function chooseProjectFolder(): Promise<string | null> {
  return invokeTauri<string | null>('choose_project_folder')
}

export type EditFolderProjectInput = {
  projectPath: string
  name?: string
  newParentDir?: string
  mediaUseExternalLink?: boolean
  mediaExternalPath?: string
  description?: string
}

function normalizeFsPathForCompare(targetPath: string): string {
  let normalized = targetPath.trim().replace(/^\\\\\?\\/, '').replace(/\\/g, '/')
  if (normalized.length > 1) {
    normalized = normalized.replace(/\/+$/, '')
  }
  if (/^[a-zA-Z]:$/.test(normalized)) {
    normalized += '/'
  }
  if (/^[a-zA-Z]:\//.test(normalized)) {
    return normalized[0].toLowerCase() + normalized.slice(1)
  }
  return normalized
}

export function isSameFsPath(left: string, right: string): boolean {
  if (!left || !right) return false
  return normalizeFsPathForCompare(left) === normalizeFsPathForCompare(right)
}

export async function importFolderProject(projectPath?: string): Promise<FolderProjectPayload | null> {
  const payload = await invokeTauri<FolderProjectPayload | null>('import_folder_project', {
    projectPath: projectPath ?? null
  })
  return payload ? withRegisteredMedia(payload) : null
}

export async function editFolderProject(input: EditFolderProjectInput): Promise<FolderProjectSummary> {
  return invokeTauri<FolderProjectSummary>('edit_folder_project', { request: input })
}

export async function openProjectFile(): Promise<any | null> {
  return invokeTauri<any | null>('open_project_file')
}

export async function readProjectJsonFile(path: string): Promise<any> {
  return invokeTauri<any>('read_project_json_file', { path })
}

export async function readXmlFile(path: string): Promise<string> {
  return invokeTauri<string>('read_xml_file', { path })
}

export type SaveFileFilter = {
  description: string
  extensions: string[]
}

export async function listLocalFonts(): Promise<string[]> {
  return invokeTauri<string[]>('list_local_fonts')
}

export async function chooseSaveFilePath(options: {
  defaultFileName: string
  title?: string
  filters?: SaveFileFilter[]
}): Promise<string | null> {
  return invokeTauri<string | null>('choose_save_file_path', {
    defaultFileName: options.defaultFileName,
    title: options.title ?? null,
    filters: options.filters ?? null
  })
}

export async function writeSavedFile(path: string, data: Uint8Array): Promise<number> {
  return invokeTauriRaw<number>('write_saved_file', data, {
    'x-file-path-hex': utf8ToHex(path)
  })
}

export async function appendLogToFile(line: string): Promise<void> {
  await invokeTauri<void>('append_log', { line })
}
