<template>
  <div class="player no-select">
    <div ref="screenRef" class="screen" :style="screenStyle">
      <video
        v-if="store.mediaUrl"
        ref="mediaRef"
        class="media-element"
        :src="store.mediaUrl"
        :preload="exportLayout ? 'auto' : undefined"
        @loadedmetadata="onMediaLoaded"
        @error="onMediaError"
        @volumechange="onMediaVolumeChange"
        @ratechange="onMediaRateChange"
      />
      <DanmakuLayer
        :render-time-ms="exportTimeMs"
        :render-danmakus="exportDanmakus"
        :prefer-dom="exportLayout"
      />
    </div>

    <div v-if="!store.screenRecordingMode && !exportLayout" class="media-info" :style="mediaInfoStyle">
      <span v-show="store.mediaUrl && store.playing">
        媒体时长: {{ formatTime(store.mediaDuration) }}
      </span>
      <span v-show="!(store.mediaUrl && store.playing)">
        当前时间: <span ref="currentTimeTextRef">{{ initialRoundedTime }}</span>
      </span>
      <div class="media-speed-controls">
        <button
          v-if="store.playbackRate !== 1"
          type="button"
          class="media-audio-btn"
          :class="{ active: store.playbackRate !== 1 }"
          @click="resetPlaybackRate($event)"
        >
          恢复
        </button>
        <select
          class="media-speed-select"
          :class="{ active: store.playbackRate !== 1 }"
          :value="String(store.playbackRate)"
          aria-label="播放倍速"
          title="调整预览播放倍速"
          @change="onPlaybackRateSelectChange"
        >
          <option
            v-for="rate in playbackRateOptions"
            :key="rate"
            :value="String(rate)"
          >
            {{ formatPlaybackRate(rate) }}
          </option>
        </select>
      </div>
      <div v-if="store.mediaUrl" class="media-audio-controls">
        <button
          type="button"
          class="media-audio-btn"
          :title="mediaMuted ? '取消静音' : '静音'"
          @click="toggleMute($event)"
        >
          {{ mediaMuted ? '静音' : '音量' }}
        </button>
        <input
          type="range"
          class="media-volume-slider"
          min="0"
          max="1"
          step="0.05"
          :value="mediaMuted ? 0 : mediaVolume"
          aria-label="音量"
          @input="onVolumeSliderInput"
          @change="onVolumeSliderCommit"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  clampPlaybackRate,
  subscribePlaybackTick,
  useEditorStore
} from '@/store/editor'
import { useNoticeStore } from '@/store/notice'
import DanmakuLayer from './DanmakuLayer.vue'
import { ref, watch, onMounted, onBeforeUnmount, nextTick, computed } from 'vue'
import type { DanmakuItem } from '@/core/danmaku/danmaku'

const MEDIA_PREFS_STORAGE_KEY = 'm7-editor-media-prefs'
const DEFAULT_PLAYBACK_RATE_OPTIONS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4] as const

type MediaPrefs = {
  muted: boolean
  volume: number
  playbackRate: number
}

function loadMediaPrefs(): MediaPrefs {
  try {
    const raw = localStorage.getItem(MEDIA_PREFS_STORAGE_KEY)
    if (!raw) return { muted: false, volume: 1, playbackRate: 1 }
    const parsed = JSON.parse(raw) as Partial<MediaPrefs>
    const volume = typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
      ? Math.max(0, Math.min(1, parsed.volume))
      : 1
    const playbackRate = typeof parsed.playbackRate === 'number'
      ? clampPlaybackRate(parsed.playbackRate)
      : 1
    return {
      muted: Boolean(parsed.muted),
      volume,
      playbackRate
    }
  } catch {
    return { muted: false, volume: 1, playbackRate: 1 }
  }
}

