import type { DanmakuItem } from '../../core/danmaku/danmaku.ts'
import { formatFontFamilyForCanvas } from '../../core/render/danmakuRenderer.ts'
import { M7_RULES, normalizeColor, roundOpacityValue } from '../common/validation.ts'

export type CharArtMode = 'block' | 'triangle' | 'ascii' | 'color'
export type ColorGlyphStyle = 'block' | 'triangle' | 'ascii'
export type ColorPackingStrategy = 'palette-layer' | 'rect-merge'
export type DitherMethod = 'none' | 'floyd-steinberg' | 'bayer'
export type SourceMaskMode = 'auto' | 'alpha' | 'luma'
export type TextGradientDirection = 'none' | 'horizontal' | 'vertical' | 'diagonal'

export interface AsciiCharsetPreset {
  id: string
  label: string
  chars: string
}

export const ASCII_CHARSET_PRESETS: readonly AsciiCharsetPreset[] = [
  { id: 'standard', label: '标准 10 级', chars: '@%#*+=-:. ' },
  { id: 'contrast', label: '高对比 9 级', chars: '@#S%?*+:. ' },
  { id: 'detailed', label: '精细 70 级', chars: '$@B%8&WM#*oahkbdpqwmZO0QLCJUYXzcvunxrjft/\\|()1{}[]?-_+~<>i!lI;:,"^`\'. ' },
  { id: 'minimal', label: '极简 6 级', chars: '#+=:. ' },
  { id: 'hanzi', label: '汉字密度', chars: '龘靐鬱靈國回口十厂一　' },
]

export const BLOCK_CHAR = '█'
export const FULL_SPACE = '\u3000'
export const HALF_SPACE = ' '
export const TRIANGLE_CHARS = ['◣', '◥', '◤', '◢'] as const
export type TriangleChar = (typeof TRIANGLE_CHARS)[number]

export interface SourceBitmap {
  width: number
  height: number
  data: Uint8ClampedArray
  hasAlpha: boolean
}

export interface FontMetrics {
  font: string
  size: number
  blockWidth: number
  triangleWidth: number
  fullSpaceWidth: number
  halfSpaceWidth: number
  asciiWidth: number
  asciiMonospace: boolean
  lineHeight: number
  canMergeHalfSpaces: boolean
  blockMatchesFullSpace: boolean
  triangleMatchesBlock: boolean
  supportsHalfStepBlock: boolean
}

export interface TextSourceOptions {
  text: string
  font: string
  bold: boolean
  italic: boolean
  letterSpacing: number
  lineHeight: number
  color: string
  gradientDirection: TextGradientDirection
  gradientEndColor: string
}

export interface CharArtOptions {
  mode: CharArtMode
  colorGlyphStyle: ColorGlyphStyle
  colorPacking: ColorPackingStrategy
  columns: number
  autoRows: boolean
  rows: number
  aspectAdjust: number
  halfStepAlign: boolean
  threshold: number
  invert: boolean
  dither: DitherMethod
  ditherStrength: number
  triangleSensitivity: number
  asciiCharset: string
  brightness: number
  contrast: number
  alphaCutoff: number
  trimEmptyBorder: boolean
  sourceMaskMode: SourceMaskMode
  colorCount: number
  excludedColors: string[]
  autoRemoveBg: boolean
  bgTolerance: number
  useBaseBackdrop: boolean
  dualToneDiagonals: boolean
  mergeHalfSpaces: boolean
  trimTrailingSpaces: boolean
  tightLeftCrop: boolean
  maxCharsPerEntity: number
  outputFont: string
  outputSize: number
  outputColor: string
  outputStroke: boolean
  outputOpacity: number
  centerOnCanvas: boolean
  originX: number
  originY: number
  screenWidth: number
  screenHeight: number
  startTime: number
  duration: number
  baseLayer: number
  allowNegativeValues: boolean
}

export interface PaletteSwatch {
  hex: string
  r: number
  g: number
  b: number
  count: number
  ratio: number
  excluded: boolean
}

export interface CharArtStats {
  entityCount: number
  totalChars: number
  maxEntityChars: number
  exceedsLimitCount: number
  savedChars: number
  gridCols: number
  gridRows: number
  artWidthPx: number
  artHeightPx: number
  colorCountUsed: number
  warnings: string[]
}

export interface CharArtResult {
  danmakus: DanmakuItem[]
  plainText: string
  palette: PaletteSwatch[]
  stats: CharArtStats
  metrics: FontMetrics
}

export interface PositionedGlyph {
  xPx: number
  ch: string
  widthPx: number
}

type RgbColor = { r: number; g: number; b: number }
type LabColor = { l: number; a: number; b: number }
type PaletteEntry = RgbColor & {
  lab: LabColor
  hex: string
  count: number
  excluded: boolean
}

const BAYER_4X4: readonly (readonly number[])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
]

const SUB_GRID = 4

// Exact 4x4 sub-pixel coverage masks (each sums to exactly 8.0 / 16 = 0.5000)
// Coordinate (sx, sy) has center u = (sx + 0.5) / 4, v = (sy + 0.5) / 4
function buildTriangleMask(kind: TriangleChar): Float32Array {
  const mask = new Float32Array(SUB_GRID * SUB_GRID)
  for (let sy = 0; sy < SUB_GRID; sy += 1) {
    for (let sx = 0; sx < SUB_GRID; sx += 1) {
      let cov = 0
      if (kind === '◣') {
        // Lower-left: u <= v  <=>  sx <= sy
        cov = sx < sy ? 1 : sx === sy ? 0.5 : 0
      } else if (kind === '◥') {
        // Upper-right: u >= v  <=>  sx >= sy
        cov = sx > sy ? 1 : sx === sy ? 0.5 : 0
      } else if (kind === '◤') {
        // Upper-left: u + v <= 1  <=>  sx + sy <= SUB_GRID - 1
        const sum = sx + sy
        const diag = SUB_GRID - 1
        cov = sum < diag ? 1 : sum === diag ? 0.5 : 0
      } else {
        // Lower-right '◢': u + v >= 1  <=>  sx + sy >= SUB_GRID - 1
        const sum = sx + sy
        const diag = SUB_GRID - 1
        cov = sum > diag ? 1 : sum === diag ? 0.5 : 0
      }
      mask[sy * SUB_GRID + sx] = cov
    }
  }
  return mask
}

const TRIANGLE_MASKS: Readonly<Record<TriangleChar, Float32Array>> = {
  '◣': buildTriangleMask('◣'),
  '◥': buildTriangleMask('◥'),
  '◤': buildTriangleMask('◤'),
  '◢': buildTriangleMask('◢'),
}

const ADJACENT_TRIANGLES: Readonly<Record<TriangleChar, readonly [TriangleChar, TriangleChar]>> = {
  '◣': ['◤', '◢'],
  '◥': ['◤', '◢'],
  '◤': ['◣', '◥'],
  '◢': ['◣', '◥'],
}

let cachedMeasureCanvas: HTMLCanvasElement | null = null
let cachedMeasureCtx: CanvasRenderingContext2D | null = null

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') {
    return null
  }
  if (!cachedMeasureCanvas) {
    cachedMeasureCanvas = document.createElement('canvas')
    cachedMeasureCanvas.width = 4
    cachedMeasureCanvas.height = 4
    cachedMeasureCtx = cachedMeasureCanvas.getContext('2d')
  }
  return cachedMeasureCtx
}

export function createDefaultTextSourceOptions(): TextSourceOptions {
  return {
    text: 'M7弹幕',
    font: 'SimHei',
    bold: false,
    italic: false,
    letterSpacing: 2,
    lineHeight: 1.15,
    color: '#FFFFFF',
    gradientDirection: 'horizontal',
    gradientEndColor: '#4EC9B0',
  }
}

export function createDefaultCharArtOptions(overrides: Partial<CharArtOptions> = {}): CharArtOptions {
  return {
    mode: 'block',
    colorGlyphStyle: 'block',
    colorPacking: 'palette-layer',
    columns: 40,
    autoRows: true,
    rows: 14,
    aspectAdjust: 1,
    halfStepAlign: true,
    threshold: 128,
    invert: false,
    dither: 'none',
    ditherStrength: 0.75,
    triangleSensitivity: 0.55,
    asciiCharset: ASCII_CHARSET_PRESETS[0].chars,
    brightness: 0,
    contrast: 0,
    alphaCutoff: 64,
    trimEmptyBorder: true,
    sourceMaskMode: 'auto',
    colorCount: 10,
    excludedColors: [],
    autoRemoveBg: false,
    bgTolerance: 18,
    useBaseBackdrop: true,
    dualToneDiagonals: true,
    mergeHalfSpaces: true,
    trimTrailingSpaces: true,
    tightLeftCrop: true,
    maxCharsPerEntity: 255,
    outputFont: 'SimHei',
    outputSize: 24,
    outputColor: '#FFFFFF',
    outputStroke: false,
    outputOpacity: 1,
    centerOnCanvas: true,
    originX: 0,
    originY: 0,
    screenWidth: 800,
    screenHeight: 450,
    startTime: 0,
    duration: 2000,
    baseLayer: 0,
    allowNegativeValues: false,
    ...overrides,
  }
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.max(min, Math.min(max, value))
}

function clampByte(value: number): number {
  if (!Number.isFinite(value)) return 0
  return value <= 0 ? 0 : value >= 255 ? 255 : Math.round(value)
}

function formatCoordinate(value: number, allowNegative: boolean): number {
  if (!Number.isFinite(value)) return 0
  let v = allowNegative ? value : Math.max(0, value)
  // Avoid (0, 1) fractional values which Bilibili XML import treats as ratio coordinates
  if (v > 0 && v < 1) {
    v = Math.round(v)
  } else if (Math.abs(v - Math.round(v)) < 0.05) {
    v = Math.round(v)
  } else {
    v = Math.round(v * 100) / 100
  }
  return v === 0 ? 0 : v
}

function rgbToHex(r: number, g: number, b: number): string {
  const hex = ((clampByte(r) << 16) | (clampByte(g) << 8) | clampByte(b))
    .toString(16)
    .padStart(6, '0')
    .toUpperCase()
  return `#${hex}`
}

function srgbToLinear(c: number): number {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

export function rgbToLab(r: number, g: number, b: number): LabColor {
  const rl = srgbToLinear(r)
  const gl = srgbToLinear(g)
  const bl = srgbToLinear(b)

  const x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047
  const y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.072175) / 1.0
  const z = (rl * 0.0193339 + gl * 0.119192 + bl * 0.9503041) / 1.08883

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const fx = f(x)
  const fy = f(y)
  const fz = f(z)

  return {
    l: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz),
  }
}

function labDistSq(a: LabColor, b: LabColor): number {
  const dl = a.l - b.l
  const da = a.a - b.a
  const db = a.b - b.b
  return dl * dl + da * da + db * db
}

export function isSpaceChar(ch: string): boolean {
  return ch === HALF_SPACE || ch === FULL_SPACE
}

export function splitChars(str: string): string[] {
  return Array.from(str)
}

/**
 * Measures real glyph advance widths in `bold <size>px <font>` matching DanmakuLayer.vue.
 * Falls back to accurate Windows font metrics in non-DOM runtimes (e.g. Node tests).
 */
