<template>
  <div v-if="visible" class="video-export-dialog no-select">
    <section ref="dialogRoot" class="dialog-card" :style="dialogPositionStyle">
      <header class="dialog-header" @pointerdown="startDialogDrag">
        <strong>导出视频</strong>
        <button class="icon-button" :aria-label="busy ? '隐藏导出进度' : '关闭'" @pointerdown.stop @click="close">✕</button>
      </header>

      <div class="dialog-body have-scrollbar">
        <label>
          <span>开始时间 (ms)</span>
          <input v-model.number="startMs" type="number" min="0" :max="endMs" :disabled="busy || starting" />
        </label>
        <label>
          <span>结束时间 (ms)</span>
          <input v-model.number="endMs" type="number" min="1" :disabled="busy || starting" />
        </label>
        <label>
          <span>宽度</span>
          <input v-model.number="width" type="number" min="16" max="7680" step="2" :disabled="busy || starting" @change="syncHeightToWidth" />
        </label>
        <label>
          <span>高度</span>
          <input v-model.number="height" type="number" min="16" max="4320" step="2" :disabled="busy || starting" @change="syncWidthToHeight" />
        </label>
        <label>
          <span>帧率</span>
          <select v-model.number="fps" :disabled="busy || starting">
            <option :value="24">24 fps</option>
            <option :value="30">30 fps</option>
            <option :value="60">60 fps</option>
            <option :value="120">120 fps</option>
          </select>
        </label>
        <label>
          <span>画质</span>
          <select v-model="quality" :disabled="busy || starting">
            <option value="low">低质量（快速预览）</option>
            <option value="high">高质量</option>
            <option value="very-high">极高质量（速度更慢、文件更大）</option>
            <option value="near-lossless">近无损（速度很慢、文件极大）</option>
          </select>
        </label>
        <label>
          <span>封装格式</span>
          <select :value="effectiveContainer" :disabled="busy || starting" @change="onContainerChange">
            <option v-for="item in containerOptions" :key="item.id" :value="item.id">
              {{ item.label }}
            </option>
          </select>
        </label>
        <label>
          <span>编码格式</span>
          <select :value="effectiveCodec" :disabled="busy || starting" @change="onCodecChange">
            <option
              v-for="item in availableCodecOptions"
              :key="item.id"
              :value="item.id"
              :disabled="!nativeRuntime && !item.webCodecsCapable"
            >
              {{ item.label }}{{ !item.webCodecsCapable ? (nativeRuntime ? '（仅 FFmpeg）' : '（仅桌面端 FFmpeg）') : '' }}
            </option>
          </select>
        </label>
        <label class="full-width-field">
          <span>编码器{{ nativeRuntime ? '' : '（网页版仅支持 WebCodecs）' }}</span>
          <select
            :value="effectiveEncoderMode"
            :disabled="busy || starting || !nativeRuntime"
            @change="onEncoderModeChange"
          >
            <option v-if="nativeRuntime" value="auto">自动（优先 WebCodecs，不支持时回退 FFmpeg）</option>
            <option value="webcodecs">WebCodecs（硬件加速 / 浏览器原生）</option>
            <option v-if="nativeRuntime" value="ffmpeg">FFmpeg（软件编码，CRF 画质稳定一致）</option>
          </select>
        </label>
        <label class="checkbox-field" :class="{ disabled: busy || starting || !canToggleUseWebgl }">
          <input
            type="checkbox"
            :checked="effectiveUseWebgl"
            :disabled="busy || starting || !canToggleUseWebgl"
            @change="onUseWebglChange"
          />
          <span>{{ useWebglCheckboxLabel }}</span>
        </label>
        <p v-if="exportSummaryText" class="output-hint">{{ exportSummaryText }}</p>
        <p class="output-hint">{{ renderModeHint }}</p>
        <p class="output-hint">{{ outputHint }}</p>
        <p v-if="!busy && encoderPrecheckInfo" class="info-hint">{{ encoderPrecheckInfo }}</p>
        <p v-if="!busy && encoderPrecheckHint" class="warning-hint">{{ encoderPrecheckHint }}</p>

        <div v-if="busy" class="progress-section">
          <p class="snapshot-hint">使用导出开始时的弹幕快照；期间继续编辑不会改变当前渲染</p>
          <progress :value="safePercent" max="1"></progress>
          <div class="progress-caption">
            <span>{{ progressText }}</span>
            <span>{{ Math.round(safePercent * 100) }}%</span>
          </div>
          <div class="render-stats">
            <div><span>总渲染时间</span><strong>{{ elapsedTimeText }}</strong></div>
            <div><span>预计剩余时间</span><strong>{{ estimatedFinishText }}</strong></div>
            <div><span>平均每帧</span><strong>{{ averageFrameTimeText }}</strong></div>
          </div>
          <button class="cancel-button" :disabled="canceling" @click="cancelExport">
            {{ canceling ? '正在取消…' : '取消导出' }}
          </button>
        </div>

        <p v-if="displayErrorMessage" class="error-message">{{ displayErrorMessage }}</p>
      </div>

      <footer class="dialog-footer">
        <button class="secondary-button" @click="close">{{ busy ? '隐藏' : '关闭' }}</button>
        <button class="primary-button" :disabled="busy || starting || encoderPrecheckFailedWeb" @click="startExport">
          {{ busy ? '正在导出…' : starting ? '准备中…' : '开始导出' }}
        </button>
      </footer>
    </section>
  </div>
  <div v-if="busy && !visible" class="progress-notice no-select" @click="emit('update:visible', true)">
    <span>{{ progressText + '　预计剩余时间：' + estimatedFinishText }}</span>
    <progress :value="safePercent" max="1"></progress>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  computeVideoExportStats,
  normalizeEvenVideoDimension,
  resolveVideoExportDimensions,
  useEditorStore
} from '@/store/editor'
import { formatDuration } from '@/utils/common/time'
import { checkFfmpegVideoEncoder, isTauriRuntime } from '@/platform/tauriBackend'
import { probeDomSvgForeignObjectSupport } from '@/core/videoExport/domCanvasRenderer'
import {
  EXPORT_CONTAINERS,
  EXPORT_CONTAINER_INFO,
  EXPORT_VIDEO_CODEC_INFO,
  getDefaultCodecForContainer,
  getExportContainerShortLabel,
  getExportVideoCodecLabel,
  getSupportedCodecsForContainer,
  isCodecCompatibleWithContainer,
  isValidExportContainer,
  isValidExportEncoderMode,
  isValidExportQuality,
  isValidExportVideoCodec,
  normalizeVideoCodecForContainer,
  resolveDirectVideoEncodingTarget,
  type ExportContainer,
  type ExportEncoderMode,
  type ExportQuality,
  type ExportVideoCodec
} from '@/core/videoExport/quality'

