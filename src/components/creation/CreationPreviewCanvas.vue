<template>
  <div class="creation-preview-canvas" :class="{ expanded }">
    <div class="preview-stage-bar">
      <div class="bar-left">
        <div class="mini-seg">
          <button
            type="button"
            class="mini-seg-btn"
            :class="{ active: viewMode === 'timeline' }"
            title="按真实时间轴播放所有弹幕动画"
            @click="viewMode = 'timeline'"
          >
            时间轴
          </button>
          <button
            type="button"
            class="mini-seg-btn"
            :class="{ active: viewMode === 'all' }"
            title="同时静态展示所有预备弹幕的空间排布（忽略开始时间错位）"
            @click="viewMode = 'all'"
          >
            全览
          </button>
        </div>

        <label class="bar-check" title="绘制每条移动弹幕的起点到终点轨迹向量">
          <input v-model="showTrajectories" type="checkbox" />
          <span>轨迹</span>
        </label>

        <label
          v-if="existingDanmakus && existingDanmakus.length > 0"
          class="bar-check"
          title="半透明叠加当前工程中该时刻已有的弹幕作为参考"
        >
          <input v-model="showProjectBg" type="checkbox" />
          <span>工程背景</span>
        </label>
      </div>

      <div class="bar-right">
        <span class="renderer-tag" :title="`跟随设置中的实时预览渲染引擎 (${activeRendererMode === 'webgl' ? 'WebGL2' : '浏览器 DOM'})`">
          {{ activeRendererMode === 'webgl' ? 'WebGL2' : 'DOM' }}
        </span>
        <span class="visible-pill">
          可见 <strong>{{ visibleCount }}</strong> / {{ normalizedItems.length }}
        </span>
        <button
          type="button"
          class="bar-btn"
          :title="expanded ? '收起预览高度' : '放大预览窗口'"
          @click="$emit('toggle-expand')"
        >
          {{ expanded ? '收起' : '放大' }}
        </button>
      </div>
    </div>

    <div ref="holderRef" class="canvas-holder">
      <div v-if="screenBox.drawW > 0 && screenBox.drawH > 0" class="virtual-screen-box" :style="screenBoxStyle">
        <DanmakuPreviewSurface
          ref="surfaceRef"
          :danmakus="surfaceForegroundDanmakus"
          :background-danmakus="surfaceBackgroundDanmakus"
          :background-opacity="0.35"
          :background-time-ms="currentTimeMs"
          :time-ms="surfaceTimeMs"
          :screen-width="safeScreenWidth"
          :screen-height="safeScreenHeight"
          :display-scale="screenBox.scale"
          :active="Boolean(active)"
          :is-layer-visible="isProjectLayerVisible"
          @visible-count="visibleCount = $event"
          @renderer-mode="activeRendererMode = $event"
        />
      </div>

      <canvas ref="overlayCanvasRef" class="overlay-canvas" />

      <div v-if="normalizedItems.length === 0" class="canvas-empty">
        暂无可预览的弹幕数据
      </div>
    </div>

    <div v-if="viewMode === 'timeline'" class="scrubber-row">
      <button
        type="button"
        class="play-btn"
        :class="{ playing: isPlaying }"
        :disabled="normalizedItems.length === 0"
        @click="togglePlay"
      >
        {{ isPlaying ? '⏸' : '▶' }}
      </button>
      <input
        v-model.number="progress"
        type="range"
        min="0"
        max="1"
        step="0.001"
        class="scrub-range"
        :disabled="normalizedItems.length === 0"
        aria-label="预备弹幕预览进度"
      />
      <span class="time-readout">{{ currentTimeMs }} / {{ timeBounds.endMs }} ms</span>
      <label class="bar-check compact">
        <input v-model="loopPlay" type="checkbox" />
        <span>循环</span>
      </label>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import type { DanmakuItem } from '@/core/danmaku/danmaku'
import { useEditorStore } from '@/store/editor'
import { getSelectionTimeBounds } from '@/utils/animation/animationBaker'
import type { DanmakuDraft } from '@/utils/creation/danmakuGenerator'
import { normalizeColor } from '@/utils/common/validation'
import DanmakuPreviewSurface from '../player/DanmakuPreviewSurface.vue'

const props = withDefaults(
  defineProps<{
    drafts: readonly DanmakuDraft[]
    screenWidth: number
    screenHeight: number
    existingDanmakus?: readonly DanmakuItem[]
    expanded?: boolean
    active?: boolean
  }>(),
  {
    existingDanmakus: () => [],
    expanded: false,
    active: true,
  }
)

defineEmits<{
  'toggle-expand': []
}>()

const store = useEditorStore()

