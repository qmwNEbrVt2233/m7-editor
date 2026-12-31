import type { DanmakuItem } from '../../core/danmaku/danmaku.ts'
import {
  clamp,
  clamp01,
  clampDanmakuSize,
  clampLayer,
  evaluateDanmakuStateAt,
  interpolateColorLab,
  sanitizeCoordinate,
} from './animationBaker.ts'
import {
  normalizeAngle,
  normalizeColor,
  roundOpacityValue,
  roundToInteger,
} from '../common/validation.ts'

// ─────────────────────────────────────────────────────────────────────────────
// Audio Frequency Bands & Types
// ─────────────────────────────────────────────────────────────────────────────

export type AudioFrequencyBand = 'sub-bass' | 'bass' | 'mid' | 'high' | 'full'

export const AUDIO_BAND_RANGES: Readonly<Record<AudioFrequencyBand, readonly [number, number]>> = {
  'sub-bass': [20, 80],
  bass: [80, 250],
  mid: [250, 2000],
  high: [2000, 8000],
  full: [20, 8000],
}

export interface DecodedMonoAudio {
  pcm: Float32Array
  sampleRate: number
  durationMs: number
}

export interface AudioEnvelopeOptions {
  startMs: number
  endMs: number
  band: AudioFrequencyBand
  fps: number
  fftSize?: number
  sensitivity: number
  threshold: number
  attackMs: number
  releaseMs: number
  normalizePeak?: boolean
}

export interface AudioEnvelopeResult {
  timesMs: number[]
  rawValues: number[]
  values: number[]
  peakRaw: number
  durationMs: number
}

export interface AudioSpectrumBinsOptions {
  startMs: number
  endMs: number
  barCount: number
  fps: number
  fftSize?: number
  minFreqHz?: number
  maxFreqHz?: number
  sensitivity: number
  threshold: number
  attackMs: number
  releaseMs: number
  normalizePeak?: boolean
}

export interface AudioSpectrumMatrix {
  timesMs: number[]
  barCount: number
  bins: Float32Array[]
  bandRangesHz: Array<[number, number]>
}

// ─────────────────────────────────────────────────────────────────────────────
// Clean Radix-2 Cooley-Tukey FFT & Magnitude Spectrum
// ─────────────────────────────────────────────────────────────────────────────

function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n >= 2 && (n & (n - 1)) === 0
}

/**
 * In-place radix-2 Cooley-Tukey FFT.
 * `real` and `imag` must have equal power-of-2 lengths.
 */
export function radix2Fft(real: Float32Array | Float64Array, imag: Float32Array | Float64Array): void {
  const n = real.length
  if (imag.length !== n || !isPowerOfTwo(n)) {
    throw new Error(`FFT 长度必须是 >= 2 的 2 的幂次，当前为 ${n}`)
  }

  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1
    while (j & bit) {
      j ^= bit
      bit >>= 1
    }
    j ^= bit
    if (i < j) {
      const tr = real[i]
      real[i] = real[j]
      real[j] = tr
      const ti = imag[i]
      imag[i] = imag[j]
      imag[j] = ti
    }
  }

  // Iterative butterfly stages
  for (let len = 2; len <= n; len <<= 1) {
    const halfLen = len >> 1
    const angleStep = (-2 * Math.PI) / len
    const wCos = Math.cos(angleStep)
    const wSin = Math.sin(angleStep)

    for (let start = 0; start < n; start += len) {
      let curCos = 1
      let curSin = 0
      for (let k = 0; k < halfLen; k += 1) {
        const i = start + k
        const j = i + halfLen
        const tRe = curCos * real[j] - curSin * imag[j]
        const tIm = curCos * imag[j] + curSin * real[j]
        real[j] = real[i] - tRe
        imag[j] = imag[i] - tIm
        real[i] += tRe
        imag[i] += tIm
        const nextCos = curCos * wCos - curSin * wSin
        curSin = curCos * wSin + curSin * wCos
        curCos = nextCos
      }
    }
  }
}

const hannWindowCache = new Map<number, Float32Array>()

function getHannWindow(fftSize: number): Float32Array {
  let win = hannWindowCache.get(fftSize)
  if (!win) {
    win = new Float32Array(fftSize)
    const inv = 1 / (fftSize - 1)
    for (let i = 0; i < fftSize; i += 1) {
      win[i] = 0.5 * (1 - Math.cos(2 * Math.PI * i * inv))
    }
    hannWindowCache.set(fftSize, win)
  }
  return win
}