const props = defineProps<{
  visible: boolean
}>()

const emit = defineEmits<{
  'update:visible': [visible: boolean]
}>()

const store = useEditorStore()
const nativeRuntime = isTauriRuntime()
const busy = computed(() => store.videoExport.status === 'running')
const webDomOffscreenSupported = ref<boolean | null>(nativeRuntime ? true : null)
const canToggleUseWebgl = computed(() => nativeRuntime || webDomOffscreenSupported.value === true)
const useWebglDraft = ref(store.previewRenderer === 'webgl')
const useWebglCheckboxLabel = computed(() => {
  if (nativeRuntime || webDomOffscreenSupported.value === true) {
    return '使用 WebGL 渲染（默认跟随预览渲染引擎）'
  }
  if (webDomOffscreenSupported.value === null) {
    return '使用 WebGL 渲染（正在检测浏览器 DOM 离屏支持…）'
  }
  return '使用 WebGL 渲染（当前浏览器仅支持此模式）'
})
const effectiveUseWebgl = computed(() => (
  busy.value ? store.videoExport.useWebgl : (canToggleUseWebgl.value ? useWebglDraft.value : true)
))
const effectiveContainer = computed<ExportContainer>(() => (
  busy.value ? store.videoExport.container : store.videoExportContainer
))
const effectiveCodec = computed<ExportVideoCodec>(() => {
  if (busy.value) {
    return store.videoExport.codec
  }
  const normalized = normalizeVideoCodecForContainer(effectiveContainer.value, store.videoExportCodec)
  if (!nativeRuntime && !EXPORT_VIDEO_CODEC_INFO[normalized].webCodecsCapable) {
    return getDefaultCodecForContainer(effectiveContainer.value)
  }
  return normalized
})
const effectiveEncoderMode = computed<ExportEncoderMode>(() => (
  busy.value ? store.videoExport.encoderMode : (nativeRuntime ? store.videoExportEncoder : 'webcodecs')
))

