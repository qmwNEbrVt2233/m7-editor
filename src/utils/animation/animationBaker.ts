import type { DanmakuItem } from '../../core/danmaku/danmaku.ts'
import {
  normalizeAngle,
  normalizeColor,
  roundOpacityValue,
  roundToInteger,
} from '../common/validation.ts'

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

export interface SpeedCurveNode {
  x: number
  y: number
  handleIn: Point2D
  handleOut: Point2D
  broken?: boolean
}

export type SpeedCurvePresetId =
  | 'linear'
  | 'ease-in'
  | 'ease-out'
  | 'ease-in-out'
  | 'burst-hold'
  | 'bounce'
  | 'ping-pong'
  | 'steps'

export type PathBakeStyle = 'smooth' | 'step'
export type PathSamplingMetric = 'segments' | 'fps'
export type BatchPathMode = 'offset-start' | 'group-follow' | 'absolute'
export type BatchTimeSpanMode = 'selection' | 'per-item' | 'custom'

export type CameraPathPresetId =
  | 'cam-pan'
  | 'cam-zoom-in'
  | 'cam-zoom-out'
  | 'cam-impact'
  | 'cam-handheld'
  | 'cam-orbit'

export type UnifiedPathPresetId = BezierPresetId | CameraPathPresetId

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
// Multi-Segment Cubic Bezier Speed / Timing Curve
// ─────────────────────────────────────────────────────────────────────────────

function eval1DCubic(p0: number, p1: number, p2: number, p3: number, u: number): number {
  const inv = 1 - u
  const inv2 = inv * inv
  const u2 = u * u
  return inv2 * inv * p0 + 3 * inv2 * u * p1 + 3 * inv * u2 * p2 + u2 * u * p3
}

function eval1DCubicDeriv(p0: number, p1: number, p2: number, p3: number, u: number): number {
  const inv = 1 - u
  return (
    3 * inv * inv * (p1 - p0) +
    6 * inv * u * (p2 - p1) +
    3 * u * u * (p3 - p2)
  )
}

function solveMonotonicCubicX(
  x0: number,
  x1: number,
  x2: number,
  x3: number,
  targetX: number
): number {
  if (targetX <= x0) return 0
  if (targetX >= x3) return 1
  const span = x3 - x0
  if (span <= 1e-9) return 0

  let u = clamp01((targetX - x0) / span)
  for (let iter = 0; iter < 8; iter += 1) {
    const err = eval1DCubic(x0, x1, x2, x3, u) - targetX
    if (Math.abs(err) < 1e-7) return u
    const deriv = eval1DCubicDeriv(x0, x1, x2, x3, u)
    if (Math.abs(deriv) < 1e-6) break
    u = clamp01(u - err / deriv)
  }

  let lo = 0
  let hi = 1
  for (let iter = 0; iter < 28; iter += 1) {
    const mid = 0.5 * (lo + hi)
    const val = eval1DCubic(x0, x1, x2, x3, mid)
    if (Math.abs(val - targetX) < 1e-7) return mid
    if (val < targetX) lo = mid
    else hi = mid
  }
  return 0.5 * (lo + hi)
}

export function createSpeedCurvePreset(preset: SpeedCurvePresetId): SpeedCurveNode[] {
  switch (preset) {
    case 'ease-in':
      return [
        { x: 0, y: 0, handleIn: { x: 0, y: 0 }, handleOut: { x: 0.42, y: 0 } },
        { x: 1, y: 1, handleIn: { x: 1, y: 1 }, handleOut: { x: 1, y: 1 } },
      ]
    case 'ease-out':
      return [
        { x: 0, y: 0, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 } },
        { x: 1, y: 1, handleIn: { x: 0.58, y: 1 }, handleOut: { x: 1, y: 1 } },
      ]
    case 'ease-in-out':
      return [
        { x: 0, y: 0, handleIn: { x: 0, y: 0 }, handleOut: { x: 0.42, y: 0 } },
        { x: 1, y: 1, handleIn: { x: 0.58, y: 1 }, handleOut: { x: 1, y: 1 } },
      ]
    case 'burst-hold':
      return [
        { x: 0, y: 0, handleIn: { x: 0, y: 0 }, handleOut: { x: 0.08, y: 0.05 } },
        { x: 0.25, y: 0.5, handleIn: { x: 0.14, y: 0.5 }, handleOut: { x: 0.4, y: 0.5 }, broken: true },
        { x: 0.72, y: 0.5, handleIn: { x: 0.56, y: 0.5 }, handleOut: { x: 0.84, y: 0.5 }, broken: true },
        { x: 1, y: 1, handleIn: { x: 0.9, y: 0.95 }, handleOut: { x: 1, y: 1 } },
      ]
    case 'bounce':
      return [
        { x: 0, y: 0, handleIn: { x: 0, y: 0 }, handleOut: { x: 0.16, y: 0.02 } },
        { x: 0.55, y: 1.15, handleIn: { x: 0.36, y: 1.15 }, handleOut: { x: 0.65, y: 1.15 } },
        { x: 0.8, y: 0.94, handleIn: { x: 0.72, y: 0.94 }, handleOut: { x: 0.87, y: 0.94 } },
        { x: 1, y: 1, handleIn: { x: 0.94, y: 1 }, handleOut: { x: 1, y: 1 } },
      ]
    case 'ping-pong':
      return [
        { x: 0, y: 0, handleIn: { x: 0, y: 0 }, handleOut: { x: 0.2, y: 0 } },
        { x: 0.5, y: 1, handleIn: { x: 0.3, y: 1 }, handleOut: { x: 0.7, y: 1 } },
        { x: 1, y: 0, handleIn: { x: 0.8, y: 0 }, handleOut: { x: 1, y: 0 } },
      ]
    case 'steps':
      return [
        { x: 0, y: 0, handleIn: { x: 0, y: 0 }, handleOut: { x: 0.28, y: 0 }, broken: true },
        { x: 0.33, y: 0.34, handleIn: { x: 0.31, y: 0.34 }, handleOut: { x: 0.61, y: 0.34 }, broken: true },
        { x: 0.66, y: 0.67, handleIn: { x: 0.64, y: 0.67 }, handleOut: { x: 0.94, y: 0.67 }, broken: true },
        { x: 1, y: 1, handleIn: { x: 0.97, y: 1 }, handleOut: { x: 1, y: 1 } },
      ]
    case 'linear':
    default:
      return [
        { x: 0, y: 0, handleIn: { x: 0, y: 0 }, handleOut: { x: 0.33, y: 0.33 } },
        { x: 1, y: 1, handleIn: { x: 0.67, y: 0.67 }, handleOut: { x: 1, y: 1 } },
      ]
  }
}

