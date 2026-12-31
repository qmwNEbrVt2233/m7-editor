import type { DanmakuItem } from '../../core/danmaku/danmaku.ts'
import { normalizeAngle, normalizeColor, roundOpacityValue, validateRange } from '../common/validation.ts'

export type SubtitleFormat = 'srt' | 'lrc' | 'ass' | 'exo'
export type SubtitleFormatInput = 'auto' | SubtitleFormat
export type LrcKaraokeMode = 'strip' | 'split'
export type SubtitlePositionMode = 'bottom-center' | 'center' | 'top-center' | 'preserve-source'

export interface DecodedSubtitleText {
  text: string
  encoding: 'utf-8' | 'utf-16le' | 'utf-16be' | 'shift-jis' | 'gb18030'
  warning?: string
}

export interface SubtitleParseOptions {
  /** LRC 末行或无下一时间戳时的默认生存时长（ms） */
  lrcDefaultDurationMs?: number
  /** LRC 单行最大时长上限（ms，0 表示不限制） */
  lrcMaxDurationMs?: number
  /** 增强 LRC 卡拉 OK 标签 <mm:ss.xx> 处理方式 */
  lrcKaraokeMode?: LrcKaraokeMode
}

export interface ParsedSubtitleCue {
  index: number
  startTime: number
  duration: number
  text: string
  font?: string
  size?: number
  color?: string
  stroke?: boolean
  layer?: number
  startX?: number
  startY?: number
  endX?: number
  endY?: number
  moveDuration?: number
  delay?: number
  zRotate?: number
  opacityFrom?: number
  opacityTo?: number
  anchorMode?: 'top-left' | 'center' | 'ass-align'
  assAlignment?: number
  styleName?: string
}

export interface SubtitleParseResult {
  format: SubtitleFormat
  cues: ParsedSubtitleCue[]
  warnings: string[]
  encoding?: string
  sourceResolution?: { width: number; height: number }
  metadata: {
    title?: string
    artist?: string
    fps?: number
    offsetMs?: number
    hasSourceCoords: boolean
    hasKaraokeTags?: boolean
    styleCount?: number
  }
}

export interface SubtitleConvertOptions {
  screenWidth: number
  screenHeight: number
  defaultFont: string
  defaultSize: number
  defaultColor: string
  defaultStroke: boolean
  positionMode: SubtitlePositionMode
  scaleFromSourceResolution: boolean
  overrideSourceStyle?: boolean
  timeOffsetMs: number
  alignEarliestToMs?: number
  splitMultiline: boolean
  allowNegativeCoords?: boolean
}

export interface SubtitleConvertResult {
  danmakus: DanmakuItem[]
  warnings: string[]
  minStartTime: number
  maxEndTime: number
}

const NAMED_HTML_COLORS: Record<string, string> = {
  white: '#FFFFFF',
  black: '#000000',
  red: '#FF0000',
  green: '#008000',
  lime: '#00FF00',
  blue: '#0000FF',
  yellow: '#FFFF00',
  cyan: '#00FFFF',
  aqua: '#00FFFF',
  magenta: '#FF00FF',
  fuchsia: '#FF00FF',
  orange: '#FFA500',
  pink: '#FFC0CB',
  purple: '#800080',
  violet: '#EE82EE',
  gold: '#FFD700',
  silver: '#C0C0C0',
  gray: '#808080',
  grey: '#808080',
  skyblue: '#87CEEB',
  deepskyblue: '#00BFFF'
}

function normalizeLineEndings(text: string): string {
  return text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
}