const containerOptions = EXPORT_CONTAINERS.map((id) => EXPORT_CONTAINER_INFO[id])
const availableCodecOptions = computed(() =>
  getSupportedCodecsForContainer(effectiveContainer.value).map((id) => EXPORT_VIDEO_CODEC_INFO[id])
)

const dialogRoot = ref<HTMLElement | null>(null)
const dialogPosition = ref<{ left: number; top: number } | null>(null)
const dialogPositionStyle: any = computed(() => dialogPosition.value
  ? {
      left: `${dialogPosition.value.left}px`,
      top: `${dialogPosition.value.top}px`,
      right: 'auto',
      position: 'fixed'
    }
  : {})
const startMs = ref(0)
const endMs = ref(store.mediaDuration)
const fps = ref(60)
const quality = ref<ExportQuality>('very-high')
const width = ref(store.screenWidth)
const height = ref(store.screenHeight)
const errorMessage = ref('')
const starting = ref(false)
const canceling = ref(false)
const lastAcknowledgedFailureJobId = ref<string | null>(null)
const encoderPrecheckInfo = ref('')
const encoderPrecheckHint = ref('')
const encoderPrecheckFailedWeb = ref(false)
const progress = computed(() => store.videoExport.progress)
const elapsedMs = computed(() => store.videoExport.elapsedMs)
const safePercent = computed(() => {
  const value = progress.value.percent
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0
})
const exportStats = computed(() => computeVideoExportStats(progress.value, elapsedMs.value))

const smoothedFrameMs = ref<number | null>(null)
let lastFrameSampleCount = 0
let lastFrameSampleTime = 0
let precheckTimer: ReturnType<typeof setTimeout> | null = null
let precheckSeq = 0
let dragOffset = { x: 0, y: 0 }
let activePointerId: number | null = null

const effectiveAverageFrameMs = computed(() => (
  smoothedFrameMs.value ?? exportStats.value.averageFrameMs
))

const elapsedTimeText = computed(() => formatDuration(
  Number.isFinite(elapsedMs.value) ? Math.max(0, elapsedMs.value) : 0
))
const averageFrameTimeText = computed(() => {
  const averageFrameMs = effectiveAverageFrameMs.value
  if (averageFrameMs === null || !Number.isFinite(averageFrameMs)) return '计算中'
  return averageFrameMs >= 1000
    ? `${(averageFrameMs / 1000).toFixed(2)} 秒/帧`
    : `${Math.round(averageFrameMs)} 毫秒/帧`
})
const estimatedFinishText = computed(() => {
  const { stage, completedFrames, totalFrames } = progress.value
  if (stage === 'preparing' || totalFrames <= 0 || completedFrames <= 0) return '计算中'
  if (stage === 'finalizing') return '封装中'
  if (completedFrames >= totalFrames) return '即将完成'
  const avgMs = effectiveAverageFrameMs.value
  if (avgMs === null || !Number.isFinite(avgMs)) return '计算中'
  const remainingMs = Math.max(0, avgMs * (totalFrames - completedFrames))
  return formatDuration(remainingMs)
})

