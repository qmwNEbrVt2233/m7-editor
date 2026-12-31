<template>
  <div class="layer">
    <template v-if="isSnapshotRender">
      <div
        v-for="(d, index) in snapshotDanmakus"
        :key="d.id"
        class="danmaku"
        :style="getSnapshotStyle(d, +index)"
      >
        <div class="danmaku-content">{{ d.content.text }}</div>
      </div>
    </template>

    <canvas
      v-if="shouldMountWebglCanvas"
      v-show="useWebglCanvas"
      ref="glCanvasRef"
      class="webglLayer"
    />

    <div
      v-show="!isSnapshotRender && !useWebglCanvas"
      ref="domFallbackLayerRef"
      class="domFallbackLayer"
    />
  </div>

  <div class="ghostLayer" aria-hidden="true">
    <div
      v-for="(request, index) in ghostRequests"
      :key="request.requestId"
      :ref="(el) => setGhostElement(request.requestId, el)"
      class="danmaku"
      :style="getGhostStyle(request.danmaku, index)"
    >
      <div class="danmaku-content">{{ request.danmaku.content.text }}</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { ComponentPublicInstance } from 'vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, toRaw, watch } from 'vue'
import type { DanmakuItem } from '@/core/danmaku/danmaku'
import {
  resolveTimelineDragPreviewGeometry,
  type TimelineDragPreview,
} from '@/core/timeline/timelineDragPreview'
import { TOOLBAR_MEASURE_EVENT } from '@/core/danmaku/danmakuMeasurement'
import type {
  ToolbarMeasure,
  ToolbarMeasureEventDetail,
  ToolbarMeasureRequest,
} from '@/core/danmaku/danmakuMeasurement'
import {
  DanmakuTimelineIndex,
  evaluateDanmakuMotion,
  formatFontFamilyForCanvas,
  type IndexedDanmaku,
} from '@/core/render/danmakuRenderer'
import {
  buildDanmakuTimelineIndex,
  WebGL2DanmakuPreviewRenderer,
  type PreviewVisibilityMode,
} from '@/core/render/danmakuPreviewRenderer'
import { subscribePlaybackTick, useEditorStore } from '@/store/editor'
import { useNoticeStore } from '@/store/notice'

const store = useEditorStore()
const notice = useNoticeStore()
const props = withDefaults(
  defineProps<{
    renderTimeMs?: number | null
    renderDanmakus?: DanmakuItem[]
    preferDom?: boolean
  }>(),
  {
    renderTimeMs: null,
    renderDanmakus: undefined,
    preferDom: false,
  }
)

const DANMAKU_VISIBILITY_EVENT = 'danmaku-selection-visibility'
const MAX_FALLBACK_NODE_POOL = 500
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

type FallbackNodeRecord = {
  node: HTMLDivElement
  content: HTMLDivElement
  styleKey: string
  zIndex: number
  transform: string
  opacity: string
  seenStamp: number
}

const snapshotDanmakus = shallowRef<DanmakuItem[]>([])
const ghostRequests = ref<ToolbarMeasureRequest[]>([])
const selectionVisibilityMode = ref<PreviewVisibilityMode>(null)
const glCanvasRef = ref<HTMLCanvasElement | null>(null)
const domFallbackLayerRef = ref<HTMLDivElement | null>(null)
const webglReady = ref(false)
const ghostElements = new Map<string, HTMLDivElement>()

const isSnapshotRender = computed(() => props.renderTimeMs !== undefined && props.renderTimeMs !== null)
const shouldMountWebglCanvas = computed(() => !props.preferDom && store.previewRenderer === 'webgl')
const useWebglCanvas = computed(() => !isSnapshotRender.value && shouldMountWebglCanvas.value && webglReady.value)
const selectedIdSet = computed(() => new Set(store.selectedIds))

let glRenderer: WebGL2DanmakuPreviewRenderer | null = null
let attachedCanvas: HTMLCanvasElement | null = null
let hasLoggedWebglFallback = false
let timelineIndex: DanmakuTimelineIndex = buildDanmakuTimelineIndex([])
let indexDirty = true
let viewportDirty = true
let isMounted = false
let pendingRenderRafId: number | null = null
let unsubscribePlaybackTick: (() => void) | null = null
let measureQueue: Promise<void> = Promise.resolve()