/**
 * Computes Hann-windowed single-sided amplitude spectrum of length `fftSize / 2`.
 * Calibrated by `4 / fftSize` so a unit-amplitude pure sine wave yields peak ~ 1.0.
 */
export function computeMagnitudeSpectrum(
  pcm: Float32Array,
  centerSample: number,
  fftSize = 2048
): Float32Array {
  const n = isPowerOfTwo(fftSize) ? fftSize : 2048
  const win = getHannWindow(n)
  const real = new Float32Array(n)
  const imag = new Float32Array(n)
  const half = n >> 1
  const start = Math.round(centerSample) - half
  const len = pcm.length

  for (let i = 0; i < n; i += 1) {
    const idx = start + i
    real[i] = idx >= 0 && idx < len ? pcm[idx] * win[i] : 0
  }

  radix2Fft(real, imag)

  const mags = new Float32Array(half)
  const scale = 4 / n
  for (let i = 0; i < half; i += 1) {
    const re = real[i]
    const im = imag[i]
    mags[i] = Math.hypot(re, im) * scale
  }
  return mags
}

function computeBandRms(
  mags: Float32Array,
  sampleRate: number,
  fftSize: number,
  minHz: number,
  maxHz: number
): number {
  const binHz = sampleRate / fftSize
  const nyquistIdx = mags.length - 1
  const lo = Math.max(1, Math.min(nyquistIdx, Math.floor(minHz / binHz)))
  const hi = Math.max(lo, Math.min(nyquistIdx, Math.ceil(maxHz / binHz)))
  let sumSq = 0
  let count = 0
  for (let b = lo; b <= hi; b += 1) {
    const m = mags[b]
    sumSq += m * m
    count += 1
  }
  return count > 0 ? Math.sqrt(sumSq / count) : 0
}

function applyThresholdAndSensitivity(value: number, sensitivity: number, threshold: number): number {
  const scaled = Math.max(0, value) * Math.max(0, sensitivity)
  const gate = clamp(threshold, 0, 0.99)
  if (scaled <= gate) return 0
  return clamp01((scaled - gate) / (1 - gate))
}

function applyAttackRelease(
  values: readonly number[],
  stepMs: number,
  attackMs: number,
  releaseMs: number
): number[] {
  const out: number[] = new Array(values.length)
  const aAttack = attackMs <= 0 ? 1 : 1 - Math.exp(-stepMs / attackMs)
  const aRelease = releaseMs <= 0 ? 1 : 1 - Math.exp(-stepMs / releaseMs)

  let env = 0
  for (let i = 0; i < values.length; i += 1) {
    const target = clamp01(values[i])
    const coeff = target > env ? aAttack : aRelease
    env += coeff * (target - env)
    out[i] = clamp01(env)
  }
  return out
}

// ─────────────────────────────────────────────────────────────────────────────
// Envelope & Multi-Bin Spectrum Extraction
// ─────────────────────────────────────────────────────────────────────────────

export function extractBandEnvelope(
  pcm: Float32Array,
  sampleRate: number,
  options: AudioEnvelopeOptions
): AudioEnvelopeResult {
  if (!pcm.length || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return { timesMs: [], rawValues: [], values: [], peakRaw: 0, durationMs: 0 }
  }

  const audioDurationMs = (pcm.length / sampleRate) * 1000
  const startMs = Math.max(0, Math.min(audioDurationMs, Math.round(options.startMs)))
  const endMs = Math.max(startMs + 1, Math.min(audioDurationMs, Math.round(options.endMs)))
  const fps = clamp(options.fps, 1, 120)
  const stepMs = 1000 / fps
  const fftSize = isPowerOfTwo(options.fftSize ?? 2048) ? (options.fftSize ?? 2048) : 2048

  const [bandMin, bandMax] = AUDIO_BAND_RANGES[options.band] ?? AUDIO_BAND_RANGES.bass
  const safeMaxHz = Math.min(bandMax, sampleRate * 0.49)
  const safeMinHz = Math.min(bandMin, safeMaxHz)

  const frameCount = Math.max(1, Math.ceil((endMs - startMs) / stepMs) + 1)
  const timesMs: number[] = new Array(frameCount)
  const rawValues: number[] = new Array(frameCount)
  let peakRaw = 0

  for (let i = 0; i < frameCount; i += 1) {
    const tMs = Math.min(endMs, Math.round(startMs + i * stepMs))
    timesMs[i] = tMs
    const centerSample = (tMs / 1000) * sampleRate
    const mags = computeMagnitudeSpectrum(pcm, centerSample, fftSize)
    const energy = computeBandRms(mags, sampleRate, fftSize, safeMinHz, safeMaxHz)
    rawValues[i] = energy
    if (energy > peakRaw) peakRaw = energy
  }

  const normalizePeak = options.normalizePeak !== false
  const denom = normalizePeak && peakRaw > 1e-8 ? peakRaw : 1
  const gated = rawValues.map((raw) =>
    applyThresholdAndSensitivity(raw / denom, options.sensitivity, options.threshold)
  )
  const smoothed = applyAttackRelease(
    gated,
    stepMs,
    Math.max(0, options.attackMs),
    Math.max(0, options.releaseMs)
  )

  return {
    timesMs,
    rawValues,
    values: smoothed,
    peakRaw,
    durationMs: endMs - startMs,
  }
}