const liveValidationError = computed(() => {
  if (!nativeRuntime && (typeof Worker === 'undefined' || typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined')) {
    return '当前浏览器不支持 WebCodecs 离线视频编码，请使用最新版 Chrome、Edge 或 Safari。'
  }
  if (!isValidExportContainer(effectiveContainer.value)) {
    return '不支持的视频封装格式。'
  }
  if (!isValidExportVideoCodec(effectiveCodec.value) || !isCodecCompatibleWithContainer(effectiveContainer.value, effectiveCodec.value)) {
    return '当前封装格式不支持所选视频编码。'
  }
  if (!isValidExportEncoderMode(effectiveEncoderMode.value)) {
    return '不支持的编码器选项。'
  }
  if (effectiveCodec.value === 'prores' && effectiveEncoderMode.value === 'webcodecs') {
    return 'Apple ProRes 编码不支持 WebCodecs，请将编码器切换为 FFmpeg 或自动模式。'
  }
  if (nativeRuntime && effectiveEncoderMode.value === 'ffmpeg' && store.mediaUrl && !store.mediaFilePath) {
    return 'FFmpeg 导出需要本地媒体文件路径，请从本地文件重新导入视频后再导出。'
  }
  if (
    !Number.isFinite(startMs.value) ||
    !Number.isFinite(endMs.value) ||
    startMs.value < 0 ||
    endMs.value <= startMs.value
  ) {
    return '请检查导出时间范围（开始时间须 ≥ 0，结束时间须大于开始时间）。'
  }
  if (!Number.isFinite(fps.value) || fps.value <= 0 || fps.value > 120) {
    return '导出帧率必须在 1 到 120 fps 之间。'
  }
  if (!isValidExportQuality(quality.value)) {
    return '不支持的导出画质选项。'
  }
  try {
    resolveVideoExportDimensions(
      store.screenWidth,
      store.screenHeight,
      Number(width.value),
      Number(height.value)
    )
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
  return ''
})

const displayErrorMessage = computed(() => {
  if (errorMessage.value) return errorMessage.value
  if (!busy.value && liveValidationError.value) return liveValidationError.value
  return ''
})

const exportSummaryText = computed(() => {
  if (
    !Number.isFinite(startMs.value) ||
    !Number.isFinite(endMs.value) ||
    endMs.value <= startMs.value ||
    !Number.isFinite(fps.value) ||
    fps.value <= 0
  ) {
    return ''
  }
  const durationMs = endMs.value - startMs.value
  const totalFrames = Math.max(1, Math.ceil((durationMs * fps.value) / 1000))
  return `导出范围：${formatDuration(durationMs)}（共 ${totalFrames.toLocaleString()} 帧，${fps.value} fps）`
})

const renderModeHint = computed(() => {
  if (!nativeRuntime) {
    if (effectiveUseWebgl.value) {
      return '网页版已开启 WebGL：通过 WebGL + WebCodecs 离线渲染（与浏览器 DOM 渲染略有差异），完成后直接写入所选文件或触发浏览器下载'
    }
    return '网页版使用无 WebGL 的浏览器 DOM 离屏图集高速渲染 + WebCodecs 编码（匹配 DOM 排版与 3D 透视），完成后直接写入所选文件或触发浏览器下载'
  }
  if (effectiveUseWebgl.value) {
    if (effectiveEncoderMode.value === 'ffmpeg') {
      return '已开启 WebGL 离屏渲染：通过 WebGL 渲染画面并直接管道送入 FFmpeg 软件编码（与浏览器 DOM 渲染略有差异）'
    }
    return '已开启 WebGL 离屏渲染（与 WebGL2 预览一致；与浏览器 DOM 渲染略有差异）'
  }
  if (effectiveEncoderMode.value === 'ffmpeg') {
    return '使用无 WebGL 的浏览器 DOM 离屏图集高速渲染并管道送入 FFmpeg（匹配 DOM 排版与 3D 透视，不支持环境自动回退独立渲染窗口）'
  }
  return '使用无 WebGL 的浏览器 DOM 离屏图集高速渲染（匹配 DOM 排版与 3D 透视，不支持环境自动回退独立渲染窗口）'
})
const outputHint = computed(() => {
  const containerLabel = getExportContainerShortLabel(effectiveContainer.value)
  const codecLabel = getExportVideoCodecLabel(effectiveCodec.value)
  const codecDesc = EXPORT_VIDEO_CODEC_INFO[effectiveCodec.value].description
  if (store.mediaUrl) {
    const audioNote = effectiveContainer.value === 'webm'
      ? '保留源视频音轨（封装为 Opus / Vorbis）'
      : '保留源视频音轨'
    return `${containerLabel} / ${codecLabel}（${codecDesc}），默认使用工程画布尺寸并${audioNote}；输出宽高跟随工程比例`
  }
  return `${containerLabel} / ${codecLabel}（${codecDesc}），未导入视频时导出弹幕画布且不包含音轨；默认时长取弹幕最晚结束时间`
})
const progressText = computed(() => {
  if (progress.value.detail) return progress.value.detail
  const containerLabel = getExportContainerShortLabel(effectiveContainer.value)
  if (progress.value.stage === 'preparing') return '准备编码器与输出文件'
  if (progress.value.stage === 'finalizing') {
    return store.mediaUrl ? `正在封装 ${containerLabel} 与音轨` : `正在完成无音轨 ${containerLabel}`
  }
  return `${progress.value.completedFrames.toLocaleString()} / ${progress.value.totalFrames.toLocaleString()} 帧`
})

function resetEtaTracking() {
  smoothedFrameMs.value = null
  lastFrameSampleCount = 0
  lastFrameSampleTime = 0
}

watch(
  [() => store.videoExport.activeJobId, () => progress.value.stage, () => progress.value.completedFrames, busy],
  ([_jobId, stage, completedFrames, isBusy], [prevJobId]) => {
    if (!isBusy || stage === 'preparing' || _jobId !== prevJobId) {
      resetEtaTracking()
      return
    }
    if (stage !== 'rendering' || !Number.isFinite(completedFrames) || completedFrames <= 0) {
      return
    }
    const now = performance.now()
    if (lastFrameSampleTime > 0 && lastFrameSampleCount > 0 && completedFrames > lastFrameSampleCount) {
      const instant = (now - lastFrameSampleTime) / (completedFrames - lastFrameSampleCount)
      if (Number.isFinite(instant) && instant >= 0) {
        smoothedFrameMs.value = smoothedFrameMs.value === null
          ? instant
          : smoothedFrameMs.value * 0.75 + instant * 0.25
      }
    }
    lastFrameSampleCount = completedFrames
    lastFrameSampleTime = now
  }
)

watch(busy, (isBusy) => {
  if (!isBusy) {
    canceling.value = false
  }
})

function scheduleEncoderPrecheck() {
  if (precheckTimer !== null) {
    clearTimeout(precheckTimer)
    precheckTimer = null
  }
  const seq = ++precheckSeq
  encoderPrecheckInfo.value = ''
  encoderPrecheckHint.value = ''
  encoderPrecheckFailedWeb.value = false

  if (!props.visible || busy.value || liveValidationError.value) {
    return
  }

  let resolved: { width: number; height: number }
  try {
    resolved = resolveVideoExportDimensions(
      store.screenWidth,
      store.screenHeight,
      Number(width.value),
      Number(height.value)
    )
  } catch {
    return
  }

  const targetFps = fps.value
  const targetQuality = quality.value
  const targetContainer = effectiveContainer.value
  const targetCodec = effectiveCodec.value
  const targetEncoderMode = effectiveEncoderMode.value
  const hasAudio = Boolean(store.mediaUrl)
  const codecLabel = getExportVideoCodecLabel(targetCodec)

  precheckTimer = setTimeout(() => {
    precheckTimer = null
    void (async () => {
      const isStale = () =>
        seq !== precheckSeq || !props.visible || busy.value || Boolean(liveValidationError.value)

      if (!nativeRuntime) {
        const target = await resolveDirectVideoEncodingTarget(
          resolved.width,
          resolved.height,
          targetFps,
          targetQuality,
          targetCodec
        ).catch(() => null)
        if (isStale()) return
        if (!target) {
          encoderPrecheckHint.value = `当前浏览器或设备不支持使用 WebCodecs 导出 ${codecLabel}（${resolved.width}×${resolved.height} @ ${targetFps}fps），请更换编码格式或降低分辨率/帧率。`
          encoderPrecheckFailedWeb.value = true
        }
        return
      }

      if (targetEncoderMode === 'ffmpeg') {
        const check = await checkFfmpegVideoEncoder({
          container: targetContainer,
          codec: targetCodec,
          hasAudio
        }).catch(() => null)
        if (isStale()) return
        if (!check) {
          encoderPrecheckHint.value = '无法检测本机 FFmpeg 编码能力，导出时将再次校验。'
        } else if (!check.available) {
          encoderPrecheckHint.value = check.reason || `当前 FFmpeg 不支持导出 ${codecLabel}。`
        } else if (check.videoEncoder) {
          const audioText = check.audioEncoder ? `，音轨：${check.audioEncoder}` : ''
          encoderPrecheckInfo.value = `将使用 FFmpeg 软件编码器：${check.videoEncoder}${audioText}。`
        }
        return
      }

      const webCodecsTarget = await resolveDirectVideoEncodingTarget(
        resolved.width,
        resolved.height,
        targetFps,
        targetQuality,
        targetCodec
      ).catch(() => null)
      if (isStale()) return

      if (targetEncoderMode === 'webcodecs') {
        if (!webCodecsTarget) {
          encoderPrecheckHint.value = `当前环境不支持使用 WebCodecs 导出 ${codecLabel}（${resolved.width}×${resolved.height} @ ${targetFps}fps），建议将编码器切换为 FFmpeg 或自动模式，或更换编码格式。`
        }
        return
      }

      // Auto mode on desktop
      if (webCodecsTarget) {
        return
      }

      const ffmpegCheck = await checkFfmpegVideoEncoder({
        container: targetContainer,
        codec: targetCodec,
        hasAudio
      }).catch(() => null)
      if (isStale()) return

      if (ffmpegCheck?.available) {
        const encoderName = ffmpegCheck.videoEncoder ? `（${ffmpegCheck.videoEncoder}）` : ''
        encoderPrecheckInfo.value = `当前规格不支持 WebCodecs，自动模式将改用 FFmpeg${encoderName} 导出。`
      } else {
        const detail = ffmpegCheck?.reason || '未检测到可用 FFmpeg 编码器'
        encoderPrecheckHint.value = `当前规格不支持 WebCodecs，且 FFmpeg 不可用：${detail}`
      }
    })()
  }, 180)
}

function clampDialogToViewport() {
  if (!dialogPosition.value || !dialogRoot.value) return
  const bounds = dialogRoot.value.getBoundingClientRect()
  dialogPosition.value = {
    left: Math.min(Math.max(0, dialogPosition.value.left), Math.max(0, window.innerWidth - bounds.width)),
    top: Math.min(Math.max(0, dialogPosition.value.top), Math.max(0, window.innerHeight - bounds.height))
  }
}

function handleKeyDown(event: KeyboardEvent) {
  if (!props.visible || event.key !== 'Escape' || event.isComposing) return
  if (event.target instanceof HTMLSelectElement) return
  event.preventDefault()
  close()
}

watch(() => props.visible, (visible) => {
  if (!visible) {
    stopDialogDrag()
    window.removeEventListener('resize', clampDialogToViewport)
    window.removeEventListener('keydown', handleKeyDown)
    if (precheckTimer !== null) {
      clearTimeout(precheckTimer)
      precheckTimer = null
    }
    encoderPrecheckInfo.value = ''
    encoderPrecheckHint.value = ''
    encoderPrecheckFailedWeb.value = false
    return
  }
  window.addEventListener('resize', clampDialogToViewport)
  window.addEventListener('keydown', handleKeyDown)
  canceling.value = false
  errorMessage.value = ''
  if (!nativeRuntime && webDomOffscreenSupported.value === null) {
    void probeDomSvgForeignObjectSupport({ requireVideoFrame: true })
      .then((supported) => {
        webDomOffscreenSupported.value = supported
      })
      .catch(() => {
        webDomOffscreenSupported.value = false
      })
  }
  if (busy.value) {
    startMs.value = store.videoExport.startMs
    endMs.value = store.videoExport.endMs
    fps.value = store.videoExport.fps
    quality.value = store.videoExport.quality
    width.value = store.videoExport.width
    height.value = store.videoExport.height
    return
  }
  if (
    store.videoExport.status === 'failed' &&
    store.videoExport.activeJobId &&
    store.videoExport.activeJobId !== lastAcknowledgedFailureJobId.value
  ) {
    errorMessage.value = store.videoExport.error || '上次视频导出失败'
    lastAcknowledgedFailureJobId.value = store.videoExport.activeJobId
  }
  startMs.value = 0
  endMs.value = store.getDefaultVideoExportEndMs()
  useWebglDraft.value = store.previewRenderer === 'webgl'
  width.value = Number.isFinite(store.screenWidth) && store.screenWidth > 0
    ? Math.min(7680, normalizeEvenVideoDimension(store.screenWidth))
    : 1920
  height.value = Number.isFinite(store.screenHeight) && store.screenHeight > 0
    ? Math.min(4320, normalizeEvenVideoDimension(store.screenHeight))
    : 1080
})

watch(
  () => store.previewRenderer,
  (mode) => {
    if (!busy.value) {
      useWebglDraft.value = mode === 'webgl'
    }
  }
)

watch(
  [
    () => props.visible,
    startMs,
    endMs,
    width,
    height,
    fps,
    quality,
    effectiveContainer,
    effectiveCodec,
    effectiveEncoderMode,
    effectiveUseWebgl,
    () => store.mediaUrl,
    busy,
    liveValidationError
  ],
  () => {
    scheduleEncoderPrecheck()
  },
  { flush: 'post' }
)

onBeforeUnmount(() => {
  stopDialogDrag()
  window.removeEventListener('resize', clampDialogToViewport)
  window.removeEventListener('keydown', handleKeyDown)
  if (precheckTimer !== null) {
    clearTimeout(precheckTimer)
    precheckTimer = null
  }
})

function startDialogDrag(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0 || !dialogRoot.value) return
  event.preventDefault()
  const bounds = dialogRoot.value.getBoundingClientRect()
  dialogPosition.value = { left: bounds.left, top: bounds.top }
  dragOffset = { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
  activePointerId = event.pointerId
  window.addEventListener('pointermove', onDialogDragMove)
  window.addEventListener('pointerup', stopDialogDrag)
  window.addEventListener('pointercancel', stopDialogDrag)
}

function onDialogDragMove(event: PointerEvent) {
  if (event.pointerId !== activePointerId || !dialogRoot.value || !dialogPosition.value) return
  const bounds = dialogRoot.value.getBoundingClientRect()
  dialogPosition.value = {
    left: Math.min(Math.max(0, event.clientX - dragOffset.x), Math.max(0, window.innerWidth - bounds.width)),
    top: Math.min(Math.max(0, event.clientY - dragOffset.y), Math.max(0, window.innerHeight - bounds.height))
  }
}

function stopDialogDrag(event?: PointerEvent) {
  if (event && event.pointerId !== activePointerId) return
  activePointerId = null
  window.removeEventListener('pointermove', onDialogDragMove)
  window.removeEventListener('pointerup', stopDialogDrag)
  window.removeEventListener('pointercancel', stopDialogDrag)
}

function onUseWebglChange(event: Event) {
  if (!canToggleUseWebgl.value) return
  useWebglDraft.value = (event.target as HTMLInputElement).checked
}

function onContainerChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  if (isValidExportContainer(value)) {
    errorMessage.value = ''
    store.setVideoExportContainer(value)
  }
}

function onCodecChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  if (isValidExportVideoCodec(value)) {
    errorMessage.value = ''
    store.setVideoExportCodec(value)
  }
}

