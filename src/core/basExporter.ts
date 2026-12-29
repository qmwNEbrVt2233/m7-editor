import type { DanmakuItem } from './danmaku'

/**
 * M7 → Bilibili BAS v2 Export Bridge
 *
 * 严格遵循 B 站 BAS v2 词法、文法与渲染器编译规范：
 * 1. 仅使用 `[a-zA-Z_][a-zA-Z0-9_]*` 标识符、单行 `//` 注释、双引号字符串与合法转义
 * 2. 所有 `def` 声明严格位于所有 `set` 语句之前
 * 3. 每条 `set` 显式携带时长；缓动字符串严格不含空格
 * 4. 严禁嵌套 `{ ... }` 与 `then`；正交通道拆分（`transform` 与 `alpha` 各自独占顶层 `then` 链）
 * 5. `anchorX/Y` 与 `alpha` 为无单位小数；`strokeColor` 纯黑自动写为 `0x000001`
 * 6. 精确匹配 M7 二次缓动（`speedup` / `speeddown` 及其截断曲线）、3D 旋转顺序、层级与生命周期
 */

export type BasCoordinateMode = 'percent' | 'pixel'
export type BasTimeOriginMode = 'relative' | 'absolute'
export type BasExportFormat = 'bas' | 'xml'

export interface BasExportOptions {
  screenWidth?: number
  screenHeight?: number
  coordinateMode?: BasCoordinateMode
  timeOrigin?: BasTimeOriginMode
  format?: BasExportFormat
  mergeChains?: boolean
  seamToleranceMs?: number
  positionTolerancePx?: number
  includeComments?: boolean
  splitScenes?: boolean
  sceneGapThresholdMs?: number
  maxSceneBytes?: number
  /** Optional Unix timestamp (seconds) for deterministic XML sendTime generation */
  sendTimeBaseSec?: number
}

export interface BasDiagnostic {
  level: 'warn' | 'info'
  message: string
  danmakuIds?: string[]
}

export interface BasSceneChunk {
  index: number
  baseTimeMs: number
  durationMs: number
  sourceCount: number
  basObjectCount: number
  mergedChainCount: number
  script: string
  byteSize: number
}

export interface BasExportStats {
  sourceCount: number
  exportedSourceCount: number
  skippedCount: number
  basObjectCount: number
  mergedChainCount: number
  reductionPercent: number
  baseTimeMs: number
  totalDurationMs: number
  scriptByteSize: number
  sceneCount: number
}

export interface BasExportResult {
  output: string
  basScript: string
  scenes: BasSceneChunk[]
  stats: BasExportStats
  diagnostics: BasDiagnostic[]
}

export interface CubicBezierSpec {
  x1: number
  y1: number
  x2: number
  y2: number
  css: string
}

export interface BasEulerRotation {
  rotateX: number
  rotateY: number
  rotateZ: number
  decomposed: boolean
}

const DEFAULT_SCREEN_WIDTH = 800
const DEFAULT_SCREEN_HEIGHT = 450
const DEFAULT_FONT = 'Microsoft YaHei'
const DEFAULT_COLOR_HEX = '0xffffff'
const BLACK_STROKE_HEX = '0x000001'
const DEFAULT_SEAM_TOLERANCE_MS = 50
const DEFAULT_POSITION_TOLERANCE_PX = 2
const DEFAULT_SCENE_GAP_THRESHOLD_MS = 3000
const DEFAULT_MAX_SCENE_BYTES = 65536
const LARGE_SCRIPT_WARN_BYTES = 50 * 1024
const LARGE_OBJECT_COUNT_WARN = 200
const MAX_CHAIN_ROTATION_STEP_DEG = 30
const EPSILON = 1e-6

const NAMED_COLORS_HEX: Readonly<Record<string, string>> = {
  white: 'ffffff',
  black: '000000',
  red: 'ff0000',
  lime: '00ff00',
  green: '008000',
  blue: '0000ff',
  yellow: 'ffff00',
  cyan: '00ffff',
  aqua: '00ffff',
  magenta: 'ff00ff',
  fuchsia: 'ff00ff',
}

interface NormalizedSegment {
  id: string
  originalIndex: number
  layer: number
  startTime: number
  duration: number
  endTime: number
  delay: number
  moveDuration: number
  easing: 'speedup' | 'speeddown'
  text: string
  font: string
  fontSanitized: boolean
  size: number
  colorHex: string
  stroke: boolean
  startX: number
  startY: number
  endX: number
  endY: number
  zRotate: number
  yRotate: number
  euler: BasEulerRotation
  opacityFrom: number
  opacityTo: number
  appearanceKey: string
}

interface MergedChain {
  segments: NormalizedSegment[]
  firstStartTime: number
  firstLayer: number
  firstOriginalIndex: number
  lastEndTime: number
  zIndex: number
}

interface TransformAttrs {
  x?: number
  y?: number
  rotateX?: number
  rotateY?: number
  rotateZ?: number
}

interface TransformStep {
  kind: 'wait' | 'set'
  durationMs: number
  attrs?: TransformAttrs
  easingCss?: string
}

interface AlphaStep {
  kind: 'wait' | 'set'
  durationMs: number
  alpha?: number
}

interface BuiltBasObject {
  varName: string
  chain: MergedChain
  defCode: string
  setCodes: string[]
  relEndMs: number
}

function finiteOr(value: unknown, fallback: number): number {
  const numeric = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(numeric) ? numeric : fallback
}

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0
  if (value >= 1) return 1
  return value
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  if (value < min) return min
  if (value > max) return max
  return value
}

/**
 * 规范化无科学计数法、无 `-0`、无末尾小数点的 BAS 数值字面量
 */
export function formatBasNumber(value: number, decimals = 4): string {
  if (!Number.isFinite(value)) return '0'
  const factor = Math.pow(10, decimals)
  const rounded = Math.round(value * factor) / factor
  if (Object.is(rounded, -0) || Math.abs(rounded) < Math.pow(10, -(decimals + 1))) {
    return '0'
  }
  const fixed = rounded.toFixed(decimals)
  if (!fixed.includes('.')) {
    return fixed
  }
  const trimmed = fixed.replace(/\.?0+$/, '')
  return trimmed === '-0' || trimmed === '' ? '0' : trimmed
}

/**
 * 将毫秒转为合法 BAS 时间字面量（严格非负，无科学计数法，无末尾小数点）
 */
export function formatBasTime(ms: number): string {
  const safeMs = Math.max(0, Math.round(finiteOr(ms, 0)))
  if (safeMs === 0) {
    return '0s'
  }
  if (safeMs % 1000 === 0) {
    return `${safeMs / 1000}s`
  }
  if (safeMs >= 1000 && safeMs % 100 === 0) {
    return `${formatBasNumber(safeMs / 1000, 3)}s`
  }
  return `${safeMs}ms`
}

/**
 * 转义 BAS 双引号字符串内容：
 * 仅输出 BAS 词法器支持的转义序列（\\, \", \n, \t, \uHHHH），禁止原生换行。
 */
