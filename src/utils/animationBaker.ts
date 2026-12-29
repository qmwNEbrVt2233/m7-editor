import type { DanmakuItem } from '../core/danmaku.ts'
import {
  normalizeAngle,
  normalizeColor,
  roundOpacityValue,
  roundToInteger,
} from './validation.ts'

// ─────────────────────────────────────────────────────────────────────────────
// Shared Types & Math Helpers
// ─────────────────────────────────────────────────────────────────────────────

export interface Point2D {
  x: number
  y: number
}

export interface BezierNode {
  x: number
  y: number
  handleIn: Point2D
  handleOut: Point2D
}

export type BezierPresetId =
  | 'arc'
  | 's-curve'
  | 'circle'
  | 'spiral'
  | 'heart'
  | 'lissajous'

export type SpeedProfileId =
  | 'linear'
  | 'ease-in'
  | 'ease-out'
  | 'ease-in-out'
  | 'custom-bezier'

export type ColorInterpolationSpace = 'lab' | 'rgb'

export interface EvaluatedDanmakuState {
  visible: boolean
  x: number
  y: number
  opacity: number
  zRotate: number
  yRotate: number
  size: number
  moveProgress: number
  lifeProgress: number
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  if (value < min) return min
  if (value > max) return max
  return value
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1)
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function clampDanmakuSize(size: number): number {
  return Math.round(clamp(Number.isFinite(size) ? size : 36, 10, 127))
}

export function clampLayer(layer: number, maxLayers: number): number {
  const safeMax = Math.max(1, Math.round(Number.isFinite(maxLayers) ? maxLayers : 100))
  const safeLayer = Number.isFinite(layer) ? Math.round(layer) : 0
  return Math.max(0, Math.min(safeMax - 1, safeLayer))
}

export function sanitizeCoordinate(value: number, allowNegativeValues: boolean): number {
  return roundToInteger(Number.isFinite(value) ? value : 0, allowNegativeValues)
}

// ─────────────────────────────────────────────────────────────────────────────
// Color Conversion & Interpolation (RGB + CIE Lab)
// ─────────────────────────────────────────────────────────────────────────────