function saveMediaPrefs(prefs: MediaPrefs) {
  try {
    localStorage.setItem(MEDIA_PREFS_STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    // 忽略存储配额错误
  }
}

const store = useEditorStore()
const notice = useNoticeStore()
const props = withDefaults(defineProps<{ exportLayout?: boolean; resolveMedia?: boolean }>(), {
  exportLayout: false,
  resolveMedia: true
})
const mediaRef = ref<HTMLMediaElement | null>(null)
const screenRef = ref<HTMLDivElement | null>(null)
const currentTimeTextRef = ref<HTMLSpanElement | null>(null)
const exportTimeMs = ref<number | null>(null)
const exportDanmakus = ref<DanmakuItem[] | undefined>(undefined)
const viewportWidth = ref(window.innerWidth)
const viewportHeight = ref(window.innerHeight)
const initialPrefs = props.exportLayout ? { muted: false, volume: 1, playbackRate: 1 } : loadMediaPrefs()
const mediaMuted = ref(initialPrefs.muted)
const mediaVolume = ref(initialPrefs.volume)
const initialRoundedTime = Math.round(Number.isFinite(store.currentTime) ? store.currentTime : 0)

let applyingMediaPrefs = false
let previousCurrentTime = store.currentTime
let lastHandledSeekVersion = store.seekVersion
let lastDisplayedRoundedTime = initialRoundedTime
let unsubscribePlaybackTick: (() => void) | null = null

if (!props.exportLayout && store.playbackRate !== initialPrefs.playbackRate) {
  store.setPlaybackRate(initialPrefs.playbackRate)
}

const playbackRateOptions = computed(() => {
  const current = store.playbackRate
  if (DEFAULT_PLAYBACK_RATE_OPTIONS.some((option) => option === current)) {
    return DEFAULT_PLAYBACK_RATE_OPTIONS
  }
  return [...DEFAULT_PLAYBACK_RATE_OPTIONS, current].sort((a, b) => a - b)
})

function formatPlaybackRate(rate: number): string {
  return `${Number(rate.toFixed(2))}x`
}

const screenScale = computed(() => {
  const raw = Number.isFinite(store.screenScale) ? store.screenScale : 100
  return Math.max(0.01, raw / 100)
})

const screenStyle = computed(() => ({
  width: `${store.screenWidth}px`,
  height: `${store.screenHeight}px`,
  transformOrigin: `top left`,
  transform: `scale(${screenScale.value})`,
  left: props.exportLayout
    ? `${Math.max(0, (viewportWidth.value - store.screenWidth * screenScale.value) / 2)}px`
    : store.screenRecordingMode || exportTimeMs.value !== null ? '0' : undefined,
  top: props.exportLayout
    ? `${Math.max(0, (viewportHeight.value - store.screenHeight * screenScale.value) / 2)}px`
    : store.screenRecordingMode || exportTimeMs.value !== null ? '0' : '60px'
}))

const mediaInfoStyle = computed(() => ({
  top: `${store.screenHeight * screenScale.value + 60}px`
}))

function handleViewportResize() {
  viewportWidth.value = window.innerWidth
  viewportHeight.value = window.innerHeight
}

function updateCurrentTimeDisplay(timeMs: number) {
  const el = currentTimeTextRef.value
  if (!el) return
  const rounded = Math.round(Number.isFinite(timeMs) ? timeMs : 0)
  if (rounded === lastDisplayedRoundedTime) return
  lastDisplayedRoundedTime = rounded
  el.textContent = String(rounded)
}

function applyPrefsToMediaElement(element: HTMLMediaElement | null) {
  if (!element || props.exportLayout || exportTimeMs.value !== null) return
  applyingMediaPrefs = true
  try {
    element.muted = mediaMuted.value
    element.volume = mediaVolume.value
    element.playbackRate = clampPlaybackRate(store.playbackRate)
  } finally {
    applyingMediaPrefs = false
  }
}

function persistCurrentMediaPrefs() {
  if (props.exportLayout || store.screenRecordingMode) return
  saveMediaPrefs({
    muted: mediaMuted.value,
    volume: mediaVolume.value,
    playbackRate: clampPlaybackRate(store.playbackRate)
  })
}

function onMediaVolumeChange() {
  const video = mediaRef.value
  if (!video || applyingMediaPrefs || props.exportLayout || exportTimeMs.value !== null) return
  mediaMuted.value = video.muted
  mediaVolume.value = Math.max(0, Math.min(1, video.volume))
  persistCurrentMediaPrefs()
}

function onMediaRateChange() {
  const video = mediaRef.value
  if (!video || applyingMediaPrefs || props.exportLayout || exportTimeMs.value !== null) return
  if (Number.isFinite(video.playbackRate) && video.playbackRate > 0) {
    const clamped = clampPlaybackRate(video.playbackRate)
    if (store.playbackRate !== clamped) {
      store.setPlaybackRate(clamped)
    }
    persistCurrentMediaPrefs()
  }
}

function onPlaybackRateSelectChange(e: Event) {
  const select = e.target as HTMLSelectElement
  const nextRate = Number.parseFloat(select.value)
  if (Number.isFinite(nextRate) && nextRate > 0) {
    store.setPlaybackRate(nextRate)
  }
  select.blur()
  window.setTimeout(() => select.blur(), 0)
}

function resetPlaybackRate(e: MouseEvent) {
  if (store.playbackRate !== 1) {
    store.setPlaybackRate(1)
  }
  ;(e.currentTarget as HTMLElement | null)?.blur()
}

function toggleMute(e: MouseEvent) {
  mediaMuted.value = !mediaMuted.value
  if (!mediaMuted.value && mediaVolume.value === 0) {
    mediaVolume.value = 0.5
  }
  applyPrefsToMediaElement(mediaRef.value)
  persistCurrentMediaPrefs()
  ;(e.currentTarget as HTMLElement | null)?.blur()
}

function onVolumeSliderInput(e: Event) {
  const nextVolume = Number.parseFloat((e.target as HTMLInputElement).value)
  if (!Number.isFinite(nextVolume)) return
  mediaVolume.value = Math.max(0, Math.min(1, nextVolume))
  mediaMuted.value = mediaVolume.value === 0
  applyPrefsToMediaElement(mediaRef.value)
  persistCurrentMediaPrefs()
}

function onVolumeSliderCommit(e: Event) {
  ;(e.target as HTMLElement | null)?.blur()
}

function getValidDurationSeconds(video: HTMLMediaElement): number {
  return Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0
}

function getClampedMediaSeconds(video: HTMLMediaElement, timeMs: number): number {
  const rawSeconds = Number.isFinite(timeMs) ? Math.max(0, timeMs / 1000) : 0
  const duration = getValidDurationSeconds(video)
  return duration > 0 ? Math.min(rawSeconds, duration) : rawSeconds
}

function isAtOrPastMediaEnd(video: HTMLMediaElement, timeMs: number): boolean {
  const duration = getValidDurationSeconds(video)
  return duration > 0 && Number.isFinite(timeMs) && timeMs / 1000 >= duration
}

function safePlayMedia(video: HTMLMediaElement) {
  video.play().catch((err) => {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return
    }
    if (store.playing && mediaRef.value === video && exportTimeMs.value === null) {
      notice.alert('播放失败', 'error', '错误', err)
    }
  })
}

