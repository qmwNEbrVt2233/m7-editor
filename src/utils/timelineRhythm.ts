import { normalizeColor } from './validation.ts'

export interface TimelineMarker {
  id: string
  time: number
  label: string
  color: string
}

export type BeatSubdivision = 1 | 2 | 4 | 8

export interface TimelineBpmConfig {
  enabled: boolean
  bpm: number
  offsetMs: number
  beatsPerBar: number
  subdivisions: BeatSubdivision
  snapEnabled: boolean
}

export interface TimelineLoopRange {
  enabled: boolean
  startMs: number
  endMs: number
}

export type BeatGridLineKind = 'bar' | 'beat' | 'sub'

export interface BeatGridLine {
  timeMs: number
  kind: BeatGridLineKind
  barIndex: number
  beatInBar: number
}

export interface EffectiveBeatStep {
  stepMs: number
  level: BeatGridLineKind
  barStepMultiplier: number
}

export type SnapTargetSource = 'danmaku' | 'playhead' | 'marker' | 'bpm'

export interface SnapLookupResult {
  target: number
  dist: number
  source: SnapTargetSource
}

export interface WaveformPeakLevel {
  samplesPerBucket: number
  bucketCount: number
  mins: Float32Array
  maxs: Float32Array
}

export interface WaveformPeakPyramid {
  sampleRate: number
  totalSamples: number
  durationMs: number
  levels: WaveformPeakLevel[]
}

export interface WaveformColumnSamples {
  mins: Float32Array
  maxs: Float32Array
  hasData: Uint8Array
}

export const MARKER_COLOR_PRESETS = [
  '#FFB74D',
  '#FF5252',
  '#4CAF50',
  '#64B5F6',
  '#BA68C8',
  '#FFD54F',
  '#4DD0E1',
  '#F06292'
] as const

export const DEFAULT_MARKER_COLOR = '#FFB74D'
export const DEFAULT_WAVEFORM_COLOR = '#64B5F6'

export const BPM_MIN = 20
export const BPM_MAX = 400
export const BPM_DEFAULT = 120
export const BPM_OFFSET_MIN_MS = -600000
export const BPM_OFFSET_MAX_MS = 3600000
export const BEATS_PER_BAR_MIN = 2
export const BEATS_PER_BAR_MAX = 12
export const BEATS_PER_BAR_DEFAULT = 4
export const VALID_SUBDIVISIONS: readonly BeatSubdivision[] = [1, 2, 4, 8]
export const MIN_LOOP_SPAN_MS = 50
export const DEFAULT_LOOP_SPAN_MS = 4000
export const MARKER_NEAR_TOLERANCE_MS = 50
export const MAX_MARKER_LABEL_LENGTH = 120

export const DEFAULT_TIMELINE_BPM: Readonly<TimelineBpmConfig> = Object.freeze({
  enabled: false,
  bpm: BPM_DEFAULT,
  offsetMs: 0,
  beatsPerBar: BEATS_PER_BAR_DEFAULT,
  subdivisions: 1,
  snapEnabled: true
})

export const DEFAULT_TIMELINE_LOOP: Readonly<TimelineLoopRange> = Object.freeze({
  enabled: false,
  startMs: 0,
  endMs: 0
})

export function createDefaultTimelineBpm(): TimelineBpmConfig {
  return { ...DEFAULT_TIMELINE_BPM }
}

export function createDefaultTimelineLoop(): TimelineLoopRange {
  return { ...DEFAULT_TIMELINE_LOOP }
}

export function clampBpmValue(value: unknown, fallback = BPM_DEFAULT): number {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) {
    return fallback
  }
  const clamped = Math.max(BPM_MIN, Math.min(BPM_MAX, num))
  return Math.round(clamped * 100) / 100
}

export function clampBpmOffsetMs(value: unknown, fallback = 0): number {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) {
    return fallback
  }
  const clamped = Math.max(BPM_OFFSET_MIN_MS, Math.min(BPM_OFFSET_MAX_MS, Math.round(num)))
  return clamped === 0 ? 0 : clamped
}

export function clampBeatsPerBar(value: unknown, fallback = BEATS_PER_BAR_DEFAULT): number {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) {
    return fallback
  }
  return Math.max(BEATS_PER_BAR_MIN, Math.min(BEATS_PER_BAR_MAX, Math.round(num)))
}