// Optimized pooled DOM fallback state (used only when WebGL2 is unavailable or context-lost)
const fallbackActiveNodes = new Map<string, FallbackNodeRecord>()
const fallbackNodePool: HTMLDivElement[] = []
let fallbackRenderStamp = 0
const fallbackMotionScratch = { x: 0, y: 0, opacity: 1 }

function sortDanmakus(danmakus: readonly DanmakuItem[]): DanmakuItem[] {
  return [...danmakus].sort((a, b) => {
    if (a.startTime !== b.startTime) {
      return a.startTime - b.startTime
    }
    return (a.layer || 0) - (b.layer || 0)
  })
}

function getDanmakuDuration(d: DanmakuItem): number {
  const duration = Number(d.animation?.duration)
  return Number.isFinite(duration) && duration > 0 ? duration : 0
}

function isVisibleAtTime(d: DanmakuItem, time: number): boolean {
  const startTime = Number(d.startTime)
  if (!Number.isFinite(startTime) || !Number.isFinite(time)) {
    return false
  }
  return time >= startTime && time <= startTime + getDanmakuDuration(d)
}

function hasVisibleAppearance(d: DanmakuItem): boolean {
  if (!d.content?.text) {
    return false
  }
  const opacityFrom = Number(d.opacity?.from ?? 1)
  const opacityTo = Number(d.opacity?.to ?? 1)
  return !(opacityFrom <= 0 && opacityTo <= 0)
}

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0
  if (value >= 1) return 1
  return value
}

function applyEasing(progress: number, easing: string): number {
  if (easing === 'speedup') {
    return progress * progress
  }
  return 1 - (1 - progress) * (1 - progress)
}

function getSnapshotRenderState(d: DanmakuItem, currentTime: number) {
  const startTime = Number(d.startTime) || 0
  const duration = getDanmakuDuration(d)
  const t = currentTime - startTime
  const moveDuration = Number(d.animation?.moveDuration) || 0
  const delay = Number(d.animation?.delay) || 0
  const easing = d.animation?.easing === 'speedup' ? 'speedup' : 'speeddown'

  let progress = 0
  if (t < delay) {
    progress = 0
  } else if (moveDuration <= 0) {
    progress = 1
  } else {
    progress = (t - delay) / moveDuration
  }
  progress = applyEasing(clamp01(progress), easing)

  const startX = Number(d.transform?.start?.x) || 0
  const startY = Number(d.transform?.start?.y) || 0
  const endX = Number(d.transform?.end?.x) || 0
  const endY = Number(d.transform?.end?.y) || 0

  const x = startX + (endX - startX) * progress
  const y = startY + (endY - startY) * progress

  const lifeProgress = duration > 0 ? clamp01(t / duration) : 1
  const opacityFrom = Number(d.opacity?.from ?? 1)
  const opacityTo = Number(d.opacity?.to ?? 1)
  const opacity = clamp01(opacityFrom + (opacityTo - opacityFrom) * lifeProgress)

  return { x, y, opacity }
}

function buildTransformString(x: number, y: number, zRotate: number, yRotate: number): string {
  const base = `translate3d(${x}px, ${y}px, 0)`
  if (zRotate === 0 && yRotate === 0) {
    return base
  }
  if (yRotate === 0) {
    return `${base} rotateZ(${zRotate}deg)`
  }
  if (zRotate === 0) {
    return `${base} rotateY(${360 - yRotate}deg)`
  }
  return `${base} rotateZ(${zRotate}deg) rotateY(${360 - yRotate}deg)`
}

function buildBaseStyle(d: DanmakuItem, index: number) {
  const fontSize = Number(d.content?.size)
  const safeSize = Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 24
  return {
    position: 'absolute' as const,
    zIndex: index,
    color: d.content?.color || '#ffffff',
    fontSize: `${safeSize}px`,
    fontFamily: formatFontFamilyForCanvas(d.content?.font ?? ''),
    fontWeight: 'bold' as const,
    lineHeight: 1,
    textShadow: d.content?.stroke ? STROKE_TEXT_SHADOW : undefined,
  }
}

