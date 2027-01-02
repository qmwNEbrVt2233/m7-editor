import { canEncodeVideo, Quality, type VideoCodec } from 'mediabunny'

export type ExportQuality = 'low' | 'high' | 'very-high' | 'near-lossless'
export type ExportContainer = 'mp4' | 'webm' | 'mkv' | 'mov'
export type ExportVideoCodec = VideoCodec
export type ExportEncoderMode = 'auto' | 'webcodecs' | 'ffmpeg'
export type ResolvedVideoEncoder = 'webcodecs' | 'ffmpeg'

export const EXPORT_CONTAINERS: readonly ExportContainer[] = ['mp4', 'webm', 'mkv', 'mov']
export const EXPORT_VIDEO_CODECS: readonly ExportVideoCodec[] = ['avc', 'hevc', 'vp9', 'av1', 'vp8', 'prores']
export const EXPORT_ENCODER_MODES: readonly ExportEncoderMode[] = ['auto', 'webcodecs', 'ffmpeg']

const EXPORT_QUALITIES = new Set<ExportQuality>(['low', 'high', 'very-high', 'near-lossless'])
const EXPORT_CONTAINER_SET = new Set<ExportContainer>(EXPORT_CONTAINERS)
const EXPORT_VIDEO_CODEC_SET = new Set<ExportVideoCodec>(EXPORT_VIDEO_CODECS)
const EXPORT_ENCODER_MODE_SET = new Set<ExportEncoderMode>(EXPORT_ENCODER_MODES)

export type ExportContainerInfo = {
  id: ExportContainer
  label: string
  shortLabel: string
  extension: string
  mimeType: string
  dialogDescription: string
  supportedCodecs: readonly ExportVideoCodec[]
  defaultCodec: ExportVideoCodec
}

export const EXPORT_CONTAINER_INFO: Record<ExportContainer, ExportContainerInfo> = {
  mp4: {
    id: 'mp4',
    label: 'MP4 (.mp4)',
    shortLabel: 'MP4',
    extension: '.mp4',
    mimeType: 'video/mp4',
    dialogDescription: 'MP4 Video',
    supportedCodecs: ['avc', 'hevc', 'vp9', 'av1'],
    defaultCodec: 'avc',
  },
  webm: {
    id: 'webm',
    label: 'WebM (.webm)',
    shortLabel: 'WebM',
    extension: '.webm',
    mimeType: 'video/webm',
    dialogDescription: 'WebM Video',
    supportedCodecs: ['vp9', 'av1', 'vp8'],
    defaultCodec: 'vp9',
  },
  mkv: {
    id: 'mkv',
    label: 'MKV (.mkv)',
    shortLabel: 'MKV',
    extension: '.mkv',
    mimeType: 'video/x-matroska',
    dialogDescription: 'MKV Video',
    supportedCodecs: ['avc', 'hevc', 'vp9', 'av1', 'vp8', 'prores'],
    defaultCodec: 'avc',
  },
  mov: {
    id: 'mov',
    label: 'MOV (.mov)',
    shortLabel: 'MOV',
    extension: '.mov',
    mimeType: 'video/quicktime',
    dialogDescription: 'MOV Video',
    supportedCodecs: ['avc', 'hevc', 'prores'],
    defaultCodec: 'avc',
  },
}

export type ExportVideoCodecInfo = {
  id: ExportVideoCodec
  label: string
  shortLabel: string
  description: string
  webCodecsCapable: boolean
}

export const EXPORT_VIDEO_CODEC_INFO: Record<ExportVideoCodec, ExportVideoCodecInfo> = {
  avc: {
    id: 'avc',
    label: 'H.264 (AVC)',
    shortLabel: 'H.264',
    description: '兼容性最佳',
    webCodecsCapable: true,
  },
  hevc: {
    id: 'hevc',
    label: 'H.265 (HEVC)',
    shortLabel: 'H.265',
    description: '压缩率更高，适合高分辨率',
    webCodecsCapable: true,
  },
  vp9: {
    id: 'vp9',
    label: 'VP9',
    shortLabel: 'VP9',
    description: '开源高压缩编码',
    webCodecsCapable: true,
  },
  av1: {
    id: 'av1',
    label: 'AV1',
    shortLabel: 'AV1',
    description: '新一代高压缩率编码，编码较慢',
    webCodecsCapable: true,
  },
  vp8: {
    id: 'vp8',
    label: 'VP8',
    shortLabel: 'VP8',
    description: '传统 WebM 编码',
    webCodecsCapable: true,
  },
  prores: {
    id: 'prores',
    label: 'Apple ProRes',
    shortLabel: 'ProRes',
    description: '后期剪辑中间编码（仅 FFmpeg）',
    webCodecsCapable: false,
  },
}