function syncMediaForTime(currentTime: number, explicitSeekHint = false) {
  if (!store.playing || !store.mediaUrl) {
    updateCurrentTimeDisplay(currentTime)
  }

  const video = mediaRef.value
  if (!video || !store.mediaUrl || props.exportLayout || exportTimeMs.value !== null) {
    previousCurrentTime = currentTime
    lastHandledSeekVersion = store.seekVersion
    return
  }

  const timeDelta = currentTime - previousCurrentTime
  previousCurrentTime = currentTime
  const seekVersionChanged = store.seekVersion !== lastHandledSeekVersion
  lastHandledSeekVersion = store.seekVersion

  if (video.readyState < HTMLMediaElement.HAVE_METADATA) {
    return
  }

  const rate = clampPlaybackRate(store.playbackRate)
  const targetSeconds = getClampedMediaSeconds(video, currentTime)
  const mediaDelta = Math.abs(video.currentTime - targetSeconds)
  const isSeek = !store.playing || explicitSeekHint || seekVersionChanged || timeDelta < 0
  const seekThreshold = explicitSeekHint || seekVersionChanged ? 0.01 : 0.05

  if (!store.playing) {
    if (mediaDelta > seekThreshold) {
      video.currentTime = targetSeconds
    }
    return
  }

  if (isAtOrPastMediaEnd(video, currentTime)) {
    if (!video.paused) {
      video.pause()
    }
    return
  }

  if (video.paused && !video.seeking) {
    if (mediaDelta > seekThreshold) {
      video.currentTime = targetSeconds
    }
    safePlayMedia(video)
    return
  }

  const maxAllowedDriftSeconds = Math.max(0.25, 0.25 * rate)
  if (isSeek && mediaDelta > seekThreshold) {
    video.currentTime = targetSeconds
    if (video.paused) {
      safePlayMedia(video)
    }
  } else if (!video.seeking && mediaDelta > maxAllowedDriftSeconds) {
    video.currentTime = targetSeconds
  }
}