function parseHtmlColorValue(raw: string): string | null {
  const cleaned = raw.trim().replace(/^['"]|['"]$/g, '').trim()
  if (!cleaned) return null
  const named = NAMED_HTML_COLORS[cleaned.toLowerCase()]
  if (named) return named
  if (/^[0-9a-fA-F]{6}$/.test(cleaned) || /^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return normalizeColor(`#${cleaned}`)
  }
  return normalizeColor(cleaned)
}

function tryDecodeWithLabel(bytes: Uint8Array, label: string, fatal: boolean): string | null {
  try {
    return new TextDecoder(label, { fatal }).decode(bytes)
  } catch {
    return null
  }
}

/**
 * 将原始字节数组解码为文本，自动处理 UTF-8 / UTF-16 BOM / Shift-JIS（AviUtl EXO）/ GB18030
 */
export function decodeSubtitleBytes(bytes: Uint8Array, fileName = ''): DecodedSubtitleText {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    const decoded = new TextDecoder('utf-8').decode(bytes.subarray(3))
    return { text: decoded, encoding: 'utf-8' }
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    const decoded = new TextDecoder('utf-16le').decode(bytes.subarray(2))
    return { text: decoded, encoding: 'utf-16le' }
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const decoded = new TextDecoder('utf-16be').decode(bytes.subarray(2))
    return { text: decoded, encoding: 'utf-16be' }
  }

  const utf8Strict = tryDecodeWithLabel(bytes, 'utf-8', true)
  if (utf8Strict !== null) {
    return { text: utf8Strict, encoding: 'utf-8' }
  }

  const lowerName = fileName.trim().toLowerCase()
  const isExoExt = lowerName.endsWith('.exo')

  if (isExoExt) {
    const sjis = tryDecodeWithLabel(bytes, 'shift-jis', false)
    if (sjis !== null) {
      return {
        text: sjis,
        encoding: 'shift-jis',
        warning: '文件不是有效 UTF-8，已自动按 Shift-JIS (AviUtl 默认编码) 解码'
      }
    }
  }

  // 非 .exo 文件也先试探 Shift-JIS 是否包含 AviUtl 特征
  const sjisProbe = tryDecodeWithLabel(bytes, 'shift-jis', true)
  if (sjisProbe !== null && (/\[exedit\]/i.test(sjisProbe) || /_name=テキスト/.test(sjisProbe))) {
    return {
      text: sjisProbe,
      encoding: 'shift-jis',
      warning: '检测到非 UTF-8 编码的 AviUtl EXO 文件，已自动按 Shift-JIS 解码'
    }
  }

  const gb18030 = tryDecodeWithLabel(bytes, 'gb18030', true)
  if (gb18030 !== null) {
    return {
      text: gb18030,
      encoding: 'gb18030',
      warning: '文件不是有效 UTF-8，已自动按 GB18030/GBK 解码'
    }
  }

  const sjisFallback = tryDecodeWithLabel(bytes, 'shift-jis', false)
  if (sjisFallback !== null) {
    return {
      text: sjisFallback,
      encoding: 'shift-jis',
      warning: '文件不是有效 UTF-8，已回退按 Shift-JIS 解码'
    }
  }

  return {
    text: new TextDecoder('utf-8', { fatal: false }).decode(bytes),
    encoding: 'utf-8',
    warning: '文件包含无效 UTF-8 字节，已尽力按 UTF-8 容错解码'
  }
}

/**
 * 结合文件扩展名与内容特征自动识别字幕/工程格式
 */
export function detectSubtitleFormat(text: string, fileName = ''): SubtitleFormat | null {
  const normalized = normalizeLineEndings(text || '')
  const lowerName = fileName.trim().toLowerCase()

  // 1. 强内容特征优先识别（适用于粘贴文本或改名文件）
  if (/^\s*\[exedit\]/im.test(normalized) || (/^\s*\[\d+\]\s*$/m.test(normalized) && /^\s*\[\d+\.0\]\s*$/m.test(normalized))) {
    return 'exo'
  }
  if (
    /^\s*\[Script Info\]/im.test(normalized) ||
    /^\s*\[V4\+? Styles\]/im.test(normalized) ||
    /^\s*Dialogue\s*:/im.test(normalized)
  ) {
    return 'ass'
  }
  if (/\d{1,3}:\d{2}:\d{2}[,.]\d{1,3}\s*-->\s*\d{1,3}:\d{2}:\d{2}[,.]\d{1,3}/.test(normalized)) {
    return 'srt'
  }

  // 2. 扩展名辅助
  if (lowerName.endsWith('.exo')) return 'exo'
  if (lowerName.endsWith('.ass') || lowerName.endsWith('.ssa')) return 'ass'
  if (lowerName.endsWith('.srt')) return 'srt'
  if (lowerName.endsWith('.lrc')) return 'lrc'

  // 3. LRC 时间标签特征
  if (/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/.test(normalized)) {
    return 'lrc'
  }

  return null
}

function parseHmsMs(h: string, m: string, s: string, frac: string): number {
  const hours = Number.parseInt(h, 10)
  const minutes = Number.parseInt(m, 10)
  const seconds = Number.parseInt(s, 10)
  const ms = Number.parseInt(frac.padEnd(3, '0').slice(0, 3), 10)
  return hours * 3600000 + minutes * 60000 + seconds * 1000 + ms
}

function parseLrcTimestamp(minStr: string, secStr: string, fracStr?: string): number {
  const minutes = Number.parseInt(minStr, 10)
  const seconds = Number.parseInt(secStr, 10)
  const ms = fracStr ? Number.parseInt(fracStr.padEnd(3, '0').slice(0, 3), 10) : 0
  return minutes * 60000 + seconds * 1000 + ms
}

/**
 * 解析 SRT 字幕文本
 */
export function parseSrt(rawText: string, _options?: SubtitleParseOptions): SubtitleParseResult {
  const text = normalizeLineEndings(rawText)
  const lines = text.split('\n')
  const cues: ParsedSubtitleCue[] = []
  const warnings: string[] = []
  const timeRangeRegex = /^\s*(\d{1,3}):(\d{1,2}):(\d{1,2})[,.](\d{1,3})\s*-->\s*(\d{1,3}):(\d{1,2}):(\d{1,2})[,.](\d{1,3})(?:\s+.*)?$/

  let current: { startMs: number; endMs: number; textLines: string[] } | null = null
  let skippedInvalidTiming = 0

  const flushCurrent = () => {
    if (!current) return
    const blockStartMs = current.startMs
    const blockDuration = current.endMs - current.startMs
    while (current.textLines.length > 0 && current.textLines[current.textLines.length - 1].trim() === '') {
      current.textLines.pop()
    }
    while (current.textLines.length > 0 && current.textLines[0].trim() === '') {
      current.textLines.shift()
    }
    const rawBody = current.textLines.join('\n')
    current = null

    if (!rawBody.trim()) return

    // 提取 <font color="..."> 中的颜色
    let extractedColor: string | undefined
    const fontColorMatch = rawBody.match(/<font\b[^>]*\bcolor\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i)
    if (fontColorMatch) {
      const candidate = fontColorMatch[1] || fontColorMatch[2] || fontColorMatch[3] || ''
      const parsedColor = parseHtmlColorValue(candidate)
      if (parsedColor) {
        extractedColor = parsedColor
      }
    }

    // 清理基础 HTML 标签与 SubRip 扩展标签，保留换行
    const cleaned = decodeHtmlEntities(
      rawBody
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/?(?:i|b|u|s|font|span|ruby|rt|rp)\b[^>]*>/gi, '')
        .replace(/\{\\[^}]*\}/g, '')
    )
      .split('\n')
      .map((line) => line.replace(/\s+$/, ''))
      .join('\n')
      .trim()

    if (!cleaned) return

    let duration = blockDuration
    if (duration <= 0) {
      skippedInvalidTiming += 1
      duration = 2000
    }

    cues.push({
      index: cues.length + 1,
      startTime: Math.max(0, Math.round(blockStartMs)),
      duration: Math.max(100, Math.round(duration)),
      text: cleaned,
      ...(extractedColor ? { color: extractedColor } : {})
    })
  }

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const match = line.match(timeRangeRegex)
    if (match) {
      if (current) {
        // 如果上一条末尾混入了当前条的纯数字序号行，先剥离
        while (current.textLines.length > 0 && current.textLines[current.textLines.length - 1].trim() === '') {
          current.textLines.pop()
        }
        if (current.textLines.length > 0 && /^\s*\d+\s*$/.test(current.textLines[current.textLines.length - 1])) {
          current.textLines.pop()
        }
        flushCurrent()
      }

      const startMs = parseHmsMs(match[1], match[2], match[3], match[4])
      const endMs = parseHmsMs(match[5], match[6], match[7], match[8])
      current = { startMs, endMs, textLines: [] }
      continue
    }

    if (current) {
      if (line.trim() === '') {
        flushCurrent()
      } else {
        current.textLines.push(line)
      }
    }
  }

  if (current) {
    flushCurrent()
  }

  if (skippedInvalidTiming > 0) {
    warnings.push(`有 ${skippedInvalidTiming} 条 SRT 字幕结束时间不大于开始时间，已自动回退为 2000ms`)
  }

  cues.sort((a, b) => a.startTime - b.startTime || a.index - b.index)
  cues.forEach((cue, idx) => {
    cue.index = idx + 1
  })

  return {
    format: 'srt',
    cues,
    warnings,
    metadata: {
      hasSourceCoords: false
    }
  }
}

interface RawLrcLineEntry {
  startTime: number
  rawLyric: string
  order: number
  lineBaseTime: number
  isEmptyMarker: boolean
}

/**
 * 解析 LRC 歌词文本（支持多时间戳、增强卡拉 OK 标签 <mm:ss.xx> 与 [offset:] 元数据）
 */