export function isValidExportQuality(value: unknown): value is ExportQuality {
  return typeof value === 'string' && EXPORT_QUALITIES.has(value as ExportQuality)
}

export function isValidExportContainer(value: unknown): value is ExportContainer {
  return typeof value === 'string' && EXPORT_CONTAINER_SET.has(value as ExportContainer)
}

export function isValidExportVideoCodec(value: unknown): value is ExportVideoCodec {
  return typeof value === 'string' && EXPORT_VIDEO_CODEC_SET.has(value as ExportVideoCodec)
}

export function isValidExportEncoderMode(value: unknown): value is ExportEncoderMode {
  return typeof value === 'string' && EXPORT_ENCODER_MODE_SET.has(value as ExportEncoderMode)
}

export function normalizeExportContainer(value: unknown): ExportContainer {
  return isValidExportContainer(value) ? value : 'mp4'
}

export function normalizeExportEncoderMode(value: unknown): ExportEncoderMode {
  return isValidExportEncoderMode(value) ? value : 'auto'
}

export function getSupportedCodecsForContainer(container: ExportContainer): readonly ExportVideoCodec[] {
  return EXPORT_CONTAINER_INFO[container].supportedCodecs
}

export function getDefaultCodecForContainer(container: ExportContainer): ExportVideoCodec {
  return EXPORT_CONTAINER_INFO[container].defaultCodec
}

export function isCodecCompatibleWithContainer(
  container: ExportContainer,
  codec: ExportVideoCodec
): boolean {
  return EXPORT_CONTAINER_INFO[container].supportedCodecs.includes(codec)
}

export function normalizeVideoCodecForContainer(
  container: ExportContainer,
  codec: unknown
): ExportVideoCodec {
  if (isValidExportVideoCodec(codec) && isCodecCompatibleWithContainer(container, codec)) {
    return codec
  }
  return getDefaultCodecForContainer(container)
}

export function inferExportContainerFromPath(filePath: string): ExportContainer | null {
  if (typeof filePath !== 'string') return null
  const lower = filePath.trim().toLowerCase()
  for (const container of EXPORT_CONTAINERS) {
    if (lower.endsWith(EXPORT_CONTAINER_INFO[container].extension)) {
      return container
    }
  }
  return null
}

export function getExportContainerExtension(container: ExportContainer): string {
  return EXPORT_CONTAINER_INFO[container].extension
}

export function getExportContainerMimeType(container: ExportContainer): string {
  return EXPORT_CONTAINER_INFO[container].mimeType
}

export function getExportContainerShortLabel(container: ExportContainer): string {
  return EXPORT_CONTAINER_INFO[container].shortLabel
}

export function getExportVideoCodecLabel(codec: ExportVideoCodec): string {
  return EXPORT_VIDEO_CODEC_INFO[codec].label
}

export function getExportVideoCodecShortLabel(codec: ExportVideoCodec): string {
  return EXPORT_VIDEO_CODEC_INFO[codec].shortLabel
}

export type DirectVideoEncodingTarget = {
  codec: VideoCodec
  quality: Quality
  hardwareAcceleration: 'prefer-hardware' | 'no-preference'
}

const CODEC_BITRATE_FACTORS: Record<ExportVideoCodec, number> = {
  avc: 1.0,
  hevc: 0.7,
  vp9: 0.7,
  av1: 0.55,
  vp8: 1.15,
  prores: 1.0,
}

export function isWebKitBrowserRuntime(): boolean {
  if (typeof navigator === 'undefined') return false
  const userAgent = navigator.userAgent
  return /AppleWebKit/i.test(userAgent) && !/(Chrome|Chromium|CriOS|Edg|OPR)/i.test(userAgent)
}