// 初始化视频元素引用，并在 Tauri 中恢复工程内记录的真实媒体路径
onMounted(async () => {
  window.addEventListener('resize', handleViewportResize)
  unsubscribePlaybackTick = subscribePlaybackTick((timeMs, isSeek) => {
    syncMediaForTime(timeMs, isSeek)
  })
  updateCurrentTimeDisplay(store.currentTime)
  if (props.resolveMedia) {
    await store.resolveMediaPath()
  }
  await nextTick()
  applyPrefsToMediaElement(mediaRef.value)
  store.setMediaElement(mediaRef.value)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleViewportResize)
  unsubscribePlaybackTick?.()
  unsubscribePlaybackTick = null
  const currentMedia = mediaRef.value
  if (currentMedia) {
    currentMedia.pause()
    if (store.mediaElement === currentMedia) {
      store.setMediaElement(null)
    }
  }
})

watch(mediaRef, (element) => {
  applyPrefsToMediaElement(element)
  store.setMediaElement(element)
})

watch(
  () => store.playbackRate,
  () => {
    if (props.exportLayout || exportTimeMs.value !== null) return
    applyPrefsToMediaElement(mediaRef.value)
    persistCurrentMediaPrefs()
  }
)

watch(
  () => store.screenRecordingMode,
  (recording) => {
    if (!recording) {
      nextTick(() => {
        lastDisplayedRoundedTime = -1
        updateCurrentTimeDisplay(store.currentTime)
      })
    }
  }
)

// 监听播放状态变化
watch(
  () => store.playing,
  (isPlaying) => {
    if (!isPlaying) {
      updateCurrentTimeDisplay(store.currentTime)
    }
    const video = mediaRef.value
    if (!video || !store.mediaUrl || props.exportLayout || exportTimeMs.value !== null) return

    if (isPlaying) {
      applyPrefsToMediaElement(video)
      if (isAtOrPastMediaEnd(video, store.currentTime)) {
        const duration = getValidDurationSeconds(video)
        if (duration > 0 && Math.abs(video.currentTime - duration) > 0.05) {
          video.currentTime = duration
        }
        video.pause()
        return
      }

      const mediaTime = getClampedMediaSeconds(video, store.currentTime)
      if (video.readyState >= HTMLMediaElement.HAVE_METADATA && Math.abs(video.currentTime - mediaTime) > 0.05) {
        video.currentTime = mediaTime
      }

      nextTick(() => {
        if (!store.playing || mediaRef.value !== video || exportTimeMs.value !== null) return
        if (isAtOrPastMediaEnd(video, store.currentTime)) return
        safePlayMedia(video)
      })
    } else {
      video.pause()
    }
  }
)

function onMediaLoaded() {
  const video = mediaRef.value
  if (!video) return
  const duration = getValidDurationSeconds(video)
  store.setMediaDuration(duration * 1000) // 秒转ms
  applyPrefsToMediaElement(video)

  if (props.exportLayout || exportTimeMs.value !== null) return

  const targetSeconds = getClampedMediaSeconds(video, store.currentTime)
  if (Math.abs(video.currentTime - targetSeconds) > 0.05) {
    video.currentTime = targetSeconds
  }
  if (store.playing && !isAtOrPastMediaEnd(video, store.currentTime)) {
    safePlayMedia(video)
  }
}

function onMediaError() {
  store.setMediaDuration(0)
  if (!props.exportLayout && store.mediaUrl) {
    notice.log('[媒体] 媒体加载或解码失败，请检查文件格式或路径', 'error')
  }
}

function getMediaLoadError(video: HTMLMediaElement): Error {
  const code = video.error?.code
  return new Error(code ? `媒体加载或解码失败（错误码 ${code}）` : '媒体加载或解码失败')
}

function waitForMediaReadyState(
  video: HTMLMediaElement,
  minReadyState: number,
  options: { waitForSeekEnd?: boolean; timeoutMs?: number } = {}
) {
  const { waitForSeekEnd = false, timeoutMs = 10000 } = options
  const isSatisfied = () => video.readyState >= minReadyState && (!waitForSeekEnd || !video.seeking)

  if (video.error) {
    return Promise.reject(getMediaLoadError(video))
  }
  if (isSatisfied()) {
    return Promise.resolve()
  }

  const eventName = minReadyState <= HTMLMediaElement.HAVE_METADATA ? 'loadedmetadata' : 'loadeddata'
  const events: ReadonlyArray<keyof HTMLMediaElementEventMap> =
    minReadyState <= HTMLMediaElement.HAVE_METADATA
      ? ['loadedmetadata', 'loadeddata', 'canplay', 'canplaythrough', 'seeked']
      : ['loadeddata', 'canplay', 'canplaythrough', 'seeked']

  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      window.clearTimeout(timeout)
      events.forEach((name) => video.removeEventListener(name, onStateChange))
      video.removeEventListener('error', onError)
    }

    const timeout = window.setTimeout(() => {
      cleanup()
      reject(new Error(`等待视频${eventName}事件超时`))
    }, timeoutMs)

    const onError = () => {
      cleanup()
      reject(getMediaLoadError(video))
    }

    const onStateChange = () => {
      if (video.error) {
        onError()
        return
      }
      if (isSatisfied()) {
        cleanup()
        resolve()
      }
    }

    events.forEach((name) => video.addEventListener(name, onStateChange))
    video.addEventListener('error', onError, { once: true })

    if (video.error) {
      onError()
    } else if (isSatisfied()) {
      cleanup()
      resolve()
    }
  })
}

