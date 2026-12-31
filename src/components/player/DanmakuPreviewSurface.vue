<template>
  <div class="danmaku-preview-surface">
    <canvas
      v-if="shouldMountWebgl"
      v-show="useWebgl"
      ref="glCanvasRef"
      class="webgl-surface"
    />

    <div v-show="!useWebgl" class="dom-viewport-clip">
      <div class="dom-screen-stage" :style="domStageStyle">
        <div ref="bgDomLayerRef" class="dom-danmaku-layer" />
        <div ref="ghostDomLayerRef" class="dom-danmaku-layer" />
        <div ref="fgDomLayerRef" class="dom-danmaku-layer" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { DanmakuItem } from '@/core/danmaku/danmaku'
import {
  buildDanmakuTimelineIndex,
  WebGL2DanmakuPreviewRenderer,
} from '@/core/render/danmakuPreviewRenderer'
import {
  DanmakuTimelineIndex,
  evaluateDanmakuMotion,
  formatFontFamilyForCanvas,
  type IndexedDanmaku,
} from '@/core/render/danmakuRenderer'
import { useEditorStore } from '@/store/editor'

const MAX_DOM_NODE_POOL = 500
const STROKE_TEXT_SHADOW = `
  1px 1px 1px #000,
  -1px -1px 1px #000,
  -1px 1px 1px #000,
  1px -1px 1px #000,
  1px 0px 1px #000,
  0px 1px 1px #000,
  -1px 0px 1px #000,
  0px -1px 1px #000
`

type DomNodeRecord = {
  node: HTMLDivElement
  content: HTMLDivElement
  styleKey: string
  zIndex: number
  transform: string
  opacity: string
  seenStamp: number
}

const props = withDefaults(
  defineProps<{
    danmakus: readonly DanmakuItem[]
    backgroundDanmakus?: readonly DanmakuItem[]
    backgroundOpacity?: number
    backgroundTimeMs?: number
    ghostDanmakus?: readonly DanmakuItem[]
    ghostOpacity?: number
    timeMs: number
    screenWidth: number
    screenHeight: number
    displayScale: number
    active?: boolean
    isLayerVisible?: ((layer: number) => boolean) | null
  }>(),
  {
    backgroundDanmakus: () => [],
    backgroundOpacity: 0.35,
    backgroundTimeMs: undefined,
    ghostDanmakus: () => [],
    ghostOpacity: 0.22,
    active: true,
    isLayerVisible: null,
  }
)

const emit = defineEmits<{
  'visible-count': [count: number]
  'renderer-mode': [mode: 'webgl' | 'dom']
}>()

const store = useEditorStore()

const glCanvasRef = ref<HTMLCanvasElement | null>(null)
const bgDomLayerRef = ref<HTMLDivElement | null>(null)
const ghostDomLayerRef = ref<HTMLDivElement | null>(null)
const fgDomLayerRef = ref<HTMLDivElement | null>(null)
const webglReady = ref(false)

const shouldMountWebgl = computed(() => props.active && store.previewRenderer === 'webgl')
const useWebgl = computed(() => shouldMountWebgl.value && webglReady.value)
const activeRendererMode = computed<'webgl' | 'dom'>(() => (useWebgl.value ? 'webgl' : 'dom'))

const clampedBgOpacity = computed(() =>
  Number.isFinite(props.backgroundOpacity) ? Math.max(0, Math.min(1, props.backgroundOpacity)) : 0.35
)
const clampedGhostOpacity = computed(() =>
  Number.isFinite(props.ghostOpacity) ? Math.max(0, Math.min(1, props.ghostOpacity)) : 0.22
)

const domStageStyle = computed(() => {
  const sw = Math.max(10, Math.round(Number.isFinite(props.screenWidth) ? props.screenWidth : 800))
  const sh = Math.max(10, Math.round(Number.isFinite(props.screenHeight) ? props.screenHeight : 450))
  const scale = Math.max(0.01, Number.isFinite(props.displayScale) ? props.displayScale : 1)
  return {
    width: `${sw}px`,
    height: `${sh}px`,
    transform: `scale(${scale})`,
    transformOrigin: 'top left',
  }
})

let isMounted = false
let glRenderer: WebGL2DanmakuPreviewRenderer | null = null
let attachedCanvas: HTMLCanvasElement | null = null
let viewportDirty = true