const holderRef = ref<HTMLDivElement | null>(null)
const overlayCanvasRef = ref<HTMLCanvasElement | null>(null)
const surfaceRef = ref<InstanceType<typeof DanmakuPreviewSurface> | null>(null)

const viewMode = ref<'timeline' | 'all'>('timeline')
const showTrajectories = ref(false)
const showProjectBg = ref(false)
const progress = ref(0)
const isPlaying = ref(false)
const loopPlay = ref(true)
const visibleCount = ref(0)
const activeRendererMode = ref<'webgl' | 'dom'>(store.previewRenderer)

const holderSize = reactive({ width: 0, height: 0 })

let rafId: number | null = null
let lastPerf = 0
let resizeObserver: ResizeObserver | null = null

const safeScreenWidth = computed(() =>
  Math.max(10, Math.round(Number.isFinite(props.screenWidth) ? props.screenWidth : 800))
)
const safeScreenHeight = computed(() =>
  Math.max(10, Math.round(Number.isFinite(props.screenHeight) ? props.screenHeight : 450))
)

const screenBox = computed(() => {
  const pad = 10
  const w = holderSize.width
  const h = holderSize.height
  if (w <= 0 || h <= 0) {
    return { x: 0, y: 0, drawW: 0, drawH: 0, scale: 1 }
  }
  const availW = Math.max(20, w - pad * 2)
  const availH = Math.max(20, h - pad * 2)
  const scale = Math.min(availW / safeScreenWidth.value, availH / safeScreenHeight.value)
  const drawW = safeScreenWidth.value * scale
  const drawH = safeScreenHeight.value * scale
  return {
    x: (w - drawW) * 0.5,
    y: (h - drawH) * 0.5,
    drawW,
    drawH,
    scale,
  }
})

const screenBoxStyle = computed(() => ({
  left: `${screenBox.value.x}px`,
  top: `${screenBox.value.y}px`,
  width: `${screenBox.value.drawW}px`,
  height: `${screenBox.value.drawH}px`,
}))

const normalizedItems = computed<DanmakuItem[]>(() => {
  const list: DanmakuItem[] = []
  for (let i = 0; i < props.drafts.length; i += 1) {
    const d = props.drafts[i]
    if (!d) continue
    const duration = Number(d.animation?.duration)
    if (!Number.isFinite(duration) || duration <= 0) continue
    list.push({
      id: d.id ?? `draft-${i}`,
      layer: Number.isFinite(Number(d.layer)) ? Math.max(0, Math.round(Number(d.layer))) : 0,
      startTime: Number.isFinite(Number(d.startTime)) ? Math.max(0, Math.round(Number(d.startTime))) : 0,
      content: {
        text: String(d.content?.text ?? ''),
        font: String(d.content?.font ?? 'Microsoft YaHei'),
        size: Number.isFinite(Number(d.content?.size))
          ? Math.max(10, Math.min(127, Math.round(Number(d.content.size))))
          : 36,
        color: normalizeColor(String(d.content?.color ?? '#FFFFFF')) || '#FFFFFF',
        stroke: Boolean(d.content?.stroke),
      },
      transform: {
        start: {
          x: Number.isFinite(Number(d.transform?.start?.x)) ? Number(d.transform.start.x) : 0,
          y: Number.isFinite(Number(d.transform?.start?.y)) ? Number(d.transform.start.y) : 0,
        },
        end: {
          x: Number.isFinite(Number(d.transform?.end?.x))
            ? Number(d.transform.end.x)
            : Number(d.transform?.start?.x ?? 0),
          y: Number.isFinite(Number(d.transform?.end?.y))
            ? Number(d.transform.end.y)
            : Number(d.transform?.start?.y ?? 0),
        },
        zRotate: Number.isFinite(Number(d.transform?.zRotate)) ? Number(d.transform.zRotate) : 0,
        yRotate: Number.isFinite(Number(d.transform?.yRotate)) ? Number(d.transform.yRotate) : 0,
      },
      opacity: {
        from: Number.isFinite(Number(d.opacity?.from)) ? Math.max(0, Math.min(1, Number(d.opacity.from))) : 1,
        to: Number.isFinite(Number(d.opacity?.to)) ? Math.max(0, Math.min(1, Number(d.opacity.to))) : 1,
      },
      animation: {
        duration: Math.max(1, Math.round(duration)),
        moveDuration: Number.isFinite(Number(d.animation?.moveDuration))
          ? Math.max(0, Math.round(Number(d.animation.moveDuration)))
          : 0,
        delay: Number.isFinite(Number(d.animation?.delay)) ? Math.max(0, Math.round(Number(d.animation.delay))) : 0,
        easing: d.animation?.easing === 'speeddown' ? 'speeddown' : 'speedup',
      },
    })
  }
  return list
})