export function measureFontMetrics(
  font: string,
  size: number,
  asciiCharset: string = ASCII_CHARSET_PRESETS[0].chars
): FontMetrics {
  const safeSize = clamp(Math.round(Number(size) || 24), M7_RULES.size.min, M7_RULES.size.max)
  const safeFont = String(font || 'SimHei').trim() || 'SimHei'
  const ctx = getMeasureContext()

  const measureChar = (ch: string): number => {
    if (!ctx) return 0
    const repeat = 16
    const w = ctx.measureText(ch.repeat(repeat)).width
    return Number.isFinite(w) && w > 0 ? w / repeat : 0
  }

  let blockWidth: number
  let triangleWidth: number
  let fullSpaceWidth: number
  let halfSpaceWidth: number
  let asciiWidth: number
  let asciiMonospace: boolean

  const nonSpaceAscii = splitChars(asciiCharset).filter((ch) => !isSpaceChar(ch))

  if (ctx) {
    ctx.font = `bold ${safeSize}px ${formatFontFamilyForCanvas(safeFont)}`
    blockWidth = measureChar(BLOCK_CHAR) || safeSize
    const triWidths = TRIANGLE_CHARS.map((ch) => measureChar(ch)).filter((w) => w > 0)
    triangleWidth = triWidths.length
      ? triWidths.reduce((sum, w) => sum + w, 0) / triWidths.length
      : blockWidth
    fullSpaceWidth = measureChar(FULL_SPACE) || safeSize
    halfSpaceWidth = measureChar(HALF_SPACE) || fullSpaceWidth / 2

    if (nonSpaceAscii.length > 0) {
      const unique = Array.from(new Set(nonSpaceAscii))
      const widths = unique.map((ch) => measureChar(ch)).filter((w) => w > 0)
      if (widths.length > 0) {
        const minW = Math.min(...widths)
        const maxW = Math.max(...widths)
        asciiWidth = widths.reduce((sum, w) => sum + w, 0) / widths.length
        asciiMonospace = asciiWidth > 0 && (maxW - minW) / asciiWidth <= 0.1
      } else {
        asciiWidth = halfSpaceWidth
        asciiMonospace = true
      }
    } else {
      asciiWidth = halfSpaceWidth
      asciiMonospace = true
    }
  } else {
    const lower = safeFont.toLowerCase()
    const isYaHei = lower.includes('yahei') || lower.includes('微软雅黑')
    const isConsolas = lower.includes('consolas') || lower.includes('courier') || lower.includes('monospace')
    if (isYaHei) {
      blockWidth = safeSize * 0.7085
      triangleWidth = safeSize * 0.6001
      fullSpaceWidth = safeSize
      halfSpaceWidth = safeSize * 0.2979
      const isHanzi = nonSpaceAscii.some((ch) => ch.charCodeAt(0) > 0x2e80)
      asciiWidth = isHanzi ? safeSize : safeSize * 0.62
      asciiMonospace = isHanzi
    } else if (isConsolas) {
      blockWidth = safeSize * 0.55
      triangleWidth = safeSize * 0.55
      fullSpaceWidth = safeSize
      halfSpaceWidth = safeSize * 0.55
      asciiWidth = safeSize * 0.55
      asciiMonospace = true
    } else {
      // SimHei / SimSun / NSimSun / FangSong
      blockWidth = safeSize
      triangleWidth = safeSize
      fullSpaceWidth = safeSize
      halfSpaceWidth = safeSize * 0.5
      const isHanzi = nonSpaceAscii.some((ch) => ch.charCodeAt(0) > 0x2e80)
      asciiWidth = isHanzi ? safeSize : safeSize * 0.5
      asciiMonospace = true
    }
  }

  const canMergeHalfSpaces =
    fullSpaceWidth > 0 &&
    halfSpaceWidth > 0 &&
    Math.abs(fullSpaceWidth - 2 * halfSpaceWidth) / fullSpaceWidth <= 0.08
  const blockMatchesFullSpace =
    fullSpaceWidth > 0 &&
    Math.abs(blockWidth - fullSpaceWidth) / fullSpaceWidth <= 0.08
  const triangleMatchesBlock =
    blockWidth > 0 &&
    Math.abs(triangleWidth - blockWidth) / blockWidth <= 0.08
  const supportsHalfStepBlock =
    canMergeHalfSpaces &&
    halfSpaceWidth > 0 &&
    Math.abs(blockWidth / halfSpaceWidth - 2) <= 0.22

  return {
    font: safeFont,
    size: safeSize,
    blockWidth,
    triangleWidth,
    fullSpaceWidth,
    halfSpaceWidth,
    asciiWidth,
    asciiMonospace,
    lineHeight: safeSize,
    canMergeHalfSpaces,
    blockMatchesFullSpace,
    triangleMatchesBlock,
    supportsHalfStepBlock,
  }
}

/**
 * Compresses space runs inside multiline text:
 * - Optionally trims trailing half/full spaces from each line
 * - Optionally merges every pair of half-width spaces ('  ') into one full-width space ('\u3000')
 */
export function optimizeArtTextSpaces(
  text: string,
  options: { mergeHalfSpaces: boolean; trimTrailingSpaces: boolean }
): { text: string; savedChars: number } {
  const lines = text.split('\n')
  let savedChars = 0
  const outLines = lines.map((rawLine) => {
    let line = rawLine
    if (options.trimTrailingSpaces) {
      const trimmed = line.replace(/[ \u3000]+$/g, '')
      savedChars += line.length - trimmed.length
      line = trimmed
    }
    if (options.mergeHalfSpaces) {
      line = line.replace(/[ \u3000]+/g, (run) => {
        let halfUnits = 0
        for (let i = 0; i < run.length; i += 1) {
          halfUnits += run[i] === FULL_SPACE ? 2 : 1
        }
        const merged = FULL_SPACE.repeat(Math.floor(halfUnits / 2)) + HALF_SPACE.repeat(halfUnits % 2)
        if (merged.length < run.length) {
          savedChars += run.length - merged.length
        }
        return merged
      })
    }
    return line
  })
  return { text: outLines.join('\n'), savedChars }
}

/**
 * Computes minimum-character combination of full-width ('\u3000') and half-width (' ') spaces
 * that best approximates `gapPx` for the measured font metrics.
 */
export function buildGapSpaces(
  gapPx: number,
  metrics: FontMetrics,
  mergeHalfSpaces: boolean
): { text: string; width: number; error: number; rawHalfEquivalent: number } {
  if (!Number.isFinite(gapPx) || gapPx <= 0) {
    return { text: '', width: 0, error: 0, rawHalfEquivalent: 0 }
  }

  const wFull = Math.max(1e-3, metrics.fullSpaceWidth)
  const wHalf = Math.max(1e-3, metrics.halfSpaceWidth)
  const rawHalfEquivalent = Math.max(0, Math.round(gapPx / wHalf))

  if (metrics.canMergeHalfSpaces) {
    const halfUnits = rawHalfEquivalent
    if (!mergeHalfSpaces) {
      const width = halfUnits * wHalf
      return {
        text: HALF_SPACE.repeat(halfUnits),
        width,
        error: Math.abs(width - gapPx),
        rawHalfEquivalent: halfUnits,
      }
    }
    const fullCount = Math.floor(halfUnits / 2)
    const halfCount = halfUnits % 2
    const width = fullCount * wFull + halfCount * wHalf
    return {
      text: FULL_SPACE.repeat(fullCount) + HALF_SPACE.repeat(halfCount),
      width,
      error: Math.abs(width - gapPx),
      rawHalfEquivalent: halfUnits,
    }
  }

  if (!mergeHalfSpaces) {
    const h = rawHalfEquivalent
    const width = h * wHalf
    return {
      text: HALF_SPACE.repeat(h),
      width,
      error: Math.abs(width - gapPx),
      rawHalfEquivalent: h,
    }
  }

  const maxFull = Math.ceil(gapPx / wFull) + 1
  let bestFull = 0
  let bestHalf = rawHalfEquivalent
  let bestErr = Math.abs(bestHalf * wHalf - gapPx)
  let bestChars = bestHalf
  const tieEps = wHalf * 0.12

  for (let f = 0; f <= maxFull; f += 1) {
    const rem = gapPx - f * wFull
    const approxH = Math.max(0, Math.round(rem / wHalf))
    for (let dh = -1; dh <= 1; dh += 1) {
      const h = approxH + dh
      if (h < 0) continue
      const width = f * wFull + h * wHalf
      const err = Math.abs(width - gapPx)
      const chars = f + h
      if (
        err + tieEps < bestErr ||
        (Math.abs(err - bestErr) <= tieEps && (chars < bestChars || (chars === bestChars && err < bestErr)))
      ) {
        bestErr = err
        bestFull = f
        bestHalf = h
        bestChars = chars
      }
    }
  }

  return {
    text: FULL_SPACE.repeat(bestFull) + HALF_SPACE.repeat(bestHalf),
    width: bestFull * wFull + bestHalf * wHalf,
    error: bestErr,
    rawHalfEquivalent,
  }
}

function buildPositionedRowText(
  glyphs: readonly PositionedGlyph[],
  entityLeftPx: number,
  metrics: FontMetrics,
  mergeHalfSpaces: boolean,
  trimTrailingSpaces: boolean,
  gridWidthPx: number
): { text: string; savedChars: number } {
  if (glyphs.length === 0) {
    if (trimTrailingSpaces || gridWidthPx <= 0) {
      return { text: '', savedChars: 0 }
    }
    const pad = buildGapSpaces(Math.max(0, gridWidthPx - entityLeftPx), metrics, mergeHalfSpaces)
    return { text: pad.text, savedChars: Math.max(0, pad.rawHalfEquivalent - pad.text.length) }
  }

  let out = ''
  let cursorPx = 0
  let savedChars = 0
  const minGapPx = metrics.halfSpaceWidth * 0.35

  for (let i = 0; i < glyphs.length; i += 1) {
    const g = glyphs[i]
    const targetOffset = Math.max(0, g.xPx - entityLeftPx)
    const gap = targetOffset - cursorPx
    if (gap > minGapPx) {
      const sp = buildGapSpaces(gap, metrics, mergeHalfSpaces)
      out += sp.text
      cursorPx += sp.width
      if (sp.rawHalfEquivalent > sp.text.length) {
        savedChars += sp.rawHalfEquivalent - sp.text.length
      }
    }
    out += g.ch
    cursorPx += g.widthPx
  }

  if (trimTrailingSpaces) {
    const trailingPx = Math.max(0, gridWidthPx - (entityLeftPx + cursorPx))
    if (trailingPx > minGapPx) {
      const trailingSp = buildGapSpaces(trailingPx, metrics, mergeHalfSpaces)
      savedChars += trailingSp.text.length
    }
  } else {
    const trailingPx = Math.max(0, gridWidthPx - (entityLeftPx + cursorPx))
    if (trailingPx > minGapPx) {
      const trailingSp = buildGapSpaces(trailingPx, metrics, mergeHalfSpaces)
      out += trailingSp.text
      if (trailingSp.rawHalfEquivalent > trailingSp.text.length) {
        savedChars += trailingSp.rawHalfEquivalent - trailingSp.text.length
      }
    }
  }

  return { text: out, savedChars }
}

interface PackRowsConfig {
  originX: number
  originY: number
  gridWidthPx: number
  font: string
  size: number
  color: string
  stroke: boolean
  opacity: number
  startTime: number
  duration: number
  layer: number
  maxCharsPerEntity: number
  mergeHalfSpaces: boolean
  trimTrailingSpaces: boolean
  tightLeftCrop: boolean
  allowNegativeValues: boolean
}

function makeDanmakuItem(
  text: string,
  x: number,
  y: number,
  config: Pick<
    PackRowsConfig,
    'font' | 'size' | 'color' | 'stroke' | 'opacity' | 'startTime' | 'duration' | 'layer' | 'allowNegativeValues'
  >
): DanmakuItem {
  const safeX = formatCoordinate(x, config.allowNegativeValues)
  const safeY = formatCoordinate(y, config.allowNegativeValues)
  const safeOpacity = roundOpacityValue(clamp(config.opacity, 0, 1))
  const safeDuration = Math.max(1, Math.round(config.duration))
  const safeStart = Math.max(0, Math.round(config.startTime))
  return {
    id: '',
    layer: Math.max(0, Math.round(config.layer)),
    startTime: safeStart,
    content: {
      text,
      font: config.font,
      size: clamp(Math.round(config.size), M7_RULES.size.min, M7_RULES.size.max),
      color: normalizeColor(config.color) ?? '#FFFFFF',
      stroke: Boolean(config.stroke),
    },
    transform: {
      start: { x: safeX, y: safeY },
      end: { x: safeX, y: safeY },
      zRotate: 0,
      yRotate: 0,
    },
    opacity: {
      from: safeOpacity,
      to: safeOpacity,
    },
    animation: {
      duration: safeDuration,
      moveDuration: 0,
      delay: 0,
      easing: 'speedup',
    },
  }
}

/**
 * Packs a multi-row positioned glyph grid into the minimum number of M7 danmaku entities
 * while strictly respecting `maxCharsPerEntity` (default 255) and omitting empty borders/trailing spaces.
 */