function onEncoderModeChange(event: Event) {
  if (!nativeRuntime) return
  const value = (event.target as HTMLSelectElement).value
  if (isValidExportEncoderMode(value)) {
    errorMessage.value = ''
    store.setVideoExportEncoder(value)
  }
}

async function startExport() {
  if (busy.value || starting.value) return
  errorMessage.value = ''
  if (liveValidationError.value) {
    errorMessage.value = liveValidationError.value
    return
  }
  if (encoderPrecheckFailedWeb.value && encoderPrecheckHint.value) {
    errorMessage.value = encoderPrecheckHint.value
    return
  }

  let resolvedSize: { width: number; height: number }
  try {
    resolvedSize = resolveVideoExportDimensions(
      store.screenWidth,
      store.screenHeight,
      Number(width.value),
      Number(height.value)
    )
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
    return
  }

  starting.value = true
  try {
    const result = await store.startVideoExportFromDialog({
      startMs: startMs.value,
      endMs: endMs.value,
      fps: fps.value,
      quality: quality.value,
      container: effectiveContainer.value,
      codec: effectiveCodec.value,
      encoderMode: effectiveEncoderMode.value,
      width: resolvedSize.width,
      height: resolvedSize.height,
      useWebgl: effectiveUseWebgl.value
    })
    lastAcknowledgedFailureJobId.value = result.jobId
    if (result.status === 'completed') {
      emit('update:visible', false)
    } else if (result.status === 'failed') {
      errorMessage.value = result.error || '视频导出失败'
    }
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  } finally {
    starting.value = false
  }
}