export function convertLegacySpeedProfileToNodes(
  profile: SpeedProfileId,
  customBezier: readonly [number, number, number, number] = [0.25, 0.1, 0.25, 1]
): SpeedCurveNode[] {
  if (profile === 'custom-bezier') {
    const x1 = clamp(customBezier[0], 0, 1)
    const y1 = clamp(customBezier[1], -1, 2)
    const x2 = clamp(customBezier[2], 0, 1)
    const y2 = clamp(customBezier[3], -1, 2)
    return [
      { x: 0, y: 0, handleIn: { x: 0, y: 0 }, handleOut: { x: x1, y: y1 } },
      { x: 1, y: 1, handleIn: { x: x2, y: y2 }, handleOut: { x: 1, y: 1 } },
    ]
  }
  return createSpeedCurvePreset(profile)
}

export function normalizeSpeedCurveNodes(nodes: readonly SpeedCurveNode[]): SpeedCurveNode[] {
  if (!Array.isArray(nodes) || nodes.length < 2) {
    return createSpeedCurvePreset('linear')
  }

  const cloned = nodes
    .map((n) => ({
      x: clamp01(Number.isFinite(n.x) ? n.x : 0),
      y: clamp(Number.isFinite(n.y) ? n.y : 0, -1, 2),
      handleIn: {
        x: clamp01(Number.isFinite(n.handleIn?.x) ? n.handleIn.x : n.x),
        y: clamp(Number.isFinite(n.handleIn?.y) ? n.handleIn.y : n.y, -1.5, 2.5),
      },
      handleOut: {
        x: clamp01(Number.isFinite(n.handleOut?.x) ? n.handleOut.x : n.x),
        y: clamp(Number.isFinite(n.handleOut?.y) ? n.handleOut.y : n.y, -1.5, 2.5),
      },
      broken: Boolean(n.broken),
    }))
    .sort((a, b) => a.x - b.x)

  cloned[0].x = 0
  cloned[cloned.length - 1].x = 1

  const minGap = 1e-4
  for (let i = 1; i < cloned.length - 1; i += 1) {
    const minX = cloned[i - 1].x + minGap
    const maxX = 1 - (cloned.length - 1 - i) * minGap
    cloned[i].x = clamp(cloned[i].x, minX, Math.max(minX, maxX))
  }

  for (let i = 0; i < cloned.length; i += 1) {
    const curr = cloned[i]
    const prevX = i > 0 ? cloned[i - 1].x : 0
    const nextX = i < cloned.length - 1 ? cloned[i + 1].x : 1
    curr.handleIn.x = clamp(curr.handleIn.x, prevX, curr.x)
    curr.handleOut.x = clamp(curr.handleOut.x, curr.x, nextX)
  }

  return cloned
}

export function evaluateSpeedCurve(nodes: readonly SpeedCurveNode[], t: number): number {
  const safeNodes = normalizeSpeedCurveNodes(nodes)
  const clampedT = clamp01(t)
  if (clampedT <= 0) return safeNodes[0].y
  if (clampedT >= 1) return safeNodes[safeNodes.length - 1].y

  let seg = 0
  for (let i = 0; i < safeNodes.length - 1; i += 1) {
    if (clampedT <= safeNodes[i + 1].x || i === safeNodes.length - 2) {
      seg = i
      break
    }
  }

  const a = safeNodes[seg]
  const b = safeNodes[seg + 1]
  const x1 = clamp(a.handleOut.x, a.x, b.x)
  const x2 = clamp(b.handleIn.x, a.x, b.x)
  const u = solveMonotonicCubicX(a.x, x1, x2, b.x, clampedT)
  return eval1DCubic(a.y, a.handleOut.y, b.handleIn.y, b.y, u)
}

export function evaluateSpeedCurveDerivative(nodes: readonly SpeedCurveNode[], t: number): number {
  const eps = 1e-4
  const t0 = clamp01(t - eps)
  const t1 = clamp01(t + eps)
  if (t1 <= t0) return 0
  return (evaluateSpeedCurve(nodes, t1) - evaluateSpeedCurve(nodes, t0)) / (t1 - t0)
}

export function sampleSpeedCurvePolyline(
  nodes: readonly SpeedCurveNode[],
  samplesPerSegment = 24
): Point2D[] {
  const safeNodes = normalizeSpeedCurveNodes(nodes)
  const steps = Math.max(4, Math.round(samplesPerSegment))
  const points: Point2D[] = []
  for (let seg = 0; seg < safeNodes.length - 1; seg += 1) {
    const a = safeNodes[seg]
    const b = safeNodes[seg + 1]
    const p0: Point2D = { x: a.x, y: a.y }
    const p1: Point2D = { x: clamp(a.handleOut.x, a.x, b.x), y: a.handleOut.y }
    const p2: Point2D = { x: clamp(b.handleIn.x, a.x, b.x), y: b.handleIn.y }
    const p3: Point2D = { x: b.x, y: b.y }
    const startIdx = seg === 0 ? 0 : 1
    for (let i = startIdx; i <= steps; i += 1) {
      points.push(evaluateCubicBezier(p0, p1, p2, p3, i / steps))
    }
  }
  return points
}