export function packRowsIntoDanmakus(
  rows: readonly (readonly PositionedGlyph[])[],
  metrics: FontMetrics,
  config: PackRowsConfig
): { danmakus: DanmakuItem[]; savedChars: number } {
  const limit = config.maxCharsPerEntity > 0 ? Math.max(10, Math.floor(config.maxCharsPerEntity)) : Infinity
  const danmakus: DanmakuItem[] = []
  let totalSavedChars = 0

  let firstRow = 0
  while (firstRow < rows.length && rows[firstRow].length === 0) firstRow += 1
  let lastRow = rows.length - 1
  while (lastRow >= firstRow && rows[lastRow].length === 0) lastRow -= 1
  if (firstRow > lastRow) {
    return { danmakus: [], savedChars: 0 }
  }

  const renderRange = (rStart: number, rEnd: number) => {
    let effectiveEnd = rEnd
    while (effectiveEnd > rStart && rows[effectiveEnd].length === 0) {
      effectiveEnd -= 1
    }
    let minLeftPx = Infinity
    if (config.tightLeftCrop) {
      for (let r = rStart; r <= effectiveEnd; r += 1) {
        const row = rows[r]
        if (row.length > 0 && row[0].xPx < minLeftPx) {
          minLeftPx = row[0].xPx
        }
      }
    }
    if (!Number.isFinite(minLeftPx) || minLeftPx < 0) {
      minLeftPx = 0
    }

    const lines: string[] = []
    let saved = 0
    for (let r = rStart; r <= effectiveEnd; r += 1) {
      const row = rows[r]
      const built = buildPositionedRowText(
        row,
        minLeftPx,
        metrics,
        config.mergeHalfSpaces,
        config.trimTrailingSpaces,
        config.gridWidthPx
      )
      lines.push(built.text)
      saved += built.savedChars
      if (config.tightLeftCrop && row.length > 0 && minLeftPx > metrics.halfSpaceWidth * 0.35) {
        const croppedSp = buildGapSpaces(minLeftPx, metrics, config.mergeHalfSpaces)
        saved += croppedSp.text.length
      }
    }
    return {
      text: lines.join('\n'),
      minLeftPx,
      effectiveEnd,
      savedChars: saved,
    }
  }

  const emitSingleWideRow = (rowIndex: number) => {
    const row = rows[rowIndex]
    let startIdx = 0
    while (startIdx < row.length) {
      const segLeftPx = config.tightLeftCrop ? row[startIdx].xPx : startIdx === 0 ? 0 : row[startIdx].xPx
      let endIdx = startIdx
      let bestText = row[startIdx].ch
      let bestSaved = 0
      while (endIdx < row.length) {
        const slice = row.slice(startIdx, endIdx + 1)
        const built = buildPositionedRowText(
          slice,
          segLeftPx,
          metrics,
          config.mergeHalfSpaces,
          true,
          config.gridWidthPx
        )
        if (built.text.length > limit && endIdx > startIdx) {
          break
        }
        bestText = built.text
        bestSaved = built.savedChars
        endIdx += 1
        if (built.text.length >= limit) {
          break
        }
      }
      if (config.tightLeftCrop && segLeftPx > metrics.halfSpaceWidth * 0.35) {
        bestSaved += buildGapSpaces(segLeftPx, metrics, config.mergeHalfSpaces).text.length
      }
      danmakus.push(
        makeDanmakuItem(
          bestText,
          config.originX + segLeftPx,
          config.originY + rowIndex * metrics.lineHeight,
          config
        )
      )
      totalSavedChars += bestSaved
      startIdx = Math.max(startIdx + 1, endIdx)
    }
  }

  let r = firstRow
  while (r <= lastRow) {
    while (r <= lastRow && rows[r].length === 0) r += 1
    if (r > lastRow) break

    const single = renderRange(r, r)
    if (single.text.length > limit) {
      emitSingleWideRow(r)
      r += 1
      continue
    }

    if (!Number.isFinite(limit)) {
      const all = renderRange(r, lastRow)
      danmakus.push(
        makeDanmakuItem(
          all.text,
          config.originX + all.minLeftPx,
          config.originY + r * metrics.lineHeight,
          config
        )
      )
      totalSavedChars += all.savedChars
      break
    }

    // Grow greedily to pack maximum consecutive rows into this single entity
    let bestEnd = r
    let bestRendered = single
    let probe = r + 1
    while (probe <= lastRow) {
      const candidate = renderRange(r, probe)
      if (candidate.text.length <= limit) {
        bestEnd = probe
        bestRendered = candidate
        probe += 1
      } else {
        break
      }
    }

    danmakus.push(
      makeDanmakuItem(
        bestRendered.text,
        config.originX + bestRendered.minLeftPx,
        config.originY + r * metrics.lineHeight,
        config
      )
    )
    totalSavedChars += bestRendered.savedChars
    r = Math.max(bestEnd, bestRendered.effectiveEnd) + 1
  }

  return { danmakus, savedChars: totalSavedChars }
}

/**
 * Estimates the dominant background color along the image border for optional background removal.
 */
function detectBorderBackgroundColor(bitmap: SourceBitmap, alphaCutoff: number): RgbColor | null {
  const { width, height, data } = bitmap
  if (width <= 0 || height <= 0) return null
  const buckets = new Map<number, { count: number; r: number; g: number; b: number }>()
  let opaqueBorderCount = 0

  const addPixel = (x: number, y: number) => {
    const idx = (y * width + x) * 4
    const a = data[idx + 3]
    if (a < alphaCutoff) return
    opaqueBorderCount += 1
    const r = data[idx]
    const g = data[idx + 1]
    const b = data[idx + 2]
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
    const entry = buckets.get(key)
    if (entry) {
      entry.count += 1
      entry.r += r
      entry.g += g
      entry.b += b
    } else {
      buckets.set(key, { count: 1, r, g, b })
    }
  }

  for (let x = 0; x < width; x += 1) {
    addPixel(x, 0)
    if (height > 1) addPixel(x, height - 1)
  }
  for (let y = 1; y < height - 1; y += 1) {
    addPixel(0, y)
    if (width > 1) addPixel(width - 1, y)
  }

  if (opaqueBorderCount === 0) return null
  let best: { count: number; r: number; g: number; b: number } | null = null
  for (const entry of buckets.values()) {
    if (!best || entry.count > best.count) best = entry
  }
  if (!best) return null
  return {
    r: Math.round(best.r / best.count),
    g: Math.round(best.g / best.count),
    b: Math.round(best.b / best.count),
  }
}

export function preprocessSourceBitmap(bitmap: SourceBitmap, options: CharArtOptions): SourceBitmap {
  const { width, height, data } = bitmap
  const out = new Uint8ClampedArray(data.length)
  const brightnessOffset = clamp(options.brightness, -100, 100) * 2.55
  const cVal = clamp(options.contrast, -100, 100)
  const contrastFactor = (259 * (cVal + 255)) / (255 * (259 - cVal))
  const alphaCutoff = clamp(Math.round(options.alphaCutoff), 1, 255)

  const bgRgb = options.autoRemoveBg ? detectBorderBackgroundColor(bitmap, alphaCutoff) : null
  const bgLab = bgRgb ? rgbToLab(bgRgb.r, bgRgb.g, bgRgb.b) : null
  const bgTolSq = Math.max(0, options.bgTolerance) * Math.max(0, options.bgTolerance)

  let hasTransparent = false

  for (let i = 0; i < data.length; i += 4) {
    let a = data[i + 3]
    if (a < alphaCutoff) {
      out[i] = 0
      out[i + 1] = 0
      out[i + 2] = 0
      out[i + 3] = 0
      hasTransparent = true
      continue
    }

    const rRaw = data[i]
    const gRaw = data[i + 1]
    const bRaw = data[i + 2]

    if (bgLab) {
      const pxLab = rgbToLab(rRaw, gRaw, bRaw)
      if (labDistSq(pxLab, bgLab) <= bgTolSq) {
        out[i] = 0
        out[i + 1] = 0
        out[i + 2] = 0
        out[i + 3] = 0
        hasTransparent = true
        continue
      }
    }

    const r = clampByte(contrastFactor * (rRaw - 128) + 128 + brightnessOffset)
    const g = clampByte(contrastFactor * (gRaw - 128) + 128 + brightnessOffset)
    const b = clampByte(contrastFactor * (bRaw - 128) + 128 + brightnessOffset)
    out[i] = r
    out[i + 1] = g
    out[i + 2] = b
    out[i + 3] = a
  }

  let processed: SourceBitmap = { width, height, data: out, hasAlpha: hasTransparent }
  if (options.trimEmptyBorder && hasTransparent) {
    processed = trimTransparentBitmap(processed, alphaCutoff)
  }
  return processed
}

export function trimTransparentBitmap(bitmap: SourceBitmap, alphaCutoff = 16): SourceBitmap {
  const { width, height, data } = bitmap
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1

  for (let y = 0; y < height; y += 1) {
    const rowOff = y * width * 4
    for (let x = 0; x < width; x += 1) {
      if (data[rowOff + x * 4 + 3] >= alphaCutoff) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return bitmap
  }
  if (minX === 0 && minY === 0 && maxX === width - 1 && maxY === height - 1) {
    return bitmap
  }

  const newW = maxX - minX + 1
  const newH = maxY - minY + 1
  const cropped = new Uint8ClampedArray(newW * newH * 4)
  for (let y = 0; y < newH; y += 1) {
    const srcStart = ((minY + y) * width + minX) * 4
    const dstStart = y * newW * 4
    cropped.set(data.subarray(srcStart, srcStart + newW * 4), dstStart)
  }
  return { width: newW, height: newH, data: cropped, hasAlpha: bitmap.hasAlpha }
}

/**
 * Area-averages source bitmap into an RGBA float buffer of target dimensions `targetW x targetH`.
 */
function resampleBitmapRgba(
  bitmap: SourceBitmap,
  targetW: number,
  targetH: number
): { r: Float32Array; g: Float32Array; b: Float32Array; a: Float32Array } {
  const total = targetW * targetH
  const rOut = new Float32Array(total)
  const gOut = new Float32Array(total)
  const bOut = new Float32Array(total)
  const aOut = new Float32Array(total)

  const { width, height, data } = bitmap
  const scaleX = width / targetW
  const scaleY = height / targetH

  for (let ty = 0; ty < targetH; ty += 1) {
    const y0 = ty * scaleY
    const y1 = (ty + 1) * scaleY
    const syStart = Math.max(0, Math.floor(y0))
    const syEnd = Math.min(height - 1, Math.floor(Math.max(y0, y1 - 1e-6)))

    for (let tx = 0; tx < targetW; tx += 1) {
      const x0 = tx * scaleX
      const x1 = (tx + 1) * scaleX
      const sxStart = Math.max(0, Math.floor(x0))
      const sxEnd = Math.min(width - 1, Math.floor(Math.max(x0, x1 - 1e-6)))

      let sumA = 0
      let sumWeight = 0
      let sumR = 0
      let sumG = 0
      let sumB = 0

      for (let sy = syStart; sy <= syEnd; sy += 1) {
        const wy = Math.min(sy + 1, y1) - Math.max(sy, y0)
        if (wy <= 0) continue
        const rowOff = sy * width * 4
        for (let sx = sxStart; sx <= sxEnd; sx += 1) {
          const wx = Math.min(sx + 1, x1) - Math.max(sx, x0)
          if (wx <= 0) continue
          const w = wx * wy
          const idx = rowOff + sx * 4
          const alpha = data[idx + 3] / 255
          sumWeight += w
          sumA += alpha * w
          sumR += data[idx] * alpha * w
          sumG += data[idx + 1] * alpha * w
          sumB += data[idx + 2] * alpha * w
        }
      }

      const outIdx = ty * targetW + tx
      if (sumWeight > 0) {
        const avgAlpha = sumA / sumWeight
        aOut[outIdx] = avgAlpha
        if (sumA > 1e-6) {
          rOut[outIdx] = sumR / sumA
          gOut[outIdx] = sumG / sumA
          bOut[outIdx] = sumB / sumA
        }
      }
    }
  }

  return { r: rOut, g: gOut, b: bOut, a: aOut }
}

function decideUseAlphaMask(bitmap: SourceBitmap, mode: SourceMaskMode): boolean {
  if (mode === 'alpha') return true
  if (mode === 'luma') return false
  if (!bitmap.hasAlpha) return false
  // Auto mode: if at least 5% of pixels are transparent, treat alpha silhouette as foreground mask
  const totalPixels = bitmap.width * bitmap.height
  if (totalPixels === 0) return false
  let transparentCount = 0
  const step = Math.max(1, Math.floor(totalPixels / 4096))
  let sampled = 0
  for (let p = 0; p < totalPixels; p += step) {
    sampled += 1
    if (bitmap.data[p * 4 + 3] < 64) transparentCount += 1
  }
  return sampled > 0 && transparentCount / sampled >= 0.05
}

/**
 * Converts RGBA resampled buffers into normalized foreground intensity in [0, 1].
 */
function buildForegroundIntensity(
  rgba: { r: Float32Array; g: Float32Array; b: Float32Array; a: Float32Array },
  useAlphaMask: boolean,
  invert: boolean
): Float32Array {
  const len = rgba.a.length
  const out = new Float32Array(len)
  for (let i = 0; i < len; i += 1) {
    let val: number
    if (useAlphaMask) {
      val = rgba.a[i]
    } else {
      const luma = (0.299 * rgba.r[i] + 0.587 * rgba.g[i] + 0.114 * rgba.b[i]) / 255
      val = luma * rgba.a[i]
    }
    out[i] = clamp(invert ? 1 - val : val, 0, 1)
  }
  return out
}

function remapByThreshold(intensity: Float32Array, threshold: number): Float32Array {
  const t = clamp(threshold / 255, 0.01, 0.99)
  const out = new Float32Array(intensity.length)
  for (let i = 0; i < intensity.length; i += 1) {
    const v = intensity[i]
    // Piecewise linear remap so threshold maps to exact 0.50 decision midpoint
    if (v <= t) {
      out[i] = (v / t) * 0.5
    } else {
      out[i] = 0.5 + ((v - t) / (1 - t)) * 0.5
    }
  }
  return out
}

function applyMonochromeDither(
  values: Float32Array,
  width: number,
  height: number,
  method: DitherMethod,
  strength: number
): Uint8Array {
  const out = new Uint8Array(width * height)
  const s = clamp(strength, 0, 1)

  if (method === 'bayer') {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const idx = y * width + x
        const bayerVal = (BAYER_4X4[y & 3][x & 3] + 0.5) / 16 - 0.5
        out[idx] = values[idx] + bayerVal * s >= 0.5 ? 1 : 0
      }
    }
    return out
  }

  if (method === 'floyd-steinberg') {
    const buf = new Float32Array(values)
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const idx = y * width + x
        const oldVal = buf[idx]
        const newVal = oldVal >= 0.5 ? 1 : 0
        out[idx] = newVal
        const err = (oldVal - newVal) * s
        if (x + 1 < width) buf[idx + 1] += err * (7 / 16)
        if (y + 1 < height) {
          if (x > 0) buf[idx + width - 1] += err * (3 / 16)
          buf[idx + width] += err * (5 / 16)
          if (x + 1 < width) buf[idx + width + 1] += err * (1 / 16)
        }
      }
    }
    return out
  }

  for (let i = 0; i < values.length; i += 1) {
    out[i] = values[i] >= 0.5 ? 1 : 0
  }
  return out
}

