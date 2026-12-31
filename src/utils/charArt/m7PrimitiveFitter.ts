import type { DanmakuItem } from '../../core/danmaku/danmaku.ts'
import { formatFontFamilyForCanvas } from '../../core/render/danmakuRenderer.ts'
import { M7_RULES, roundOpacityValue } from '../common/validation.ts'
import type { SourceBitmap } from './charArtGenerator.ts'

export type PrimitiveShapePreset = 'mixed' | 'blocks' | 'triangles' | 'circles'
export type PrimitiveQualityLevel = 'fast' | 'balanced' | 'high'

export interface PrimitiveFitOptions {
  targetCount: number
  shapePreset: PrimitiveShapePreset
  quality: PrimitiveQualityLevel
  allowTransparency: boolean
  minOpacity: number
  maxOpacity: number
  useBackdrop: boolean
  canvasFillRatio: number
  centerOnCanvas: boolean
  originX: number
  originY: number
  screenWidth: number
  screenHeight: number
  startTime: number
  duration: number
  baseLayer: number
  stroke: boolean
  alphaCutoff: number
  allowNegativeValues: boolean
  seed?: number
}

export interface QuadtreeColorOptions {
  targetCount: number
  minTileSize: number
  canvasFillRatio: number
  centerOnCanvas: boolean
  originX: number
  originY: number
  screenWidth: number
  screenHeight: number
  startTime: number
  duration: number
  baseLayer: number
  opacity: number
  stroke: boolean
  alphaCutoff: number
  allowNegativeValues: boolean
}

export interface PrimitiveProgressSnapshot {
  completed: number
  target: number
  similarity: number // 0..100 (% perceptual similarity: 100 * (1 - rmse / 255))
  rmse: number
  danmakus: DanmakuItem[]
  artBounds: { x: number; y: number; width: number; height: number }
}

interface GlyphSpec {
  id: string
  text: string
  font: string
  group: 'block' | 'triangle' | 'circle' | 'bar'
  weight: number
  maxSize?: number
}

interface GlyphTemplate {
  spec: GlyphSpec
  maskW: number
  maskH: number
  alphaMask: Float32Array
  /** Normalized em bounds relative to CSS transform-origin (0, 0) */
  uMin: number
  vMin: number
  uMax: number
  vMax: number
  centerU: number
  centerV: number
  aspect: number
}

const ALL_GLYPH_SPECS: readonly GlyphSpec[] = [
  // Seamless Microsoft YaHei blocks & strips
  { id: 'blk-1x1', text: '█', font: 'Microsoft YaHei', group: 'block', weight: 1.2 },
  { id: 'blk-2x1', text: '██', font: 'Microsoft YaHei', group: 'block', weight: 1.0 },
  { id: 'blk-3x1', text: '███', font: 'Microsoft YaHei', group: 'block', weight: 0.9 },
  { id: 'blk-5x1', text: '█████', font: 'Microsoft YaHei', group: 'bar', weight: 0.75, maxSize: 72 },
  { id: 'blk-2x2', text: '██\n██', font: 'Microsoft YaHei', group: 'block', weight: 0.95 },
  { id: 'blk-4x2', text: '████\n████', font: 'Microsoft YaHei', group: 'block', weight: 0.7 },
  // SimHei crisp geometric triangles, circles, and fine line strokes
  { id: 'tri-ll', text: '◣', font: 'SimHei', group: 'triangle', weight: 1.35 },
  { id: 'tri-up', text: '▲', font: 'SimHei', group: 'triangle', weight: 0.85 },
  { id: 'cir-1', text: '●', font: 'SimHei', group: 'circle', weight: 1.3 },
  { id: 'bar-1', text: '━', font: 'SimHei', group: 'bar', weight: 0.65, maxSize: 96 },
  { id: 'bar-3', text: '━━━', font: 'SimHei', group: 'bar', weight: 0.55, maxSize: 64 },
]

const templateCache = new Map<string, GlyphTemplate>()

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min
  return Math.max(min, Math.min(max, v))
}

function clampByte(v: number): number {
  if (!Number.isFinite(v)) return 0
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v)
}

function formatCoord(value: number, allowNegative: boolean): number {
  if (!Number.isFinite(value)) return 0
  let v = allowNegative ? value : Math.max(0, value)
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
  return `#${((clampByte(r) << 16) | (clampByte(g) << 8) | clampByte(b)).toString(16).padStart(6, '0').toUpperCase()}`
}

