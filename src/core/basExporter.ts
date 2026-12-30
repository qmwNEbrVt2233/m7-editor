import type { DanmakuItem } from './danmaku'

/**
 * M7 → Bilibili BAS v2 Export Bridge
 *
 * 严格遵循 B 站 BAS v2 词法、文法与渲染器编译规范：
 * 1. 仅使用 `[a-zA-Z_][a-zA-Z0-9_]*` 标识符、单行 `//` 注释、双引号字符串与合法转义
 * 2. 所有 `def` 声明严格位于所有 `set` 语句之前
 * 3. 每条 `set` 显式携带时长；缓动字符串严格不含空格（使用 `cubic-bezier(...)` 与 `steps(1,start)`）
 * 4. 严禁嵌套 `{ ... }` 与 `then`；纯 CSS 复用采用正交通道拆分（`transform` / `alpha` / `color` / `zIndex`），
 *    含 `content`/`fontSize` 瞬变复用采用严格单条顶层 `then` 链（省略 `def.duration`，由链长驱动销毁）
 * 5. `anchorX/Y` 与 `alpha` 为无单位小数；`strokeColor` 纯黑自动写为 `0x000001`
 * 6. 严格按 M7 `(startTime ASC, layer ASC, originalIndex ASC)` 规则为每段分配唯一 `zIndex` 并动态切换，
 *    零时间重叠、零容差截断，优先保证与 M7 100% 视觉与层级一致，同时将对象数压缩逼近最大同屏数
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
  maxConcurrentCount: number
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
const STEP_START_EASING = 'steps(1,start)'
const DEFAULT_SCENE_GAP_THRESHOLD_MS = 3000
const DEFAULT_MAX_SCENE_BYTES = 65536
const LARGE_SCRIPT_WARN_BYTES = 50 * 1024
const LARGE_OBJECT_COUNT_WARN = 200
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
  m7ZIndex: number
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
  /** BAS `def text` 不可在 `set` 中动态变更的样式键（字体 + 描边） */
  immutableKey: string
  hasAnimatedMove: boolean
  hasAnimatedAlpha: boolean
  /** 同时存在二次缓动位移与线性透明度渐变时，需要拆分为独立的正交通道 */
  needsParallel: boolean
  estimatedStepBytes: number
}

interface MergedChain {
  segments: NormalizedSegment[]
  firstStartTime: number
  firstLayer: number
  firstOriginalIndex: number
  lastEndTime: number
  immutableKey: string
  firstText: string
  firstSize: number
  /** 是否存在 `content` 或 `fontSize` 跨段变化（决定是否使用单链瞬变模式） */
  hasTransienceChange: boolean
  needsParallel: boolean
  /** 链内是否出现过 `< 12px` 小字号（规避 BAS v2 瞬变从 `<12px` 切回 `>=12px` 残留 `scale()` 的缺陷） */
  hasSmallFont: boolean
  estimatedBytes: number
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
  easingCss?: string
}

interface ColorStep {
  kind: 'wait' | 'set'
  durationMs: number
  colorHex?: string
  easingCss?: string
}

interface ZIndexStep {
  kind: 'wait' | 'set'
  durationMs: number
  zIndex?: number
  easingCss?: string
}

interface UnifiedAttrs {
  content?: string
  fontSize?: number
  x?: number
  y?: number
  rotateX?: number
  rotateY?: number
  rotateZ?: number
  alpha?: number
  colorHex?: string
  zIndex?: number
}

interface UnifiedStep {
  durationMs: number
  attrs: UnifiedAttrs
  easingCss?: string
}

interface BuiltBasObject {
  varName: string
  chain: MergedChain
  defCode: string
  setCodes: string[]
  relEndMs: number
}

interface CandidateScore {
  breaksPureCss: number
  diffText: number
  diffSize: number
  convertsPureCss: number
  diffCost: number
  gapMs: number
  distPx: number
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

function getUtf8ByteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).length
  }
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

/**
 * XML 模式 9 文本转义：转义 XML 特殊字符并将真实换行统一替换为字面 `\n`。
 */
function escapeXmlTextContent(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\r\n|\r|\n/g, '\\n')
}

/**
 * 扫描线精确计算半开区间 `[startTime, endTime)` 的最大同屏弹幕数
 */
function computeMaxConcurrentCount(segments: readonly NormalizedSegment[]): number {
  if (segments.length === 0) return 0
  const events: Array<{ time: number; delta: number }> = []
  for (let i = 0; i < segments.length; i += 1) {
    events.push({ time: segments[i].startTime, delta: 1 })
    events.push({ time: segments[i].endTime, delta: -1 })
  }
  // 同时间点先出后进（-1 在 +1 之前），与严格非重叠 `prev.endTime <= seg.startTime` 语义一致
  events.sort((a, b) => a.time - b.time || a.delta - b.delta)

  let active = 0
  let maxActive = 0
  for (let i = 0; i < events.length; i += 1) {
    active += events[i].delta
    if (active > maxActive) {
      maxActive = active
    }
  }
  return maxActive
}

function isBetterCandidateScore(next: CandidateScore, best: CandidateScore): boolean {
  if (next.breaksPureCss !== best.breaksPureCss) return next.breaksPureCss < best.breaksPureCss
  if (next.diffText !== best.diffText) return next.diffText < best.diffText
  if (next.diffSize !== best.diffSize) return next.diffSize < best.diffSize
  if (next.convertsPureCss !== best.convertsPureCss) return next.convertsPureCss < best.convertsPureCss
  if (next.diffCost !== best.diffCost) return next.diffCost < best.diffCost
  if (next.gapMs !== best.gapMs) return next.gapMs < best.gapMs
  return next.distPx < best.distPx
}