export function normalizeBeatSubdivision(value: unknown, fallback: BeatSubdivision = 1): BeatSubdivision {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) {
    return fallback
  }
  if (num === 1 || num === 2 || num === 4 || num === 8) {
    return num
  }
  let best: BeatSubdivision = fallback
  let bestDist = Infinity
  for (const candidate of VALID_SUBDIVISIONS) {
    const dist = Math.abs(candidate - num)
    if (dist < bestDist) {
      bestDist = dist
      best = candidate
    }
  }
  return best
}

export function sanitizeTimelineBpm(raw: unknown): TimelineBpmConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createDefaultTimelineBpm()
  }
  const obj = raw as Record<string, unknown>
  return {
    enabled: Boolean(obj.enabled),
    bpm: clampBpmValue(obj.bpm, DEFAULT_TIMELINE_BPM.bpm),
    offsetMs: clampBpmOffsetMs(obj.offsetMs, DEFAULT_TIMELINE_BPM.offsetMs),
    beatsPerBar: clampBeatsPerBar(obj.beatsPerBar, DEFAULT_TIMELINE_BPM.beatsPerBar),
    subdivisions: normalizeBeatSubdivision(obj.subdivisions, DEFAULT_TIMELINE_BPM.subdivisions),
    snapEnabled: typeof obj.snapEnabled === 'boolean' ? obj.snapEnabled : DEFAULT_TIMELINE_BPM.snapEnabled
  }
}

export function sanitizeMarkerLabel(label: unknown): string {
  if (typeof label !== 'string') {
    return ''
  }
  return label.replace(/[\r\n]+/g, ' ').slice(0, MAX_MARKER_LABEL_LENGTH)
}

export function sanitizeMarkerColor(color: unknown, fallback = DEFAULT_MARKER_COLOR): string {
  if (typeof color !== 'string') {
    return fallback
  }
  return normalizeColor(color) ?? fallback
}

export function sanitizeWaveformColor(color: unknown, fallback = DEFAULT_WAVEFORM_COLOR): string {
  if (typeof color !== 'string') {
    return fallback
  }
  return normalizeColor(color) ?? fallback
}

export function sanitizeTimelineMarker(raw: unknown, fallbackId?: string): TimelineMarker | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null
  }
  const obj = raw as Record<string, unknown>
  const timeNum = typeof obj.time === 'number' ? obj.time : Number(obj.time)
  if (!Number.isFinite(timeNum) || timeNum < 0) {
    return null
  }
  const rawId = typeof obj.id === 'string' ? obj.id.trim() : ''
  const id = rawId || fallbackId || ''
  if (!id) {
    return null
  }
  return {
    id,
    time: Math.max(0, Math.round(timeNum)),
    label: sanitizeMarkerLabel(obj.label),
    color: sanitizeMarkerColor(obj.color, DEFAULT_MARKER_COLOR)
  }
}