function makeSeededRng(seed: number): () => number {
  let state = (seed >>> 0) || 0x6d2b79f5
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Rasterizes an exact M7 glyph mask using the same typography & baseline math as DanmakuLayer.vue.
 * Uses accurate analytical geometry fallback in non-DOM runtimes (e.g. Node unit tests).
 */
function getGlyphTemplate(spec: GlyphSpec): GlyphTemplate {
  const cached = templateCache.get(spec.id)
  if (cached) return cached

  if (typeof document !== 'undefined') {
    const refSize = 48
    const lines = spec.text.split('\n')
    const maxLineChars = Math.max(...lines.map((l) => Array.from(l).length))
    const pad = Math.ceil(refSize * 0.4)
    const canvasW = Math.max(64, Math.ceil(refSize * (maxLineChars * 1.15) + pad * 2))
    const canvasH = Math.max(64, Math.ceil(refSize * (lines.length + 0.6) + pad * 2))

    const canvas = document.createElement('canvas')
    canvas.width = canvasW
    canvas.height = canvasH
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (ctx) {
      ctx.clearRect(0, 0, canvasW, canvasH)
      ctx.font = `bold ${refSize}px ${formatFontFamilyForCanvas(spec.font)}`
      ctx.textBaseline = 'alphabetic'
      ctx.textAlign = 'left'
      ctx.fillStyle = '#ffffff'

      const strut = ctx.measureText('Hg')
      const ascent =
        typeof strut.fontBoundingBoxAscent === 'number' && Number.isFinite(strut.fontBoundingBoxAscent)
          ? strut.fontBoundingBoxAscent
          : refSize * 0.85
      const descent =
        typeof strut.fontBoundingBoxDescent === 'number' && Number.isFinite(strut.fontBoundingBoxDescent)
          ? strut.fontBoundingBoxDescent
          : refSize * 0.15

      for (let i = 0; i < lines.length; i += 1) {
        const baseY = pad + i * refSize + (refSize + ascent - descent) / 2
        ctx.fillText(lines[i], pad, baseY)
      }

      const img = ctx.getImageData(0, 0, canvasW, canvasH).data
      let minX = canvasW
      let minY = canvasH
      let maxX = -1
      let maxY = -1
      for (let y = 0; y < canvasH; y += 1) {
        for (let x = 0; x < canvasW; x += 1) {
          if (img[(y * canvasW + x) * 4 + 3] >= 12) {
            if (x < minX) minX = x
            if (x > maxX) maxX = x
            if (y < minY) minY = y
            if (y > maxY) maxY = y
          }
        }
      }

      if (maxX >= minX && maxY >= minY) {
        const cropW = maxX - minX + 1
        const cropH = maxY - minY + 1
        const maxMaskDim = 48
        const downScale = Math.min(1, maxMaskDim / Math.max(cropW, cropH))
        const maskW = Math.max(4, Math.round(cropW * downScale))
        const maskH = Math.max(4, Math.round(cropH * downScale))
        const alphaMask = new Float32Array(maskW * maskH)

        for (let my = 0; my < maskH; my += 1) {
          const sy0 = minY + (my / maskH) * cropH
          const sy1 = minY + ((my + 1) / maskH) * cropH
          const iy0 = Math.max(minY, Math.floor(sy0))
          const iy1 = Math.min(maxY, Math.floor(Math.max(sy0, sy1 - 1e-6)))
          for (let mx = 0; mx < maskW; mx += 1) {
            const sx0 = minX + (mx / maskW) * cropW
            const sx1 = minX + ((mx + 1) / maskW) * cropW
            const ix0 = Math.max(minX, Math.floor(sx0))
            const ix1 = Math.min(maxX, Math.floor(Math.max(sx0, sx1 - 1e-6)))
            let sum = 0
            let cnt = 0
            for (let y = iy0; y <= iy1; y += 1) {
              for (let x = ix0; x <= ix1; x += 1) {
                sum += img[(y * canvasW + x) * 4 + 3] / 255
                cnt += 1
              }
            }
            alphaMask[my * maskW + mx] = cnt > 0 ? sum / cnt : 0
          }
        }

        const uMin = (minX - pad) / refSize
        const vMin = (minY - pad) / refSize
        const uMax = (maxX + 1 - pad) / refSize
        const vMax = (maxY + 1 - pad) / refSize
        const tmpl: GlyphTemplate = {
          spec,
          maskW,
          maskH,
          alphaMask,
          uMin,
          vMin,
          uMax,
          vMax,
          centerU: (uMin + uMax) / 2,
          centerV: (vMin + vMax) / 2,
          aspect: (uMax - uMin) / Math.max(1e-3, vMax - vMin),
        }
        templateCache.set(spec.id, tmpl)
        return tmpl
      }
    }
  }

  // Analytical fallback for non-DOM environments (Node unit tests)
  const tmpl = buildFallbackTemplate(spec)
  templateCache.set(spec.id, tmpl)
  return tmpl
}

function buildFallbackTemplate(spec: GlyphSpec): GlyphTemplate {
  const maskW = 24
  const maskH = 24
  const alphaMask = new Float32Array(maskW * maskH)

  let uMin = 0
  let vMin = 0
  let uMax = 1
  let vMax = 1

  if (spec.id.startsWith('blk-')) {
    const lines = spec.text.split('\n')
    const cols = Array.from(lines[0]).length
    const rows = lines.length
    uMax = cols * 0.7085
    vMax = rows
    alphaMask.fill(1)
  } else if (spec.id === 'tri-ll') {
    for (let y = 0; y < maskH; y += 1) {
      for (let x = 0; x < maskW; x += 1) {
        alphaMask[y * maskW + x] = x <= y ? 1 : 0
      }
    }
  } else if (spec.id === 'tri-up') {
    uMin = 0.07
    uMax = 0.93
    vMin = 0.11
    vMax = 0.90
    for (let y = 0; y < maskH; y += 1) {
      const ny = (y + 0.5) / maskH
      for (let x = 0; x < maskW; x += 1) {
        const nx = (x + 0.5) / maskW
        alphaMask[y * maskW + x] = Math.abs(nx - 0.5) <= ny * 0.5 ? 1 : 0
      }
    }
  } else if (spec.id === 'cir-1') {
    uMin = 0.04
    uMax = 0.96
    vMin = 0.05
    vMax = 0.95
    for (let y = 0; y < maskH; y += 1) {
      const ny = (y + 0.5) / maskH - 0.5
      for (let x = 0; x < maskW; x += 1) {
        const nx = (x + 0.5) / maskW - 0.5
        alphaMask[y * maskW + x] = nx * nx + ny * ny <= 0.25 ? 1 : 0
      }
    }
  } else {
    const cols = Array.from(spec.text).length
    uMax = cols
    vMin = 0.43
    vMax = 0.57
    alphaMask.fill(1)
  }

  return {
    spec,
    maskW,
    maskH,
    alphaMask,
    uMin,
    vMin,
    uMax,
    vMax,
    centerU: (uMin + uMax) / 2,
    centerV: (vMin + vMax) / 2,
    aspect: (uMax - uMin) / Math.max(1e-3, vMax - vMin),
  }
}

function selectTemplatesForPreset(preset: PrimitiveShapePreset): GlyphTemplate[] {
  let specs: GlyphSpec[]
  if (preset === 'blocks') {
    specs = ALL_GLYPH_SPECS.filter((s) => s.group === 'block' || s.id === 'blk-5x1')
  } else if (preset === 'triangles') {
    specs = ALL_GLYPH_SPECS.filter((s) => s.group === 'triangle')
  } else if (preset === 'circles') {
    specs = ALL_GLYPH_SPECS.filter((s) => s.group === 'circle')
  } else {
    specs = [...ALL_GLYPH_SPECS]
  }
  return specs.map(getGlyphTemplate)
}

function resolveArtRect(
  bitmap: SourceBitmap,
  opts: {
    canvasFillRatio: number
    centerOnCanvas: boolean
    originX: number
    originY: number
    screenWidth: number
    screenHeight: number
    allowNegativeValues: boolean
  }
): { x: number; y: number; width: number; height: number } {
  const fill = clamp(opts.canvasFillRatio, 0.15, 1)
  const availW = Math.max(20, opts.screenWidth * fill)
  const availH = Math.max(20, opts.screenHeight * fill)
  const aspect = bitmap.width / Math.max(1, bitmap.height)
  let width: number
  let height: number
  if (availW / availH > aspect) {
    height = availH
    width = height * aspect
  } else {
    width = availW
    height = width / Math.max(1e-4, aspect)
  }
  width = Math.max(16, Math.round(width))
  height = Math.max(16, Math.round(height))

  let x = opts.centerOnCanvas ? (opts.screenWidth - width) / 2 : opts.originX
  let y = opts.centerOnCanvas ? (opts.screenHeight - height) / 2 : opts.originY
  if (!opts.allowNegativeValues) {
    x = Math.max(0, x)
    y = Math.max(0, y)
  }
  return { x: Math.round(x), y: Math.round(y), width, height }
}

function buildWorkingBuffer(
  bitmap: SourceBitmap,
  maxDim: number,
  alphaCutoff: number
): {
  workW: number
  workH: number
  targetR: Float32Array
  targetG: Float32Array
  targetB: Float32Array
  opaqueMask: Uint8Array
  opaqueCount: number
  hasTransparency: boolean
} {
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height))
  const workW = Math.max(8, Math.round(bitmap.width * scale))
  const workH = Math.max(8, Math.round(bitmap.height * scale))
  const total = workW * workH

  const targetR = new Float32Array(total)
  const targetG = new Float32Array(total)
  const targetB = new Float32Array(total)
  const opaqueMask = new Uint8Array(total)

  const scaleX = bitmap.width / workW
  const scaleY = bitmap.height / workH
  const alphaNorm = clamp(alphaCutoff / 255, 0.01, 0.99)
  let opaqueCount = 0

  for (let ty = 0; ty < workH; ty += 1) {
    const y0 = ty * scaleY
    const y1 = (ty + 1) * scaleY
    const sy0 = Math.max(0, Math.floor(y0))
    const sy1 = Math.min(bitmap.height - 1, Math.floor(Math.max(y0, y1 - 1e-6)))

    for (let tx = 0; tx < workW; tx += 1) {
      const x0 = tx * scaleX
      const x1 = (tx + 1) * scaleX
      const sx0 = Math.max(0, Math.floor(x0))
      const sx1 = Math.min(bitmap.width - 1, Math.floor(Math.max(x0, x1 - 1e-6)))

      let sumW = 0
      let sumA = 0
      let sr = 0
      let sg = 0
      let sb = 0

      for (let sy = sy0; sy <= sy1; sy += 1) {
        const wy = Math.min(sy + 1, y1) - Math.max(sy, y0)
        if (wy <= 0) continue
        const rowOff = sy * bitmap.width * 4
        for (let sx = sx0; sx <= sx1; sx += 1) {
          const wx = Math.min(sx + 1, x1) - Math.max(sx, x0)
          if (wx <= 0) continue
          const w = wx * wy
          const idx = rowOff + sx * 4
          const a = bitmap.data[idx + 3] / 255
          sumW += w
          sumA += a * w
          sr += bitmap.data[idx] * a * w
          sg += bitmap.data[idx + 1] * a * w
          sb += bitmap.data[idx + 2] * a * w
        }
      }

      const outIdx = ty * workW + tx
      const avgA = sumW > 0 ? sumA / sumW : 0
      if (avgA >= alphaNorm && sumA > 1e-6) {
        targetR[outIdx] = sr / sumA
        targetG[outIdx] = sg / sumA
        targetB[outIdx] = sb / sumA
        opaqueMask[outIdx] = 1
        opaqueCount += 1
      }
    }
  }

  const hasTransparency = opaqueCount < total * 0.98
  return { workW, workH, targetR, targetG, targetB, opaqueMask, opaqueCount, hasTransparency }
}

