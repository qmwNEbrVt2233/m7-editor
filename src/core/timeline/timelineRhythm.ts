import { normalizeColor } from '../../utils/common/validation.ts'

export interface TimelineMarker {
  id: string
  time: number
  label: string
  color: string
}

export type BeatSubdivision = 1 | 2 | 4 | 8

export interface TimelineBpmSegment {
  id: string
  timeMs: number
  bpm: number
  beatsPerBar: number
  subdivisions: BeatSubdivision
  label?: string
}

export interface TimelineBpmConfig {
  enabled: boolean
  bpm: number
  offsetMs: number
  beatsPerBar: number
  subdivisions: BeatSubdivision
  snapEnabled: boolean
  segments: TimelineBpmSegment[]
}

export interface TempoSegmentSpan {
  segment: TimelineBpmSegment
  index: number
  startMs: number
  endMs: number
  startBarIndex: number
  beatMs: number
  barMs: number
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
  subIndex?: number
  segmentId?: string
  segmentIndex?: number
  bpm?: number
  isSegmentStart?: boolean
}

export interface BeatQueryResultItem {
  timeMs: number
  kind: BeatGridLineKind
  barIndex: number
  beatInBar: number
  subIndex: number
  segmentId: string
  segmentIndex: number
  bpm: number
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
export const MAX_BPM_SEGMENT_LABEL_LENGTH = 64
export const MAX_BPM_SEGMENTS = 500

export const DEFAULT_BPM_SEGMENT: Readonly<TimelineBpmSegment> = Object.freeze({
  id: 'bpm_1',
  timeMs: 0,
  bpm: BPM_DEFAULT,
  beatsPerBar: BEATS_PER_BAR_DEFAULT,
  subdivisions: 1
})

export const DEFAULT_TIMELINE_BPM: Readonly<TimelineBpmConfig> = Object.freeze({
  enabled: false,
  bpm: BPM_DEFAULT,
  offsetMs: 0,
  beatsPerBar: BEATS_PER_BAR_DEFAULT,
  subdivisions: 1,
  snapEnabled: true,
  segments: [DEFAULT_BPM_SEGMENT]
})

export const DEFAULT_TIMELINE_LOOP: Readonly<TimelineLoopRange> = Object.freeze({
  enabled: false,
  startMs: 0,
  endMs: 0
})

export function createDefaultTimelineBpm(): TimelineBpmConfig {
  return {
    enabled: DEFAULT_TIMELINE_BPM.enabled,
    bpm: DEFAULT_TIMELINE_BPM.bpm,
    offsetMs: DEFAULT_TIMELINE_BPM.offsetMs,
    beatsPerBar: DEFAULT_TIMELINE_BPM.beatsPerBar,
    subdivisions: DEFAULT_TIMELINE_BPM.subdivisions,
    snapEnabled: DEFAULT_TIMELINE_BPM.snapEnabled,
    segments: [{ ...DEFAULT_BPM_SEGMENT }]
  }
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

export function sanitizeBpmSegmentLabel(label: unknown): string | undefined {
  if (typeof label !== 'string') return undefined
  const trimmed = label.replace(/[\r\n]+/g, ' ').trim().slice(0, MAX_BPM_SEGMENT_LABEL_LENGTH)
  return trimmed ? trimmed : undefined
}

export function sanitizeBpmSegments(
  rawSegments: unknown,
  fallbackFirst?: Partial<Omit<TimelineBpmSegment, 'id'>>
): TimelineBpmSegment[] {
  const fallbackBase: TimelineBpmSegment = {
    id: 'bpm_1',
    timeMs: clampBpmOffsetMs(fallbackFirst?.timeMs, DEFAULT_TIMELINE_BPM.offsetMs),
    bpm: clampBpmValue(fallbackFirst?.bpm, DEFAULT_TIMELINE_BPM.bpm),
    beatsPerBar: clampBeatsPerBar(fallbackFirst?.beatsPerBar, DEFAULT_TIMELINE_BPM.beatsPerBar),
    subdivisions: normalizeBeatSubdivision(fallbackFirst?.subdivisions, DEFAULT_TIMELINE_BPM.subdivisions),
    ...(sanitizeBpmSegmentLabel(fallbackFirst?.label) ? { label: sanitizeBpmSegmentLabel(fallbackFirst?.label) } : {})
  }

  if (!Array.isArray(rawSegments) || rawSegments.length === 0) {
    return [fallbackBase]
  }

  const parsed: Array<TimelineBpmSegment & { _order: number }> = []
  for (let i = 0; i < rawSegments.length && parsed.length < MAX_BPM_SEGMENTS; i += 1) {
    const entry = rawSegments[i]
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const obj = entry as Record<string, unknown>
    const timeRaw = obj.timeMs !== undefined ? obj.timeMs : obj.offsetMs
    const timeNum = typeof timeRaw === 'number' ? timeRaw : Number(timeRaw)
    if (!Number.isFinite(timeNum)) continue
    const timeMs = clampBpmOffsetMs(timeNum, 0)
    const rawId = typeof obj.id === 'string' ? obj.id.trim() : ''
    const label = sanitizeBpmSegmentLabel(obj.label)
    parsed.push({
      id: rawId,
      timeMs,
      bpm: clampBpmValue(obj.bpm, fallbackBase.bpm),
      beatsPerBar: clampBeatsPerBar(obj.beatsPerBar, fallbackBase.beatsPerBar),
      subdivisions: normalizeBeatSubdivision(obj.subdivisions, fallbackBase.subdivisions),
      ...(label ? { label } : {}),
      _order: i
    })
  }

  if (parsed.length === 0) {
    return [fallbackBase]
  }

  parsed.sort((a, b) => (a.timeMs !== b.timeMs ? a.timeMs - b.timeMs : a._order - b._order))

  // Deduplicate identical timestamps (keep the later entry in input order)
  const deduped: TimelineBpmSegment[] = []
  for (const item of parsed) {
    const clean: TimelineBpmSegment = {
      id: item.id,
      timeMs: item.timeMs,
      bpm: item.bpm,
      beatsPerBar: item.beatsPerBar,
      subdivisions: item.subdivisions,
      ...(item.label ? { label: item.label } : {})
    }
    if (deduped.length > 0 && deduped[deduped.length - 1].timeMs === clean.timeMs) {
      deduped[deduped.length - 1] = clean
    } else {
      deduped.push(clean)
    }
  }

  // Only segment 0 may have negative pre-roll timeMs; subsequent segments must be >= 0
  for (let i = 1; i < deduped.length; i += 1) {
    if (deduped[i].timeMs < 0) {
      deduped[i].timeMs = 0
    }
  }
  // Re-dedupe in case negative clamping collided at 0
  const finalList: TimelineBpmSegment[] = []
  for (const item of deduped) {
    if (finalList.length > 0 && finalList[finalList.length - 1].timeMs === item.timeMs) {
      finalList[finalList.length - 1] = item
    } else {
      finalList.push(item)
    }
  }

  const usedIds = new Set<string>()
  let seq = 1
  const allocId = (preferred?: string): string => {
    if (preferred && !usedIds.has(preferred)) {
      usedIds.add(preferred)
      return preferred
    }
    while (usedIds.has(`bpm_${seq}`)) seq += 1
    const next = `bpm_${seq++}`
    usedIds.add(next)
    return next
  }

  return finalList.map((seg) => ({
    ...seg,
    id: allocId(seg.id || undefined)
  }))
}

export function getEffectiveBpmSegments(bpmConfig: TimelineBpmConfig): TimelineBpmSegment[] {
  if (Array.isArray(bpmConfig.segments) && bpmConfig.segments.length > 0) {
    return bpmConfig.segments
  }
  return [{
    id: 'bpm_1',
    timeMs: clampBpmOffsetMs(bpmConfig.offsetMs, 0),
    bpm: clampBpmValue(bpmConfig.bpm, BPM_DEFAULT),
    beatsPerBar: clampBeatsPerBar(bpmConfig.beatsPerBar, BEATS_PER_BAR_DEFAULT),
    subdivisions: normalizeBeatSubdivision(bpmConfig.subdivisions, 1)
  }]
}

export function computeTempoSegmentSpans(bpmConfig: TimelineBpmConfig): TempoSegmentSpan[] {
  const segments = getEffectiveBpmSegments(bpmConfig)
  const spans: TempoSegmentSpan[] = []
  let currentBarIndex = 1

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]
    const next = segments[i + 1]
    const bpm = clampBpmValue(seg.bpm)
    const beatsPerBar = clampBeatsPerBar(seg.beatsPerBar)
    const beatMs = 60000 / bpm
    const barMs = beatMs * beatsPerBar
    const startMs = seg.timeMs
    const endMs = next ? next.timeMs : Infinity

    spans.push({
      segment: seg,
      index: i,
      startMs,
      endMs,
      startBarIndex: currentBarIndex,
      beatMs,
      barMs
    })

    if (next) {
      const elapsedMs = Math.max(0, next.timeMs - startMs)
      const elapsedBars = elapsedMs <= 1e-6 ? 0 : Math.max(1, Math.ceil((elapsedMs - 1e-6) / barMs))
      currentBarIndex += elapsedBars
    }
  }

