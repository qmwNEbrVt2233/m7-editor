<template>
  <canvas
    v-show="store.showWaveform"
    ref="waveformCanvasRef"
    class="waveform-layer"
  />
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useEditorStore } from '@/store/editor'
import { useNoticeStore } from '@/store/notice'
import { normalizeColor } from '@/utils/common/validation'
import {
  DEFAULT_WAVEFORM_COLOR,
  buildWaveformPeakPyramidAsync,
  sampleWaveformColumnPeaks,
  type WaveformPeakPyramid
} from '@/core/timeline/timelineRhythm'

const WAVEFORM_DECODE_SAMPLE_RATE = 22050

const props = defineProps<{
  scale: number
  offset: number
  containerWidth: number
}>()

const store = useEditorStore()
const notice = useNoticeStore()

const waveformCanvasRef = ref<HTMLCanvasElement | null>(null)
const canvasCssHeight = ref(160)

const canvasCssWidth = computed(() => {
  const width = Number(props.containerWidth)
  return Number.isFinite(width) && width > 0 ? Math.floor(width) : 0
})

let loadAbortController: AbortController | null = null
let loadGeneration = 0
let renderRafId: number | null = null
let resizeObserver: ResizeObserver | null = null
let cachedMediaUrl = ''
let cachedPyramid: WaveformPeakPyramid | null = null

function parseRgb(hexColor: string): [number, number, number] {
  const normalized = normalizeColor(hexColor) ?? DEFAULT_WAVEFORM_COLOR
  return [
    parseInt(normalized.slice(1, 3), 16),
    parseInt(normalized.slice(3, 5), 16),
    parseInt(normalized.slice(5, 7), 16)
  ]
}

function cancelScheduledRender() {
  if (renderRafId !== null) {
    cancelAnimationFrame(renderRafId)
    renderRafId = null
  }
}

function abortAudioLoad() {
  if (loadAbortController) {
    loadAbortController.abort()
    loadAbortController = null
  }
}

function clearCanvas() {
  const canvas = waveformCanvasRef.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, canvas.width, canvas.height)
}

function invalidatePyramidCache() {
  loadGeneration += 1
  cachedMediaUrl = ''
  cachedPyramid = null
  cancelScheduledRender()
  clearCanvas()
}

async function decodeAudioBuffer(arrayBuffer: ArrayBuffer): Promise<AudioBuffer> {
  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
      .webkitOfflineAudioContext

  if (OfflineCtx) {
    let offlineCtx: OfflineAudioContext | null = null
    try {
      offlineCtx = new OfflineCtx(1, 1, WAVEFORM_DECODE_SAMPLE_RATE)
    } catch {
      offlineCtx = null
    }
    if (offlineCtx) {
      return await offlineCtx.decodeAudioData(arrayBuffer)
    }
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtx) {
    throw new Error('当前环境不支持 Web Audio API')
  }

  let audioCtx: AudioContext
  try {
    audioCtx = new AudioCtx({ sampleRate: WAVEFORM_DECODE_SAMPLE_RATE })
  } catch {
    audioCtx = new AudioCtx()
  }

  try {
    return await audioCtx.decodeAudioData(arrayBuffer)
  } finally {
    await audioCtx.close().catch(() => {})
  }
}

async function loadWaveformForCurrentMedia() {
  abortAudioLoad()

  if (!store.showWaveform) {
    cancelScheduledRender()
    clearCanvas()
    return
  }

  const mediaUrl = store.mediaUrl
  if (!mediaUrl) {
    invalidatePyramidCache()
    return
  }

  if (cachedPyramid && cachedMediaUrl === mediaUrl) {
    scheduleRender()
    return
  }

  loadGeneration += 1
  const generation = loadGeneration
  cachedMediaUrl = mediaUrl
  cachedPyramid = null
  clearCanvas()

  const controller = new AbortController()
  loadAbortController = controller

  try {
    const response = await fetch(mediaUrl, { signal: controller.signal })
    if (!response.ok) {
      throw new Error(`加载媒体失败: ${response.status} ${response.statusText}`)
    }

    const arrayBuffer = await response.arrayBuffer()
    if (controller.signal.aborted || generation !== loadGeneration || !store.showWaveform) {
      return
    }

    const decodedBuffer = await decodeAudioBuffer(arrayBuffer)
    if (controller.signal.aborted || generation !== loadGeneration || !store.showWaveform) {
      return
    }

    if (
      decodedBuffer.numberOfChannels <= 0 ||
      decodedBuffer.length <= 0 ||
      !Number.isFinite(decodedBuffer.sampleRate) ||
      decodedBuffer.sampleRate <= 0
    ) {
      return
    }

    const channelCount = Math.min(2, decodedBuffer.numberOfChannels)
    const channels: Float32Array[] = []
    for (let c = 0; c < channelCount; c += 1) {
      const channelData = new Float32Array(decodedBuffer.length)
      decodedBuffer.copyFromChannel(channelData, c)
      channels.push(channelData)
    }

    const pyramid = await buildWaveformPeakPyramidAsync(
      channels,
      decodedBuffer.sampleRate,
      controller.signal
    )

    if (controller.signal.aborted || generation !== loadGeneration || !store.showWaveform) {
      return
    }

    if (!pyramid) {
      clearCanvas()
      return
    }

    cachedMediaUrl = mediaUrl
    cachedPyramid = pyramid
    notice.log(
      `[波形] 已生成 ${pyramid.levels.length} 级音频波形金字塔，时长: ${Math.round(pyramid.durationMs)}ms`,
      'info'
    )
    scheduleRender()
  } catch (error) {
    if (controller.signal.aborted || generation !== loadGeneration) {
      return
    }
    notice.log('[波形] 音频解码失败或媒体无音轨，无法显示音频波形', 'warn', error)
    cachedMediaUrl = ''
    cachedPyramid = null
    clearCanvas()
  } finally {
    if (loadAbortController === controller) {
      loadAbortController = null
    }
  }
}