export function parseLrc(rawText: string, options: SubtitleParseOptions = {}): SubtitleParseResult {
  const text = normalizeLineEndings(rawText)
  const lines = text.split('\n')
  const defaultDurationMs = Math.max(100, Math.round(options.lrcDefaultDurationMs ?? 3000))
  const maxDurationMs = Math.max(0, Math.round(options.lrcMaxDurationMs ?? 8000))
  const karaokeMode: LrcKaraokeMode = options.lrcKaraokeMode === 'split' ? 'split' : 'strip'

  const warnings: string[] = []
  let title: string | undefined
  let artist: string | undefined
  let offsetMs = 0
  let hasOffsetTag = false
  let hasKaraokeTags = false

  const entries: RawLrcLineEntry[] = []
  const metaTagRegex = /^\s*\[([a-zA-Z]+)\s*:\s*([^\]]*)\]\s*$/
  const timeTagGlobalRegex = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g
  const karaokeTagRegex = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g

  // 先扫描元数据，确保 [offset:] 无论位于文件顶部或底部都能统一生效
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const metaMatch = trimmed.match(metaTagRegex)
    if (metaMatch) {
      const key = metaMatch[1].toLowerCase()
      const val = metaMatch[2].trim()
      if (key === 'ti' && val) title = val
      else if (key === 'ar' && val) artist = val
      else if (key === 'offset') {
        const parsedOffset = Number(val)
        if (Number.isFinite(parsedOffset)) {
          offsetMs = Math.round(parsedOffset)
          hasOffsetTag = true
        }
      }
    }
  }

  if (hasOffsetTag && offsetMs !== 0) {
    warnings.push(`检测到 LRC [offset:${offsetMs > 0 ? '+' : ''}${offsetMs}] 标签，已按标准 LRC 规范应用时间偏移（${offsetMs > 0 ? '提前' : '延后'} ${Math.abs(offsetMs)}ms）`)
  }

  let orderCounter = 0
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) continue
    if (metaTagRegex.test(trimmed)) continue

    timeTagGlobalRegex.lastIndex = 0
    const timestamps: number[] = []
    let match: RegExpExecArray | null
    while ((match = timeTagGlobalRegex.exec(trimmed)) !== null) {
      timestamps.push(parseLrcTimestamp(match[1], match[2], match[3]))
    }
    if (timestamps.length === 0) continue

    const lyricBody = trimmed.replace(timeTagGlobalRegex, '').trim()
    karaokeTagRegex.lastIndex = 0
    if (karaokeTagRegex.test(lyricBody)) {
      hasKaraokeTags = true
    }

    const baseTime = timestamps[0]
    for (const rawTs of timestamps) {
      // 标准 LRC 规范：正 offset 表示提前歌词显示（time - offset），负 offset 表示延后
      const adjustedStart = Math.max(0, rawTs - offsetMs)
      entries.push({
        startTime: adjustedStart,
        rawLyric: lyricBody,
        order: orderCounter++,
        lineBaseTime: Math.max(0, baseTime - offsetMs),
        isEmptyMarker: lyricBody.length === 0
      })
    }
  }

  entries.sort((a, b) => a.startTime - b.startTime || a.order - b.order)

  const cues: ParsedSubtitleCue[] = []
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]
    if (entry.isEmptyMarker) continue

    // 查找下一个 startTime 严格大于当前条目的时间戳（兼容同时间戳双语歌词与空结束标记行）
    let nextDistinctTime: number | null = null
    for (let j = i + 1; j < entries.length; j += 1) {
      if (entries[j].startTime > entry.startTime) {
        nextDistinctTime = entries[j].startTime
        break
      }
    }

    let lineDuration = nextDistinctTime !== null
      ? nextDistinctTime - entry.startTime
      : defaultDurationMs
    if (maxDurationMs > 0 && lineDuration > maxDurationMs) {
      lineDuration = maxDurationMs
    }
    lineDuration = Math.max(100, Math.round(lineDuration))

    karaokeTagRegex.lastIndex = 0
    const hasLineKaraoke = karaokeTagRegex.test(entry.rawLyric)

    if (hasLineKaraoke && karaokeMode === 'split') {
      const shiftForRepeat = entry.startTime - entry.lineBaseTime
      const segments: Array<{ startTime: number; text: string }> = []
      karaokeTagRegex.lastIndex = 0
      let cursor = 0
      let currentStart = entry.startTime
      let kMatch: RegExpExecArray | null

      while ((kMatch = karaokeTagRegex.exec(entry.rawLyric)) !== null) {
        const piece = entry.rawLyric.slice(cursor, kMatch.index)
        if (piece.trim()) {
          segments.push({ startTime: currentStart, text: piece.trim() })
        }
        const tagRawMs = parseLrcTimestamp(kMatch[1], kMatch[2], kMatch[3])
        currentStart = Math.max(0, tagRawMs - offsetMs + shiftForRepeat)
        cursor = kMatch.index + kMatch[0].length
      }
      const tail = entry.rawLyric.slice(cursor)
      if (tail.trim()) {
        segments.push({ startTime: currentStart, text: tail.trim() })
      }

      const lineEnd = entry.startTime + lineDuration
      for (let s = 0; s < segments.length; s += 1) {
        const seg = segments[s]
        const nextSegStart = s + 1 < segments.length ? segments[s + 1].startTime : lineEnd
        let segDur = nextSegStart > seg.startTime ? nextSegStart - seg.startTime : Math.min(defaultDurationMs, 500)
        if (maxDurationMs > 0 && segDur > maxDurationMs) {
          segDur = maxDurationMs
        }
        cues.push({
          index: cues.length + 1,
          startTime: Math.max(0, Math.round(seg.startTime)),
          duration: Math.max(50, Math.round(segDur)),
          text: seg.text
        })
      }
    } else {
      const cleaned = entry.rawLyric.replace(karaokeTagRegex, '').trim()
      if (!cleaned) continue
      cues.push({
        index: cues.length + 1,
        startTime: Math.max(0, Math.round(entry.startTime)),
        duration: lineDuration,
        text: cleaned
      })
    }
  }

  cues.sort((a, b) => a.startTime - b.startTime || a.index - b.index)
  cues.forEach((cue, idx) => {
    cue.index = idx + 1
  })

  return {
    format: 'lrc',
    cues,
    warnings,
    metadata: {
      title,
      artist,
      offsetMs: hasOffsetTag ? offsetMs : undefined,
      hasSourceCoords: false,
      hasKaraokeTags
    }
  }
}

interface AssStyleDef {
  name: string
  fontName?: string
  fontSize?: number
  color?: string
  alpha?: number
  stroke?: boolean
  alignment?: number
}

function convertSsaAlignmentToAss(ssaAlign: number): number {
  switch (ssaAlign) {
    case 1: return 1
    case 2: return 2
    case 3: return 3
    case 5: return 7
    case 6: return 8
    case 7: return 9
    case 9: return 4
    case 10: return 5
    case 11: return 6
    default: return 2
  }
}

function parseAssColor(raw: string): { hex: string; opacity?: number } | null {
  const trimmed = raw.trim()
  if (!trimmed) return null

  const hexMatch = trimmed.match(/^&H([0-9a-fA-F]{1,8})&?$/i)
  if (hexMatch) {
    const digits = hexMatch[1]
    if (digits.length > 6) {
      const padded = digits.padStart(8, '0')
      const aa = Number.parseInt(padded.slice(0, 2), 16)
      const bb = padded.slice(2, 4)
      const gg = padded.slice(4, 6)
      const rr = padded.slice(6, 8)
      const opacity = roundOpacityValue(1 - aa / 255)
      return { hex: `#${rr}${gg}${bb}`.toUpperCase(), opacity }
    }
    const padded = digits.padStart(6, '0')
    const bb = padded.slice(0, 2)
    const gg = padded.slice(2, 4)
    const rr = padded.slice(4, 6)
    return { hex: `#${rr}${gg}${bb}`.toUpperCase() }
  }

  // SSA 十进制 BGR 颜色
  if (/^-?\d+$/.test(trimmed)) {
    const num = Number.parseInt(trimmed, 10)
    if (Number.isFinite(num)) {
      const unsigned = (num >>> 0) & 0xffffff
      const bb = ((unsigned >> 16) & 0xff).toString(16).padStart(2, '0')
      const gg = ((unsigned >> 8) & 0xff).toString(16).padStart(2, '0')
      const rr = (unsigned & 0xff).toString(16).padStart(2, '0')
      return { hex: `#${rr}${gg}${bb}`.toUpperCase() }
    }
  }

  return null
}