export function computeNearLosslessBitrate(
  width: number,
  height: number,
  fps: number,
  codec: ExportVideoCodec = 'avc'
): number {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 1920
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 1080
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30
  const referenceBitrate = 30_000_000 * (CODEC_BITRATE_FACTORS[codec] ?? 1.0)
  const pixelScale = Math.pow((safeWidth * safeHeight) / (1920 * 1080), 0.95)
  const raw = Math.ceil((referenceBitrate * pixelScale * safeFps) / 30)
  if (!Number.isFinite(raw)) {
    return 500_000_000
  }
  const minBitrate = Math.round(15_000_000 * (CODEC_BITRATE_FACTORS[codec] ?? 1.0))
  return Math.min(500_000_000, Math.max(minBitrate, raw))
}

export function computeWebKitVideoBitrate(
  quality: ExportQuality,
  width: number,
  height: number,
  fps: number,
  codec: ExportVideoCodec = 'avc'
): number {
  if (quality === 'near-lossless') {
    return computeNearLosslessBitrate(width, height, fps, codec)
  }

  const safeWidth = Number.isFinite(width) && width > 0 ? width : 1920
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 1080
  const qualityScaleMap: Record<'low' | 'high' | 'very-high', number> = {
    low: 0.25,
    high: 0.75,
    'very-high': 1
  }
  const qualityScale = qualityScaleMap[quality] ?? 0.75
  const factor = 0.3 * Math.exp(2.5538 * qualityScale)
  const codecFactor = CODEC_BITRATE_FACTORS[codec] ?? 1.0
  const baseBitrate = 3_000_000 * codecFactor * Math.pow((safeWidth * safeHeight) / (1920 * 1080), 0.95)
  return Math.max(100_000, Math.ceil((baseBitrate * factor) / 1000) * 1000)
}

function getWebKitCandidateCodecStrings(
  codec: ExportVideoCodec,
  width: number,
  height: number
): string[] {
  const exceeds4k = width > 4096 || height > 4096
  switch (codec) {
    case 'avc':
      return exceeds4k
        ? ['avc1.64003c', 'avc1.64003e', 'avc1.4d003c', 'avc1.640034', 'avc1.640033', 'avc1.4d0033', 'avc1.420033']
        : ['avc1.640033', 'avc1.4d0033', 'avc1.420033']
    case 'hevc':
      return exceeds4k
        ? ['hvc1.1.6.L183.B0', 'hvc1.1.6.L180.B0', 'hev1.1.6.L183.B0', 'hev1.1.6.L180.B0', 'hvc1.1.6.L153.B0', 'hev1.1.6.L153.B0']
        : ['hvc1.1.6.L153.B0', 'hvc1.1.6.L150.B0', 'hvc1.1.6.L123.B0', 'hvc1.1.6.L120.B0', 'hev1.1.6.L153.B0', 'hev1.1.6.L123.B0']
    case 'vp9':
      return exceeds4k
        ? ['vp09.00.61.08', 'vp09.00.60.08', 'vp09.00.51.08']
        : ['vp09.00.51.08', 'vp09.00.50.08', 'vp09.00.41.08', 'vp09.00.40.08']
    case 'av1':
      return exceeds4k
        ? ['av01.0.17M.08', 'av01.0.16M.08', 'av01.0.13M.08']
        : ['av01.0.13M.08', 'av01.0.12M.08', 'av01.0.09M.08', 'av01.0.08M.08']
    case 'vp8':
      return ['vp8']
    case 'prores':
    default:
      return []
  }
}

