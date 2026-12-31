import type { DanmakuItem } from '../danmaku/danmaku'
import {
  resolveTimelineDragPreviewGeometry,
  type TimelineDragPreview,
} from '../timeline/timelineDragPreview'
import {
  DanmakuSpriteRasterizer,
  DanmakuTimelineIndex,
  evaluateDanmakuMotion,
  type DanmakuSpriteBitmap,
  type DanmakuSpriteFormat,
  type DanmakuSpriteSpec,
  type IndexedDanmaku,
} from './danmakuRenderer'

export type PreviewVisibilityMode = 'hide' | 'only' | null

export interface PreviewRenderOptions {
  timeMs: number
  index: DanmakuTimelineIndex
  dragPreview?: TimelineDragPreview | null
  visibilityMode?: PreviewVisibilityMode
  selectedIdSet?: ReadonlySet<string> | null
  isLayerVisible?: ((layer: number) => boolean) | null
  clear?: boolean
  opacityMultiplier?: number
}

type AtlasPage = {
  format: DanmakuSpriteFormat
  texture: WebGLTexture
  width: number
  height: number
  byteSize: number
  cursorX: number
  cursorY: number
  shelfHeight: number
  lastUsedFrame: number
  keys: string[]
  isStandalone: boolean
}

type PreviewSpriteRef = {
  page: AtlasPage
  mode: number // 0 = rgba8, 1 = r8, 2 = rg8
  uvX: number
  uvY: number
  uvW: number
  uvH: number
  offsetX: number
  offsetY: number
  logicalWidth: number
  logicalHeight: number
}

type ActiveDragEntry = {
  entry: IndexedDanmaku
  startTime: number
  duration: number
  layer: number
}

const MAX_TEX_SLOTS = 8
const MAX_BATCH_INSTANCES = 2048
const FLOATS_PER_INSTANCE = 18
const STRIDE_BYTES = FLOATS_PER_INSTANCE * 4
const ATLAS_PADDING = 2
const MAX_PREVIEW_CANVAS_DIM = 4096
const MAX_PREVIEW_PIXELS = 3840 * 2160
const DEFAULT_MAX_CACHE_BYTES = 128 * 1024 * 1024

const UNIT_QUAD_VERTICES = new Float32Array([
  0, 0,
  0, 1,
  1, 0,
  1, 0,
  0, 1,
  1, 1,
])

const PREVIEW_VERTEX_SHADER = `#version 300 es
layout(location = 0) in vec2 a_unitPos;
layout(location = 1) in vec4 a_quadRect;
layout(location = 2) in vec4 a_uvRect;
layout(location = 3) in vec4 a_transform;
layout(location = 4) in vec4 a_colorOpacity;
layout(location = 5) in vec2 a_texMeta;

uniform vec2 u_screenSize;

out vec2 v_uv;
out vec4 v_colorOpacity;
flat out int v_texSlot;
flat out int v_spriteMode;

void main() {
  vec2 localPos = a_quadRect.xy + a_unitPos * a_quadRect.zw;

  // Exact CSS right-to-left transform order: translate3d(x, y, 0) * rotateZ(rz) * rotateY(ry)
  float cosY = cos(a_transform.w);
  float sinY = sin(a_transform.w);
  float px = localPos.x * cosY;
  float py = localPos.y;
  float pz = -localPos.x * sinY;

  float cosZ = cos(a_transform.z);
  float sinZ = sin(a_transform.z);
  float rx = px * cosZ - py * sinZ;
  float ry = px * sinZ + py * cosZ;
  float rz = pz;

  float worldX = rx + a_transform.x;
  float worldY = ry + a_transform.y;

  float halfW = u_screenSize.x * 0.5;
  float halfH = u_screenSize.y * 0.5;
  float dx = worldX - halfW;
  float dy = worldY - halfH;
  float w = 1.0 - rz / 500.0;

  gl_Position = vec4(dx / halfW, -dy / halfH, 0.0, w);
  v_uv = a_uvRect.xy + a_unitPos * a_uvRect.zw;
  v_colorOpacity = a_colorOpacity;
  v_texSlot = int(a_texMeta.x + 0.5);
  v_spriteMode = int(a_texMeta.y + 0.5);
}`