export function sortTimelineMarkers(markers: readonly TimelineMarker[]): TimelineMarker[] {
  return [...markers].sort((a, b) => {
    if (a.time !== b.time) {
      return a.time - b.time
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

export function sanitizeTimelineMarkers(raw: unknown): TimelineMarker[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return []
  }
  const usedIds = new Set<string>()
  let seq = 1
  const nextUniqueId = (preferred?: string): string => {
    if (preferred && !usedIds.has(preferred)) {
      usedIds.add(preferred)
      return preferred
    }
    while (usedIds.has(`marker_${seq}`)) {
      seq += 1
    }
    const generated = `marker_${seq++}`
    usedIds.add(generated)
    return generated
  }

  const result: TimelineMarker[] = []
  for (const item of raw) {
    const tentative = sanitizeTimelineMarker(item, `__pending_${seq}`)
    if (!tentative) continue
    const preferred = tentative.id.startsWith('__pending_') ? undefined : tentative.id
    tentative.id = nextUniqueId(preferred)
    result.push(tentative)
  }

  return sortTimelineMarkers(result)
}

export function findMarkerNearTime(
  markers: readonly TimelineMarker[],
  timeMs: number,
  toleranceMs = MARKER_NEAR_TOLERANCE_MS
): TimelineMarker | null {
  if (!Array.isArray(markers) || markers.length === 0 || !Number.isFinite(timeMs)) {
    return null
  }
  const safeTolerance = Math.max(0, Number.isFinite(toleranceMs) ? toleranceMs : MARKER_NEAR_TOLERANCE_MS)
  let best: TimelineMarker | null = null
  let bestDist = Infinity
  for (const marker of markers) {
    const dist = Math.abs(marker.time - timeMs)
    if (dist <= safeTolerance && dist < bestDist) {
      bestDist = dist
      best = marker
    }
  }
  return best
}

export function findPreviousMarker(
  markers: readonly TimelineMarker[],
  currentTimeMs: number,
  epsilonMs = 1
): TimelineMarker | null {
  if (!Array.isArray(markers) || markers.length === 0 || !Number.isFinite(currentTimeMs)) {
    return null
  }
  const cutoff = currentTimeMs - Math.max(0, epsilonMs)
  let best: TimelineMarker | null = null
  for (const marker of markers) {
    if (marker.time < cutoff) {
      if (!best || marker.time > best.time) {
        best = marker
      }
    }
  }
  return best
}

export function findNextMarker(
  markers: readonly TimelineMarker[],
  currentTimeMs: number,
  epsilonMs = 1
): TimelineMarker | null {
  if (!Array.isArray(markers) || markers.length === 0 || !Number.isFinite(currentTimeMs)) {
    return null
  }
  const cutoff = currentTimeMs + Math.max(0, epsilonMs)
  let best: TimelineMarker | null = null
  for (const marker of markers) {
    if (marker.time > cutoff) {
      if (!best || marker.time < best.time) {
        best = marker
      }
    }
  }
  return best
}

export function sanitizeTimelineLoop(raw: unknown): TimelineLoopRange {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createDefaultTimelineLoop()
  }
  const obj = raw as Record<string, unknown>
  const startRaw = typeof obj.startMs === 'number' ? obj.startMs : Number(obj.startMs)
  const endRaw = typeof obj.endMs === 'number' ? obj.endMs : Number(obj.endMs)
  let startMs = Number.isFinite(startRaw) ? Math.max(0, Math.round(startRaw)) : 0
  let endMs = Number.isFinite(endRaw) ? Math.max(0, Math.round(endRaw)) : 0

  if (endMs > 0 && endMs < startMs) {
    const tmp = startMs
    startMs = endMs
    endMs = tmp
  }
  if (endMs <= startMs) {
    return {
      enabled: false,
      startMs: 0,
      endMs: 0
    }
  }

  return {
    enabled: Boolean(obj.enabled),
    startMs,
    endMs
  }
}

export function normalizeLoopRangeOnSetA(
  current: TimelineLoopRange,
  timeMs: number,
  fallbackEndMs = 0
): TimelineLoopRange {
  const safeA = Number.isFinite(timeMs) ? Math.max(0, Math.round(timeMs)) : 0
  const hasExistingRange = current.endMs > current.startMs
  const existingB = Math.max(0, Math.round(current.endMs))

  if (!hasExistingRange) {
    const defaultB =
      Number.isFinite(fallbackEndMs) && fallbackEndMs > safeA + MIN_LOOP_SPAN_MS
        ? Math.min(Math.round(fallbackEndMs), safeA + DEFAULT_LOOP_SPAN_MS)
        : safeA + DEFAULT_LOOP_SPAN_MS
    return {
      enabled: current.enabled,
      startMs: safeA,
      endMs: Math.max(safeA + MIN_LOOP_SPAN_MS, defaultB)
    }
  }

  if (safeA < existingB) {
    if (existingB - safeA < MIN_LOOP_SPAN_MS) {
      return {
        enabled: current.enabled,
        startMs: safeA,
        endMs: safeA + MIN_LOOP_SPAN_MS
      }
    }
    return {
      enabled: current.enabled,
      startMs: safeA,
      endMs: existingB
    }
  }

  if (safeA > existingB) {
    const span = safeA - existingB
    return {
      enabled: current.enabled,
      startMs: existingB,
      endMs: span < MIN_LOOP_SPAN_MS ? existingB + MIN_LOOP_SPAN_MS : safeA
    }
  }

  return {
    enabled: current.enabled,
    startMs: safeA,
    endMs: safeA + Math.max(MIN_LOOP_SPAN_MS, 1000)
  }
}

export function normalizeLoopRangeOnSetB(
  current: TimelineLoopRange,
  timeMs: number,
  fallbackEndMs = 0
): TimelineLoopRange {
  const safeB = Number.isFinite(timeMs) ? Math.max(0, Math.round(timeMs)) : 0
  const hasExistingRange = current.endMs > current.startMs
  const existingA = Math.max(0, Math.round(current.startMs))

  if (!hasExistingRange) {
    if (safeB >= MIN_LOOP_SPAN_MS) {
      return {
        enabled: current.enabled,
        startMs: 0,
        endMs: safeB
      }
    }
    const defaultEnd =
      Number.isFinite(fallbackEndMs) && fallbackEndMs > safeB + MIN_LOOP_SPAN_MS
        ? Math.min(Math.round(fallbackEndMs), safeB + DEFAULT_LOOP_SPAN_MS)
        : safeB + DEFAULT_LOOP_SPAN_MS
    return {
      enabled: current.enabled,
      startMs: safeB,
      endMs: Math.max(safeB + MIN_LOOP_SPAN_MS, defaultEnd)
    }
  }

  if (safeB > existingA) {
    if (safeB - existingA < MIN_LOOP_SPAN_MS) {
      return {
        enabled: current.enabled,
        startMs: existingA,
        endMs: existingA + MIN_LOOP_SPAN_MS
      }
    }
    return {
      enabled: current.enabled,
      startMs: existingA,
      endMs: safeB
    }
  }

  if (safeB < existingA) {
    const span = existingA - safeB
    return {
      enabled: current.enabled,
      startMs: safeB,
      endMs: span < MIN_LOOP_SPAN_MS ? safeB + MIN_LOOP_SPAN_MS : existingA
    }
  }

  const adjustedStart = Math.max(0, safeB - 1000)
  if (safeB - adjustedStart >= MIN_LOOP_SPAN_MS) {
    return {
      enabled: current.enabled,
      startMs: adjustedStart,
      endMs: safeB
    }
  }

  return {
    enabled: current.enabled,
    startMs: safeB,
    endMs: safeB + Math.max(MIN_LOOP_SPAN_MS, 1000)
  }
}

export function resolveEffectiveBeatStep(
  bpmConfig: TimelineBpmConfig,
  scalePxPerMs: number,
  options?: {
    minSubSpacingPx?: number
    minBeatSpacingPx?: number
    minBarSpacingPx?: number
  }
): EffectiveBeatStep | null {
  if (!Number.isFinite(scalePxPerMs) || scalePxPerMs <= 0) {
    return null
  }
  const bpm = clampBpmValue(bpmConfig.bpm)
  const beatsPerBar = clampBeatsPerBar(bpmConfig.beatsPerBar)
  const subdivisions = normalizeBeatSubdivision(bpmConfig.subdivisions)

  const beatMs = 60000 / bpm
  const barMs = beatMs * beatsPerBar
  const subMs = beatMs / subdivisions

  const minSubSpacingPx = options?.minSubSpacingPx ?? 14
  const minBeatSpacingPx = options?.minBeatSpacingPx ?? 14
  const minBarSpacingPx = options?.minBarSpacingPx ?? 24

  if (subdivisions > 1 && subMs * scalePxPerMs >= minSubSpacingPx) {
    return {
      stepMs: subMs,
      level: 'sub',
      barStepMultiplier: 1
    }
  }

  if (beatMs * scalePxPerMs >= minBeatSpacingPx) {
    return {
      stepMs: beatMs,
      level: 'beat',
      barStepMultiplier: 1
    }
  }

  let multiplier = 1
  while (barMs * multiplier * scalePxPerMs < minBarSpacingPx && multiplier < 1024) {
    multiplier *= 2
  }
  return {
    stepMs: barMs * multiplier,
    level: 'bar',
    barStepMultiplier: multiplier
  }
}

const MAX_BEAT_GRID_LINES = 2000

export function generateVisibleBeatGridLines(
  bpmConfig: TimelineBpmConfig,
  viewStartMs: number,
  viewEndMs: number,
  scalePxPerMs: number,
  options?: {
    minSubSpacingPx?: number
    minBeatSpacingPx?: number
    minBarSpacingPx?: number
  }
): BeatGridLine[] {
  if (!bpmConfig.enabled) {
    return []
  }
  if (
    !Number.isFinite(viewStartMs) ||
    !Number.isFinite(viewEndMs) ||
    viewEndMs <= viewStartMs ||
    !Number.isFinite(scalePxPerMs) ||
    scalePxPerMs <= 0
  ) {
    return []
  }

  const effective = resolveEffectiveBeatStep(bpmConfig, scalePxPerMs, options)
  if (!effective || !Number.isFinite(effective.stepMs) || effective.stepMs <= 0) {
    return []
  }

  const offsetMs = clampBpmOffsetMs(bpmConfig.offsetMs)
  const beatsPerBar = clampBeatsPerBar(bpmConfig.beatsPerBar)
  const subdivisions = normalizeBeatSubdivision(bpmConfig.subdivisions)
  const clampedStart = Math.max(0, viewStartMs)
  const stepMs = effective.stepMs

  const startIndex = Math.floor((clampedStart - offsetMs) / stepMs)
  const endIndex = Math.ceil((viewEndMs - offsetMs) / stepMs)
  const lines: BeatGridLine[] = []
  const subsPerBar = beatsPerBar * subdivisions

  for (let idx = startIndex; idx <= endIndex && lines.length < MAX_BEAT_GRID_LINES; idx += 1) {
    const rawTime = offsetMs + idx * stepMs
    if (rawTime < -1e-6) continue
    const timeMs = rawTime < 0 ? 0 : rawTime
    if (timeMs < clampedStart - 1e-6 || timeMs > viewEndMs + 1e-6) continue

    let kind: BeatGridLineKind
    let barIndex: number
    let beatInBar: number

    if (effective.level === 'sub') {
      const modBar = ((idx % subsPerBar) + subsPerBar) % subsPerBar
      if (modBar === 0) {
        kind = 'bar'
      } else if (modBar % subdivisions === 0) {
        kind = 'beat'
      } else {
        kind = 'sub'
      }
      barIndex = Math.floor(idx / subsPerBar) + 1
      beatInBar = Math.floor(modBar / subdivisions) + 1
    } else if (effective.level === 'beat') {
      const modBar = ((idx % beatsPerBar) + beatsPerBar) % beatsPerBar
      kind = modBar === 0 ? 'bar' : 'beat'
      barIndex = Math.floor(idx / beatsPerBar) + 1
      beatInBar = modBar + 1
    } else {
      kind = 'bar'
      barIndex = idx * effective.barStepMultiplier + 1
      beatInBar = 1
    }

    lines.push({
      timeMs,
      kind,
      barIndex,
      beatInBar
    })
  }

  return lines
}

export function findNearestBeatGridTime(
  queryMs: number,
  bpmConfig: TimelineBpmConfig,
  scalePxPerMs: number
): { target: number; dist: number } | null {
  if (!bpmConfig.enabled || !bpmConfig.snapEnabled || !Number.isFinite(queryMs)) {
    return null
  }
  const effective = resolveEffectiveBeatStep(bpmConfig, scalePxPerMs)
  if (!effective || !Number.isFinite(effective.stepMs) || effective.stepMs <= 0) {
    return null
  }

  const offsetMs = clampBpmOffsetMs(bpmConfig.offsetMs)
  const stepMs = effective.stepMs
  const minNonNegativeIdx = Math.ceil((-1e-6 - offsetMs) / stepMs)
  const rawIdx = Math.round((queryMs - offsetMs) / stepMs)
  const baseIdx = Math.max(minNonNegativeIdx, rawIdx)

  let bestTarget = Math.max(0, offsetMs + baseIdx * stepMs)
  let bestDist = Math.abs(bestTarget - queryMs)

  for (const delta of [-1, 1]) {
    const candidateIdx = baseIdx + delta
    if (candidateIdx < minNonNegativeIdx) continue
    const candidateTime = Math.max(0, offsetMs + candidateIdx * stepMs)
    const dist = Math.abs(candidateTime - queryMs)
    if (dist < bestDist) {
      bestDist = dist
      bestTarget = candidateTime
    }
  }

  return { target: bestTarget, dist: bestDist }
}

function findNearestInSortedArray(sorted: ArrayLike<number>, query: number): { target: number; dist: number } | null {
  const len = sorted.length
  if (len === 0) return null

  let lo = 0
  let hi = len - 1
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (sorted[mid] < query) {
      lo = mid + 1
    } else {
      hi = mid
    }
  }

  let bestTarget = sorted[lo]
  let bestDist = Math.abs(bestTarget - query)
  if (lo > 0) {
    const prev = sorted[lo - 1]
    const prevDist = Math.abs(prev - query)
    if (prevDist < bestDist) {
      bestTarget = prev
      bestDist = prevDist
    }
  }
  return { target: bestTarget, dist: bestDist }
}

export function findNearestCombinedSnapTarget(
  queryMs: number,
  options: {
    sortedTargets?: ArrayLike<number>
    playheadMs?: number
    markers?: readonly TimelineMarker[]
    bpm?: TimelineBpmConfig
    scalePxPerMs: number
  }
): SnapLookupResult | null {
  if (!Number.isFinite(queryMs)) {
    return null
  }

  let best: SnapLookupResult | null = null
  const consider = (target: number, dist: number, source: SnapTargetSource) => {
    if (!Number.isFinite(target) || !Number.isFinite(dist)) return
    if (!best || dist < best.dist) {
      best = { target, dist, source }
    }
  }

  if (options.sortedTargets && options.sortedTargets.length > 0) {
    const nearest = findNearestInSortedArray(options.sortedTargets, queryMs)
    if (nearest) {
      consider(nearest.target, nearest.dist, 'danmaku')
    }
  }

  if (typeof options.playheadMs === 'number' && Number.isFinite(options.playheadMs)) {
    consider(options.playheadMs, Math.abs(options.playheadMs - queryMs), 'playhead')
  }

  if (options.markers && options.markers.length > 0) {
    const markers = options.markers
    for (let i = 0; i < markers.length; i += 1) {
      const t = markers[i].time
      consider(t, Math.abs(t - queryMs), 'marker')
    }
  }

  if (options.bpm && options.bpm.enabled && options.bpm.snapEnabled) {
    const nearestBeat = findNearestBeatGridTime(queryMs, options.bpm, options.scalePxPerMs)
    if (nearestBeat) {
      consider(nearestBeat.target, nearestBeat.dist, 'bpm')
    }
  }

  return best
}

export interface TapTempoResult {
  bpm: number | null
  taps: number[]
}

export function recordTapTempo(
  previousTaps: readonly number[],
  nowMs: number,
  options?: { maxGapMs?: number; maxTaps?: number }
): TapTempoResult {
  if (!Number.isFinite(nowMs)) {
    return { bpm: null, taps: [...previousTaps] }
  }
  const maxGapMs = options?.maxGapMs ?? 3000
  const maxTaps = Math.max(2, options?.maxTaps ?? 8)

  let taps: number[]
  if (previousTaps.length === 0) {
    taps = [nowMs]
  } else {
    const lastTap = previousTaps[previousTaps.length - 1]
    const gap = nowMs - lastTap
    if (gap <= 0 || gap > maxGapMs) {
      taps = [nowMs]
    } else {
      taps = [...previousTaps, nowMs]
      if (taps.length > maxTaps) {
        taps = taps.slice(taps.length - maxTaps)
      }
    }
  }

  if (taps.length < 2) {
    return { bpm: null, taps }
  }

  const totalElapsed = taps[taps.length - 1] - taps[0]
  const avgIntervalMs = totalElapsed / (taps.length - 1)
  if (!Number.isFinite(avgIntervalMs) || avgIntervalMs <= 0) {
    return { bpm: null, taps }
  }

  const rawBpm = 60000 / avgIntervalMs
  const clamped = Math.max(BPM_MIN, Math.min(BPM_MAX, rawBpm))
  const rounded = Math.round(clamped * 10) / 10
  return { bpm: rounded, taps }
}

const DEFAULT_BASE_SAMPLES_PER_BUCKET = 64
const PYRAMID_FACTOR = 4
const MAX_PYRAMID_LEVELS = 8

export function buildUpperPyramidLevels(baseLevel: WaveformPeakLevel): WaveformPeakLevel[] {
  const levels: WaveformPeakLevel[] = [baseLevel]
  let prev = baseLevel

  while (levels.length < MAX_PYRAMID_LEVELS && prev.bucketCount > 256) {
    const nextSamplesPerBucket = prev.samplesPerBucket * PYRAMID_FACTOR
    const nextBucketCount = Math.ceil(prev.bucketCount / PYRAMID_FACTOR)
    const nextMins = new Float32Array(nextBucketCount)
    const nextMaxs = new Float32Array(nextBucketCount)

    for (let i = 0; i < nextBucketCount; i += 1) {
      const start = i * PYRAMID_FACTOR
      const end = Math.min(prev.bucketCount, start + PYRAMID_FACTOR)
      let minVal = 1
      let maxVal = -1
      for (let j = start; j < end; j += 1) {
        const lo = prev.mins[j]
        const hi = prev.maxs[j]
        if (lo < minVal) minVal = lo
        if (hi > maxVal) maxVal = hi
      }
      if (minVal > maxVal) {
        minVal = 0
        maxVal = 0
      }
      nextMins[i] = minVal
      nextMaxs[i] = maxVal
    }

    const level: WaveformPeakLevel = {
      samplesPerBucket: nextSamplesPerBucket,
      bucketCount: nextBucketCount,
      mins: nextMins,
      maxs: nextMaxs
    }
    levels.push(level)
    prev = level
  }

  return levels
}

export function buildWaveformPeakPyramid(
  channelsOrMono: Float32Array | readonly Float32Array[],
  sampleRate: number,
  baseSamplesPerBucket = DEFAULT_BASE_SAMPLES_PER_BUCKET
): WaveformPeakPyramid | null {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    return null
  }
  const channels: readonly Float32Array[] =
    channelsOrMono instanceof Float32Array ? [channelsOrMono] : channelsOrMono
  if (channels.length === 0 || channels[0].length === 0) {
    return null
  }

  const totalSamples = channels[0].length
  const bucketSize = Math.max(1, Math.floor(baseSamplesPerBucket))
  const bucketCount = Math.ceil(totalSamples / bucketSize)
  const mins = new Float32Array(bucketCount)
  const maxs = new Float32Array(bucketCount)
  const channelCount = channels.length

  if (channelCount === 1) {
    const pcm = channels[0]
    for (let b = 0; b < bucketCount; b += 1) {
      const start = b * bucketSize
      const end = Math.min(totalSamples, start + bucketSize)
      let minVal = Infinity
      let maxVal = -Infinity
      for (let i = start; i < end; i += 1) {
        const s = pcm[i]
        if (s < minVal) minVal = s
        if (s > maxVal) maxVal = s
      }
      mins[b] = Number.isFinite(minVal) ? Math.max(-1, Math.min(1, minVal)) : 0
      maxs[b] = Number.isFinite(maxVal) ? Math.max(-1, Math.min(1, maxVal)) : 0
    }
  } else {
    const invChannels = 1 / channelCount
    for (let b = 0; b < bucketCount; b += 1) {
      const start = b * bucketSize
      const end = Math.min(totalSamples, start + bucketSize)
      let minVal = Infinity
      let maxVal = -Infinity
      for (let i = start; i < end; i += 1) {
        let sum = 0
        for (let c = 0; c < channelCount; c += 1) {
          sum += channels[c][i] ?? 0
        }
        const s = sum * invChannels
        if (s < minVal) minVal = s
        if (s > maxVal) maxVal = s
      }
      mins[b] = Number.isFinite(minVal) ? Math.max(-1, Math.min(1, minVal)) : 0
      maxs[b] = Number.isFinite(maxVal) ? Math.max(-1, Math.min(1, maxVal)) : 0
    }
  }

  const baseLevel: WaveformPeakLevel = {
    samplesPerBucket: bucketSize,
    bucketCount,
    mins,
    maxs
  }

  return {
    sampleRate,
    totalSamples,
    durationMs: (totalSamples / sampleRate) * 1000,
    levels: buildUpperPyramidLevels(baseLevel)
  }
}