/**
 * 智能链路合并（区间复用 / 对象池优化）：
 *
 * 在严格保证与 M7 渲染 100% 一致的前提下（零时间重叠、零容差截断、每段严格动态切换 M7 `zIndex`）：
 * 1. 按 BAS `def text` 不可变样式 `(font, stroke)` 分桶。
 * 2. 仅允许严格非重叠衔接（`prev.endTime <= seg.startTime`），绝不截断前段生命周期。
 * 3. 充分利用 BAS `then` 串联自由度：动态更新 `x/y/rotate*`、`alpha`、`color`、`zIndex`，
 *    并在满足 BAS v2 单链瞬变约束（无并发二次位移+线性渐变冲突、无 `<12px -> >=12px` 缩放残留）
 *    时动态复用 `content` 与 `fontSize`，将总对象数压缩逼近最大同屏数。
 * 4. 多个空闲链路可用时，优先衔接同文本/同字号/连续位置与零间隙链路，减少多余属性变更并尽量保持纯 CSS 模式。
 */
function buildMergedChains(
  segments: readonly NormalizedSegment[],
  enabled: boolean,
  maxChainBytes = 0
): MergedChain[] {
  if (!enabled || segments.length <= 1) {
    return segments.map((seg) => ({
      segments: [seg],
      firstStartTime: seg.startTime,
      firstLayer: seg.layer,
      firstOriginalIndex: seg.originalIndex,
      lastEndTime: seg.endTime,
      immutableKey: seg.immutableKey,
      firstText: seg.text,
      firstSize: seg.size,
      hasTransienceChange: false,
      needsParallel: seg.needsParallel,
      hasSmallFont: seg.size < 12,
      estimatedBytes: 240 + seg.estimatedStepBytes,
    }))
  }

  const chains: MergedChain[] = []
  const byImmutableKey = new Map<string, MergedChain[]>()

  for (const seg of segments) {
    const candidates = byImmutableKey.get(seg.immutableKey)
    let bestChain: MergedChain | null = null
    let bestScore: CandidateScore | null = null
    let bestWillVaryTransience = false

    if (candidates && candidates.length > 0) {
      const nextInitPos = getSegmentInitialPosition(seg)

      for (const chain of candidates) {
        const prev = chain.segments[chain.segments.length - 1]

        // 1. 严格非重叠约束：绝不截断前段，确保与 M7 同屏叠画完全一致
        if (prev.endTime > seg.startTime) {
          continue
        }

        // 2. 开启体积分场景时，防止单链膨胀超过单场景上限而无法切分
        if (maxChainBytes > 0 && chain.estimatedBytes + seg.estimatedStepBytes > maxChainBytes) {
          continue
        }

        // 3. BAS v2 瞬变与并行通道互斥约束：
        //    - 改变 content/fontSize 的对象必须编译为单条顶层 then 链（避免多组 animationend 乱序导致瞬变错位）
        //    - 同时含二次位移与线性透明度渐变的段必须拆为并行正交通道
        const willVaryTransience =
          chain.hasTransienceChange ||
          seg.text !== chain.firstText ||
          Math.abs(seg.size - chain.firstSize) >= 1e-4
        const willNeedParallel = chain.needsParallel || seg.needsParallel
        if (willVaryTransience && willNeedParallel) {
          continue
        }

        // 4. BAS v2 小字号瞬变缺陷规避：从 <12px 切回 >=12px 时不会清除旧 scale()
        if (chain.hasSmallFont && seg.size >= 12) {
          continue
        }

        const sameText = prev.text === seg.text
        const sameSize = Math.abs(prev.size - seg.size) < 1e-4
        const gapMs = seg.startTime - prev.endTime
        const prevEndPos = evaluateSegmentPositionAt(prev, prev.endTime)
        const distPx = Math.hypot(nextInitPos.x - prevEndPos.x, nextInitPos.y - prevEndPos.y)
        const samePos = distPx < 1e-4
        const sameRot =
          Math.abs(prev.euler.rotateX - seg.euler.rotateX) < 1e-4 &&
          Math.abs(prev.euler.rotateY - seg.euler.rotateY) < 1e-4 &&
          Math.abs(prev.euler.rotateZ - seg.euler.rotateZ) < 1e-4
        const sameColor = prev.colorHex === seg.colorHex
        const sameAlpha = gapMs === 0 && Math.abs(prev.opacityTo - seg.opacityFrom) < 1e-4
        const sameLayer = prev.layer === seg.layer

        const score: CandidateScore = {
          breaksPureCss: willVaryTransience ? 1 : 0,
          diffText: sameText ? 0 : 1,
          diffSize: sameSize ? 0 : 1,
          convertsPureCss: willVaryTransience && !chain.hasTransienceChange ? 1 : 0,
          diffCost:
            (gapMs === 0 ? 0 : 2) +
            (samePos ? 0 : 2) +
            (sameColor ? 0 : 1) +
            (sameRot ? 0 : 1) +
            (sameAlpha ? 0 : 1) +
            (sameLayer ? 0 : 0.25),
          gapMs,
          distPx,
        }

        if (!bestScore || isBetterCandidateScore(score, bestScore)) {
          bestScore = score
          bestChain = chain
          bestWillVaryTransience = willVaryTransience
        }
      }
    }

    if (bestChain) {
      bestChain.segments.push(seg)
      bestChain.lastEndTime = Math.max(bestChain.lastEndTime, seg.endTime)
      bestChain.hasTransienceChange = bestWillVaryTransience
      bestChain.needsParallel = bestChain.needsParallel || seg.needsParallel
      bestChain.hasSmallFont = bestChain.hasSmallFont || seg.size < 12
      bestChain.estimatedBytes += seg.estimatedStepBytes
    } else {
      const chain: MergedChain = {
        segments: [seg],
        firstStartTime: seg.startTime,
        firstLayer: seg.layer,
        firstOriginalIndex: seg.originalIndex,
        lastEndTime: seg.endTime,
        immutableKey: seg.immutableKey,
        firstText: seg.text,
        firstSize: seg.size,
        hasTransienceChange: false,
        needsParallel: seg.needsParallel,
        hasSmallFont: seg.size < 12,
        estimatedBytes: 240 + seg.estimatedStepBytes,
      }
      chains.push(chain)
      const bucket = byImmutableKey.get(seg.immutableKey)
      if (bucket) {
        bucket.push(chain)
      } else {
        byImmutableKey.set(seg.immutableKey, [chain])
      }
    }
  }

  chains.sort((a, b) =>
    a.firstStartTime - b.firstStartTime ||
    a.firstLayer - b.firstLayer ||
    a.firstOriginalIndex - b.firstOriginalIndex
  )

  return chains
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

function compressChannelSteps<T extends { kind: 'wait' | 'set'; durationMs: number }>(
  rawSteps: T[],
  chainRelEndMs: number,
  cloneHoldStep?: (step: T, durationMs: number) => T
): T[] {
  const merged: T[] = []
  for (const step of rawSteps) {
    if (step.kind === 'wait') {
      const dur = Math.max(0, Math.round(step.durationMs))
      if (dur <= 0) continue
      const prev = merged[merged.length - 1]
      if (prev && prev.kind === 'wait') {
        prev.durationMs += dur
      } else {
        merged.push({ ...step, durationMs: dur })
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

  if (!cloneHoldStep) {
    return merged
  }

  const stabilized: T[] = []
  let elapsedMs = 0
  for (let i = 0; i < merged.length; i += 1) {
    const step = merged[i]
    stabilized.push(step)
    elapsedMs += step.durationMs

    if (step.kind === 'set' && step.durationMs === 0) {
      const next = merged[i + 1]
      if (next && next.kind === 'wait' && next.durationMs > 0) {
        stabilized.push(cloneHoldStep(step, next.durationMs))
        elapsedMs += next.durationMs
        i += 1
      } else if (!next) {
        const remaining = Math.max(0, Math.round(chainRelEndMs - elapsedMs))
        if (remaining > 0) {
          stabilized.push(cloneHoldStep(step, remaining))
          elapsedMs += remaining
        }
      }
    }
  }

  return stabilized
}

function isUnifiedAttrsEmpty(attrs: UnifiedAttrs): boolean {
  return (
    attrs.content === undefined &&
    attrs.fontSize === undefined &&
    attrs.x === undefined &&
    attrs.y === undefined &&
    attrs.rotateX === undefined &&
    attrs.rotateY === undefined &&
    attrs.rotateZ === undefined &&
    attrs.alpha === undefined &&
    attrs.colorHex === undefined &&
    attrs.zIndex === undefined
  )
}

function hasUnifiedCssAttrs(attrs: UnifiedAttrs): boolean {
  return (
    attrs.x !== undefined ||
    attrs.y !== undefined ||
    attrs.rotateX !== undefined ||
    attrs.rotateY !== undefined ||
    attrs.rotateZ !== undefined ||
    attrs.alpha !== undefined ||
    attrs.colorHex !== undefined ||
    attrs.zIndex !== undefined
  )
}

function hasUnifiedTransienceAttrs(attrs: UnifiedAttrs): boolean {
  return attrs.content !== undefined || attrs.fontSize !== undefined
}

/**
 * 压缩单链瞬变步骤：仅合并相邻纯空等待步；严禁裁剪末尾等待（单链总时长直接决定对象寿命）。
 */
function compressUnifiedSteps(rawSteps: UnifiedStep[]): UnifiedStep[] {
  const result: UnifiedStep[] = []
  for (const step of rawSteps) {
    const dur = Math.max(0, Math.round(step.durationMs))
    const empty = isUnifiedAttrsEmpty(step.attrs) && !step.easingCss
    if (empty && dur <= 0) {
      continue
    }
    const prev = result[result.length - 1]
    if (empty && prev && isUnifiedAttrsEmpty(prev.attrs) && !prev.easingCss) {
      prev.durationMs += dur
    } else {
      result.push({
        durationMs: dur,
        attrs: step.attrs,
        ...(step.easingCss ? { easingCss: step.easingCss } : {}),
      })
    }
  }
  return result
}

function buildDefCode(
  chain: MergedChain,
  varName: string,
  firstRelStart: number,
  chainRelEnd: number,
  initPos: { x: number; y: number },
  initAlpha: number,
  screenWidth: number,
  screenHeight: number,
  coordinateMode: BasCoordinateMode,
  includeComments: boolean,
  includeDuration: boolean
): string {
  const firstSeg = chain.segments[0]
  const initEuler = firstSeg.euler
  const defLines: string[] = []

  if (includeComments) {
    if (chain.segments.length > 1) {
      const previewIds = chain.segments.length <= 8
        ? chain.segments.map((s) => `#${s.id}`).join(' -> ')
        : `${chain.segments.slice(0, 4).map((s) => `#${s.id}`).join(' -> ')} -> ... -> #${chain.segments[chain.segments.length - 1].id}`
      const modeLabel = chain.hasTransienceChange ? '单链复用' : '正交通道'
      defLines.push(
        `// M7 合并链 (${chain.segments.length} 段, ${modeLabel}: ${sanitizeBasComment(previewIds)}) [${formatBasTime(firstRelStart)}..${formatBasTime(chainRelEnd)}]`
      )
    } else {
      defLines.push(
        `// M7 #${sanitizeBasComment(firstSeg.id)} layer=${firstSeg.layer} z=${firstSeg.m7ZIndex} [${formatBasTime(firstRelStart)}..${formatBasTime(chainRelEnd)}]`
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
  defLines.push(`    zIndex = ${firstSeg.m7ZIndex}`)
  if (includeDuration) {
    defLines.push(`    duration = ${formatBasTime(chainRelEnd)}`)
  }
  defLines.push(`}`)

  return defLines.join('\n')
}

/**
 * 路径 A：纯 CSS 正交通道编译（无 `content`/`fontSize` 瞬变，100% 支持并行缓动与时间轴 seek）
 * 独立输出最多 4 条正交顶层 `then` 链：`transform`、`alpha`、`color`、`zIndex`。
 */
function buildOrthogonalBasObject(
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

  const defCode = buildDefCode(
    chain,
    varName,
    firstRelStart,
    chainRelEnd,
    initPos,
    initAlpha,
    screenWidth,
    screenHeight,
    coordinateMode,
    includeComments,
    true
  )

  const transformRawSteps: TransformStep[] = []
  let tCursor = 0
  let curX = initPos.x
  let curY = initPos.y
  let curRx = initEuler.rotateX
  let curRy = initEuler.rotateY
  let curRz = initEuler.rotateZ

  const alphaRawSteps: AlphaStep[] = []
  let aCursor = 0
  let curAlpha = initAlpha

  const colorRawSteps: ColorStep[] = []
  let cCursor = 0
  let curColor = firstSeg.colorHex

  const zIndexRawSteps: ZIndexStep[] = []
  let zCursor = 0
  let curZIndex = firstSeg.m7ZIndex

  for (let i = 0; i < chain.segments.length; i += 1) {
    const seg = chain.segments[i]
    const segRelStart = Math.max(0, Math.round(seg.startTime - baseTimeMs))
    const segRelEnd = Math.max(segRelStart + 1, Math.round(seg.endTime - baseTimeMs))
    const segSpan = segRelEnd - segRelStart

    // --- 1. Transform 通道 ---
    const prevRelEnd = i > 0 ? Math.max(0, Math.round(chain.segments[i - 1].endTime - baseTimeMs)) : 0
    if (i > 0 && prevRelEnd > tCursor) {
      transformRawSteps.push({ kind: 'wait', durationMs: prevRelEnd - tCursor })
      tCursor = prevRelEnd
    }

    const segInitPos = getSegmentInitialPosition(seg)
    const segEuler = seg.euler
    const entryAttrs: TransformAttrs = {}
    let hasEntryDiff = false

    if (Math.abs(segInitPos.x - curX) >= 1e-4) { entryAttrs.x = segInitPos.x; hasEntryDiff = true }
    if (Math.abs(segInitPos.y - curY) >= 1e-4) { entryAttrs.y = segInitPos.y; hasEntryDiff = true }
    if (Math.abs(segEuler.rotateX - curRx) >= 1e-4) { entryAttrs.rotateX = segEuler.rotateX; hasEntryDiff = true }
    if (Math.abs(segEuler.rotateY - curRy) >= 1e-4) { entryAttrs.rotateY = segEuler.rotateY; hasEntryDiff = true }
    if (Math.abs(segEuler.rotateZ - curRz) >= 1e-4) { entryAttrs.rotateZ = segEuler.rotateZ; hasEntryDiff = true }

    const commitTransformEntry = () => {
      curX = segInitPos.x
      curY = segInitPos.y
      curRx = segEuler.rotateX
      curRy = segEuler.rotateY
      curRz = segEuler.rotateZ
      hasEntryDiff = false
    }

    if (segRelStart > tCursor) {
      const gapMs = segRelStart - tCursor
      if (i > 0 && hasEntryDiff) {
        // 段间空隙期 alpha=0 不可见，直接在空隙内预置下段起始位姿，免去额外 0s 跳变
        transformRawSteps.push({
          kind: 'set',
          durationMs: gapMs,
          attrs: entryAttrs,
          easingCss: STEP_START_EASING,
        })
        commitTransformEntry()
      } else {
        transformRawSteps.push({ kind: 'wait', durationMs: gapMs })
      }
      tCursor = segRelStart
    }

    const hasMidTeleport =
      seg.moveDuration <= 0 &&
      seg.delay > 0 &&
      seg.delay < segSpan &&
      (Math.abs(seg.endX - segInitPos.x) >= 1e-4 || Math.abs(seg.endY - segInitPos.y) >= 1e-4)

    if (seg.hasAnimatedMove) {
      if (seg.delay > 0) {
        if (hasEntryDiff) {
          transformRawSteps.push({
            kind: 'set',
            durationMs: seg.delay,
            attrs: entryAttrs,
            easingCss: STEP_START_EASING,
          })
          commitTransformEntry()
        } else {
          transformRawSteps.push({ kind: 'wait', durationMs: seg.delay })
        }
        tCursor += seg.delay
      } else if (hasEntryDiff) {
        transformRawSteps.push({ kind: 'set', durationMs: 0, attrs: entryAttrs })
        commitTransformEntry()
      }

      const availMs = Math.max(0, segRelEnd - tCursor)
      if (availMs > 0) {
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

        const moveAttrs: TransformAttrs = {}
        if (Math.abs(targetX - curX) >= 1e-4) {
          moveAttrs.x = targetX
          curX = targetX
        }
        if (Math.abs(targetY - curY) >= 1e-4) {
          moveAttrs.y = targetY
          curY = targetY
        }
        if (moveAttrs.x !== undefined || moveAttrs.y !== undefined) {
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
    } else if (hasMidTeleport) {
      if (hasEntryDiff) {
        transformRawSteps.push({
          kind: 'set',
          durationMs: seg.delay,
          attrs: entryAttrs,
          easingCss: STEP_START_EASING,
        })
        commitTransformEntry()
      } else {
        transformRawSteps.push({ kind: 'wait', durationMs: seg.delay })
      }
      tCursor += seg.delay

      const teleAttrs: TransformAttrs = {}
      if (Math.abs(seg.endX - curX) >= 1e-4) { teleAttrs.x = seg.endX; curX = seg.endX }
      if (Math.abs(seg.endY - curY) >= 1e-4) { teleAttrs.y = seg.endY; curY = seg.endY }
      if (teleAttrs.x !== undefined || teleAttrs.y !== undefined) {
        transformRawSteps.push({
          kind: 'set',
          durationMs: segRelEnd - tCursor,
          attrs: teleAttrs,
          easingCss: STEP_START_EASING,
        })
        tCursor = segRelEnd
      }
    } else if (hasEntryDiff) {
      transformRawSteps.push({
        kind: 'set',
        durationMs: segSpan,
        attrs: entryAttrs,
        easingCss: STEP_START_EASING,
      })
      commitTransformEntry()
      tCursor = segRelEnd
    }

    // --- 2. Alpha 通道 ---
    if (segRelStart > aCursor) {
      const gapMs = segRelStart - aCursor
      if (i > 0 && Math.abs(curAlpha) >= 1e-4) {
        alphaRawSteps.push({
          kind: 'set',
          durationMs: gapMs,
          alpha: 0,
          easingCss: STEP_START_EASING,
        })
        curAlpha = 0
      } else {
        alphaRawSteps.push({ kind: 'wait', durationMs: gapMs })
      }
      aCursor = segRelStart
    }

    if (seg.hasAnimatedAlpha) {
      if (Math.abs(seg.opacityFrom - curAlpha) >= 1e-4) {
        alphaRawSteps.push({ kind: 'set', durationMs: 0, alpha: seg.opacityFrom })
        curAlpha = seg.opacityFrom
      }
      alphaRawSteps.push({ kind: 'set', durationMs: segSpan, alpha: seg.opacityTo })
      curAlpha = seg.opacityTo
      aCursor = segRelEnd
    } else if (Math.abs(seg.opacityFrom - curAlpha) >= 1e-4) {
      alphaRawSteps.push({
        kind: 'set',
        durationMs: segSpan,
        alpha: seg.opacityFrom,
        easingCss: STEP_START_EASING,
      })
      curAlpha = seg.opacityFrom
      aCursor = segRelEnd
    } else {
      alphaRawSteps.push({ kind: 'wait', durationMs: segSpan })
      aCursor = segRelEnd
    }

    // --- 3. Color 通道（离散瞬切，严禁段内跨色渐变） ---
    if (seg.colorHex !== curColor) {
      if (segRelStart > cCursor) {
        colorRawSteps.push({ kind: 'wait', durationMs: segRelStart - cCursor })
        cCursor = segRelStart
      }
      colorRawSteps.push({
        kind: 'set',
        durationMs: segSpan,
        colorHex: seg.colorHex,
        easingCss: STEP_START_EASING,
      })
      curColor = seg.colorHex
      cCursor = segRelEnd
    }

    // --- 4. zIndex 通道（严格按 M7 全局排序动态切换，steps(1,start) 防止整数插值越层） ---
    if (seg.m7ZIndex !== curZIndex) {
      if (segRelStart > zCursor) {
        zIndexRawSteps.push({ kind: 'wait', durationMs: segRelStart - zCursor })
        zCursor = segRelStart
      }
      zIndexRawSteps.push({
        kind: 'set',
        durationMs: segSpan,
        zIndex: seg.m7ZIndex,
        easingCss: STEP_START_EASING,
      })
      curZIndex = seg.m7ZIndex
      zCursor = segRelEnd
    }
  }

  const transformSteps = compressChannelSteps(transformRawSteps, chainRelEnd, (step, dur) => ({
    kind: 'set',
    durationMs: dur,
    attrs: step.attrs ? { ...step.attrs } : undefined,
  }))
  const alphaSteps = compressChannelSteps(alphaRawSteps, chainRelEnd, (step, dur) => ({
    kind: 'set',
    durationMs: dur,
    alpha: step.alpha,
  }))
  const colorSteps = compressChannelSteps(colorRawSteps, chainRelEnd)
  const zIndexSteps = compressChannelSteps(zIndexRawSteps, chainRelEnd)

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
      const easingSuffix = step.easingCss ? `, "${step.easingCss}"` : ''
      return `set ${varName} { alpha = ${formatBasNumber(step.alpha, 4)} } ${formatBasTime(step.durationMs)}${easingSuffix}`
    })
    setCodes.push(parts.join('\nthen '))
  }

  if (colorSteps.length > 0) {
    const parts = colorSteps.map((step) => {
      if (step.kind === 'wait' || !step.colorHex) {
        return `set ${varName} {} ${formatBasTime(step.durationMs)}`
      }
      const easingSuffix = step.easingCss ? `, "${step.easingCss}"` : ''
      return `set ${varName} { color = ${step.colorHex} } ${formatBasTime(step.durationMs)}${easingSuffix}`
    })
    setCodes.push(parts.join('\nthen '))
  }

  if (zIndexSteps.length > 0) {
    const parts = zIndexSteps.map((step) => {
      if (step.kind === 'wait' || step.zIndex === undefined) {
        return `set ${varName} {} ${formatBasTime(step.durationMs)}`
      }
      const easingSuffix = step.easingCss ? `, "${step.easingCss}"` : ''
      return `set ${varName} { zIndex = ${step.zIndex} } ${formatBasTime(step.durationMs)}${easingSuffix}`
    })
    setCodes.push(parts.join('\nthen '))
  }

  return {
    varName,
    chain,
    defCode,
    setCodes,
    relEndMs: chainRelEnd,
  }
}

/**
 * 路径 B：统一单链编译（含 `content` / `fontSize` 瞬变复用）。
 *
 * 严格遵循 BAS v2 `transience(name)` 机制：
 * - 对象仅输出**唯一一条**顶层 `then` 链，且 `def` 省略 `duration`（总时长由单链严格等于 `chainRelEnd` 驱动）
 * - 杜绝并行组与显式 `duration` 导致的 `animationend` 计数错位
 * - 在同一条链内精确驱动 `content`、`fontSize`、`x/y/rotate*`、`alpha`、`color` 与 M7 `zIndex`
 */
function buildUnifiedSingleChainObject(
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

  // 省略 def.duration，避免追加 group=-1 空动画干扰 transience 计数
  const defCode = buildDefCode(
    chain,
    varName,
    firstRelStart,
    chainRelEnd,
    initPos,
    initAlpha,
    screenWidth,
    screenHeight,
    coordinateMode,
    includeComments,
    false
  )

  const rawSteps: UnifiedStep[] = []
  let cursor = 0
  let curX = initPos.x
  let curY = initPos.y
  let curRx = initEuler.rotateX
  let curRy = initEuler.rotateY
  let curRz = initEuler.rotateZ
  let curAlpha = initAlpha
  let curColor = firstSeg.colorHex
  let curZIndex = firstSeg.m7ZIndex
  let curText = firstSeg.text
  let curSize = firstSeg.size

  for (let i = 0; i < chain.segments.length; i += 1) {
    const seg = chain.segments[i]
    const segRelStart = Math.max(0, Math.round(seg.startTime - baseTimeMs))
    const segRelEnd = Math.max(segRelStart + 1, Math.round(seg.endTime - baseTimeMs))
    const segSpan = segRelEnd - segRelStart
    const segInitPos = getSegmentInitialPosition(seg)
    const segEuler = seg.euler

    // 1. 段前空隙
    if (segRelStart > cursor) {
      const gapMs = segRelStart - cursor
      if (i === 0) {
        rawSteps.push({ durationMs: gapMs, attrs: {} })
      } else {
        // 段间空隙期：立即 alpha=0 隐藏，同时在不可见状态下预置下段全部起始属性（含文本/字号/层级/颜色/位姿）
        const gapAttrs: UnifiedAttrs = {}
        if (Math.abs(curAlpha) >= 1e-4) { gapAttrs.alpha = 0; curAlpha = 0 }
        if (seg.text !== curText) { gapAttrs.content = seg.text; curText = seg.text }
        if (Math.abs(seg.size - curSize) >= 1e-4) { gapAttrs.fontSize = seg.size; curSize = seg.size }
        if (Math.abs(segInitPos.x - curX) >= 1e-4) { gapAttrs.x = segInitPos.x; curX = segInitPos.x }
        if (Math.abs(segInitPos.y - curY) >= 1e-4) { gapAttrs.y = segInitPos.y; curY = segInitPos.y }
        if (Math.abs(segEuler.rotateX - curRx) >= 1e-4) { gapAttrs.rotateX = segEuler.rotateX; curRx = segEuler.rotateX }
        if (Math.abs(segEuler.rotateY - curRy) >= 1e-4) { gapAttrs.rotateY = segEuler.rotateY; curRy = segEuler.rotateY }
        if (Math.abs(segEuler.rotateZ - curRz) >= 1e-4) { gapAttrs.rotateZ = segEuler.rotateZ; curRz = segEuler.rotateZ }
        if (seg.colorHex !== curColor) { gapAttrs.colorHex = seg.colorHex; curColor = seg.colorHex }
        if (seg.m7ZIndex !== curZIndex) { gapAttrs.zIndex = seg.m7ZIndex; curZIndex = seg.m7ZIndex }

        rawSteps.push({
          durationMs: gapMs,
          attrs: gapAttrs,
          easingCss: hasUnifiedCssAttrs(gapAttrs) ? STEP_START_EASING : undefined,
        })
      }
      cursor = segRelStart
    }

    // 2. 段起点差量属性
    const entryAttrs: UnifiedAttrs = {}
    if (seg.text !== curText) { entryAttrs.content = seg.text; curText = seg.text }
    if (Math.abs(seg.size - curSize) >= 1e-4) { entryAttrs.fontSize = seg.size; curSize = seg.size }
    if (Math.abs(segInitPos.x - curX) >= 1e-4) { entryAttrs.x = segInitPos.x; curX = segInitPos.x }
    if (Math.abs(segInitPos.y - curY) >= 1e-4) { entryAttrs.y = segInitPos.y; curY = segInitPos.y }
    if (Math.abs(segEuler.rotateX - curRx) >= 1e-4) { entryAttrs.rotateX = segEuler.rotateX; curRx = segEuler.rotateX }
    if (Math.abs(segEuler.rotateY - curRy) >= 1e-4) { entryAttrs.rotateY = segEuler.rotateY; curRy = segEuler.rotateY }
    if (Math.abs(segEuler.rotateZ - curRz) >= 1e-4) { entryAttrs.rotateZ = segEuler.rotateZ; curRz = segEuler.rotateZ }
    if (Math.abs(seg.opacityFrom - curAlpha) >= 1e-4) { entryAttrs.alpha = seg.opacityFrom; curAlpha = seg.opacityFrom }
    if (seg.colorHex !== curColor) { entryAttrs.colorHex = seg.colorHex; curColor = seg.colorHex }
    if (seg.m7ZIndex !== curZIndex) { entryAttrs.zIndex = seg.m7ZIndex; curZIndex = seg.m7ZIndex }

    let hasCssEntry = hasUnifiedCssAttrs(entryAttrs)
    let hasTransienceEntry = hasUnifiedTransienceAttrs(entryAttrs)

    const hasMidTeleport =
      seg.moveDuration <= 0 &&
      seg.delay > 0 &&
      seg.delay < segSpan &&
      (Math.abs(seg.endX - curX) >= 1e-4 || Math.abs(seg.endY - curY) >= 1e-4)

    // 3. 段内执行（已由建链约束保证 !seg.needsParallel，不会同时存在二次位移与线性透明度渐变）
    if (seg.hasAnimatedAlpha) {
      if (hasCssEntry) {
        rawSteps.push({ durationMs: 0, attrs: entryAttrs })
        hasCssEntry = false
        hasTransienceEntry = false
      }

      if (hasMidTeleport) {
        const midAlpha = clamp01(seg.opacityFrom + (seg.opacityTo - seg.opacityFrom) * (seg.delay / segSpan))
        const part1Attrs: UnifiedAttrs = hasTransienceEntry
          ? { ...entryAttrs, alpha: midAlpha }
          : { alpha: midAlpha }
        rawSteps.push({ durationMs: seg.delay, attrs: part1Attrs })
        cursor += seg.delay

        const teleAttrs: UnifiedAttrs = {}
        if (Math.abs(seg.endX - curX) >= 1e-4) { teleAttrs.x = seg.endX; curX = seg.endX }
        if (Math.abs(seg.endY - curY) >= 1e-4) { teleAttrs.y = seg.endY; curY = seg.endY }
        if (!isUnifiedAttrsEmpty(teleAttrs)) {
          rawSteps.push({ durationMs: 0, attrs: teleAttrs })
        }

        rawSteps.push({ durationMs: segRelEnd - cursor, attrs: { alpha: seg.opacityTo } })
        curAlpha = seg.opacityTo
        cursor = segRelEnd
      } else {
        const fadeAttrs: UnifiedAttrs = hasTransienceEntry
          ? { ...entryAttrs, alpha: seg.opacityTo }
          : { alpha: seg.opacityTo }
        rawSteps.push({ durationMs: segSpan, attrs: fadeAttrs })
        curAlpha = seg.opacityTo
        cursor = segRelEnd
      }
    } else if (seg.hasAnimatedMove) {
      if (seg.delay > 0) {
        rawSteps.push({
          durationMs: seg.delay,
          attrs: entryAttrs,
          easingCss: hasCssEntry ? STEP_START_EASING : undefined,
        })
        cursor += seg.delay
        hasCssEntry = false
        hasTransienceEntry = false
      } else if (hasCssEntry) {
        rawSteps.push({ durationMs: 0, attrs: entryAttrs })
        hasCssEntry = false
        hasTransienceEntry = false
      }

      const availMs = Math.max(0, segRelEnd - cursor)
      if (availMs > 0) {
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

        const moveAttrs: UnifiedAttrs = hasTransienceEntry ? { ...entryAttrs } : {}
        if (Math.abs(targetX - curX) >= 1e-4) {
          moveAttrs.x = targetX
          curX = targetX
        }
        if (Math.abs(targetY - curY) >= 1e-4) {
          moveAttrs.y = targetY
          curY = targetY
        }
        const bezier = getQuadraticCubicBezier(seg.easing, clipRatio)
        rawSteps.push({
          durationMs: actualDur,
          attrs: moveAttrs,
          easingCss: hasUnifiedCssAttrs(moveAttrs) ? bezier.css : undefined,
        })
        cursor += actualDur
      }

      if (segRelEnd > cursor) {
        rawSteps.push({ durationMs: segRelEnd - cursor, attrs: {} })
        cursor = segRelEnd
      }
    } else if (hasMidTeleport) {
      rawSteps.push({
        durationMs: seg.delay,
        attrs: entryAttrs,
        easingCss: hasCssEntry ? STEP_START_EASING : undefined,
      })
      cursor += seg.delay

      const teleAttrs: UnifiedAttrs = {}
      if (Math.abs(seg.endX - curX) >= 1e-4) { teleAttrs.x = seg.endX; curX = seg.endX }
      if (Math.abs(seg.endY - curY) >= 1e-4) { teleAttrs.y = seg.endY; curY = seg.endY }
      rawSteps.push({
        durationMs: segRelEnd - cursor,
        attrs: teleAttrs,
        easingCss: hasUnifiedCssAttrs(teleAttrs) ? STEP_START_EASING : undefined,
      })
      cursor = segRelEnd
    } else {
      rawSteps.push({
        durationMs: segSpan,
        attrs: entryAttrs,
        easingCss: hasCssEntry ? STEP_START_EASING : undefined,
      })
      cursor = segRelEnd
    }
  }

  const steps = compressUnifiedSteps(rawSteps)
  const parts = steps.map((step) => {
    const attrParts: string[] = []
    if (step.attrs.content !== undefined) {
      attrParts.push(`content = "${escapeBasString(step.attrs.content)}"`)
    }
    if (step.attrs.fontSize !== undefined) {
      attrParts.push(`fontSize = ${formatFontSizeValue(step.attrs.fontSize, screenWidth, coordinateMode)}`)
    }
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
    if (step.attrs.alpha !== undefined) {
      attrParts.push(`alpha = ${formatBasNumber(step.attrs.alpha, 4)}`)
    }
    if (step.attrs.colorHex !== undefined) {
      attrParts.push(`color = ${step.attrs.colorHex}`)
    }
    if (step.attrs.zIndex !== undefined) {
      attrParts.push(`zIndex = ${step.attrs.zIndex}`)
    }
    const body = attrParts.length > 0 ? `{ ${attrParts.join(' ')} }` : '{}'
    const easingSuffix = step.easingCss ? `, "${step.easingCss}"` : ''
    return `set ${varName} ${body} ${formatBasTime(step.durationMs)}${easingSuffix}`
  })

  return {
    varName,
    chain,
    defCode,
    setCodes: parts.length > 0 ? [parts.join('\nthen ')] : [],
    relEndMs: chainRelEnd,
  }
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
  if (chain.hasTransienceChange) {
    return buildUnifiedSingleChainObject(
      chain,
      varName,
      baseTimeMs,
      screenWidth,
      screenHeight,
      coordinateMode,
      includeComments,
      clippedMotionIds
    )
  }
  return buildOrthogonalBasObject(
    chain,
    varName,
    baseTimeMs,
    screenWidth,
    screenHeight,
    coordinateMode,
    includeComments,
    clippedMotionIds
  )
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
 * 在执行链路合并前先按静默间隔切分时间窗，防止长空隙两侧被对象复用跨窗桥接。
 */
function splitSegmentsBySilenceGap(
  segments: readonly NormalizedSegment[],
  sceneGapThresholdMs: number
): NormalizedSegment[][] {
  if (segments.length === 0) return []
  if (sceneGapThresholdMs <= 0) return [[...segments]]

  const windows: NormalizedSegment[][] = []
  let currentWindow: NormalizedSegment[] = []
  let currentMaxEnd = -Infinity

  for (const seg of segments) {
    if (currentWindow.length === 0) {
      currentWindow.push(seg)
      currentMaxEnd = seg.endTime
      continue
    }
    if (seg.startTime - currentMaxEnd >= sceneGapThresholdMs) {
      windows.push(currentWindow)
      currentWindow = [seg]
      currentMaxEnd = seg.endTime
    } else {
      currentWindow.push(seg)
      currentMaxEnd = Math.max(currentMaxEnd, seg.endTime)
    }
  }

  if (currentWindow.length > 0) {
    windows.push(currentWindow)
  }
  return windows
}

/**
 * 构建链路并按静默间隔与单脚本字节上限拆分为多个场景窗口
 */
function buildScenePartitions(
  segments: readonly NormalizedSegment[],
  mergeChains: boolean,
  splitEnabled: boolean,
  timeOrigin: BasTimeOriginMode,
  sceneGapThresholdMs: number,
  maxSceneBytes: number,
  screenWidth: number,
  screenHeight: number,
  coordinateMode: BasCoordinateMode,
  includeComments: boolean
): Array<{ chains: MergedChain[]; baseTimeMs: number }> {
  if (segments.length === 0) {
    return []
  }

  if (!splitEnabled) {
    const chains = buildMergedChains(segments, mergeChains, 0)
    const baseTimeMs = timeOrigin === 'relative'
      ? Math.max(0, Math.round(chains[0].firstStartTime))
      : 0
    return [{ chains, baseTimeMs }]
  }

  const windows = splitSegmentsBySilenceGap(segments, sceneGapThresholdMs)
  const maxChainBytes = maxSceneBytes > 0 ? Math.max(1024, maxSceneBytes - 512) : 0
  const groups: MergedChain[][] = []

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

  for (const windowSegments of windows) {
    const windowChains = buildMergedChains(windowSegments, mergeChains, maxChainBytes)
    if (maxSceneBytes <= 0) {
      groups.push(windowChains)
      continue
    }

    let currentGroup: MergedChain[] = []
    let currentEstimatedBytes = 0

    for (const chain of windowChains) {
      if (currentGroup.length === 0) {
        currentGroup.push(chain)
        currentEstimatedBytes = 256 + estimateChainBytes(chain, Math.max(0, Math.round(chain.firstStartTime)))
        continue
      }
      const groupBaseMs = Math.max(0, Math.round(currentGroup[0].firstStartTime))
      const nextBytes = estimateChainBytes(chain, groupBaseMs)
      if (currentEstimatedBytes + nextBytes > maxSceneBytes) {
        groups.push(currentGroup)
        currentGroup = [chain]
        currentEstimatedBytes = 256 + estimateChainBytes(chain, Math.max(0, Math.round(chain.firstStartTime)))
      } else {
        currentGroup.push(chain)
        currentEstimatedBytes += nextBytes
      }
    }

    if (currentGroup.length > 0) {
      groups.push(currentGroup)
    }
  }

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

    const hasAnimatedMove =
      moveDuration > 0 &&
      delay < duration &&
      (Math.abs(endX - startX) >= 1e-4 || Math.abs(endY - startY) >= 1e-4)
    const hasAnimatedAlpha = Math.abs(opacityTo - opacityFrom) >= 1e-4
    const needsParallel = hasAnimatedMove && hasAnimatedAlpha
    const immutableKey = `${font}\0${stroke ? 1 : 0}`
    const estimatedStepBytes = 140 + getUtf8ByteLength(text)

    normalizedSegments.push({
      id,
      originalIndex: i,
      layer,
      m7ZIndex: 0,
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
      immutableKey,
      hasAnimatedMove,
      hasAnimatedAlpha,
      needsParallel,
      estimatedStepBytes,
    })
  }

  // 严格按 M7 渲染层级排序：(startTime ASC, layer ASC, originalIndex ASC) 并赋予全局唯一 m7ZIndex
  normalizedSegments.sort((a, b) =>
    a.startTime - b.startTime ||
    a.layer - b.layer ||
    a.originalIndex - b.originalIndex
  )
  for (let i = 0; i < normalizedSegments.length; i += 1) {
    normalizedSegments[i].m7ZIndex = i + 1
  }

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
        maxConcurrentCount: 0,
        reductionPercent: 0,
        baseTimeMs: 0,
        totalDurationMs: 0,
        scriptByteSize: getUtf8ByteLength(emptyOutput),
        sceneCount: 0,
      },
      diagnostics,
    }
  }

  const maxConcurrentCount = computeMaxConcurrentCount(normalizedSegments)

  const scenePartitions = buildScenePartitions(
    normalizedSegments,
    mergeChains,
    splitScenes,
    timeOrigin,
    sceneGapThresholdMs,
    maxSceneBytes,
    screenWidth,
    screenHeight,
    coordinateMode,
    includeComments
  )

  const allChains = scenePartitions.flatMap((part) => part.chains)
  const transienceChainCount = allChains.filter((c) => c.hasTransienceChange).length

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
  const basObjectCount = allChains.length
  const mergedChainCount = allChains.filter((c) => c.segments.length > 1).length
  const reductionPercent = exportedSourceCount > 0
    ? Number((((exportedSourceCount - basObjectCount) / exportedSourceCount) * 100).toFixed(1))
    : 0
  const baseTimeMs = scenes[0]?.baseTimeMs ?? 0
  const maxAbsEnd = normalizedSegments.reduce((max, s) => Math.max(max, s.endTime), 0)
  const totalDurationMs = Math.max(0, Math.round(maxAbsEnd - baseTimeMs))
  const scriptByteSize = getUtf8ByteLength(output)

  // ── 收集结构化诊断提示 ──
  if (transienceChainCount > 0) {
    diagnostics.push({
      level: 'info',
      message: `智能链路合并已对 ${transienceChainCount} 个对象启用单链动态文本/字号复用（无并行通道干扰）；正常连贯播放与 M7 完全一致，注意在播放器中直接拖拽进度条（seek）至链路中后段时，浏览器可能跳过前置动画的瞬变事件。`,
    })
  }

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
      message: `当前单个 BAS 脚本包含 ${basObjectCount} 个对象节点（峰值同屏 ${maxConcurrentCount} 条），同屏或高频播放可能增加浏览器重绘开销，建议开启链路合并或按场景拆分。`,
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
      maxConcurrentCount,
      reductionPercent,
      baseTimeMs,
      totalDurationMs,
      scriptByteSize,
      sceneCount: scenes.length,
    },
    diagnostics,
  }
}