function parseAssAlphaTag(raw: string): number | null {
  const match = raw.trim().match(/^&H([0-9a-fA-F]{1,2})&?$/i)
  if (!match) return null
  const alphaByte = Number.parseInt(match[1], 16)
  if (!Number.isFinite(alphaByte)) return null
  return roundOpacityValue(1 - validateRange(alphaByte, 0, 255) / 255)
}

function stripAssTransformTags(block: string): string {
  // 移除 \t(...) 动画变换块，防止内部标签干扰静态基础属性提取
  let result = ''
  let i = 0
  while (i < block.length) {
    if (block[i] === '\\' && block[i + 1] === 't' && block[i + 2] === '(') {
      let depth = 1
      i += 3
      while (i < block.length && depth > 0) {
        if (block[i] === '(') depth += 1
        else if (block[i] === ')') depth -= 1
        i += 1
      }
      continue
    }
    result += block[i]
    i += 1
  }
  return result
}

function splitByCommaLimit(line: string, columnCount: number): string[] {
  if (columnCount <= 1) return [line]
  const result: string[] = []
  let start = 0
  for (let i = 0; i < columnCount - 1; i += 1) {
    const commaIdx = line.indexOf(',', start)
    if (commaIdx === -1) {
      result.push(line.slice(start))
      return result
    }
    result.push(line.slice(start, commaIdx))
    start = commaIdx + 1
  }
  result.push(line.slice(start))
  return result
}

function parseAssTime(raw: string): number | null {
  const match = raw.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})[.:](\d{1,3})$/)
  if (!match) return null
  return parseHmsMs(match[1], match[2], match[3], match[4])
}

/**
 * 解析 ASS / SSA 字幕文本
 */