function getSnapshotStyle(d: DanmakuItem, index: number) {
  const time = props.renderTimeMs ?? store.currentTime
  const { x, y, opacity } = getSnapshotRenderState(d, time)
  const zRotate = Number(d.transform?.zRotate) || 0
  const yRotate = Number(d.transform?.yRotate) || 0
  return {
    ...buildBaseStyle(d, index),
    transform: buildTransformString(x, y, zRotate, yRotate),
    opacity,
  }
}

// 幽灵层复用同一套文本渲染样式，只去掉位移，便于测量真实包围盒
function getGhostStyle(d: DanmakuItem, index: number) {
  return {
    ...buildBaseStyle(d, index),
    transform: 'translate3d(0px, 0px, 0)',
    opacity: 1,
    willChange: 'auto',
  }
}

function syncSnapshotList() {
  const time = props.renderTimeMs ?? 0
  const source = props.renderDanmakus ? sortDanmakus(props.renderDanmakus) : sortDanmakus(toRaw(store.danmakus))
  const nextVisible: DanmakuItem[] = []
  for (let i = 0; i < source.length; i += 1) {
    const d = source[i]
    if ((Number(d.startTime) || 0) > time) {
      break
    }
    if (isVisibleAtTime(d, time) && hasVisibleAppearance(d)) {
      nextVisible.push(d)
    }
  }
  snapshotDanmakus.value = nextVisible
}

function ensureTimelineIndex(): DanmakuTimelineIndex {
  if (indexDirty) {
    timelineIndex = buildDanmakuTimelineIndex(toRaw(store.danmakus))
    indexDirty = false
  }
  return timelineIndex
}

function ensureFallbackNode(): HTMLDivElement {
  const reused = fallbackNodePool.pop()
  if (reused) {
    return reused
  }
  const node = document.createElement('div')
  node.className = 'danmaku'
  node.style.position = 'absolute'
  node.style.whiteSpace = 'nowrap'
  node.style.transformStyle = 'preserve-3d'
  node.style.transformOrigin = '0% 0%'
  node.style.fontWeight = 'bold'
  node.style.lineHeight = '1'
  const content = document.createElement('div')
  content.className = 'danmaku-content'
  content.style.wordBreak = 'break-word'
  content.style.whiteSpace = 'pre'
  node.appendChild(content)
  return node
}

function clearFallbackNodes() {
  for (const record of fallbackActiveNodes.values()) {
    record.node.remove()
    if (fallbackNodePool.length < MAX_FALLBACK_NODE_POOL) {
      record.node.style.opacity = '0'
      record.node.style.transform = 'translate3d(0px, 0px, 0)'
      fallbackNodePool.push(record.node)
    }
  }
  fallbackActiveNodes.clear()
}

function shouldRenderFallbackId(id: string): boolean {
  const mode = selectionVisibilityMode.value
  if (!mode) return true
  const selected = selectedIdSet.value
  return mode === 'hide' ? !selected.has(id) : selected.has(id)
}

function isPreviewLayerVisible(layer: number): boolean {
  return store.isLayerVisible(layer)
}