  return spans
}

export function getBpmSegmentAtTime(bpmConfig: TimelineBpmConfig, timeMs: number): TempoSegmentSpan {
  const spans = computeTempoSegmentSpans(bpmConfig)
  const safeTime = Number.isFinite(timeMs) ? timeMs : 0
  let active = spans[0]
  for (let i = 1; i < spans.length; i += 1) {
    if (safeTime >= spans[i].startMs - 1e-6) {
      active = spans[i]
    } else {
      break
    }
  }
  return active
}

export function sanitizeTimelineBpm(raw: unknown): TimelineBpmConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createDefaultTimelineBpm()
  }
  const obj = raw as Record<string, unknown>
  const fallbackFirst = {
    timeMs: clampBpmOffsetMs(obj.offsetMs, DEFAULT_TIMELINE_BPM.offsetMs),
    bpm: clampBpmValue(obj.bpm, DEFAULT_TIMELINE_BPM.bpm),
    beatsPerBar: clampBeatsPerBar(obj.beatsPerBar, DEFAULT_TIMELINE_BPM.beatsPerBar),
    subdivisions: normalizeBeatSubdivision(obj.subdivisions, DEFAULT_TIMELINE_BPM.subdivisions)
  }
  const segments = sanitizeBpmSegments(obj.segments, fallbackFirst)
  const first = segments[0]
  return {
    enabled: Boolean(obj.enabled),
    bpm: first.bpm,
    offsetMs: first.timeMs,
    beatsPerBar: first.beatsPerBar,
    subdivisions: first.subdivisions,
    snapEnabled: typeof obj.snapEnabled === 'boolean' ? obj.snapEnabled : DEFAULT_TIMELINE_BPM.snapEnabled,
    segments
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
  bpmConfig: Pick<TimelineBpmConfig, 'bpm' | 'beatsPerBar' | 'subdivisions'>,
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

  const clampedViewStart = Math.max(0, viewStartMs)
  const spans = computeTempoSegmentSpans(bpmConfig)
  const lines: BeatGridLine[] = []

  for (let sIdx = 0; sIdx < spans.length && lines.length < MAX_BEAT_GRID_LINES; sIdx += 1) {
    const span = spans[sIdx]
    const seg = span.segment
    const segMinTime = sIdx === 0 ? 0 : Math.max(0, span.startMs)
    const segMaxTime = span.endMs

    if (segMaxTime <= clampedViewStart + 1e-6) continue
    if (segMinTime > viewEndMs + 1e-6) break

    const effective = resolveEffectiveBeatStep(seg, scalePxPerMs, options)
    if (!effective || !Number.isFinite(effective.stepMs) || effective.stepMs <= 0) continue

    const anchorMs = span.startMs
    const beatsPerBar = clampBeatsPerBar(seg.beatsPerBar)
    const subdivisions = normalizeBeatSubdivision(seg.subdivisions)
    const stepMs = effective.stepMs
    const subsPerBar = beatsPerBar * subdivisions

    const windowStart = Math.max(clampedViewStart, segMinTime)
    const windowEnd = Math.min(viewEndMs, segMaxTime)

    const minAllowedIdx = sIdx === 0 ? Math.ceil((-1e-6 - anchorMs) / stepMs) : 0
    const startIndex = Math.max(minAllowedIdx, Math.floor((windowStart - anchorMs) / stepMs))
    const endIndex = Math.ceil((windowEnd - anchorMs) / stepMs)

    for (let idx = startIndex; idx <= endIndex && lines.length < MAX_BEAT_GRID_LINES; idx += 1) {
      const rawTime = anchorMs + idx * stepMs
      if (rawTime < segMinTime - 1e-6) continue
      if (sIdx < spans.length - 1 && rawTime >= segMaxTime - 1e-6) break
      const timeMs = rawTime < 0 ? 0 : rawTime
      if (timeMs < clampedViewStart - 1e-6 || timeMs > viewEndMs + 1e-6) continue

      let kind: BeatGridLineKind
      let barIndex: number
      let beatInBar: number
      let subIndex = 1

      if (effective.level === 'sub') {
        const modBar = ((idx % subsPerBar) + subsPerBar) % subsPerBar
        if (modBar === 0) {
          kind = 'bar'
        } else if (modBar % subdivisions === 0) {
          kind = 'beat'
        } else {
          kind = 'sub'
        }
        barIndex = span.startBarIndex + Math.floor(idx / subsPerBar)
        beatInBar = Math.floor(modBar / subdivisions) + 1
        subIndex = (modBar % subdivisions) + 1
      } else if (effective.level === 'beat') {
        const modBar = ((idx % beatsPerBar) + beatsPerBar) % beatsPerBar
        kind = modBar === 0 ? 'bar' : 'beat'
        barIndex = span.startBarIndex + Math.floor(idx / beatsPerBar)
        beatInBar = modBar + 1
      } else {
        kind = 'bar'
        barIndex = span.startBarIndex + idx * effective.barStepMultiplier
        beatInBar = 1
      }

      lines.push({
        timeMs,
        kind,
        barIndex,
        beatInBar,
        subIndex,
        segmentId: seg.id,
        segmentIndex: sIdx,
        bpm: seg.bpm,
        isSegmentStart: idx === 0 && (sIdx > 0 || anchorMs >= 0)
      })
    }
  }

  return lines
}