export function extractSpectrumBins(
  pcm: Float32Array,
  sampleRate: number,
  options: AudioSpectrumBinsOptions
): AudioSpectrumMatrix {
  const barCount = Math.round(clamp(options.barCount, 2, 64))
  if (!pcm.length || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return { timesMs: [], barCount, bins: [], bandRangesHz: [] }
  }

  const audioDurationMs = (pcm.length / sampleRate) * 1000
  const startMs = Math.max(0, Math.min(audioDurationMs, Math.round(options.startMs)))
  const endMs = Math.max(startMs + 1, Math.min(audioDurationMs, Math.round(options.endMs)))
  const fps = clamp(options.fps, 1, 120)
  const stepMs = 1000 / fps
  const fftSize = isPowerOfTwo(options.fftSize ?? 2048) ? (options.fftSize ?? 2048) : 2048

  const minFreq = Math.max(20, options.minFreqHz ?? 40)
  const maxFreq = Math.max(minFreq + 10, Math.min(sampleRate * 0.48, options.maxFreqHz ?? 10000))
  const logRatio = Math.log(maxFreq / minFreq)

  const bandRangesHz: Array<[number, number]> = []
  for (let b = 0; b < barCount; b += 1) {
    const f0 = minFreq * Math.exp((b / barCount) * logRatio)
    const f1 = minFreq * Math.exp(((b + 1) / barCount) * logRatio)
    bandRangesHz.push([f0, f1])
  }

  const frameCount = Math.max(1, Math.ceil((endMs - startMs) / stepMs) + 1)
  const timesMs: number[] = new Array(frameCount)
  const rawMatrix: Float32Array[] = new Array(frameCount)
  const binPeaks = new Float32Array(barCount)

  for (let f = 0; f < frameCount; f += 1) {
    const tMs = Math.min(endMs, Math.round(startMs + f * stepMs))
    timesMs[f] = tMs
    const centerSample = (tMs / 1000) * sampleRate
    const mags = computeMagnitudeSpectrum(pcm, centerSample, fftSize)
    const row = new Float32Array(barCount)
    for (let b = 0; b < barCount; b += 1) {
      const [f0, f1] = bandRangesHz[b]
      const e = computeBandRms(mags, sampleRate, fftSize, f0, f1)
      row[b] = e
      if (e > binPeaks[b]) binPeaks[b] = e
    }
    rawMatrix[f] = row
  }

  const normalizePeak = options.normalizePeak !== false
  const bins: Float32Array[] = Array.from({ length: frameCount }, () => new Float32Array(barCount))
  const aAttack = options.attackMs <= 0 ? 1 : 1 - Math.exp(-stepMs / options.attackMs)
  const aRelease = options.releaseMs <= 0 ? 1 : 1 - Math.exp(-stepMs / options.releaseMs)

  for (let b = 0; b < barCount; b += 1) {
    const denom = normalizePeak && binPeaks[b] > 1e-8 ? binPeaks[b] : 1
    let env = 0
    for (let f = 0; f < frameCount; f += 1) {
      const gated = applyThresholdAndSensitivity(
        rawMatrix[f][b] / denom,
        options.sensitivity,
        options.threshold
      )
      const coeff = gated > env ? aAttack : aRelease
      env += coeff * (gated - env)
      bins[f][b] = clamp01(env)
    }
  }

  return { timesMs, barCount, bins, bandRangesHz }
}

// ─────────────────────────────────────────────────────────────────────────────
// Browser Web Audio Decoder
// ─────────────────────────────────────────────────────────────────────────────