export function splitSpeedCurveAt(
  nodes: readonly SpeedCurveNode[],
  t: number
): { nodes: SpeedCurveNode[]; insertedIndex: number } {
  const safeNodes = normalizeSpeedCurveNodes(nodes)
  const clampedT = clamp(t, 0.01, 0.99)

  let seg = 0
  for (let i = 0; i < safeNodes.length - 1; i += 1) {
    if (clampedT <= safeNodes[i + 1].x || i === safeNodes.length - 2) {
      seg = i
      break
    }
  }

  const a = safeNodes[seg]
  const b = safeNodes[seg + 1]
  if (clampedT - a.x < 0.008 || b.x - clampedT < 0.008) {
    return { nodes: safeNodes, insertedIndex: clampedT - a.x < b.x - clampedT ? seg : seg + 1 }
  }

  const p0: Point2D = { x: a.x, y: a.y }
  const p1: Point2D = { x: clamp(a.handleOut.x, a.x, b.x), y: a.handleOut.y }
  const p2: Point2D = { x: clamp(b.handleIn.x, a.x, b.x), y: b.handleIn.y }
  const p3: Point2D = { x: b.x, y: b.y }
  const u = solveMonotonicCubicX(p0.x, p1.x, p2.x, p3.x, clampedT)

  const lerpPt = (m: Point2D, n: Point2D): Point2D => ({
    x: lerp(m.x, n.x, u),
    y: lerp(m.y, n.y, u),
  })
  const q0 = lerpPt(p0, p1)
  const q1 = lerpPt(p1, p2)
  const q2 = lerpPt(p2, p3)
  const r0 = lerpPt(q0, q1)
  const r1 = lerpPt(q1, q2)
  const s = lerpPt(r0, r1)

  const next = safeNodes.map((n) => ({
    ...n,
    handleIn: { ...n.handleIn },
    handleOut: { ...n.handleOut },
  }))
  next[seg].handleOut = q0
  next[seg + 1].handleIn = q2
  const inserted: SpeedCurveNode = {
    x: s.x,
    y: s.y,
    handleIn: r0,
    handleOut: r1,
    broken: false,
  }
  next.splice(seg + 1, 0, inserted)
  return {
    nodes: normalizeSpeedCurveNodes(next),
    insertedIndex: seg + 1,
  }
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
  speedCurveNodes?: readonly SpeedCurveNode[]
  bakeStyle?: PathBakeStyle
  samplingMetric?: PathSamplingMetric
  fps?: number
  coalesceStaticFrames?: boolean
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
  arcFraction: number,
  allowOvershoot = false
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

  let effectiveFrac = Number.isFinite(arcFraction) ? arcFraction : 0
  let overshootLen = 0
  if (allowOvershoot) {
    if (closed) {
      effectiveFrac = effectiveFrac === 1 ? 1 : ((effectiveFrac % 1) + 1) % 1
    } else if (effectiveFrac < 0) {
      overshootLen = effectiveFrac * table.totalLength
      effectiveFrac = 0
    } else if (effectiveFrac > 1) {
      overshootLen = (effectiveFrac - 1) * table.totalLength
      effectiveFrac = 1
    }
  }

  const s = clamp01(effectiveFrac)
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
    x: pos.x + tx * overshootLen,
    y: pos.y + ty * overshootLen,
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

function resolveTimingNodes(
  speedCurveNodes?: readonly SpeedCurveNode[],
  speedProfile?: SpeedProfileId,
  customBezier?: readonly [number, number, number, number]
): SpeedCurveNode[] {
  if (speedCurveNodes && speedCurveNodes.length >= 2) {
    return normalizeSpeedCurveNodes(speedCurveNodes)
  }
  return convertLegacySpeedProfileToNodes(speedProfile ?? 'linear', customBezier)
}

function chooseM7EasingFromSpeedCurve(
  timingNodes: readonly SpeedCurveNode[],
  t0: number,
  t1: number,
  segmentIndex: number
): 'speedup' | 'speeddown' {
  const v0 = Math.abs(evaluateSpeedCurveDerivative(timingNodes, t0))
  const v1 = Math.abs(evaluateSpeedCurveDerivative(timingNodes, t1))
  if (v1 > v0 + 1e-3) return 'speedup'
  if (v0 > v1 + 1e-3) return 'speeddown'
  return segmentIndex % 2 === 0 ? 'speedup' : 'speeddown'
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
  const samplingMetric: PathSamplingMetric = options.samplingMetric === 'fps' ? 'fps' : 'segments'
  const requestedSegments =
    samplingMetric === 'fps'
      ? Math.max(1, Math.round(clamp(Math.ceil((safeTotalDuration / 1000) * clamp(options.fps ?? 20, 1, 120)), 1, 600)))
      : Math.round(clamp(options.segments, 2, 300))
  const effectiveSegments = Math.max(1, Math.min(requestedSegments, safeTotalDuration))
  if (effectiveSegments < requestedSegments) {
    warnings.push(`总时长 ${safeTotalDuration}ms 过短，段数已自动调整为 ${effectiveSegments}`)
  }

  const bakeStyle: PathBakeStyle = options.bakeStyle === 'step' ? 'step' : 'smooth'
  const coalesceStatic = Boolean(options.coalesceStaticFrames)
  const safeOverlap = Math.max(0, Math.min(50, Math.round(Number.isFinite(options.seamOverlapMs) ? options.seamOverlapMs : 0)))
  const safeSize = clampDanmakuSize(options.size)
  const colorStart = normalizeColor(options.colorStart) || '#FFFFFF'
  const colorEnd = normalizeColor(options.colorEnd) || colorStart
  const colorSpace: ColorInterpolationSpace = options.colorSpace === 'rgb' ? 'rgb' : 'lab'
  const customBezier = options.customBezier ?? [0.25, 0.1, 0.25, 1]
  const useCustomSpeedCurve = Boolean(options.speedCurveNodes && options.speedCurveNodes.length >= 2)
  const timingNodes = resolveTimingNodes(options.speedCurveNodes, options.speedProfile, customBezier)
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

  let minMoveDur = Infinity
  for (let k = 0; k < effectiveSegments; k += 1) {
    const moveDur = times[k + 1] - times[k]
    if (moveDur < minMoveDur) minMoveDur = moveDur
  }
  const layerStride =
    safeOverlap > 0 ? Math.max(2, Math.ceil((minMoveDur + safeOverlap) / Math.max(1, minMoveDur))) : 1

  if (bakeStyle === 'step') {
    const danmakus: DanmakuItem[] = []
    let prevKey = ''
    let prevItem: DanmakuItem | null = null

    for (let k = 0; k < effectiveSegments; k += 1) {
      const frameDur = times[k + 1] - times[k]
      const sampleFrac = effectiveSegments > 1 ? k / (effectiveSegments - 1) : 0
      const arcFrac = evaluateSpeedCurve(timingNodes, sampleFrac)
      const sample = sampleBezierByArcFraction(
        options.nodes,
        options.closed,
        table,
        arcFrac,
        useCustomSpeedCurve
      )
      const px = sanitizeCoordinate(sample.x, options.allowNegativeValues)
      const py = sanitizeCoordinate(sample.y, options.allowNegativeValues)
      const zRotate = options.autoRotateTangent
        ? roundToInteger(normalizeAngle(sample.angleDeg + angleOffset), false)
        : roundToInteger(normalizeAngle(angleOffset), false)
      const color = interpolateColor(colorStart, colorEnd, sampleFrac, colorSpace)
      const op = roundOpacityValue(lerp(opFrom, opTo, sampleFrac))
      const key = `${px}|${py}|${zRotate}|${safeSize}|${color}|${op}`

      if (coalesceStatic && prevItem && prevKey === key) {
        prevItem.animation.duration += frameDur
        continue
      }

      const layer = clampLayer(options.baseLayer + (danmakus.length % layerStride), options.maxLayers)
      const duration = frameDur + (k < effectiveSegments - 1 ? safeOverlap : 0)
      const item: DanmakuItem = {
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
          start: { x: px, y: py },
          end: { x: px, y: py },
          zRotate,
          yRotate,
        },
        opacity: {
          from: op,
          to: op,
        },
        animation: {
          duration: Math.max(1, duration),
          moveDuration: 0,
          delay: 0,
          easing: 'speedup',
        },
      }
      danmakus.push(item)
      prevItem = item
      prevKey = key
    }

    if (danmakus.length > 0 && safeOverlap > 0) {
      const last = danmakus[danmakus.length - 1]
      const expectedEnd = times[effectiveSegments]
      last.animation.duration = Math.max(1, expectedEnd - last.startTime)
    }

    return {
      danmakus,
      totalArcLength: table.totalLength,
      warnings,
    }
  }

  // Smooth mode: pre-evaluate integer waypoints so seg[k+1].start === seg[k].end identically
  const waypoints: Point2D[] = new Array(effectiveSegments + 1)
  const rawWaypoints: Point2D[] = new Array(effectiveSegments + 1)
  for (let k = 0; k <= effectiveSegments; k += 1) {
    const timeFrac = k / effectiveSegments
    const arcFrac = evaluateSpeedCurve(timingNodes, timeFrac)
    const sample = sampleBezierByArcFraction(
      options.nodes,
      options.closed,
      table,
      arcFrac,
      useCustomSpeedCurve
    )
    rawWaypoints[k] = { x: sample.x, y: sample.y }
    waypoints[k] = {
      x: sanitizeCoordinate(sample.x, options.allowNegativeValues),
      y: sanitizeCoordinate(sample.y, options.allowNegativeValues),
    }
  }

  const danmakus: DanmakuItem[] = new Array(effectiveSegments)
  for (let k = 0; k < effectiveSegments; k += 1) {
    const moveDuration = times[k + 1] - times[k]
    const duration = moveDuration + (k < effectiveSegments - 1 ? safeOverlap : 0)

    const t0 = k / effectiveSegments
    const t1 = (k + 1) / effectiveSegments
    const tMid = (k + 0.5) / effectiveSegments
    const arcMid = evaluateSpeedCurve(timingNodes, tMid)
    const midSample = sampleBezierByArcFraction(
      options.nodes,
      options.closed,
      table,
      arcMid,
      useCustomSpeedCurve
    )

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

    const easing = useCustomSpeedCurve
      ? chooseM7EasingFromSpeedCurve(timingNodes, t0, t1, k)
      : options.speedProfile === 'ease-in'
        ? 'speedup'
        : options.speedProfile === 'ease-out'
          ? 'speeddown'
          : options.speedProfile === 'linear'
            ? (k % 2 === 0 ? 'speedup' : 'speeddown')
            : chooseM7EasingFromSpeedCurve(timingNodes, t0, t1, k)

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
// Unified Batch Bezier Path + 2D Camera / Shake Baker (For Existing Danmakus)
// ─────────────────────────────────────────────────────────────────────────────

export interface CameraPathPresetConfig {
  nodes: BezierNode[]
  closed: boolean
  pathMode: BatchPathMode
  speedCurvePreset: SpeedCurvePresetId
  zoomStart: number
  zoomEnd: number
  rotStart: number
  rotEnd: number
  shakeAmpX: number
  shakeAmpY: number
  shakeRotDeg: number
  shakeFreqHz: number
  shakeDecay: CameraShakeDecayMode
}

export function createCameraPathPreset(
  preset: CameraPathPresetId,
  screenWidth: number,
  screenHeight: number
): CameraPathPresetConfig {
  const w = Math.max(100, Number.isFinite(screenWidth) ? screenWidth : 800)
  const h = Math.max(100, Number.isFinite(screenHeight) ? screenHeight : 450)
  const cx = Math.round(w * 0.5)
  const cy = Math.round(h * 0.5)

  const makeStaticOriginNodes = (): BezierNode[] => [
    { x: cx, y: cy, handleIn: { x: cx - 40, y: cy }, handleOut: { x: cx + 40, y: cy } },
    { x: cx, y: cy, handleIn: { x: cx - 40, y: cy }, handleOut: { x: cx + 40, y: cy } },
  ]

  switch (preset) {
    case 'cam-pan': {
      const dx = Math.round(w * 0.2)
      const dy = -Math.round(h * 0.14)
      return {
        nodes: [
          {
            x: cx,
            y: cy,
            handleIn: { x: cx - dx * 0.25, y: cy },
            handleOut: { x: cx + dx * 0.35, y: cy + dy * 0.05 },
          },
          {
            x: cx + dx,
            y: cy + dy,
            handleIn: { x: cx + dx * 0.65, y: cy + dy * 0.95 },
            handleOut: { x: cx + dx * 1.2, y: cy + dy },
          },
        ],
        closed: false,
        pathMode: 'offset-start',
        speedCurvePreset: 'ease-in-out',
        zoomStart: 1,
        zoomEnd: 1,
        rotStart: 0,
        rotEnd: 0,
        shakeAmpX: 0,
        shakeAmpY: 0,
        shakeRotDeg: 0,
        shakeFreqHz: 14,
        shakeDecay: 'exponential',
      }
    }
    case 'cam-zoom-in':
      return {
        nodes: makeStaticOriginNodes(),
        closed: false,
        pathMode: 'offset-start',
        speedCurvePreset: 'ease-out',
        zoomStart: 1.0,
        zoomEnd: 1.45,
        rotStart: 0,
        rotEnd: 4,
        shakeAmpX: 0,
        shakeAmpY: 0,
        shakeRotDeg: 0,
        shakeFreqHz: 14,
        shakeDecay: 'exponential',
      }
    case 'cam-zoom-out':
      return {
        nodes: makeStaticOriginNodes(),
        closed: false,
        pathMode: 'offset-start',
        speedCurvePreset: 'ease-out',
        zoomStart: 1.5,
        zoomEnd: 1.0,
        rotStart: -4,
        rotEnd: 0,
        shakeAmpX: 0,
        shakeAmpY: 0,
        shakeRotDeg: 0,
        shakeFreqHz: 14,
        shakeDecay: 'exponential',
      }
    case 'cam-impact':
      return {
        nodes: makeStaticOriginNodes(),
        closed: false,
        pathMode: 'offset-start',
        speedCurvePreset: 'ease-out',
        zoomStart: 1.18,
        zoomEnd: 1.0,
        rotStart: 0,
        rotEnd: 0,
        shakeAmpX: 24,
        shakeAmpY: 20,
        shakeRotDeg: 4.5,
        shakeFreqHz: 18,
        shakeDecay: 'exponential',
      }
    case 'cam-handheld': {
      const rx = Math.round(Math.min(w, h) * 0.045)
      const ry = Math.round(Math.min(w, h) * 0.03)
      const pts: Point2D[] = []
      const count = 8
      for (let i = 0; i < count; i += 1) {
        const theta = (i / count) * Math.PI * 2
        pts.push({
          x: cx + Math.sin(theta) * rx,
          y: cy + Math.sin(theta * 2) * ry,
        })
      }
      return {
        nodes: fitCubicNodesFromPoints(pts, true, 1 / 6),
        closed: true,
        pathMode: 'offset-start',
        speedCurvePreset: 'linear',
        zoomStart: 1.02,
        zoomEnd: 1.02,
        rotStart: 0,
        rotEnd: 0,
        shakeAmpX: 5,
        shakeAmpY: 4,
        shakeRotDeg: 0.8,
        shakeFreqHz: 4,
        shakeDecay: 'none',
      }
    }
    case 'cam-orbit': {
      const rad = Math.round(Math.min(w, h) * 0.14)
      const k = rad * ((4 * (Math.SQRT2 - 1)) / 3)
      const ocy = cy + rad
      return {
        nodes: [
          { x: cx, y: ocy - rad, handleIn: { x: cx - k, y: ocy - rad }, handleOut: { x: cx + k, y: ocy - rad } },
          { x: cx + rad, y: ocy, handleIn: { x: cx + rad, y: ocy - k }, handleOut: { x: cx + rad, y: ocy + k } },
          { x: cx, y: ocy + rad, handleIn: { x: cx + k, y: ocy + rad }, handleOut: { x: cx - k, y: ocy + rad } },
          { x: cx - rad, y: ocy, handleIn: { x: cx - rad, y: ocy + k }, handleOut: { x: cx - rad, y: ocy - k } },
        ],
        closed: true,
        pathMode: 'offset-start',
        speedCurvePreset: 'ease-in-out',
        zoomStart: 1.0,
        zoomEnd: 1.12,
        rotStart: -3,
        rotEnd: 3,
        shakeAmpX: 0,
        shakeAmpY: 0,
        shakeRotDeg: 0,
        shakeFreqHz: 14,
        shakeDecay: 'exponential',
      }
    }
  }
}

export interface BatchBezierPathBakeOptions {
  sources: readonly DanmakuItem[]
  nodes: readonly BezierNode[]
  closed: boolean
  pathMode: BatchPathMode
  timeSpanMode: BatchTimeSpanMode
  startMs: number
  endMs: number
  preserveOriginalMotion: boolean
  speedCurveNodes: readonly SpeedCurveNode[]
  bakeStyle: PathBakeStyle
  samplingMetric: PathSamplingMetric
  segments: number
  fps: number
  coalesceStaticFrames?: boolean
  seamOverlapMs: number
  autoRotateTangent: boolean
  angleOffset: number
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
  screenWidth: number
  screenHeight: number
  maxLayers: number
  allowNegativeValues: boolean
}

export interface BatchTransformEvaluation {
  x: number
  y: number
  size: number
  rawScaledSize: number
  zRotate: number
  yRotate: number
  opacity: number
  pathSample: BezierSample
  offsetX: number
  offsetY: number
  zoom: number
  totalRotDeg: number
  easedProgress: number
}

export interface BatchBezierPathBakeResult {
  danmakus: DanmakuItem[]
  windowStartMs: number
  windowEndMs: number
  totalArcLength: number
  warnings: string[]
}

export interface BatchPathEvalContext {
  table: BezierArcLengthTable
  timingNodes: SpeedCurveNode[]
  originPoint: Point2D
  groupCentroid: Point2D
  startTangentDeg: number
  oscillator: ShakeOscillatorSpec
}

export function computeSelectionCentroid(
  sources: readonly DanmakuItem[],
  refTimeMs?: number
): Point2D {
  if (!sources.length) return { x: 0, y: 0 }
  let sumX = 0
  let sumY = 0
  for (const item of sources) {
    if (refTimeMs !== undefined) {
      const st = evaluateDanmakuStateAt(item, refTimeMs)
      sumX += st.x
      sumY += st.y
    } else {
      sumX += Number.isFinite(item.transform?.start?.x) ? item.transform.start.x : 0
      sumY += Number.isFinite(item.transform?.start?.y) ? item.transform.start.y : 0
    }
  }
  return { x: sumX / sources.length, y: sumY / sources.length }
}

export function resolveBatchTimeWindow(
  sources: readonly DanmakuItem[],
  timeSpanMode: BatchTimeSpanMode,
  startMs: number,
  endMs: number
): { startMs: number; endMs: number } {
  if (timeSpanMode === 'custom') {
    const s = Math.max(0, Math.round(Number.isFinite(startMs) ? startMs : 0))
    const e = Math.max(s + 1, Math.round(Number.isFinite(endMs) ? endMs : s + 1000))
    return { startMs: s, endMs: e }
  }
  const bounds = getSelectionTimeBounds(sources)
  return { startMs: bounds.startMs, endMs: bounds.endMs }
}

export function createBatchPathEvalContext(
  options: BatchBezierPathBakeOptions,
  windowStartMs: number
): BatchPathEvalContext {
  const table = buildBezierArcLengthTable(options.nodes, options.closed, 64)
  const timingNodes = normalizeSpeedCurveNodes(options.speedCurveNodes)
  const originPoint: Point2D =
    options.nodes.length > 0 ? { x: options.nodes[0].x, y: options.nodes[0].y } : { x: 0, y: 0 }
  const groupCentroid = computeSelectionCentroid(options.sources, windowStartMs)
  const initialSample = sampleBezierByArcFraction(
    options.nodes,
    options.closed,
    table,
    evaluateSpeedCurve(timingNodes, 0),
    true
  )
  return {
    table,
    timingNodes,
    originPoint,
    groupCentroid,
    startTangentDeg: initialSample.angleDeg,
    oscillator: createShakeOscillator(options.shakeSeed),
  }
}

export function evaluateBatchTransformAt(
  source: DanmakuItem,
  timeMs: number,
  windowStartMs: number,
  windowEndMs: number,
  options: BatchBezierPathBakeOptions,
  context: BatchPathEvalContext,
  includeShake = true
): BatchTransformEvaluation {
  const span = Math.max(1, windowEndMs - windowStartMs)
  const rawProgress = clamp01((timeMs - windowStartMs) / span)
  const eased = evaluateSpeedCurve(context.timingNodes, rawProgress)
  const pathSample = sampleBezierByArcFraction(
    options.nodes,
    options.closed,
    context.table,
    eased,
    true
  )

  const srcState = evaluateDanmakuStateAt(source, timeMs)
  const zoomStart = Math.max(0.05, Number.isFinite(options.zoomStart) ? options.zoomStart : 1)
  const zoomEnd = Math.max(0.05, Number.isFinite(options.zoomEnd) ? options.zoomEnd : 1)
  const zoom = Math.max(0.05, lerp(zoomStart, zoomEnd, eased))
  const rotDeg = lerp(
    Number.isFinite(options.rotStart) ? options.rotStart : 0,
    Number.isFinite(options.rotEnd) ? options.rotEnd : 0,
    eased
  )

  const inShakeWindow = includeShake && timeMs >= windowStartMs && timeMs <= windowEndMs
  const shake = inShakeWindow
    ? evaluateCameraShake((timeMs - windowStartMs) / 1000, rawProgress, options, context.oscillator)
    : { dx: 0, dy: 0, dRotDeg: 0 }

  const pivotX = Number.isFinite(options.pivotX) ? options.pivotX : options.screenWidth * 0.5
  const pivotY = Number.isFinite(options.pivotY) ? options.pivotY : options.screenHeight * 0.5
  const totalCameraRot = rotDeg + shake.dRotDeg

  let outX: number
  let outY: number
  let offsetX = 0
  let offsetY = 0

  if (options.pathMode === 'absolute') {
    const sx = (pathSample.x - pivotX) * zoom
    const sy = (pathSample.y - pivotY) * zoom
    const rad = (totalCameraRot * Math.PI) / 180
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)
    outX = pivotX + sx * cos - sy * sin + shake.dx
    outY = pivotY + sx * sin + sy * cos + shake.dy
    offsetX = outX - srcState.x
    offsetY = outY - srcState.y
  } else {
    const baseX = options.preserveOriginalMotion ? srcState.x : source.transform.start.x
    const baseY = options.preserveOriginalMotion ? srcState.y : source.transform.start.y
    const refOrigin = options.pathMode === 'group-follow' ? context.groupCentroid : context.originPoint
    const pathDx = options.nodes.length >= 2 ? pathSample.x - refOrigin.x : 0
    const pathDy = options.nodes.length >= 2 ? pathSample.y - refOrigin.y : 0

    const sx = (baseX - pivotX) * zoom
    const sy = (baseY - pivotY) * zoom
    const rad = (totalCameraRot * Math.PI) / 180
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)
    outX = pivotX + sx * cos - sy * sin + pathDx + shake.dx
    outY = pivotY + sx * sin + sy * cos + pathDy + shake.dy
    offsetX = pathDx + shake.dx
    offsetY = pathDy + shake.dy
  }

  const angleOffset = Number.isFinite(options.angleOffset) ? options.angleOffset : 0
  let zRotate: number
  if (options.autoRotateTangent && options.nodes.length >= 2 && context.table.totalLength > 1e-6) {
    if (options.pathMode === 'absolute') {
      zRotate = normalizeAngle(pathSample.angleDeg + angleOffset + totalCameraRot)
    } else {
      zRotate = normalizeAngle(
        srcState.zRotate + (pathSample.angleDeg - context.startTangentDeg) + angleOffset + totalCameraRot
      )
    }
  } else {
    zRotate = normalizeAngle(srcState.zRotate + totalCameraRot)
  }

  const rawScaledSize = srcState.size * zoom
  const size = clampDanmakuSize(rawScaledSize)

  return {
    x: outX,
    y: outY,
    size,
    rawScaledSize,
    zRotate,
    yRotate: normalizeAngle(srcState.yRotate),
    opacity: srcState.opacity,
    pathSample,
    offsetX,
    offsetY,
    zoom,
    totalRotDeg: totalCameraRot,
    easedProgress: eased,
  }
}