interface CandidateParams {
  template: GlyphTemplate
  cx: number // in art-relative canvas pixels [0..artW]
  cy: number // in art-relative canvas pixels [0..artH]
  size: number // integer M7 size [10..127]
  zRotate: number // integer [0..359]
  opacity: number // rounded [0.1..1.0]
}

interface EvaluatedCandidate {
  params: CandidateParams
  x: number // absolute canvas X
  y: number // absolute canvas Y
  r: number
  g: number
  b: number
  improvement: number
}

function buildExactSolidBackdropText(
  targetW: number,
  targetH: number,
  blockWidthPerEm: number
): { text: string; size: number } {
  let bestSize = clamp(Math.round(targetH), M7_RULES.size.min, M7_RULES.size.max)
  let bestRows = 1
  let bestCols = 1
  let bestErr = Infinity

  const minRows = Math.max(1, Math.ceil(targetH / M7_RULES.size.max))
  const maxRows = Math.min(20, Math.max(minRows, Math.floor(targetH / M7_RULES.size.min)))

  for (let rows = minRows; rows <= maxRows; rows += 1) {
    const size = clamp(Math.round(targetH / rows), M7_RULES.size.min, M7_RULES.size.max)
    const cols = Math.max(1, Math.round(targetW / (size * blockWidthPerEm)))
    if (cols * rows + (rows - 1) > 255) continue
    const wErr = Math.abs(cols * size * blockWidthPerEm - targetW)
    const hErr = Math.abs(rows * size - targetH)
    const totalErr = wErr + hErr + (cols * rows) * 0.02
    if (totalErr < bestErr) {
      bestErr = totalErr
      bestSize = size
      bestRows = rows
      bestCols = cols
    }
  }

  const line = '█'.repeat(Math.max(1, bestCols))
  return {
    text: Array.from({ length: Math.max(1, bestRows) }, () => line).join('\n'),
    size: bestSize,
  }
}

/**
 * Stateful, progressive M7 Geometric Primitive Fitter.
 * Supports step-by-step live preview, pause/resume, and incremental "+N entities" refinement!
 */
export class M7PrimitiveSession {
  readonly options: PrimitiveFitOptions
  readonly artBounds: { x: number; y: number; width: number; height: number }

  private readonly workW: number
  private readonly workH: number
  private readonly workScaleX: number
  private readonly workScaleY: number
  private readonly targetR: Float32Array
  private readonly targetG: Float32Array
  private readonly targetB: Float32Array
  private readonly opaqueMask: Uint8Array
  private readonly opaqueCount: number
  private readonly hasTransparency: boolean

  private readonly curR: Float32Array
  private readonly curG: Float32Array
  private readonly curB: Float32Array
  private readonly pixelErr: Float32Array
  private readonly errCdf: Float64Array
  private readonly templates: GlyphTemplate[]
  private readonly templateCumWeights: number[]
  private readonly rng: () => number

  private readonly danmakus: DanmakuItem[] = []
  private totalErr = 0
  private nextLayer: number