function renderWaveform() {
  const canvas = waveformCanvasRef.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const width = canvasCssWidth.value
  const height = Math.max(0, Math.floor(canvasCssHeight.value))
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const backingWidth = Math.max(0, Math.floor(width * dpr))
  const backingHeight = Math.max(0, Math.floor(height * dpr))

  if (canvas.width !== backingWidth || canvas.height !== backingHeight) {
    canvas.width = backingWidth
    canvas.height = backingHeight
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)

  const renderScale = props.scale
  const pyramid = cachedPyramid
  if (
    !store.showWaveform ||
    !pyramid ||
    pyramid.durationMs <= 0 ||
    width <= 0 ||
    height <= 0 ||
    !Number.isFinite(renderScale) ||
    renderScale <= 0
  ) {
    return
  }

  const viewStartMs = Math.max(0, Number.isFinite(props.offset) ? props.offset : 0)
  const viewEndMs = viewStartMs + width / renderScale
  if (viewStartMs >= pyramid.durationMs || viewEndMs <= viewStartMs) {
    return
  }

  const { mins, maxs, hasData } = sampleWaveformColumnPeaks(pyramid, viewStartMs, viewEndMs, width)
  const [r, g, b] = parseRgb(store.waveformColor)
  const midY = height * 0.5
  const amplitude = Math.max(4, height * 0.44)

  // Find contiguous valid range [firstCol, lastCol]
  let firstCol = -1
  let lastCol = -1
  for (let x = 0; x < width; x += 1) {
    if (hasData[x]) {
      if (firstCol === -1) firstCol = x
      lastCol = x
    }
  }
  if (firstCol === -1 || lastCol < firstCol) {
    return
  }

  // Center baseline
  ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.22)`
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(firstCol, Math.round(midY) + 0.5)
  ctx.lineTo(lastCol + 1, Math.round(midY) + 0.5)
  ctx.stroke()

  // Filled min/max envelope polygon
  ctx.beginPath()
  for (let x = firstCol; x <= lastCol; x += 1) {
    const topY = midY - Math.max(0, maxs[x]) * amplitude
    if (x === firstCol) {
      ctx.moveTo(x + 0.5, topY)
    } else {
      ctx.lineTo(x + 0.5, topY)
    }
  }
  for (let x = lastCol; x >= firstCol; x -= 1) {
    const bottomY = midY - Math.min(0, mins[x]) * amplitude
    const topY = midY - Math.max(0, maxs[x]) * amplitude
    const safeBottomY = bottomY - topY < 1 ? topY + 1 : bottomY
    ctx.lineTo(x + 0.5, safeBottomY)
  }
  ctx.closePath()
  ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.34)`
  ctx.fill()

  // Crisp upper & lower contour strokes
  ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.8)`
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let x = firstCol; x <= lastCol; x += 1) {
    const topY = midY - Math.max(0, maxs[x]) * amplitude
    if (x === firstCol) ctx.moveTo(x + 0.5, topY)
    else ctx.lineTo(x + 0.5, topY)
  }
  ctx.stroke()

  ctx.beginPath()
  for (let x = firstCol; x <= lastCol; x += 1) {
    const bottomY = midY - Math.min(0, mins[x]) * amplitude
    if (x === firstCol) ctx.moveTo(x + 0.5, bottomY)
    else ctx.lineTo(x + 0.5, bottomY)
  }
  ctx.stroke()
}

function scheduleRender() {
  if (renderRafId !== null) {
    return
  }
  renderRafId = requestAnimationFrame(() => {
    renderRafId = null
    renderWaveform()
  })
}

function syncCanvasHeight() {
  const el = waveformCanvasRef.value
  if (!el) return
  const nextHeight = el.clientHeight
  if (nextHeight > 0 && nextHeight !== canvasCssHeight.value) {
    canvasCssHeight.value = nextHeight
  }
}

watch(
  [() => props.scale, () => props.offset, canvasCssWidth, canvasCssHeight, () => store.waveformColor],
  () => {
    if (store.showWaveform && cachedPyramid) {
      scheduleRender()
    }
  }
)

watch(
  () => store.showWaveform,
  async (show) => {
    if (show) {
      await nextTick()
      syncCanvasHeight()
      void loadWaveformForCurrentMedia()
    } else {
      abortAudioLoad()
      cancelScheduledRender()
      clearCanvas()
    }
  }
)

watch(
  () => store.mediaUrl,
  () => {
    abortAudioLoad()
    invalidatePyramidCache()
    if (store.showWaveform && store.mediaUrl) {
      void loadWaveformForCurrentMedia()
    }
  }
)

onMounted(() => {
  syncCanvasHeight()
  if (waveformCanvasRef.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      syncCanvasHeight()
      if (store.showWaveform && cachedPyramid) {
        scheduleRender()
      }
    })
    resizeObserver.observe(waveformCanvasRef.value)
  }
  if (store.showWaveform && store.mediaUrl) {
    void loadWaveformForCurrentMedia()
  }
})

onUnmounted(() => {
  abortAudioLoad()
  invalidatePyramidCache()
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = null
  }
})
</script>

<style scoped>
.waveform-layer {
  position: absolute;
  top: var(--timeline-ruler-height, 26px);
  left: 0;
  width: 100%;
  height: calc(100% - var(--timeline-ruler-height, 26px));
  pointer-events: none;
  z-index: 1;
}
</style>
