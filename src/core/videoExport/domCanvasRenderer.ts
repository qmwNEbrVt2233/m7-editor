import {
  formatFontFamilyForCanvas,
  type ActiveDanmakuDrawState,
  type DanmakuSpriteSpec,
  type IndexedDanmaku,
} from '../render/danmakuRenderer'

export const DOM_STROKE_TEXT_SHADOW =
  '1px 1px 1px #000, -1px -1px 1px #000, -1px 1px 1px #000, 1px -1px 1px #000, ' +
  '1px 0px 1px #000, 0px 1px 1px #000, -1px 0px 1px #000, 0px -1px 1px #000'

const ATLAS_PAGE_SIZE = 2048
const ATLAS_GUTTER_PX = 2
const MAX_STANDALONE_SPRITE_DIM = 4096
const MAX_STANDALONE_SPRITE_PIXELS = 4096 * 2048
const DEFAULT_MAX_ATLAS_CACHE_BYTES = 256 * 1024 * 1024
const DEFAULT_MAX_3D_CACHE_BYTES = 64 * 1024 * 1024
const DEFAULT_MAX_3D_CACHE_ENTRIES = 16

export type DomAtlasEntryMeta = {
  key: string
  /** Atlas page ID, or -1 if oversized (direct viewport) or empty */
  pageId: number
  sx: number
  sy: number
  sw: number
  sh: number
  padLeftPx: number
  padTopPx: number
  oversized?: boolean
  empty?: boolean
}

export type DomAtlasPagePayload = {
  pageId: number
  bitmap: ImageBitmap
  byteSize: number
}

export type DomAtlasBatchResult = {
  pages: DomAtlasPagePayload[]
  entries: DomAtlasEntryMeta[]
}

export type DirectDomLayerItem = {
  text: string
  font: string
  size: number
  color: string
  stroke: boolean
  x: number
  y: number
  zRotateDeg: number
  yRotateDeg: number
  opacity: number
}

export type VideoSampleDrawable = {
  timestamp: number
  displayWidth: number
  displayHeight: number
  drawWithFit: (
    context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    options: { fit: 'fill' | 'contain' | 'cover' }
  ) => void
}

export function buildDomSpriteKey(spec: DanmakuSpriteSpec): string {
  return `${spec.size}\u0000${spec.stroke ? '1' : '0'}\u0000${spec.color}\u0000${spec.font}\u0000${spec.text}`
}

/**
 * Returns true if the entry has any non-trivial Y-axis 3D rotation (including 180deg flip).
 */
export function hasNonZeroYRotate(entry: IndexedDanmaku): boolean {
  const rad = entry.yRotateRad
  if (!Number.isFinite(rad) || rad === 0) {
    return false
  }
  return Math.abs(Math.sin(rad)) > 1e-5 || Math.cos(rad) < 1 - 1e-5
}

/**
 * Strips XML 1.0 illegal control characters and unpaired UTF-16 surrogates, then escapes XML text.
 */
export function escapeXmlText(input: string): string {
  let cleaned = ''
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i)
    // Skip XML 1.0 illegal C0 control characters except \t (0x09), \n (0x0A), \r (0x0D)
    if (
      (code <= 0x08) ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0xfffe ||
      code === 0xffff
    ) {
      continue
    }
    // Validate UTF-16 surrogate pairs so malformed strings never break XML parsing
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0
      if (next >= 0xdc00 && next <= 0xdfff) {
        cleaned += input[i] + input[i + 1]
        i += 1
      } else {
        cleaned += '\uFFFD'
      }
      continue
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      cleaned += '\uFFFD'
      continue
    }
    if (code === 0x26) {
      cleaned += '&amp;'
    } else if (code === 0x3c) {
      cleaned += '&lt;'
    } else if (code === 0x3e) {
      cleaned += '&gt;'
    } else {
      cleaned += input[i]
    }
  }
  return cleaned
}