  constructor(bitmap: SourceBitmap, options: PrimitiveFitOptions) {
    this.options = { ...options }
    this.artBounds = resolveArtRect(bitmap, options)
    this.nextLayer = Math.max(0, Math.round(options.baseLayer))
    this.rng = makeSeededRng(options.seed ?? 1337)

    const maxWorkDim = options.quality === 'high' ? 160 : options.quality === 'fast' ? 104 : 132
    const buf = buildWorkingBuffer(bitmap, maxWorkDim, options.alphaCutoff)
    this.workW = buf.workW
    this.workH = buf.workH
    this.workScaleX = this.workW / Math.max(1, this.artBounds.width)
    this.workScaleY = this.workH / Math.max(1, this.artBounds.height)
    this.targetR = buf.targetR
    this.targetG = buf.targetG
    this.targetB = buf.targetB
    this.opaqueMask = buf.opaqueMask
    this.opaqueCount = Math.max(1, buf.opaqueCount)
    this.hasTransparency = buf.hasTransparency

    const total = this.workW * this.workH
    this.curR = new Float32Array(total)
    this.curG = new Float32Array(total)
    this.curB = new Float32Array(total)
    this.pixelErr = new Float32Array(total)
    this.errCdf = new Float64Array(total)

    this.templates = selectTemplatesForPreset(options.shapePreset)
    let wAcc = 0
    this.templateCumWeights = this.templates.map((t) => {
      wAcc += t.spec.weight
      return wAcc
    })

    // Initialize current buffer (transparent cutouts start neutral dark; opaque photos get optional 1-entity backdrop)
    this.initBaselineBuffer()
  }

  private initBaselineBuffer(): void {
    const total = this.workW * this.workH
    let sr = 0
    let sg = 0
    let sb = 0
    let cnt = 0
    for (let i = 0; i < total; i += 1) {
      if (this.opaqueMask[i]) {
        sr += this.targetR[i]
        sg += this.targetG[i]
        sb += this.targetB[i]
        cnt += 1
      }
    }
    const meanR = cnt > 0 ? clampByte(sr / cnt) : 24
    const meanG = cnt > 0 ? clampByte(sg / cnt) : 24
    const meanB = cnt > 0 ? clampByte(sb / cnt) : 24

    if (this.options.useBackdrop && !this.hasTransparency && cnt > 0) {
      // Emit 1 single Microsoft YaHei seamless solid block covering the exact artBounds
      const blockTmpl = getGlyphTemplate(ALL_GLYPH_SPECS[0])
      const blockWidthPerEm = Math.max(0.5, blockTmpl.uMax - blockTmpl.uMin)
      const backdrop = buildExactSolidBackdropText(this.artBounds.width, this.artBounds.height, blockWidthPerEm)
      this.danmakus.push(
        this.buildDanmaku(
          backdrop.text,
          'Microsoft YaHei',
          backdrop.size,
          this.artBounds.x,
          this.artBounds.y,
          0,
          1,
          meanR,
          meanG,
          meanB
        )
      )

      for (let i = 0; i < total; i += 1) {
        this.curR[i] = meanR
        this.curG[i] = meanG
        this.curB[i] = meanB
      }
    } else {
      // Start from dark canvas (0, 0, 0) without a solid rectangle backdrop
      this.curR.fill(16)
      this.curG.fill(16)
      this.curB.fill(16)
    }

    this.recomputeErrorMap()
  }

  private recomputeErrorMap(): void {
    let sum = 0
    for (let i = 0; i < this.pixelErr.length; i += 1) {
      if (this.opaqueMask[i]) {
        const dr = this.targetR[i] - this.curR[i]
        const dg = this.targetG[i] - this.curG[i]
        const db = this.targetB[i] - this.curB[i]
        const err = dr * dr + dg * dg + db * db
        this.pixelErr[i] = err
        sum += err
      } else {
        this.pixelErr[i] = 0
      }
      this.errCdf[i] = sum
    }
    this.totalErr = sum
  }

  private pickTemplate(): GlyphTemplate {
    const totalW = this.templateCumWeights[this.templateCumWeights.length - 1]
    const r = this.rng() * totalW
    for (let i = 0; i < this.templateCumWeights.length; i += 1) {
      if (r <= this.templateCumWeights[i]) return this.templates[i]
    }
    return this.templates[0]
  }