export function escapeBasString(text: string): string {
  const normalized = String(text ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  let out = ''
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i]
    const code = normalized.charCodeAt(i)
    if (ch === '\\') {
      out += '\\\\'
    } else if (ch === '"') {
      out += '\\"'
    } else if (ch === '\n') {
      out += '\\n'
    } else if (ch === '\t') {
      out += '\\t'
    } else if (code <= 0x1f || code === 0x7f) {
      out += `\\u${code.toString(16).padStart(4, '0')}`
    } else {
      out += ch
    }
  }
  return out
}

/**
 * 清理用于单行 // 注释的文本，防止内部换行破坏语法
 */
function sanitizeBasComment(text: string): string {
  return String(text ?? '')
    .replace(/[\r\n\u2028\u2029]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * 清理 BAS `fontFamily` 字段：
 * BAS 解析阶段对 `fontFamily` 使用 htmlEncode(str, hasSpace=true, hasSpecial=false)，
 * 会直接删除 `& < > " ' / : ;`。这里提前规范化以保证输出干净并可提示用户。
 */
function sanitizeBasFontFamily(rawFont: unknown): { font: string; sanitized: boolean } {
  let raw = String(rawFont ?? '').replace(/[\r\n\t\0]+/g, ' ').trim()
  if (!raw) {
    return { font: DEFAULT_FONT, sanitized: false }
  }
  while (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) {
    raw = raw.slice(1, -1).trim()
  }
  while (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2) {
    raw = raw.slice(1, -1).trim()
  }
  if (raw === '微软雅黑') {
    raw = DEFAULT_FONT
  }
  const cleaned = raw.replace(/[&<>"'/:;]/g, '').replace(/\s+/g, ' ').trim()
  const sanitized = cleaned !== raw
  return {
    font: cleaned || DEFAULT_FONT,
    sanitized,
  }
}

/**
 * 将 M7 颜色（#RGB / #RRGGBB / rgb(...) / 颜色名）规范为 BAS `0xrrggbb` 字面量。
 * 当 `avoidPureBlack = true`（用于 `strokeColor`）时，将 `0x000000` 自动修正为 `0x000001`。
 */
export function formatBasHexColor(color: string, avoidPureBlack = false): string {
  const raw = String(color ?? '').trim().toLowerCase()
  let hex6 = ''

  if (NAMED_COLORS_HEX[raw]) {
    hex6 = NAMED_COLORS_HEX[raw]
  } else if (/^#?[0-9a-f]{6}$/.test(raw)) {
    hex6 = raw.replace('#', '')
  } else if (/^#?[0-9a-f]{8}$/.test(raw)) {
    hex6 = raw.replace('#', '').slice(0, 6)
  } else if (/^#?[0-9a-f]{3}$/.test(raw)) {
    const short = raw.replace('#', '')
    hex6 = `${short[0]}${short[0]}${short[1]}${short[1]}${short[2]}${short[2]}`
  } else {
    const rgbMatch = /^rgba?\(\s*([0-9]+(?:\.[0-9]+)?)\s*,\s*([0-9]+(?:\.[0-9]+)?)\s*,\s*([0-9]+(?:\.[0-9]+)?)/.exec(raw)
    if (rgbMatch) {
      const toHexByte = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')
      hex6 = `${toHexByte(Number(rgbMatch[1]))}${toHexByte(Number(rgbMatch[2]))}${toHexByte(Number(rgbMatch[3]))}`
    }
  }

  if (!hex6) {
    hex6 = DEFAULT_COLOR_HEX.slice(2)
  }
  if (avoidPureBlack && hex6 === '000000') {
    return BLACK_STROKE_HEX
  }
  return `0x${hex6}`
}

/**
 * 计算 M7 二次缓动（及任意截断比例 u ∈ (0, 1]）的精确三阶贝塞尔等效参数。
 *
 * 证明：取 x1 = 1/3, x2 = 2/3，则 B_x(s) = 3(1-s)^2 s(1/3) + 3(1-s)s^2(2/3) + s^3 = s 恒成立。
 * - speedup: f(t) = t^2，截断至 [0, u] 归一化仍为 s^2，取 y1 = 0, y2 = 1/3 精确恒等。
 * - speeddown: g(t) = 1 - (1-t)^2 = 2t - t^2，截断至 [0, u] 归一化为 h(s) = (2s - u*s^2)/(2 - u)，
 *   取 y1 = 2 / (3*(2 - u)), y2 = (4 - u) / (3*(2 - u))，则 B_y(s) = h(s) 精确恒等。
 * 输出 CSS 字符串严格不含空格，满足 BAS htmlEncode 约束。
 */
export function getQuadraticCubicBezier(
  easing: 'speedup' | 'speeddown',
  clipRatio = 1
): CubicBezierSpec {
  const u = clamp(clipRatio, 1e-6, 1)
  const x1 = 1 / 3
  const x2 = 2 / 3
  let y1: number
  let y2: number

  if (easing === 'speedup') {
    y1 = 0
    y2 = 1 / 3
  } else {
    y1 = 2 / (3 * (2 - u))
    y2 = (4 - u) / (3 * (2 - u))
  }

  const rx1 = Number(formatBasNumber(x1, 6))
  const ry1 = Number(formatBasNumber(y1, 6))
  const rx2 = Number(formatBasNumber(x2, 6))
  const ry2 = Number(formatBasNumber(y2, 6))

  return {
    x1: rx1,
    y1: ry1,
    x2: rx2,
    y2: ry2,
    css: `cubic-bezier(${formatBasNumber(x1, 6)},${formatBasNumber(y1, 6)},${formatBasNumber(x2, 6)},${formatBasNumber(y2, 6)})`,
  }
}

/**
 * 将 M7 旋转（`rotateZ(zRotate) rotateY(360 - yRotate)`）精确映射为 BAS 外层变换顺序
 * （`rotateX(rx) rotateY(ry) rotateZ(rz)`）。
 *
 * - 仅 Z 轴：`rotateZ = zRotate`
 * - 仅 Y 轴：`rotateY = -yRotate`（与 `360 - yRotate` 同角且避免无意义的 360° 翻转）
 * - 同时非零：构造 R_z(z) * R_y(-y) 旋转矩阵并精确分解为 R_x(rx) * R_y(ry) * R_z(rz)
 */
export function decomposeM7RotationToBasEuler(
  zRotateDeg: number,
  yRotateDeg: number
): BasEulerRotation {
  const z = Math.abs(finiteOr(zRotateDeg, 0)) < EPSILON ? 0 : finiteOr(zRotateDeg, 0)
  const y = Math.abs(finiteOr(yRotateDeg, 0)) < EPSILON ? 0 : finiteOr(yRotateDeg, 0)

  if (z === 0 && y === 0) {
    return { rotateX: 0, rotateY: 0, rotateZ: 0, decomposed: false }
  }
  if (y === 0) {
    return { rotateX: 0, rotateY: 0, rotateZ: z, decomposed: false }
  }
  if (z === 0) {
    return { rotateX: 0, rotateY: -y, rotateZ: 0, decomposed: false }
  }

  const deg2rad = Math.PI / 180
  const rad2deg = 180 / Math.PI
  const zRad = z * deg2rad
  const yRad = -y * deg2rad

  const cz = Math.cos(zRad)
  const sz = Math.sin(zRad)
  const cy = Math.cos(yRad)
  const sy = Math.sin(yRad)

  // M = R_z(zRad) * R_y(yRad)
  const m00 = cz * cy
  const m01 = -sz
  const m02 = cz * sy
  const m11 = cz
  const m12 = sz * sy
  const m21 = 0
  const m22 = cy

  // Decompose M = R_x(rx) * R_y(ry) * R_z(rz)
  const clampedM02 = clamp(m02, -1, 1)
  const ryRad = Math.asin(clampedM02)
  let rxRad: number
  let rzRad: number

  if (Math.abs(clampedM02) < 1 - 1e-7) {
    rxRad = Math.atan2(-m12, m22)
    rzRad = Math.atan2(-m01, m00)
  } else {
    rzRad = 0
    rxRad = Math.atan2(m21, m11)
  }

  const cleanDeg = (rad: number) => {
    const deg = rad * rad2deg
    return Math.abs(deg) < EPSILON ? 0 : deg
  }

  return {
    rotateX: cleanDeg(rxRad),
    rotateY: cleanDeg(ryRad),
    rotateZ: cleanDeg(rzRad),
    decomposed: true,
  }
}

function applyM7Easing(progress: number, easing: 'speedup' | 'speeddown'): number {
  const p = clamp01(progress)
  if (easing === 'speedup') {
    return p * p
  }
  const inv = 1 - p
  return 1 - inv * inv
}

function evaluateSegmentPositionAt(seg: NormalizedSegment, timeMs: number): { x: number; y: number } {
  const t = timeMs - seg.startTime
  let progress: number
  if (t < seg.delay) {
    progress = 0
  } else if (seg.moveDuration <= 0) {
    progress = 1
  } else {
    progress = clamp01((t - seg.delay) / seg.moveDuration)
  }
  const eased = applyM7Easing(progress, seg.easing)
  return {
    x: seg.startX + (seg.endX - seg.startX) * eased,
    y: seg.startY + (seg.endY - seg.startY) * eased,
  }
}

function getSegmentInitialPosition(seg: NormalizedSegment): { x: number; y: number } {
  if (seg.delay <= 0 && seg.moveDuration <= 0) {
    return { x: seg.endX, y: seg.endY }
  }
  return { x: seg.startX, y: seg.startY }
}

function shortestAngleDiffDeg(a: number, b: number): number {
  const raw = ((b - a + 180) % 360 + 360) % 360 - 180
  return Math.abs(raw)
}

function getUtf8ByteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).length
  }
  // Fallback UTF-8 byte calculation
  let bytes = 0
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    if (code <= 0x7f) bytes += 1
    else if (code <= 0x7ff) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4
      i += 1
    } else bytes += 3
  }
  return bytes
}