export function escapeXmlAttr(input: string): string {
  return escapeXmlText(input).replace(/"/g, '&quot;')
}

export function sanitizeCssColor(color: string): string {
  const cleaned = String(color || '#ffffff').replace(/[\r\n\0;{}<>"]/g, '').trim()
  return cleaned || '#ffffff'
}

async function decodeSvgDataUrlToImage(svgMarkup: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.decoding = 'async'
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`
  await img.decode()
  return img
}

let cachedProbeBasic: Promise<boolean> | null = null
let cachedProbeVideoFrame: Promise<boolean> | null = null

/**
 * Verifies that this browser/WebView runtime renders SVG `<foreignObject>` via `data:` URI
 * onto Canvas2D without tainting the canvas (works on Chromium/WebView2; returns false on
 * Safari/WKWebView/WebKitGTK so callers cleanly fall back to the render window).
 */
export function probeDomSvgForeignObjectSupport(
  options: { requireVideoFrame?: boolean } = {}
): Promise<boolean> {
  const requireVideoFrame = Boolean(options.requireVideoFrame)
  if (requireVideoFrame && cachedProbeVideoFrame) {
    return cachedProbeVideoFrame
  }
  if (!requireVideoFrame && cachedProbeBasic) {
    return cachedProbeBasic
  }

  const runProbe = async (): Promise<boolean> => {
    if (
      typeof document === 'undefined' ||
      typeof Image === 'undefined' ||
      typeof createImageBitmap === 'undefined'
    ) {
      return false
    }
    if (requireVideoFrame && typeof VideoFrame === 'undefined') {
      return false
    }

    const canvas = document.createElement('canvas')
    canvas.width = 16
    canvas.height = 16
    let bmp: ImageBitmap | null = null
    let vf: VideoFrame | null = null
    try {
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return false

      const probeSvg =
        '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16">' +
        '<foreignObject width="16" height="16">' +
        '<div xmlns="http://www.w3.org/1999/xhtml" style="margin:0;padding:0;width:16px;height:16px;background:#ffffff;"></div>' +
        '</foreignObject></svg>'
      const img = await decodeSvgDataUrlToImage(probeSvg)
      ctx.clearRect(0, 0, 16, 16)
      ctx.drawImage(img, 0, 0)

      // 1. Verify untainted pixel readback AND actual non-empty rasterization
      const pixel = ctx.getImageData(8, 8, 1, 1).data
      if (pixel[3] < 200 || pixel[0] < 200) {
        return false
      }

      // 2. Verify ImageBitmap conversion from the drawn canvas stays untainted
      bmp = await createImageBitmap(canvas)
      const checkCanvas = document.createElement('canvas')
      checkCanvas.width = 16
      checkCanvas.height = 16
      try {
        const checkCtx = checkCanvas.getContext('2d', { willReadFrequently: true })
        if (!checkCtx) return false
        checkCtx.drawImage(bmp, 0, 0)
        checkCtx.getImageData(8, 8, 1, 1)
        if (requireVideoFrame) {
          vf = new VideoFrame(checkCanvas, { timestamp: 0, duration: 16667 })
          vf.close()
          vf = null
        }
      } finally {
        checkCanvas.width = 0
        checkCanvas.height = 0
      }

      return true
    } catch {
      return false
    } finally {
      vf?.close()
      bmp?.close()
      canvas.width = 0
      canvas.height = 0
    }
  }

  const promise = runProbe()
  if (requireVideoFrame) {
    cachedProbeVideoFrame = promise
  } else {
    cachedProbeBasic = promise
  }
  return promise
}

type PackedCell = {
  key: string
  spec: DanmakuSpriteSpec
  sx: number
  sy: number
  sw: number
  sh: number
  padLeftPx: number
  padTopPx: number
}

type PendingPageSpec = {
  pageId: number
  width: number
  height: number
  cells: PackedCell[]
}

function makeAbortError(): DOMException {
  return new DOMException('视频导出已取消', 'AbortError')
}

/**
 * Main-thread real browser DOM sprite atlas & 3D layer builder using SVG `<foreignObject>`.
 * Produces untainted `ImageBitmap`s matching DanmakuLayer.vue's exact Blink HTML/CSS layout,
 * font fallback, kerning, emoji rendering, 8-way `text-shadow` stroke, and 3D perspective.
 */
export class DomSpriteAtlasBuilder {
  readonly outputWidth: number
  readonly outputHeight: number
  readonly screenWidth: number
  readonly screenHeight: number
  readonly scaleX: number
  readonly scaleY: number

  private nextPageId = 1
  private measureContainer: HTMLDivElement | null = null
  private rasterCanvas: HTMLCanvasElement | null = null
  private rasterCtx: CanvasRenderingContext2D | null = null
  private layerCanvas: HTMLCanvasElement | null = null
  private layerCtx: CanvasRenderingContext2D | null = null

  constructor(
    outputWidth: number,
    outputHeight: number,
    screenWidth: number,
    screenHeight: number
  ) {
    this.outputWidth = outputWidth
    this.outputHeight = outputHeight
    this.screenWidth = screenWidth
    this.screenHeight = screenHeight
    this.scaleX = outputWidth / Math.max(1, screenWidth)
    this.scaleY = outputHeight / Math.max(1, screenHeight)
  }

  private ensureMeasureContainer(): HTMLDivElement {
    if (!this.measureContainer) {
      const container = document.createElement('div')
      container.setAttribute('aria-hidden', 'true')
      container.style.cssText =
        'position:fixed;left:-99999px;top:-99999px;visibility:hidden;pointer-events:none;' +
        'width:max-content;height:max-content;overflow:visible;contain:layout style;'
      document.body.appendChild(container)
      this.measureContainer = container
    }
    return this.measureContainer
  }

  private ensureRasterCanvas(width: number, height: number): {
    canvas: HTMLCanvasElement
    ctx: CanvasRenderingContext2D
  } {
    if (!this.rasterCanvas) {
      this.rasterCanvas = document.createElement('canvas')
      this.rasterCtx = this.rasterCanvas.getContext('2d')
    }
    if (!this.rasterCtx) {
      throw new Error('无法创建 DOM 纹理图集 2D 画布')
    }
    if (this.rasterCanvas.width !== width || this.rasterCanvas.height !== height) {
      this.rasterCanvas.width = width
      this.rasterCanvas.height = height
    } else {
      this.rasterCtx.clearRect(0, 0, width, height)
    }
    return { canvas: this.rasterCanvas, ctx: this.rasterCtx }
  }

  private ensureLayerCanvas(): {
    canvas: HTMLCanvasElement
    ctx: CanvasRenderingContext2D
  } {
    if (!this.layerCanvas) {
      this.layerCanvas = document.createElement('canvas')
      this.layerCanvas.width = this.outputWidth
      this.layerCanvas.height = this.outputHeight
      this.layerCtx = this.layerCanvas.getContext('2d')
    }
    if (!this.layerCtx) {
      throw new Error('无法创建 DOM 3D 图层 2D 画布')
    }
    this.layerCtx.clearRect(0, 0, this.outputWidth, this.outputHeight)
    return { canvas: this.layerCanvas, ctx: this.layerCtx }
  }

  private buildAtlasPageSvg(page: PendingPageSpec): string {
    const scaleXStr = this.scaleX.toFixed(6)
    const scaleYStr = this.scaleY.toFixed(6)
    const parts: string[] = new Array(page.cells.length)

    for (let i = 0; i < page.cells.length; i += 1) {
      const cell = page.cells[i]
      const { spec } = cell
      const fontFamilyAttr = escapeXmlAttr(formatFontFamilyForCanvas(spec.font))
      const colorAttr = escapeXmlAttr(sanitizeCssColor(spec.color))
      const shadowCss = spec.stroke ? `text-shadow:${DOM_STROKE_TEXT_SHADOW};` : ''
      const escapedText = escapeXmlText(spec.text)

      parts[i] =
        `<div style="position:absolute;left:${cell.sx}px;top:${cell.sy}px;width:${cell.sw}px;height:${cell.sh}px;overflow:hidden;">` +
        `<div style="position:absolute;left:${cell.padLeftPx}px;top:${cell.padTopPx}px;transform-origin:0 0;transform:scale(${scaleXStr},${scaleYStr});` +
        `white-space:nowrap;font-weight:bold;line-height:1;font-size:${spec.size}px;font-family:${fontFamilyAttr};color:${colorAttr};${shadowCss}">` +
        `<div style="word-break:break-word;white-space:pre;">${escapedText}</div>` +
        `</div></div>`
    }

    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="${page.width}" height="${page.height}">` +
      `<foreignObject width="${page.width}" height="${page.height}">` +
      `<div xmlns="http://www.w3.org/1999/xhtml" style="margin:0;padding:0;width:${page.width}px;height:${page.height}px;position:relative;overflow:hidden;">` +
      parts.join('') +
      `</div></foreignObject></svg>`
    )
  }

  /**
   * Measures all sprites in ONE single DOM layout pass, shelf-packs them into integer-aligned
   * SVG `<foreignObject>` atlas pages, and decodes them into untainted `ImageBitmap`s.
   */
  async buildAtlasBatch(
    items: ReadonlyArray<{ key: string; spec: DanmakuSpriteSpec }>,
    signal?: AbortSignal
  ): Promise<DomAtlasBatchResult> {
    if (signal?.aborted) {
      throw makeAbortError()
    }
    const entries: DomAtlasEntryMeta[] = []
    if (items.length === 0) {
      return { pages: [], entries }
    }

    const validItems: Array<{ key: string; spec: DanmakuSpriteSpec }> = []
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]
      if (!item.spec.text || !Number.isFinite(item.spec.size) || item.spec.size <= 0) {
        entries.push({
          key: item.key,
          pageId: -1,
          sx: 0,
          sy: 0,
          sw: 0,
          sh: 0,
          padLeftPx: 0,
          padTopPx: 0,
          empty: true,
        })
      } else {
        validItems.push(item)
      }
    }

    if (validItems.length === 0) {
      return { pages: [], entries }
    }

    // Pass 1: Insert ALL measurement nodes via DocumentFragment -> 1 single browser reflow!
    const container = this.ensureMeasureContainer()
    const fragment = document.createDocumentFragment()
    const nodes: HTMLDivElement[] = new Array(validItems.length)
    for (let i = 0; i < validItems.length; i += 1) {
      const { spec } = validItems[i]
      const wrapper = document.createElement('div')
      wrapper.style.position = 'absolute'
      wrapper.style.left = '0'
      wrapper.style.top = '0'
      wrapper.style.whiteSpace = 'nowrap'
      wrapper.style.fontWeight = 'bold'
      wrapper.style.lineHeight = '1'
      wrapper.style.fontSize = `${spec.size}px`
      wrapper.style.fontFamily = formatFontFamilyForCanvas(spec.font)
      const content = document.createElement('div')
      content.style.wordBreak = 'break-word'
      content.style.whiteSpace = 'pre'
      content.textContent = spec.text
      wrapper.appendChild(content)
      fragment.appendChild(wrapper)
      nodes[i] = wrapper
    }
    container.textContent = ''
    container.appendChild(fragment)

    // Pass 2: Read all bounding dimensions in a single read pass (zero layout thrashing!)
    type MeasuredItem = {
      key: string
      spec: DanmakuSpriteSpec
      cellPxW: number
      cellPxH: number
      padLeftPx: number
      padTopPx: number
    }
    const measured: MeasuredItem[] = []
    for (let i = 0; i < validItems.length; i += 1) {
      const { key, spec } = validItems[i]
      const node = nodes[i]
      const rawW = node.offsetWidth
      const rawH = node.offsetHeight
      if (!Number.isFinite(rawW) || !Number.isFinite(rawH) || rawW <= 0 || rawH <= 0) {
        entries.push({
          key,
          pageId: -1,
          sx: 0,
          sy: 0,
          sw: 0,
          sh: 0,
          padLeftPx: 0,
          padTopPx: 0,
          empty: true,
        })
        continue
      }

      // Generous ink overhang padding for bold glyphs, italics, tall emojis, and 8-way 1px shadow
      const padBase = spec.stroke ? 6 : 4
      const padLeft = Math.ceil(padBase + Math.min(48, spec.size * 0.25))
      const padTop = Math.ceil(padBase + Math.min(48, spec.size * 0.3))
      const padRight = Math.ceil(padBase + Math.min(64, spec.size * 0.35))
      const padBottom = Math.ceil(padBase + Math.min(48, spec.size * 0.3))

      const padLeftPx = Math.ceil(padLeft * this.scaleX)
      const padTopPx = Math.ceil(padTop * this.scaleY)
      const padRightPx = Math.ceil(padRight * this.scaleX)
      const padBottomPx = Math.ceil(padBottom * this.scaleY)
      const cellPxW = Math.max(1, Math.ceil(rawW * this.scaleX) + padLeftPx + padRightPx)
      const cellPxH = Math.max(1, Math.ceil(rawH * this.scaleY) + padTopPx + padBottomPx)

      measured.push({ key, spec, cellPxW, cellPxH, padLeftPx, padTopPx })
    }
    container.textContent = ''

    if (measured.length === 0) {
      return { pages: [], entries }
    }

    // Sort by height descending for tight shelf packing
    const packable: MeasuredItem[] = []
    const pendingPages: PendingPageSpec[] = []

    for (let i = 0; i < measured.length; i += 1) {
      const m = measured[i]
      if (
        m.cellPxW <= ATLAS_PAGE_SIZE - ATLAS_GUTTER_PX * 2 &&
        m.cellPxH <= ATLAS_PAGE_SIZE - ATLAS_GUTTER_PX * 2
      ) {
        packable.push(m)
      } else if (
        m.cellPxW <= MAX_STANDALONE_SPRITE_DIM &&
        m.cellPxH <= MAX_STANDALONE_SPRITE_DIM &&
        m.cellPxW * m.cellPxH <= MAX_STANDALONE_SPRITE_PIXELS
      ) {
        const pageId = this.nextPageId++
        const cell: PackedCell = {
          key: m.key,
          spec: m.spec,
          sx: 0,
          sy: 0,
          sw: m.cellPxW,
          sh: m.cellPxH,
          padLeftPx: m.padLeftPx,
          padTopPx: m.padTopPx,
        }
        pendingPages.push({
          pageId,
          width: m.cellPxW,
          height: m.cellPxH,
          cells: [cell],
        })
        entries.push({
          key: m.key,
          pageId,
          sx: 0,
          sy: 0,
          sw: m.cellPxW,
          sh: m.cellPxH,
          padLeftPx: m.padLeftPx,
          padTopPx: m.padTopPx,
        })
      } else {
        // Gigantic sprite (> 4096px): render via viewport-clipped direct SVG layer
        entries.push({
          key: m.key,
          pageId: -1,
          sx: 0,
          sy: 0,
          sw: 0,
          sh: 0,
          padLeftPx: 0,
          padTopPx: 0,
          oversized: true,
        })
      }
    }

    if (packable.length > 0) {
      packable.sort((a, b) => b.cellPxH - a.cellPxH || b.cellPxW - a.cellPxW)
      let currentPageId = this.nextPageId++
      let currentCells: PackedCell[] = []
      let cursorX = ATLAS_GUTTER_PX
      let cursorY = ATLAS_GUTTER_PX
      let shelfH = 0
      let maxUsedW = 0

      const flushCurrentPage = () => {
        if (currentCells.length === 0) return
        const usedW = Math.min(ATLAS_PAGE_SIZE, Math.max(16, maxUsedW + ATLAS_GUTTER_PX))
        const usedH = Math.min(ATLAS_PAGE_SIZE, Math.max(16, cursorY + shelfH + ATLAS_GUTTER_PX))
        pendingPages.push({
          pageId: currentPageId,
          width: usedW,
          height: usedH,
          cells: currentCells,
        })
        currentPageId = this.nextPageId++
        currentCells = []
        cursorX = ATLAS_GUTTER_PX
        cursorY = ATLAS_GUTTER_PX
        shelfH = 0
        maxUsedW = 0
      }

      for (let i = 0; i < packable.length; i += 1) {
        const m = packable[i]
        if (cursorX + m.cellPxW + ATLAS_GUTTER_PX > ATLAS_PAGE_SIZE) {
          cursorX = ATLAS_GUTTER_PX
          cursorY += shelfH + ATLAS_GUTTER_PX
          shelfH = 0
        }
        if (cursorY + m.cellPxH + ATLAS_GUTTER_PX > ATLAS_PAGE_SIZE) {
          flushCurrentPage()
        }
        const sx = cursorX
        const sy = cursorY
        currentCells.push({
          key: m.key,
          spec: m.spec,
          sx,
          sy,
          sw: m.cellPxW,
          sh: m.cellPxH,
          padLeftPx: m.padLeftPx,
          padTopPx: m.padTopPx,
        })
        entries.push({
          key: m.key,
          pageId: currentPageId,
          sx,
          sy,
          sw: m.cellPxW,
          sh: m.cellPxH,
          padLeftPx: m.padLeftPx,
          padTopPx: m.padTopPx,
        })
        cursorX += m.cellPxW + ATLAS_GUTTER_PX
        if (cursorX > maxUsedW) maxUsedW = cursorX
        if (m.cellPxH > shelfH) shelfH = m.cellPxH
      }
      flushCurrentPage()
    }

    // Decode SVG pages in small parallel waves, then blit onto clean canvas -> untainted ImageBitmap
    const pages: DomAtlasPagePayload[] = []
    const WAVE_SIZE = 4
    try {
      for (let offset = 0; offset < pendingPages.length; offset += WAVE_SIZE) {
        if (signal?.aborted) {
          throw makeAbortError()
        }
        const wave = pendingPages.slice(offset, offset + WAVE_SIZE)
        const decodedImgs = await Promise.all(
          wave.map((page) => decodeSvgDataUrlToImage(this.buildAtlasPageSvg(page)))
        )
        if (signal?.aborted) {
          throw makeAbortError()
        }
        for (let i = 0; i < wave.length; i += 1) {
          const page = wave[i]
          const { canvas, ctx } = this.ensureRasterCanvas(page.width, page.height)
          ctx.drawImage(decodedImgs[i], 0, 0)
          const bitmap = await createImageBitmap(canvas)
          if (signal?.aborted) {
            bitmap.close()
            throw makeAbortError()
          }
          pages.push({
            pageId: page.pageId,
            bitmap,
            byteSize: page.width * page.height * 4,
          })
        }
      }
      return { pages, entries }
    } catch (error) {
      for (let i = 0; i < pages.length; i += 1) {
        pages[i].bitmap.close()
      }
      throw error
    }
  }

  /**
   * Renders a batch of 3D-rotated (`yRotate !== 0`) or oversized danmakus in exact z-order
   * via a single transparent full-viewport SVG `<foreignObject>`, matching DanmakuLayer.vue's
   * native CSS `perspective: 500px; transform-style: preserve-3d; rotateZ; rotateY`.
   */
  async renderDirectDomLayer(
    items: ReadonlyArray<DirectDomLayerItem>,
    signal?: AbortSignal
  ): Promise<ImageBitmap> {
    if (signal?.aborted) {
      throw makeAbortError()
    }
    const scaleXStr = this.scaleX.toFixed(6)
    const scaleYStr = this.scaleY.toFixed(6)
    const parts: string[] = new Array(items.length)

    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]
      const fontFamilyAttr = escapeXmlAttr(formatFontFamilyForCanvas(item.font))
      const colorAttr = escapeXmlAttr(sanitizeCssColor(item.color))
      const shadowCss = item.stroke ? `text-shadow:${DOM_STROKE_TEXT_SHADOW};` : ''
      const escapedText = escapeXmlText(item.text)
      let transform = `translate3d(${item.x}px,${item.y}px,0)`
      if (item.zRotateDeg !== 0) {
        transform += ` rotateZ(${item.zRotateDeg}deg)`
      }
      if (item.yRotateDeg !== 0) {
        transform += ` rotateY(${item.yRotateDeg}deg)`
      }
      parts[i] =
        `<div style="position:absolute;white-space:nowrap;transform-style:preserve-3d;transform-origin:0% 0%;` +
        `font-weight:bold;line-height:1;z-index:${i};color:${colorAttr};font-size:${item.size}px;` +
        `font-family:${fontFamilyAttr};${shadowCss}transform:${transform};opacity:${item.opacity};">` +
        `<div style="word-break:break-word;white-space:pre;">${escapedText}</div></div>`
    }

    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${this.outputWidth}" height="${this.outputHeight}">` +
      `<foreignObject width="${this.outputWidth}" height="${this.outputHeight}">` +
      `<div xmlns="http://www.w3.org/1999/xhtml" style="margin:0;padding:0;width:${this.screenWidth}px;height:${this.screenHeight}px;` +
      `transform-origin:top left;transform:scale(${scaleXStr},${scaleYStr});overflow:hidden;position:relative;">` +
      `<div style="position:absolute;top:0;left:0;width:100%;height:100%;perspective:500px;">` +
      parts.join('') +
      `</div></div></foreignObject></svg>`

    const img = await decodeSvgDataUrlToImage(svg)
    if (signal?.aborted) {
      throw makeAbortError()
    }
    const { canvas, ctx } = this.ensureLayerCanvas()
    ctx.drawImage(img, 0, 0)
    const bitmap = await createImageBitmap(canvas)
    if (signal?.aborted) {
      bitmap.close()
      throw makeAbortError()
    }
    return bitmap
  }

  dispose(): void {
    if (this.measureContainer) {
      this.measureContainer.remove()
      this.measureContainer = null
    }
    if (this.rasterCanvas) {
      this.rasterCanvas.width = 0
      this.rasterCanvas.height = 0
      this.rasterCanvas = null
      this.rasterCtx = null
    }
    if (this.layerCanvas) {
      this.layerCanvas.width = 0
      this.layerCanvas.height = 0
      this.layerCanvas = null
      this.layerCtx = null
    }
  }
}