  private sampleHighErrorCenter(): { cx: number; cy: number } {
    const total = this.errCdf[this.errCdf.length - 1]
    let idx: number
    if (total > 1 && this.rng() < 0.78) {
      const target = this.rng() * total
      let lo = 0
      let hi = this.errCdf.length - 1
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (this.errCdf[mid] < target) lo = mid + 1
        else hi = mid
      }
      idx = lo
    } else {
      idx = Math.floor(this.rng() * this.pixelErr.length)
    }
    const wy = Math.floor(idx / this.workW)
    const wx = idx - wy * this.workW
    return {
      cx: (wx + 0.5) / this.workScaleX,
      cy: (wy + 0.5) / this.workScaleY,
    }
  }

  private resolveTopLeft(params: CandidateParams): { x: number; y: number } {
    const rad = (params.zRotate * Math.PI) / 180
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)
    const cu = params.template.centerU
    const cv = params.template.centerV
    const absCx = this.artBounds.x + params.cx
    const absCy = this.artBounds.y + params.cy
    const rawX = absCx - params.size * (cu * cos - cv * sin)
    const rawY = absCy - params.size * (cu * sin + cv * cos)
    return {
      x: formatCoord(rawX, this.options.allowNegativeValues),
      y: formatCoord(rawY, this.options.allowNegativeValues),
    }
  }

  /**
   * Single-pass analytical optimal RGB & exact error-reduction scorer.
   * Evaluates the exact discrete M7 danmaku parameters including OOB & transparent-spill penalties.
   */
  private evaluateCandidate(rawParams: CandidateParams): EvaluatedCandidate | null {
    const t = rawParams.template
    const maxS = t.spec.maxSize ? Math.min(M7_RULES.size.max, t.spec.maxSize) : M7_RULES.size.max
    const size = clamp(Math.round(rawParams.size), M7_RULES.size.min, maxS)
    const zRotate = ((Math.round(rawParams.zRotate) % 360) + 360) % 360
    const opacity = this.options.allowTransparency
      ? roundOpacityValue(clamp(rawParams.opacity, this.options.minOpacity, this.options.maxOpacity))
      : 1
    if (opacity <= 0.02) return null

    const params: CandidateParams = {
      template: t,
      cx: clamp(rawParams.cx, -size * 0.2, this.artBounds.width + size * 0.2),
      cy: clamp(rawParams.cy, -size * 0.2, this.artBounds.height + size * 0.2),
      size,
      zRotate,
      opacity,
    }

    const { x, y } = this.resolveTopLeft(params)
    const relX = x - this.artBounds.x
    const relY = y - this.artBounds.y

    const rad = (zRotate * Math.PI) / 180
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)

    // Compute world-space AABB of the transformed glyph ink box (in art-relative canvas px)
    const u0 = t.uMin * size
    const u1 = t.uMax * size
    const v0 = t.vMin * size
    const v1 = t.vMax * size

    const c0x = relX + u0 * cos - v0 * sin
    const c0y = relY + u0 * sin + v0 * cos
    const c1x = relX + u1 * cos - v0 * sin
    const c1y = relY + u1 * sin + v0 * cos
    const c2x = relX + u0 * cos - v1 * sin
    const c2y = relY + u0 * sin + v1 * cos
    const c3x = relX + u1 * cos - v1 * sin
    const c3y = relY + u1 * sin + v1 * cos

    const minPxX = Math.min(c0x, c1x, c2x, c3x) * this.workScaleX
    const maxPxX = Math.max(c0x, c1x, c2x, c3x) * this.workScaleX
    const minPxY = Math.min(c0y, c1y, c2y, c3y) * this.workScaleY
    const maxPxY = Math.max(c0y, c1y, c2y, c3y) * this.workScaleY

    const rawBx0 = Math.floor(minPxX)
    const rawBx1 = Math.ceil(maxPxX)
    const rawBy0 = Math.floor(minPxY)
    const rawBy1 = Math.ceil(maxPxY)

    const bx0 = Math.max(0, rawBx0)
    const bx1 = Math.min(this.workW - 1, rawBx1)
    const by0 = Math.max(0, rawBy0)
    const by1 = Math.min(this.workH - 1, rawBy1)

    if (bx0 > bx1 || by0 > by1) return null

    // Fast geometric overhang penalty to keep M7 primitives cleanly inside the rectangular art frame
    const rawArea = Math.max(1, (rawBx1 - rawBx0 + 1) * (rawBy1 - rawBy0 + 1))
    const clippedArea = (bx1 - bx0 + 1) * (by1 - by0 + 1)
    const oobPixels = Math.max(0, rawArea - clippedArea)
    const oobPenalty = oobPixels * opacity * opacity * 18000

    const invSize = 1 / size
    const uSpan = Math.max(1e-4, t.uMax - t.uMin)
    const vSpan = Math.max(1e-4, t.vMax - t.vMin)
    const invUSpan = t.maskW / uSpan
    const invVSpan = t.maskH / vSpan

    const stepX = 1 / this.workScaleX
    const stepY = 1 / this.workScaleY
    // Inverse rotation maps (dx, dy) -> (u, v) in normalized em units:
    // u = (dx * cos + dy * sin) / size
    // v = (-dx * sin + dy * cos) / size
    const duDx = stepX * cos * invSize
    const dvDx = -stepX * sin * invSize
    const duDy = stepY * sin * invSize
    const dvDy = stepY * cos * invSize

    const startDx = (bx0 + 0.5) * stepX - relX
    const startDy = (by0 + 0.5) * stepY - relY
    let rowU = (startDx * cos + startDy * sin) * invSize
    let rowV = (-startDx * sin + startDy * cos) * invSize

    let sumA2 = 0
    let sumAQr = 0
    let sumAQg = 0
    let sumAQb = 0
    let sumQ2 = 0
    let sumOldErr = 0
    let spillPenalty = oobPenalty
    const transparentSpillCost = 22000

    const mask = t.alphaMask
    const mW = t.maskW
    const mH = t.maskH
    const tR = this.targetR
    const tG = this.targetG
    const tB = this.targetB
    const cR = this.curR
    const cG = this.curG
    const cB = this.curB
    const opq = this.opaqueMask
    const pErr = this.pixelErr

    for (let wy = by0; wy <= by1; wy += 1) {
      let u = rowU
      let v = rowV
      const rowOff = wy * this.workW

      for (let wx = bx0; wx <= bx1; wx += 1) {
        if (u >= t.uMin && u < t.uMax && v >= t.vMin && v < t.vMax) {
          const mx = Math.floor((u - t.uMin) * invUSpan)
          const my = Math.floor((v - t.vMin) * invVSpan)
          if (mx >= 0 && mx < mW && my >= 0 && my < mH) {
            const mAlpha = mask[my * mW + mx]
            if (mAlpha > 0.05) {
              const a = opacity * mAlpha
              const idx = rowOff + wx
              if (opq[idx]) {
                const oneMinusA = 1 - a
                const qr = tR[idx] - oneMinusA * cR[idx]
                const qg = tG[idx] - oneMinusA * cG[idx]
                const qb = tB[idx] - oneMinusA * cB[idx]
                sumA2 += a * a
                sumAQr += a * qr
                sumAQg += a * qg
                sumAQb += a * qb
                sumQ2 += qr * qr + qg * qg + qb * qb
                sumOldErr += pErr[idx]
              } else {
                spillPenalty += a * a * transparentSpillCost
              }
            }
          }
        }
        u += duDx
        v += dvDx
      }
      rowU += duDy
      rowV += dvDy
    }

    if (sumA2 < 0.05) return null

    const r = clampByte(sumAQr / sumA2)
    const g = clampByte(sumAQg / sumA2)
    const b = clampByte(sumAQb / sumA2)

    const newErr = sumQ2 - 2 * (r * sumAQr + g * sumAQg + b * sumAQb) + (r * r + g * g + b * b) * sumA2
    const improvement = sumOldErr - newErr - spillPenalty

    return { params, x, y, r, g, b, improvement }
  }

  private commitCandidate(best: EvaluatedCandidate): void {
    const { params, x, y, r, g, b } = best
    const t = params.template
    const size = params.size
    const rad = (params.zRotate * Math.PI) / 180
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)
    const opacity = params.opacity

    const relX = x - this.artBounds.x
    const relY = y - this.artBounds.y

    const u0 = t.uMin * size
    const u1 = t.uMax * size
    const v0 = t.vMin * size
    const v1 = t.vMax * size
    const minPxX = Math.min(
      relX + u0 * cos - v0 * sin,
      relX + u1 * cos - v0 * sin,
      relX + u0 * cos - v1 * sin,
      relX + u1 * cos - v1 * sin
    ) * this.workScaleX
    const maxPxX = Math.max(
      relX + u0 * cos - v0 * sin,
      relX + u1 * cos - v0 * sin,
      relX + u0 * cos - v1 * sin,
      relX + u1 * cos - v1 * sin
    ) * this.workScaleX
    const minPxY = Math.min(
      relY + u0 * sin + v0 * cos,
      relY + u1 * sin + v0 * cos,
      relY + u0 * sin + v1 * cos,
      relY + u1 * sin + v1 * cos
    ) * this.workScaleY
    const maxPxY = Math.max(
      relY + u0 * sin + v0 * cos,
      relY + u1 * sin + v0 * cos,
      relY + u0 * sin + v1 * cos,
      relY + u1 * sin + v1 * cos
    ) * this.workScaleY

    const bx0 = Math.max(0, Math.floor(minPxX))
    const bx1 = Math.min(this.workW - 1, Math.ceil(maxPxX))
    const by0 = Math.max(0, Math.floor(minPxY))
    const by1 = Math.min(this.workH - 1, Math.ceil(maxPxY))

    const invSize = 1 / size
    const invUSpan = t.maskW / Math.max(1e-4, t.uMax - t.uMin)
    const invVSpan = t.maskH / Math.max(1e-4, t.vMax - t.vMin)
    const stepX = 1 / this.workScaleX
    const stepY = 1 / this.workScaleY
    const duDx = stepX * cos * invSize
    const dvDx = -stepX * sin * invSize
    const duDy = stepY * sin * invSize
    const dvDy = stepY * cos * invSize

    const startDx = (bx0 + 0.5) * stepX - relX
    const startDy = (by0 + 0.5) * stepY - relY
    let rowU = (startDx * cos + startDy * sin) * invSize
    let rowV = (-startDx * sin + startDy * cos) * invSize

    for (let wy = by0; wy <= by1; wy += 1) {
      let u = rowU
      let v = rowV
      const rowOff = wy * this.workW
      for (let wx = bx0; wx <= bx1; wx += 1) {
        if (u >= t.uMin && u < t.uMax && v >= t.vMin && v < t.vMax) {
          const mx = Math.floor((u - t.uMin) * invUSpan)
          const my = Math.floor((v - t.vMin) * invVSpan)
          if (mx >= 0 && mx < t.maskW && my >= 0 && my < t.maskH) {
            const mAlpha = t.alphaMask[my * t.maskW + mx]
            if (mAlpha > 0.05) {
              const a = opacity * mAlpha
              const oneMinusA = 1 - a
              const idx = rowOff + wx
              this.curR[idx] = oneMinusA * this.curR[idx] + a * r
              this.curG[idx] = oneMinusA * this.curG[idx] + a * g
              this.curB[idx] = oneMinusA * this.curB[idx] + a * b
            }
          }
        }
        u += duDx
        v += dvDx
      }
      rowU += duDy
      rowV += dvDy
    }

    this.recomputeErrorMap()
    this.danmakus.push(this.buildDanmaku(t.spec.text, t.spec.font, size, x, y, params.zRotate, opacity, r, g, b))
  }

  private buildDanmaku(
    text: string,
    font: string,
    size: number,
    x: number,
    y: number,
    zRotate: number,
    opacity: number,
    r: number,
    g: number,
    b: number
  ): DanmakuItem {
    const safeX = formatCoord(x, this.options.allowNegativeValues)
    const safeY = formatCoord(y, this.options.allowNegativeValues)
    const safeOpacity = roundOpacityValue(clamp(opacity, 0.05, 1))
    const item: DanmakuItem = {
      id: '',
      layer: this.nextLayer,
      startTime: Math.max(0, Math.round(this.options.startTime)),
      content: {
        text,
        font,
        size: clamp(Math.round(size), M7_RULES.size.min, M7_RULES.size.max),
        color: rgbToHex(r, g, b),
        stroke: Boolean(this.options.stroke),
      },
      transform: {
        start: { x: safeX, y: safeY },
        end: { x: safeX, y: safeY },
        zRotate: ((Math.round(zRotate) % 360) + 360) % 360,
        yRotate: 0,
      },
      opacity: {
        from: safeOpacity,
        to: safeOpacity,
      },
      animation: {
        duration: Math.max(1, Math.round(this.options.duration)),
        moveDuration: 0,
        delay: 0,
        easing: 'speedup',
      },
    }
    this.nextLayer += 1
    return item
  }

  /**
   * Performs one greedy primitive-selection + hill-climbing iteration.
   * Returns `true` if a helpful M7 danmaku was added.
   */
  stepOne(totalTarget: number): boolean {
    const progress = clamp(this.danmakus.length / Math.max(1, totalTarget), 0, 1)
    const numCandidates = this.options.quality === 'high' ? 68 : this.options.quality === 'fast' ? 28 : 44
    const hillSteps = this.options.quality === 'high' ? 42 : this.options.quality === 'fast' ? 18 : 28

    // Coarse-to-fine size envelope: big color masses early, fine edges & eyes later
    const maxArtDim = Math.max(this.artBounds.width, this.artBounds.height)
    const maxDynamicSize = clamp(
      Math.round(Math.min(127, maxArtDim * (0.55 - 0.34 * progress))),
      18,
      127
    )
    const minDynamicSize = M7_RULES.size.min

    let best: EvaluatedCandidate | null = null

    for (let i = 0; i < numCandidates; i += 1) {
      const tmpl = this.pickTemplate()
      const { cx, cy } = this.sampleHighErrorCenter()
      // Power-law size sampling biases toward finer detail as progress grows
      const u = this.rng()
      const size = Math.round(minDynamicSize + Math.pow(u, 1.3 + progress * 1.4) * (maxDynamicSize - minDynamicSize))
      const zRotate = tmpl.spec.group === 'circle' ? 0 : Math.floor(this.rng() * 360)
      const opacity = this.options.allowTransparency
        ? this.options.minOpacity + this.rng() * (this.options.maxOpacity - this.options.minOpacity)
        : 1

      const evaluated = this.evaluateCandidate({ template: tmpl, cx, cy, size, zRotate, opacity })
      if (evaluated && (!best || evaluated.improvement > best.improvement)) {
        best = evaluated
      }
    }

    if (!best) return false

    // Local hill climbing with decaying perturbation radius
    let cur = best
    const basePosStep = Math.max(4, Math.min(this.artBounds.width, this.artBounds.height) * 0.08)

    for (let s = 0; s < hillSteps; s += 1) {
      const decay = 1 - s / hillSteps
      const posStep = Math.max(1.2, basePosStep * decay)
      const sizeStep = Math.max(1, Math.round(18 * decay))
      const rotStep = Math.max(2, Math.round(28 * decay))

      const mutated: CandidateParams = { ...cur.params }
      const mutationKind = Math.floor(this.rng() * 6)
      if (mutationKind === 0) {
        mutated.cx += (this.rng() * 2 - 1) * posStep
        mutated.cy += (this.rng() * 2 - 1) * posStep
      } else if (mutationKind === 1) {
        mutated.size += Math.round((this.rng() * 2 - 1) * sizeStep)
      } else if (mutationKind === 2 && mutated.template.spec.group !== 'circle') {
        mutated.zRotate += Math.round((this.rng() * 2 - 1) * rotStep)
      } else if (mutationKind === 3 && this.options.allowTransparency) {
        mutated.opacity += (this.rng() * 2 - 1) * 0.16 * decay
      } else if (mutationKind === 4 && this.templates.length > 1) {
        mutated.template = this.pickTemplate()
      } else {
        mutated.cx += (this.rng() * 2 - 1) * posStep * 0.6
        mutated.cy += (this.rng() * 2 - 1) * posStep * 0.6
        mutated.size += Math.round((this.rng() * 2 - 1) * Math.max(1, sizeStep * 0.6))
        if (mutated.template.spec.group !== 'circle') {
          mutated.zRotate += Math.round((this.rng() * 2 - 1) * Math.max(1, rotStep * 0.6))
        }
      }

      const candidate = this.evaluateCandidate(mutated)
      if (candidate && candidate.improvement > cur.improvement) {
        cur = candidate
      }
    }

    if (cur.improvement <= 0) return false
    this.commitCandidate(cur)
    return true
  }

  getCount(): number {
    return this.danmakus.length
  }

  getSnapshot(target: number): PrimitiveProgressSnapshot {
    const rmse = Math.sqrt(this.totalErr / (this.opaqueCount * 3))
    const similarity = clamp((1 - rmse / 255) * 100, 0, 100)
    return {
      completed: this.danmakus.length,
      target,
      similarity: Math.round(similarity * 10) / 10,
      rmse: Math.round(rmse * 10) / 10,
      danmakus: [...this.danmakus],
      artBounds: { ...this.artBounds },
    }
  }
}