export async function buildWaveformPeakPyramidAsync(
  channels: readonly Float32Array[],
  sampleRate: number,
  signal?: AbortSignal,
  baseSamplesPerBucket = DEFAULT_BASE_SAMPLES_PER_BUCKET
): Promise<WaveformPeakPyramid | null> {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0 || channels.length === 0 || channels[0].length === 0) {
    return null
  }
  const totalSamples = channels[0].length
  const bucketSize = Math.max(1, Math.floor(baseSamplesPerBucket))
  const bucketCount = Math.ceil(totalSamples / bucketSize)
  const mins = new Float32Array(bucketCount)
  const maxs = new Float32Array(bucketCount)
  const channelCount = channels.length
  const invChannels = 1 / channelCount
  const bucketsPerChunk = 16384 // ~1M samples per slice (~2ms) to keep main thread fluid

  for (let chunkStart = 0; chunkStart < bucketCount; chunkStart += bucketsPerChunk) {
    if (signal?.aborted) {
      return null
    }
    const chunkEnd = Math.min(bucketCount, chunkStart + bucketsPerChunk)
    if (channelCount === 1) {
      const pcm = channels[0]
      for (let b = chunkStart; b < chunkEnd; b += 1) {
        const start = b * bucketSize
        const end = Math.min(totalSamples, start + bucketSize)
        let minVal = Infinity
        let maxVal = -Infinity
        for (let i = start; i < end; i += 1) {
          const s = pcm[i]
          if (s < minVal) minVal = s
          if (s > maxVal) maxVal = s
        }
        mins[b] = Number.isFinite(minVal) ? Math.max(-1, Math.min(1, minVal)) : 0
        maxs[b] = Number.isFinite(maxVal) ? Math.max(-1, Math.min(1, maxVal)) : 0
      }
    } else {
      for (let b = chunkStart; b < chunkEnd; b += 1) {
        const start = b * bucketSize
        const end = Math.min(totalSamples, start + bucketSize)
        let minVal = Infinity
        let maxVal = -Infinity
        for (let i = start; i < end; i += 1) {
          let sum = 0
          for (let c = 0; c < channelCount; c += 1) {
            sum += channels[c][i] ?? 0
          }
          const s = sum * invChannels
          if (s < minVal) minVal = s
          if (s > maxVal) maxVal = s
        }
        mins[b] = Number.isFinite(minVal) ? Math.max(-1, Math.min(1, minVal)) : 0
        maxs[b] = Number.isFinite(maxVal) ? Math.max(-1, Math.min(1, maxVal)) : 0
      }
    }

    if (chunkEnd < bucketCount) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
  }

  if (signal?.aborted) {
    return null
  }

  const baseLevel: WaveformPeakLevel = {
    samplesPerBucket: bucketSize,
    bucketCount,
    mins,
    maxs
  }

  return {
    sampleRate,
    totalSamples,
    durationMs: (totalSamples / sampleRate) * 1000,
    levels: buildUpperPyramidLevels(baseLevel)
  }
}