type CachedAtlasPage = {
  pageId: number
  bitmap: ImageBitmap
  byteSize: number
  lastUsedFrame: number
  keys: string[]
}

type Cached3dLayer = {
  bitmap: ImageBitmap
  byteSize: number
  lastUsedFrame: number
}

export type FrameDrawSegment =
  | {
      kind: 'sprite2d'
      drawItem: ActiveDanmakuDrawState
      domKey: string
      meta: DomAtlasEntryMeta
    }
  | {
      kind: 'layer3d'
      signature: string
      items: DirectDomLayerItem[]
    }

export type FrameRenderPlan = {
  segments: FrameDrawSegment[]
  missing3dLayers: Array<{ signature: string; items: DirectDomLayerItem[] }>
}

type SnapshotDrawRecord = {
  entry: IndexedDanmaku
  x: number
  y: number
  opacity: number
}

function toDirectDomLayerItem(drawItem: ActiveDanmakuDrawState): DirectDomLayerItem {
  const { entry, x, y, opacity } = drawItem
  const spec = entry.spriteSpec
  const zRotateDeg = Number(entry.item.transform?.zRotate) || 0
  const rawYRotate = Number(entry.item.transform?.yRotate) || 0
  const yRotateDeg = rawYRotate === 0 ? 0 : 360 - rawYRotate
  return {
    text: spec.text,
    font: spec.font,
    size: spec.size,
    color: spec.color,
    stroke: spec.stroke,
    x,
    y,
    zRotateDeg,
    yRotateDeg,
    opacity,
  }
}