function waitForMediaSeek(
  video: HTMLMediaElement,
  targetSeconds?: number,
  timeoutMs = 10000
) {
  if (video.error) {
    return Promise.reject(getMediaLoadError(video))
  }
  if (targetSeconds === undefined && !video.seeking) {
    return Promise.resolve()
  }

  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      window.clearTimeout(timeout)
      video.removeEventListener('seeked', onSeeked)
      video.removeEventListener('error', onError)
    }

    const timeout = window.setTimeout(() => {
      cleanup()
      reject(new Error('等待视频seeked事件超时'))
    }, timeoutMs)

    const onError = () => {
      cleanup()
      reject(getMediaLoadError(video))
    }

    const onSeeked = () => {
      if (video.error) {
        onError()
        return
      }
      if (video.seeking) return
      cleanup()
      resolve()
    }

    video.addEventListener('seeked', onSeeked)
    video.addEventListener('error', onError, { once: true })

    if (targetSeconds !== undefined) {
      try {
        video.currentTime = targetSeconds
      } catch (error) {
        cleanup()
        reject(error)
        return
      }
    }

    if (video.error) {
      onError()
    } else if (!video.seeking) {
      cleanup()
      resolve()
    }
  })
}

let fontsReadyPromise: Promise<unknown> | null = null

function waitForFontsOnce() {
  if (!fontsReadyPromise) {
    fontsReadyPromise = document.fonts?.ready ?? Promise.resolve()
  }
  return fontsReadyPromise
}

function createPresentedVideoFrameWaiter(video: HTMLVideoElement) {
  let resolveFrame!: () => void
  let callbackId: number | undefined
  let fallbackTimeout = 0
  let seekCompleted = false
  let settled = false
  const supportsVideoFrameCallback = 'requestVideoFrameCallback' in video
  const promise = new Promise<void>((resolve) => { resolveFrame = resolve })

  const finish = () => {
    if (settled) return
    settled = true
    window.clearTimeout(fallbackTimeout)
    if (callbackId !== undefined && 'cancelVideoFrameCallback' in video) {
      video.cancelVideoFrameCallback(callbackId)
    }
    resolveFrame()
  }

  const onVideoFrame = () => {
    callbackId = undefined
    if (seekCompleted) {
      finish()
    } else if (supportsVideoFrameCallback) {
      callbackId = video.requestVideoFrameCallback(onVideoFrame)
    }
  }

  if (supportsVideoFrameCallback) {
    callbackId = video.requestVideoFrameCallback(onVideoFrame)
  }

  return {
    promise,
    cancel: finish,
    afterSeek() {
      seekCompleted = true
      if (!supportsVideoFrameCallback) {
        requestAnimationFrame(() => requestAnimationFrame(finish))
        return
      }

      // Some WebViews don't issue rVFC for a paused seek (or when seeking within the
      // same decoded source frame). The seeked event already guarantees decoded data,
      // so fall back after a single frame interval (~20 ms) instead of 100 ms.
      fallbackTimeout = window.setTimeout(
        () => requestAnimationFrame(() => requestAnimationFrame(finish)),
        20
      )
    }
  }
}