function syncHeightToWidth() {
  const aspectRatio = store.screenWidth / store.screenHeight
  if (!Number.isFinite(aspectRatio) || aspectRatio <= 0) return
  const rawWidth = Number(width.value)
  if (!Number.isFinite(rawWidth) || rawWidth <= 0) {
    width.value = Math.min(7680, normalizeEvenVideoDimension(store.screenWidth))
  }
  let w = Math.min(7680, normalizeEvenVideoDimension(Number(width.value)))
  let h = normalizeEvenVideoDimension(w / aspectRatio)
  if (h > 4320) {
    h = 4320
    w = Math.min(7680, normalizeEvenVideoDimension(h * aspectRatio))
  }
  width.value = w
  height.value = h
}

function syncWidthToHeight() {
  const aspectRatio = store.screenWidth / store.screenHeight
  if (!Number.isFinite(aspectRatio) || aspectRatio <= 0) return
  const rawHeight = Number(height.value)
  if (!Number.isFinite(rawHeight) || rawHeight <= 0) {
    height.value = Math.min(4320, normalizeEvenVideoDimension(store.screenHeight))
  }
  let h = Math.min(4320, normalizeEvenVideoDimension(Number(height.value)))
  let w = normalizeEvenVideoDimension(h * aspectRatio)
  if (w > 7680) {
    w = 7680
    h = Math.min(4320, normalizeEvenVideoDimension(w / aspectRatio))
  }
  width.value = w
  height.value = h
}