function escapeXmlTextContent(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/**
 * 智能链路合并：将具备一致外观且首尾时空连续的多条 M7 分段合并为单条链路
 */
function buildMergedChains(
  segments: NormalizedSegment[],
  enabled: boolean,
  seamToleranceMs: number,
  positionTolerancePx: number
): { chains: MergedChain[]; rotationSteppedIds: string[] } {
  if (!enabled || segments.length <= 1) {
    return {
      chains: segments.map((seg, idx) => ({
        segments: [seg],
        firstStartTime: seg.startTime,
        firstLayer: seg.layer,
        firstOriginalIndex: seg.originalIndex,
        lastEndTime: seg.endTime,
        zIndex: idx + 1,
      })),
      rotationSteppedIds: [],
    }
  }

  const chains: MergedChain[] = []
  const byAppearance = new Map<string, MergedChain[]>()
  const rotationSteppedIds: string[] = []

  for (const seg of segments) {
    const candidates = byAppearance.get(seg.appearanceKey)
    let bestChain: MergedChain | null = null
    let bestScore = Infinity
    let bestHasRotationStep = false

    if (candidates && candidates.length > 0) {
      const nextInitPos = getSegmentInitialPosition(seg)

      for (const chain of candidates) {
        const prev = chain.segments[chain.segments.length - 1]

        // 严格时间先后：不能与前段同起播点，且衔接差在容差范围内
        if (seg.startTime <= prev.startTime) {
          continue
        }
        const timeDelta = seg.startTime - prev.endTime
        if (Math.abs(timeDelta) > seamToleranceMs) {
          continue
        }

        // 若前段存在移动动画且会启动，不能在前段运动尚未到达终点前强行截断（允许 seamToleranceMs 内误差）
        if (prev.moveDuration > 0 && prev.startTime + prev.delay < prev.endTime) {
          const prevMotionEnd = Math.min(prev.endTime, prev.startTime + prev.delay + prev.moveDuration)
          if (seg.startTime < prevMotionEnd - seamToleranceMs) {
            continue
          }
        }

        // 旋转连续性：同角度优先，允许小步进旋转连贯（如逐帧旋转动画）
        const dZ = shortestAngleDiffDeg(prev.zRotate, seg.zRotate)
        const dY = shortestAngleDiffDeg(prev.yRotate, seg.yRotate)
        if (dZ > MAX_CHAIN_ROTATION_STEP_DEG || dY > MAX_CHAIN_ROTATION_STEP_DEG) {
          continue
        }

        // 空间连续性：前段在交接时刻的位置与后段起始位置距离在容差内
        const handoffTime = Math.min(prev.endTime, seg.startTime)
        const prevEndPos = evaluateSegmentPositionAt(prev, handoffTime)
        const distPx = Math.hypot(nextInitPos.x - prevEndPos.x, nextInitPos.y - prevEndPos.y)
        if (distPx > positionTolerancePx) {
          continue
        }

        const rotPenalty = (dZ + dY) * 10
        const layerPenalty = prev.layer === seg.layer ? 0 : 0.25
        const score = distPx * 1000 + Math.abs(timeDelta) + rotPenalty + layerPenalty
        if (score < bestScore) {
          bestScore = score
          bestChain = chain
          bestHasRotationStep = dZ > EPSILON || dY > EPSILON
        }
      }
    }

    if (bestChain) {
      bestChain.segments.push(seg)
      bestChain.lastEndTime = Math.max(bestChain.lastEndTime, seg.endTime)
      if (bestHasRotationStep) {
        rotationSteppedIds.push(seg.id)
      }
    } else {
      const chain: MergedChain = {
        segments: [seg],
        firstStartTime: seg.startTime,
        firstLayer: seg.layer,
        firstOriginalIndex: seg.originalIndex,
        lastEndTime: seg.endTime,
        zIndex: chains.length + 1,
      }
      chains.push(chain)
      const bucket = byAppearance.get(seg.appearanceKey)
      if (bucket) {
        bucket.push(chain)
      } else {
        byAppearance.set(seg.appearanceKey, [chain])
      }
    }
  }

  // 按首段 (startTime, layer, originalIndex) 重新赋予严格递增 zIndex
  chains.sort((a, b) =>
    a.firstStartTime - b.firstStartTime ||
    a.firstLayer - b.firstLayer ||
    a.firstOriginalIndex - b.firstOriginalIndex
  )
  chains.forEach((chain, idx) => {
    chain.zIndex = idx + 1
  })

  return { chains, rotationSteppedIds }
}

function formatCoordValue(
  px: number,
  axisSize: number,
  mode: BasCoordinateMode
): string {
  if (mode === 'percent') {
    return `${formatBasNumber((px / axisSize) * 100, 4)}%`
  }
  return formatBasNumber(px, 3)
}

function formatFontSizeValue(
  sizePx: number,
  screenWidth: number,
  mode: BasCoordinateMode
): string {
  if (mode === 'percent') {
    // BAS 规范：fontSize 百分比始终按舞台宽度换算（rendering-rules.md §1.3）
    return `${formatBasNumber((sizePx / screenWidth) * 100, 4)}%`
  }
  return formatBasNumber(sizePx, 3)
}

function compressAndNormalizeTransformSteps(
  rawSteps: TransformStep[],
  chainRelEndMs: number
): TransformStep[] {
  // 1. 过滤 0ms 空等待并合并相邻等待
  const merged: TransformStep[] = []
  for (const step of rawSteps) {
    if (step.kind === 'wait') {
      const dur = Math.max(0, Math.round(step.durationMs))
      if (dur <= 0) continue
      const prev = merged[merged.length - 1]
      if (prev && prev.kind === 'wait') {
        prev.durationMs += dur
      } else {
        merged.push({ kind: 'wait', durationMs: dur })
      }
    } else {
      merged.push({
        ...step,
        durationMs: Math.max(0, Math.round(step.durationMs)),
      })
    }
  }

  // 2. 移除末尾纯等待（animation-fill-mode: forwards + def.duration 会自然保持终态）
  while (merged.length > 0 && merged[merged.length - 1].kind === 'wait') {
    merged.pop()
  }

  // 若无任何实质变换步，直接返回空
  if (!merged.some((s) => s.kind === 'set')) {
    return []
  }

  // 3. 加固 0s 瞬跳步骤：若 0s set 紧跟等待或位于链尾，用正向时长关键帧兜底保持终态
  const stabilized: TransformStep[] = []
  let elapsedMs = 0
  for (let i = 0; i < merged.length; i += 1) {
    const step = merged[i]
    stabilized.push(step)
    elapsedMs += step.durationMs

    if (step.kind === 'set' && step.durationMs === 0 && step.attrs) {
      const next = merged[i + 1]
      if (next && next.kind === 'wait' && next.durationMs > 0) {
        stabilized.push({
          kind: 'set',
          durationMs: next.durationMs,
          attrs: { ...step.attrs },
        })
        elapsedMs += next.durationMs
        i += 1
      } else if (!next) {
        const remaining = Math.max(0, Math.round(chainRelEndMs - elapsedMs))
        if (remaining > 0) {
          stabilized.push({
            kind: 'set',
            durationMs: remaining,
            attrs: { ...step.attrs },
          })
          elapsedMs += remaining
        }
      }
    }
  }

  return stabilized
}

function compressAndNormalizeAlphaSteps(
  rawSteps: AlphaStep[],
  chainRelEndMs: number
): AlphaStep[] {
  const merged: AlphaStep[] = []
  for (const step of rawSteps) {
    if (step.kind === 'wait') {
      const dur = Math.max(0, Math.round(step.durationMs))
      if (dur <= 0) continue
      const prev = merged[merged.length - 1]
      if (prev && prev.kind === 'wait') {
        prev.durationMs += dur
      } else {
        merged.push({ kind: 'wait', durationMs: dur })
      }
    } else {
      merged.push({
        ...step,
        durationMs: Math.max(0, Math.round(step.durationMs)),
      })
    }
  }

  while (merged.length > 0 && merged[merged.length - 1].kind === 'wait') {
    merged.pop()
  }

  if (!merged.some((s) => s.kind === 'set')) {
    return []
  }

  // 加固 0s 透明度跳变，确保在等待期或链尾由正时长关键帧显式保持
  const stabilized: AlphaStep[] = []
  let elapsedMs = 0
  for (let i = 0; i < merged.length; i += 1) {
    const step = merged[i]
    stabilized.push(step)
    elapsedMs += step.durationMs

    if (step.kind === 'set' && step.durationMs === 0 && step.alpha !== undefined) {
      const next = merged[i + 1]
      if (next && next.kind === 'wait' && next.durationMs > 0) {
        stabilized.push({
          kind: 'set',
          durationMs: next.durationMs,
          alpha: step.alpha,
        })
        elapsedMs += next.durationMs
        i += 1
      } else if (!next) {
        const remaining = Math.max(0, Math.round(chainRelEndMs - elapsedMs))
        if (remaining > 0) {
          stabilized.push({
            kind: 'set',
            durationMs: remaining,
            alpha: step.alpha,
          })
          elapsedMs += remaining
        }
      }
    }
  }

  return stabilized
}

function buildBasObjectForChain(
  chain: MergedChain,
  varName: string,
  baseTimeMs: number,
  screenWidth: number,
  screenHeight: number,
  coordinateMode: BasCoordinateMode,
  includeComments: boolean,
  clippedMotionIds: string[]
): BuiltBasObject {
  const firstSeg = chain.segments[0]
  const firstRelStart = Math.max(0, Math.round(firstSeg.startTime - baseTimeMs))
  const chainRelEnd = Math.max(firstRelStart + 1, Math.round(chain.lastEndTime - baseTimeMs))

  const initPos = getSegmentInitialPosition(firstSeg)
  const initEuler = firstSeg.euler
  const initAlpha = firstRelStart > 0 ? 0 : firstSeg.opacityFrom

  // ── 1. 构建 def text 声明 ──
  const defLines: string[] = []
  if (includeComments) {
    if (chain.segments.length > 1) {
      const ids = chain.segments.map((s) => `#${s.id}`).join(' -> ')
      defLines.push(
        `// M7 合并链 (${chain.segments.length} 段: ${sanitizeBasComment(ids)}) [${formatBasTime(firstRelStart)}..${formatBasTime(chainRelEnd)}]`
      )
    } else {
      defLines.push(
        `// M7 #${sanitizeBasComment(firstSeg.id)} layer=${firstSeg.layer} [${formatBasTime(firstRelStart)}..${formatBasTime(chainRelEnd)}]`
      )
    }
  }

  defLines.push(`def text ${varName} {`)
  defLines.push(`    content = "${escapeBasString(firstSeg.text)}"`)
  defLines.push(`    x = ${formatCoordValue(initPos.x, screenWidth, coordinateMode)}`)
  defLines.push(`    y = ${formatCoordValue(initPos.y, screenHeight, coordinateMode)}`)
  defLines.push(`    fontSize = ${formatFontSizeValue(firstSeg.size, screenWidth, coordinateMode)}`)
  defLines.push(`    fontFamily = "${escapeBasString(firstSeg.font)}"`)
  defLines.push(`    color = ${firstSeg.colorHex}`)
  defLines.push(`    bold = 1`)
  if (firstSeg.stroke) {
    defLines.push(`    textShadow = 1`)
    defLines.push(`    strokeWidth = 1`)
    defLines.push(`    strokeColor = ${BLACK_STROKE_HEX}`)
  } else {
    defLines.push(`    textShadow = 0`)
  }
  defLines.push(`    anchorX = 0`)
  defLines.push(`    anchorY = 0`)
  defLines.push(`    alpha = ${formatBasNumber(initAlpha, 4)}`)
  if (Math.abs(initEuler.rotateX) >= EPSILON) {
    defLines.push(`    rotateX = ${formatBasNumber(initEuler.rotateX, 3)}`)
  }
  if (Math.abs(initEuler.rotateY) >= EPSILON) {
    defLines.push(`    rotateY = ${formatBasNumber(initEuler.rotateY, 3)}`)
  }
  if (Math.abs(initEuler.rotateZ) >= EPSILON) {
    defLines.push(`    rotateZ = ${formatBasNumber(initEuler.rotateZ, 3)}`)
  }
  defLines.push(`    zIndex = ${chain.zIndex}`)
  defLines.push(`    duration = ${formatBasTime(chainRelEnd)}`)
  defLines.push(`}`)

  // ── 2. 构建 transform 正交通道（仅 x, y, rotateX, rotateY, rotateZ） ──
  const transformRawSteps: TransformStep[] = []
  let tCursor = 0
  let curX = initPos.x
  let curY = initPos.y
  let curRx = initEuler.rotateX
  let curRy = initEuler.rotateY
  let curRz = initEuler.rotateZ

  // ── 3. 构建 alpha 正交通道（仅 alpha） ──
  const alphaRawSteps: AlphaStep[] = []
  let aCursor = 0
  let curAlpha = initAlpha

  for (let i = 0; i < chain.segments.length; i += 1) {
    const seg = chain.segments[i]
    const nextSeg = chain.segments[i + 1]

    const segRelStart = Math.max(0, Math.round(seg.startTime - baseTimeMs))
    const rawSegRelEnd = Math.max(segRelStart + 1, Math.round(seg.endTime - baseTimeMs))
    // 若与下一段存在抗闪烁重叠（如 +50ms），平滑交接于下一段起点
    const segRelEnd = nextSeg
      ? Math.max(segRelStart + 1, Math.min(rawSegRelEnd, Math.round(nextSeg.startTime - baseTimeMs)))
      : rawSegRelEnd
    const segSpan = segRelEnd - segRelStart

    // --- Transform 步进 ---
    if (segRelStart > tCursor) {
      transformRawSteps.push({ kind: 'wait', durationMs: segRelStart - tCursor })
      tCursor = segRelStart
    }

    const segInitPos = getSegmentInitialPosition(seg)
    const segEuler = seg.euler
    const snapAttrs: TransformAttrs = {}
    let hasSnap = false

    if (Math.abs(segInitPos.x - curX) >= 1e-4) {
      snapAttrs.x = segInitPos.x
      curX = segInitPos.x
      hasSnap = true
    }
    if (Math.abs(segInitPos.y - curY) >= 1e-4) {
      snapAttrs.y = segInitPos.y
      curY = segInitPos.y
      hasSnap = true
    }
    if (Math.abs(segEuler.rotateX - curRx) >= 1e-4) {
      snapAttrs.rotateX = segEuler.rotateX
      curRx = segEuler.rotateX
      hasSnap = true
    }
    if (Math.abs(segEuler.rotateY - curRy) >= 1e-4) {
      snapAttrs.rotateY = segEuler.rotateY
      curRy = segEuler.rotateY
      hasSnap = true
    }
    if (Math.abs(segEuler.rotateZ - curRz) >= 1e-4) {
      snapAttrs.rotateZ = segEuler.rotateZ
      curRz = segEuler.rotateZ
      hasSnap = true
    }
    if (hasSnap) {
      transformRawSteps.push({ kind: 'set', durationMs: 0, attrs: snapAttrs })
    }

    if (seg.moveDuration <= 0) {
      if (seg.delay > 0 && seg.delay < segSpan) {
        transformRawSteps.push({ kind: 'wait', durationMs: seg.delay })
        tCursor += seg.delay
        const teleportAttrs: TransformAttrs = {}
        let hasTeleport = false
        if (Math.abs(seg.endX - curX) >= 1e-4) {
          teleportAttrs.x = seg.endX
          curX = seg.endX
          hasTeleport = true
        }
        if (Math.abs(seg.endY - curY) >= 1e-4) {
          teleportAttrs.y = seg.endY
          curY = seg.endY
          hasTeleport = true
        }
        if (hasTeleport) {
          transformRawSteps.push({ kind: 'set', durationMs: 0, attrs: teleportAttrs })
        }
      }
    } else if (seg.delay < segSpan) {
      if (seg.delay > 0) {
        transformRawSteps.push({ kind: 'wait', durationMs: seg.delay })
        tCursor += seg.delay
      }
      const availMs = Math.max(0, segRelEnd - tCursor)
      const dx = seg.endX - curX
      const dy = seg.endY - curY
      if (availMs > 0 && (Math.abs(dx) >= 1e-4 || Math.abs(dy) >= 1e-4)) {
        let actualDur = seg.moveDuration
        let targetX = seg.endX
        let targetY = seg.endY
        let clipRatio = 1

        if (seg.moveDuration > availMs) {
          clipRatio = availMs / seg.moveDuration
          actualDur = availMs
          const eased = applyM7Easing(clipRatio, seg.easing)
          targetX = seg.startX + (seg.endX - seg.startX) * eased
          targetY = seg.startY + (seg.endY - seg.startY) * eased
          clippedMotionIds.push(seg.id)
        }

        const moveAttrs: TransformAttrs = {
          x: targetX,
          y: targetY,
        }
        curX = targetX
        curY = targetY
        const bezier = getQuadraticCubicBezier(seg.easing, clipRatio)
        transformRawSteps.push({
          kind: 'set',
          durationMs: actualDur,
          attrs: moveAttrs,
          easingCss: bezier.css,
        })
        tCursor += actualDur
      }
    }

    // --- Alpha 步进 ---
    if (segRelStart > aCursor) {
      // 若为段间正向空隙（非首段延迟），在空隙期将透明度归 0 以严格忠实 M7 不可见状态
      if (i > 0 && Math.abs(curAlpha) >= 1e-4) {
        alphaRawSteps.push({ kind: 'set', durationMs: 0, alpha: 0 })
        curAlpha = 0
      }
      alphaRawSteps.push({ kind: 'wait', durationMs: segRelStart - aCursor })
      aCursor = segRelStart
    }

    let snappedAlphaThisSeg = false
    if (Math.abs(seg.opacityFrom - curAlpha) >= 1e-4) {
      alphaRawSteps.push({ kind: 'set', durationMs: 0, alpha: seg.opacityFrom })
      curAlpha = seg.opacityFrom
      snappedAlphaThisSeg = true
    }

    const effectiveOpacityTo = segSpan < seg.duration
      ? clamp01(seg.opacityFrom + (seg.opacityTo - seg.opacityFrom) * (segSpan / seg.duration))
      : seg.opacityTo

    if (Math.abs(effectiveOpacityTo - curAlpha) >= 1e-4) {
      alphaRawSteps.push({ kind: 'set', durationMs: segSpan, alpha: effectiveOpacityTo })
      curAlpha = effectiveOpacityTo
      aCursor += segSpan
    } else if (snappedAlphaThisSeg) {
      // 紧跟 0s 跳变后的恒定透明段，显式写出正时长关键帧兜底保持透明度
      alphaRawSteps.push({ kind: 'set', durationMs: segSpan, alpha: effectiveOpacityTo })
      aCursor += segSpan
    } else {
      alphaRawSteps.push({ kind: 'wait', durationMs: segSpan })
      aCursor += segSpan
    }
  }

  const transformSteps = compressAndNormalizeTransformSteps(transformRawSteps, chainRelEnd)
  const alphaSteps = compressAndNormalizeAlphaSteps(alphaRawSteps, chainRelEnd)
  const setCodes: string[] = []

  if (transformSteps.length > 0) {
    const parts = transformSteps.map((step) => {
      if (step.kind === 'wait' || !step.attrs) {
        return `set ${varName} {} ${formatBasTime(step.durationMs)}`
      }
      const attrParts: string[] = []
      if (step.attrs.x !== undefined) {
        attrParts.push(`x = ${formatCoordValue(step.attrs.x, screenWidth, coordinateMode)}`)
      }
      if (step.attrs.y !== undefined) {
        attrParts.push(`y = ${formatCoordValue(step.attrs.y, screenHeight, coordinateMode)}`)
      }
      if (step.attrs.rotateX !== undefined) {
        attrParts.push(`rotateX = ${formatBasNumber(step.attrs.rotateX, 3)}`)
      }
      if (step.attrs.rotateY !== undefined) {
        attrParts.push(`rotateY = ${formatBasNumber(step.attrs.rotateY, 3)}`)
      }
      if (step.attrs.rotateZ !== undefined) {
        attrParts.push(`rotateZ = ${formatBasNumber(step.attrs.rotateZ, 3)}`)
      }
      const body = attrParts.length > 0 ? `{ ${attrParts.join(' ')} }` : '{}'
      const easingSuffix = step.easingCss ? `, "${step.easingCss}"` : ''
      return `set ${varName} ${body} ${formatBasTime(step.durationMs)}${easingSuffix}`
    })
    setCodes.push(parts.join('\nthen '))
  }

  if (alphaSteps.length > 0) {
    const parts = alphaSteps.map((step) => {
      if (step.kind === 'wait' || step.alpha === undefined) {
        return `set ${varName} {} ${formatBasTime(step.durationMs)}`
      }
      return `set ${varName} { alpha = ${formatBasNumber(step.alpha, 4)} } ${formatBasTime(step.durationMs)}`
    })
    setCodes.push(parts.join('\nthen '))
  }

  return {
    varName,
    chain,
    defCode: defLines.join('\n'),
    setCodes,
    relEndMs: chainRelEnd,
  }
}

function assembleBasSceneScript(
  chains: MergedChain[],
  sceneIndex: number,
  totalScenes: number,
  baseTimeMs: number,
  screenWidth: number,
  screenHeight: number,
  coordinateMode: BasCoordinateMode,
  includeComments: boolean,
  clippedMotionIds: string[]
): BasSceneChunk {
  const builtObjects: BuiltBasObject[] = chains.map((chain, idx) =>
    buildBasObjectForChain(
      chain,
      `dm_${idx + 1}`,
      baseTimeMs,
      screenWidth,
      screenHeight,
      coordinateMode,
      includeComments,
      clippedMotionIds
    )
  )

  const sections: string[] = []
  const sourceCount = chains.reduce((sum, c) => sum + c.segments.length, 0)
  const mergedChainCount = chains.filter((c) => c.segments.length > 1).length
  const durationMs = builtObjects.reduce((max, obj) => Math.max(max, obj.relEndMs), 0)

  if (includeComments) {
    const headerLines = [
      `// Generated by m7-editor M7 -> BAS v2 Export Bridge`,
      `// Canvas: ${screenWidth}x${screenHeight} | Mode: ${coordinateMode === 'percent' ? 'percent (%)' : 'pixel (px)'} | Base stime: ${formatBasTime(baseTimeMs)} | Objects: ${builtObjects.length} (from ${sourceCount} M7 items)`,
    ]
    if (totalScenes > 1) {
      headerLines.push(`// Scene ${sceneIndex + 1}/${totalScenes} | Duration: ${formatBasTime(durationMs)}`)
    }
    sections.push(headerLines.join('\n'))
  }

  // BAS 铁律：所有 def 语句必须位于所有 set 语句之前
  if (builtObjects.length > 0) {
    sections.push(builtObjects.map((o) => o.defCode).join('\n\n'))
  }

  const allSetStatements: string[] = []
  for (const obj of builtObjects) {
    for (const stmt of obj.setCodes) {
      allSetStatements.push(stmt)
    }
  }
  if (allSetStatements.length > 0) {
    sections.push(allSetStatements.join('\n\n'))
  }

  const script = sections.join('\n\n')
  return {
    index: sceneIndex,
    baseTimeMs,
    durationMs,
    sourceCount,
    basObjectCount: builtObjects.length,
    mergedChainCount,
    script,
    byteSize: getUtf8ByteLength(script),
  }
}

/**
 * 将链路按时间空隙与单脚本字节上限拆分为多个场景窗口
 */
function partitionChainsIntoScenes(
  chains: MergedChain[],
  splitEnabled: boolean,
  timeOrigin: BasTimeOriginMode,
  sceneGapThresholdMs: number,
  maxSceneBytes: number,
  screenWidth: number,
  screenHeight: number,
  coordinateMode: BasCoordinateMode,
  includeComments: boolean
): Array<{ chains: MergedChain[]; baseTimeMs: number }> {
  if (chains.length === 0) {
    return []
  }

  if (!splitEnabled) {
    const baseTimeMs = timeOrigin === 'relative'
      ? Math.max(0, Math.round(chains[0].firstStartTime))
      : 0
    return [{ chains, baseTimeMs }]
  }

  const groups: MergedChain[][] = []
  let currentGroup: MergedChain[] = []
  let currentMaxEnd = -Infinity
  let currentEstimatedBytes = 0

  const estimateChainBytes = (chain: MergedChain, groupBaseMs: number): number => {
    const dummyClipped: string[] = []
    const built = buildBasObjectForChain(
      chain,
      'dm_999',
      groupBaseMs,
      screenWidth,
      screenHeight,
      coordinateMode,
      includeComments,
      dummyClipped
    )
    const sample = `${built.defCode}\n\n${built.setCodes.join('\n\n')}\n\n`
    return getUtf8ByteLength(sample)
  }

  for (const chain of chains) {
    if (currentGroup.length === 0) {
      currentGroup.push(chain)
      currentMaxEnd = chain.lastEndTime
      currentEstimatedBytes = 256 + estimateChainBytes(chain, Math.max(0, Math.round(chain.firstStartTime)))
      continue
    }

    const gapMs = chain.firstStartTime - currentMaxEnd
    const hitGapSplit = sceneGapThresholdMs > 0 && gapMs >= sceneGapThresholdMs
    const groupBaseMs = Math.max(0, Math.round(currentGroup[0].firstStartTime))
    const nextBytes = maxSceneBytes > 0 ? estimateChainBytes(chain, groupBaseMs) : 0
    const hitSizeSplit = maxSceneBytes > 0 && currentEstimatedBytes + nextBytes > maxSceneBytes

    if (hitGapSplit || hitSizeSplit) {
      groups.push(currentGroup)
      currentGroup = [chain]
      currentMaxEnd = chain.lastEndTime
      currentEstimatedBytes = 256 + estimateChainBytes(chain, Math.max(0, Math.round(chain.firstStartTime)))
    } else {
      currentGroup.push(chain)
      currentMaxEnd = Math.max(currentMaxEnd, chain.lastEndTime)
      currentEstimatedBytes += nextBytes
    }
  }

  if (currentGroup.length > 0) {
    groups.push(currentGroup)
  }

  // 单场景时尊重用户的 timeOrigin；多场景时各场景以自身起点作为 stime
  if (groups.length === 1 && timeOrigin === 'absolute') {
    return [{ chains: groups[0], baseTimeMs: 0 }]
  }

  return groups.map((group) => ({
    chains: group,
    baseTimeMs: Math.max(0, Math.round(group[0].firstStartTime)),
  }))
}

function wrapScenesInMode9Xml(scenes: BasSceneChunk[], sendTimeBaseSec: number): string {
  const xmlParts = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<i>',
    '  <chatserver>chat.bilibili.com</chatserver>',
    '  <chatid>0</chatid>',
    '  <mission>0</mission>',
    `  <maxlimit>${scenes.length}</maxlimit>`,
    '  <state>0</state>',
    '  <real_name>0</real_name>',
    '  <source>k-v</source>',
  ]

  scenes.forEach((scene, index) => {
    const stimeSec = (Math.max(0, scene.baseTimeMs) / 1000).toFixed(5)
    const sendTime = Math.floor(sendTimeBaseSec) + index
    const p = `${stimeSec},9,25,16777215,${sendTime},0,0,0,10`
    xmlParts.push(`  <d p="${p}">${escapeXmlTextContent(scene.script)}</d>`)
  })

  xmlParts.push('</i>')
  return xmlParts.join('\n')
}