const staticOverviewItems = computed<DanmakuItem[]>(() => {
  if (viewMode.value !== 'all') return []
  return normalizedItems.value.map((item) => {
    const visibleOp = item.opacity.from > 0.02 ? item.opacity.from : Math.max(0.25, item.opacity.to * 0.85)
    return {
      ...item,
      startTime: 0,
      transform: {
        ...item.transform,
        end: { ...item.transform.start },
      },
      opacity: { from: visibleOp, to: visibleOp },
      animation: {
        duration: 1000,
        moveDuration: 0,
        delay: 0,
        easing: 'speedup',
      },
    }
  })
})

const surfaceForegroundDanmakus = computed<readonly DanmakuItem[]>(() =>
  viewMode.value === 'all' ? staticOverviewItems.value : normalizedItems.value
)

const surfaceBackgroundDanmakus = computed<readonly DanmakuItem[]>(() => {
  void store.danmakusRevision
  void store.trackSettingsRevision
  return showProjectBg.value && props.existingDanmakus ? [...props.existingDanmakus] : []
})

const timeBounds = computed(() => getSelectionTimeBounds(normalizedItems.value))

const currentTimeMs = computed(() => {
  const { startMs, endMs } = timeBounds.value
  return Math.round(startMs + progress.value * Math.max(1, endMs - startMs))
})

const surfaceTimeMs = computed(() => (viewMode.value === 'all' ? 0 : currentTimeMs.value))

function isProjectLayerVisible(layer: number): boolean {
  return store.isLayerVisible(layer)
}

function stopPlay() {
  isPlaying.value = false
  if (rafId !== null) {
    cancelAnimationFrame(rafId)
    rafId = null
  }
}

function togglePlay() {
  if (isPlaying.value) {
    stopPlay()
    return
  }
  if (normalizedItems.value.length === 0) return
  if (viewMode.value !== 'timeline') {
    viewMode.value = 'timeline'
  }
  if (progress.value >= 0.999) {
    progress.value = 0
  }
  isPlaying.value = true
  lastPerf = performance.now()
  const tick = (now: number) => {
    if (!isPlaying.value) {
      rafId = null
      return
    }
    const dt = Math.max(0, Math.min(100, now - lastPerf))
    lastPerf = now
    const span = Math.max(200, timeBounds.value.endMs - timeBounds.value.startMs)
    let next = progress.value + dt / span
    if (next >= 1) {
      if (loopPlay.value) {
        next = next % 1
      } else {
        progress.value = 1
        stopPlay()
        return
      }
    }
    progress.value = next
    rafId = requestAnimationFrame(tick)
  }
  rafId = requestAnimationFrame(tick)
}

function measureHolder() {
  const el = holderRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  if (rect.width > 0 && rect.height > 0) {
    holderSize.width = rect.width
    holderSize.height = rect.height
  }
}

function drawOverlay() {
  const canvas = overlayCanvasRef.value
  if (!canvas) return
  const w = holderSize.width
  const h = holderSize.height
  if (w <= 0 || h <= 0) return

  const dpr = Math.max(1, window.devicePixelRatio || 1)
  const targetW = Math.round(w * dpr)
  const targetH = Math.round(h * dpr)
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW
    canvas.height = targetH
  }

  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.save()
  ctx.scale(dpr, dpr)
  ctx.clearRect(0, 0, w, h)

  const { x: sx, y: sy, drawW, drawH, scale } = screenBox.value
  if (drawW <= 0 || drawH <= 0) {
    ctx.restore()
    return
  }

  // Subtle 4x4 reference grid
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)'
  ctx.lineWidth = 1
  for (let i = 1; i < 4; i += 1) {
    const gx = sx + (drawW * i) / 4
    const gy = sy + (drawH * i) / 4
    ctx.beginPath()
    ctx.moveTo(gx, sy)
    ctx.lineTo(gx, sy + drawH)
    ctx.moveTo(sx, gy)
    ctx.lineTo(sx + drawW, gy)
    ctx.stroke()
  }

  // Virtual screen frame border
  ctx.strokeStyle = '#363942'
  ctx.lineWidth = 1.2
  ctx.strokeRect(sx, sy, drawW, drawH)

  // Optional trajectory overlay
  if (showTrajectories.value && normalizedItems.value.length > 0) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(sx, sy, drawW, drawH)
    ctx.clip()

    const items = normalizedItems.value
    const step = items.length > 800 ? Math.ceil(items.length / 800) : 1
    for (let i = 0; i < items.length; i += step) {
      const item = items[i]
      const x0 = sx + item.transform.start.x * scale
      const y0 = sy + item.transform.start.y * scale
      const x1 = sx + item.transform.end.x * scale
      const y1 = sy + item.transform.end.y * scale
      if (Math.hypot(x1 - x0, y1 - y0) > 1) {
        ctx.strokeStyle = item.content.color
        ctx.globalAlpha = 0.42
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(x0, y0)
        ctx.lineTo(x1, y1)
        ctx.stroke()
      }
      ctx.fillStyle = item.content.color
      ctx.globalAlpha = 0.72
      ctx.beginPath()
      ctx.arc(x0, y0, 2, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  // Resolution badge
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)'
  ctx.font = '10px Consolas, monospace'
  ctx.textAlign = 'right'
  ctx.textBaseline = 'top'
  ctx.fillText(`${safeScreenWidth.value}×${safeScreenHeight.value}`, sx + drawW - 6, sy + 4)

  ctx.restore()
}