function buildDirectLayerSignature(items: readonly DirectDomLayerItem[]): string {
  const parts: string[] = new Array(items.length)
  for (let i = 0; i < items.length; i += 1) {
    const it = items[i]
    parts[i] =
      `${it.size}|${it.stroke ? 1 : 0}|${it.color}|${it.font}|${it.text}|` +
      `${Math.round(it.x * 100)}|${Math.round(it.y * 100)}|` +
      `${Math.round(it.zRotateDeg * 100)}|${Math.round(it.yRotateDeg * 100)}|` +
      `${Math.round(it.opacity * 10000)}`
  }
  return parts.join('\u0001')
}

/**
 * Pure Canvas2D compositor (ZERO WebGL!) for non-WebGL direct video export.
 * Works identically inside a Web Worker (`OffscreenCanvas`) or on the main thread (`HTMLCanvasElement`).
 */
export class Canvas2dDomCompositor {
  readonly canvas: OffscreenCanvas | HTMLCanvasElement
  readonly ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D
  readonly outputWidth: number
  readonly outputHeight: number
  readonly screenWidth: number
  readonly screenHeight: number
  readonly scaleX: number
  readonly scaleY: number

  private readonly maxAtlasCacheBytes: number
  private readonly max3dCacheBytes: number
  private readonly max3dCacheEntries: number
  private readonly useBgCache: boolean

