import type { DanmakuItem } from './danmaku'
import type {
  TimelineBpmConfig,
  TimelineLoopRange,
  TimelineMarker
} from '../utils/timelineRhythm.ts'

export interface WorkspaceProgressState {
  projectMode: 'single' | 'folder'
  danmakus: readonly DanmakuItem[]
  mediaFilePath: string
  mediaUrl: string
  pendingFolderMediaPath: string
  screenWidth: number
  screenHeight: number
  maxLayers: number
  allowNegativeValues: boolean
  showSpectrogram: boolean
  spectrogramColorScheme: string
  spectrogramCustomColor: string
  danmakuColorForBlock: boolean
  timelineMarkers?: readonly TimelineMarker[]
  timelineBpm?: TimelineBpmConfig
  timelineLoop?: TimelineLoopRange
  showWaveform?: boolean
  waveformColor?: string
  historySignature?: string
}

export interface WorkspaceProgressBaseline {
  danmakus: string
  media: string
  settings: string
  history: string
}

export function serializeDanmakuForBaseline(item: DanmakuItem): string {
  return JSON.stringify([
    typeof item?.id === 'string' ? item.id : '',
    item?.layer ?? 0,
    item?.startTime ?? 0,
    item?.content?.text ?? '',
    item?.content?.font ?? 'Microsoft YaHei',
    item?.content?.size ?? 60,
    item?.content?.color ?? '#ffffff',
    Boolean(item?.content?.stroke),
    item?.transform?.start?.x ?? 0,
    item?.transform?.start?.y ?? 0,
    item?.transform?.end?.x ?? 0,
    item?.transform?.end?.y ?? 0,
    item?.transform?.zRotate ?? 0,
    item?.transform?.yRotate ?? 0,
    item?.opacity?.from ?? 1,
    item?.opacity?.to ?? 1,
    item?.animation?.duration ?? 1000,
    item?.animation?.moveDuration ?? 500,
    item?.animation?.delay ?? 0,
    item?.animation?.easing === 'speeddown' ? 'speeddown' : 'speedup'
  ])
}

export function buildDanmakusBaseline(danmakus: readonly DanmakuItem[]): string {
  if (!Array.isArray(danmakus) || danmakus.length === 0) {
    return ''
  }

  const entries = danmakus.map((item) => [
    typeof item?.id === 'string' ? item.id : '',
    serializeDanmakuForBaseline(item)
  ] as const)

  entries.sort((a, b) => {
    if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1
    if (a[1] !== b[1]) return a[1] < b[1] ? -1 : 1
    return 0
  })

  return entries.map((entry) => entry[1]).join('\n')
}

export function buildMediaBaseline(
  state: Pick<WorkspaceProgressState, 'projectMode' | 'mediaFilePath' | 'mediaUrl' | 'pendingFolderMediaPath'>
): string {
  const path = state.mediaFilePath || ''
  const persistedMediaUrl = path
    || (state.mediaUrl && !state.mediaUrl.startsWith('blob:') ? state.mediaUrl : '')
  const pendingFolderMediaPath = state.projectMode === 'folder'
    ? (state.pendingFolderMediaPath || '')
    : ''

  return JSON.stringify([path, persistedMediaUrl, pendingFolderMediaPath])
}

export function buildSettingsBaseline(
  state: Pick<
    WorkspaceProgressState,
    | 'screenWidth'
    | 'screenHeight'
    | 'maxLayers'
    | 'allowNegativeValues'
    | 'showSpectrogram'
    | 'spectrogramColorScheme'
    | 'spectrogramCustomColor'
    | 'danmakuColorForBlock'
    | 'timelineMarkers'
    | 'timelineBpm'
    | 'timelineLoop'
    | 'showWaveform'
    | 'waveformColor'
  >
): string {
  const markers = Array.isArray(state.timelineMarkers)
    ? [...state.timelineMarkers]
        .map((m) => [
          typeof m?.id === 'string' ? m.id : '',
          Number.isFinite(m?.time) ? Math.max(0, Math.round(m.time)) : 0,
          typeof m?.label === 'string' ? m.label : '',
          typeof m?.color === 'string' ? m.color : ''
        ] as const)
        .sort((a, b) => (a[1] !== b[1] ? a[1] - b[1] : a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    : []
  const bpm = state.timelineBpm
    ? [
        Boolean(state.timelineBpm.enabled),
        state.timelineBpm.bpm,
        state.timelineBpm.offsetMs,
        state.timelineBpm.beatsPerBar,
        state.timelineBpm.subdivisions,
        Boolean(state.timelineBpm.snapEnabled)
      ]
    : null
  const loop = state.timelineLoop
    ? [
        Boolean(state.timelineLoop.enabled),
        state.timelineLoop.startMs,
        state.timelineLoop.endMs
      ]
    : null

  return JSON.stringify([
    state.screenWidth,
    state.screenHeight,
    state.maxLayers,
    Boolean(state.allowNegativeValues),
    Boolean(state.showSpectrogram),
    state.spectrogramColorScheme || '',
    state.spectrogramCustomColor || '',
    Boolean(state.danmakuColorForBlock),
    markers,
    bpm,
    loop,
    Boolean(state.showWaveform),
    state.waveformColor || ''
  ])
}

export function captureWorkspaceProgressBaseline(state: WorkspaceProgressState): WorkspaceProgressBaseline {
  return {
    danmakus: buildDanmakusBaseline(state.danmakus),
    media: buildMediaBaseline(state),
    settings: buildSettingsBaseline(state),
    history: state.historySignature || ''
  }
}

export function hasWorkspaceProgressChanges(
  state: WorkspaceProgressState,
  baseline: WorkspaceProgressBaseline | null
): boolean {
  if (!baseline) return false
  if ((state.historySignature || '') !== baseline.history) return true
  if (buildMediaBaseline(state) !== baseline.media) return true
  if (buildSettingsBaseline(state) !== baseline.settings) return true
  return buildDanmakusBaseline(state.danmakus) !== baseline.danmakus
}