let fgIndex: DanmakuTimelineIndex = buildDanmakuTimelineIndex([])
let bgIndex: DanmakuTimelineIndex = buildDanmakuTimelineIndex([])
let ghostIndex: DanmakuTimelineIndex = buildDanmakuTimelineIndex([])
let fgIndexDirty = true
let bgIndexDirty = true
let ghostIndexDirty = true

// Pooled DOM renderer state (mirrors DanmakuLayer.vue 1:1)
const domNodePool: HTMLDivElement[] = []
const bgDomActive = new Map<IndexedDanmaku, DomNodeRecord>()
const ghostDomActive = new Map<IndexedDanmaku, DomNodeRecord>()
const fgDomActive = new Map<IndexedDanmaku, DomNodeRecord>()
let domRenderStamp = 0
const motionScratch = { x: 0, y: 0, opacity: 1 }

function buildTransformString(x: number, y: number, zRotate: number, yRotate: number): string {
  const base = `translate3d(${x}px, ${y}px, 0)`
  if (zRotate === 0 && yRotate === 0) return base
  if (yRotate === 0) return `${base} rotateZ(${zRotate}deg)`
  if (zRotate === 0) return `${base} rotateY(${360 - yRotate}deg)`
  return `${base} rotateZ(${zRotate}deg) rotateY(${360 - yRotate}deg)`
}

function acquireDomNode(): HTMLDivElement {
  const reused = domNodePool.pop()
  if (reused) return reused
  const node = document.createElement('div')
  node.className = 'danmaku-item'
  node.style.position = 'absolute'
  node.style.whiteSpace = 'nowrap'
  node.style.transformStyle = 'preserve-3d'
  node.style.transformOrigin = '0% 0%'
  node.style.fontWeight = 'bold'
  node.style.lineHeight = '1'
  const content = document.createElement('div')
  content.className = 'danmaku-item-content'
  content.style.wordBreak = 'break-word'
  content.style.whiteSpace = 'pre'
  node.appendChild(content)
  return node
}

function releaseDomMap(activeMap: Map<IndexedDanmaku, DomNodeRecord>) {
  for (const record of activeMap.values()) {
    record.node.remove()
    if (domNodePool.length < MAX_DOM_NODE_POOL) {
      record.node.style.opacity = '0'
      record.node.style.transform = 'translate3d(0px, 0px, 0)'
      domNodePool.push(record.node)
    }
  }
  activeMap.clear()
}

function clearAllDomLayers() {
  releaseDomMap(bgDomActive)
  releaseDomMap(ghostDomActive)
  releaseDomMap(fgDomActive)
}

function renderDomLayer(
  container: HTMLDivElement | null,
  activeMap: Map<IndexedDanmaku, DomNodeRecord>,
  index: DanmakuTimelineIndex,
  timeMs: number,
  layerOpacity: number,
  layerVisibilityFn: ((layer: number) => boolean) | null
): number {
  if (!container) return 0
  if (layerOpacity <= 0.001 || index.entries.length === 0) {
    if (activeMap.size > 0) {
      releaseDomMap(activeMap)
    }
    return 0
  }

  domRenderStamp += 1
  const entries = index.syncActiveEntries(timeMs)
  let order = 0

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]
    if (layerVisibilityFn && !layerVisibilityFn(entry.layer)) {
      continue
    }
    if (!evaluateDanmakuMotion(entry, timeMs, motionScratch)) {
      continue
    }
    const finalOpacity = motionScratch.opacity * layerOpacity
    if (finalOpacity <= 0.001) {
      continue
    }

    const spec = entry.spriteSpec
    const styleKey = `${spec.color}\0${spec.size}\0${spec.font}\0${spec.stroke ? 1 : 0}\0${spec.text}`
    let record = activeMap.get(entry)

    if (!record) {
      const node = acquireDomNode()
      const content = node.firstElementChild as HTMLDivElement
      record = {
        node,
        content,
        styleKey: '',
        zIndex: -1,
        transform: '',
        opacity: '',
        seenStamp: domRenderStamp,
      }
      container.appendChild(node)
      activeMap.set(entry, record)
    } else {
      record.seenStamp = domRenderStamp
    }

    if (record.styleKey !== styleKey) {
      record.styleKey = styleKey
      record.content.textContent = spec.text
      record.node.style.color = spec.color
      record.node.style.fontSize = `${spec.size}px`
      record.node.style.fontFamily = formatFontFamilyForCanvas(spec.font)
      record.node.style.textShadow = spec.stroke ? STROKE_TEXT_SHADOW : ''
    }

    if (record.zIndex !== order) {
      record.zIndex = order
      record.node.style.zIndex = String(order)
    }

    const zRotate = Number(entry.item.transform?.zRotate) || 0
    const yRotate = Number(entry.item.transform?.yRotate) || 0
    const transform = buildTransformString(motionScratch.x, motionScratch.y, zRotate, yRotate)
    if (record.transform !== transform) {
      record.transform = transform
      record.node.style.transform = transform
    }

    const opacity = String(finalOpacity)
    if (record.opacity !== opacity) {
      record.opacity = opacity
      record.node.style.opacity = opacity
    }

    order += 1
  }

  for (const [entryKey, record] of activeMap) {
    if (record.seenStamp !== domRenderStamp) {
      activeMap.delete(entryKey)
      record.node.remove()
      if (domNodePool.length < MAX_DOM_NODE_POOL) {
        record.node.style.opacity = '0'
        record.node.style.transform = 'translate3d(0px, 0px, 0)'
        domNodePool.push(record.node)
      }
    }
  }

  return order
}