function upsertFallbackDomItem(
  container: HTMLDivElement,
  entry: IndexedDanmaku,
  order: number,
  timeMs: number,
  startTimeOverride?: number,
  durationOverride?: number
) {
  if (!evaluateDanmakuMotion(entry, timeMs, fallbackMotionScratch, startTimeOverride, durationOverride)) {
    return
  }
  const id = entry.item.id
  const spec = entry.spriteSpec
  const styleKey = `${spec.color}\0${spec.size}\0${spec.font}\0${spec.stroke ? 1 : 0}\0${spec.text}`
  let record = fallbackActiveNodes.get(id)

  if (!record) {
    const node = ensureFallbackNode()
    const content = node.firstElementChild as HTMLDivElement
    record = {
      node,
      content,
      styleKey: '',
      zIndex: -1,
      transform: '',
      opacity: '',
      seenStamp: fallbackRenderStamp,
    }
    container.appendChild(node)
    fallbackActiveNodes.set(id, record)
  } else {
    record.seenStamp = fallbackRenderStamp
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
  const transform = buildTransformString(fallbackMotionScratch.x, fallbackMotionScratch.y, zRotate, yRotate)
  if (record.transform !== transform) {
    record.transform = transform
    record.node.style.transform = transform
  }

  const opacity = String(fallbackMotionScratch.opacity)
  if (record.opacity !== opacity) {
    record.opacity = opacity
    record.node.style.opacity = opacity
  }
}

function renderDomFallback(timeMs: number, index: DanmakuTimelineIndex, dragPreview: TimelineDragPreview | null) {
  const container = domFallbackLayerRef.value
  if (!container) return

  fallbackRenderStamp += 1
  const baseEntries = index.syncActiveEntries(timeMs)
  let order = 0

  if (!dragPreview || dragPreview.items.size === 0) {
    for (let i = 0; i < baseEntries.length; i += 1) {
      const entry = baseEntries[i]
      if (!isPreviewLayerVisible(entry.layer)) continue
      if (!shouldRenderFallbackId(entry.item.id)) continue
      upsertFallbackDomItem(container, entry, order, timeMs)
      order += 1
    }
  } else {
    const activeDrags: Array<{ entry: IndexedDanmaku; startTime: number; duration: number; layer: number }> = []
    dragPreview.items.forEach((previewItem, id) => {
      if (!shouldRenderFallbackId(id)) return
      const geom = resolveTimelineDragPreviewGeometry(previewItem, dragPreview)
      if (!isPreviewLayerVisible(geom.layer)) return
      if (timeMs < geom.startTime || timeMs > geom.startTime + geom.duration) return
      const indexed = index.getById(id)
      if (!indexed) return
      activeDrags.push({
        entry: indexed,
        startTime: geom.startTime,
        duration: geom.duration,
        layer: geom.layer,
      })
    })
    if (activeDrags.length > 1) {
      activeDrags.sort((a, b) => a.startTime - b.startTime || a.layer - b.layer)
    }

    let baseIdx = 0
    let dragIdx = 0
    while (baseIdx < baseEntries.length || dragIdx < activeDrags.length) {
      while (baseIdx < baseEntries.length) {
        const candidate = baseEntries[baseIdx]
        if (
          dragPreview.items.has(candidate.item.id) ||
          !isPreviewLayerVisible(candidate.layer) ||
          !shouldRenderFallbackId(candidate.item.id)
        ) {
          baseIdx += 1
          continue
        }
        break
      }
      const hasBase = baseIdx < baseEntries.length
      const hasDrag = dragIdx < activeDrags.length
      if (!hasBase && !hasDrag) break

      if (
        hasBase &&
        (!hasDrag ||
          baseEntries[baseIdx].startTime < activeDrags[dragIdx].startTime ||
          (baseEntries[baseIdx].startTime === activeDrags[dragIdx].startTime &&
            baseEntries[baseIdx].layer <= activeDrags[dragIdx].layer))
      ) {
        upsertFallbackDomItem(container, baseEntries[baseIdx], order, timeMs)
        baseIdx += 1
      } else {
        const dragItem = activeDrags[dragIdx]
        upsertFallbackDomItem(container, dragItem.entry, order, timeMs, dragItem.startTime, dragItem.duration)
        dragIdx += 1
      }
      order += 1
    }
  }

  for (const [id, record] of fallbackActiveNodes) {
    if (record.seenStamp !== fallbackRenderStamp) {
      fallbackActiveNodes.delete(id)
      record.node.remove()
      if (fallbackNodePool.length < MAX_FALLBACK_NODE_POOL) {
        record.node.style.opacity = '0'
        record.node.style.transform = 'translate3d(0px, 0px, 0)'
        fallbackNodePool.push(record.node)
      }
    }
  }
}

function syncGlViewport() {
  if (!glRenderer || glRenderer.isContextLost()) return
  const displayScale = Math.max(0.01, (Number.isFinite(store.screenScale) ? store.screenScale : 100) / 100)
  const dpr = typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1
  glRenderer.syncViewport(store.screenWidth, store.screenHeight, displayScale, dpr)
  viewportDirty = false
}

function renderPreviewNow(timeMs: number, allowPrewarm = false) {
  if (!isMounted || isSnapshotRender.value) {
    return
  }

  const safeTime = Number.isFinite(timeMs) ? timeMs : 0
  const index = ensureTimelineIndex()
  const dragPreview = store.timelineDragPreview
  const visibilityMode = selectionVisibilityMode.value
  const selected = visibilityMode ? selectedIdSet.value : null

  if (useWebglCanvas.value && glRenderer && !glRenderer.isContextLost()) {
    const frameStart = allowPrewarm ? performance.now() : 0
    if (viewportDirty) {
      syncGlViewport()
    }
    glRenderer.renderFrame({
      timeMs: safeTime,
      index,
      dragPreview,
      visibilityMode,
      selectedIdSet: selected,
      isLayerVisible: isPreviewLayerVisible,
    })

    if (allowPrewarm && store.playing && performance.now() - frameStart < 5) {
      const rate = Number.isFinite(store.playbackRate) && store.playbackRate > 0 ? store.playbackRate : 1
      glRenderer.prewarmUpcoming(index, safeTime, Math.max(1500, 2000 * rate), 2.5, 6)
    }
    return
  }

  renderDomFallback(safeTime, index, dragPreview)
}

function cancelPendingRender() {
  if (pendingRenderRafId !== null) {
    cancelAnimationFrame(pendingRenderRafId)
    pendingRenderRafId = null
  }
}

function schedulePreviewRender() {
  if (isSnapshotRender.value) {
    return
  }
  if (pendingRenderRafId !== null) {
    return
  }
  pendingRenderRafId = requestAnimationFrame(() => {
    pendingRenderRafId = null
    renderPreviewNow(store.currentTime, false)
  })
}

function forceRefreshPreview(timeMs?: number) {
  indexDirty = true
  viewportDirty = true
  glRenderer?.clearSprites()
  clearFallbackNodes()
  if (isSnapshotRender.value) {
    syncSnapshotList()
    return
  }
  cancelPendingRender()
  renderPreviewNow(typeof timeMs === 'number' && Number.isFinite(timeMs) ? timeMs : store.currentTime, false)
}

function detachWebglCanvas() {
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

function initWebglRenderer(canvas: HTMLCanvasElement | null = glCanvasRef.value) {
  if (!shouldMountWebglCanvas.value || !canvas) {
    detachWebglCanvas()
    return
  }
  if (attachedCanvas && attachedCanvas !== canvas) {
    detachWebglCanvas()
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
    glRenderer = new WebGL2DanmakuPreviewRenderer(canvas)
    webglReady.value = true
    viewportDirty = true
    clearFallbackNodes()
  } catch (error) {
    console.warn('[DanmakuLayer] WebGL2 实时预览不可用，自动回退到浏览器 DOM 预览:', error)
    if (!hasLoggedWebglFallback) {
      hasLoggedWebglFallback = true
      notice.log('[预览] 当前环境不支持 WebGL2，已自动回退到浏览器 DOM 渲染', 'warn')
    }
    glRenderer = null
    webglReady.value = false
  }
}

function handleWebglContextLost(event: Event) {
  event.preventDefault()
  webglReady.value = false
  schedulePreviewRender()
}

function handleWebglContextRestored() {
  if (!shouldMountWebglCanvas.value) return
  initWebglRenderer(glCanvasRef.value)
  schedulePreviewRender()
}

function handleViewportResize() {
  viewportDirty = true
  schedulePreviewRender()
}

function handleFontsLoaded() {
  if (!isMounted || isSnapshotRender.value) return
  glRenderer?.clearSprites()
  schedulePreviewRender()
}

function setGhostElement(requestId: string, el: Element | ComponentPublicInstance | null) {
  if (el instanceof HTMLDivElement) {
    ghostElements.set(requestId, el)
    return
  }
  ghostElements.delete(requestId)
}

async function runToolbarMeasure(detail: ToolbarMeasureEventDetail) {
  if (detail.requests.length === 0) {
    detail.resolve({})
    return
  }

  try {
    ghostRequests.value = detail.requests
    await nextTick()

    const result: ToolbarMeasure = {}

    detail.requests.forEach((request) => {
      const element = ghostElements.get(request.requestId) as HTMLElement
      if (!element) {
        return
      }

      // 1. 获取元素原始的排版宽高
      const originW = element.offsetWidth || 0
      const originH = element.offsetHeight || 0

      // 2. 获取 Z 轴旋转角度，并转换为弧度
      const zRotate = request.danmaku.transform?.zRotate || 0
      const radians = zRotate * (Math.PI / 180)

      // 3. 通过纯数学三角函数计算旋转后的视觉包围盒宽高
      const boundingWidth = Math.abs(originW * Math.cos(radians)) + Math.abs(originH * Math.sin(radians))
      const boundingHeight = Math.abs(originW * Math.sin(radians)) + Math.abs(originH * Math.cos(radians))

      result[request.requestId] = {
        width: boundingWidth,
        height: boundingHeight,
        rawWidth: originW,
        rawHeight: originH,
      }
    })

    detail.resolve(result)
  } catch (error) {
    detail.reject(error)
  } finally {
    ghostRequests.value = []
    ghostElements.clear()
  }
}

function handleToolbarMeasure(event: Event) {
  const customEvent = event as CustomEvent<ToolbarMeasureEventDetail>
  const detail = customEvent.detail
  if (!detail) return

  measureQueue = measureQueue
    .then(() => runToolbarMeasure(detail))
    .catch((error) => detail.reject(error))
}

function handleTabKeyPress(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) {
    return
  }
  const target = event.target
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  ) {
    return
  }

  if (event.key === 'Tab' && event.shiftKey) {
    event.preventDefault()
    forceRefreshPreview(store.currentTime)
    console.log('[DanmakuLayer] 快捷键：手动刷新渲染索引与纹理缓存')
  }
}