export function parseAss(rawText: string, _options?: SubtitleParseOptions): SubtitleParseResult {
  const text = normalizeLineEndings(rawText)
  const lines = text.split('\n')
  const warnings: string[] = []

  let currentSection = ''
  let playResX: number | undefined
  let playResY: number | undefined
  let title: string | undefined

  let styleFormat: string[] = []
  let isSsaV4Styles = false
  const styles = new Map<string, AssStyleDef>()

  let eventFormat: string[] = []
  const cues: ParsedSubtitleCue[] = []
  let skippedVectorDrawings = 0
  let bidirectionalFadeCount = 0
  let hasSourceCoords = false

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line || line.startsWith(';')) continue

    const sectionMatch = line.match(/^\[([^\]]+)\]$/)
    if (sectionMatch) {
      currentSection = sectionMatch[1].trim().toLowerCase()
      if (currentSection === 'v4 styles') isSsaV4Styles = true
      if (currentSection === 'v4+ styles') isSsaV4Styles = false
      continue
    }

    if (currentSection === 'script info') {
      const kv = line.match(/^([^:]+):\s*(.*)$/)
      if (!kv) continue
      const key = kv[1].trim().toLowerCase()
      const val = kv[2].trim()
      if (key === 'playresx') {
        const n = Number(val)
        if (Number.isFinite(n) && n > 0) playResX = Math.round(n)
      } else if (key === 'playresy') {
        const n = Number(val)
        if (Number.isFinite(n) && n > 0) playResY = Math.round(n)
      } else if (key === 'title' && val) {
        title = val
      }
      continue
    }

    if (currentSection === 'v4+ styles' || currentSection === 'v4 styles') {
      if (/^Format\s*:/i.test(line)) {
        styleFormat = line.replace(/^Format\s*:/i, '').split(',').map((s) => s.trim().toLowerCase())
        continue
      }
      if (/^Style\s*:/i.test(line)) {
        const body = line.replace(/^Style\s*:/i, '').trim()
        const columns = styleFormat.length > 0 ? styleFormat : [
          'name', 'fontname', 'fontsize', 'primarycolour', 'secondarycolour',
          'outlinecolour', 'backcolour', 'bold', 'italic', 'underline', 'strikeout',
          'scalex', 'scaley', 'spacing', 'angle', 'borderstyle', 'outline', 'shadow',
          'alignment', 'marginl', 'marginr', 'marginv', 'encoding'
        ]
        const vals = splitByCommaLimit(body, columns.length).map((v) => v.trim())
        const getCol = (colName: string): string => {
          const idx = columns.indexOf(colName)
          return idx >= 0 ? (vals[idx] ?? '') : ''
        }
        const styleName = getCol('name')
        if (!styleName) continue
        const fontName = getCol('fontname').replace(/^@/, '').trim() || undefined
        const fontSizeNum = Number(getCol('fontsize'))
        const primaryParsed = parseAssColor(getCol('primarycolour'))
        const outlineNum = Number(getCol('outline'))
        const alignNum = Number(getCol('alignment'))

        const styleDef: AssStyleDef = {
          name: styleName,
          fontName,
          fontSize: Number.isFinite(fontSizeNum) && fontSizeNum > 0 ? fontSizeNum : undefined,
          color: primaryParsed?.hex,
          alpha: primaryParsed?.opacity,
          stroke: Number.isFinite(outlineNum) ? outlineNum > 0 : undefined,
          alignment: Number.isFinite(alignNum)
            ? (isSsaV4Styles ? convertSsaAlignmentToAss(alignNum) : alignNum)
            : 2
        }
        styles.set(styleName.toLowerCase(), styleDef)
      }
      continue
    }

    if (currentSection === 'events') {
      if (/^Format\s*:/i.test(line)) {
        eventFormat = line.replace(/^Format\s*:/i, '').split(',').map((s) => s.trim().toLowerCase())
        continue
      }
      if (!/^Dialogue\s*:/i.test(line)) continue

      const body = line.replace(/^Dialogue\s*:/i, '').trim()
      const columns = eventFormat.length > 0
        ? eventFormat
        : ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text']
      const vals = splitByCommaLimit(body, columns.length)
      const getCol = (colName: string): string => {
        const idx = columns.indexOf(colName)
        return idx >= 0 ? (vals[idx] ?? '').trim() : ''
      }
      const textColIdx = columns.indexOf('text')
      const rawDialogueText = textColIdx >= 0 ? (vals[textColIdx] ?? '') : ''

      const startMs = parseAssTime(getCol('start'))
      const endMs = parseAssTime(getCol('end'))
      if (startMs === null || endMs === null) continue
      const duration = Math.max(10, Math.round(endMs - startMs))

      const layerNum = Number.parseInt(getCol('layer'), 10)
      const styleName = getCol('style')
      const styleDef = styles.get(styleName.toLowerCase())

      // 提取所有 {...} 覆写标签块
      const overrideBlocks: string[] = []
      const blockRegex = /\{([^}]*)\}/g
      let bMatch: RegExpExecArray | null
      while ((bMatch = blockRegex.exec(rawDialogueText)) !== null) {
        overrideBlocks.push(bMatch[1])
      }

      // 检测矢量绘图指令 \p1 ~ \p9（非文本内容，跳过并告警）
      const isVectorDrawing = overrideBlocks.some((blk) => /\\p[1-9]\b/.test(stripAssTransformTags(blk)))
      if (isVectorDrawing) {
        skippedVectorDrawings += 1
        continue
      }

      let posStartX: number | undefined
      let posStartY: number | undefined
      let posEndX: number | undefined
      let posEndY: number | undefined
      let moveDuration: number | undefined
      let delay: number | undefined
      let overrideColor: string | undefined
      let overrideSize: number | undefined
      let overrideFont: string | undefined
      let overrideStroke: boolean | undefined
      let overrideZRotate: number | undefined
      let overrideAlpha: number | undefined
      let overrideAlign: number | undefined
      let fadT1: number | undefined
      let fadT2: number | undefined

      for (const rawBlock of overrideBlocks) {
        const block = stripAssTransformTags(rawBlock)

        // \pos(x,y)
        if (posStartX === undefined) {
          const posMatch = block.match(/\\pos\(\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*\)/i)
          if (posMatch) {
            posStartX = Number(posMatch[1])
            posStartY = Number(posMatch[2])
            posEndX = posStartX
            posEndY = posStartY
            moveDuration = 0
            delay = 0
          }
        }

        // \move(x1,y1,x2,y2[,t1,t2])
        if (posStartX === undefined) {
          const moveMatch = block.match(
            /\\move\(\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)(?:\s*,\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?))?\s*\)/i
          )
          if (moveMatch) {
            posStartX = Number(moveMatch[1])
            posStartY = Number(moveMatch[2])
            posEndX = Number(moveMatch[3])
            posEndY = Number(moveMatch[4])
            if (moveMatch[5] !== undefined && moveMatch[6] !== undefined) {
              const t1 = Number(moveMatch[5])
              const t2 = Number(moveMatch[6])
              delay = Math.max(0, Math.round(t1))
              moveDuration = Math.max(0, Math.round(t2 - t1))
            } else {
              delay = 0
              moveDuration = duration
            }
          }
        }

        // \c&HBBGGRR& 或 \1c&HBBGGRR&
        if (overrideColor === undefined) {
          const colorMatch = block.match(/\\1?c(&H[0-9a-fA-F]{1,8}&?)/i)
          if (colorMatch) {
            const parsed = parseAssColor(colorMatch[1])
            if (parsed) overrideColor = parsed.hex
          }
        }

        // \fs<size>（避免误匹配 \fscx / \fscy / \fsp）
        if (overrideSize === undefined) {
          const fsMatch = block.match(/\\fs(\d+(?:\.\d+)?)/i)
          if (fsMatch) {
            const parsed = Number(fsMatch[1])
            if (Number.isFinite(parsed) && parsed > 0) overrideSize = parsed
          }
        }

        // \fn<fontname>
        if (overrideFont === undefined) {
          const fnMatch = block.match(/\\fn([^\\}]+)/i)
          if (fnMatch) {
            const fontName = fnMatch[1].replace(/^@/, '').trim()
            if (fontName) overrideFont = fontName
          }
        }

        // \bord<num>
        if (overrideStroke === undefined) {
          const bordMatch = block.match(/\\bord(\d+(?:\.\d+)?)/i)
          if (bordMatch) {
            overrideStroke = Number(bordMatch[1]) > 0
          }
        }

        // \frz<deg> 或 \fr<deg>（ASS 正值逆时针，M7 正值顺时针，需取反）
        if (overrideZRotate === undefined) {
          const frzMatch = block.match(/\\frz?([+-]?\d+(?:\.\d+)?)/i)
          if (frzMatch) {
            const deg = Number(frzMatch[1])
            if (Number.isFinite(deg)) {
              overrideZRotate = Math.round(normalizeAngle(-deg))
            }
          }
        }

        // \alpha&HAA& 或 \1a&HAA&
        if (overrideAlpha === undefined) {
          const alphaMatch = block.match(/\\(?:alpha|1a)(&H[0-9a-fA-F]{1,2}&?)/i)
          if (alphaMatch) {
            const parsed = parseAssAlphaTag(alphaMatch[1])
            if (parsed !== null) overrideAlpha = parsed
          }
        }

        // \fad(t1,t2)
        if (fadT1 === undefined) {
          const fadMatch = block.match(/\\fad\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\)/i)
          if (fadMatch) {
            fadT1 = Number(fadMatch[1])
            fadT2 = Number(fadMatch[2])
          }
        }

        // \an<1-9> 或 \a<1-11>
        if (overrideAlign === undefined) {
          const anMatch = block.match(/\\an([1-9])\b/i)
          if (anMatch) {
            overrideAlign = Number.parseInt(anMatch[1], 10)
          } else {
            const aMatch = block.match(/\\a(1[01]|[1-9])\b/i)
            if (aMatch) {
              overrideAlign = convertSsaAlignmentToAss(Number.parseInt(aMatch[1], 10))
            }
          }
        }
      }

      // 清理所有 {...} 标签，并转换 \N / \n / \h
      const cleanedText = rawDialogueText
        .replace(/\{[^}]*\}/g, '')
        .replace(/\\N/g, '\n')
        .replace(/\\n/g, '\n')
        .replace(/\\h/g, ' ')
        .trim()

      if (!cleanedText) continue

      const baseOpacity = overrideAlpha ?? styleDef?.alpha ?? 1
      let opacityFrom = baseOpacity
      let opacityTo = baseOpacity
      if (fadT1 !== undefined && fadT2 !== undefined) {
        if (fadT1 > 0 && fadT2 <= 0) {
          opacityFrom = 0
          opacityTo = baseOpacity
        } else if (fadT1 <= 0 && fadT2 > 0) {
          opacityFrom = baseOpacity
          opacityTo = 0
        } else if (fadT1 > 0 && fadT2 > 0) {
          bidirectionalFadeCount += 1
          if (fadT1 >= fadT2) {
            opacityFrom = 0
            opacityTo = baseOpacity
          } else {
            opacityFrom = baseOpacity
            opacityTo = 0
          }
        }
      }

      const hasCoords = posStartX !== undefined && posStartY !== undefined
      if (hasCoords) hasSourceCoords = true

      cues.push({
        index: cues.length + 1,
        startTime: Math.max(0, Math.round(startMs)),
        duration,
        text: cleanedText,
        font: overrideFont ?? styleDef?.fontName,
        size: overrideSize ?? styleDef?.fontSize,
        color: overrideColor ?? styleDef?.color,
        stroke: overrideStroke ?? styleDef?.stroke,
        layer: Number.isFinite(layerNum) && layerNum >= 0 ? layerNum : 0,
        ...(hasCoords
          ? {
              startX: posStartX,
              startY: posStartY,
              endX: posEndX ?? posStartX,
              endY: posEndY ?? posStartY,
              moveDuration: moveDuration ?? 0,
              delay: delay ?? 0,
              anchorMode: 'ass-align' as const
            }
          : {}),
        assAlignment: overrideAlign ?? styleDef?.alignment ?? 2,
        zRotate: overrideZRotate ?? 0,
        opacityFrom: roundOpacityValue(opacityFrom),
        opacityTo: roundOpacityValue(opacityTo),
        styleName
      })
    }
  }

  if (skippedVectorDrawings > 0) {
    warnings.push(`已跳过 ${skippedVectorDrawings} 条 ASS 矢量绘图（\\p）指令行（M7 仅支持文本弹幕）`)
  }
  if (bidirectionalFadeCount > 0) {
    warnings.push(`有 ${bidirectionalFadeCount} 条 ASS 字幕同时包含淡入与淡出 \\fad(t1,t2)，已按 M7 线性透明度近似映射`)
  }

  cues.sort((a, b) => a.startTime - b.startTime || (a.layer ?? 0) - (b.layer ?? 0) || a.index - b.index)
  cues.forEach((cue, idx) => {
    cue.index = idx + 1
  })

  return {
    format: 'ass',
    cues,
    warnings,
    sourceResolution: playResX && playResY ? { width: playResX, height: playResY } : undefined,
    metadata: {
      title,
      hasSourceCoords,
      styleCount: styles.size
    }
  }
}