export async function decodeAudioFromMediaUrl(
  mediaUrl: string,
  signal?: AbortSignal
): Promise<DecodedMonoAudio> {
  if (!mediaUrl) {
    throw new Error('当前工程未加载音频或视频媒体文件')
  }
  const response = await fetch(mediaUrl, { signal })
  if (!response.ok) {
    throw new Error(`读取媒体文件失败：${response.status} ${response.statusText}`)
  }
  const arrayBuffer = await response.arrayBuffer()
  if (signal?.aborted) {
    throw new DOMException('已取消音频解码', 'AbortError')
  }

  const AudioCtx =
    globalThis.AudioContext ||
    (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtx) {
    throw new Error('当前环境不支持 Web Audio API')
  }

  const ctx = new AudioCtx()
  let decoded: AudioBuffer
  try {
    decoded = await ctx.decodeAudioData(arrayBuffer)
  } finally {
    await ctx.close().catch(() => {})
  }

  if (decoded.length <= 0 || decoded.numberOfChannels <= 0 || !Number.isFinite(decoded.sampleRate)) {
    throw new Error('媒体文件不包含可解码的音频轨道')
  }

  const length = decoded.length
  const channels = decoded.numberOfChannels
  const mono = new Float32Array(length)
  const invChannels = 1 / channels
  for (let ch = 0; ch < channels; ch += 1) {
    const channelData = decoded.getChannelData(ch)
    for (let i = 0; i < length; i += 1) {
      mono[i] += channelData[i] * invChannels
    }
  }

  const durationMs =
    Number.isFinite(decoded.duration) && decoded.duration > 0
      ? decoded.duration * 1000
      : (length / decoded.sampleRate) * 1000

  return {
    pcm: mono,
    sampleRate: decoded.sampleRate,
    durationMs,
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Mode 1: Audio Modulation of Selected Danmakus
// ─────────────────────────────────────────────────────────────────────────────

export interface AudioModulationBakeOptions {
  sources: readonly DanmakuItem[]
  envelope: AudioEnvelopeResult
  yBouncePx: number
  xJitterPx: number
  sizePulsePx: number
  opacityFlashDepth: number
  seamOverlapMs?: number
  maxLayers: number
  allowNegativeValues: boolean
}

export interface AudioModulationBakeResult {
  danmakus: DanmakuItem[]
  warnings: string[]
}

function sampleEnvelopeAt(envelope: AudioEnvelopeResult, timeMs: number): number {
  const { timesMs, values } = envelope
  const n = timesMs.length
  if (n === 0) return 0
  if (timeMs < timesMs[0] - 0.5 || timeMs > timesMs[n - 1] + 0.5) return 0
  if (timeMs <= timesMs[0]) return values[0]
  if (timeMs >= timesMs[n - 1]) return values[n - 1]

  let lo = 0
  let hi = n - 1
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1
    if (timesMs[mid] <= timeMs) {
      lo = mid
    } else {
      hi = mid
    }
  }
  const t0 = timesMs[lo]
  const t1 = timesMs[hi]
  const frac = t1 > t0 ? (timeMs - t0) / (t1 - t0) : 0
  return values[lo] + (values[hi] - values[lo]) * frac
}

function deterministicJitterSign(frameIndex: number, salt: number): number {
  let h = (Math.imul(frameIndex + 1, 0x9e3779b1) ^ Math.imul(salt + 17, 0x85ebca6b)) >>> 0
  h ^= h >>> 15
  h = Math.imul(h, 0x2c1b3c6d) >>> 0
  h ^= h >>> 12
  return ((h >>> 0) / 4294967295) * 2 - 1
}

export function bakeAudioModulation(options: AudioModulationBakeOptions): AudioModulationBakeResult {
  const warnings: string[] = []
  if (!options.sources.length) {
    return { danmakus: [], warnings: ['请先选中至少一条弹幕'] }
  }
  if (options.envelope.timesMs.length < 2) {
    return { danmakus: [], warnings: ['音频能量包络数据不足，请先解析音频'] }
  }

  const seamOverlap = Math.max(0, Math.min(50, Math.round(options.seamOverlapMs ?? 0)))
  const yBounce = Number.isFinite(options.yBouncePx) ? options.yBouncePx : 0
  const xJitter = Number.isFinite(options.xJitterPx) ? Math.abs(options.xJitterPx) : 0
  const sizePulse = Number.isFinite(options.sizePulsePx) ? options.sizePulsePx : 0
  const flashDepth = clamp01(options.opacityFlashDepth)

  const envTimes = options.envelope.timesMs
  const envStart = envTimes[0]
  const envEnd = envTimes[envTimes.length - 1]
  const avgStepMs =
    envTimes.length > 1 ? Math.max(10, (envEnd - envStart) / (envTimes.length - 1)) : 50

  const output: DanmakuItem[] = []
  let sizeClamped = false

  options.sources.forEach((source, srcIdx) => {
    const dStart = Math.max(0, Math.round(source.startTime))
    const dDur = Math.max(1, Math.round(source.animation.duration))
    const dEnd = dStart + dDur

    const sliceCount = Math.max(1, Math.min(dDur, Math.ceil(dDur / avgStepMs)))
    const times: number[] = [dStart]
    for (let k = 1; k <= sliceCount; k += 1) {
      const tk = Math.min(dEnd, Math.round(dStart + (k / sliceCount) * dDur))
      if (tk > times[times.length - 1]) {
        times.push(tk)
      }
    }
    if (times.length < 2) {
      times.push(dStart + 1)
    }

    const states = times.map((tk, frameIdx) => {
      const base = evaluateDanmakuStateAt(source, tk)
      const energy = sampleEnvelopeAt(options.envelope, tk)
      const dx = xJitter > 0 ? deterministicJitterSign(frameIdx, srcIdx) * xJitter * energy : 0
      const dy = -yBounce * energy
      const opFactor = 1 - flashDepth + flashDepth * energy
      return {
        x: sanitizeCoordinate(base.x + dx, options.allowNegativeValues),
        y: sanitizeCoordinate(base.y + dy, options.allowNegativeValues),
        opacity: clamp01(base.opacity * opFactor),
        energy,
      }
    })

    const actualSlices = times.length - 1
    for (let k = 0; k < actualSlices; k += 1) {
      const t0 = times[k]
      const t1 = times[k + 1]
      const moveDuration = Math.max(1, t1 - t0)
      const duration = moveDuration + (k < actualSlices - 1 ? seamOverlap : 0)
      const energyMid = sampleEnvelopeAt(options.envelope, (t0 + t1) * 0.5)
      const rawSize = source.content.size + sizePulse * energyMid
      const size = clampDanmakuSize(rawSize)
      if (Math.round(rawSize) !== size) {
        sizeClamped = true
      }

      const layerOffset = seamOverlap > 0 ? k % 2 : 0
      output.push({
        id: '',
        layer: clampLayer(source.layer + layerOffset, options.maxLayers),
        startTime: t0,
        content: {
          ...source.content,
          size,
        },
        transform: {
          start: { x: states[k].x, y: states[k].y },
          end: { x: states[k + 1].x, y: states[k + 1].y },
          zRotate: roundToInteger(normalizeAngle(source.transform.zRotate), false),
          yRotate: roundToInteger(normalizeAngle(source.transform.yRotate), false),
        },
        opacity: {
          from: roundOpacityValue(states[k].opacity),
          to: roundOpacityValue(states[k + 1].opacity),
        },
        animation: {
          duration: Math.max(1, duration),
          moveDuration,
          delay: 0,
          easing: k % 2 === 0 ? 'speedup' : 'speeddown',
        },
      })
    }
  })

  if (sizeClamped) {
    warnings.push('部分音频律动字号超出 M7 限制（10~127px），已自动钳位')
  }

  return { danmakus: output, warnings }
}

// ─────────────────────────────────────────────────────────────────────────────
// Mode 2: Audio Spectrum Visualizer Bars Generator
// ─────────────────────────────────────────────────────────────────────────────

export type VisualizerOrientation = 'vertical' | 'horizontal'

export interface AudioVisualizerBarsOptions {
  spectrum: AudioSpectrumMatrix
  orientation: VisualizerOrientation
  rectX: number
  rectY: number
  rectWidth: number
  rectHeight: number
  barChar?: string
  font: string
  stroke: boolean
  baseColor: string
  peakColor: string
  minBarRatio?: number
  gapRatio?: number
  opacity: number
  baseLayer: number
  maxLayers: number
  allowNegativeValues: boolean
  coalesceStaticFrames?: boolean
}

export interface AudioVisualizerBarsResult {
  danmakus: DanmakuItem[]
  barSize: number
  maxUnits: number
  warnings: string[]
}

export function bakeAudioVisualizerBars(
  options: AudioVisualizerBarsOptions
): AudioVisualizerBarsResult {
  const warnings: string[] = []
  const { timesMs, barCount, bins } = options.spectrum
  if (timesMs.length < 2 || barCount < 1 || bins.length < 2) {
    return {
      danmakus: [],
      barSize: 16,
      maxUnits: 1,
      warnings: ['频谱数据不足，请先解码并分析音频'],
    }
  }

  const rectX = Number.isFinite(options.rectX) ? options.rectX : 60
  const rectY = Number.isFinite(options.rectY) ? options.rectY : 240
  const rectW = Math.max(20, Number.isFinite(options.rectWidth) ? options.rectWidth : 680)
  const rectH = Math.max(20, Number.isFinite(options.rectHeight) ? options.rectHeight : 180)
  const gapRatio = clamp(options.gapRatio ?? 0.2, 0, 0.7)
  const minBarRatio = clamp(options.minBarRatio ?? 0.08, 0, 0.5)
  const barChar = (options.barChar || '█').slice(0, 2) || '█'
  const font = options.font?.trim() || 'SimHei'
  const baseColor = normalizeColor(options.baseColor) || '#38BDF8'
  const peakColor = normalizeColor(options.peakColor) || '#FF4D6D'
  const opacity = roundOpacityValue(clamp01(options.opacity))
  const coalesce = options.coalesceStaticFrames !== false

  const isVertical = options.orientation === 'vertical'
  const spanAcross = isVertical ? rectW : rectH
  const spanAlong = isVertical ? rectH : rectW
  const barSpacing = spanAcross / barCount
  const barSize = clampDanmakuSize(barSpacing * (1 - gapRatio))
  const maxUnits = Math.max(1, Math.min(isVertical ? 32 : 48, Math.floor(spanAlong / barSize)))

  const danmakus: DanmakuItem[] = []
  const frameCount = timesMs.length - 1

  if (options.baseLayer + barCount > options.maxLayers) {
    warnings.push(`频谱柱所需层数（${options.baseLayer + barCount}）超出当前最大 Layer（${options.maxLayers}），超出部分已钳位到最底层`)
  }

  for (let b = 0; b < barCount; b += 1) {
    const layer = clampLayer(options.baseLayer + b, options.maxLayers)
    const crossCoord = (isVertical ? rectX : rectY) + b * barSpacing + (barSpacing - barSize) * 0.5

    let activeSlice: DanmakuItem | null = null
    let activeKey = ''

    for (let f = 0; f < frameCount; f += 1) {
      const t0 = timesMs[f]
      const t1 = timesMs[f + 1]
      const duration = Math.max(1, t1 - t0)
      const energy = clamp01(bins[f][b] ?? 0)
      const effectiveRatio = Math.max(minBarRatio, energy)
      const units = Math.max(minBarRatio > 0 ? 1 : 0, Math.round(effectiveRatio * maxUnits))

      if (units <= 0) {
        activeSlice = null
        activeKey = ''
        continue
      }

      const color = interpolateColorLab(baseColor, peakColor, energy)
      const text = isVertical
        ? Array(units).fill(barChar).join('\n')
        : barChar.repeat(units)

      const x = isVertical
        ? sanitizeCoordinate(crossCoord, options.allowNegativeValues)
        : sanitizeCoordinate(rectX, options.allowNegativeValues)
      const y = isVertical
        ? sanitizeCoordinate(rectY + rectH - units * barSize, options.allowNegativeValues)
        : sanitizeCoordinate(crossCoord, options.allowNegativeValues)

      const key = `${units}|${color}|${x}|${y}`
      if (coalesce && activeSlice && activeKey === key && activeSlice.startTime + activeSlice.animation.duration === t0) {
        activeSlice.animation.duration += duration
        activeSlice.animation.moveDuration += duration
        continue
      }

      const item: DanmakuItem = {
        id: '',
        layer,
        startTime: t0,
        content: {
          text,
          font,
          size: barSize,
          color,
          stroke: Boolean(options.stroke),
        },
        transform: {
          start: { x, y },
          end: { x, y },
          zRotate: 0,
          yRotate: 0,
        },
        opacity: { from: opacity, to: opacity },
        animation: {
          duration,
          moveDuration: duration,
          delay: 0,
          easing: 'speedup',
        },
      }
      danmakus.push(item)
      activeSlice = item
      activeKey = key
    }
  }

  return {
    danmakus,
    barSize,
    maxUnits,
    warnings,
  }
}