  private readonly pageCache = new Map<number, CachedAtlasPage>()
  private readonly spriteMap = new Map<string, DomAtlasEntryMeta>()
  private atlasCacheBytes = 0

  private readonly layer3dCache = new Map<string, Cached3dLayer>()
  private layer3dCacheBytes = 0
  private frameCounter = 0

  private cachedBgCanvas: OffscreenCanvas | HTMLCanvasElement | null = null
  private cachedBgCtx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null = null
  private cachedBgVideoTs: number | null = null

  private hasRenderedFrame = false
  private lastVideoTs: number | null = null
  private lastDanmakus: SnapshotDrawRecord[] = []
  private readonly entryDomKeyCache = new WeakMap<IndexedDanmaku, string>()

  constructor(
    canvas: OffscreenCanvas | HTMLCanvasElement,
    outputWidth: number,
    outputHeight: number,
    screenWidth: number,
    screenHeight: number,
    options: {
      willReadFrequently?: boolean
      maxAtlasCacheBytes?: number
      max3dCacheBytes?: number
      max3dCacheEntries?: number
    } = {}
  ) {
    this.canvas = canvas
    this.outputWidth = outputWidth
    this.outputHeight = outputHeight
    this.screenWidth = screenWidth
    this.screenHeight = screenHeight
    this.scaleX = outputWidth / Math.max(1, screenWidth)
    this.scaleY = outputHeight / Math.max(1, screenHeight)
    this.maxAtlasCacheBytes = options.maxAtlasCacheBytes ?? DEFAULT_MAX_ATLAS_CACHE_BYTES
    this.max3dCacheBytes = options.max3dCacheBytes ?? DEFAULT_MAX_3D_CACHE_BYTES
    this.max3dCacheEntries = options.max3dCacheEntries ?? DEFAULT_MAX_3D_CACHE_ENTRIES
    this.useBgCache = Boolean(options.willReadFrequently)

    const ctx = canvas.getContext('2d', {
      alpha: false,
      willReadFrequently: Boolean(options.willReadFrequently),
    }) as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null
    if (!ctx) {
      throw new Error('无法创建 2D 离屏合成上下文')
    }
    ctx.imageSmoothingEnabled = true
    if ('imageSmoothingQuality' in ctx) {
      ctx.imageSmoothingQuality = 'high'
    }
    this.ctx = ctx
  }