/**
 * Evaluates a 4x4 sub-pixel foreground cell against `{ empty, █, ◣, ◥, ◤, ◢ }`.
 * Includes diagonal confidence gating so straight vertical/horizontal walls remain clean `█`.
 */
function pickBestMonochromeCellGlyph(
  subVals: Float32Array,
  allowTriangles: boolean,
  triangleSensitivity: number
): { ch: string | null; error: number } {
  let errEmpty = 0
  let errBlock = 0
  for (let i = 0; i < 16; i += 1) {
    const v = subVals[i]
    errEmpty += v * v
    const d = 1 - v
    errBlock += d * d
  }

  let bestCh: string | null = errBlock < errEmpty ? BLOCK_CHAR : null
  let bestErr = errBlock < errEmpty ? errBlock : errEmpty

  if (!allowTriangles) {
    return { ch: bestCh, error: bestErr }
  }

  const triErrors: Record<TriangleChar, number> = { '◣': 0, '◥': 0, '◤': 0, '◢': 0 }
  let bestTri: TriangleChar = '◣'
  let bestTriErr = Infinity

  for (const kind of TRIANGLE_CHARS) {
    const mask = TRIANGLE_MASKS[kind]
    let err = 0
    for (let i = 0; i < 16; i += 1) {
      const d = subVals[i] - mask[i]
      err += d * d
    }
    triErrors[kind] = err
    if (err < bestTriErr) {
      bestTriErr = err
      bestTri = kind
    }
  }

  // Diagonal confidence check: on a vertical/horizontal edge, bestTri ties with an adjacent triangle
  const [adjA, adjB] = ADJACENT_TRIANGLES[bestTri]
  const minAdjErr = Math.min(triErrors[adjA], triErrors[adjB])
  const sens = clamp(triangleSensitivity, 0, 1)
  const requiredGainRatio = 0.88 - (1 - sens) * 0.35 // sens=1 -> 0.88, sens=0.5 -> 0.705, sens=0 -> 0.53
  const minAdjSeparation = (1 - sens) * 1.4 + 0.35

  if (bestTriErr < bestErr * requiredGainRatio && minAdjErr - bestTriErr >= minAdjSeparation) {
    return { ch: bestTri, error: bestTriErr }
  }

  return { ch: bestCh, error: bestErr }
}

/**
 * 1D Dynamic Programming row solver for half-step horizontal alignment (0.5-cell precision).
 * Places full-width glyphs (spanning 2 half-cells) and half-width spaces (1 half-cell)
 * to minimize total squared sub-pixel coverage error.
 */
function solveHalfStepRow(
  subCoverage: Float32Array,
  subWidth: number,
  row: number,
  halfCols: number,
  halfStepPx: number,
  glyphWidthPx: number,
  allowTriangles: boolean,
  triangleSensitivity: number
): PositionedGlyph[] {
  const dp = new Float64Array(halfCols + 1)
  const prevStep = new Int8Array(halfCols + 1)
  const chosenGlyph: Array<string | null> = new Array(halfCols + 1).fill(null)
  dp.fill(Infinity)
  dp[0] = 0

  const cellBuf = new Float32Array(16)
  const rowSubStart = row * SUB_GRID

  for (let u = 0; u < halfCols; u += 1) {
    const baseCost = dp[u]
    if (!Number.isFinite(baseCost)) continue

    // Transition 1: empty half-cell (advances by 1 half-col = 2 sub-pixels wide x 4 tall)
    let emptyHalfCost = 0
    const sx0 = u * 2
    for (let sy = 0; sy < SUB_GRID; sy += 1) {
      const off = (rowSubStart + sy) * subWidth + sx0
      const v0 = subCoverage[off]
      const v1 = subCoverage[off + 1]
      emptyHalfCost += v0 * v0 + v1 * v1
    }
    const nextEmpty = baseCost + emptyHalfCost
    if (nextEmpty < dp[u + 1]) {
      dp[u + 1] = nextEmpty
      prevStep[u + 1] = 1
      chosenGlyph[u + 1] = null
    }

    // Transition 2: full glyph (advances by 2 half-cols = 4x4 sub-pixels)
    if (u + 2 <= halfCols) {
      for (let sy = 0; sy < SUB_GRID; sy += 1) {
        const off = (rowSubStart + sy) * subWidth + sx0
        const dst = sy * SUB_GRID
        cellBuf[dst] = subCoverage[off]
        cellBuf[dst + 1] = subCoverage[off + 1]
        cellBuf[dst + 2] = subCoverage[off + 2]
        cellBuf[dst + 3] = subCoverage[off + 3]
      }
      const picked = pickBestMonochromeCellGlyph(cellBuf, allowTriangles, triangleSensitivity)
      if (picked.ch !== null) {
        // Tiny tie-breaker keeps deterministic preference for clean empty when exact tie
        const nextGlyphCost = baseCost + picked.error + 1e-4
        if (nextGlyphCost < dp[u + 2]) {
          dp[u + 2] = nextGlyphCost
          prevStep[u + 2] = 2
          chosenGlyph[u + 2] = picked.ch
        }
      }
    }
  }

  const result: PositionedGlyph[] = []
  let cur = halfCols
  while (cur > 0) {
    const step = prevStep[cur]
    const ch = chosenGlyph[cur]
    if (step === 2 && ch !== null) {
      result.push({
        xPx: (cur - 2) * halfStepPx,
        ch,
        widthPx: glyphWidthPx,
      })
      cur -= 2
    } else {
      cur -= 1
    }
  }
  result.reverse()
  return result
}

function resolveGridDimensions(
  bitmap: SourceBitmap,
  options: CharArtOptions,
  cellWidthPx: number,
  cellHeightPx: number
): { cols: number; rows: number } {
  const cols = clamp(Math.round(options.columns || 24), 4, 240)
  if (!options.autoRows) {
    return { cols, rows: clamp(Math.round(options.rows || 12), 1, 200) }
  }
  const aspectAdjust = clamp(options.aspectAdjust || 1, 0.3, 3)
  const srcAspect = bitmap.height / Math.max(1, bitmap.width)
  const cellAspect = cellWidthPx / Math.max(1, cellHeightPx)
  const computedRows = Math.round(cols * srcAspect * cellAspect * aspectAdjust)
  return { cols, rows: clamp(computedRows, 1, 180) }
}

/**
 * Deterministic CIE Lab K-Means++ color quantizer using 5-bit RGB histogram bucketing.
 */
export function quantizePaletteLab(
  rgba: { r: Float32Array; g: Float32Array; b: Float32Array; a: Float32Array },
  k: number,
  alphaCutoffNorm: number
): PaletteEntry[] {
  const targetK = clamp(Math.round(k), 2, 32)
  const buckets = new Map<number, { count: number; r: number; g: number; b: number }>()
  let totalOpaque = 0

  for (let i = 0; i < rgba.a.length; i += 1) {
    if (rgba.a[i] < alphaCutoffNorm) continue
    totalOpaque += 1
    const r = clampByte(rgba.r[i])
    const g = clampByte(rgba.g[i])
    const b = clampByte(rgba.b[i])
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
    const entry = buckets.get(key)
    if (entry) {
      entry.count += 1
      entry.r += r
      entry.g += g
      entry.b += b
    } else {
      buckets.set(key, { count: 1, r, g, b })
    }
  }

  if (totalOpaque === 0 || buckets.size === 0) {
    return []
  }

  const samples = Array.from(buckets.values()).map((b) => {
    const r = b.r / b.count
    const g = b.g / b.count
    const bl = b.b / b.count
    return {
      weight: b.count,
      r,
      g,
      b: bl,
      lab: rgbToLab(r, g, bl),
    }
  })
  samples.sort((a, b) => b.weight - a.weight)

  if (samples.length <= targetK) {
    return samples.map((s) => {
      const r = clampByte(s.r)
      const g = clampByte(s.g)
      const b = clampByte(s.b)
      return {
        r,
        g,
        b,
        lab: rgbToLab(r, g, b),
        hex: rgbToHex(r, g, b),
        count: s.weight,
        excluded: false,
      }
    })
  }

  // Deterministic K-Means++ seeding: pick heaviest color first, then farthest weighted point
  const centers: LabColor[] = [{ ...samples[0].lab }]
  const minDistSq = new Float64Array(samples.length)
  for (let i = 0; i < samples.length; i += 1) {
    minDistSq[i] = labDistSq(samples[i].lab, centers[0])
  }

  while (centers.length < targetK) {
    let bestIdx = 0
    let bestScore = -1
    for (let i = 0; i < samples.length; i += 1) {
      // Dampen weight via sqrt so vivid smaller accent features (e.g. eyes/ribbons) still get a palette slot
      const score = minDistSq[i] * Math.sqrt(samples[i].weight)
      if (score > bestScore) {
        bestScore = score
        bestIdx = i
      }
    }
    if (bestScore <= 1e-6) break
    const chosen = { ...samples[bestIdx].lab }
    centers.push(chosen)
    for (let i = 0; i < samples.length; i += 1) {
      const d = labDistSq(samples[i].lab, chosen)
      if (d < minDistSq[i]) minDistSq[i] = d
    }
  }

  const numC = centers.length
  const assign = new Int32Array(samples.length)

  for (let iter = 0; iter < 16; iter += 1) {
    let changed = false
    for (let i = 0; i < samples.length; i += 1) {
      let bestC = 0
      let bestD = Infinity
      for (let c = 0; c < numC; c += 1) {
        const d = labDistSq(samples[i].lab, centers[c])
        if (d < bestD) {
          bestD = d
          bestC = c
        }
      }
      if (assign[i] !== bestC) {
        assign[i] = bestC
        changed = true
      }
    }

    const sumL = new Float64Array(numC)
    const sumA = new Float64Array(numC)
    const sumB = new Float64Array(numC)
    const sumW = new Float64Array(numC)
    for (let i = 0; i < samples.length; i += 1) {
      const c = assign[i]
      const w = samples[i].weight
      sumW[c] += w
      sumL[c] += samples[i].lab.l * w
      sumA[c] += samples[i].lab.a * w
      sumB[c] += samples[i].lab.b * w
    }
    for (let c = 0; c < numC; c += 1) {
      if (sumW[c] > 0) {
        centers[c] = { l: sumL[c] / sumW[c], a: sumA[c] / sumW[c], b: sumB[c] / sumW[c] }
      }
    }
    if (!changed) break
  }

  // Compute exact weighted RGB average per cluster & deduplicate identical hex codes
  const clusterR = new Float64Array(numC)
  const clusterG = new Float64Array(numC)
  const clusterB = new Float64Array(numC)
  const clusterW = new Float64Array(numC)
  for (let i = 0; i < samples.length; i += 1) {
    const c = assign[i]
    const w = samples[i].weight
    clusterW[c] += w
    clusterR[c] += samples[i].r * w
    clusterG[c] += samples[i].g * w
    clusterB[c] += samples[i].b * w
  }

  const byHex = new Map<string, PaletteEntry>()
  for (let c = 0; c < numC; c += 1) {
    if (clusterW[c] <= 0) continue
    const r = clampByte(clusterR[c] / clusterW[c])
    const g = clampByte(clusterG[c] / clusterW[c])
    const b = clampByte(clusterB[c] / clusterW[c])
    const hex = rgbToHex(r, g, b)
    const existing = byHex.get(hex)
    if (existing) {
      existing.count += clusterW[c]
    } else {
      byHex.set(hex, {
        r,
        g,
        b,
        lab: rgbToLab(r, g, b),
        hex,
        count: clusterW[c],
        excluded: false,
      })
    }
  }

  return Array.from(byHex.values()).sort((a, b) => b.count - a.count)
}