const PREVIEW_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform sampler2D u_tex0;
uniform sampler2D u_tex1;
uniform sampler2D u_tex2;
uniform sampler2D u_tex3;
uniform sampler2D u_tex4;
uniform sampler2D u_tex5;
uniform sampler2D u_tex6;
uniform sampler2D u_tex7;

in vec2 v_uv;
in vec4 v_colorOpacity;
flat in int v_texSlot;
flat in int v_spriteMode;

out vec4 outColor;

vec4 sampleSlot(int slot, vec2 uv) {
  if (slot == 0) return texture(u_tex0, uv);
  if (slot == 1) return texture(u_tex1, uv);
  if (slot == 2) return texture(u_tex2, uv);
  if (slot == 3) return texture(u_tex3, uv);
  if (slot == 4) return texture(u_tex4, uv);
  if (slot == 5) return texture(u_tex5, uv);
  if (slot == 6) return texture(u_tex6, uv);
  return texture(u_tex7, uv);
}

void main() {
  vec4 t = sampleSlot(v_texSlot, v_uv);
  if (v_spriteMode == 1) {
    float a = t.r;
    outColor = vec4(v_colorOpacity.rgb * a, a) * v_colorOpacity.a;
  } else if (v_spriteMode == 2) {
    outColor = vec4(v_colorOpacity.rgb * t.r, t.g) * v_colorOpacity.a;
  } else {
    outColor = t * v_colorOpacity.a;
  }
}`

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) {
    throw new Error('Failed to create WebGL2 preview shader')
  }
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || 'Unknown preview shader compile error'
    gl.deleteShader(shader)
    throw new Error(log)
  }
  return shader
}

function createProgram(gl: WebGL2RenderingContext, vertexSrc: string, fragmentSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertexSrc)
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSrc)
  const program = gl.createProgram()
  if (!program) {
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    throw new Error('Failed to create WebGL2 preview program')
  }
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) || 'Unknown preview program link error'
    gl.deleteProgram(program)
    throw new Error(log)
  }
  return program
}

function formatBytesPerPixel(format: DanmakuSpriteFormat): number {
  if (format === 'r8') return 1
  if (format === 'rg8') return 2
  return 4
}

function formatShaderMode(format: DanmakuSpriteFormat): number {
  if (format === 'r8') return 1
  if (format === 'rg8') return 2
  return 0
}

function shouldRenderEntry(
  id: string,
  visibilityMode: PreviewVisibilityMode,
  selectedIdSet: ReadonlySet<string> | null
): boolean {
  if (!visibilityMode || !selectedIdSet) return true
  if (visibilityMode === 'hide') return !selectedIdSet.has(id)
  return selectedIdSet.has(id)
}

/**
 * High-performance real-time WebGL2 danmaku renderer for interactive editor preview.
 * Uses shelf-packed multi-page GPU texture atlases (R8/RG8/RGBA8) and 8-slot instanced
 * batching to render thousands of animated 3D-transformed danmakus in 1-3 draw calls.
 */
export class WebGL2DanmakuPreviewRenderer {
  readonly canvas: HTMLCanvasElement
  readonly gl: WebGL2RenderingContext
  readonly maxTextureSize: number

  private readonly rasterizer: DanmakuSpriteRasterizer
  private readonly program: WebGLProgram
  private readonly vao: WebGLVertexArrayObject
  private readonly quadVbo: WebGLBuffer
  private readonly instanceVbo: WebGLBuffer
  private readonly uScreenSizeLoc: WebGLUniformLocation | null
  private readonly maxTexSlots: number
  private readonly uploadTexUnit: number
  private readonly atlasSize: number
  private readonly atlasMaxSpriteDim: number
  private readonly maxCacheBytes: number

  private readonly instanceData = new Float32Array(MAX_BATCH_INSTANCES * FLOATS_PER_INSTANCE)
  private readonly boundTextures: WebGLTexture[] = []
  private readonly motionScratch = { x: 0, y: 0, opacity: 1 }
  private readonly dragActiveScratch: ActiveDragEntry[] = []

  private screenWidth = 800
  private screenHeight = 450
  private rasterScale = 1
  private frameCounter = 0
  private batchCount = 0

  private readonly spriteMap = new Map<string, PreviewSpriteRef>()
  private readonly emptySpriteKeys = new Set<string>()
  private readonly allPages: AtlasPage[] = []
  private readonly activePages: Record<DanmakuSpriteFormat, AtlasPage | null> = {
    r8: null,
    rg8: null,
    rgba8: null,
  }
  private cacheBytes = 0
  private disposed = false

  constructor(canvas: HTMLCanvasElement, maxCacheBytes = DEFAULT_MAX_CACHE_BYTES) {
    this.canvas = canvas
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    })
    if (!gl) {
      throw new Error('WebGL2 preview context unavailable')
    }
    this.gl = gl
    this.maxTextureSize = Math.max(512, Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096)
    const maxUnits = Math.max(2, Number(gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS)) || 16)
    this.maxTexSlots = Math.min(MAX_TEX_SLOTS, maxUnits - 1)
    this.uploadTexUnit = this.maxTexSlots
    this.atlasSize = Math.min(2048, this.maxTextureSize)
    this.atlasMaxSpriteDim = Math.max(64, Math.floor(this.atlasSize / 2) - ATLAS_PADDING * 2)
    this.maxCacheBytes = maxCacheBytes
    this.rasterizer = new DanmakuSpriteRasterizer(this.maxTextureSize)

    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.clearColor(0, 0, 0, 0)

    let program: WebGLProgram | null = null
    let vao: WebGLVertexArrayObject | null = null
    let quadVbo: WebGLBuffer | null = null
    let instanceVbo: WebGLBuffer | null = null

    try {
      program = createProgram(gl, PREVIEW_VERTEX_SHADER, PREVIEW_FRAGMENT_SHADER)
      vao = gl.createVertexArray()
      quadVbo = gl.createBuffer()
      instanceVbo = gl.createBuffer()
      if (!vao || !quadVbo || !instanceVbo) {
        throw new Error('Failed to allocate WebGL2 preview buffers')
      }

      this.program = program
      this.vao = vao
      this.quadVbo = quadVbo
      this.instanceVbo = instanceVbo
      this.uScreenSizeLoc = gl.getUniformLocation(program, 'u_screenSize')

      gl.bindVertexArray(vao)

      // Unit quad vertex buffer (location 0)
      gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo)
      gl.bufferData(gl.ARRAY_BUFFER, UNIT_QUAD_VERTICES, gl.STATIC_DRAW)
      gl.enableVertexAttribArray(0)
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0)
      gl.vertexAttribDivisor(0, 0)

      // Dynamic instanced attribute buffer (locations 1..5)
      gl.bindBuffer(gl.ARRAY_BUFFER, instanceVbo)
      gl.bufferData(gl.ARRAY_BUFFER, this.instanceData.byteLength, gl.DYNAMIC_DRAW)

      // location 1: a_quadRect (vec4, offset 0)
      gl.enableVertexAttribArray(1)
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, STRIDE_BYTES, 0)
      gl.vertexAttribDivisor(1, 1)

      // location 2: a_uvRect (vec4, offset 16)
      gl.enableVertexAttribArray(2)
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, STRIDE_BYTES, 16)
      gl.vertexAttribDivisor(2, 1)

      // location 3: a_transform (vec4, offset 32)
      gl.enableVertexAttribArray(3)
      gl.vertexAttribPointer(3, 4, gl.FLOAT, false, STRIDE_BYTES, 32)
      gl.vertexAttribDivisor(3, 1)

      // location 4: a_colorOpacity (vec4, offset 48)
      gl.enableVertexAttribArray(4)
      gl.vertexAttribPointer(4, 4, gl.FLOAT, false, STRIDE_BYTES, 48)
      gl.vertexAttribDivisor(4, 1)

      // location 5: a_texMeta (vec2, offset 64)
      gl.enableVertexAttribArray(5)
      gl.vertexAttribPointer(5, 2, gl.FLOAT, false, STRIDE_BYTES, 64)
      gl.vertexAttribDivisor(5, 1)

      gl.useProgram(program)
      gl.uniform2f(this.uScreenSizeLoc, this.screenWidth, this.screenHeight)
      for (let i = 0; i < MAX_TEX_SLOTS; i += 1) {
        const loc = gl.getUniformLocation(program, `u_tex${i}`)
        if (loc !== null) {
          gl.uniform1i(loc, i)
        }
      }

      gl.bindVertexArray(null)
    } catch (error) {
      if (instanceVbo) gl.deleteBuffer(instanceVbo)
      if (quadVbo) gl.deleteBuffer(quadVbo)
      if (vao) gl.deleteVertexArray(vao)
      if (program) gl.deleteProgram(program)
      this.rasterizer.dispose()
      throw error
    }
  }

  isContextLost(): boolean {
    return this.disposed || this.gl.isContextLost()
  }

  /**
   * Synchronizes canvas backing resolution and logical screen coordinate space.
   * Flushes cached sprites only when the quantized physical raster scale changes.
   */
  syncViewport(
    screenWidth: number,
    screenHeight: number,
    displayScale: number,
    devicePixelRatio: number
  ): void {
    if (this.isContextLost()) return

    const safeW = Number.isFinite(screenWidth) && screenWidth > 0 ? Math.round(screenWidth) : 800
    const safeH = Number.isFinite(screenHeight) && screenHeight > 0 ? Math.round(screenHeight) : 450
    const safeDisplay = Number.isFinite(displayScale) && displayScale > 0 ? displayScale : 1
    const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1

    const rawScale = Math.max(0.5, safeDisplay * safeDpr)
    const maxDim = Math.min(this.maxTextureSize, MAX_PREVIEW_CANVAS_DIM)
    let backingW = Math.max(1, Math.round(safeW * rawScale))
    let backingH = Math.max(1, Math.round(safeH * rawScale))

    const largest = Math.max(backingW, backingH)
    if (largest > maxDim) {
      const clampFactor = maxDim / largest
      backingW = Math.max(1, Math.round(backingW * clampFactor))
      backingH = Math.max(1, Math.round(backingH * clampFactor))
    }
    const pixels = backingW * backingH
    if (pixels > MAX_PREVIEW_PIXELS) {
      const areaFactor = Math.sqrt(MAX_PREVIEW_PIXELS / pixels)
      backingW = Math.max(1, Math.round(backingW * areaFactor))
      backingH = Math.max(1, Math.round(backingH * areaFactor))
    }

    const gl = this.gl
    if (this.canvas.width !== backingW || this.canvas.height !== backingH) {
      this.canvas.width = backingW
      this.canvas.height = backingH
      gl.viewport(0, 0, backingW, backingH)
    }

    if (this.screenWidth !== safeW || this.screenHeight !== safeH) {
      this.screenWidth = safeW
      this.screenHeight = safeH
      gl.useProgram(this.program)
      gl.uniform2f(this.uScreenSizeLoc, safeW, safeH)
    }

    const effectiveScale = backingW / safeW
    const nextRasterScale = Math.max(0.5, Math.min(4, Math.ceil(effectiveScale * 4) / 4))
    if (Math.abs(nextRasterScale - this.rasterScale) > 0.001) {
      this.rasterScale = nextRasterScale
      this.clearSprites()
    }
  }

  hasCachedOrEmptySprite(key: string): boolean {
    return this.spriteMap.has(key) || this.emptySpriteKeys.has(key)
  }

  clearSprites(): void {
    const gl = this.gl
    if (!this.disposed && !gl.isContextLost()) {
      for (let i = 0; i < this.allPages.length; i += 1) {
        gl.deleteTexture(this.allPages[i].texture)
      }
    }
    this.allPages.length = 0
    this.activePages.r8 = null
    this.activePages.rg8 = null
    this.activePages.rgba8 = null
    this.spriteMap.clear()
    this.emptySpriteKeys.clear()
    this.cacheBytes = 0
  }

  private evictLruPagesIfNeeded(neededBytes: number): void {
    if (this.cacheBytes + neededBytes <= this.maxCacheBytes) {
      return
    }
    const gl = this.gl
    while (this.cacheBytes + neededBytes > this.maxCacheBytes && this.allPages.length > 0) {
      let victimIdx = -1
      let oldestFrame = this.frameCounter
      for (let i = 0; i < this.allPages.length; i += 1) {
        const page = this.allPages[i]
        if (page.lastUsedFrame < oldestFrame) {
          oldestFrame = page.lastUsedFrame
          victimIdx = i
        }
      }
      if (victimIdx === -1) {
        // All pages were used in the current frame; allow temporary overrun rather than thrashing active sprites
        break
      }
      const victim = this.allPages[victimIdx]
      this.allPages.splice(victimIdx, 1)
      if (this.activePages[victim.format] === victim) {
        this.activePages[victim.format] = null
      }
      for (let i = 0; i < victim.keys.length; i += 1) {
        this.spriteMap.delete(victim.keys[i])
      }
      this.cacheBytes -= victim.byteSize
      gl.deleteTexture(victim.texture)
    }
  }

  private allocateAtlasPage(format: DanmakuSpriteFormat, width: number, height: number, isStandalone: boolean): AtlasPage {
    const byteSize = width * height * formatBytesPerPixel(format)
    this.evictLruPagesIfNeeded(byteSize)

    const gl = this.gl
    const texture = gl.createTexture()
    if (!texture) {
      throw new Error('Failed to create WebGL2 preview atlas texture')
    }
    gl.activeTexture(gl.TEXTURE0 + this.uploadTexUnit)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

    if (!isStandalone) {
      // Passing null guarantees zero-initialized transparent padding across the entire atlas page
      if (format === 'r8') {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, width, height, 0, gl.RED, gl.UNSIGNED_BYTE, null)
      } else if (format === 'rg8') {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, width, height, 0, gl.RG, gl.UNSIGNED_BYTE, null)
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      }
    }

    const page: AtlasPage = {
      format,
      texture,
      width,
      height,
      byteSize,
      cursorX: ATLAS_PADDING,
      cursorY: ATLAS_PADDING,
      shelfHeight: 0,
      lastUsedFrame: this.frameCounter,
      keys: [],
      isStandalone,
    }
    this.allPages.push(page)
    this.cacheBytes += byteSize
    if (!isStandalone) {
      this.activePages[format] = page
    }
    return page
  }

  private uploadSpriteBitmap(sprite: DanmakuSpriteBitmap): PreviewSpriteRef | null {
    const { pixelWidth: pw, pixelHeight: ph, format } = sprite
    if (!Number.isInteger(pw) || !Number.isInteger(ph) || pw <= 0 || ph <= 0) {
      return null
    }
    const expectedBytes = pw * ph * formatBytesPerPixel(format)
    if (sprite.data.byteLength < expectedBytes) {
      return null
    }

    const gl = this.gl
    const canPack =
      pw <= this.atlasSize - ATLAS_PADDING * 2 &&
      ph <= this.atlasMaxSpriteDim
    let page: AtlasPage
    let destX = 0
    let destY = 0

    if (canPack) {
      let candidate = this.activePages[format]
      if (candidate) {
        if (candidate.cursorX + pw + ATLAS_PADDING > candidate.width) {
          candidate.cursorY += candidate.shelfHeight + ATLAS_PADDING
          candidate.cursorX = ATLAS_PADDING
          candidate.shelfHeight = 0
        }
        if (candidate.cursorY + ph + ATLAS_PADDING > candidate.height) {
          candidate = null
        }
      }
      page = candidate ?? this.allocateAtlasPage(format, this.atlasSize, this.atlasSize, false)
      destX = page.cursorX
      destY = page.cursorY
      page.cursorX += pw + ATLAS_PADDING
      if (ph > page.shelfHeight) {
        page.shelfHeight = ph
      }
    } else {
      page = this.allocateAtlasPage(format, pw, ph, true)
    }

    gl.activeTexture(gl.TEXTURE0 + this.uploadTexUnit)
    gl.bindTexture(gl.TEXTURE_2D, page.texture)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)

    if (format === 'r8') {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
      if (page.isStandalone) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, pw, ph, 0, gl.RED, gl.UNSIGNED_BYTE, sprite.data)
      } else {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, destX, destY, pw, ph, gl.RED, gl.UNSIGNED_BYTE, sprite.data)
      }
    } else if (format === 'rg8') {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
      if (page.isStandalone) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, pw, ph, 0, gl.RG, gl.UNSIGNED_BYTE, sprite.data)
      } else {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, destX, destY, pw, ph, gl.RG, gl.UNSIGNED_BYTE, sprite.data)
      }
    } else {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
      if (page.isStandalone) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, pw, ph, 0, gl.RGBA, gl.UNSIGNED_BYTE, sprite.data)
      } else {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, destX, destY, pw, ph, gl.RGBA, gl.UNSIGNED_BYTE, sprite.data)
      }
    }

    const ref: PreviewSpriteRef = {
      page,
      mode: formatShaderMode(format),
      uvX: page.isStandalone ? 0 : destX / page.width,
      uvY: page.isStandalone ? 0 : destY / page.height,
      uvW: page.isStandalone ? 1 : pw / page.width,
      uvH: page.isStandalone ? 1 : ph / page.height,
      offsetX: sprite.offsetX,
      offsetY: sprite.offsetY,
      logicalWidth: sprite.logicalWidth,
      logicalHeight: sprite.logicalHeight,
    }
    page.keys.push(sprite.key)
    page.lastUsedFrame = this.frameCounter
    this.spriteMap.set(sprite.key, ref)
    return ref
  }

  private ensureSprite(key: string, spec: DanmakuSpriteSpec): PreviewSpriteRef | null {
    const cached = this.spriteMap.get(key)
    if (cached) {
      cached.page.lastUsedFrame = this.frameCounter
      return cached
    }
    if (this.emptySpriteKeys.has(key)) {
      return null
    }
    const bitmap = this.rasterizer.rasterize(key, spec, this.rasterScale)
    if (!bitmap) {
      if (this.emptySpriteKeys.size > 4096) {
        this.emptySpriteKeys.clear()
      }
      this.emptySpriteKeys.add(key)
      return null
    }
    return this.uploadSpriteBitmap(bitmap)
  }

  private flushBatch(): void {
    if (this.batchCount <= 0) {
      return
    }
    const gl = this.gl
    const floatCount = this.batchCount * FLOATS_PER_INSTANCE
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceVbo)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.instanceData.subarray(0, floatCount))
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.batchCount)
    this.batchCount = 0
    this.boundTextures.length = 0
  }

  private enqueueEntry(
    entry: IndexedDanmaku,
    timeMs: number,
    opacityMultiplier = 1,
    startTimeOverride?: number,
    durationOverride?: number
  ): boolean {
    const m = this.motionScratch
    if (!evaluateDanmakuMotion(entry, timeMs, m, startTimeOverride, durationOverride)) {
      return false
    }
    const finalOpacity = m.opacity * opacityMultiplier
    if (finalOpacity <= 0.001) {
      return false
    }
    const sprite = this.ensureSprite(entry.spriteKey, entry.spriteSpec)
    if (!sprite) {
      return false
    }

    const texture = sprite.page.texture
    let texSlot = -1
    for (let i = 0; i < this.boundTextures.length; i += 1) {
      if (this.boundTextures[i] === texture) {
        texSlot = i
        break
      }
    }

    if (
      this.batchCount >= MAX_BATCH_INSTANCES ||
      (texSlot === -1 && this.boundTextures.length >= this.maxTexSlots)
    ) {
      this.flushBatch()
      texSlot = -1
    }

    if (texSlot === -1) {
      texSlot = this.boundTextures.length
      this.boundTextures.push(texture)
      const gl = this.gl
      gl.activeTexture(gl.TEXTURE0 + texSlot)
      gl.bindTexture(gl.TEXTURE_2D, texture)
    }

    const offset = this.batchCount * FLOATS_PER_INSTANCE
    const buf = this.instanceData
    buf[offset] = sprite.offsetX
    buf[offset + 1] = sprite.offsetY
    buf[offset + 2] = sprite.logicalWidth
    buf[offset + 3] = sprite.logicalHeight

    buf[offset + 4] = sprite.uvX
    buf[offset + 5] = sprite.uvY
    buf[offset + 6] = sprite.uvW
    buf[offset + 7] = sprite.uvH

    buf[offset + 8] = m.x
    buf[offset + 9] = m.y
    buf[offset + 10] = entry.zRotateRad
    buf[offset + 11] = entry.yRotateRad

    const [r, g, b] = entry.colorRgb
    buf[offset + 12] = r
    buf[offset + 13] = g
    buf[offset + 14] = b
    buf[offset + 15] = finalOpacity

    buf[offset + 16] = texSlot
    buf[offset + 17] = sprite.mode

    this.batchCount += 1
    return true
  }

  clearFrame(): void {
    if (this.isContextLost()) {
      return
    }
    this.gl.clear(this.gl.COLOR_BUFFER_BIT)
  }

  /**
   * Renders all visible danmakus at `options.timeMs` in exact `(startTime asc, layer asc)` order.
   * Returns the count of visible danmakus drawn in this pass.
   */
  renderFrame(options: PreviewRenderOptions): number {
    if (this.isContextLost()) {
      return 0
    }

    const {
      timeMs,
      index,
      dragPreview = null,
      visibilityMode = null,
      selectedIdSet = null,
      isLayerVisible = null,
      clear = true,
      opacityMultiplier = 1,
    } = options
    this.frameCounter += 1

    const gl = this.gl
    if (clear) {
      gl.clear(gl.COLOR_BUFFER_BIT)
    }

    const safeOpacityMul = Number.isFinite(opacityMultiplier)
      ? Math.max(0, Math.min(1, opacityMultiplier))
      : 1
    if (safeOpacityMul <= 0.001) {
      return 0
    }

    const baseEntries = index.syncActiveEntries(timeMs)
    const hasDragPreview = Boolean(dragPreview && dragPreview.items.size > 0)

    if (!hasDragPreview && baseEntries.length === 0) {
      return 0
    }

    gl.useProgram(this.program)
    gl.bindVertexArray(this.vao)
    this.batchCount = 0
    this.boundTextures.length = 0
    let renderedCount = 0

    if (!hasDragPreview || !dragPreview) {
      for (let i = 0; i < baseEntries.length; i += 1) {
        const entry = baseEntries[i]
        if (isLayerVisible && !isLayerVisible(entry.layer)) {
          continue
        }
        if (!shouldRenderEntry(entry.item.id, visibilityMode, selectedIdSet)) {
          continue
        }
        if (this.enqueueEntry(entry, timeMs, safeOpacityMul)) {
          renderedCount += 1
        }
      }
    } else {
      const dragEntries = this.dragActiveScratch
      dragEntries.length = 0

      dragPreview.items.forEach((previewItem, id) => {
        if (!shouldRenderEntry(id, visibilityMode, selectedIdSet)) {
          return
        }
        const geom = resolveTimelineDragPreviewGeometry(previewItem, dragPreview)
        if (isLayerVisible && !isLayerVisible(geom.layer)) {
          return
        }
        if (timeMs < geom.startTime || timeMs > geom.startTime + geom.duration) {
          return
        }
        const indexed = index.getById(id)
        if (!indexed) {
          return
        }
        dragEntries.push({
          entry: indexed,
          startTime: geom.startTime,
          duration: geom.duration,
          layer: geom.layer,
        })
      })

      if (dragEntries.length > 1) {
        dragEntries.sort((a, b) => a.startTime - b.startTime || a.layer - b.layer)
      }

      // Two-pointer merge preserving exact (startTime asc, layer asc) order
      let baseIdx = 0
      let dragIdx = 0
      while (baseIdx < baseEntries.length || dragIdx < dragEntries.length) {
        while (baseIdx < baseEntries.length) {
          const candidate = baseEntries[baseIdx]
          if (
            dragPreview.items.has(candidate.item.id) ||
            (isLayerVisible && !isLayerVisible(candidate.layer)) ||
            !shouldRenderEntry(candidate.item.id, visibilityMode, selectedIdSet)
          ) {
            baseIdx += 1
            continue
          }
          break
        }

        const hasBase = baseIdx < baseEntries.length
        const hasDrag = dragIdx < dragEntries.length
        if (!hasBase && !hasDrag) {
          break
        }

        if (
          hasBase &&
          (!hasDrag ||
            baseEntries[baseIdx].startTime < dragEntries[dragIdx].startTime ||
            (baseEntries[baseIdx].startTime === dragEntries[dragIdx].startTime &&
              baseEntries[baseIdx].layer <= dragEntries[dragIdx].layer))
        ) {
          if (this.enqueueEntry(baseEntries[baseIdx], timeMs, safeOpacityMul)) {
            renderedCount += 1
          }
          baseIdx += 1
        } else {
          const dragItem = dragEntries[dragIdx]
          if (this.enqueueEntry(dragItem.entry, timeMs, safeOpacityMul, dragItem.startTime, dragItem.duration)) {
            renderedCount += 1
          }
          dragIdx += 1
        }
      }
      dragEntries.length = 0
    }

    this.flushBatch()
    gl.bindVertexArray(null)
    return renderedCount
  }

  /**
   * Incrementally pre-rasterizes upcoming sprites ahead of the playhead within a strict
   * per-frame CPU budget to eliminate first-appearance stutter in dense unique-text sections.
   */
  prewarmUpcoming(
    index: DanmakuTimelineIndex,
    timeMs: number,
    lookaheadMs: number,
    maxBudgetMs = 2.5,
    maxSprites = 6
  ): number {
    if (this.isContextLost() || lookaheadMs <= 0 || maxBudgetMs <= 0 || maxSprites <= 0) {
      return 0
    }
    const deadline = performance.now() + maxBudgetMs
    const missing = index.findMissingSpritesInRange(
      timeMs,
      timeMs + lookaheadMs,
      (key) => this.hasCachedOrEmptySprite(key),
      maxSprites
    )
    let warmed = 0
    for (let i = 0; i < missing.length; i += 1) {
      if (i > 0 && performance.now() >= deadline) {
        break
      }
      this.ensureSprite(missing[i].key, missing[i].spec)
      warmed += 1
    }
    return warmed
  }

  dispose(): void {
    if (this.disposed) return
    this.clearSprites()
    const gl = this.gl
    if (!gl.isContextLost()) {
      gl.deleteBuffer(this.instanceVbo)
      gl.deleteBuffer(this.quadVbo)
      gl.deleteVertexArray(this.vao)
      gl.deleteProgram(this.program)
    }
    this.rasterizer.dispose()
    this.disposed = true
  }
}

export function buildDanmakuTimelineIndex(danmakus: readonly DanmakuItem[]): DanmakuTimelineIndex {
  return new DanmakuTimelineIndex(danmakus)
}