  getDomKey(entry: IndexedDanmaku): string {
    let key = this.entryDomKeyCache.get(entry)
    if (key === undefined) {
      key = buildDomSpriteKey(entry.spriteSpec)
      this.entryDomKeyCache.set(entry, key)
    }
    return key
  }

  hasSprite(domKey: string): boolean {
    const meta = this.spriteMap.get(domKey)
    if (!meta) return false
    if (meta.pageId >= 0) {
      const page = this.pageCache.get(meta.pageId)
      if (!page) {
        this.spriteMap.delete(domKey)
        return false
      }
      page.lastUsedFrame = this.frameCounter
    }
    return true
  }

  uploadAtlasBatch(batch: DomAtlasBatchResult, protectedDomKeys?: ReadonlySet<string>): void {
    const protectedPageIds = new Set<number>()
    if (protectedDomKeys && protectedDomKeys.size > 0) {
      for (const key of protectedDomKeys) {
        const meta = this.spriteMap.get(key)
        if (meta && meta.pageId >= 0) {
          protectedPageIds.add(meta.pageId)
        }
      }
    }

    let incomingBytes = 0
    for (let i = 0; i < batch.pages.length; i += 1) {
      incomingBytes += batch.pages[i].byteSize
    }
    this.evictAtlasPagesIfNeeded(incomingBytes, protectedPageIds)

    for (let i = 0; i < batch.pages.length; i += 1) {
      const p = batch.pages[i]
      const existing = this.pageCache.get(p.pageId)
      if (existing) {
        existing.bitmap.close()
        this.atlasCacheBytes -= existing.byteSize
      }
      this.pageCache.set(p.pageId, {
        pageId: p.pageId,
        bitmap: p.bitmap,
        byteSize: p.byteSize,
        lastUsedFrame: this.frameCounter,
        keys: [],
      })
      this.atlasCacheBytes += p.byteSize
    }

    for (let i = 0; i < batch.entries.length; i += 1) {
      const entry = batch.entries[i]
      this.spriteMap.set(entry.key, entry)
      if (entry.pageId >= 0) {
        const page = this.pageCache.get(entry.pageId)
        if (page) {
          page.keys.push(entry.key)
        }
      }
    }
  }

  private evictAtlasPagesIfNeeded(neededBytes: number, protectedPageIds: ReadonlySet<number>): void {
    while (
      this.atlasCacheBytes + neededBytes > this.maxAtlasCacheBytes &&
      this.pageCache.size > 0
    ) {
      let victimId: number | null = null
      let oldestFrame = Infinity
      for (const [pageId, page] of this.pageCache) {
        if (protectedPageIds.has(pageId)) continue
        if (page.lastUsedFrame < oldestFrame) {
          oldestFrame = page.lastUsedFrame
          victimId = pageId
        }
      }
      if (victimId === null) {
        break
      }
      const victim = this.pageCache.get(victimId)
      this.pageCache.delete(victimId)
      if (victim) {
        this.atlasCacheBytes -= victim.byteSize
        for (let i = 0; i < victim.keys.length; i += 1) {
          const key = victim.keys[i]
          if (this.spriteMap.get(key)?.pageId === victimId) {
            this.spriteMap.delete(key)
          }
        }
        victim.bitmap.close()
      }
    }
  }