function cancelExport() {
  if (canceling.value) return
  canceling.value = true
  void store.cancelVideoExport().finally(() => {
    if (!busy.value) {
      canceling.value = false
    }
  })
}

function close() {
  emit('update:visible', false)
}
</script>

<style scoped>
.video-export-dialog {
  position: fixed;
  top: 12px;
  right: 12px;
  z-index: 9994;
  pointer-events: none;
  color: #e8e8e8;
}

.dialog-card {
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  width: min(480px, calc(100vw - 32px));
  max-height: calc(100vh - 24px);
  overflow: hidden;
  border: 1px solid #444;
  border-radius: 8px;
  background: #1e1e1e;
  box-shadow: 0 18px 60px rgb(0 0 0 / 55%);
}

.dialog-header,
.dialog-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 18px;
  border-bottom: 1px solid #393a3d;
  font-size: 14px;
}

.dialog-header {
  cursor: grab;
  touch-action: none;
}

.dialog-header:active {
  cursor: grabbing;
}

.dialog-footer {
  justify-content: flex-end;
  gap: 8px;
  border-top: 1px solid #393a3d;
  border-bottom: 0;
}

.dialog-body {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  padding: 18px;
  overflow-y: auto;
  font-size: 13px;
}

label {
  display: grid;
  gap: 5px;
  color: #c6c6c6;
}