watch(
  [normalizedItems, showTrajectories, screenBox],
  async () => {
    if (normalizedItems.value.length === 0) {
      stopPlay()
      visibleCount.value = 0
    }
    await nextTick()
    drawOverlay()
  }
)

watch(
  () => props.expanded,
  async () => {
    await nextTick()
    measureHolder()
    drawOverlay()
  }
)

watch(
  () => props.active,
  async (isActive) => {
    if (!isActive) {
      stopPlay()
      return
    }
    await nextTick()
    measureHolder()
    drawOverlay()
    surfaceRef.value?.renderNow()
  }
)

onMounted(() => {
  measureHolder()
  const el = holderRef.value
  if (el && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      measureHolder()
      drawOverlay()
    })
    resizeObserver.observe(el)
  }
  nextTick(() => {
    measureHolder()
    drawOverlay()
  })
})

onBeforeUnmount(() => {
  stopPlay()
  resizeObserver?.disconnect()
  resizeObserver = null
})

defineExpose({
  togglePlay,
  stopPlay,
  redraw: () => {
    drawOverlay()
    surfaceRef.value?.renderNow()
  },
})
</script>

<style scoped>
.creation-preview-canvas {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  border: 1px solid #35363c;
  border-radius: 4px;
  background: #16161a;
  overflow: hidden;
}

.preview-stage-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 8px;
  border-bottom: 1px solid #2b2c32;
  background: #1d1e22;
  flex-wrap: wrap;
}

.bar-left,
.bar-right {
  display: flex;
  align-items: center;
  gap: 8px;
}

.mini-seg {
  display: inline-flex;
  border: 1px solid #393b44;
  border-radius: 3px;
  overflow: hidden;
  background: #16171b;
}

.mini-seg-btn {
  border: none;
  background: transparent;
  color: #aeb4be;
  font-size: 11px;
  padding: 2px 7px;
  cursor: pointer;
}

.mini-seg-btn:hover {
  color: #fff;
}

.mini-seg-btn.active {
  background: #2f4f63;
  color: #fff;
}

.bar-check {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: #bfc5cf;
  cursor: pointer;
}

.bar-check.compact {
  font-size: 10.5px;
}

.bar-check input {
  accent-color: #4ec9b0;
  cursor: pointer;
}

.renderer-tag {
  font-family: Consolas, monospace;
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 3px;
  border: 1px solid #384e58;
  background: #1a2a30;
  color: #7de6d2;
}

.visible-pill {
  font-size: 11px;
  color: #9ba5b4;
  font-family: Consolas, monospace;
}

.visible-pill strong {
  color: #7de6d2;
}

.bar-btn {
  padding: 2px 7px;
  border: 1px solid #3f414b;
  border-radius: 3px;
  background: #2a2b31;
  color: #d6dae0;
  font-size: 11px;
  cursor: pointer;
}

.bar-btn:hover {
  background: #363842;
  color: #fff;
}

.canvas-holder {
  flex: 1;
  min-height: 110px;
  position: relative;
  background: #151518;
  overflow: hidden;
}

.virtual-screen-box {
  position: absolute;
  overflow: hidden;
  background: #000;
}

.overlay-canvas {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.canvas-empty {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  color: #828996;
  pointer-events: none;
}

.scrubber-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  border-top: 1px solid #2b2c32;
  background: #1b1c20;
}

.play-btn {
  width: 26px;
  height: 22px;
  border: 1px solid #41434d;
  border-radius: 3px;
  background: #2b2d33;
  color: #e4e4e4;
  font-size: 11px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.play-btn.playing {
  border-color: #4ec9b0;
  background: #1c443e;
  color: #8ef0dc;
}

.play-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.scrub-range {
  flex: 1;
  accent-color: #4ec9b0;
  cursor: pointer;
}

.time-readout {
  font-family: Consolas, monospace;
  font-size: 10.5px;
  color: #a6b0be;
  min-width: 112px;
  text-align: right;
}
</style>