export function hexToRgb(color: string): [number, number, number] {
  const normalized = normalizeColor(color) || '#FFFFFF'
  const r = parseInt(normalized.slice(1, 3), 16)
  const g = parseInt(normalized.slice(3, 5), 16)
  const b = parseInt(normalized.slice(5, 7), 16)
  return [r, g, b]
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toByte = (v: number) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`.toUpperCase()
}

function srgbChannelToLinear(c: number): number {
  const v = clamp(c / 255, 0, 1)
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

function linearToSrgbChannel(v: number): number {
  const c = clamp(v, 0, 1)
  const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055
  return Math.round(clamp(s * 255, 0, 255))
}

export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const rl = srgbChannelToLinear(r)
  const gl = srgbChannelToLinear(g)
  const bl = srgbChannelToLinear(b)

  // sRGB D65 -> XYZ
  const x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047
  const y = rl * 0.2126729 + gl * 0.7151522 + bl * 0.072175
  const z = (rl * 0.0193339 + gl * 0.119192 + bl * 0.9503041) / 1.08883

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const fx = f(x)
  const fy = f(y)
  const fz = f(z)

  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

export function labToRgb(L: number, a: number, b: number): [number, number, number] {
  const fy = (L + 16) / 116
  const fx = a / 500 + fy
  const fz = fy - b / 200

  const inv = (t: number) => {
    const t3 = t * t * t
    return t3 > 0.008856 ? t3 : (t - 16 / 116) / 7.787
  }

  const x = inv(fx) * 0.95047
  const y = inv(fy) * 1.0
  const z = inv(fz) * 1.08883

  const rl = x * 3.2404542 + y * -1.5371385 + z * -0.4985314
  const gl = x * -0.969266 + y * 1.8760108 + z * 0.041556
  const bl = x * 0.0556434 + y * -0.2040259 + z * 1.0572252

  return [linearToSrgbChannel(rl), linearToSrgbChannel(gl), linearToSrgbChannel(bl)]
}

export function interpolateColorRgb(colorA: string, colorB: string, t: number): string {
  const u = clamp01(t)
  const [r1, g1, b1] = hexToRgb(colorA)
  const [r2, g2, b2] = hexToRgb(colorB)
  return rgbToHex(lerp(r1, r2, u), lerp(g1, g2, u), lerp(b1, b2, u))
}

export function interpolateColorLab(colorA: string, colorB: string, t: number): string {
  const u = clamp01(t)
  const [r1, g1, b1] = hexToRgb(colorA)
  const [r2, g2, b2] = hexToRgb(colorB)
  const [L1, a1, b1Lab] = rgbToLab(r1, g1, b1)
  const [L2, a2, b2Lab] = rgbToLab(r2, g2, b2)
  const [r, g, b] = labToRgb(lerp(L1, L2, u), lerp(a1, a2, u), lerp(b1Lab, b2Lab, u))
  return rgbToHex(r, g, b)
}

export function interpolateColor(
  colorA: string,
  colorB: string,
  t: number,
  space: ColorInterpolationSpace = 'lab'
): string {
  return space === 'rgb'
    ? interpolateColorRgb(colorA, colorB, t)
    : interpolateColorLab(colorA, colorB, t)
}

// ─────────────────────────────────────────────────────────────────────────────
// Speed Profile & Cubic-Bezier Timing Curve
// ─────────────────────────────────────────────────────────────────────────────

function cubicBezierSample(p1: number, p2: number, u: number): number {
  const inv = 1 - u
  return 3 * inv * inv * u * p1 + 3 * inv * u * u * p2 + u * u * u
}

function cubicBezierDerivative(p1: number, p2: number, u: number): number {
  const inv = 1 - u
  return 3 * inv * inv * p1 + 6 * inv * u * (p2 - p1) + 3 * u * u * (1 - p2)
}

export function solveCubicBezierY(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  t: number
): number {
  const clampedT = clamp01(t)
  if (clampedT <= 0) return 0
  if (clampedT >= 1) return 1

  const cx1 = clamp(x1, 0, 1)
  const cx2 = clamp(x2, 0, 1)

  // Newton-Raphson iterations first
  let u = clampedT
  for (let iter = 0; iter < 8; iter += 1) {
    const err = cubicBezierSample(cx1, cx2, u) - clampedT
    if (Math.abs(err) < 1e-7) {
      return cubicBezierSample(y1, y2, u)
    }
    const deriv = cubicBezierDerivative(cx1, cx2, u)
    if (Math.abs(deriv) < 1e-6) break
    u = clamp(u - err / deriv, 0, 1)
  }

  // Guaranteed monotonic bisection fallback
  let lo = 0
  let hi = 1
  u = clampedT
  for (let iter = 0; iter < 24; iter += 1) {
    const mid = 0.5 * (lo + hi)
    const val = cubicBezierSample(cx1, cx2, mid)
    if (Math.abs(val - clampedT) < 1e-7) {
      u = mid
      break
    }
    if (val < clampedT) {
      lo = mid
    } else {
      hi = mid
    }
    u = mid
  }

  return cubicBezierSample(y1, y2, u)
}

export function evaluateSpeedProfile(
  profile: SpeedProfileId,
  t: number,
  customBezier: readonly [number, number, number, number] = [0.25, 0.1, 0.25, 1]
): number {
  const u = clamp01(t)
  switch (profile) {
    case 'linear':
      return u
    case 'ease-in':
      return solveCubicBezierY(0.42, 0, 1, 1, u)
    case 'ease-out':
      return solveCubicBezierY(0, 0, 0.58, 1, u)
    case 'ease-in-out':
      return solveCubicBezierY(0.42, 0, 0.58, 1, u)
    case 'custom-bezier':
      return solveCubicBezierY(customBezier[0], customBezier[1], customBezier[2], customBezier[3], u)
    default:
      return u
  }
}

export function evaluateSpeedProfileSpeed(
  profile: SpeedProfileId,
  t: number,
  customBezier: readonly [number, number, number, number] = [0.25, 0.1, 0.25, 1]
): number {
  const eps = 1e-4
  const t0 = clamp01(t - eps)
  const t1 = clamp01(t + eps)
  if (t1 <= t0) return 1
  return (
    (evaluateSpeedProfile(profile, t1, customBezier) -
      evaluateSpeedProfile(profile, t0, customBezier)) /
    (t1 - t0)
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Exact M7 Danmaku Motion Evaluator (matches DanmakuLayer.vue / danmakuRenderer.ts)
// ─────────────────────────────────────────────────────────────────────────────

export function applyM7Easing(progress: number, easing: 'speedup' | 'speeddown'): number {
  const p = clamp01(progress)
  if (easing === 'speedup') {
    return p * p
  }
  const inv = 1 - p
  return 1 - inv * inv
}

export function evaluateDanmakuStateAt(item: DanmakuItem, timeMs: number): EvaluatedDanmakuState {
  const startTime = Number.isFinite(item.startTime) ? item.startTime : 0
  const duration = Number.isFinite(item.animation?.duration) ? Math.max(0, item.animation.duration) : 0
  const t = timeMs - startTime
  const visible = t >= 0 && t <= duration

  const delay = Number.isFinite(item.animation?.delay) ? Math.max(0, item.animation.delay) : 0
  const moveDuration = Number.isFinite(item.animation?.moveDuration)
    ? Math.max(0, item.animation.moveDuration)
    : 0
  const easing: 'speedup' | 'speeddown' =
    item.animation?.easing === 'speeddown' ? 'speeddown' : 'speedup'

  let rawProgress = 0
  if (t < delay) {
    rawProgress = 0
  } else if (moveDuration <= 0) {
    rawProgress = 1
  } else {
    rawProgress = clamp01((t - delay) / moveDuration)
  }

  const moveProgress = applyM7Easing(rawProgress, easing)
  const startX = Number.isFinite(item.transform?.start?.x) ? item.transform.start.x : 0
  const startY = Number.isFinite(item.transform?.start?.y) ? item.transform.start.y : 0
  const endX = Number.isFinite(item.transform?.end?.x) ? item.transform.end.x : startX
  const endY = Number.isFinite(item.transform?.end?.y) ? item.transform.end.y : startY

  const lifeProgress = duration > 0 ? clamp01(t / duration) : 1
  const opFrom = Number.isFinite(item.opacity?.from) ? item.opacity.from : 1
  const opTo = Number.isFinite(item.opacity?.to) ? item.opacity.to : 1

  return {
    visible,
    x: lerp(startX, endX, moveProgress),
    y: lerp(startY, endY, moveProgress),
    opacity: clamp01(lerp(opFrom, opTo, lifeProgress)),
    zRotate: Number.isFinite(item.transform?.zRotate) ? item.transform.zRotate : 0,
    yRotate: Number.isFinite(item.transform?.yRotate) ? item.transform.yRotate : 0,
    size: Number.isFinite(item.content?.size) ? item.content.size : 36,
    moveProgress,
    lifeProgress,
  }
}

export function getSelectionTimeBounds(
  danmakus: readonly DanmakuItem[]
): { startMs: number; endMs: number; durationMs: number } {
  if (!danmakus.length) {
    return { startMs: 0, endMs: 1000, durationMs: 1000 }
  }
  let minStart = Infinity
  let maxEnd = -Infinity
  for (const item of danmakus) {
    const start = Number.isFinite(item.startTime) ? item.startTime : 0
    const dur = Number.isFinite(item.animation?.duration) ? Math.max(1, item.animation.duration) : 1
    if (start < minStart) minStart = start
    if (start + dur > maxEnd) maxEnd = start + dur
  }
  if (!Number.isFinite(minStart) || !Number.isFinite(maxEnd)) {
    return { startMs: 0, endMs: 1000, durationMs: 1000 }
  }
  const safeStart = Math.max(0, Math.round(minStart))
  const safeEnd = Math.max(safeStart + 1, Math.round(maxEnd))
  return {
    startMs: safeStart,
    endMs: safeEnd,
    durationMs: safeEnd - safeStart,
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Tab 1: Cubic Bezier / Curve Path Baker
// ─────────────────────────────────────────────────────────────────────────────

export interface BezierArcLengthTable {
  segmentCount: number
  substepsPerSegment: number
  cumulativeLengths: Float64Array
  totalLength: number
}

export interface BezierSample {
  x: number
  y: number
  tx: number
  ty: number
  angleDeg: number
  segmentIndex: number
  u: number
}

export interface BezierPathBakeOptions {
  nodes: readonly BezierNode[]
  closed: boolean
  text: string
  font: string
  size: number
  stroke: boolean
  colorStart: string
  colorEnd: string
  colorSpace?: ColorInterpolationSpace
  startTime: number
  totalDuration: number
  segments: number
  speedProfile: SpeedProfileId
  customBezier?: readonly [number, number, number, number]
  seamOverlapMs: number
  opacityFrom: number
  opacityTo: number
  autoRotateTangent: boolean
  angleOffset: number
  yRotate?: number
  baseLayer: number
  maxLayers: number
  allowNegativeValues: boolean
}

export interface BezierPathBakeResult {
  danmakus: DanmakuItem[]
  totalArcLength: number
  warnings: string[]
}

export function evaluateCubicBezier(
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  p3: Point2D,
  u: number
): Point2D {
  const t = clamp01(u)
  const inv = 1 - t
  const inv2 = inv * inv
  const inv3 = inv2 * inv
  const t2 = t * t
  const t3 = t2 * t
  return {
    x: inv3 * p0.x + 3 * inv2 * t * p1.x + 3 * inv * t2 * p2.x + t3 * p3.x,
    y: inv3 * p0.y + 3 * inv2 * t * p1.y + 3 * inv * t2 * p2.y + t3 * p3.y,
  }
}

export function evaluateCubicBezierDerivative(
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  p3: Point2D,
  u: number
): Point2D {
  const t = clamp01(u)
  const inv = 1 - t
  return {
    x:
      3 * inv * inv * (p1.x - p0.x) +
      6 * inv * t * (p2.x - p1.x) +
      3 * t * t * (p3.x - p2.x),
    y:
      3 * inv * inv * (p1.y - p0.y) +
      6 * inv * t * (p2.y - p1.y) +
      3 * t * t * (p3.y - p2.y),
  }
}

export function fitCubicNodesFromPoints(
  points: readonly Point2D[],
  closed: boolean,
  smoothness = 1 / 6
): BezierNode[] {
  const count = points.length
  if (count === 0) return []
  if (count === 1) {
    const p = points[0]
    return [{ x: p.x, y: p.y, handleIn: { x: p.x, y: p.y }, handleOut: { x: p.x, y: p.y } }]
  }

  return points.map((p, i) => {
    const prev = closed
      ? points[(i - 1 + count) % count]
      : points[Math.max(0, i - 1)]
    const next = closed
      ? points[(i + 1) % count]
      : points[Math.min(count - 1, i + 1)]
    const dx = (next.x - prev.x) * smoothness
    const dy = (next.y - prev.y) * smoothness
    return {
      x: p.x,
      y: p.y,
      handleIn: { x: p.x - dx, y: p.y - dy },
      handleOut: { x: p.x + dx, y: p.y + dy },
    }
  })
}

export function createBezierPreset(
  preset: BezierPresetId,
  screenWidth: number,
  screenHeight: number
): { nodes: BezierNode[]; closed: boolean } {
  const w = Math.max(100, Number.isFinite(screenWidth) ? screenWidth : 800)
  const h = Math.max(100, Number.isFinite(screenHeight) ? screenHeight : 450)
  const cx = w * 0.5
  const cy = h * 0.5
  const r = Math.min(w, h) * 0.34

  if (preset === 'arc') {
    const p0: Point2D = { x: w * 0.12, y: h * 0.78 }
    const p1: Point2D = { x: w * 0.5, y: h * 0.16 }
    const p2: Point2D = { x: w * 0.88, y: h * 0.78 }
    return {
      closed: false,
      nodes: [
        {
          x: p0.x,
          y: p0.y,
          handleIn: { x: p0.x - w * 0.08, y: p0.y + h * 0.12 },
          handleOut: { x: w * 0.24, y: h * 0.24 },
        },
        {
          x: p1.x,
          y: p1.y,
          handleIn: { x: w * 0.34, y: h * 0.16 },
          handleOut: { x: w * 0.66, y: h * 0.16 },
        },
        {
          x: p2.x,
          y: p2.y,
          handleIn: { x: w * 0.76, y: h * 0.24 },
          handleOut: { x: p2.x + w * 0.08, y: p2.y + h * 0.12 },
        },
      ],
    }
  }

  if (preset === 's-curve') {
    return {
      closed: false,
      nodes: [
        {
          x: w * 0.1,
          y: h * 0.76,
          handleIn: { x: w * 0.04, y: h * 0.76 },
          handleOut: { x: w * 0.32, y: h * 0.76 },
        },
        {
          x: cx,
          y: cy,
          handleIn: { x: w * 0.34, y: h * 0.2 },
          handleOut: { x: w * 0.66, y: h * 0.8 },
        },
        {
          x: w * 0.9,
          y: h * 0.24,
          handleIn: { x: w * 0.68, y: h * 0.24 },
          handleOut: { x: w * 0.96, y: h * 0.24 },
        },
      ],
    }
  }

  if (preset === 'circle') {
    // Exact cubic Bezier circle approximation: kappa = 4*(sqrt(2)-1)/3
    const k = r * ((4 * (Math.SQRT2 - 1)) / 3)
    return {
      closed: true,
      nodes: [
        {
          x: cx,
          y: cy - r,
          handleIn: { x: cx - k, y: cy - r },
          handleOut: { x: cx + k, y: cy - r },
        },
        {
          x: cx + r,
          y: cy,
          handleIn: { x: cx + r, y: cy - k },
          handleOut: { x: cx + r, y: cy + k },
        },
        {
          x: cx,
          y: cy + r,
          handleIn: { x: cx + k, y: cy + r },
          handleOut: { x: cx - k, y: cy + r },
        },
        {
          x: cx - r,
          y: cy,
          handleIn: { x: cx - r, y: cy + k },
          handleOut: { x: cx - r, y: cy - k },
        },
      ],
    }
  }

  if (preset === 'spiral') {
    const turns = 2.25
    const sampleCount = 13
    const maxR = Math.min(w, h) * 0.4
    const minR = Math.min(w, h) * 0.04
    const pts: Point2D[] = []
    for (let i = 0; i < sampleCount; i += 1) {
      const t = i / (sampleCount - 1)
      const angle = -Math.PI / 2 + t * turns * Math.PI * 2
      const rad = lerp(minR, maxR, t)
      pts.push({
        x: cx + Math.cos(angle) * rad,
        y: cy + Math.sin(angle) * rad,
      })
    }
    return {
      closed: false,
      nodes: fitCubicNodesFromPoints(pts, false, 1 / 5.5),
    }
  }

  if (preset === 'heart') {
    const sampleCount = 12
    const scale = Math.min(w, h) * 0.021
    const pts: Point2D[] = []
    for (let i = 0; i < sampleCount; i += 1) {
      const theta = (i / sampleCount) * Math.PI * 2
      const hx = 16 * Math.pow(Math.sin(theta), 3)
      const hy = -(
        13 * Math.cos(theta) -
        5 * Math.cos(2 * theta) -
        2 * Math.cos(3 * theta) -
        Math.cos(4 * theta)
      )
      pts.push({
        x: cx + hx * scale,
        y: cy + hy * scale + scale * 1.6,
      })
    }
    return {
      closed: true,
      nodes: fitCubicNodesFromPoints(pts, true, 1 / 6),
    }
  }

  // lissajous (3:2 closed figure)
  const sampleCount = 16
  const rx = w * 0.36
  const ry = h * 0.36
  const pts: Point2D[] = []
  for (let i = 0; i < sampleCount; i += 1) {
    const theta = (i / sampleCount) * Math.PI * 2
    pts.push({
      x: cx + Math.sin(3 * theta + Math.PI / 2) * rx,
      y: cy + Math.sin(2 * theta) * ry,
    })
  }
  return {
    closed: true,
    nodes: fitCubicNodesFromPoints(pts, true, 1 / 6),
  }
}

function getBezierSegmentControlPoints(
  nodes: readonly BezierNode[],
  segmentIndex: number,
  closed: boolean
): [Point2D, Point2D, Point2D, Point2D] {
  const n = nodes.length
  const a = nodes[segmentIndex]
  const b = closed ? nodes[(segmentIndex + 1) % n] : nodes[segmentIndex + 1]
  return [
    { x: a.x, y: a.y },
    a.handleOut,
    b.handleIn,
    { x: b.x, y: b.y },
  ]
}

export function buildBezierArcLengthTable(
  nodes: readonly BezierNode[],
  closed: boolean,
  substepsPerSegment = 64
): BezierArcLengthTable {
  const n = nodes.length
  const segmentCount = n < 2 ? 0 : closed ? n : n - 1
  const substeps = Math.max(4, Math.round(substepsPerSegment))
  const totalEntries = segmentCount * substeps + 1
  const cumulativeLengths = new Float64Array(totalEntries)

  if (segmentCount === 0) {
    return {
      segmentCount: 0,
      substepsPerSegment: substeps,
      cumulativeLengths,
      totalLength: 0,
    }
  }

  let acc = 0
  let cursor = 0
  cumulativeLengths[0] = 0

  for (let seg = 0; seg < segmentCount; seg += 1) {
    const [p0, p1, p2, p3] = getBezierSegmentControlPoints(nodes, seg, closed)
    let prev = p0
    for (let step = 1; step <= substeps; step += 1) {
      const u = step / substeps
      const curr = evaluateCubicBezier(p0, p1, p2, p3, u)
      acc += Math.hypot(curr.x - prev.x, curr.y - prev.y)
      cursor += 1
      cumulativeLengths[cursor] = acc
      prev = curr
    }
  }

  return {
    segmentCount,
    substepsPerSegment: substeps,
    cumulativeLengths,
    totalLength: acc,
  }
}

export function sampleBezierByArcFraction(
  nodes: readonly BezierNode[],
  closed: boolean,
  table: BezierArcLengthTable,
  arcFraction: number
): BezierSample {
  if (nodes.length === 0) {
    return { x: 0, y: 0, tx: 1, ty: 0, angleDeg: 0, segmentIndex: 0, u: 0 }
  }
  if (table.segmentCount === 0 || nodes.length < 2) {
    return {
      x: nodes[0].x,
      y: nodes[0].y,
      tx: 1,
      ty: 0,
      angleDeg: 0,
      segmentIndex: 0,
      u: 0,
    }
  }

  const s = clamp01(arcFraction)
  const targetLen = s * table.totalLength
  const cum = table.cumulativeLengths
  const maxIndex = cum.length - 1

  let lo = 0
  let hi = maxIndex
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (cum[mid] < targetLen) {
      lo = mid + 1
    } else {
      hi = mid
    }
  }

  const idx1 = clamp(lo, 1, maxIndex)
  const idx0 = idx1 - 1
  const len0 = cum[idx0]
  const len1 = cum[idx1]
  const localFrac = len1 > len0 + 1e-12 ? clamp01((targetLen - len0) / (len1 - len0)) : 0
  const globalStep = idx0 + localFrac

  const sub = table.substepsPerSegment
  let segmentIndex = Math.floor(globalStep / sub)
  let u = (globalStep - segmentIndex * sub) / sub
  if (segmentIndex >= table.segmentCount) {
    segmentIndex = table.segmentCount - 1
    u = 1
  }

  const [p0, p1, p2, p3] = getBezierSegmentControlPoints(nodes, segmentIndex, closed)
  const pos = evaluateCubicBezier(p0, p1, p2, p3, u)
  let deriv = evaluateCubicBezierDerivative(p0, p1, p2, p3, u)

  // Handle degenerate zero-derivative endpoints gracefully
  if (Math.hypot(deriv.x, deriv.y) < 1e-6) {
    const eps = 1e-3
    const back = evaluateCubicBezier(p0, p1, p2, p3, Math.max(0, u - eps))
    const fwd = evaluateCubicBezier(p0, p1, p2, p3, Math.min(1, u + eps))
    deriv = { x: fwd.x - back.x, y: fwd.y - back.y }
  }

  const mag = Math.hypot(deriv.x, deriv.y)
  const tx = mag > 1e-9 ? deriv.x / mag : 1
  const ty = mag > 1e-9 ? deriv.y / mag : 0
  const angleDeg = normalizeAngle((Math.atan2(ty, tx) * 180) / Math.PI)

  return {
    x: pos.x,
    y: pos.y,
    tx,
    ty,
    angleDeg,
    segmentIndex,
    u,
  }
}

export function sampleBezierPolyline(
  nodes: readonly BezierNode[],
  closed: boolean,
  samplesPerSegment = 24
): Point2D[] {
  const n = nodes.length
  if (n === 0) return []
  if (n === 1) return [{ x: nodes[0].x, y: nodes[0].y }]
  const segCount = closed ? n : n - 1
  const steps = Math.max(4, Math.round(samplesPerSegment))
  const points: Point2D[] = []
  for (let seg = 0; seg < segCount; seg += 1) {
    const [p0, p1, p2, p3] = getBezierSegmentControlPoints(nodes, seg, closed)
    const startIdx = seg === 0 ? 0 : 1
    for (let i = startIdx; i <= steps; i += 1) {
      points.push(evaluateCubicBezier(p0, p1, p2, p3, i / steps))
    }
  }
  return points
}

export function bakeBezierPath(options: BezierPathBakeOptions): BezierPathBakeResult {
  const warnings: string[] = []
  if (options.nodes.length < 2) {
    return {
      danmakus: [],
      totalArcLength: 0,
      warnings: ['路径至少需要 2 个锚点'],
    }
  }

  const safeStartTime = Math.max(0, Math.round(Number.isFinite(options.startTime) ? options.startTime : 0))
  const safeTotalDuration = Math.max(
    1,
    Math.round(Number.isFinite(options.totalDuration) ? options.totalDuration : 2000)
  )
  const requestedSegments = Math.round(clamp(options.segments, 2, 200))
  const effectiveSegments = Math.max(1, Math.min(requestedSegments, safeTotalDuration))
  if (effectiveSegments < requestedSegments) {
    warnings.push(`总时长 ${safeTotalDuration}ms 过短，段数已自动调整为 ${effectiveSegments}`)
  }

  const safeOverlap = Math.max(0, Math.min(50, Math.round(Number.isFinite(options.seamOverlapMs) ? options.seamOverlapMs : 0)))
  const safeSize = clampDanmakuSize(options.size)
  const colorStart = normalizeColor(options.colorStart) || '#FFFFFF'
  const colorEnd = normalizeColor(options.colorEnd) || colorStart
  const colorSpace: ColorInterpolationSpace = options.colorSpace === 'rgb' ? 'rgb' : 'lab'
  const customBezier = options.customBezier ?? [0.25, 0.1, 0.25, 1]
  const safeText = options.text || '●'
  const safeFont = options.font?.trim() || 'Microsoft YaHei'
  const opFrom = clamp01(options.opacityFrom)
  const opTo = clamp01(options.opacityTo)
  const angleOffset = Number.isFinite(options.angleOffset) ? options.angleOffset : 0
  const yRotate = roundToInteger(normalizeAngle(options.yRotate ?? 0), false)

  const table = buildBezierArcLengthTable(options.nodes, options.closed, 64)

  // Compute strictly increasing integer timestamps for seamless chaining
  const times: number[] = new Array(effectiveSegments + 1)
  times[0] = safeStartTime
  for (let k = 1; k <= effectiveSegments; k += 1) {
    const raw = Math.round(safeStartTime + (k / effectiveSegments) * safeTotalDuration)
    times[k] = Math.max(times[k - 1] + 1, raw)
  }

  // Pre-evaluate integer waypoints so seg[k+1].start === seg[k].end identically
  const waypoints: Point2D[] = new Array(effectiveSegments + 1)
  const rawWaypoints: Point2D[] = new Array(effectiveSegments + 1)
  for (let k = 0; k <= effectiveSegments; k += 1) {
    const timeFrac = k / effectiveSegments
    const arcFrac = evaluateSpeedProfile(options.speedProfile, timeFrac, customBezier)
    const sample = sampleBezierByArcFraction(options.nodes, options.closed, table, arcFrac)
    rawWaypoints[k] = { x: sample.x, y: sample.y }
    waypoints[k] = {
      x: sanitizeCoordinate(sample.x, options.allowNegativeValues),
      y: sanitizeCoordinate(sample.y, options.allowNegativeValues),
    }
  }

  let minMoveDur = Infinity
  for (let k = 0; k < effectiveSegments; k += 1) {
    const moveDur = times[k + 1] - times[k]
    if (moveDur < minMoveDur) minMoveDur = moveDur
  }
  const layerStride =
    safeOverlap > 0 ? Math.max(2, Math.ceil((minMoveDur + safeOverlap) / Math.max(1, minMoveDur))) : 1

  const danmakus: DanmakuItem[] = new Array(effectiveSegments)
  for (let k = 0; k < effectiveSegments; k += 1) {
    const moveDuration = times[k + 1] - times[k]
    const duration = moveDuration + (k < effectiveSegments - 1 ? safeOverlap : 0)

    const t0 = k / effectiveSegments
    const t1 = (k + 1) / effectiveSegments
    const tMid = (k + 0.5) / effectiveSegments
    const arcMid = evaluateSpeedProfile(options.speedProfile, tMid, customBezier)
    const midSample = sampleBezierByArcFraction(options.nodes, options.closed, table, arcMid)

    let zRotate: number
    if (options.autoRotateTangent) {
      let tangentAngle = midSample.angleDeg
      const chordDx = rawWaypoints[k + 1].x - rawWaypoints[k].x
      const chordDy = rawWaypoints[k + 1].y - rawWaypoints[k].y
      if (table.totalLength < 1e-6 && Math.hypot(chordDx, chordDy) > 1e-6) {
        tangentAngle = normalizeAngle((Math.atan2(chordDy, chordDx) * 180) / Math.PI)
      }
      zRotate = roundToInteger(normalizeAngle(tangentAngle + angleOffset), false)
    } else {
      zRotate = roundToInteger(normalizeAngle(angleOffset), false)
    }

    let easing: 'speedup' | 'speeddown'
    if (options.speedProfile === 'ease-in') {
      easing = 'speedup'
    } else if (options.speedProfile === 'ease-out') {
      easing = 'speeddown'
    } else if (options.speedProfile === 'linear') {
      easing = k % 2 === 0 ? 'speedup' : 'speeddown'
    } else {
      const v0 = evaluateSpeedProfileSpeed(options.speedProfile, t0, customBezier)
      const v1 = evaluateSpeedProfileSpeed(options.speedProfile, t1, customBezier)
      easing = v1 > v0 + 1e-4 ? 'speedup' : 'speeddown'
    }

    const colorFrac = effectiveSegments > 1 ? k / (effectiveSegments - 1) : 0
    const color = interpolateColor(colorStart, colorEnd, colorFrac, colorSpace)
    const segOpFrom = roundOpacityValue(lerp(opFrom, opTo, t0))
    const segOpTo = roundOpacityValue(lerp(opFrom, opTo, t1))
    const layer = clampLayer(options.baseLayer + (k % layerStride), options.maxLayers)

    danmakus[k] = {
      id: '',
      layer,
      startTime: times[k],
      content: {
        text: safeText,
        font: safeFont,
        size: safeSize,
        color,
        stroke: Boolean(options.stroke),
      },
      transform: {
        start: { x: waypoints[k].x, y: waypoints[k].y },
        end: { x: waypoints[k + 1].x, y: waypoints[k + 1].y },
        zRotate,
        yRotate,
      },
      opacity: {
        from: segOpFrom,
        to: segOpTo,
      },
      animation: {
        duration: Math.max(1, duration),
        moveDuration,
        delay: 0,
        easing,
      },
    }
  }

  return {
    danmakus,
    totalArcLength: table.totalLength,
    warnings,
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Tab 2: Virtual 2D Camera & Procedural Shake Baker
// ─────────────────────────────────────────────────────────────────────────────

export type CameraShakeDecayMode = 'none' | 'exponential' | 'fade-in-out'

export interface CameraShakeBakeOptions {
  sources: readonly DanmakuItem[]
  screenWidth: number
  screenHeight: number
  timeSpanMode: 'selection' | 'custom'
  startMs: number
  endMs: number
  panStartX: number
  panStartY: number
  panEndX: number
  panEndY: number
  zoomStart: number
  zoomEnd: number
  rotStart: number
  rotEnd: number
  pivotX: number
  pivotY: number
  shakeAmpX: number
  shakeAmpY: number
  shakeRotDeg: number
  shakeFreqHz: number
  shakeDecay: CameraShakeDecayMode
  shakeSeed: number
  fps: number
  easing: SpeedProfileId
  seamOverlapMs?: number
  maxLayers: number
  allowNegativeValues: boolean
}

export interface CameraTransformSnapshot {
  panX: number
  panY: number
  zoom: number
  rotDeg: number
  shakeDx: number
  shakeDy: number
  shakeRotDeg: number
  totalPanX: number
  totalPanY: number
  totalRotDeg: number
  pivotX: number
  pivotY: number
}

export interface CameraShakeBakeResult {
  danmakus: DanmakuItem[]
  windowStartMs: number
  windowEndMs: number
  warnings: string[]
}

function mulberry32(seed: number): () => number {
  let a = (Math.trunc(seed * 1000003) ^ 0x6d2b79f5) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface ShakeOscillatorSpec {
  phasesX: [number, number, number]
  phasesY: [number, number, number]
  phasesR: [number, number, number]
}

function createShakeOscillator(seed: number): ShakeOscillatorSpec {
  const rng = mulberry32(Number.isFinite(seed) ? seed : 1)
  const phase = () => rng() * Math.PI * 2
  return {
    phasesX: [phase(), phase(), phase()],
    phasesY: [phase(), phase(), phase()],
    phasesR: [phase(), phase(), phase()],
  }
}

function evalHarmonicNoise(timeSec: number, freqHz: number, phases: readonly [number, number, number]): number {
  const w = Math.PI * 2 * Math.max(0.1, freqHz)
  const raw =
    Math.sin(w * timeSec + phases[0]) * 0.62 +
    Math.sin(w * 1.83 * timeSec + phases[1]) * 0.25 +
    Math.sin(w * 0.57 * timeSec + phases[2]) * 0.13
  return clamp(raw, -1, 1)
}

export function evaluateCameraShake(
  timeSec: number,
  progress: number,
  options: Pick<
    CameraShakeBakeOptions,
    'shakeAmpX' | 'shakeAmpY' | 'shakeRotDeg' | 'shakeFreqHz' | 'shakeDecay' | 'shakeSeed'
  >,
  oscillator?: ShakeOscillatorSpec
): { dx: number; dy: number; dRotDeg: number } {
  const ampX = Number.isFinite(options.shakeAmpX) ? Math.abs(options.shakeAmpX) : 0
  const ampY = Number.isFinite(options.shakeAmpY) ? Math.abs(options.shakeAmpY) : 0
  const ampR = Number.isFinite(options.shakeRotDeg) ? Math.abs(options.shakeRotDeg) : 0
  if (ampX === 0 && ampY === 0 && ampR === 0) {
    return { dx: 0, dy: 0, dRotDeg: 0 }
  }

  const u = clamp01(progress)
  let envelope = 1
  if (options.shakeDecay === 'exponential') {
    envelope = Math.exp(-3.5 * u)
  } else if (options.shakeDecay === 'fade-in-out') {
    envelope = Math.sin(Math.PI * u)
  }

  const osc = oscillator ?? createShakeOscillator(options.shakeSeed)
  const freq = Math.max(0.1, Number.isFinite(options.shakeFreqHz) ? options.shakeFreqHz : 12)
  const safeT = Math.max(0, Number.isFinite(timeSec) ? timeSec : 0)

  return {
    dx: evalHarmonicNoise(safeT, freq, osc.phasesX) * ampX * envelope,
    dy: evalHarmonicNoise(safeT, freq * 1.07, osc.phasesY) * ampY * envelope,
    dRotDeg: evalHarmonicNoise(safeT, freq * 0.91, osc.phasesR) * ampR * envelope,
  }
}

export function resolveCameraWindow(
  sources: readonly DanmakuItem[],
  timeSpanMode: 'selection' | 'custom',
  startMs: number,
  endMs: number
): { startMs: number; endMs: number } {
  if (timeSpanMode === 'selection') {
    const bounds = getSelectionTimeBounds(sources)
    return { startMs: bounds.startMs, endMs: bounds.endMs }
  }
  const s = Math.max(0, Math.round(Number.isFinite(startMs) ? startMs : 0))
  const e = Math.max(s + 1, Math.round(Number.isFinite(endMs) ? endMs : s + 1000))
  return { startMs: s, endMs: e }
}

export function evaluateCameraAt(
  timeMs: number,
  windowStartMs: number,
  windowEndMs: number,
  options: CameraShakeBakeOptions,
  oscillator?: ShakeOscillatorSpec
): CameraTransformSnapshot {
  const span = Math.max(1, windowEndMs - windowStartMs)
  const rawProgress = clamp01((timeMs - windowStartMs) / span)
  const eased = evaluateSpeedProfile(options.easing, rawProgress)

  const panX = lerp(options.panStartX, options.panEndX, eased)
  const panY = lerp(options.panStartY, options.panEndY, eased)
  const zoomStart = Math.max(0.05, Number.isFinite(options.zoomStart) ? options.zoomStart : 1)
  const zoomEnd = Math.max(0.05, Number.isFinite(options.zoomEnd) ? options.zoomEnd : 1)
  const zoom = lerp(zoomStart, zoomEnd, eased)
  const rotDeg = lerp(options.rotStart, options.rotEnd, eased)

  const inShakeWindow = timeMs >= windowStartMs && timeMs <= windowEndMs
  const shake = inShakeWindow
    ? evaluateCameraShake((timeMs - windowStartMs) / 1000, rawProgress, options, oscillator)
    : { dx: 0, dy: 0, dRotDeg: 0 }

  return {
    panX,
    panY,
    zoom,
    rotDeg,
    shakeDx: shake.dx,
    shakeDy: shake.dy,
    shakeRotDeg: shake.dRotDeg,
    totalPanX: panX + shake.dx,
    totalPanY: panY + shake.dy,
    totalRotDeg: rotDeg + shake.dRotDeg,
    pivotX: Number.isFinite(options.pivotX) ? options.pivotX : options.screenWidth * 0.5,
    pivotY: Number.isFinite(options.pivotY) ? options.pivotY : options.screenHeight * 0.5,
  }
}

export function transformPointByCamera(
  wx: number,
  wy: number,
  cam: CameraTransformSnapshot
): Point2D {
  const sx = (wx - cam.pivotX) * cam.zoom
  const sy = (wy - cam.pivotY) * cam.zoom
  const rad = (cam.totalRotDeg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  return {
    x: cam.pivotX + sx * cos - sy * sin + cam.totalPanX,
    y: cam.pivotY + sx * sin + sy * cos + cam.totalPanY,
  }
}

export function estimateCameraBakeCount(options: CameraShakeBakeOptions): number {
  if (!options.sources.length) return 0
  const { startMs: winStart, endMs: winEnd } = resolveCameraWindow(
    options.sources,
    options.timeSpanMode,
    options.startMs,
    options.endMs
  )
  const fps = clamp(options.fps, 1, 120)
  const stepMs = 1000 / fps
  let total = 0

  for (const item of options.sources) {
    const dStart = Math.max(0, Math.round(item.startTime))
    const dDur = Math.max(1, Math.round(item.animation.duration))
    const dEnd = dStart + dDur
    const ovStart = Math.max(dStart, winStart)
    const ovEnd = Math.min(dEnd, winEnd)

    if (ovEnd <= ovStart) {
      total += 1
      continue
    }
    if (ovStart > dStart) total += 1
    total += Math.max(1, Math.ceil((ovEnd - ovStart) / stepMs))
    if (dEnd > ovEnd) total += 1
  }

  return total
}

function buildPreservedSegment(
  source: DanmakuItem,
  segStart: number,
  segEnd: number,
  allowNegativeValues: boolean
): DanmakuItem {
  const st0 = evaluateDanmakuStateAt(source, segStart)
  const st1 = evaluateDanmakuStateAt(source, segEnd)
  const dur = Math.max(1, Math.round(segEnd - segStart))
  return {
    id: '',
    layer: source.layer,
    startTime: Math.max(0, Math.round(segStart)),
    content: { ...source.content },
    transform: {
      start: {
        x: sanitizeCoordinate(st0.x, allowNegativeValues),
        y: sanitizeCoordinate(st0.y, allowNegativeValues),
      },
      end: {
        x: sanitizeCoordinate(st1.x, allowNegativeValues),
        y: sanitizeCoordinate(st1.y, allowNegativeValues),
      },
      zRotate: roundToInteger(normalizeAngle(source.transform.zRotate), false),
      yRotate: roundToInteger(normalizeAngle(source.transform.yRotate), false),
    },
    opacity: {
      from: roundOpacityValue(st0.opacity),
      to: roundOpacityValue(st1.opacity),
    },
    animation: {
      duration: dur,
      moveDuration: dur,
      delay: 0,
      easing: source.animation.easing === 'speeddown' ? 'speeddown' : 'speedup',
    },
  }
}

export function bakeCameraShake(options: CameraShakeBakeOptions): CameraShakeBakeResult {
  const warnings: string[] = []
  if (!options.sources.length) {
    return {
      danmakus: [],
      windowStartMs: 0,
      windowEndMs: 0,
      warnings: ['请先在时间轴或编辑器中选中至少一条弹幕'],
    }
  }

  const { startMs: winStart, endMs: winEnd } = resolveCameraWindow(
    options.sources,
    options.timeSpanMode,
    options.startMs,
    options.endMs
  )
  const fps = clamp(options.fps, 1, 120)
  const stepMs = 1000 / fps
  const seamOverlap = Math.max(0, Math.min(50, Math.round(options.seamOverlapMs ?? 0)))
  const oscillator = createShakeOscillator(options.shakeSeed)

  const output: DanmakuItem[] = []
  let sizeClamped = false

  for (const source of options.sources) {
    const dStart = Math.max(0, Math.round(source.startTime))
    const dDur = Math.max(1, Math.round(source.animation.duration))
    const dEnd = dStart + dDur

    const ovStart = Math.max(dStart, winStart)
    const ovEnd = Math.min(dEnd, winEnd)

    if (ovEnd <= ovStart) {
      output.push({
        ...source,
        id: '',
        layer: clampLayer(source.layer, options.maxLayers),
        content: { ...source.content },
        transform: {
          ...source.transform,
          start: { ...source.transform.start },
          end: { ...source.transform.end },
        },
        opacity: { ...source.opacity },
        animation: { ...source.animation },
      })
      continue
    }

    if (ovStart > dStart) {
      const pre = buildPreservedSegment(source, dStart, ovStart, options.allowNegativeValues)
      pre.layer = clampLayer(source.layer, options.maxLayers)
      output.push(pre)
    }

    const rawSlices = Math.max(1, Math.ceil((ovEnd - ovStart) / stepMs))
    const sliceCount = Math.min(rawSlices, Math.max(1, ovEnd - ovStart))
    const uniqueTimes: number[] = [ovStart]
    for (let k = 1; k < sliceCount; k += 1) {
      const raw = Math.round(ovStart + (k / sliceCount) * (ovEnd - ovStart))
      if (raw > uniqueTimes[uniqueTimes.length - 1] && raw < ovEnd) {
        uniqueTimes.push(raw)
      }
    }
    if (ovEnd > uniqueTimes[uniqueTimes.length - 1]) {
      uniqueTimes.push(ovEnd)
    }
    if (uniqueTimes.length < 2) {
      uniqueTimes.push(uniqueTimes[0] + 1)
    }

    const samplePoints: Array<{ x: number; y: number; opacity: number }> = new Array(uniqueTimes.length)
    for (let k = 0; k < uniqueTimes.length; k += 1) {
      const tk = uniqueTimes[k]
      const srcState = evaluateDanmakuStateAt(source, tk)
      const cam = evaluateCameraAt(tk, winStart, winEnd, options, oscillator)
      const transformed = transformPointByCamera(srcState.x, srcState.y, cam)
      samplePoints[k] = {
        x: sanitizeCoordinate(transformed.x, options.allowNegativeValues),
        y: sanitizeCoordinate(transformed.y, options.allowNegativeValues),
        opacity: srcState.opacity,
      }
    }

    const actualSlices = uniqueTimes.length - 1
    for (let k = 0; k < actualSlices; k += 1) {
      const t0 = uniqueTimes[k]
      const t1 = uniqueTimes[k + 1]
      const moveDuration = Math.max(1, t1 - t0)
      const duration = moveDuration + (k < actualSlices - 1 ? seamOverlap : 0)
      const tMid = (t0 + t1) * 0.5
      const camMid = evaluateCameraAt(tMid, winStart, winEnd, options, oscillator)

      const rawScaledSize = source.content.size * camMid.zoom
      const clampedSize = clampDanmakuSize(rawScaledSize)
      if (Math.round(rawScaledSize) !== clampedSize) {
        sizeClamped = true
      }

      const zRotate = roundToInteger(
        normalizeAngle(source.transform.zRotate + camMid.totalRotDeg),
        false
      )
      const layerOffset = seamOverlap > 0 ? k % 2 : 0

      output.push({
        id: '',
        layer: clampLayer(source.layer + layerOffset, options.maxLayers),
        startTime: t0,
        content: {
          ...source.content,
          size: clampedSize,
        },
        transform: {
          start: { x: samplePoints[k].x, y: samplePoints[k].y },
          end: { x: samplePoints[k + 1].x, y: samplePoints[k + 1].y },
          zRotate,
          yRotate: roundToInteger(normalizeAngle(source.transform.yRotate), false),
        },
        opacity: {
          from: roundOpacityValue(samplePoints[k].opacity),
          to: roundOpacityValue(samplePoints[k + 1].opacity),
        },
        animation: {
          duration: Math.max(1, duration),
          moveDuration,
          delay: 0,
          easing: k % 2 === 0 ? 'speedup' : 'speeddown',
        },
      })
    }

    if (dEnd > ovEnd) {
      const post = buildPreservedSegment(source, ovEnd, dEnd, options.allowNegativeValues)
      post.layer = clampLayer(source.layer, options.maxLayers)
      output.push(post)
    }
  }

  if (sizeClamped) {
    warnings.push('部分缩放后的字号超出 M7 限制（10~127px），已自动钳位')
  }

  return {
    danmakus: output,
    windowStartMs: winStart,
    windowEndMs: winEnd,
    warnings,
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Tab 3: Dual-Layer Color Crossfade Baker
// ─────────────────────────────────────────────────────────────────────────────

export type ColorCrossfadeMode = 'two-color' | 'multi-stop'
export type ColorCrossfadeStrategy = 'cover' | 'crossfade'

export interface ColorCrossfadeBakeOptions {
  sources: readonly DanmakuItem[]
  mode: ColorCrossfadeMode
  strategy: ColorCrossfadeStrategy
  useSourceColorAsStart: boolean
  startColor: string
  targetColor: string
  colorStops: readonly string[]
  seamOverlapMs?: number
  maxLayers: number
  allowNegativeValues: boolean
}

export interface ColorCrossfadeBakeResult {
  danmakus: DanmakuItem[]
  warnings: string[]
}

export function bakeColorCrossfade(options: ColorCrossfadeBakeOptions): ColorCrossfadeBakeResult {
  const warnings: string[] = []
  if (!options.sources.length) {
    return { danmakus: [], warnings: ['请先选中至少一条弹幕'] }
  }

  const maxLayers = Math.max(2, Math.round(Number.isFinite(options.maxLayers) ? options.maxLayers : 100))
  const seamOverlap = Math.max(0, Math.min(30, Math.round(options.seamOverlapMs ?? 0)))

  const resolvedMultiStops = options.colorStops
    .map((c) => normalizeColor(c))
    .filter((c): c is string => Boolean(c))
  if (options.mode === 'multi-stop' && resolvedMultiStops.length < 2) {
    return { danmakus: [], warnings: ['多色渐变至少需要 2 个有效颜色停靠点'] }
  }

  const safeStartColor = normalizeColor(options.startColor) || '#FFFFFF'
  const safeTargetColor = normalizeColor(options.targetColor) || '#64B5F6'

  // Preserve relative layer ordering and guarantee each pair has overlay.layer = base.layer + 1
  const orderedSources = [...options.sources].sort((a, b) => a.layer - b.layer || a.startTime - b.startTime)
  const occupancy = new Map<number, Array<{ start: number; end: number }>>()

  const allocateAdjacentPair = (preferredBase: number, start: number, end: number): [number, number] => {
    const maxBase = Math.max(0, maxLayers - 2)
    let base = Math.max(0, Math.min(maxBase, Math.round(preferredBase)))
    while (base <= maxBase) {
      const b0 = occupancy.get(base)
      const b1 = occupancy.get(base + 1)
      const conflict0 = b0 ? b0.some((iv) => start < iv.end && iv.start < end) : false
      const conflict1 = b1 ? b1.some((iv) => start < iv.end && iv.start < end) : false
      if (!conflict0 && !conflict1) break
      base += 1
    }
    if (base > maxBase) {
      base = maxBase
    }
    const overlay = Math.min(maxLayers - 1, base + 1)
    const addInterval = (layer: number) => {
      let list = occupancy.get(layer)
      if (!list) {
        list = []
        occupancy.set(layer, list)
      }
      list.push({ start, end })
    }
    addInterval(base)
    addInterval(overlay)
    return [base, overlay]
  }

  const output: DanmakuItem[] = []

  for (const source of orderedSources) {
    const dStart = Math.max(0, Math.round(source.startTime))
    const dDur = Math.max(1, Math.round(source.animation.duration))
    const dEnd = dStart + dDur
    const srcColor = normalizeColor(source.content.color) || '#FFFFFF'

    if (options.mode === 'two-color') {
      const baseColor = options.useSourceColorAsStart ? srcColor : safeStartColor
      const overlayColor = safeTargetColor
      const [baseLayer, overlayLayer] = allocateAdjacentPair(source.layer, dStart, dEnd)

      const opFrom = roundOpacityValue(source.opacity.from)
      const opTo = roundOpacityValue(source.opacity.to)

      const baseItem: DanmakuItem = {
        id: '',
        layer: baseLayer,
        startTime: dStart,
        content: { ...source.content, color: baseColor },
        transform: {
          start: { ...source.transform.start },
          end: { ...source.transform.end },
          zRotate: roundToInteger(normalizeAngle(source.transform.zRotate), false),
          yRotate: roundToInteger(normalizeAngle(source.transform.yRotate), false),
        },
        opacity:
          options.strategy === 'crossfade'
            ? { from: opFrom, to: 0 }
            : { from: opFrom, to: opTo },
        animation: { ...source.animation },
      }

      const overlayItem: DanmakuItem = {
        id: '',
        layer: overlayLayer,
        startTime: dStart,
        content: { ...source.content, color: overlayColor },
        transform: {
          start: { ...source.transform.start },
          end: { ...source.transform.end },
          zRotate: roundToInteger(normalizeAngle(source.transform.zRotate), false),
          yRotate: roundToInteger(normalizeAngle(source.transform.yRotate), false),
        },
        opacity: { from: 0, to: opTo },
        animation: { ...source.animation },
      }

      output.push(baseItem, overlayItem)
      continue
    }

    // Multi-stop gradient mode: split selection lifetime into K-1 crossfaded segments
    const stops = resolvedMultiStops
    const segCount = Math.max(1, Math.min(stops.length - 1, dDur))
    const times: number[] = [dStart]
    for (let j = 1; j < segCount; j += 1) {
      const raw = Math.round(dStart + (j / segCount) * dDur)
      if (raw > times[times.length - 1] && raw < dEnd) {
        times.push(raw)
      }
    }
    if (dEnd > times[times.length - 1]) {
      times.push(dEnd)
    }
    const actualSegCount = Math.min(stops.length - 1, times.length - 1)

    for (let j = 0; j < actualSegCount; j += 1) {
      const t0 = times[j]
      const t1 = times[j + 1]
      const moveDuration = Math.max(1, t1 - t0)
      const duration = moveDuration + (j < actualSegCount - 1 ? seamOverlap : 0)

      const st0 = evaluateDanmakuStateAt(source, t0)
      const st1 = evaluateDanmakuStateAt(source, t1)
      const [baseLayer, overlayLayer] = allocateAdjacentPair(source.layer, t0, t0 + duration)

      const startPt = {
        x: sanitizeCoordinate(st0.x, options.allowNegativeValues),
        y: sanitizeCoordinate(st0.y, options.allowNegativeValues),
      }
      const endPt = {
        x: sanitizeCoordinate(st1.x, options.allowNegativeValues),
        y: sanitizeCoordinate(st1.y, options.allowNegativeValues),
      }

      const opFrom = roundOpacityValue(st0.opacity)
      const opTo = roundOpacityValue(st1.opacity)
      const segEasing = source.animation.easing === 'speeddown' ? 'speeddown' : 'speedup'

      const baseItem: DanmakuItem = {
        id: '',
        layer: baseLayer,
        startTime: t0,
        content: { ...source.content, color: stops[j] },
        transform: {
          start: { ...startPt },
          end: { ...endPt },
          zRotate: roundToInteger(normalizeAngle(source.transform.zRotate), false),
          yRotate: roundToInteger(normalizeAngle(source.transform.yRotate), false),
        },
        opacity:
          options.strategy === 'crossfade'
            ? { from: opFrom, to: 0 }
            : { from: opFrom, to: opTo },
        animation: {
          duration: Math.max(1, duration),
          moveDuration,
          delay: 0,
          easing: segEasing,
        },
      }

      const overlayItem: DanmakuItem = {
        id: '',
        layer: overlayLayer,
        startTime: t0,
        content: { ...source.content, color: stops[j + 1] },
        transform: {
          start: { ...startPt },
          end: { ...endPt },
          zRotate: roundToInteger(normalizeAngle(source.transform.zRotate), false),
          yRotate: roundToInteger(normalizeAngle(source.transform.yRotate), false),
        },
        opacity: { from: 0, to: opTo },
        animation: {
          duration: Math.max(1, duration),
          moveDuration,
          delay: 0,
          easing: segEasing,
        },
      }

      output.push(baseItem, overlayItem)
    }
  }

  return { danmakus: output, warnings }
}

// ─────────────────────────────────────────────────────────────────────────────
// Tab 4: Motion Trail Baker
// ─────────────────────────────────────────────────────────────────────────────

export type TrailDecayCurve = 'linear' | 'exponential' | 'ease-out'
export type TrailLayerPlacement = 'below' | 'above'

export interface MotionTrailBakeOptions {
  sources: readonly DanmakuItem[]
  trailCount: number
  delayStepMs: number
  decayCurve: TrailDecayCurve
  initialOpacityScale: number
  minOpacity?: number
  tintEnabled: boolean
  tintColor: string
  tintStrength: number
  sizeDeltaPerTrail: number
  layerPlacement: TrailLayerPlacement
  maxLayers: number
}

export interface MotionTrailBakeResult {
  trails: DanmakuItem[]
  updatedSources: Array<{ id: string; layer: number }>
  warnings: string[]
}

export function computeTrailDecayFactor(
  indexOneBased: number,
  totalCount: number,
  curve: TrailDecayCurve
): number {
  const n = Math.max(1, Math.round(totalCount))
  const k = clamp(indexOneBased, 1, n)
  const ratio = (k - 1) / n
  if (curve === 'linear') {
    return 1 - ratio
  }
  if (curve === 'exponential') {
    return Math.exp(-2.4 * ratio)
  }
  // ease-out: quick initial drop with soft lingering tail
  const inv = 1 - ratio
  return inv * inv
}

export function bakeMotionTrail(options: MotionTrailBakeOptions): MotionTrailBakeResult {
  const warnings: string[] = []
  if (!options.sources.length) {
    return { trails: [], updatedSources: [], warnings: ['请先选中至少一条弹幕'] }
  }

  const count = Math.round(clamp(options.trailCount, 1, 30))
  const delayStepMs = Math.max(0, Math.round(Number.isFinite(options.delayStepMs) ? options.delayStepMs : 40))
  const initScale = clamp(options.initialOpacityScale, 0.05, 1)
  const minOpacity = clamp(options.minOpacity ?? 0.04, 0, 1)
  const tintColor = normalizeColor(options.tintColor) || '#64B5F6'
  const tintStrength = clamp01(options.tintStrength)
  const sizeDelta = Number.isFinite(options.sizeDeltaPerTrail) ? options.sizeDeltaPerTrail : 0
  const maxLayers = Math.max(1, Math.round(Number.isFinite(options.maxLayers) ? options.maxLayers : 100))

  const trails: DanmakuItem[] = []
  const updatedSources: Array<{ id: string; layer: number }> = []
  let sizeClamped = false

  for (const source of options.sources) {
    const originalLayer = clampLayer(source.layer, maxLayers)
    let effectiveSourceLayer = originalLayer

    if (options.layerPlacement === 'below') {
      if (originalLayer < count) {
        effectiveSourceLayer = Math.min(maxLayers - 1, count)
        if (effectiveSourceLayer !== originalLayer && source.id) {
          updatedSources.push({ id: source.id, layer: effectiveSourceLayer })
        }
      }
    }

    for (let k = 1; k <= count; k += 1) {
      const decay = computeTrailDecayFactor(k, count, options.decayCurve)
      const opacityScale = clamp01(Math.max(minOpacity, initScale * decay))

      const rawSize = source.content.size + k * sizeDelta
      const trailSize = clampDanmakuSize(rawSize)
      if (Math.round(rawSize) !== trailSize) {
        sizeClamped = true
      }

      const color = options.tintEnabled
        ? interpolateColorLab(source.content.color, tintColor, (k / count) * tintStrength)
        : normalizeColor(source.content.color) || '#FFFFFF'

      const layer =
        options.layerPlacement === 'below'
          ? Math.max(0, effectiveSourceLayer - k)
          : Math.min(maxLayers - 1, originalLayer + k)

      trails.push({
        id: '',
        layer,
        startTime: Math.max(0, Math.round(source.startTime + k * delayStepMs)),
        content: {
          ...source.content,
          size: trailSize,
          color,
        },
        transform: {
          start: { ...source.transform.start },
          end: { ...source.transform.end },
          zRotate: roundToInteger(normalizeAngle(source.transform.zRotate), false),
          yRotate: roundToInteger(normalizeAngle(source.transform.yRotate), false),
        },
        opacity: {
          from: roundOpacityValue(source.opacity.from * opacityScale),
          to: roundOpacityValue(source.opacity.to * opacityScale),
        },
        animation: { ...source.animation },
      })
    }
  }

  if (sizeClamped) {
    warnings.push('部分残影字号超出 M7 限制（10~127px），已自动钳位')
  }

  return { trails, updatedSources, warnings }
}