/**
 * 将 M7 弹幕数组转换为严格合规的 B 站 BAS v2 脚本或模式 9 XML。
 */
export function exportM7ToBas(
  danmakus: readonly DanmakuItem[],
  options: BasExportOptions = {}
): BasExportResult {
  const screenWidth = Math.max(1, Math.round(finiteOr(options.screenWidth, DEFAULT_SCREEN_WIDTH)))
  const screenHeight = Math.max(1, Math.round(finiteOr(options.screenHeight, DEFAULT_SCREEN_HEIGHT)))
  const coordinateMode: BasCoordinateMode = options.coordinateMode === 'pixel' ? 'pixel' : 'percent'
  const timeOrigin: BasTimeOriginMode = options.timeOrigin === 'absolute' ? 'absolute' : 'relative'
  const format: BasExportFormat = options.format === 'xml' ? 'xml' : 'bas'
  const mergeChains = options.mergeChains ?? true
  const seamToleranceMs = Math.max(0, finiteOr(options.seamToleranceMs, DEFAULT_SEAM_TOLERANCE_MS))
  const positionTolerancePx = Math.max(0, finiteOr(options.positionTolerancePx, DEFAULT_POSITION_TOLERANCE_PX))
  const includeComments = options.includeComments ?? true
  const splitScenes = format === 'xml' && Boolean(options.splitScenes)
  const sceneGapThresholdMs = Math.max(0, finiteOr(options.sceneGapThresholdMs, DEFAULT_SCENE_GAP_THRESHOLD_MS))
  const maxSceneBytes = Math.max(0, Math.round(finiteOr(options.maxSceneBytes, DEFAULT_MAX_SCENE_BYTES)))
  const sendTimeBaseSec = finiteOr(options.sendTimeBaseSec, Math.floor(Date.now() / 1000))

  const sourceList = Array.isArray(danmakus) ? danmakus : []
  const diagnostics: BasDiagnostic[] = []

  const skippedIds: string[] = []
  const strokedIds: string[] = []
  const yRotateIds: string[] = []
  const combinedRotateIds: string[] = []
  const smallFontIds: string[] = []
  const outOfBoundsIds: string[] = []
  const sanitizedFontIds: string[] = []

  const normalizedSegments: NormalizedSegment[] = []

  for (let i = 0; i < sourceList.length; i += 1) {
    const item = sourceList[i]
    const id = String(item?.id ?? i + 1)
    const text = String(item?.content?.text ?? '')
    const duration = Math.round(finiteOr(item?.animation?.duration, 0))
    const opacityFrom = clamp01(finiteOr(item?.opacity?.from, 1))
    const opacityTo = clamp01(finiteOr(item?.opacity?.to, 1))

    if (!text || duration <= 0 || (opacityFrom <= 0 && opacityTo <= 0)) {
      skippedIds.push(id)
      continue
    }

    const startTime = Math.max(0, Math.round(finiteOr(item?.startTime, 0)))
    const layer = Math.round(finiteOr(item?.layer, 0))
    const delay = Math.max(0, Math.round(finiteOr(item?.animation?.delay, 0)))
    const moveDuration = Math.max(0, Math.round(finiteOr(item?.animation?.moveDuration, 0)))
    const easing: 'speedup' | 'speeddown' = item?.animation?.easing === 'speedup' ? 'speedup' : 'speeddown'
    const size = Math.max(1, finiteOr(item?.content?.size, 24))
    const { font, sanitized: fontSanitized } = sanitizeBasFontFamily(item?.content?.font)
    const colorHex = formatBasHexColor(item?.content?.color ?? '#ffffff', false)
    const stroke = Boolean(item?.content?.stroke)
    const startX = finiteOr(item?.transform?.start?.x, 0)
    const startY = finiteOr(item?.transform?.start?.y, 0)
    const endX = finiteOr(item?.transform?.end?.x, startX)
    const endY = finiteOr(item?.transform?.end?.y, startY)
    const zRotate = finiteOr(item?.transform?.zRotate, 0)
    const yRotate = finiteOr(item?.transform?.yRotate, 0)
    const euler = decomposeM7RotationToBasEuler(zRotate, yRotate)

    if (stroke) strokedIds.push(id)
    if (Math.abs(yRotate) >= EPSILON) {
      yRotateIds.push(id)
      if (euler.decomposed) {
        combinedRotateIds.push(id)
      }
    }
    if (size < 12) smallFontIds.push(id)
    if (fontSanitized) sanitizedFontIds.push(id)
    if (
      startX < 0 || startX > screenWidth ||
      endX < 0 || endX > screenWidth ||
      startY < 0 || startY > screenHeight ||
      endY < 0 || endY > screenHeight
    ) {
      outOfBoundsIds.push(id)
    }

    const appearanceKey = `${text}\0${font}\0${formatBasNumber(size, 3)}\0${colorHex}\0${stroke ? 1 : 0}`

    normalizedSegments.push({
      id,
      originalIndex: i,
      layer,
      startTime,
      duration,
      endTime: startTime + duration,
      delay,
      moveDuration,
      easing,
      text,
      font,
      fontSanitized,
      size,
      colorHex,
      stroke,
      startX,
      startY,
      endX,
      endY,
      zRotate,
      yRotate,
      euler,
      opacityFrom,
      opacityTo,
      appearanceKey,
    })
  }

  // 严格按 M7 渲染层级排序：(startTime ASC, layer ASC, originalIndex ASC)
  normalizedSegments.sort((a, b) =>
    a.startTime - b.startTime ||
    a.layer - b.layer ||
    a.originalIndex - b.originalIndex
  )

  if (skippedIds.length > 0) {
    diagnostics.push({
      level: 'info',
      message: `已跳过 ${skippedIds.length} 条空文本、时长 ≤ 0 或全程全透明的弹幕。`,
      danmakuIds: skippedIds,
    })
  }

  if (normalizedSegments.length === 0) {
    const emptyBas = includeComments
      ? '// Generated by m7-editor M7 -> BAS v2 Export Bridge\n// (No visible danmakus to export)'
      : ''
    const emptyOutput = format === 'xml'
      ? wrapScenesInMode9Xml([], sendTimeBaseSec)
      : emptyBas

    return {
      output: emptyOutput,
      basScript: emptyBas,
      scenes: [],
      stats: {
        sourceCount: sourceList.length,
        exportedSourceCount: 0,
        skippedCount: skippedIds.length,
        basObjectCount: 0,
        mergedChainCount: 0,
        reductionPercent: 0,
        baseTimeMs: 0,
        totalDurationMs: 0,
        scriptByteSize: getUtf8ByteLength(emptyOutput),
        sceneCount: 0,
      },
      diagnostics,
    }
  }

  const { chains, rotationSteppedIds } = buildMergedChains(
    normalizedSegments,
    mergeChains,
    seamToleranceMs,
    positionTolerancePx
  )

  const scenePartitions = partitionChainsIntoScenes(
    chains,
    splitScenes,
    timeOrigin,
    sceneGapThresholdMs,
    maxSceneBytes,
    screenWidth,
    screenHeight,
    coordinateMode,
    includeComments
  )

  const clippedMotionIds: string[] = []
  const scenes: BasSceneChunk[] = scenePartitions.map((part, idx) =>
    assembleBasSceneScript(
      part.chains,
      idx,
      scenePartitions.length,
      part.baseTimeMs,
      screenWidth,
      screenHeight,
      coordinateMode,
      includeComments,
      clippedMotionIds
    )
  )

  const basScript = scenes.length === 1
    ? scenes[0].script
    : scenes.map((s) => s.script).join('\n\n// --- Next BAS Scene ---\n\n')
  const output = format === 'xml'
    ? wrapScenesInMode9Xml(scenes, sendTimeBaseSec)
    : basScript

  const exportedSourceCount = normalizedSegments.length
  const basObjectCount = chains.length
  const mergedChainCount = chains.filter((c) => c.segments.length > 1).length
  const reductionPercent = exportedSourceCount > 0
    ? Number((((exportedSourceCount - basObjectCount) / exportedSourceCount) * 100).toFixed(1))
    : 0
  const baseTimeMs = scenes[0]?.baseTimeMs ?? 0
  const maxAbsEnd = chains.reduce((max, c) => Math.max(max, c.lastEndTime), 0)
  const totalDurationMs = Math.max(0, Math.round(maxAbsEnd - baseTimeMs))
  const scriptByteSize = getUtf8ByteLength(output)

  // ── 收集结构化诊断提示 ──
  if (strokedIds.length > 0) {
    diagnostics.push({
      level: 'info',
      message: `${strokedIds.length} 条描边弹幕已自动采用 strokeColor = 0x000001（规避 BAS 将纯黑 0x000000 判为假值导致描边失效的限制）。`,
      danmakuIds: strokedIds,
    })
  }

  if (combinedRotateIds.length > 0) {
    diagnostics.push({
      level: 'info',
      message: `${combinedRotateIds.length} 条同时含 zRotate 与 yRotate 的弹幕已通过欧拉角矩阵分解精确转换为 BAS 的 rotateX/rotateY/rotateZ 顺序；注意 BAS 使用 55° 水平视场角透视，在画布边缘可能与 M7 存在轻微透视差异。`,
      danmakuIds: combinedRotateIds,
    })
  } else if (yRotateIds.length > 0) {
    diagnostics.push({
      level: 'info',
      message: `${yRotateIds.length} 条含 yRotate 的弹幕已自动取反映射为 BAS rotateY；注意 BAS 使用 55° 水平视场角透视。`,
      danmakuIds: yRotateIds,
    })
  }

  if (clippedMotionIds.length > 0) {
    diagnostics.push({
      level: 'info',
      message: `${clippedMotionIds.length} 条弹幕的运动时间超出其生存时间，已按二次缓动公式精确截断并重参数化等效贝塞尔曲线。`,
      danmakuIds: clippedMotionIds,
    })
  }

  if (rotationSteppedIds.length > 0) {
    diagnostics.push({
      level: 'info',
      message: `智能链路合并对 ${rotationSteppedIds.length} 个带小幅旋转步进的衔接段插入了 0s 旋转跳变，以复现 M7 逐段旋转效果。`,
      danmakuIds: rotationSteppedIds,
    })
  }

  if (smallFontIds.length > 0) {
    diagnostics.push({
      level: 'info',
      message: `${smallFontIds.length} 条弹幕字号小于 12px，BAS 渲染器将自动通过内层 scale(fontSize/12) 实现小字号渲染。`,
      danmakuIds: smallFontIds,
    })
  }

  if (outOfBoundsIds.length > 0) {
    diagnostics.push({
      level: 'info',
      message: `${outOfBoundsIds.length} 条弹幕坐标超出画布 [0, ${screenWidth}]×[0, ${screenHeight}]，BAS 原生支持负值与超 100% 坐标，已无损保留。`,
      danmakuIds: outOfBoundsIds,
    })
  }

  if (sanitizedFontIds.length > 0) {
    diagnostics.push({
      level: 'warn',
      message: `${sanitizedFontIds.length} 条弹幕的字体名包含 BAS 清洗规则禁止的特殊字符（& < > " ' / : ;），已自动过滤。`,
      danmakuIds: sanitizedFontIds,
    })
  }

  const maxSingleSceneBytes = scenes.reduce((max, s) => Math.max(max, s.byteSize), 0)
  if (maxSingleSceneBytes > LARGE_SCRIPT_WARN_BYTES) {
    diagnostics.push({
      level: 'warn',
      message: `单条 BAS 脚本体积较大（${(maxSingleSceneBytes / 1024).toFixed(1)} KB），建议开启「智能链路合并」或切换至「模式 9 XML」并启用按场景拆分以提升播放器性能与投稿稳定性。`,
    })
  }

  if (basObjectCount > LARGE_OBJECT_COUNT_WARN && scenes.length === 1) {
    diagnostics.push({
      level: 'warn',
      message: `当前单个 BAS 脚本包含 ${basObjectCount} 个对象节点，同屏或高频播放可能增加浏览器重绘开销，建议开启链路合并或按场景拆分。`,
    })
  }

  return {
    output,
    basScript,
    scenes,
    stats: {
      sourceCount: sourceList.length,
      exportedSourceCount,
      skippedCount: skippedIds.length,
      basObjectCount,
      mergedChainCount,
      reductionPercent,
      baseTimeMs,
      totalDurationMs,
      scriptByteSize,
      sceneCount: scenes.length,
    },
    diagnostics,
  }
}