.full-width-field {
  grid-column: 1 / -1;
}

input,
select {
  box-sizing: border-box;
  width: 100%;
  min-height: 34px;
  padding: 6px 8px;
  border: 1px solid #4b4d50;
  border-radius: 3px;
  background: #151617;
  color: #eee;
}

.checkbox-field {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}

.checkbox-field.disabled {
  opacity: 0.7;
  cursor: not-allowed;
}

.checkbox-field input[type='checkbox'] {
  width: auto;
  min-height: 0;
  padding: 0;
  margin: 0;
  accent-color: #66aaff;
  cursor: inherit;
}

.output-hint,
.info-hint,
.warning-hint,
.progress-section,
.error-message {
  grid-column: 1 / -1;
  margin: 0;
}

.output-hint {
  color: #9a9da1;
  font-size: 12px;
}

.info-hint {
  color: #8cc4ff;
  font-size: 12px;
}

.warning-hint {
  color: #f3c46b;
  font-size: 12px;
}

.snapshot-hint {
  margin: 0 0 8px;
  color: #9a9da1;
  font-size: 12px;
}

progress {
  width: 100%;
  accent-color: #66aaff;
}

.progress-caption {
  display: flex;
  justify-content: space-between;
  margin-top: 5px;
  color: #c6c6c6;
  font-size: 12px;
}

.progress-notice {
  position: fixed;
  right: 0;
  bottom: 0;
  width: 400px;
  padding: 3px 7px;
  background-color: #333;
  z-index: 10000;
  border-radius: 4px 0 0 0;
  color: #c6c6c6;
  font-size: 12px;
  display: flex;
  align-items: center;
  flex-direction: column;
}

.render-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: 10px;
}

.render-stats > div {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid #393a3d;
  border-radius: 3px;
  background: #1a1b1d;
}

.render-stats span {
  color: #9da0a5;
  font-size: 11px;
}

.render-stats strong {
  overflow: hidden;
  color: #f1f3f4;
  font-size: 12px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.icon-button {
  padding: 2px 8px;
  font-size: 16px;
  background: none;
  border: none;
  color: #b7b7b7;
  cursor: pointer;
}

.icon-button:hover {
  color: #fff;
}

.cancel-button,
.secondary-button,
.primary-button {
  padding: 8px 13px;
  background: #2d2d2d;
  color: #e0e0e0;
  border: 1px solid #444;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
  transition: all 0.2s ease;
}

.cancel-button {
  margin-top: 10px;
}

.cancel-button:hover,
.secondary-button:hover {
  background: #3d3d3d;
  border-color: #666;
  color: #fff;
}

.primary-button {
  background: #2476d2;
}

.primary-button:hover {
  background: #387ccb;
  border-color: #6182b1;
}

button:disabled {
  cursor: default;
  opacity: 0.5;
}

.error-message {
  color: #ff9c9c;
}
</style>