function findNearestPaletteIndex(lab: LabColor, palette: readonly PaletteEntry[]): number {
  let best = 0
  let bestD = Infinity
  for (let i = 0; i < palette.length; i += 1) {
    const d = labDistSq(lab, palette[i].lab)
    if (d < bestD) {
      bestD = d
      best = i
    }
  }
  return best
}

function quantizeColorGridWithDither(
  rgba: { r: Float32Array; g: Float32Array; b: Float32Array; a: Float32Array },
  cols: number,
  rows: number,
  palette: readonly PaletteEntry[],
  alphaCutoffNorm: number,
  dither: DitherMethod,
  ditherStrength: number
): Int16Array {
  const grid = new Int16Array(cols * rows)
  grid.fill(-1)
  if (palette.length === 0) return grid

  const s = clamp(ditherStrength, 0, 1)

  if (dither === 'floyd-steinberg') {
    const rBuf = new Float32Array(rgba.r)
    const gBuf = new Float32Array(rgba.g)
    const bBuf = new Float32Array(rgba.b)
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const idx = y * cols + x
        if (rgba.a[idx] < alphaCutoffNorm) continue
        const r = clamp(rBuf[idx], 0, 255)
        const g = clamp(gBuf[idx], 0, 255)
        const b = clamp(bBuf[idx], 0, 255)
        const pIdx = findNearestPaletteIndex(rgbToLab(r, g, b), palette)
        grid[idx] = palette[pIdx].excluded ? -1 : pIdx
        const target = palette[pIdx]
        const er = (r - target.r) * s
        const eg = (g - target.g) * s
        const eb = (b - target.b) * s
        const spread = (nx: number, ny: number, factor: number) => {
          if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) return
          const nIdx = ny * cols + nx
          if (rgba.a[nIdx] < alphaCutoffNorm) return
          rBuf[nIdx] += er * factor
          gBuf[nIdx] += eg * factor
          bBuf[nIdx] += eb * factor
        }
        spread(x + 1, y, 7 / 16)
        spread(x - 1, y + 1, 3 / 16)
        spread(x, y + 1, 5 / 16)
        spread(x + 1, y + 1, 1 / 16)
      }
    }
    return grid
  }

  const bayerAmp = dither === 'bayer' ? 42 * s : 0
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const idx = y * cols + x
      if (rgba.a[idx] < alphaCutoffNorm) continue
      const offset = bayerAmp > 0 ? ((BAYER_4X4[y & 3][x & 3] + 0.5) / 16 - 0.5) * bayerAmp : 0
      const r = clamp(rgba.r[idx] + offset, 0, 255)
      const g = clamp(rgba.g[idx] + offset, 0, 255)
      const b = clamp(rgba.b[idx] + offset, 0, 255)
      const pIdx = findNearestPaletteIndex(rgbToLab(r, g, b), palette)
      grid[idx] = palette[pIdx].excluded ? -1 : pIdx
    }
  }
  return grid
}

/**
 * Painter's-order greedy 2D maximal rectangle packing for zero-space seamless block color art.
 * Each rectangle is emitted as a solid `"███\n███"` danmaku placed at exact pixel coordinates.
 */
function packColorGridRectMerge(
  colorGrid: Int16Array,
  cols: number,
  rows: number,
  palette: readonly PaletteEntry[],
  metrics: FontMetrics,
  options: CharArtOptions,
  originX: number,
  originY: number
): DanmakuItem[] {
  const danmakus: DanmakuItem[] = []
  const limit = options.maxCharsPerEntity > 0 ? Math.max(10, Math.floor(options.maxCharsPerEntity)) : Infinity
  const allowOcclusion = options.useBaseBackdrop && options.outputOpacity >= 0.995
  const cellW = metrics.blockWidth
  const cellH = metrics.lineHeight
  let currentLayer = Math.max(0, Math.round(options.baseLayer))

  // Sort active palette indices by frequency descending so dominant color sits at the bottom layer
  const activeIndices = palette
    .map((entry, idx) => ({ entry, idx }))
    .filter(({ entry }) => !entry.excluded)
    .sort((a, b) => b.entry.count - a.entry.count)
    .map(({ idx }) => idx)

  const rankOf = new Int16Array(palette.length)
  rankOf.fill(-1)
  activeIndices.forEach((pIdx, rank) => {
    rankOf[pIdx] = rank
  })

  for (let rank = 0; rank < activeIndices.length; rank += 1) {
    const pIdx = activeIndices[rank]
    const entry = palette[pIdx]

    const mustCover = new Uint8Array(cols * rows)
    const canCover = new Uint8Array(cols * rows)
    let remaining = 0

    for (let i = 0; i < cols * rows; i += 1) {
      const cellColor = colorGrid[i]
      if (cellColor === pIdx) {
        mustCover[i] = 1
        canCover[i] = 1
        remaining += 1
      } else if (allowOcclusion && cellColor >= 0 && rankOf[cellColor] > rank) {
        canCover[i] = 1
      }
    }

    if (remaining === 0) continue

    // Precompute max horizontal run of `canCover` per cell
    const maxRight = new Int16Array(cols * rows)
    for (let r = 0; r < rows; r += 1) {
      let run = 0
      for (let c = cols - 1; c >= 0; c -= 1) {
        const idx = r * cols + c
        if (canCover[idx]) {
          run += 1
        } else {
          run = 0
        }
        maxRight[idx] = run
      }
    }

    while (remaining > 0) {
      // Find rectangle maximizing uncovered `mustCover` cells subject to `h * w + (h - 1) <= limit`
      let bestScore = 0
      let bestR = 0
      let bestC = 0
      let bestW = 1
      let bestH = 1

      // 2D prefix sum of mustCover for O(1) rectangle sum queries
      const stride = cols + 1
      const prefix2D = new Int32Array((rows + 1) * stride)
      for (let r = 0; r < rows; r += 1) {
        const gOff = r * cols
        const curRow = (r + 1) * stride
        const prevRow = r * stride
        let rowAcc = 0
        for (let c = 0; c < cols; c += 1) {
          rowAcc += mustCover[gOff + c]
          prefix2D[curRow + c + 1] = prefix2D[prevRow + c + 1] + rowAcc
        }
      }

      const maxRowLimit = Number.isFinite(limit) ? Math.min(rows, Math.floor((limit + 1) / 2)) : rows

      for (let r = 0; r < rows; r += 1) {
        const remainingRows = Math.min(rows - r, maxRowLimit)
        for (let c = 0; c < cols; c += 1) {
          if (!canCover[r * cols + c]) continue
          let minW = maxRight[r * cols + c]
          if (minW <= 0) continue
          if (minW * remainingRows * 10000 <= bestScore) continue

          for (let h = 1; h <= remainingRows; h += 1) {
            const wHere = maxRight[(r + h - 1) * cols + c]
            if (wHere <= 0) break
            if (wHere < minW) minW = wHere

            const maxAllowedW = Number.isFinite(limit) ? Math.floor((limit - (h - 1)) / h) : minW
            if (maxAllowedW <= 0) break
            const effW = Math.min(minW, maxAllowedW)

            const r2 = (r + h) * stride
            const r1 = r * stride
            const covered =
              prefix2D[r2 + c + effW] - prefix2D[r1 + c + effW] - prefix2D[r2 + c] + prefix2D[r1 + c]

            // Slightly prefer tighter area on exact covered-cell ties to minimize unnecessary overlap
            const score = covered * 10000 - (effW * h - covered)
            if (score > bestScore) {
              bestScore = score
              bestR = r
              bestC = c
              bestW = effW
              bestH = h
            }
          }
        }
      }

      if (bestScore <= 0) break

      // Trim unnecessary outer border rows/cols of best rectangle that contain zero mustCover cells
      while (bestH > 1) {
        let topHas = false
        for (let c = bestC; c < bestC + bestW; c += 1) {
          if (mustCover[bestR * cols + c]) {
            topHas = true
            break
          }
        }
        if (topHas) break
        bestR += 1
        bestH -= 1
      }
      while (bestH > 1) {
        let botHas = false
        const br = bestR + bestH - 1
        for (let c = bestC; c < bestC + bestW; c += 1) {
          if (mustCover[br * cols + c]) {
            botHas = true
            break
          }
        }
        if (botHas) break
        bestH -= 1
      }
      while (bestW > 1) {
        let leftHas = false
        for (let r = bestR; r < bestR + bestH; r += 1) {
          if (mustCover[r * cols + bestC]) {
            leftHas = true
            break
          }
        }
        if (leftHas) break
        bestC += 1
        bestW -= 1
      }
      while (bestW > 1) {
        let rightHas = false
        const rc = bestC + bestW - 1
        for (let r = bestR; r < bestR + bestH; r += 1) {
          if (mustCover[r * cols + rc]) {
            rightHas = true
            break
          }
        }
        if (rightHas) break
        bestW -= 1
      }

      for (let r = bestR; r < bestR + bestH; r += 1) {
        for (let c = bestC; c < bestC + bestW; c += 1) {
          const idx = r * cols + c
          if (mustCover[idx]) {
            mustCover[idx] = 0
            remaining -= 1
          }
        }
      }

      const line = BLOCK_CHAR.repeat(bestW)
      const text = Array.from({ length: bestH }, () => line).join('\n')
      danmakus.push(
        makeDanmakuItem(text, originX + bestC * cellW, originY + bestR * cellH, {
          font: metrics.font,
          size: metrics.size,
          color: entry.hex,
          stroke: options.outputStroke,
          opacity: options.outputOpacity,
          startTime: options.startTime,
          duration: options.duration,
          layer: currentLayer,
          allowNegativeValues: options.allowNegativeValues,
        })
      )
    }

    currentLayer += 1
  }

  return danmakus
}

/**
 * Generates M7 danmaku character art from a source RGBA bitmap.
 */