function buildTimeGrid(startMs: number, endMs: number, metric: PathSamplingMetric, segments: number, fps: number): number[] {
  const span = Math.max(1, endMs - startMs)
  const rawCount =
    metric === 'fps'
      ? Math.max(1, Math.ceil((span / 1000) * clamp(fps, 1, 120)))
      : Math.round(clamp(segments, 1, 300))
  const count = Math.max(1, Math.min(rawCount, span))
  const times: number[] = [startMs]
  for (let k = 1; k < count; k += 1) {
    const raw = Math.round(startMs + (k / count) * span)
    if (raw > times[times.length - 1] && raw < endMs) {
      times.push(raw)
    }
  }
  if (endMs > times[times.length - 1]) {
    times.push(endMs)
  }
  if (times.length < 2) {
    times.push(times[0] + 1)
  }
  return times
}

function buildOutsideWindowSegment(
  source: DanmakuItem,
  segStart: number,
  segEnd: number,
  holdTimeMs: number,
  winStart: number,
  winEnd: number,
  options: BatchBezierPathBakeOptions,
  context: BatchPathEvalContext
): { item: DanmakuItem; sizeClamped: boolean } {
  const evHold0 = evaluateBatchTransformAt(
    source,
    holdTimeMs,
    winStart,
    winEnd,
    options,
    context,
    false
  )
  // Apply static transform at holdTimeMs to source's own motion over [segStart, segEnd]
  const src0 = evaluateDanmakuStateAt(source, segStart)
  const src1 = evaluateDanmakuStateAt(source, segEnd)
  const evalStaticPoint = (bx: number, by: number): Point2D => {
    const pivotX = Number.isFinite(options.pivotX) ? options.pivotX : options.screenWidth * 0.5
    const pivotY = Number.isFinite(options.pivotY) ? options.pivotY : options.screenHeight * 0.5
    const rad = (evHold0.totalRotDeg * Math.PI) / 180
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)
    if (options.pathMode === 'absolute') {
      return { x: evHold0.x, y: evHold0.y }
    }
    const refOrigin = options.pathMode === 'group-follow' ? context.groupCentroid : context.originPoint
    const pathDx = options.nodes.length >= 2 ? evHold0.pathSample.x - refOrigin.x : 0
    const pathDy = options.nodes.length >= 2 ? evHold0.pathSample.y - refOrigin.y : 0
    const sx = (bx - pivotX) * evHold0.zoom
    const sy = (by - pivotY) * evHold0.zoom
    return {
      x: pivotX + sx * cos - sy * sin + pathDx,
      y: pivotY + sx * sin + sy * cos + pathDy,
    }
  }

  const p0 = evalStaticPoint(
    options.preserveOriginalMotion ? src0.x : source.transform.start.x,
    options.preserveOriginalMotion ? src0.y : source.transform.start.y
  )
  const p1 = evalStaticPoint(
    options.preserveOriginalMotion ? src1.x : source.transform.start.x,
    options.preserveOriginalMotion ? src1.y : source.transform.start.y
  )
  const dur = Math.max(1, Math.round(segEnd - segStart))
  const sizeClamped = Math.round(evHold0.rawScaledSize) !== evHold0.size

  return {
    sizeClamped,
    item: {
      id: '',
      layer: clampLayer(source.layer, options.maxLayers),
      startTime: Math.max(0, Math.round(segStart)),
      content: {
        ...source.content,
        size: evHold0.size,
      },
      transform: {
        start: {
          x: sanitizeCoordinate(p0.x, options.allowNegativeValues),
          y: sanitizeCoordinate(p0.y, options.allowNegativeValues),
        },
        end: {
          x: sanitizeCoordinate(p1.x, options.allowNegativeValues),
          y: sanitizeCoordinate(p1.y, options.allowNegativeValues),
        },
        zRotate: roundToInteger(normalizeAngle(evHold0.zRotate), false),
        yRotate: roundToInteger(normalizeAngle(source.transform.yRotate), false),
      },
      opacity: {
        from: roundOpacityValue(src0.opacity),
        to: roundOpacityValue(src1.opacity),
      },
      animation: {
        duration: dur,
        moveDuration: p0.x === p1.x && p0.y === p1.y ? 0 : dur,
        delay: 0,
        easing: source.animation.easing === 'speeddown' ? 'speeddown' : 'speedup',
      },
    },
  }
}

