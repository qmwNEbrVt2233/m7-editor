import type { DanmakuItem } from '../danmaku/danmaku.ts'
import type {
  TimelineBpmConfig,
  TimelineLoopRange,
  TimelineMarker
} from '../timeline/timelineRhythm.ts'
import {
  serializeDanmakuGroups,
  serializeTrackSettings,
  type DanmakuGroup,
  type TrackSettingsMap
} from '../timeline/trackWorkflow.ts'

export interface WorkspaceProgressState {
  projectMode: 'single' | 'folder'
  danmakus: readonly DanmakuItem[]
  mediaFilePath: string
  mediaUrl: string
  pendingFolderMediaPath: string
  screenWidth: number
  screenHeight: number
  maxLayers: number
  previewRenderer?: string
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
  trackSettings?: TrackSettingsMap
  danmakuGroups?: readonly DanmakuGroup[]
  historySignature?: string
}

export interface WorkspaceProgressBaseline {
  danmakus: string
  media: string
  settings: string
  tracks: string
  groups: string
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
    | 'previewRenderer'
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
        Boolean(state.timelineBpm.snapEnabled),
        Array.isArray(state.timelineBpm.segments)
          ? state.timelineBpm.segments.map((seg) => [
              seg.id,
              seg.timeMs,
              seg.bpm,
              seg.beatsPerBar,
              seg.subdivisions,
              seg.label || ''
            ])
          : []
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
    state.previewRenderer === 'webgl' ? 'webgl' : 'dom',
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

export function buildTracksBaseline(trackSettings?: TrackSettingsMap): string {
  if (!trackSettings) return ''
  const serialized = serializeTrackSettings(trackSettings)
  if (!serialized) return ''
  const entries = Object.keys(serialized)
    .sort((a, b) => Number(a) - Number(b))
    .map((key) => {
      const meta = serialized[key]
      return [
        key,
        meta.name ?? '',
        Boolean(meta.locked),
        Boolean(meta.hidden),
        Boolean(meta.solo),
        meta.color ?? ''
      ]
    })
  return JSON.stringify(entries)
}

export function buildGroupsBaseline(danmakuGroups?: readonly DanmakuGroup[]): string {
  if (!danmakuGroups || danmakuGroups.length === 0) return ''
  const serialized = serializeDanmakuGroups(danmakuGroups)
  if (!serialized || serialized.length === 0) return ''
  const entries = serialized
    .map((group) => [
      group.id,
      group.name,
      group.color,
      [...group.danmakuIds].sort()
    ] as const)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  return JSON.stringify(entries)
}

export function captureWorkspaceProgressBaseline(state: WorkspaceProgressState): WorkspaceProgressBaseline {
  return {
    danmakus: buildDanmakusBaseline(state.danmakus),
    media: buildMediaBaseline(state),
    settings: buildSettingsBaseline(state),
    tracks: buildTracksBaseline(state.trackSettings),
    groups: buildGroupsBaseline(state.danmakuGroups),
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
  if (buildTracksBaseline(state.trackSettings) !== baseline.tracks) return true
  if (buildGroupsBaseline(state.danmakuGroups) !== baseline.groups) return true
  return buildDanmakusBaseline(state.danmakus) !== baseline.danmakus
}