export function generateCharArtFromBitmap(
  rawBitmap: SourceBitmap,
  rawOptions: Partial<CharArtOptions> = {},
  customMetrics?: FontMetrics
): CharArtResult {
  const options = createDefaultCharArtOptions(rawOptions)
  const warnings: string[] = []
  const asciiChars = splitChars(options.asciiCharset || ASCII_CHARSET_PRESETS[0].chars)
  const safeAsciiChars = asciiChars.length >= 2 ? asciiChars : splitChars(ASCII_CHARSET_PRESETS[0].chars)

  const metrics = customMetrics ?? measureFontMetrics(options.outputFont, options.outputSize, safeAsciiChars.join(''))
  const bitmap = preprocessSourceBitmap(rawBitmap, options)

  const effectiveStyle: 'block' | 'triangle' | 'ascii' =
    options.mode === 'color' ? options.colorGlyphStyle : options.mode

  // Font compatibility advisories tailored for M7 workflow
  if (effectiveStyle === 'triangle' && !metrics.triangleMatchesBlock) {
    warnings.push(`当前字体「${metrics.font}」中 █ 与 ◣◥◤◢ 宽度不一致，建议切换为黑体 (SimHei) 以获得无缝斜角对齐`)
  }
  if (effectiveStyle === 'ascii' && !metrics.asciiMonospace) {
    warnings.push(`当前字体「${metrics.font}」不是等宽 ASCII 字体，建议使用黑体 (SimHei) 或宋体 (SimSun)`)
  }
  if (
    options.mode === 'color' &&
    options.colorPacking === 'palette-layer' &&
    effectiveStyle !== 'ascii' &&
    !metrics.blockMatchesFullSpace
  ) {
    warnings.push(
      `当前字体「${metrics.font}」中 █ 与全角空格宽度不同，调色板分层可能存在轻微列偏移；可改用黑体 (SimHei) 或切换为「同色矩形合并」`
    )
  }

  const cellWidthPx =
    effectiveStyle === 'ascii'
      ? metrics.asciiWidth
      : effectiveStyle === 'triangle'
        ? metrics.blockWidth
        : metrics.blockWidth
  const cellHeightPx = metrics.lineHeight
  const { cols, rows } = resolveGridDimensions(bitmap, options, cellWidthPx, cellHeightPx)
  const artWidthPx = cols * cellWidthPx
  const artHeightPx = rows * cellHeightPx

  let originX = options.centerOnCanvas
    ? (options.screenWidth - artWidthPx) / 2
    : options.originX
  let originY = options.centerOnCanvas
    ? (options.screenHeight - artHeightPx) / 2
    : options.originY

  // Clamp shared artwork origin BEFORE offsetting individual entities/layers so
  // multi-layer / tight-cropped entities never crush against x=0 or y=0 when allowNegativeValues is false.
  if (!options.allowNegativeValues) {
    originX = Math.max(0, originX)
    originY = Math.max(0, originY)
  }

  // ── COLOR MODE ──
  if (options.mode === 'color') {
    const alphaCutoffNorm = clamp(options.alphaCutoff / 255, 0.01, 0.99)
    const baseRgba = resampleBitmapRgba(bitmap, cols, rows)
    const excludedSet = new Set(
      options.excludedColors
        .map((c) => normalizeColor(c))
        .filter((c): c is string => Boolean(c))
    )

    const palette = quantizePaletteLab(baseRgba, options.colorCount, alphaCutoffNorm)
    palette.forEach((entry) => {
      entry.excluded = excludedSet.has(entry.hex)
    })

    const totalOpaqueCells = palette.reduce((sum, p) => sum + p.count, 0)
    const swatches: PaletteSwatch[] = palette.map((p) => ({
      hex: p.hex,
      r: p.r,
      g: p.g,
      b: p.b,
      count: p.count,
      ratio: totalOpaqueCells > 0 ? p.count / totalOpaqueCells : 0,
      excluded: p.excluded,
    }))

    if (palette.length === 0 || palette.every((p) => p.excluded)) {
      return {
        danmakus: [],
        plainText: '',
        palette: swatches,
        stats: {
          entityCount: 0,
          totalChars: 0,
          maxEntityChars: 0,
          exceedsLimitCount: 0,
          savedChars: 0,
          gridCols: cols,
          gridRows: rows,
          artWidthPx,
          artHeightPx,
          colorCountUsed: 0,
          warnings,
        },
        metrics,
      }
    }

    // Strategy B: 2D Painter's-Order Rectangle Merging (Zero spaces, seamless Microsoft YaHei █)
    if (options.colorGlyphStyle === 'block' && options.colorPacking === 'rect-merge') {
      const colorGrid = quantizeColorGridWithDither(
        baseRgba,
        cols,
        rows,
        palette,
        alphaCutoffNorm,
        options.dither,
        options.ditherStrength
      )
      const danmakus = packColorGridRectMerge(
        colorGrid,
        cols,
        rows,
        palette,
        metrics,
        options,
        originX,
        originY
      )
      return finalizeResult(danmakus, swatches, 0, cols, rows, artWidthPx, artHeightPx, options, metrics, warnings)
    }

    // Strategy A: Palette Layering (Minimum entities via sparse per-color layers!)
    const activeOrder = palette
      .map((entry, idx) => ({ entry, idx }))
      .filter(({ entry }) => !entry.excluded)
      .sort((a, b) => b.entry.count - a.entry.count)
      .map(({ idx }) => idx)

    const layerRows: PositionedGlyph[][][] = palette.map(() =>
      Array.from({ length: rows }, () => [] as PositionedGlyph[])
    )

    if (options.colorGlyphStyle === 'triangle') {
      // 4x4 supersampled dual-tone diagonal color triangle solver
      const subW = cols * SUB_GRID
      const subH = rows * SUB_GRID
      const subRgba = resampleBitmapRgba(bitmap, subW, subH)
      const subPalette = new Int16Array(subW * subH)
      const subLabs: Array<LabColor | null> = new Array(subW * subH).fill(null)

      for (let i = 0; i < subW * subH; i += 1) {
        if (subRgba.a[i] < alphaCutoffNorm) {
          subPalette[i] = -1
          continue
        }
        const lab = rgbToLab(subRgba.r[i], subRgba.g[i], subRgba.b[i])
        subLabs[i] = lab
        const pIdx = findNearestPaletteIndex(lab, palette)
        subPalette[i] = palette[pIdx].excluded ? -1 : pIdx
      }

      const emptyPenalty = 2400 // perceptual Lab^2 mismatch cost for empty vs opaque sub-pixel
      const sens = clamp(options.triangleSensitivity, 0, 1)

      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          // Gather 16 sub-pixels
          const subIdx: number[] = new Array(16)
          let opaqueCount = 0
          let avgR = 0
          let avgG = 0
          let avgB = 0
          for (let sy = 0; sy < SUB_GRID; sy += 1) {
            for (let sx = 0; sx < SUB_GRID; sx += 1) {
              const si = (r * SUB_GRID + sy) * subW + (c * SUB_GRID + sx)
              const slot = sy * SUB_GRID + sx
              subIdx[slot] = si
              if (subPalette[si] >= 0) {
                opaqueCount += 1
                avgR += subRgba.r[si]
                avgG += subRgba.g[si]
                avgB += subRgba.b[si]
              }
            }
          }

          if (opaqueCount === 0) continue

          // Option 0: Empty cell
          const errEmpty = opaqueCount * emptyPenalty

          // Option 1: Solid █ with nearest non-excluded palette color
          const meanLab = rgbToLab(avgR / opaqueCount, avgG / opaqueCount, avgB / opaqueCount)
          let solidP = findNearestPaletteIndex(meanLab, palette)
          if (palette[solidP].excluded) {
            // Fall back to most frequent non-excluded sub-pixel color in this cell
            const counts = new Map<number, number>()
            for (let k = 0; k < 16; k += 1) {
              const p = subPalette[subIdx[k]]
              if (p >= 0) counts.set(p, (counts.get(p) ?? 0) + 1)
            }
            let bestP = -1
            let bestCnt = 0
            for (const [p, cnt] of counts) {
              if (cnt > bestCnt) {
                bestCnt = cnt
                bestP = p
              }
            }
            if (bestP < 0) continue
            solidP = bestP
          }

          let errSolid = 0
          for (let k = 0; k < 16; k += 1) {
            const si = subIdx[k]
            const lab = subLabs[si]
            if (!lab || subPalette[si] < 0) {
              errSolid += emptyPenalty
            } else {
              errSolid += labDistSq(lab, palette[solidP].lab)
            }
          }

          let bestKind: 'empty' | 'solid' | 'single-tri' | 'dual-tri' = errSolid < errEmpty ? 'solid' : 'empty'
          let bestErr = Math.min(errSolid, errEmpty)
          let bestSingleTri: { ch: TriangleChar; p: number } | null = null
          let bestDualTri: { chA: TriangleChar; pA: number; chB: TriangleChar; pB: number } | null = null

          // Helper to find dominant color & error inside a weighted triangle mask
          const evalHalf = (mask: Float32Array) => {
            let sumW = 0
            let opaqueW = 0
            let sr = 0
            let sg = 0
            let sb = 0
            for (let k = 0; k < 16; k += 1) {
              const w = mask[k]
              if (w <= 0) continue
              sumW += w
              const si = subIdx[k]
              if (subPalette[si] >= 0) {
                opaqueW += w
                sr += subRgba.r[si] * w
                sg += subRgba.g[si] * w
                sb += subRgba.b[si] * w
              }
            }
            if (opaqueW < sumW * 0.4) {
              return { p: -1, err: opaqueW * emptyPenalty }
            }
            const p = findNearestPaletteIndex(rgbToLab(sr / opaqueW, sg / opaqueW, sb / opaqueW), palette)
            const chosenP = palette[p].excluded ? solidP : p
            let err = 0
            for (let k = 0; k < 16; k += 1) {
              const w = mask[k]
              if (w <= 0) continue
              const si = subIdx[k]
              const lab = subLabs[si]
              if (!lab || subPalette[si] < 0) {
                err += emptyPenalty * w
              } else {
                err += labDistSq(lab, palette[chosenP].lab) * w
              }
            }
            return { p: chosenP, err }
          }

          const evalPairs: ReadonlyArray<readonly [TriangleChar, TriangleChar]> = [
            ['◣', '◥'],
            ['◤', '◢'],
          ]
          const splitThreshold = 0.86 - (1 - sens) * 0.34

          for (const [triA, triB] of evalPairs) {
            const halfA = evalHalf(TRIANGLE_MASKS[triA])
            const halfB = evalHalf(TRIANGLE_MASKS[triB])
            const pairErr = halfA.err + halfB.err

            if (halfA.p >= 0 && halfB.p < 0) {
              if (pairErr < bestErr * splitThreshold) {
                bestErr = pairErr
                bestKind = 'single-tri'
                bestSingleTri = { ch: triA, p: halfA.p }
                bestDualTri = null
              }
            } else if (halfB.p >= 0 && halfA.p < 0) {
              if (pairErr < bestErr * splitThreshold) {
                bestErr = pairErr
                bestKind = 'single-tri'
                bestSingleTri = { ch: triB, p: halfB.p }
                bestDualTri = null
              }
            } else if (options.dualToneDiagonals && halfA.p >= 0 && halfB.p >= 0 && halfA.p !== halfB.p) {
              // Require meaningful perceptual contrast between the two halves
              const colorDiffSq = labDistSq(palette[halfA.p].lab, palette[halfB.p].lab)
              if (colorDiffSq >= 180 && pairErr < bestErr * splitThreshold) {
                bestErr = pairErr
                bestKind = 'dual-tri'
                bestDualTri = { chA: triA, pA: halfA.p, chB: triB, pB: halfB.p }
                bestSingleTri = null
              }
            }
          }

          const xPx = c * cellWidthPx
          if (bestKind === 'solid') {
            layerRows[solidP][r].push({ xPx, ch: BLOCK_CHAR, widthPx: metrics.blockWidth })
          } else if (bestKind === 'single-tri' && bestSingleTri) {
            layerRows[bestSingleTri.p][r].push({
              xPx,
              ch: bestSingleTri.ch,
              widthPx: metrics.triangleWidth,
            })
          } else if (bestKind === 'dual-tri' && bestDualTri) {
            layerRows[bestDualTri.pA][r].push({
              xPx,
              ch: bestDualTri.chA,
              widthPx: metrics.triangleWidth,
            })
            layerRows[bestDualTri.pB][r].push({
              xPx,
              ch: bestDualTri.chB,
              widthPx: metrics.triangleWidth,
            })
          }
        }
      }
    } else if (options.colorGlyphStyle === 'ascii') {
      const colorGrid = quantizeColorGridWithDither(
        baseRgba,
        cols,
        rows,
        palette,
        alphaCutoffNorm,
        options.dither,
        options.ditherStrength
      )
      const nonSpaceRamp = safeAsciiChars.filter((ch) => !isSpaceChar(ch))
      const ramp = nonSpaceRamp.length > 0 ? nonSpaceRamp : ['@', '#', '*', '+', '-', '.']
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const idx = r * cols + c
          const pIdx = colorGrid[idx]
          if (pIdx < 0) continue
          const luma = (0.299 * baseRgba.r[idx] + 0.587 * baseRgba.g[idx] + 0.114 * baseRgba.b[idx]) / 255
          const val = clamp(options.invert ? 1 - luma : luma, 0, 1)
          // Map brighter/higher intensity to denser characters (ramp[0]) or vice versa cleanly
          const rampIdx = clamp(Math.round((1 - val) * (ramp.length - 1)), 0, ramp.length - 1)
          layerRows[pIdx][r].push({
            xPx: c * cellWidthPx,
            ch: ramp[rampIdx],
            widthPx: cellWidthPx,
          })
        }
      }
    } else {
      // Color + block (█) with Palette Layering
      const colorGrid = quantizeColorGridWithDither(
        baseRgba,
        cols,
        rows,
        palette,
        alphaCutoffNorm,
        options.dither,
        options.ditherStrength
      )

      // Optional painter's-order base backdrop optimization for the dominant color layer:
      // Any opaque cell belonging to a higher layer can be filled on the bottom layer if it bridges spans,
      // OR if every cell in the bounding rectangle is opaque, emit solid rows cleanly!
      const basePIdx = activeOrder[0]
      const canUseSolidBackdrop =
        options.useBaseBackdrop &&
        options.outputOpacity >= 0.995 &&
        activeOrder.length > 1 &&
        metrics.blockMatchesFullSpace

      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const pIdx = colorGrid[r * cols + c]
          if (pIdx < 0) continue
          layerRows[pIdx][r].push({
            xPx: c * cellWidthPx,
            ch: BLOCK_CHAR,
            widthPx: metrics.blockWidth,
          })
        }
      }

      if (canUseSolidBackdrop && basePIdx !== undefined) {
        // Fill interior holes on the base layer where every bridged column is covered by a higher opaque layer
        for (let r = 0; r < rows; r += 1) {
          const baseRow = layerRows[basePIdx][r]
          if (baseRow.length < 2) continue
          const firstCol = Math.round(baseRow[0].xPx / cellWidthPx)
          const lastCol = Math.round(baseRow[baseRow.length - 1].xPx / cellWidthPx)
          let allOpaqueBetween = true
          for (let c = firstCol; c <= lastCol; c += 1) {
            if (colorGrid[r * cols + c] < 0) {
              allOpaqueBetween = false
              break
            }
          }
          if (allOpaqueBetween) {
            const filled: PositionedGlyph[] = []
            for (let c = firstCol; c <= lastCol; c += 1) {
              filled.push({ xPx: c * cellWidthPx, ch: BLOCK_CHAR, widthPx: metrics.blockWidth })
            }
            layerRows[basePIdx][r] = filled
          }
        }
      }
    }

    const danmakus: DanmakuItem[] = []
    let savedChars = 0
    let currentLayer = Math.max(0, Math.round(options.baseLayer))

    for (const pIdx of activeOrder) {
      const packed = packRowsIntoDanmakus(layerRows[pIdx], metrics, {
        originX,
        originY,
        gridWidthPx: artWidthPx,
        font: metrics.font,
        size: metrics.size,
        color: palette[pIdx].hex,
        stroke: options.outputStroke,
        opacity: options.outputOpacity,
        startTime: options.startTime,
        duration: options.duration,
        layer: currentLayer,
        maxCharsPerEntity: options.maxCharsPerEntity,
        mergeHalfSpaces: options.mergeHalfSpaces,
        trimTrailingSpaces: options.trimTrailingSpaces,
        tightLeftCrop: options.tightLeftCrop,
        allowNegativeValues: options.allowNegativeValues,
      })
      if (packed.danmakus.length > 0) {
        danmakus.push(...packed.danmakus)
        savedChars += packed.savedChars
        currentLayer += 1
      }
    }

    return finalizeResult(danmakus, swatches, savedChars, cols, rows, artWidthPx, artHeightPx, options, metrics, warnings)
  }

  // ── MONOCHROME MODES: block / triangle / ascii ──
  const useAlphaMask = decideUseAlphaMask(bitmap, options.sourceMaskMode)
  const gridRows: PositionedGlyph[][] = Array.from({ length: rows }, () => [])

  if (options.mode === 'ascii') {
    const rgba = resampleBitmapRgba(bitmap, cols, rows)
    const intensity = buildForegroundIntensity(rgba, false, options.invert)
    const alphaCutoffNorm = clamp(options.alphaCutoff / 255, 0.01, 0.99)
    const maxIdx = safeAsciiChars.length - 1
    const s = clamp(options.ditherStrength, 0, 1)

    const buf = options.dither === 'floyd-steinberg' ? new Float32Array(intensity) : intensity

    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const idx = r * cols + c
        if (rgba.a[idx] < alphaCutoffNorm) continue
        let val = buf[idx]
        if (options.dither === 'bayer') {
          const offset = ((BAYER_4X4[r & 3][c & 3] + 0.5) / 16 - 0.5) * (s / Math.max(2, maxIdx))
          val = clamp(val + offset, 0, 1)
        }
        // Dense glyph is index 0, empty space is last index (standard dark-bg bright-fg convention)
        const levelFloat = (1 - clamp(val, 0, 1)) * maxIdx
        const charIdx = clamp(Math.round(levelFloat), 0, maxIdx)

        if (options.dither === 'floyd-steinberg') {
          const quantizedVal = 1 - charIdx / maxIdx
          const err = (val - quantizedVal) * s
          if (c + 1 < cols && rgba.a[idx + 1] >= alphaCutoffNorm) buf[idx + 1] += err * (7 / 16)
          if (r + 1 < rows) {
            if (c > 0 && rgba.a[idx + cols - 1] >= alphaCutoffNorm) buf[idx + cols - 1] += err * (3 / 16)
            if (rgba.a[idx + cols] >= alphaCutoffNorm) buf[idx + cols] += err * (5 / 16)
            if (c + 1 < cols && rgba.a[idx + cols + 1] >= alphaCutoffNorm) buf[idx + cols + 1] += err * (1 / 16)
          }
        }

        const ch = safeAsciiChars[charIdx]
        if (!isSpaceChar(ch)) {
          gridRows[r].push({ xPx: c * cellWidthPx, ch, widthPx: cellWidthPx })
        }
      }
    }
  } else {
    // Monochrome 'block' or 'triangle'
    const allowTriangles = options.mode === 'triangle'
    const canHalfStep = options.halfStepAlign && metrics.supportsHalfStepBlock && options.dither === 'none'

    if (options.halfStepAlign && !metrics.supportsHalfStepBlock && options.dither === 'none') {
      warnings.push(`当前字体「${metrics.font}」不满足 1个█ = 2个半角空格，已自动使用标准网格对齐（建议使用黑体 SimHei 开启半格对齐）`)
    }

    if (canHalfStep) {
      const halfCols = cols * 2
      const subW = halfCols * 2
      const subH = rows * SUB_GRID
      const subRgba = resampleBitmapRgba(bitmap, subW, subH)
      const subIntensity = remapByThreshold(
        buildForegroundIntensity(subRgba, useAlphaMask, options.invert),
        options.threshold
      )
      for (let r = 0; r < rows; r += 1) {
        gridRows[r] = solveHalfStepRow(
          subIntensity,
          subW,
          r,
          halfCols,
          metrics.halfSpaceWidth,
          metrics.blockWidth,
          allowTriangles,
          options.triangleSensitivity
        )
      }
    } else if (!allowTriangles && options.dither !== 'none') {
      const rgba = resampleBitmapRgba(bitmap, cols, rows)
      const remapped = remapByThreshold(
        buildForegroundIntensity(rgba, useAlphaMask, options.invert),
        options.threshold
      )
      const mask = applyMonochromeDither(remapped, cols, rows, options.dither, options.ditherStrength)
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          if (mask[r * cols + c]) {
            gridRows[r].push({ xPx: c * cellWidthPx, ch: BLOCK_CHAR, widthPx: metrics.blockWidth })
          }
        }
      }
    } else {
      const subW = cols * SUB_GRID
      const subH = rows * SUB_GRID
      const subRgba = resampleBitmapRgba(bitmap, subW, subH)
      const subIntensity = remapByThreshold(
        buildForegroundIntensity(subRgba, useAlphaMask, options.invert),
        options.threshold
      )
      const cellBuf = new Float32Array(16)
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          for (let sy = 0; sy < SUB_GRID; sy += 1) {
            const srcOff = (r * SUB_GRID + sy) * subW + c * SUB_GRID
            const dstOff = sy * SUB_GRID
            cellBuf[dstOff] = subIntensity[srcOff]
            cellBuf[dstOff + 1] = subIntensity[srcOff + 1]
            cellBuf[dstOff + 2] = subIntensity[srcOff + 2]
            cellBuf[dstOff + 3] = subIntensity[srcOff + 3]
          }
          const picked = pickBestMonochromeCellGlyph(cellBuf, allowTriangles, options.triangleSensitivity)
          if (picked.ch !== null) {
            gridRows[r].push({
              xPx: c * cellWidthPx,
              ch: picked.ch,
              widthPx: picked.ch === BLOCK_CHAR ? metrics.blockWidth : metrics.triangleWidth,
            })
          }
        }
      }
    }
  }

  const packed = packRowsIntoDanmakus(gridRows, metrics, {
    originX,
    originY,
    gridWidthPx: artWidthPx,
    font: metrics.font,
    size: metrics.size,
    color: options.outputColor,
    stroke: options.outputStroke,
    opacity: options.outputOpacity,
    startTime: options.startTime,
    duration: options.duration,
    layer: options.baseLayer,
    maxCharsPerEntity: options.maxCharsPerEntity,
    mergeHalfSpaces: options.mergeHalfSpaces,
    trimTrailingSpaces: options.trimTrailingSpaces,
    tightLeftCrop: options.tightLeftCrop,
    allowNegativeValues: options.allowNegativeValues,
  })

  // Build full unsplit plain-text view for easy inspection / clipboard copy
  const plainLines: string[] = []
  let firstNonEmpty = 0
  while (firstNonEmpty < gridRows.length && gridRows[firstNonEmpty].length === 0) firstNonEmpty += 1
  let lastNonEmpty = gridRows.length - 1
  while (lastNonEmpty >= firstNonEmpty && gridRows[lastNonEmpty].length === 0) lastNonEmpty -= 1
  if (firstNonEmpty <= lastNonEmpty) {
    let minLeft = Infinity
    if (options.tightLeftCrop) {
      for (let r = firstNonEmpty; r <= lastNonEmpty; r += 1) {
        if (gridRows[r].length > 0 && gridRows[r][0].xPx < minLeft) minLeft = gridRows[r][0].xPx
      }
    }
    if (!Number.isFinite(minLeft)) minLeft = 0
    for (let r = firstNonEmpty; r <= lastNonEmpty; r += 1) {
      plainLines.push(
        buildPositionedRowText(
          gridRows[r],
          minLeft,
          metrics,
          options.mergeHalfSpaces,
          options.trimTrailingSpaces,
          artWidthPx
        ).text
      )
    }
  }

  const monoHex = normalizeColor(options.outputColor) ?? '#FFFFFF'
  const monoSwatch: PaletteSwatch[] = packed.danmakus.length
    ? [{ hex: monoHex, r: 255, g: 255, b: 255, count: 1, ratio: 1, excluded: false }]
    : []

  const res = finalizeResult(
    packed.danmakus,
    monoSwatch,
    packed.savedChars,
    cols,
    rows,
    artWidthPx,
    artHeightPx,
    options,
    metrics,
    warnings
  )
  res.plainText = plainLines.join('\n')
  return res
}