function handleUpdateBufferRequest(event: Event) {
  const customEvent = event as CustomEvent<{ time?: number }>
  const nextTime = customEvent.detail?.time
  indexDirty = true
  if (isSnapshotRender.value) {
    syncSnapshotList()
    return
  }
  cancelPendingRender()
  renderPreviewNow(typeof nextTime === 'number' && Number.isFinite(nextTime) ? nextTime : store.currentTime, false)
}

function handleDanmakuVisibilityRequest(event: Event) {
  const customEvent = event as CustomEvent<PreviewVisibilityMode>
  selectionVisibilityMode.value = customEvent.detail
}

// Snapshot render watcher (used only by VideoExportRenderWindow / renderAt)
watch(
  [() => props.renderTimeMs, () => props.renderDanmakus],
  () => {
    if (isSnapshotRender.value) {
      cancelPendingRender()
      syncSnapshotList()
      return
    }
    viewportDirty = true
    renderPreviewNow(store.currentTime, false)
  },
  { immediate: true }
)

// Shallow / revision-based data invalidation (zero deep Proxy traversal)
watch(
  [() => store.danmakusRevision, () => store.danmakus, () => store.danmakus.length],
  () => {
    if (isSnapshotRender.value) return
    indexDirty = true
    schedulePreviewRender()
  }
)