/**
 * 解码 AviUtl EXO 文本对象中的 UTF-16LE 十六进制编码字段
 */
export function decodeExoUtf16LeHex(hex: string): string {
  const cleaned = hex.trim().replace(/\s+/g, '')
  if (!cleaned) return ''
  const codeUnits: number[] = []
  for (let i = 0; i + 3 < cleaned.length; i += 4) {
    const lo = Number.parseInt(cleaned.slice(i, i + 2), 16)
    const hi = Number.parseInt(cleaned.slice(i + 2, i + 4), 16)
    if (Number.isNaN(lo) || Number.isNaN(hi)) break
    const unit = lo | (hi << 8)
    if (unit === 0) break
    codeUnits.push(unit)
  }
  return String.fromCharCode(...codeUnits).replace(/\r\n/g, '\n').replace(/\r/g, '\n')
}

interface ExoTrackValue {
  start: number
  end: number
  animated: boolean
}

function parseExoTrackValue(raw: string | undefined, fallback: number): ExoTrackValue {
  if (!raw || !raw.trim()) {
    return { start: fallback, end: fallback, animated: false }
  }
  const parts = raw.split(',').map((s) => s.trim())
  const start = Number.parseFloat(parts[0])
  if (!Number.isFinite(start)) {
    return { start: fallback, end: fallback, animated: false }
  }
  if (parts.length < 2) {
    return { start, end: start, animated: false }
  }
  const end = Number.parseFloat(parts[1])
  if (!Number.isFinite(end)) {
    return { start, end: start, animated: false }
  }
  const modeVal = parts.length >= 3 ? Number.parseFloat(parts[2]) : 1
  const animated = (Number.isFinite(modeVal) ? modeVal !== 0 : true) && Math.abs(end - start) > 1e-6
  return {
    start,
    end: animated ? end : start,
    animated
  }
}

function getExoField(section: Record<string, string>, keys: string[]): string | undefined {
  for (const key of keys) {
    if (section[key] !== undefined) return section[key]
  }
  return undefined
}

/**
 * 解析 AviUtl EXO 工程文件文本（需先完成 Shift-JIS / UTF-8 字节解码）
 */
export function parseExo(rawText: string, _options?: SubtitleParseOptions): SubtitleParseResult {
  const text = normalizeLineEndings(rawText)
  const lines = text.split('\n')
  const warnings: string[] = []

  const sections = new Map<string, Record<string, string>>()
  let currentSectionName: string | null = null

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith(';')) continue
    const headerMatch = trimmed.match(/^\[([^\]]+)\]$/)
    if (headerMatch) {
      currentSectionName = headerMatch[1].trim()
      if (!sections.has(currentSectionName)) {
        sections.set(currentSectionName, {})
      }
      continue
    }
    if (currentSectionName !== null) {
      const eqIdx = rawLine.indexOf('=')
      if (eqIdx > 0) {
        const key = rawLine.slice(0, eqIdx).trim()
        const val = rawLine.slice(eqIdx + 1).trim()
        sections.get(currentSectionName)![key] = val
      }
    }
  }

  const exedit = sections.get('exedit') ?? sections.get('EXEDIT') ?? {}
  const width = Math.max(1, Math.round(Number(exedit.width) || 1920))
  const height = Math.max(1, Math.round(Number(exedit.height) || 1080))
  const rate = Number(exedit.rate) > 0 ? Number(exedit.rate) : 30
  const scale = Number(exedit.scale) > 0 ? Number(exedit.scale) : 1
  const fps = rate / scale

  // 收集所有顶层对象 [N] 及其子组件 [N.M]
  const objectIndices: number[] = []
  for (const key of sections.keys()) {
    if (/^\d+$/.test(key)) {
      objectIndices.push(Number.parseInt(key, 10))
    }
  }
  objectIndices.sort((a, b) => a - b)

  const cues: ParsedSubtitleCue[] = []
  let animatedZoomCount = 0
  let animatedRotateCount = 0
  let nonTextObjectCount = 0

  for (const objId of objectIndices) {
    const objSec = sections.get(String(objId))
    if (!objSec) continue

    const subSections: Array<{ subIdx: number; data: Record<string, string> }> = []
    for (const [secName, secData] of sections.entries()) {
      const subMatch = secName.match(/^(\d+)\.(\d+)$/)
      if (subMatch && Number.parseInt(subMatch[1], 10) === objId) {
        subSections.push({ subIdx: Number.parseInt(subMatch[2], 10), data: secData })
      }
    }
    subSections.sort((a, b) => a.subIdx - b.subIdx)

    const textComp = subSections.find(({ data }) => {
      const name = (data._name || '').trim().toLowerCase()
      return name === 'テキスト' || name === 'text'
    })

    if (!textComp) {
      nonTextObjectCount += 1
      continue
    }

    const startFrame = Number.parseInt(objSec.start ?? '1', 10)
    const endFrame = Number.parseInt(objSec.end ?? String(startFrame), 10)
    const layerNum = Number.parseInt(objSec.layer ?? '1', 10)

    const safeStartFrame = Number.isFinite(startFrame) ? Math.max(1, startFrame) : 1
    const safeEndFrame = Number.isFinite(endFrame) ? Math.max(safeStartFrame, endFrame) : safeStartFrame
    const startTime = Math.max(0, Math.round(((safeStartFrame - 1) / fps) * 1000))
    const duration = Math.max(10, Math.round(((safeEndFrame - safeStartFrame + 1) / fps) * 1000))

    const hexText = textComp.data.text ?? ''
    const decodedText = decodeExoUtf16LeHex(hexText).trimEnd()
    if (!decodedText.trim()) continue

    const sizeTrack = parseExoTrackValue(getExoField(textComp.data, ['サイズ', 'Size', 'size']), 40)
    const rawColor = (textComp.data.color ?? '').trim()
    const parsedColor = /^[0-9a-fA-F]{6}$/.test(rawColor) ? `#${rawColor.toUpperCase()}` : undefined
    const fontName = (textComp.data.font ?? '').trim() || undefined
    const textType = Number.parseInt(textComp.data.type ?? '0', 10)

    const hasBorderFilter = subSections.some(({ data }) => {
      const name = (data._name || '').trim().toLowerCase()
      return name === '縁取り' || name === 'border'
    })
    const stroke = hasBorderFilter || textType === 3 || textType === 4

    // 查找标准描画/扩展描画组件（一般为 [N.1] 或最后一个描画段）
    const drawComp = subSections.find(({ data }) => {
      const name = (data._name || '').trim().toLowerCase()
      return (
        name === '標準描画' ||
        name === '拡張描画' ||
        name === 'standard drawing' ||
        name === 'extended drawing'
      )
    }) ?? subSections.find(({ subIdx, data }) => (
      subIdx > 0 && (data.X !== undefined || data.Y !== undefined || data['透明度'] !== undefined || data['拡大率'] !== undefined)
    ))

    const drawData = drawComp?.data ?? {}
    const xTrack = parseExoTrackValue(getExoField(drawData, ['X', 'x']), 0)
    const yTrack = parseExoTrackValue(getExoField(drawData, ['Y', 'y']), 0)
    const zoomTrack = parseExoTrackValue(getExoField(drawData, ['拡大率', 'Zoom%', 'Zoom', 'zoom']), 100)
    const alphaTrack = parseExoTrackValue(getExoField(drawData, ['透明度', 'Clearness', 'Alpha', 'alpha']), 0)
    const rotateTrack = parseExoTrackValue(getExoField(drawData, ['回転', 'Rotation', 'RZ', 'rotation']), 0)

    if (zoomTrack.animated) animatedZoomCount += 1
    if (rotateTrack.animated) animatedRotateCount += 1

    const effectiveSize = Math.max(1, sizeTrack.start * (Math.max(1, zoomTrack.start) / 100))
    const startX = width / 2 + xTrack.start
    const startY = height / 2 + yTrack.start
    const endX = width / 2 + xTrack.end
    const endY = height / 2 + yTrack.end
    const isMoving = xTrack.animated || yTrack.animated

    // AviUtl 透明度 0 = 不透明(1.0), 100 = 全透明(0.0)
    const opacityFrom = roundOpacityValue(1 - validateRange(alphaTrack.start, 0, 100) / 100)
    const opacityTo = roundOpacityValue(1 - validateRange(alphaTrack.end, 0, 100) / 100)
    const zRotate = Math.round(normalizeAngle(rotateTrack.start))

    cues.push({
      index: cues.length + 1,
      startTime,
      duration,
      text: decodedText,
      font: fontName,
      size: effectiveSize,
      color: parsedColor,
      stroke,
      layer: Number.isFinite(layerNum) ? Math.max(0, layerNum - 1) : 0,
      startX,
      startY,
      endX,
      endY,
      moveDuration: isMoving ? duration : 0,
      delay: 0,
      zRotate,
      opacityFrom,
      opacityTo,
      anchorMode: 'center'
    })
  }

  if (nonTextObjectCount > 0 && cues.length === 0) {
    warnings.push(`EXO 工程中未找到文本对象（已忽略 ${nonTextObjectCount} 个非文本对象）`)
  } else if (nonTextObjectCount > 0) {
    warnings.push(`已自动忽略 EXO 中的 ${nonTextObjectCount} 个非文本对象（视频/音频/图形等）`)
  }
  if (animatedZoomCount > 0) {
    warnings.push(`有 ${animatedZoomCount} 个文本对象包含拡大率关键帧动画，M7 仅支持静态字号，已采用起始缩放值`)
  }
  if (animatedRotateCount > 0) {
    warnings.push(`有 ${animatedRotateCount} 个文本对象包含回転关键帧动画，M7 仅支持静态旋转角度，已采用起始角度`)
  }

  cues.sort((a, b) => a.startTime - b.startTime || (a.layer ?? 0) - (b.layer ?? 0) || a.index - b.index)
  cues.forEach((cue, idx) => {
    cue.index = idx + 1
  })

  return {
    format: 'exo',
    cues,
    warnings,
    sourceResolution: { width, height },
    metadata: {
      fps: Number(fps.toFixed(3)),
      hasSourceCoords: cues.length > 0
    }
  }
}