function finalizeResult(
  danmakus: DanmakuItem[],
  palette: PaletteSwatch[],
  savedChars: number,
  gridCols: number,
  gridRows: number,
  artWidthPx: number,
  artHeightPx: number,
  options: CharArtOptions,
  metrics: FontMetrics,
  warnings: string[]
): CharArtResult {
  let totalChars = 0
  let maxEntityChars = 0
  let exceedsLimitCount = 0
  const limit = options.maxCharsPerEntity > 0 ? options.maxCharsPerEntity : Infinity
  const usedColors = new Set<string>()

  for (const d of danmakus) {
    const len = d.content.text.length
    totalChars += len
    if (len > maxEntityChars) maxEntityChars = len
    if (len > limit) exceedsLimitCount += 1
    usedColors.add(d.content.color)
  }

  const plainText = danmakus
    .map((d, i) => `// #${i + 1} ${d.content.color} (${d.transform.start.x}, ${d.transform.start.y}) [${d.content.text.length}字]\n${d.content.text}`)
    .join('\n\n')

  return {
    danmakus,
    plainText,
    palette,
    stats: {
      entityCount: danmakus.length,
      totalChars,
      maxEntityChars,
      exceedsLimitCount,
      savedChars,
      gridCols,
      gridRows,
      artWidthPx: Math.round(artWidthPx),
      artHeightPx: Math.round(artHeightPx),
      colorCountUsed: usedColors.size,
      warnings,
    },
    metrics,
  }
}