/**
 * Synchronous helper for tests or small batches: fits up to `options.targetCount` M7 primitives.
 */
export function fitM7PrimitivesSync(
  bitmap: SourceBitmap,
  options: PrimitiveFitOptions
): PrimitiveProgressSnapshot {
  const session = new M7PrimitiveSession(bitmap, options)
  const target = clamp(Math.round(options.targetCount), 1, 2000)
  while (session.getCount() < target) {
    const added = session.stepOne(target)
    if (!added) break
  }
  return session.getSnapshot(target)
}

interface QuadNode {
  x0: number
  y0: number
  x1: number
  y1: number
  r: number
  g: number
  b: number
  opaqueCount: number
  error: number
}

/**
 * True-Color Adaptive Multi-Scale Quadtree reconstruction using seamless Microsoft YaHei `█` tiles.
 * Splits only high-variance regions (eyes, edges, text) down to `minTileSize` while keeping flat regions large.
 */
export function generateQuadtreeColorArt(
  bitmap: SourceBitmap,
  options: QuadtreeColorOptions
): {
  danmakus: DanmakuItem[]
  artBounds: { x: number; y: number; width: number; height: number }
  similarity: number
} {
  const artBounds = resolveArtRect(bitmap, options)
  const workDim = 256
  const buf = buildWorkingBuffer(bitmap, workDim, options.alphaCutoff)
  const { workW, workH, targetR, targetG, targetB, opaqueMask, opaqueCount } = buf
  if (opaqueCount === 0) {
    return { danmakus: [], artBounds, similarity: 0 }
  }

  // Build 2D integral tables for O(1) mean color & variance error queries over any sub-rectangle
  const stride = workW + 1
  const totalInt = (workH + 1) * stride
  const sumCnt = new Float64Array(totalInt)
  const sumR = new Float64Array(totalInt)
  const sumG = new Float64Array(totalInt)
  const sumB = new Float64Array(totalInt)
  const sumR2 = new Float64Array(totalInt)
  const sumG2 = new Float64Array(totalInt)
  const sumB2 = new Float64Array(totalInt)

  for (let y = 0; y < workH; y += 1) {
    let rc = 0
    let rr = 0
    let rg = 0
    let rb = 0
    let rr2 = 0
    let rg2 = 0
    let rb2 = 0
    const rowOff = y * workW
    const curOff = (y + 1) * stride
    const prevOff = y * stride
    for (let x = 0; x < workW; x += 1) {
      const idx = rowOff + x
      if (opaqueMask[idx]) {
        const r = targetR[idx]
        const g = targetG[idx]
        const b = targetB[idx]
        rc += 1
        rr += r
        rg += g
        rb += b
        rr2 += r * r
        rg2 += g * g
        rb2 += b * b
      }
      sumCnt[curOff + x + 1] = sumCnt[prevOff + x + 1] + rc
      sumR[curOff + x + 1] = sumR[prevOff + x + 1] + rr
      sumG[curOff + x + 1] = sumG[prevOff + x + 1] + rg
      sumB[curOff + x + 1] = sumB[prevOff + x + 1] + rb
      sumR2[curOff + x + 1] = sumR2[prevOff + x + 1] + rr2
      sumG2[curOff + x + 1] = sumG2[prevOff + x + 1] + rg2
      sumB2[curOff + x + 1] = sumB2[prevOff + x + 1] + rb2
    }
  }

  const query = (arr: Float64Array, x0: number, y0: number, x1: number, y1: number) =>
    arr[y1 * stride + x1] - arr[y0 * stride + x1] - arr[y1 * stride + x0] + arr[y0 * stride + x0]

  const buildNode = (x0: number, y0: number, x1: number, y1: number): QuadNode | null => {
    const cnt = query(sumCnt, x0, y0, x1, y1)
    if (cnt < 0.5) return null
    const sr = query(sumR, x0, y0, x1, y1)
    const sg = query(sumG, x0, y0, x1, y1)
    const sb = query(sumB, x0, y0, x1, y1)
    const mr = sr / cnt
    const mg = sg / cnt
    const mb = sb / cnt
    const sr2 = query(sumR2, x0, y0, x1, y1)
    const sg2 = query(sumG2, x0, y0, x1, y1)
    const sb2 = query(sumB2, x0, y0, x1, y1)
    const area = (x1 - x0) * (y1 - y0)
    const emptyCells = Math.max(0, area - cnt)
    // Include transparency-boundary splitting incentive so cutouts refine sharply around edges
    const colorErr = Math.max(0, sr2 - sr * mr + (sg2 - sg * mg) + (sb2 - sb * mb))
    const edgeErr = emptyCells > 0 && cnt > 0 ? emptyCells * 18000 : 0
    return {
      x0,
      y0,
      x1,
      y1,
      r: clampByte(mr),
      g: clampByte(mg),
      b: clampByte(mb),
      opaqueCount: cnt,
      error: colorErr + edgeErr,
    }
  }

  const minTilePx = clamp(Math.round(options.minTileSize), M7_RULES.size.min, 64)
  const scaleXToCanvas = artBounds.width / workW
  const scaleYToCanvas = artBounds.height / workH
  const minWorkW = Math.max(2, Math.ceil((minTilePx * 0.71) / Math.max(1e-4, scaleXToCanvas)))
  const minWorkH = Math.max(2, Math.ceil(minTilePx / Math.max(1e-4, scaleYToCanvas)))
  const targetLeaves = clamp(Math.round(options.targetCount), 1, 2000)

  const root = buildNode(0, 0, workW, workH)
  if (!root) return { danmakus: [], artBounds, similarity: 0 }

  const leaves: QuadNode[] = [root]

  while (leaves.length < targetLeaves) {
    // Pick splittable leaf with highest error
    let bestIdx = -1
    let bestErr = 100
    for (let i = 0; i < leaves.length; i += 1) {
      const node = leaves[i]
      const canSplitX = node.x1 - node.x0 >= minWorkW * 2
      const canSplitY = node.y1 - node.y0 >= minWorkH * 2
      if (!canSplitX && !canSplitY) continue
      if (node.error > bestErr) {
        bestErr = node.error
        bestIdx = i
      }
    }
    if (bestIdx < 0) break

    const node = leaves[bestIdx]
    const w = node.x1 - node.x0
    const h = node.y1 - node.y0
    const canSplitX = w >= minWorkW * 2
    const canSplitY = h >= minWorkH * 2
    const mx = (node.x0 + node.x1) >> 1
    const my = (node.y0 + node.y1) >> 1

    const children: QuadNode[] = []
    if (canSplitX && canSplitY) {
      const c1 = buildNode(node.x0, node.y0, mx, my)
      const c2 = buildNode(mx, node.y0, node.x1, my)
      const c3 = buildNode(node.x0, my, mx, node.y1)
      const c4 = buildNode(mx, my, node.x1, node.y1)
      if (c1) children.push(c1)
      if (c2) children.push(c2)
      if (c3) children.push(c3)
      if (c4) children.push(c4)
    } else if (canSplitX) {
      const c1 = buildNode(node.x0, node.y0, mx, node.y1)
      const c2 = buildNode(mx, node.y0, node.x1, node.y1)
      if (c1) children.push(c1)
      if (c2) children.push(c2)
    } else if (canSplitY) {
      const c1 = buildNode(node.x0, node.y0, node.x1, my)
      const c2 = buildNode(node.x0, my, node.x1, node.y1)
      if (c1) children.push(c1)
      if (c2) children.push(c2)
    }

    if (children.length <= 1) {
      node.error = 0
      continue
    }

    leaves.splice(bestIdx, 1, ...children)
  }

  // Emit largest tiles on lower layers, smallest high-detail tiles on upper layers
  leaves.sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0))

  const blockTmpl = getGlyphTemplate(ALL_GLYPH_SPECS[0])
  const blockWPerEm = Math.max(0.5, blockTmpl.uMax - blockTmpl.uMin)
  const safeOpacity = roundOpacityValue(clamp(options.opacity, 0.05, 1))
  const safeStart = Math.max(0, Math.round(options.startTime))
  const safeDuration = Math.max(1, Math.round(options.duration))
  const baseLayer = Math.max(0, Math.round(options.baseLayer))

  let totalColorErr = 0
  const danmakus: DanmakuItem[] = []

  // For opaque images, place 1 seamless mean-color backdrop at the bottom layer to eliminate any sub-pixel hairlines
  if (!buf.hasTransparency && leaves.length > 1) {
    const backdrop = buildExactSolidBackdropText(artBounds.width, artBounds.height, blockWPerEm)
    danmakus.push({
      id: '',
      layer: baseLayer,
      startTime: safeStart,
      content: {
        text: backdrop.text,
        font: 'Microsoft YaHei',
        size: backdrop.size,
        color: rgbToHex(root.r, root.g, root.b),
        stroke: Boolean(options.stroke),
      },
      transform: {
        start: { x: formatCoord(artBounds.x, options.allowNegativeValues), y: formatCoord(artBounds.y, options.allowNegativeValues) },
        end: { x: formatCoord(artBounds.x, options.allowNegativeValues), y: formatCoord(artBounds.y, options.allowNegativeValues) },
        zRotate: 0,
        yRotate: 0,
      },
      opacity: { from: safeOpacity, to: safeOpacity },
      animation: {
        duration: safeDuration,
        moveDuration: 0,
        delay: 0,
        easing: 'speedup',
      },
    })
  }

  for (let i = 0; i < leaves.length; i += 1) {
    const node = leaves[i]
    const area = (node.x1 - node.x0) * (node.y1 - node.y0)
    // Skip leaves that are mostly transparent in cutout PNGs
    if (node.opaqueCount < area * 0.35) continue

    const tileX = artBounds.x + node.x0 * scaleXToCanvas
    const tileY = artBounds.y + node.y0 * scaleYToCanvas
    const tileW = (node.x1 - node.x0) * scaleXToCanvas
    const tileH = (node.y1 - node.y0) * scaleYToCanvas

    // Choose integer M7 font size & minimal █ grid covering tileW x tileH without vertical gaps
    const rows = Math.max(1, Math.ceil(tileH / M7_RULES.size.max))
    let size = clamp(Math.ceil(tileH / rows), M7_RULES.size.min, M7_RULES.size.max)
    let cols = Math.max(1, Math.ceil(Math.max(1, tileW - 0.5) / (size * blockWPerEm)))
    let actualRows = rows

    while (cols * actualRows + (actualRows - 1) > 255 && size < 127) {
      size = Math.min(127, size + 2)
      actualRows = Math.max(1, Math.ceil(tileH / size))
      cols = Math.max(1, Math.ceil(Math.max(1, tileW - 0.5) / (size * blockWPerEm)))
    }

    const line = '█'.repeat(Math.max(1, cols))
    const text = Array.from({ length: Math.max(1, actualRows) }, () => line).join('\n')

    const sx = formatCoord(tileX, options.allowNegativeValues)
    const sy = formatCoord(tileY, options.allowNegativeValues)

    danmakus.push({
      id: '',
      layer: baseLayer + danmakus.length,
      startTime: safeStart,
      content: {
        text,
        font: 'Microsoft YaHei',
        size,
        color: rgbToHex(node.r, node.g, node.b),
        stroke: Boolean(options.stroke),
      },
      transform: {
        start: { x: sx, y: sy },
        end: { x: sx, y: sy },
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
    })

    // Accumulate true RGB color variance for similarity readout
    const sr = query(sumR, node.x0, node.y0, node.x1, node.y1)
    const sg = query(sumG, node.x0, node.y0, node.x1, node.y1)
    const sb = query(sumB, node.x0, node.y0, node.x1, node.y1)
    const sr2 = query(sumR2, node.x0, node.y0, node.x1, node.y1)
    const sg2 = query(sumG2, node.x0, node.y0, node.x1, node.y1)
    const sb2 = query(sumB2, node.x0, node.y0, node.x1, node.y1)
    totalColorErr += Math.max(
      0,
      sr2 - (sr * sr) / node.opaqueCount +
      (sg2 - (sg * sg) / node.opaqueCount) +
      (sb2 - (sb * sb) / node.opaqueCount)
    )
  }

  const rmse = Math.sqrt(totalColorErr / (opaqueCount * 3))
  const similarity = Math.round(clamp((1 - rmse / 255) * 100, 0, 100) * 10) / 10
  return { danmakus, artBounds, similarity }
}