export function queryBeatGridTimes(
  bpmConfig: TimelineBpmConfig,
  options: {
    startMs: number
    endMs: number
    level?: BeatGridLineKind
    maxCount?: number
  }
): { beats: BeatQueryResultItem[]; truncated: boolean } {
  const startMs = Math.max(0, Number.isFinite(options.startMs) ? options.startMs : 0)
  const endMs = Math.max(startMs, Number.isFinite(options.endMs) ? options.endMs : startMs)
  const level: BeatGridLineKind = options.level === 'bar' || options.level === 'sub' ? options.level : 'beat'
  const maxCount = Math.max(1, Math.min(20_000, Math.trunc(options.maxCount ?? 2000)))

  const spans = computeTempoSegmentSpans(bpmConfig)
  const beats: BeatQueryResultItem[] = []
  let truncated = false

  for (let sIdx = 0; sIdx < spans.length; sIdx += 1) {
    const span = spans[sIdx]
    const seg = span.segment
    const segMinTime = sIdx === 0 ? 0 : Math.max(0, span.startMs)
    const segMaxTime = span.endMs
    if (segMaxTime <= startMs + 1e-6) continue
    if (segMinTime > endMs + 1e-6) break

    const beatsPerBar = clampBeatsPerBar(seg.beatsPerBar)
    const subdivisions = normalizeBeatSubdivision(seg.subdivisions)
    const effectiveSubs = level === 'sub' ? subdivisions : 1
    const stepMs = level === 'bar'
      ? span.barMs
      : level === 'beat'
        ? span.beatMs
        : span.beatMs / effectiveSubs
    if (!Number.isFinite(stepMs) || stepMs <= 0) continue

    const anchorMs = span.startMs
    const subsPerBar = beatsPerBar * effectiveSubs
    const windowStart = Math.max(startMs, segMinTime)
    const windowEnd = Math.min(endMs, segMaxTime)
    const minAllowedIdx = sIdx === 0 ? Math.ceil((-1e-6 - anchorMs) / stepMs) : 0
    const firstIdx = Math.max(minAllowedIdx, Math.floor((windowStart - anchorMs) / stepMs))
    const lastIdx = Math.ceil((windowEnd - anchorMs) / stepMs)

    for (let idx = firstIdx; idx <= lastIdx; idx += 1) {
      const rawTime = anchorMs + idx * stepMs
      if (rawTime < segMinTime - 1e-6) continue
      if (sIdx < spans.length - 1 && rawTime >= segMaxTime - 1e-6) break
      const timeMs = Math.max(0, Math.round(rawTime * 1000) / 1000)
      if (timeMs < startMs - 1e-6 || timeMs > endMs + 1e-6) continue

      if (beats.length >= maxCount) {
        truncated = true
        return { beats, truncated }
      }

      let kind: BeatGridLineKind
      let barIndex: number
      let beatInBar: number
      let subIndex = 1

      if (level === 'sub' && effectiveSubs > 1) {
        const modBar = ((idx % subsPerBar) + subsPerBar) % subsPerBar
        kind = modBar === 0 ? 'bar' : (modBar % effectiveSubs === 0 ? 'beat' : 'sub')
        barIndex = span.startBarIndex + Math.floor(idx / subsPerBar)
        beatInBar = Math.floor(modBar / effectiveSubs) + 1
        subIndex = (modBar % effectiveSubs) + 1
      } else if (level === 'beat' || (level === 'sub' && effectiveSubs === 1)) {
        const modBar = ((idx % beatsPerBar) + beatsPerBar) % beatsPerBar
        kind = modBar === 0 ? 'bar' : 'beat'
        barIndex = span.startBarIndex + Math.floor(idx / beatsPerBar)
        beatInBar = modBar + 1
      } else {
        kind = 'bar'
        barIndex = span.startBarIndex + idx
        beatInBar = 1
      }

      beats.push({
        timeMs,
        kind,
        barIndex,
        beatInBar,
        subIndex,
        segmentId: seg.id,
        segmentIndex: sIdx,
        bpm: seg.bpm
      })
    }
  }

  return { beats, truncated }
}