/**
 * Computes the largest integer M7 font size (10~127) that fits the art within `fillRatio` of the screen.
 */
export function computeAutoFitFontSize(
  bitmap: SourceBitmap,
  options: CharArtOptions,
  fillRatio = 0.82
): number {
  const probeSize = 40
  const probeMetrics = measureFontMetrics(options.outputFont, probeSize, options.asciiCharset)
  const effectiveStyle: 'block' | 'triangle' | 'ascii' =
    options.mode === 'color' ? options.colorGlyphStyle : options.mode
  const cellWidthPerEm =
    (effectiveStyle === 'ascii' ? probeMetrics.asciiWidth : probeMetrics.blockWidth) / probeSize
  const { cols, rows } = resolveGridDimensions(
    bitmap,
    options,
    cellWidthPerEm * probeSize,
    probeSize
  )
  const targetW = Math.max(40, options.screenWidth * fillRatio)
  const targetH = Math.max(40, options.screenHeight * fillRatio)
  const sizeByW = targetW / Math.max(1e-3, cols * cellWidthPerEm)
  const sizeByH = targetH / Math.max(1, rows)
  return clamp(Math.floor(Math.min(sizeByW, sizeByH)), M7_RULES.size.min, M7_RULES.size.max)
}

/**
 * Rasterizes multiline user text to an RGBA SourceBitmap for Text -> CharArt conversion.
 */
export function rasterizeTextToBitmap(textOptions: TextSourceOptions): SourceBitmap | null {
  if (typeof document === 'undefined') return null
  const rawText = String(textOptions.text ?? '')
  const lines = rawText.split(/\r?\n/)
  if (lines.every((l) => !l.trim())) return null

  const renderFontSize = 140
  const safeFont = formatFontFamilyForCanvas(textOptions.font || 'SimHei')
  const fontPrefix = `${textOptions.italic ? 'italic ' : ''}${textOptions.bold ? 'bold ' : ''}`
  const fontCss = `${fontPrefix}${renderFontSize}px ${safeFont}`
  const letterSpacingPx = clamp(Number(textOptions.letterSpacing) || 0, -20, 80)
  const lineStepPx = renderFontSize * clamp(Number(textOptions.lineHeight) || 1.15, 0.7, 2.5)

  const measureCanvas = document.createElement('canvas')
  const mCtx = measureCanvas.getContext('2d')
  if (!mCtx) return null
  mCtx.font = fontCss

  const measureLineWidth = (line: string): number => {
    const chars = splitChars(line)
    if (chars.length === 0) return 0
    if (letterSpacingPx === 0) return mCtx.measureText(line).width
    let w = 0
    for (let i = 0; i < chars.length; i += 1) {
      w += mCtx.measureText(chars[i]).width
      if (i < chars.length - 1) w += letterSpacingPx
    }
    return w
  }

  let maxLineW = 0
  for (const line of lines) {
    const w = measureLineWidth(line)
    if (w > maxLineW) maxLineW = w
  }

  const pad = Math.ceil(renderFontSize * 0.45)
  const canvasW = Math.min(2048, Math.max(64, Math.ceil(maxLineW + pad * 2)))
  const canvasH = Math.min(2048, Math.max(64, Math.ceil(lines.length * lineStepPx + pad * 2)))

  const canvas = document.createElement('canvas')
  canvas.width = canvasW
  canvas.height = canvasH
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null

  ctx.clearRect(0, 0, canvasW, canvasH)
  ctx.font = fontCss
  ctx.textBaseline = 'top'
  ctx.textAlign = 'left'

  const startColor = normalizeColor(textOptions.color) ?? '#FFFFFF'
  const endColor = normalizeColor(textOptions.gradientEndColor) ?? '#4EC9B0'

  if (textOptions.gradientDirection !== 'none') {
    let grad: CanvasGradient
    if (textOptions.gradientDirection === 'vertical') {
      grad = ctx.createLinearGradient(0, pad, 0, canvasH - pad)
    } else if (textOptions.gradientDirection === 'diagonal') {
      grad = ctx.createLinearGradient(pad, pad, canvasW - pad, canvasH - pad)
    } else {
      grad = ctx.createLinearGradient(pad, 0, canvasW - pad, 0)
    }
    grad.addColorStop(0, startColor)
    grad.addColorStop(1, endColor)
    ctx.fillStyle = grad
  } else {
    ctx.fillStyle = startColor
  }

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const y = pad + i * lineStepPx
    if (letterSpacingPx === 0) {
      ctx.fillText(line, pad, y)
    } else {
      const chars = splitChars(line)
      let x = pad
      for (const ch of chars) {
        ctx.fillText(ch, x, y)
        x += ctx.measureText(ch).width + letterSpacingPx
      }
    }
  }

  const imgData = ctx.getImageData(0, 0, canvasW, canvasH)
  return trimTransparentBitmap(
    {
      width: canvasW,
      height: canvasH,
      data: imgData.data,
      hasAlpha: true,
    },
    8
  )
}

/**
 * Rasterizes an HTMLImageElement / HTMLVideoElement / HTMLCanvasElement to a working SourceBitmap.
 */
export function rasterizeMediaToBitmap(
  source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
  maxDimension = 960
): SourceBitmap | null {
  if (typeof document === 'undefined') return null
  const srcW =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth || source.width
        : source.width
  const srcH =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight || source.height
        : source.height
  if (srcW <= 0 || srcH <= 0) return null

  const scale = Math.min(1, maxDimension / Math.max(srcW, srcH))
  const w = Math.max(1, Math.round(srcW * scale))
  const h = Math.max(1, Math.round(srcH * scale))

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.clearRect(0, 0, w, h)
  ctx.drawImage(source, 0, 0, w, h)
  const imgData = ctx.getImageData(0, 0, w, h)

  let hasAlpha = false
  for (let i = 3; i < imgData.data.length; i += 4) {
    if (imgData.data[i] < 250) {
      hasAlpha = true
      break
    }
  }

  return {
    width: w,
    height: h,
    data: imgData.data,
    hasAlpha,
  }
}

const PREVIEW_SHADOW_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
]

/**
 * Renders generated DanmakuItem[] onto a preview canvas matching DanmakuLayer.vue metrics.
 */
export function renderDanmakusPreviewToCanvas(
  canvas: HTMLCanvasElement,
  danmakus: readonly DanmakuItem[],
  params: {
    screenWidth: number
    screenHeight: number
    viewMode: 'canvas' | 'fit'
    background: 'dark' | 'checker' | 'light'
    artBounds?: { x: number; y: number; width: number; height: number }
  }
): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1
  const cssW = Math.max(1, canvas.clientWidth || 560)
  const cssH = Math.max(1, canvas.clientHeight || 320)
  const pixelW = Math.round(cssW * dpr)
  const pixelH = Math.round(cssH * dpr)

  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW
    canvas.height = pixelH
  }

  ctx.save()
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  // Background fill
  if (params.background === 'light') {
    ctx.fillStyle = '#ececec'
    ctx.fillRect(0, 0, cssW, cssH)
  } else if (params.background === 'checker') {
    const tile = 14
    for (let y = 0; y < cssH; y += tile) {
      for (let x = 0; x < cssW; x += tile) {
        ctx.fillStyle = ((Math.floor(x / tile) + Math.floor(y / tile)) & 1) === 0 ? '#2b2b2b' : '#202020'
        ctx.fillRect(x, y, tile, tile)
      }
    }
  } else {
    ctx.fillStyle = '#111214'
    ctx.fillRect(0, 0, cssW, cssH)
  }

  const sw = Math.max(1, params.screenWidth)
  const sh = Math.max(1, params.screenHeight)

  let scale: number
  let offsetX: number
  let offsetY: number

  if (params.viewMode === 'fit' && params.artBounds && params.artBounds.width > 0 && params.artBounds.height > 0) {
    const pad = 20
    const availW = Math.max(20, cssW - pad * 2)
    const availH = Math.max(20, cssH - pad * 2)
    scale = Math.min(availW / params.artBounds.width, availH / params.artBounds.height)
    offsetX = (cssW - params.artBounds.width * scale) / 2 - params.artBounds.x * scale
    offsetY = (cssH - params.artBounds.height * scale) / 2 - params.artBounds.y * scale
  } else {
    const pad = 16
    const availW = Math.max(20, cssW - pad * 2)
    const availH = Math.max(20, cssH - pad * 2)
    scale = Math.min(availW / sw, availH / sh)
    offsetX = (cssW - sw * scale) / 2
    offsetY = (cssH - sh * scale) / 2

    // Draw M7 canvas frame boundary
    ctx.fillStyle = params.background === 'light' ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0.45)'
    ctx.fillRect(offsetX, offsetY, sw * scale, sh * scale)
    ctx.strokeStyle = 'rgba(78, 201, 176, 0.5)'
    ctx.lineWidth = 1
    ctx.strokeRect(offsetX + 0.5, offsetY + 0.5, sw * scale - 1, sh * scale - 1)
  }

  // Sort by layer asc (same z-order rule as DanmakuLayer.vue)
  const ordered = [...danmakus].sort((a, b) => a.startTime - b.startTime || a.layer - b.layer)

  ctx.translate(offsetX, offsetY)
  ctx.scale(scale, scale)
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'

  for (const item of ordered) {
    const size = item.content.size
    if (size <= 0 || !item.content.text) continue
    const fontFamily = formatFontFamilyForCanvas(item.content.font)
    ctx.font = `bold ${size}px ${fontFamily}`
    const strut = ctx.measureText('Hg')
    const ascent =
      typeof strut.fontBoundingBoxAscent === 'number' && Number.isFinite(strut.fontBoundingBoxAscent)
        ? strut.fontBoundingBoxAscent
        : size * 0.85
    const descent =
      typeof strut.fontBoundingBoxDescent === 'number' && Number.isFinite(strut.fontBoundingBoxDescent)
        ? strut.fontBoundingBoxDescent
        : size * 0.15

    const x = item.transform.start.x
    const y = item.transform.start.y
    const zRotate = Number(item.transform.zRotate) || 0
    const lines = item.content.text.split('\n')

    ctx.save()
    ctx.globalAlpha = clamp(item.opacity.from, 0, 1)
    ctx.translate(x, y)
    if (zRotate !== 0) {
      ctx.rotate((zRotate * Math.PI) / 180)
    }

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]
      if (!line) continue
      const baseY = i * size + (size + ascent - descent) / 2
      if (item.content.stroke) {
        ctx.fillStyle = '#000000'
        for (const [dx, dy] of PREVIEW_SHADOW_OFFSETS) {
          ctx.fillText(line, dx, baseY + dy)
        }
      }
      ctx.fillStyle = item.content.color
      ctx.fillText(line, 0, baseY)
    }
    ctx.restore()
  }

  ctx.restore()
}