  upload3dLayer(signature: string, bitmap: ImageBitmap, protectedSignatures?: ReadonlySet<string>): void {
    const byteSize = bitmap.width * bitmap.height * 4
    const existing = this.layer3dCache.get(signature)
    if (existing) {
      existing.bitmap.close()
      this.layer3dCacheBytes -= existing.byteSize
      this.layer3dCache.delete(signature)
    }

    while (
      (this.layer3dCacheBytes + byteSize > this.max3dCacheBytes ||
        this.layer3dCache.size >= this.max3dCacheEntries) &&
      this.layer3dCache.size > 0
    ) {
      let victimKey: string | null = null
      let oldestFrame = Infinity
      for (const [sig, entry] of this.layer3dCache) {
        if (protectedSignatures?.has(sig)) continue
        if (entry.lastUsedFrame < oldestFrame) {
          oldestFrame = entry.lastUsedFrame
          victimKey = sig
        }
      }
      if (victimKey === null) break
      const victim = this.layer3dCache.get(victimKey)
      this.layer3dCache.delete(victimKey)
      if (victim) {
        this.layer3dCacheBytes -= victim.byteSize
        victim.bitmap.close()
      }
    }

    this.layer3dCache.set(signature, {
      bitmap,
      byteSize,
      lastUsedFrame: this.frameCounter,
    })
    this.layer3dCacheBytes += byteSize
  }

  /**
   * Checks whether this frame is visually identical to the frame already sitting on `this.canvas`.
   */
  isFrameUnchanged(
    videoSample: VideoSampleDrawable | null,
    activeDanmakus: readonly ActiveDanmakuDrawState[]
  ): boolean {
    if (!this.hasRenderedFrame) return false
    const videoTs = videoSample ? videoSample.timestamp : null
    if (videoTs !== this.lastVideoTs) return false
    if (activeDanmakus.length !== this.lastDanmakus.length) return false
    for (let i = 0; i < activeDanmakus.length; i += 1) {
      const a = activeDanmakus[i]
      const b = this.lastDanmakus[i]
      if (
        a.entry !== b.entry ||
        Math.abs(a.x - b.x) > 1e-4 ||
        Math.abs(a.y - b.y) > 1e-4 ||
        Math.abs(a.opacity - b.opacity) > 1e-4
      ) {
        return false
      }
    }
    return true
  }

  /**
   * Collects missing 2D atlas sprite keys required for `activeDanmakus`.
   */
  findMissing2dSprites(
    activeDanmakus: readonly ActiveDanmakuDrawState[]
  ): Array<{ key: string; spec: DanmakuSpriteSpec }> {
    let missing: Array<{ key: string; spec: DanmakuSpriteSpec }> | null = null
    let seen: Set<string> | null = null
    for (let i = 0; i < activeDanmakus.length; i += 1) {
      const entry = activeDanmakus[i].entry
      if (hasNonZeroYRotate(entry)) continue
      const domKey = this.getDomKey(entry)
      if (!this.hasSprite(domKey)) {
        if (!missing) {
          missing = []
          seen = new Set()
        }
        if (!seen!.has(domKey)) {
          seen!.add(domKey)
          missing.push({ key: domKey, spec: entry.spriteSpec })
        }
      }
    }
    return missing ?? []
  }

  /**
   * Groups active danmakus in exact z-order into 2D atlas draws and batched 3D/oversized DOM layers.
   */
  buildFramePlan(activeDanmakus: readonly ActiveDanmakuDrawState[]): FrameRenderPlan {
    const segments: FrameDrawSegment[] = []
    const missing3dLayers: Array<{ signature: string; items: DirectDomLayerItem[] }> = []
    const seenMissingSig = new Set<string>()
    let pending3dItems: DirectDomLayerItem[] | null = null

    const flush3dGroup = () => {
      if (!pending3dItems || pending3dItems.length === 0) return
      const signature = buildDirectLayerSignature(pending3dItems)
      const cached = this.layer3dCache.get(signature)
      if (cached) {
        cached.lastUsedFrame = this.frameCounter
      } else if (!seenMissingSig.has(signature)) {
        seenMissingSig.add(signature)
        missing3dLayers.push({ signature, items: pending3dItems })
      }
      segments.push({ kind: 'layer3d', signature, items: pending3dItems })
      pending3dItems = null
    }

    for (let i = 0; i < activeDanmakus.length; i += 1) {
      const drawItem = activeDanmakus[i]
      const { entry } = drawItem
      const domKey = this.getDomKey(entry)
      const meta = this.spriteMap.get(domKey)
      const needsDirectLayer = hasNonZeroYRotate(entry) || Boolean(meta?.oversized)

      if (needsDirectLayer) {
        if (!pending3dItems) pending3dItems = []
        pending3dItems.push(toDirectDomLayerItem(drawItem))
        continue
      }

      flush3dGroup()
      if (!meta || meta.empty || meta.pageId < 0) {
        continue
      }
      segments.push({ kind: 'sprite2d', drawItem, domKey, meta })
    }
    flush3dGroup()

    return { segments, missing3dLayers }
  }