export async function findSupportedWebKitEncoderConfig(params: {
  codec: ExportVideoCodec
  quality: ExportQuality
  width: number
  height: number
  fps: number
}): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined' || !EXPORT_VIDEO_CODEC_INFO[params.codec].webCodecsCapable) {
    return null
  }
  const codecStrings = getWebKitCandidateCodecStrings(params.codec, params.width, params.height)
  if (codecStrings.length === 0) {
    return null
  }

  const bitrate = computeWebKitVideoBitrate(
    params.quality,
    params.width,
    params.height,
    params.fps,
    params.codec
  )
  const bitrates = bitrate > 240_000_000 ? [bitrate, 240_000_000] : [bitrate]
  const extensions: Array<Record<string, unknown>> = params.codec === 'hevc'
    ? [{ hevc: { format: 'hevc' } }, {}]
    : params.codec === 'avc'
      ? [{ avc: { format: 'avc' } }, {}]
      : [{}]

  const configs: VideoEncoderConfig[] = []
  for (const hw of ['prefer-hardware', undefined] as const) {
    for (const ext of extensions) {
      for (const targetBitrate of bitrates) {
        for (const codecString of codecStrings) {
          configs.push({
            codec: codecString,
            width: params.width,
            height: params.height,
            bitrate: targetBitrate,
            framerate: params.fps,
            ...(hw ? { hardwareAcceleration: hw } : {}),
            alpha: 'discard',
            ...ext,
          } as VideoEncoderConfig)
        }
      }
    }
  }

  for (const candidate of configs) {
    try {
      const support = await VideoEncoder.isConfigSupported(candidate)
      if (support.supported && support.config) {
        return support.config
      }
    } catch {
      // Try next profile/level combination
    }
  }
  return null
}

export function createVideoExportQuality(
  quality: ExportQuality,
  width: number,
  height: number,
  fps: number,
  codec: ExportVideoCodec = 'avc'
) {
  const safeQuality: ExportQuality = isValidExportQuality(quality) ? quality : 'very-high'
  if (safeQuality === 'near-lossless') {
    const bitrate = computeNearLosslessBitrate(width, height, fps, codec)

    // Quantizer 0 triggers slow CPU/lossless encoding paths on H.264/HEVC WebCodecs;
    // high VBR keeps hardware encoders fast and visually lossless.
    return new Quality({ bitrate, bitrateMode: 'variable' })
  }

  return new Quality(safeQuality)
}

export async function resolveDirectVideoEncodingTarget(
  width: number,
  height: number,
  fps: number,
  quality: ExportQuality,
  codec: ExportVideoCodec = 'avc'
): Promise<DirectVideoEncodingTarget | null> {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    !Number.isFinite(fps) ||
    width < 16 ||
    width > 7680 ||
    height < 16 ||
    height > 4320 ||
    width % 2 !== 0 ||
    height % 2 !== 0 ||
    fps <= 0 ||
    fps > 120 ||
    !isValidExportQuality(quality) ||
    !isValidExportVideoCodec(codec) ||
    !EXPORT_VIDEO_CODEC_INFO[codec].webCodecsCapable
  ) {
    return null
  }

  const resolvedQuality = createVideoExportQuality(quality, width, height, fps, codec)

  if (isWebKitBrowserRuntime()) {
    const webKitConfig = await findSupportedWebKitEncoderConfig({
      codec,
      quality,
      width,
      height,
      fps,
    })
    if (webKitConfig) {
      return {
        codec,
        quality: resolvedQuality,
        hardwareAcceleration: webKitConfig.hardwareAcceleration === 'prefer-hardware'
          ? 'prefer-hardware'
          : 'no-preference',
      }
    }
    return null
  }

  const nearLosslessBitrate =
    quality === 'near-lossless' ? computeNearLosslessBitrate(width, height, fps, codec) : 0
  const cappedQuality = nearLosslessBitrate > 240_000_000
    ? new Quality({ bitrate: 240_000_000, bitrateMode: 'variable' })
    : null

  const candidates: Array<DirectVideoEncodingTarget> = [
    { codec, quality: resolvedQuality, hardwareAcceleration: 'prefer-hardware' },
    ...(cappedQuality
      ? [{ codec, quality: cappedQuality, hardwareAcceleration: 'prefer-hardware' as const }]
      : []),
    { codec, quality: resolvedQuality, hardwareAcceleration: 'no-preference' },
    ...(cappedQuality
      ? [{ codec, quality: cappedQuality, hardwareAcceleration: 'no-preference' as const }]
      : []),
  ]

  for (const candidate of candidates) {
    const supported = await canEncodeVideo(candidate.codec, {
      width,
      height,
      frameRate: fps,
      quality: candidate.quality,
      hardwareAcceleration: candidate.hardwareAcceleration,
    }).catch(() => false)
    if (supported) {
      return candidate
    }
  }

  return null
}