watch(
  () => store.importTimestamp,
  (newTimestamp) => {
    if (newTimestamp > 0) {
      forceRefreshPreview(store.currentTime)
    }
  }
)

watch(
  () => store.timelineDragPreview,
  (next, prev) => {
    if (isSnapshotRender.value) return
    if (!next && prev) {
      indexDirty = true
      cancelPendingRender()
      renderPreviewNow(store.currentTime, false)
      return
    }
    cancelPendingRender()
    renderPreviewNow(store.currentTime, false)
  }
)

watch(selectionVisibilityMode, () => {
  if (isSnapshotRender.value) return
  cancelPendingRender()
  renderPreviewNow(store.currentTime, false)
})

watch(
  () => store.trackSettingsRevision,
  () => {
    if (isSnapshotRender.value) return
    cancelPendingRender()
    renderPreviewNow(store.currentTime, false)
  }
)

watch(
  () => store.selectedIds.join('\0'),
  () => {
    if (isSnapshotRender.value || !selectionVisibilityMode.value) {
      return
    }
    cancelPendingRender()
    renderPreviewNow(store.currentTime, false)
  }
)

watch(
  [() => store.screenWidth, () => store.screenHeight, () => store.screenScale, () => store.screenRecordingMode],
  () => {
    if (isSnapshotRender.value) return
    viewportDirty = true
    schedulePreviewRender()
  }
)