async function renderAt(timeMs: number, snapshotDanmakus: DanmakuItem[]) {
  const video = mediaRef.value as HTMLVideoElement | null
  const screen = screenRef.value
  if (!screen || (store.mediaUrl && !video)) {
    throw new Error('播放器尚未准备好，无法导出视频')
  }

  if (exportDanmakus.value !== snapshotDanmakus) {
    exportDanmakus.value = snapshotDanmakus
  }
  exportTimeMs.value = timeMs
  video?.pause()
  await nextTick()

  let seekedVideo = false
  if (video) {
    if (video.readyState < HTMLMediaElement.HAVE_METADATA) {
      await waitForMediaReadyState(video, HTMLMediaElement.HAVE_METADATA)
    }

    const maxSeconds = Number.isFinite(video.duration) && video.duration > 0
      ? Math.max(0, video.duration - 0.001)
      : 0
    const targetSeconds = Math.max(0, Math.min(timeMs / 1000, maxSeconds))
    const needsSeek = Math.abs(video.currentTime - targetSeconds) > 0.0005
    if (needsSeek || video.seeking) {
      seekedVideo = true
      const presentedFrame = createPresentedVideoFrameWaiter(video)
      try {
        await waitForMediaSeek(video, needsSeek ? targetSeconds : undefined)
        presentedFrame.afterSeek()
        await presentedFrame.promise
      } catch (error) {
        presentedFrame.cancel()
        throw error
      }
    }

    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.seeking) {
      await waitForMediaReadyState(video, HTMLMediaElement.HAVE_CURRENT_DATA, { waitForSeekEnd: true })
    }
  }

  await waitForFontsOnce()
  if (!seekedVideo) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  } else {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  }

  const viewportWidth = document.documentElement.clientWidth
  const viewportHeight = document.documentElement.clientHeight
  const bounds = screen.getBoundingClientRect()
  return {
    x: bounds.left,
    y: bounds.top,
    width: bounds.width,
    height: bounds.height,
    viewportWidth,
    viewportHeight
  }
}

async function endRenderSession() {
  exportTimeMs.value = null
  exportDanmakus.value = undefined
  await nextTick()

  const video = mediaRef.value as HTMLVideoElement | null
  if (!video || props.exportLayout) return

  applyPrefsToMediaElement(video)

  if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
    const maxSeconds = Number.isFinite(video.duration) && video.duration > 0
      ? Math.max(0, video.duration - 0.001)
      : 0
    const editorSeconds = Math.max(0, Math.min(store.currentTime / 1000, maxSeconds))
    if (Number.isFinite(editorSeconds) && Math.abs(video.currentTime - editorSeconds) > 0.001) {
      await waitForMediaSeek(video, editorSeconds)
    }
  }

  if (store.playing) {
    await video.play().catch(() => undefined)
  } else {
    video.pause()
  }
}

async function waitUntilReady() {
  if (!store.mediaUrl) return
  const video = mediaRef.value as HTMLVideoElement | null
  if (!video) throw new Error('渲染窗口中的视频元素尚未创建')
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.seeking) {
    await waitForMediaReadyState(video, HTMLMediaElement.HAVE_CURRENT_DATA, { waitForSeekEnd: true })
  }
}

defineExpose({ renderAt, endRenderSession, waitUntilReady })

function formatTime(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) return '0:00'
  const seconds = Math.floor(ms / 1000)
  const minutes = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${minutes}:${secs.toString().padStart(2, '0')}`
}
</script>

<style scoped lang="css">
.player {
  display: flex;
  flex-direction: column;
  height: 100%;
  gap: 12px;
  padding: 12px;
}

.screen {
  width: 800px;
  height: 450px;
  background: #000;
  overflow: hidden;
  position: fixed;
  z-index: 0;
}

.media-element {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.media-info {
  color: #aaa;
  font-size: 12px;
  position: fixed;
  display: flex;
  align-items: center;
  gap: 12px;
  height: 20px;
  line-height: 20px;
}

.media-audio-controls,
.media-speed-controls {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.media-audio-btn {
  background: #2b2b2b;
  color: #ccc;
  border: 1px solid #444;
  border-radius: 3px;
  padding: 0 6px;
  height: 18px;
  line-height: 16px;
  font-size: 11px;
  cursor: pointer;
}

.media-audio-btn:hover {
  border-color: #666;
  color: #fff;
}

.media-audio-btn.active {
  border-color: #4caf50;
  color: #81c784;
}

.media-speed-select {
  background: #2b2b2b;
  color: #ccc;
  border: 1px solid #444;
  border-radius: 3px;
  height: 18px;
  line-height: 16px;
  padding: 0 4px;
  font-size: 11px;
  cursor: pointer;
  outline: none;
}

.media-speed-select:hover,
.media-speed-select:focus {
  border-color: #666;
  color: #fff;
}

.media-speed-select.active {
  border-color: #4caf50;
  color: #81c784;
}

.media-speed-select option {
  background: #2b2b2b;
  color: #eee;
}

.media-volume-slider {
  width: 68px;
  height: 4px;
  accent-color: #4caf50;
  cursor: pointer;
}
</style>