export function findNearestBeatGridTime(
  queryMs: number,
  bpmConfig: TimelineBpmConfig,
  scalePxPerMs: number
): { target: number; dist: number } | null {
  if (!bpmConfig.enabled || !bpmConfig.snapEnabled || !Number.isFinite(queryMs)) {
    return null
  }

  const spans = computeTempoSegmentSpans(bpmConfig)
  const activeSpan = getBpmSegmentAtTime(bpmConfig, queryMs)
  const candidateSpans = [activeSpan]
  if (activeSpan.index > 0) candidateSpans.push(spans[activeSpan.index - 1])
  if (activeSpan.index + 1 < spans.length) candidateSpans.push(spans[activeSpan.index + 1])

  let bestTarget: number | null = null
  let bestDist = Infinity

  const consider = (candidateTime: number) => {
    const clamped = Math.max(0, candidateTime)
    const dist = Math.abs(clamped - queryMs)
    if (dist < bestDist) {
      bestDist = dist
      bestTarget = clamped
    }
  }

  for (const span of candidateSpans) {
    const effective = resolveEffectiveBeatStep(span.segment, scalePxPerMs)
    if (!effective || !Number.isFinite(effective.stepMs) || effective.stepMs <= 0) continue

    const anchorMs = span.startMs
    const stepMs = effective.stepMs
    const segMinTime = span.index === 0 ? 0 : Math.max(0, span.startMs)
    const segMaxTime = span.endMs
    const minIdx = span.index === 0 ? Math.ceil((-1e-6 - anchorMs) / stepMs) : 0
    const maxIdx = Number.isFinite(segMaxTime)
      ? Math.floor((segMaxTime - 1e-6 - anchorMs) / stepMs)
      : Infinity

    if (maxIdx < minIdx) continue
    const clampedQuery = Math.max(segMinTime, Math.min(Number.isFinite(segMaxTime) ? segMaxTime : queryMs, queryMs))
    const rawIdx = Math.round((clampedQuery - anchorMs) / stepMs)
    const baseIdx = Math.max(minIdx, Math.min(maxIdx, rawIdx))

    for (const delta of [-1, 0, 1]) {
      const idx = baseIdx + delta
      if (idx < minIdx || idx > maxIdx) continue
      const candidateTime = anchorMs + idx * stepMs
      if (candidateTime < segMinTime - 1e-6) continue
      if (span.index < spans.length - 1 && candidateTime >= segMaxTime - 1e-6) continue
      consider(candidateTime)
    }
  }

  return bestTarget !== null ? { target: bestTarget, dist: bestDist } : null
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