watch(
  glCanvasRef,
  (canvas) => {
    if (!isMounted) return
    if (canvas && shouldMountWebglCanvas.value) {
      initWebglRenderer(canvas)
    } else {
      detachWebglCanvas()
    }
    if (!isSnapshotRender.value) {
      cancelPendingRender()
      renderPreviewNow(store.currentTime, false)
    }
  }
)

watch(
  () => store.previewRenderer,
  (mode) => {
    if (!isMounted || isSnapshotRender.value) return
    if (mode === 'dom') {
      detachWebglCanvas()
      cancelPendingRender()
      renderPreviewNow(store.currentTime, false)
      return
    }
    void nextTick(() => {
      if (!isMounted || isSnapshotRender.value) return
      if (glCanvasRef.value && !glRenderer) {
        initWebglRenderer(glCanvasRef.value)
      }
      cancelPendingRender()
      renderPreviewNow(store.currentTime, false)
    })
  }
)

onMounted(() => {
  isMounted = true
  window.addEventListener(TOOLBAR_MEASURE_EVENT, handleToolbarMeasure as EventListener)
  window.addEventListener(DANMAKU_VISIBILITY_EVENT, handleDanmakuVisibilityRequest as EventListener)
  window.addEventListener('keydown', handleTabKeyPress)
  window.addEventListener('danmaku-update-buffer', handleUpdateBufferRequest as EventListener)
  window.addEventListener('resize', handleViewportResize)
  document.fonts?.addEventListener?.('loadingdone', handleFontsLoaded)
  document.fonts?.ready?.then(() => {
    handleFontsLoaded()
  }).catch(() => undefined)

  if (shouldMountWebglCanvas.value) {
    initWebglRenderer(glCanvasRef.value)
  }

  unsubscribePlaybackTick = subscribePlaybackTick((timeMs, isSeek) => {
    if (isSnapshotRender.value) return
    cancelPendingRender()
    renderPreviewNow(timeMs, !isSeek && store.playing)
  })

  if (!isSnapshotRender.value) {
    renderPreviewNow(store.currentTime, false)
  }
})

onBeforeUnmount(() => {
  isMounted = false
  cancelPendingRender()
  unsubscribePlaybackTick?.()
  unsubscribePlaybackTick = null

  detachWebglCanvas()

  clearFallbackNodes()
  fallbackNodePool.length = 0
  ghostElements.clear()

  window.removeEventListener(TOOLBAR_MEASURE_EVENT, handleToolbarMeasure as EventListener)
  window.removeEventListener(DANMAKU_VISIBILITY_EVENT, handleDanmakuVisibilityRequest as EventListener)
  window.removeEventListener('keydown', handleTabKeyPress)
  window.removeEventListener('danmaku-update-buffer', handleUpdateBufferRequest as EventListener)
  window.removeEventListener('resize', handleViewportResize)
  document.fonts?.removeEventListener?.('loadingdone', handleFontsLoaded)
})
</script>

<style scoped>
.layer {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  perspective: 500px;
}

.webglLayer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  pointer-events: none;
}

.domFallbackLayer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: visible;
  perspective: 500px;
}

.ghostLayer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  perspective: 500px;
  visibility: hidden;
  overflow: visible;
}

.danmaku {
  position: absolute;
  white-space: nowrap;
  transform-style: preserve-3d;
  transform-origin: 0% 0%;
}

.danmaku-content {
  word-break: break-word;
  white-space: pre;
}
</style>