function syncIndexes() {
  if (fgIndexDirty) {
    fgIndex = buildDanmakuTimelineIndex(props.danmakus)
    fgIndexDirty = false
    if (!useWebgl.value) releaseDomMap(fgDomActive)
  }
  if (bgIndexDirty) {
    bgIndex = buildDanmakuTimelineIndex(props.backgroundDanmakus || [])
    bgIndexDirty = false
    if (!useWebgl.value) releaseDomMap(bgDomActive)
  }
  if (ghostIndexDirty) {
    ghostIndex = buildDanmakuTimelineIndex(props.ghostDanmakus || [])
    ghostIndexDirty = false
    if (!useWebgl.value) releaseDomMap(ghostDomActive)
  }
}

function syncGlViewport() {
  if (!glRenderer || glRenderer.isContextLost()) return
  const sw = Math.max(10, Math.round(Number.isFinite(props.screenWidth) ? props.screenWidth : 800))
  const sh = Math.max(10, Math.round(Number.isFinite(props.screenHeight) ? props.screenHeight : 450))
  const scale = Math.max(0.01, Number.isFinite(props.displayScale) ? props.displayScale : 1)
  const dpr = typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1
  glRenderer.syncViewport(sw, sh, scale, dpr)
  viewportDirty = false
}

function renderNow() {
  if (!isMounted || !props.active) return

  syncIndexes()
  const timeMs = Number.isFinite(props.timeMs) ? props.timeMs : 0
  const bgTimeMs =
    props.backgroundTimeMs !== undefined && Number.isFinite(props.backgroundTimeMs)
      ? props.backgroundTimeMs
      : timeMs

  let fgVisible = 0

  if (useWebgl.value && glRenderer && !glRenderer.isContextLost()) {
    if (viewportDirty) {
      syncGlViewport()
    }
    glRenderer.clearFrame()
    if (bgIndex.entries.length > 0 && clampedBgOpacity.value > 0.001) {
      glRenderer.renderFrame({
        timeMs: bgTimeMs,
        index: bgIndex,
        clear: false,
        opacityMultiplier: clampedBgOpacity.value,
        isLayerVisible: props.isLayerVisible,
      })
    }
    if (ghostIndex.entries.length > 0 && clampedGhostOpacity.value > 0.001) {
      glRenderer.renderFrame({
        timeMs,
        index: ghostIndex,
        clear: false,
        opacityMultiplier: clampedGhostOpacity.value,
      })
    }
    fgVisible = glRenderer.renderFrame({
      timeMs,
      index: fgIndex,
      clear: false,
      opacityMultiplier: 1,
    })
  } else {
    renderDomLayer(
      bgDomLayerRef.value,
      bgDomActive,
      bgIndex,
      bgTimeMs,
      clampedBgOpacity.value,
      props.isLayerVisible
    )
    renderDomLayer(
      ghostDomLayerRef.value,
      ghostDomActive,
      ghostIndex,
      timeMs,
      clampedGhostOpacity.value,
      null
    )
    fgVisible = renderDomLayer(
      fgDomLayerRef.value,
      fgDomActive,
      fgIndex,
      timeMs,
      1,
      null
    )
  }

  emit('visible-count', fgVisible)
}