/**
 * 统一解析入口（字符串）
 */
export function parseSubtitleText(
  text: string,
  options: SubtitleParseOptions & { format?: SubtitleFormatInput; fileName?: string } = {}
): SubtitleParseResult {
  const requested = options.format && options.format !== 'auto'
    ? options.format
    : detectSubtitleFormat(text, options.fileName)

  if (!requested) {
    throw new Error('未能自动识别字幕/工程格式，请检查内容或手动指定格式（SRT / LRC / ASS / AviUtl EXO）')
  }

  switch (requested) {
    case 'srt':
      return parseSrt(text, options)
    case 'lrc':
      return parseLrc(text, options)
    case 'ass':
      return parseAss(text, options)
    case 'exo':
      return parseExo(text, options)
  }
}

/**
 * 统一解析入口（原始字节数组，自动检测 Shift-JIS / UTF-8 / UTF-16 / GB18030）
 */
export function parseSubtitleBytes(
  bytes: Uint8Array,
  options: SubtitleParseOptions & { format?: SubtitleFormatInput; fileName?: string } = {}
): SubtitleParseResult {
  const decoded = decodeSubtitleBytes(bytes, options.fileName)
  const result = parseSubtitleText(decoded.text, options)
  result.encoding = decoded.encoding
  if (decoded.warning) {
    result.warnings = [decoded.warning, ...result.warnings]
  }
  return result
}

function estimateLineWidth(line: string, fontSize: number): number {
  let units = 0
  for (const ch of line) {
    const code = ch.codePointAt(0) ?? 0
    // ASCII 与半角字符约占 0.56em，其余 CJK / Emoji / 全角按 1.0em 估算
    units += code <= 0x00ff ? 0.56 : 1.0
  }
  return units * fontSize
}

function estimateTextBox(text: string, fontSize: number): { width: number; height: number } {
  const lines = text.split('\n')
  let maxWidth = 0
  for (const line of lines) {
    maxWidth = Math.max(maxWidth, estimateLineWidth(line, fontSize))
  }
  return {
    width: Math.max(fontSize * 0.5, maxWidth),
    height: Math.max(fontSize, lines.length * fontSize)
  }
}

function clampCoord(value: number, allowNegative: boolean): number {
  const rounded = Math.round(value)
  return allowNegative ? rounded : Math.max(0, rounded)
}

/**
 * 将解析后的字幕条目转换为可直接写入编辑器的 M7 DanmakuItem 列表
 */