export function selectWaveformPyramidLevel(
  pyramid: WaveformPeakPyramid,
  samplesPerPixel: number
): WaveformPeakLevel {
  const levels = pyramid.levels
  if (levels.length === 1 || !Number.isFinite(samplesPerPixel) || samplesPerPixel <= 0) {
    return levels[0]
  }
  let chosen = levels[0]
  for (let i = 1; i < levels.length; i += 1) {
    if (levels[i].samplesPerBucket <= samplesPerPixel) {
      chosen = levels[i]
    } else {
      break
    }
  }
  return chosen
}

export function sampleWaveformColumnPeaks(
  pyramid: WaveformPeakPyramid,
  viewStartMs: number,
  viewEndMs: number,
  pixelWidth: number
): WaveformColumnSamples {
  const count = Math.max(0, Math.floor(pixelWidth))
  const mins = new Float32Array(count)
  const maxs = new Float32Array(count)
  const hasData = new Uint8Array(count)

  if (
    count === 0 ||
    pyramid.levels.length === 0 ||
    !Number.isFinite(viewStartMs) ||
    !Number.isFinite(viewEndMs) ||
    viewEndMs <= viewStartMs ||
    pyramid.durationMs <= 0
  ) {
    return { mins, maxs, hasData }
  }

  const msPerPixel = (viewEndMs - viewStartMs) / count
  const samplesPerPixel = (msPerPixel / 1000) * pyramid.sampleRate
  const level = selectWaveformPyramidLevel(pyramid, samplesPerPixel)
  const bucketScale = pyramid.sampleRate / (1000 * level.samplesPerBucket)
  const maxBucket = level.bucketCount - 1

  for (let x = 0; x < count; x += 1) {
    const colStartMs = viewStartMs + x * msPerPixel
    const colEndMs = colStartMs + msPerPixel
    if (colEndMs <= 0 || colStartMs >= pyramid.durationMs) {
      continue
    }

    const startBucket = Math.max(0, Math.min(maxBucket, Math.floor(Math.max(0, colStartMs) * bucketScale)))
    const endBucket = Math.max(
      startBucket,
      Math.min(maxBucket, Math.floor(Math.max(0, Math.min(pyramid.durationMs, colEndMs) - 1e-6) * bucketScale))
    )

    let minVal = level.mins[startBucket]
    let maxVal = level.maxs[startBucket]
    for (let b = startBucket + 1; b <= endBucket; b += 1) {
      const lo = level.mins[b]
      const hi = level.maxs[b]
      if (lo < minVal) minVal = lo
      if (hi > maxVal) maxVal = hi
    }

    mins[x] = minVal
    maxs[x] = maxVal
    hasData[x] = 1
  }

  return { mins, maxs, hasData }
}