function detachWebgl() {
  if (attachedCanvas) {
    attachedCanvas.removeEventListener('webglcontextlost', handleWebglContextLost)
    attachedCanvas.removeEventListener('webglcontextrestored', handleWebglContextRestored)
    attachedCanvas = null
  }
  if (glRenderer) {
    glRenderer.dispose()
    glRenderer = null
  }
  webglReady.value = false
}

function initWebgl(canvas: HTMLCanvasElement | null = glCanvasRef.value) {
  if (!shouldMountWebgl.value || !canvas) {
    detachWebgl()
    return
  }
  if (attachedCanvas && attachedCanvas !== canvas) {
    detachWebgl()
  }
  if (attachedCanvas !== canvas) {
    canvas.addEventListener('webglcontextlost', handleWebglContextLost)
    canvas.addEventListener('webglcontextrestored', handleWebglContextRestored)
    attachedCanvas = canvas
  }
  if (glRenderer) {
    glRenderer.dispose()
    glRenderer = null
  }
  try {
    // Use moderate atlas budget (64MB) for modal preview surface
    glRenderer = new WebGL2DanmakuPreviewRenderer(canvas, 64 * 1024 * 1024)
    webglReady.value = true
    viewportDirty = true
    clearAllDomLayers()
  } catch {
    glRenderer = null
    webglReady.value = false
  }
}

function handleWebglContextLost(event: Event) {
  event.preventDefault()
  webglReady.value = false
  renderNow()
}

function handleWebglContextRestored() {
  if (!shouldMountWebgl.value) return
  initWebgl(glCanvasRef.value)
  renderNow()
}

function handleFontsLoaded() {
  if (!isMounted || !props.active) return
  glRenderer?.clearSprites()
  renderNow()
}

watch(
  activeRendererMode,
  (mode) => {
    emit('renderer-mode', mode)
  },
  { immediate: true }
)

watch(
  () => props.danmakus,
  () => {
    fgIndexDirty = true
    renderNow()
  }
)

watch(
  () => props.backgroundDanmakus,
  () => {
    bgIndexDirty = true
    renderNow()
  }
)

watch(
  () => props.ghostDanmakus,
  () => {
    ghostIndexDirty = true
    renderNow()
  }
)

watch(
  [
    () => props.timeMs,
    () => props.backgroundTimeMs,
    () => props.backgroundOpacity,
    () => props.ghostOpacity,
    () => props.isLayerVisible,
  ],
  () => {
    renderNow()
  }
)

watch(
  [() => props.screenWidth, () => props.screenHeight, () => props.displayScale],
  () => {
    viewportDirty = true
    renderNow()
  }
)

watch(
  glCanvasRef,
  (canvas) => {
    if (!isMounted) return
    if (canvas && shouldMountWebgl.value) {
      initWebgl(canvas)
    } else {
      detachWebgl()
    }
    renderNow()
  }
)

watch(
  [() => store.previewRenderer, () => props.active],
  async ([mode, active]) => {
    if (!isMounted) return
    if (!active) {
      detachWebgl()
      clearAllDomLayers()
      return
    }
    if (mode === 'dom') {
      detachWebgl()
      renderNow()
      return
    }
    await nextTick()
    if (!isMounted || !props.active) return
    if (glCanvasRef.value && !glRenderer) {
      initWebgl(glCanvasRef.value)
    }
    renderNow()
  }
)

onMounted(() => {
  isMounted = true
  document.fonts?.addEventListener?.('loadingdone', handleFontsLoaded)
  document.fonts?.ready?.then(() => handleFontsLoaded()).catch(() => undefined)
  if (shouldMountWebgl.value) {
    initWebgl(glCanvasRef.value)
  }
  renderNow()
})

onBeforeUnmount(() => {
  isMounted = false
  detachWebgl()
  clearAllDomLayers()
  domNodePool.length = 0
  document.fonts?.removeEventListener?.('loadingdone', handleFontsLoaded)
})

defineExpose({
  renderNow,
})
</script>

<style scoped>
.danmaku-preview-surface {
  position: relative;
  width: 100%;
  height: 100%;
  background: #000;
  overflow: hidden;
  pointer-events: none;
}

.webgl-surface {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  pointer-events: none;
}

.dom-viewport-clip {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}

.dom-screen-stage {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: none;
}

.dom-danmaku-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: visible;
  perspective: 500px;
}
</style>