export function convertSubtitleCuesToDanmakus(
  parsed: SubtitleParseResult,
  options: SubtitleConvertOptions
): SubtitleConvertResult {
  const warnings: string[] = []
  const screenWidth = Math.max(10, Math.round(options.screenWidth || 800))
  const screenHeight = Math.max(10, Math.round(options.screenHeight || 450))
  const defaultFont = (options.defaultFont || 'Microsoft YaHei').trim() || 'Microsoft YaHei'
  const defaultSize = Math.round(validateRange(options.defaultSize || 32, 10, 127))
  const defaultColor = normalizeColor(options.defaultColor) || '#FFFFFF'
  const allowNegative = Boolean(options.allowNegativeCoords)
  const overrideStyle = Boolean(options.overrideSourceStyle)

  const canScale = Boolean(
    options.scaleFromSourceResolution &&
    parsed.sourceResolution &&
    parsed.sourceResolution.width > 0 &&
    parsed.sourceResolution.height > 0
  )
  const scaleX = canScale ? screenWidth / parsed.sourceResolution!.width : 1
  const scaleY = canScale ? screenHeight / parsed.sourceResolution!.height : 1

  const cues = parsed.cues
  if (cues.length === 0) {
    return { danmakus: [], warnings, minStartTime: 0, maxEndTime: 0 }
  }

  let baseShift = Math.round(Number.isFinite(options.timeOffsetMs) ? options.timeOffsetMs : 0)
  if (typeof options.alignEarliestToMs === 'number' && Number.isFinite(options.alignEarliestToMs)) {
    const earliest = cues.reduce((min, cue) => Math.min(min, cue.startTime), Infinity)
    baseShift = Math.round(options.alignEarliestToMs) - earliest + baseShift
  }

  let clampedNegativeTimeCount = 0
  let clampedSizeCount = 0
  const danmakus: DanmakuItem[] = []

  const computePresetPosition = (text: string, size: number, mode: SubtitlePositionMode) => {
    const box = estimateTextBox(text, size)
    const x = clampCoord((screenWidth - box.width) / 2, allowNegative)
    if (mode === 'top-center') {
      const y = clampCoord(Math.max(12, screenHeight * 0.05), allowNegative)
      return { x, y }
    }
    if (mode === 'center') {
      const y = clampCoord((screenHeight - box.height) / 2, allowNegative)
      return { x, y }
    }
    // bottom-center
    const y = clampCoord(screenHeight - box.height - Math.max(16, screenHeight * 0.06), allowNegative)
    return { x, y }
  }

  for (const cue of cues) {
    const rawStart = cue.startTime + baseShift
    const startTime = Math.max(0, Math.round(rawStart))
    if (rawStart < 0) clampedNegativeTimeCount += 1

    const duration = Math.max(1, Math.round(cue.duration))
    const font = overrideStyle ? defaultFont : (cue.font?.trim() || defaultFont)
    const rawSize = overrideStyle
      ? defaultSize
      : (cue.size !== undefined ? Math.round(cue.size * scaleY) : defaultSize)
    const size = Math.round(validateRange(rawSize, 10, 127))
    if (size !== rawSize) clampedSizeCount += 1

    const color = overrideStyle
      ? defaultColor
      : (normalizeColor(cue.color ?? '') || defaultColor)
    const stroke = overrideStyle ? options.defaultStroke : (cue.stroke ?? options.defaultStroke)
    const zRotate = Math.round(normalizeAngle(cue.zRotate ?? 0))
    const opacityFrom = roundOpacityValue(cue.opacityFrom ?? 1)
    const opacityTo = roundOpacityValue(cue.opacityTo ?? 1)
    const baseLayer = Math.max(0, Math.round(cue.layer ?? 0))

    const useSourceCoords = options.positionMode === 'preserve-source'
      && cue.startX !== undefined
      && cue.startY !== undefined

    const computeCueCoords = (textForBox: string) => {
      if (useSourceCoords) {
        const box = estimateTextBox(textForBox, size)
        let dx = 0
        let dy = 0
        if (cue.anchorMode === 'center') {
          dx = -box.width / 2
          dy = -box.height / 2
        } else if (cue.anchorMode === 'ass-align') {
          const align = cue.assAlignment ?? 2
          if (align === 2 || align === 5 || align === 8) dx = -box.width / 2
          else if (align === 3 || align === 6 || align === 9) dx = -box.width
          if (align === 4 || align === 5 || align === 6) dy = -box.height / 2
          else if (align === 1 || align === 2 || align === 3) dy = -box.height
        }
        const sx = clampCoord(cue.startX! * scaleX + dx, allowNegative)
        const sy = clampCoord(cue.startY! * scaleY + dy, allowNegative)
        const ex = clampCoord((cue.endX ?? cue.startX!) * scaleX + dx, allowNegative)
        const ey = clampCoord((cue.endY ?? cue.startY!) * scaleY + dy, allowNegative)
        const isMoving = sx !== ex || sy !== ey
        return {
          startX: sx,
          startY: sy,
          endX: ex,
          endY: ey,
          moveDuration: isMoving ? Math.max(0, Math.round(cue.moveDuration ?? duration)) : 0,
          delay: isMoving ? Math.max(0, Math.round(cue.delay ?? 0)) : 0
        }
      }

      const presetMode: SubtitlePositionMode = options.positionMode === 'preserve-source'
        ? 'bottom-center'
        : options.positionMode
      const pos = computePresetPosition(textForBox, size, presetMode)
      return {
        startX: pos.x,
        startY: pos.y,
        endX: pos.x,
        endY: pos.y,
        moveDuration: 0,
        delay: 0
      }
    }

    const textLines = options.splitMultiline ? cue.text.split('\n') : [cue.text]
    if (options.splitMultiline && textLines.length > 1) {
      const baseCoords = computeCueCoords(cue.text)
      const rad = (zRotate * Math.PI) / 180
      for (let lineIdx = 0; lineIdx < textLines.length; lineIdx += 1) {
        const lineText = textLines[lineIdx]
        if (!lineText.trim()) continue

        let sx: number
        let sy: number
        let ex: number
        let ey: number
        if (!useSourceCoords) {
          // 预设居中模式下，拆分后的每一行独立水平居中且垂直逐行排列
          const lineBox = estimateTextBox(lineText, size)
          const centeredX = clampCoord((screenWidth - lineBox.width) / 2, allowNegative)
          sx = centeredX
          ex = centeredX
          sy = clampCoord(baseCoords.startY + lineIdx * size, allowNegative)
          ey = clampCoord(baseCoords.endY + lineIdx * size, allowNegative)
        } else {
          const offsetX = -Math.sin(rad) * size * lineIdx
          const offsetY = Math.cos(rad) * size * lineIdx
          sx = clampCoord(baseCoords.startX + offsetX, allowNegative)
          sy = clampCoord(baseCoords.startY + offsetY, allowNegative)
          ex = clampCoord(baseCoords.endX + offsetX, allowNegative)
          ey = clampCoord(baseCoords.endY + offsetY, allowNegative)
        }

        danmakus.push({
          id: '',
          layer: baseLayer + lineIdx,
          startTime,
          content: { text: lineText, font, size, color, stroke },
          transform: {
            start: { x: sx, y: sy },
            end: { x: ex, y: ey },
            zRotate,
            yRotate: 0
          },
          opacity: { from: opacityFrom, to: opacityTo },
          animation: {
            duration,
            moveDuration: baseCoords.moveDuration,
            delay: baseCoords.delay,
            easing: 'speedup'
          }
        })
      }
    } else {
      const coords = computeCueCoords(cue.text)
      danmakus.push({
        id: '',
        layer: baseLayer,
        startTime,
        content: { text: cue.text, font, size, color, stroke },
        transform: {
          start: { x: coords.startX, y: coords.startY },
          end: { x: coords.endX, y: coords.endY },
          zRotate,
          yRotate: 0
        },
        opacity: { from: opacityFrom, to: opacityTo },
        animation: {
          duration,
          moveDuration: coords.moveDuration,
          delay: coords.delay,
          easing: 'speedup'
        }
      })
    }
  }

  if (clampedNegativeTimeCount > 0) {
    warnings.push(`有 ${clampedNegativeTimeCount} 条弹幕应用时间偏移后小于 0ms，已自动修正为 0ms`)
  }
  if (clampedSizeCount > 0) {
    warnings.push(`有 ${clampedSizeCount} 条弹幕字号超出 B 站 M7 范围（10~127），已自动截断至有效区间`)
  }

  let minStartTime = Infinity
  let maxEndTime = 0
  for (const item of danmakus) {
    if (item.startTime < minStartTime) minStartTime = item.startTime
    const end = item.startTime + item.animation.duration
    if (end > maxEndTime) maxEndTime = end
  }

  return {
    danmakus,
    warnings,
    minStartTime: Number.isFinite(minStartTime) ? minStartTime : 0,
    maxEndTime
  }
}