  private drawBackground(videoSample: VideoSampleDrawable | null): void {
    const ctx = this.ctx
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1

    if (!videoSample || videoSample.displayWidth <= 0 || videoSample.displayHeight <= 0) {
      ctx.fillStyle = '#000000'
      ctx.fillRect(0, 0, this.outputWidth, this.outputHeight)
      return
    }

    if (this.useBgCache) {
      if (!this.cachedBgCanvas) {
        if (typeof document !== 'undefined') {
          const el = document.createElement('canvas')
          el.width = this.outputWidth
          el.height = this.outputHeight
          this.cachedBgCanvas = el
        } else if (typeof OffscreenCanvas !== 'undefined') {
          this.cachedBgCanvas = new OffscreenCanvas(this.outputWidth, this.outputHeight)
        }
        this.cachedBgCtx = this.cachedBgCanvas
          ? (this.cachedBgCanvas.getContext('2d', { alpha: false, willReadFrequently: true }) as
              | OffscreenCanvasRenderingContext2D
              | CanvasRenderingContext2D
              | null)
          : null
      }

      if (this.cachedBgCanvas && this.cachedBgCtx) {
        if (this.cachedBgVideoTs !== videoSample.timestamp) {
          this.cachedBgCtx.fillStyle = '#000000'
          this.cachedBgCtx.fillRect(0, 0, this.outputWidth, this.outputHeight)
          videoSample.drawWithFit(this.cachedBgCtx, { fit: 'contain' })
          this.cachedBgVideoTs = videoSample.timestamp
        }
        ctx.drawImage(this.cachedBgCanvas, 0, 0)
        return
      }
    }

    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, this.outputWidth, this.outputHeight)
    videoSample.drawWithFit(ctx, { fit: 'contain' })
  }

  /**
   * Renders one frame onto `this.canvas`. Returns `true` if the canvas pixels changed,
   * or `false` if this frame was identical to the previous frame and drawing was skipped.
   */
  renderFrame(
    videoSample: VideoSampleDrawable | null,
    activeDanmakus: readonly ActiveDanmakuDrawState[],
    plan?: FrameRenderPlan
  ): boolean {
    this.frameCounter += 1
    if (this.isFrameUnchanged(videoSample, activeDanmakus)) {
      return false
    }

    const resolvedPlan = plan ?? this.buildFramePlan(activeDanmakus)
    this.drawBackground(videoSample)

    const ctx = this.ctx
    const scaleX = this.scaleX
    const scaleY = this.scaleY
    let currentAlpha = 1
    let isIdentityTransform = true

    for (let i = 0; i < resolvedPlan.segments.length; i += 1) {
      const seg = resolvedPlan.segments[i]
      if (seg.kind === 'layer3d') {
        const cachedLayer = this.layer3dCache.get(seg.signature)
        if (!cachedLayer) continue
        cachedLayer.lastUsedFrame = this.frameCounter
        if (!isIdentityTransform) {
          ctx.setTransform(1, 0, 0, 1, 0, 0)
          isIdentityTransform = true
        }
        if (currentAlpha !== 1) {
          ctx.globalAlpha = 1
          currentAlpha = 1
        }
        ctx.drawImage(cachedLayer.bitmap, 0, 0, this.outputWidth, this.outputHeight)
        continue
      }

      const { drawItem, meta } = seg
      const page = this.pageCache.get(meta.pageId)
      if (!page) continue
      page.lastUsedFrame = this.frameCounter

      const opacity = drawItem.opacity
      if (opacity !== currentAlpha) {
        ctx.globalAlpha = opacity
        currentAlpha = opacity
      }

      const tx = drawItem.x * scaleX
      const ty = drawItem.y * scaleY
      const zRad = drawItem.entry.zRotateRad

      if (zRad === 0) {
        if (!isIdentityTransform) {
          ctx.setTransform(1, 0, 0, 1, 0, 0)
          isIdentityTransform = true
        }
        ctx.drawImage(
          page.bitmap,
          meta.sx,
          meta.sy,
          meta.sw,
          meta.sh,
          tx - meta.padLeftPx,
          ty - meta.padTopPx,
          meta.sw,
          meta.sh
        )
      } else {
        const cosZ = Math.cos(zRad)
        const sinZ = Math.sin(zRad)
        ctx.setTransform(cosZ, sinZ, -sinZ, cosZ, tx, ty)
        isIdentityTransform = false
        ctx.drawImage(
          page.bitmap,
          meta.sx,
          meta.sy,
          meta.sw,
          meta.sh,
          -meta.padLeftPx,
          -meta.padTopPx,
          meta.sw,
          meta.sh
        )
      }
    }

    if (!isIdentityTransform) {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
    }
    if (currentAlpha !== 1) {
      ctx.globalAlpha = 1
    }

    // Update static-frame deduplication snapshot without per-frame allocations when length matches
    this.hasRenderedFrame = true
    this.lastVideoTs = videoSample ? videoSample.timestamp : null
    if (this.lastDanmakus.length > activeDanmakus.length) {
      this.lastDanmakus.length = activeDanmakus.length
    }
    for (let i = 0; i < activeDanmakus.length; i += 1) {
      const src = activeDanmakus[i]
      if (i < this.lastDanmakus.length) {
        const dst = this.lastDanmakus[i]
        dst.entry = src.entry
        dst.x = src.x
        dst.y = src.y
        dst.opacity = src.opacity
      } else {
        this.lastDanmakus.push({
          entry: src.entry,
          x: src.x,
          y: src.y,
          opacity: src.opacity,
        })
      }
    }

    return true
  }

  dispose(): void {
    for (const page of this.pageCache.values()) {
      page.bitmap.close()
    }
    this.pageCache.clear()
    this.spriteMap.clear()
    this.atlasCacheBytes = 0

    for (const layer of this.layer3dCache.values()) {
      layer.bitmap.close()
    }
    this.layer3dCache.clear()
    this.layer3dCacheBytes = 0

    if (this.cachedBgCanvas) {
      this.cachedBgCanvas.width = 0
      this.cachedBgCanvas.height = 0
      this.cachedBgCanvas = null
      this.cachedBgCtx = null
      this.cachedBgVideoTs = null
    }
    this.hasRenderedFrame = false
    this.lastVideoTs = null
    this.lastDanmakus.length = 0
  }
}