export function estimateBatchBezierPathCount(options: BatchBezierPathBakeOptions): number {
  if (!options.sources.length) return 0
  if (options.timeSpanMode === 'per-item') {
    let total = 0
    for (const item of options.sources) {
      const dStart = Math.max(0, Math.round(item.startTime))
      const dDur = Math.max(1, Math.round(item.animation.duration))
      const grid = buildTimeGrid(dStart, dStart + dDur, options.samplingMetric, options.segments, options.fps)
      total += grid.length - 1
    }
    return total
  }

  const { startMs: winStart, endMs: winEnd } = resolveBatchTimeWindow(
    options.sources,
    options.timeSpanMode,
    options.startMs,
    options.endMs
  )
  const globalGrid = buildTimeGrid(winStart, winEnd, options.samplingMetric, options.segments, options.fps)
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
    let interior = 0
    for (let i = 0; i < globalGrid.length; i += 1) {
      const t = globalGrid[i]
      if (t > ovStart && t < ovEnd) interior += 1
    }
    total += interior + 1
    if (dEnd > ovEnd) total += 1
  }
  return total
}

export function bakeBatchBezierPath(options: BatchBezierPathBakeOptions): BatchBezierPathBakeResult {
  const warnings: string[] = []
  if (!options.sources.length) {
    return {
      danmakus: [],
      windowStartMs: 0,
      windowEndMs: 0,
      totalArcLength: 0,
      warnings: ['请先在时间轴或编辑器中选中至少一条弹幕'],
    }
  }

  const { startMs: winStart, endMs: winEnd } = resolveBatchTimeWindow(
    options.sources,
    options.timeSpanMode,
    options.startMs,
    options.endMs
  )
  const context = createBatchPathEvalContext(options, winStart)
  const seamOverlap = Math.max(0, Math.min(50, Math.round(options.seamOverlapMs ?? 0)))
  const bakeStyle: PathBakeStyle = options.bakeStyle === 'step' ? 'step' : 'smooth'
  const coalesceStatic = Boolean(options.coalesceStaticFrames)
  const globalGrid =
    options.timeSpanMode === 'per-item'
      ? null
      : buildTimeGrid(winStart, winEnd, options.samplingMetric, options.segments, options.fps)

  const output: DanmakuItem[] = []
  let sizeClamped = false

  for (const source of options.sources) {
    const dStart = Math.max(0, Math.round(source.startTime))
    const dDur = Math.max(1, Math.round(source.animation.duration))
    const dEnd = dStart + dDur

    const itemWinStart = options.timeSpanMode === 'per-item' ? dStart : winStart
    const itemWinEnd = options.timeSpanMode === 'per-item' ? dEnd : winEnd
    const ovStart = Math.max(dStart, itemWinStart)
    const ovEnd = Math.min(dEnd, itemWinEnd)

    if (ovEnd <= ovStart) {
      const holdTime = dEnd <= itemWinStart ? itemWinStart : itemWinEnd
      const preserved = buildOutsideWindowSegment(
        source,
        dStart,
        dEnd,
        holdTime,
        itemWinStart,
        itemWinEnd,
        options,
        context
      )
      if (preserved.sizeClamped) sizeClamped = true
      output.push(preserved.item)
      continue
    }

    if (ovStart > dStart) {
      const pre = buildOutsideWindowSegment(
        source,
        dStart,
        ovStart,
        itemWinStart,
        itemWinStart,
        itemWinEnd,
        options,
        context
      )
      if (pre.sizeClamped) sizeClamped = true
      output.push(pre.item)
    }

    let uniqueTimes: number[]
    if (globalGrid) {
      uniqueTimes = [ovStart]
      for (let i = 0; i < globalGrid.length; i += 1) {
        const gt = globalGrid[i]
        if (gt > ovStart && gt < ovEnd) {
          uniqueTimes.push(gt)
        }
      }
      if (ovEnd > uniqueTimes[uniqueTimes.length - 1]) {
        uniqueTimes.push(ovEnd)
      }
      if (uniqueTimes.length < 2) {
        uniqueTimes.push(uniqueTimes[0] + 1)
      }
    } else {
      uniqueTimes = buildTimeGrid(ovStart, ovEnd, options.samplingMetric, options.segments, options.fps)
    }

    const actualSlices = uniqueTimes.length - 1

    if (bakeStyle === 'step') {
      const itemSlices: DanmakuItem[] = []
      let prevKey = ''
      let prevItem: DanmakuItem | null = null

      for (let k = 0; k < actualSlices; k += 1) {
        const t0 = uniqueTimes[k]
        const t1 = uniqueTimes[k + 1]
        const frameDur = Math.max(1, t1 - t0)
        const sampleTime =
          actualSlices > 1
            ? ovStart + (k / (actualSlices - 1)) * (ovEnd - ovStart)
            : (ovStart + ovEnd) * 0.5
        const ev = evaluateBatchTransformAt(source, sampleTime, itemWinStart, itemWinEnd, options, context, true)
        if (Math.round(ev.rawScaledSize) !== ev.size) {
          sizeClamped = true
        }
        const px = sanitizeCoordinate(ev.x, options.allowNegativeValues)
        const py = sanitizeCoordinate(ev.y, options.allowNegativeValues)
        const zRot = roundToInteger(normalizeAngle(ev.zRotate), false)
        const op = roundOpacityValue(ev.opacity)
        const key = `${px}|${py}|${ev.size}|${zRot}|${op}`

        if (coalesceStatic && prevItem && prevKey === key) {
          prevItem.animation.duration += frameDur
          continue
        }

        const layerOffset = seamOverlap > 0 ? itemSlices.length % 2 : 0
        const duration = frameDur + (k < actualSlices - 1 ? seamOverlap : 0)
        const slice: DanmakuItem = {
          id: '',
          layer: clampLayer(source.layer + layerOffset, options.maxLayers),
          startTime: t0,
          content: {
            ...source.content,
            size: ev.size,
          },
          transform: {
            start: { x: px, y: py },
            end: { x: px, y: py },
            zRotate: zRot,
            yRotate: roundToInteger(normalizeAngle(source.transform.yRotate), false),
          },
          opacity: {
            from: op,
            to: op,
          },
          animation: {
            duration: Math.max(1, duration),
            moveDuration: 0,
            delay: 0,
            easing: 'speedup',
          },
        }
        itemSlices.push(slice)
        prevItem = slice
        prevKey = key
      }

      if (itemSlices.length > 0 && seamOverlap > 0) {
        const last = itemSlices[itemSlices.length - 1]
        last.animation.duration = Math.max(1, ovEnd - last.startTime)
      }
      output.push(...itemSlices)
    } else {
      const samplePoints: Array<{ x: number; y: number; opacity: number }> = new Array(uniqueTimes.length)
      for (let k = 0; k < uniqueTimes.length; k += 1) {
        const ev = evaluateBatchTransformAt(source, uniqueTimes[k], itemWinStart, itemWinEnd, options, context, true)
        samplePoints[k] = {
          x: sanitizeCoordinate(ev.x, options.allowNegativeValues),
          y: sanitizeCoordinate(ev.y, options.allowNegativeValues),
          opacity: ev.opacity,
        }
      }

      const winSpan = Math.max(1, itemWinEnd - itemWinStart)
      for (let k = 0; k < actualSlices; k += 1) {
        const t0 = uniqueTimes[k]
        const t1 = uniqueTimes[k + 1]
        const moveDuration = Math.max(1, t1 - t0)
        const duration = moveDuration + (k < actualSlices - 1 ? seamOverlap : 0)
        const tMid = (t0 + t1) * 0.5
        const evMid = evaluateBatchTransformAt(source, tMid, itemWinStart, itemWinEnd, options, context, true)

        if (Math.round(evMid.rawScaledSize) !== evMid.size) {
          sizeClamped = true
        }

        const p0Frac = clamp01((t0 - itemWinStart) / winSpan)
        const p1Frac = clamp01((t1 - itemWinStart) / winSpan)
        const easing = chooseM7EasingFromSpeedCurve(context.timingNodes, p0Frac, p1Frac, k)
        const layerOffset = seamOverlap > 0 ? k % 2 : 0

        output.push({
          id: '',
          layer: clampLayer(source.layer + layerOffset, options.maxLayers),
          startTime: t0,
          content: {
            ...source.content,
            size: evMid.size,
          },
          transform: {
            start: { x: samplePoints[k].x, y: samplePoints[k].y },
            end: { x: samplePoints[k + 1].x, y: samplePoints[k + 1].y },
            zRotate: roundToInteger(normalizeAngle(evMid.zRotate), false),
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
            easing,
          },
        })
      }
    }

    if (dEnd > ovEnd) {
      const post = buildOutsideWindowSegment(
        source,
        ovEnd,
        dEnd,
        itemWinEnd,
        itemWinStart,
        itemWinEnd,
        options,
        context
      )
      if (post.sizeClamped) sizeClamped = true
      output.push(post.item)
    }
  }

  if (sizeClamped) {
    warnings.push('部分缩放后的字号超出 M7 限制（10~127px），已自动钳位')
  }

  return {
    danmakus: output,
    windowStartMs: winStart,
    windowEndMs: winEnd,
    totalArcLength: context.table.totalLength,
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
