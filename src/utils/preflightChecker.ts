import type { DanmakuItem } from '../core/danmaku.ts'
import { normalizeColor } from './validation.ts'

export type PreflightSeverity = 'error' | 'warning' | 'info'

export type PreflightRuleId =
  | 'text-too-long'
  | 'text-empty'
  | 'invisible-danmaku'
  | 'invalid-duration'
  | 'pure-black-color'
  | 'size-out-of-range'
  | 'motion-overflow'
  | 'coords-out-of-bounds'
  | 'trailing-whitespace'
  | 'duplicate-danmaku'
  | 'non-standard-font'
  | 'density-spike'

export type PreflightAutoFixId =
  | 'fix-pure-black'
  | 'clean-dead-danmakus'
  | 'trim-trailing-spaces'
  | 'deduplicate'
  | 'clamp-font-size'

export type FontCompatibilityTier = 'standard' | 'os-specific' | 'local-custom'

export interface PreflightOptions {
  screenWidth: number
  screenHeight: number
  exportXmlAsRatio: boolean
  exportXmlDurationOffsetEnabled: boolean
  densityWarningThreshold?: number
  densityBucketCount?: number
  mediaDurationMs?: number
}

export interface PreflightIssue {
  id: string
  ruleId: PreflightRuleId
  severity: PreflightSeverity
  title: string
  description: string
  affectedIds: string[]
  firstTimeMs: number
  count: number
  autoFixId?: PreflightAutoFixId
  sampleText?: string
}

export interface FontUsageEntry {
  font: string
  count: number
  percentage: number
  tier: FontCompatibilityTier
  note: string
  danmakuIds: string[]
}

export interface DensityBucket {
  startMs: number
  endMs: number
  maxConcurrent: number
  avgConcurrent: number
}

export interface DensitySpike {
  timeMs: number
  count: number
}

export interface DensityAnalysis {
  timelineEndMs: number
  bucketSizeMs: number
  buckets: DensityBucket[]
  peakCount: number
  peakTimeMs: number
  averageConcurrent: number
  topSpikes: DensitySpike[]
  threshold: number
  exceedsThreshold: boolean
}

export interface PreflightFixableCounts {
  pureBlack: number
  deadDanmakus: number
  trailingSpaces: number
  duplicates: number
  outOfRangeSize: number
}

export interface PreflightReport {
  totalDanmakus: number
  issues: PreflightIssue[]
  summary: {
    errorCount: number
    warningCount: number
    infoCount: number
    passed: boolean
  }
  fontInventory: FontUsageEntry[]
  density: DensityAnalysis
  fixableCounts: PreflightFixableCounts
}

const MAX_INDIVIDUAL_ISSUES_PER_RULE = 25

// B 站与 Windows/macOS 常见安全通用字体（小写归一化索引）
const STANDARD_FONTS = new Set([
  'simhei',
  '黑体',
  'microsoft yahei',
  '微软雅黑',
  'simsun',
  '宋体',
  'nsimsun',
  '新宋体',
  'fangsong',
  '仿宋',
  'kaiti',
  '楷体',
  'arial',
  'helvetica',
  'times new roman',
  'courier new',
  'verdana',
  'tahoma',
  'georgia',
  'trebuchet ms',
  'impact',
  'sans-serif',
  'serif',
  'monospace',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace'
])

// 仅在单一操作系统上默认预装的字体，跨平台观众可能回退
const OS_SPECIFIC_FONTS = new Set([
  'pingfang sc',
  '苹方',
  'hiragino sans gb',
  '冬青黑体简体中文',
  'stheiti',
  'stsong',
  'stkaiti',
  'stfangsong',
  'heiti sc',
  'songti sc',
  'ms ui gothic',
  'ms pgothic',
  'ms gothic',
  'ms mincho',
  'meiryo',
  'yu gothic',
  'yu mincho',
  'segoe ui',
  'calibri',
  'consolas',
  'cambria',
  'dengxian',
  '等线',
  'noto sans cjk sc',
  'source han sans sc',
  '思源黑体',
  '思源宋体'
])

function normalizeFontKey(font: string): string {
  return font.trim().replace(/^["']+|["']+$/g, '').trim().toLowerCase()
}

export function classifyFontCompatibility(font: string): { tier: FontCompatibilityTier; note: string } {
  const cleaned = normalizeFontKey(font)
  if (!cleaned) {
    return { tier: 'local-custom', note: '字体名称为空，不同播放器将回退至系统默认字体' }
  }
  if (STANDARD_FONTS.has(cleaned)) {
    return { tier: 'standard', note: 'B 站与主流系统常见标准字体，跨端兼容性好' }
  }
  if (OS_SPECIFIC_FONTS.has(cleaned)) {
    return { tier: 'os-specific', note: '单平台常见系统字体，其他操作系统观众可能出现字体回退与排版偏移' }
  }
  return { tier: 'local-custom', note: '本地/第三方字体，未安装该字体的观众将回退至默认字体，可能导致位置错位' }
}

function getSafeStartTime(d: DanmakuItem): number {
  return Number.isFinite(d.startTime) ? Math.max(0, d.startTime) : 0
}

function getSafeDuration(d: DanmakuItem): number {
  return Number.isFinite(d.animation?.duration) ? d.animation.duration : 0
}

function isInvisibleDanmaku(d: DanmakuItem): boolean {
  const from = Number.isFinite(d.opacity?.from) ? d.opacity.from : 1
  const to = Number.isFinite(d.opacity?.to) ? d.opacity.to : 1
  return from <= 0 && to <= 0
}

function isEmptyTextDanmaku(d: DanmakuItem): boolean {
  const text = typeof d.content?.text === 'string' ? d.content.text : ''
  return text.trim().length === 0
}

function isInvalidDurationDanmaku(d: DanmakuItem): boolean {
  return !Number.isFinite(d.animation?.duration) || d.animation.duration <= 0
}

function isPureBlackDanmaku(d: DanmakuItem): boolean {
  return normalizeColor(d.content?.color ?? '') === '#000000'
}

function isSizeOutOfRange(d: DanmakuItem): boolean {
  const size = d.content?.size
  return !Number.isFinite(size) || size < 10 || size > 127
}

function countTrailingWhitespaceChars(text: string): number {
  if (!text || text.trim().length === 0) return 0
  let saved = 0
  const lines = text.split('\n')
  for (const line of lines) {
    const match = line.match(/[ \t]+$/)
    if (match) saved += match[0].length
  }
  return saved
}

function buildDuplicateSignature(d: DanmakuItem): string {
  const color = normalizeColor(d.content?.color ?? '') || String(d.content?.color ?? '').toUpperCase()
  return JSON.stringify([
    Math.round(getSafeStartTime(d)),
    String(d.content?.text ?? ''),
    Math.round(Number(d.transform?.start?.x ?? 0)),
    Math.round(Number(d.transform?.start?.y ?? 0)),
    Math.round(Number(d.transform?.end?.x ?? 0)),
    Math.round(Number(d.transform?.end?.y ?? 0)),
    Math.round(Number(d.content?.size ?? 0)),
    color,
    Math.round(getSafeDuration(d)),
    String(d.content?.font ?? ''),
    Boolean(d.content?.stroke),
    Math.round(Number(d.transform?.zRotate ?? 0)),
    Math.round(Number(d.transform?.yRotate ?? 0)),
    Number(d.opacity?.from ?? 1),
    Number(d.opacity?.to ?? 1),
    Math.round(Number(d.animation?.moveDuration ?? 0)),
    Math.round(Number(d.animation?.delay ?? 0)),
    d.animation?.easing === 'speeddown' ? 'speeddown' : 'speedup'
  ])
}

function makeSnippet(text: string, maxLen = 24): string {
  const single = text.replace(/\r?\n/g, '↵')
  return single.length > maxLen ? `${single.slice(0, maxLen)}…` : single
}

/**
 * 获取指定时间戳（ms）处于活跃显示状态的弹幕 ID 列表
 */
export function getActiveDanmakuIdsAtTime(danmakus: readonly DanmakuItem[], timeMs: number): string[] {
  if (!Number.isFinite(timeMs) || !Array.isArray(danmakus)) return []
  const t = Math.max(0, timeMs)
  const active: string[] = []
  for (const d of danmakus) {
    const start = getSafeStartTime(d)
    const dur = getSafeDuration(d)
    if (dur <= 0) continue
    if (t >= start && t < start + dur) {
      active.push(d.id)
    }
  }
  return active
}

/**
 * 基于 O(N log N) 扫描线算法计算精确的同屏弹幕密度、时间分桶热力图与 Top 5 峰值尖峰
 */
export function computeDanmakuDensity(
  danmakus: readonly DanmakuItem[],
  options: {
    threshold?: number
    bucketCount?: number
    mediaDurationMs?: number
  } = {}
): DensityAnalysis {
  const threshold = Math.max(1, Math.round(options.threshold ?? 100))
  const bucketCount = Math.max(16, Math.min(1000, Math.round(options.bucketCount ?? 200)))

  const events: Array<{ time: number; delta: 1 | -1 }> = []
  let maxDanmakuEnd = 0

  for (const d of danmakus) {
    const start = getSafeStartTime(d)
    const dur = getSafeDuration(d)
    if (dur <= 0) continue
    const end = start + dur
    if (end > maxDanmakuEnd) maxDanmakuEnd = end
    events.push({ time: start, delta: 1 })
    events.push({ time: end, delta: -1 })
  }

  const timelineEndMs = Math.max(
    1000,
    Math.ceil(Math.max(maxDanmakuEnd, Number.isFinite(options.mediaDurationMs) ? (options.mediaDurationMs ?? 0) : 0))
  )
  const bucketSizeMs = timelineEndMs / bucketCount

  if (events.length === 0) {
    const emptyBuckets: DensityBucket[] = Array.from({ length: bucketCount }, (_, i) => ({
      startMs: Math.round(i * bucketSizeMs),
      endMs: Math.round((i + 1) * bucketSizeMs),
      maxConcurrent: 0,
      avgConcurrent: 0
    }))
    return {
      timelineEndMs,
      bucketSizeMs,
      buckets: emptyBuckets,
      peakCount: 0,
      peakTimeMs: 0,
      averageConcurrent: 0,
      topSpikes: [],
      threshold,
      exceedsThreshold: false
    }
  }

  // 半开区间 [start, end)：同一时间戳先处理结束 (-1) 再处理开始 (+1)
  events.sort((a, b) => a.time - b.time || a.delta - b.delta)

  // 生成分段常量密度区间 [start, end, count]
  const segments: Array<{ start: number; end: number; count: number }> = []
  let currentCount = 0
  let peakCount = 0
  let peakTimeMs = 0
  let weightedArea = 0

  let idx = 0
  while (idx < events.length) {
    const t = events[idx].time
    while (idx < events.length && events[idx].time === t) {
      currentCount += events[idx].delta
      idx += 1
    }
    const nextTime = idx < events.length ? events[idx].time : t
    if (currentCount > peakCount) {
      peakCount = currentCount
      peakTimeMs = Math.round(t)
    }
    if (nextTime > t && currentCount > 0) {
      segments.push({ start: t, end: nextTime, count: currentCount })
      weightedArea += currentCount * (nextTime - t)
    }
  }

  // 将扫描线分段线性映射到各个时间桶（O(N + B)），保留精确桶内最大值与加权均值
  const buckets: DensityBucket[] = new Array(bucketCount)
  let segCursor = 0
  for (let b = 0; b < bucketCount; b += 1) {
    const bStart = b * bucketSizeMs
    const bEnd = (b + 1) * bucketSizeMs
    let maxInBucket = 0
    let areaInBucket = 0

    while (segCursor < segments.length && segments[segCursor].end <= bStart) {
      segCursor += 1
    }
    let scan = segCursor
    while (scan < segments.length && segments[scan].start < bEnd) {
      const seg = segments[scan]
      const overlapStart = Math.max(bStart, seg.start)
      const overlapEnd = Math.min(bEnd, seg.end)
      if (overlapEnd > overlapStart) {
        if (seg.count > maxInBucket) maxInBucket = seg.count
        areaInBucket += seg.count * (overlapEnd - overlapStart)
      }
      scan += 1
    }

    buckets[b] = {
      startMs: Math.round(bStart),
      endMs: Math.round(bEnd),
      maxConcurrent: maxInBucket,
      avgConcurrent: bucketSizeMs > 0 ? Number((areaInBucket / bucketSizeMs).toFixed(2)) : 0
    }
  }

  // 提取 Top 5 明显峰值尖峰（应用最小时间间隔抑制，避免同一峰值占据全部 5 席）
  const minSpikeSeparationMs = Math.max(500, Math.round(timelineEndMs * 0.02))
  const candidates = [...segments].sort((a, b) => b.count - a.count || a.start - b.start)
  const topSpikes: DensitySpike[] = []
  for (const seg of candidates) {
    if (topSpikes.length >= 5) break
    const t = Math.round(seg.start)
    const tooClose = topSpikes.some((existing) => Math.abs(existing.timeMs - t) < minSpikeSeparationMs)
    if (!tooClose) {
      topSpikes.push({ timeMs: t, count: seg.count })
    }
  }

  const activeSpanMs = Math.max(1, maxDanmakuEnd)
  return {
    timelineEndMs,
    bucketSizeMs,
    buckets,
    peakCount,
    peakTimeMs,
    averageConcurrent: Number((weightedArea / activeSpanMs).toFixed(2)),
    topSpikes,
    threshold,
    exceedsThreshold: peakCount >= threshold
  }
}

/**
 * 执行 Bilibili M7 发送前全量体检
 */
export function runPreflightCheck(
  danmakus: readonly DanmakuItem[],
  options: PreflightOptions
): PreflightReport {
  const list = Array.isArray(danmakus) ? danmakus : []
  const screenWidth = Math.max(1, Math.round(options.screenWidth || 800))
  const screenHeight = Math.max(1, Math.round(options.screenHeight || 450))
  const issues: PreflightIssue[] = []

  type PerItemHit = { id: string; startTime: number; text: string; detail: string; severity: PreflightSeverity }

  const hitsByRule: Record<string, PerItemHit[]> = {
    'text-too-long': [],
    'text-empty': [],
    'invisible-danmaku': [],
    'invalid-duration': [],
    'pure-black-color': [],
    'size-out-of-range': [],
    'motion-overflow-moving': [],
    'motion-overflow-static': [],
    'coords-ratio-overflow': [],
    'coords-out-of-bounds': [],
    'trailing-whitespace': []
  }

  const fontMap = new Map<string, { display: string; ids: string[] }>()
  const duplicateGroups = new Map<string, DanmakuItem[]>()
  const deadIdSet = new Set<string>()

  for (const d of list) {
    const startTime = getSafeStartTime(d)
    const text = typeof d.content?.text === 'string' ? d.content.text : ''
    const dur = getSafeDuration(d)

    // 1. 文本超 255 UTF-16 字符
    if (text.length > 255) {
      hitsByRule['text-too-long'].push({
        id: d.id,
        startTime,
        text,
        severity: 'error',
        detail: `文本长 ${text.length} 字符，超出 B 站 M7 硬上限 255 字符（超出 ${text.length - 255} 字）`
      })
    }

    // 2. 空文本或纯空白文本
    if (isEmptyTextDanmaku(d)) {
      deadIdSet.add(d.id)
      hitsByRule['text-empty'].push({
        id: d.id,
        startTime,
        text,
        severity: 'warning',
        detail: text.length === 0 ? '弹幕文本为空字符串，发送后无可见内容' : `弹幕仅包含 ${text.length} 个空白字符`
      })
    }

    // 3. 不可见弹幕 (opacity.from <= 0 && opacity.to <= 0)
    if (isInvisibleDanmaku(d)) {
      deadIdSet.add(d.id)
      hitsByRule['invisible-danmaku'].push({
        id: d.id,
        startTime,
        text,
        severity: 'warning',
        detail: '起始与结束透明度均为 0，渲染完全不可见（废弹幕）'
      })
    }

    // 4. 生存时长 <= 0
    if (isInvalidDurationDanmaku(d)) {
      deadIdSet.add(d.id)
      hitsByRule['invalid-duration'].push({
        id: d.id,
        startTime,
        text,
        severity: 'error',
        detail: `生存时间 ${dur}ms 无效（须大于 0ms）`
      })
    }

    // 5. 纯黑 #000000
    if (isPureBlackDanmaku(d)) {
      hitsByRule['pure-black-color'].push({
        id: d.id,
        startTime,
        text,
        severity: 'warning',
        detail: '纯黑 #000000 的十进制值为 0，B 站部分端/工具存在特殊处理，建议修正为 #000001'
      })
    }

    // 6. 字号越界 (10~127)
    if (isSizeOutOfRange(d)) {
      hitsByRule['size-out-of-range'].push({
        id: d.id,
        startTime,
        text,
        severity: 'error',
        detail: `字号 ${d.content?.size} 超出 B 站 M7 规范范围（10 ~ 127）`
      })
    }

    // 7. moveDuration + delay > duration
    const moveDur = Number.isFinite(d.animation?.moveDuration) ? Math.max(0, d.animation.moveDuration) : 0
    const delay = Number.isFinite(d.animation?.delay) ? Math.max(0, d.animation.delay) : 0
    const sx = Number(d.transform?.start?.x ?? 0)
    const sy = Number(d.transform?.start?.y ?? 0)
    const ex = Number(d.transform?.end?.x ?? 0)
    const ey = Number(d.transform?.end?.y ?? 0)
    const isMoving = sx !== ex || sy !== ey
    if (dur > 0 && moveDur + delay > dur) {
      const offsetNote = options.exportXmlDurationOffsetEnabled && moveDur + delay <= dur + 50
        ? '（注：当前开启了导出 +50ms 补偿，导出后恰好可走完）'
        : ''
      if (isMoving) {
        hitsByRule['motion-overflow-moving'].push({
          id: d.id,
          startTime,
          text,
          severity: 'warning',
          detail: `运动时间(${moveDur}ms) + 延迟(${delay}ms) = ${moveDur + delay}ms > 生存时间(${dur}ms)，位移未完成即消失${offsetNote}`
        })
      } else {
        hitsByRule['motion-overflow-static'].push({
          id: d.id,
          startTime,
          text,
          severity: 'info',
          detail: `静止弹幕的运动时间(${moveDur}ms) + 延迟(${delay}ms) 超过生存时间(${dur}ms)${offsetNote}`
        })
      }
    }

    // 8. 坐标越界检查（开启 XML 按比例导出时 > 画布宽高会截断到 0.999，升级为严重错误）
    const exceedsMax = sx > screenWidth || ex > screenWidth || sy > screenHeight || ey > screenHeight
    const hasNegative = sx < 0 || ex < 0 || sy < 0 || ey < 0
    if (options.exportXmlAsRatio && exceedsMax) {
      hitsByRule['coords-ratio-overflow'].push({
        id: d.id,
        startTime,
        text,
        severity: 'error',
        detail: `坐标 (${sx},${sy})→(${ex},${ey}) 超出画布 ${screenWidth}×${screenHeight}，已开启“XML 按百分比导出”，导出时将被强制截断为 0.999`
      })
    } else if (exceedsMax || hasNegative) {
      hitsByRule['coords-out-of-bounds'].push({
        id: d.id,
        startTime,
        text,
        severity: 'warning',
        detail: `坐标 (${sx},${sy})→(${ex},${ey}) 超出画布范围 [0..${screenWidth}, 0..${screenHeight}]`
      })
    }

    // 9. 行尾冗余空格
    const savedChars = countTrailingWhitespaceChars(text)
    if (savedChars > 0) {
      hitsByRule['trailing-whitespace'].push({
        id: d.id,
        startTime,
        text,
        severity: 'info',
        detail: `行尾存在 ${savedChars} 个冗余空格/制表符，浪费 255 字符上限`
      })
    }

    // 10. 字体盘点统计
    const rawFont = (d.content?.font ?? '').trim()
    const fontKey = normalizeFontKey(rawFont) || '(空)'
    let fontEntry = fontMap.get(fontKey)
    if (!fontEntry) {
      fontEntry = { display: rawFont || '(空)', ids: [] }
      fontMap.set(fontKey, fontEntry)
    }
    fontEntry.ids.push(d.id)

    // 11. 完全重复检测
    const sig = buildDuplicateSignature(d)
    let dupList = duplicateGroups.get(sig)
    if (!dupList) {
      dupList = []
      duplicateGroups.set(sig, dupList)
    }
    dupList.push(d)
  }

  // 将收集到的每类问题转为 PreflightIssue（少量逐条展示便于定位，大量聚合展示保障性能）
  const emitRuleHits = (
    ruleId: PreflightRuleId,
    hits: PerItemHit[],
    groupTitle: string,
    groupDescription: string,
    autoFixId?: PreflightAutoFixId
  ) => {
    if (hits.length === 0) return
    const sorted = [...hits].sort((a, b) => a.startTime - b.startTime)
    if (sorted.length <= MAX_INDIVIDUAL_ISSUES_PER_RULE) {
      for (const hit of sorted) {
        issues.push({
          id: `${ruleId}:${hit.id}`,
          ruleId,
          severity: hit.severity,
          title: `${groupTitle} (#${hit.id})`,
          description: hit.detail,
          affectedIds: [hit.id],
          firstTimeMs: hit.startTime,
          count: 1,
          autoFixId,
          sampleText: hit.text ? makeSnippet(hit.text) : undefined
        })
      }
    } else {
      issues.push({
        id: `${ruleId}:group`,
        ruleId,
        severity: sorted[0].severity,
        title: `${groupTitle}（共 ${sorted.length} 条）`,
        description: `${groupDescription}（首个位于 #${sorted[0].id}）`,
        affectedIds: sorted.map((h) => h.id),
        firstTimeMs: sorted[0].startTime,
        count: sorted.length,
        autoFixId,
        sampleText: sorted[0].text ? makeSnippet(sorted[0].text) : undefined
      })
    }
  }

  emitRuleHits(
    'text-too-long',
    hitsByRule['text-too-long'],
    '文本超过 255 字符上限',
    '多条弹幕超出 B 站 M7 255 个 UTF-16 字符硬上限，发送将被截断或拒收'
  )
  emitRuleHits(
    'invalid-duration',
    hitsByRule['invalid-duration'],
    '生存时间无效 (≤ 0ms)',
    '存在生存时间小于等于 0ms 的废弹幕，渲染与导出将失效',
    'clean-dead-danmakus'
  )
  emitRuleHits(
    'coords-out-of-bounds',
    hitsByRule['coords-ratio-overflow'],
    '比例导出坐标越界 (将截断为 0.999)',
    `已开启“XML 按百分比导出”，这些弹幕坐标超出画布 ${screenWidth}×${screenHeight}，导出后会被强制修正为 0.999`
  )
  emitRuleHits(
    'size-out-of-range',
    hitsByRule['size-out-of-range'],
    '字号超出 M7 规范 (10~127)',
    '存在字号小于 10 或大于 127 的弹幕，超出 B 站 M7 允许范围',
    'clamp-font-size'
  )
  emitRuleHits(
    'invisible-danmaku',
    hitsByRule['invisible-danmaku'],
    '不可见废弹幕 (透明度 0→0)',
    '起始与结束透明度均为 0，占用弹幕配额但无可见画面',
    'clean-dead-danmakus'
  )
  emitRuleHits(
    'text-empty',
    hitsByRule['text-empty'],
    '空文本 / 纯空白弹幕',
    '文本为空或仅含空白字符，属于无效废弹幕',
    'clean-dead-danmakus'
  )
  emitRuleHits(
    'pure-black-color',
    hitsByRule['pure-black-color'],
    '纯黑颜色 #000000 警告',
    '纯黑 #000000 对应十进制 0，建议一键修正为 #000001 以规避 B 站特殊处理',
    'fix-pure-black'
  )
  emitRuleHits(
    'motion-overflow',
    hitsByRule['motion-overflow-moving'],
    '位移动画被生存时间截断',
    '运动时间 + 延迟超过生存时间，弹幕到达终点前即消失'
  )
  emitRuleHits(
    'coords-out-of-bounds',
    hitsByRule['coords-out-of-bounds'],
    '坐标超出画布边界',
    `部分坐标小于 0 或大于画布尺寸 ${screenWidth}×${screenHeight}`
  )
  emitRuleHits(
    'motion-overflow',
    hitsByRule['motion-overflow-static'],
    '静止弹幕运动时长大于生存时间',
    '静止弹幕（起点=终点）的运动时间 + 延迟大于生存时间'
  )
  emitRuleHits(
    'trailing-whitespace',
    hitsByRule['trailing-whitespace'],
    '行尾存在冗余空格',
    '行尾多余空格/制表符浪费 255 字符上限，可一键安全裁剪',
    'trim-trailing-spaces'
  )

  // 处理完全重复弹幕组
  let duplicateExtraCount = 0
  const dupClusterEntries: Array<{ ids: string[]; firstTimeMs: number; sample: string }> = []
  for (const group of duplicateGroups.values()) {
    if (group.length > 1) {
      duplicateExtraCount += group.length - 1
      dupClusterEntries.push({
        ids: group.map((item) => item.id),
        firstTimeMs: getSafeStartTime(group[0]),
        sample: makeSnippet(group[0].content?.text ?? '')
      })
    }
  }
  dupClusterEntries.sort((a, b) => a.firstTimeMs - b.firstTimeMs)
  if (dupClusterEntries.length <= MAX_INDIVIDUAL_ISSUES_PER_RULE) {
    for (let i = 0; i < dupClusterEntries.length; i += 1) {
      const cluster = dupClusterEntries[i]
      issues.push({
        id: `duplicate-danmaku:${i}:${cluster.ids[0]}`,
        ruleId: 'duplicate-danmaku',
        severity: 'warning',
        title: `完全重复弹幕（${cluster.ids.length} 条重合）`,
        description: `弹幕 #${cluster.ids.join('、#')} 的时间、文本、坐标、字号、颜色与时长完全一致，可去重保留 1 条`,
        affectedIds: cluster.ids,
        firstTimeMs: cluster.firstTimeMs,
        count: cluster.ids.length,
        autoFixId: 'deduplicate',
        sampleText: cluster.sample
      })
    }
  } else if (dupClusterEntries.length > 0) {
    const allDupIds = dupClusterEntries.flatMap((c) => c.ids)
    issues.push({
      id: 'duplicate-danmaku:group',
      ruleId: 'duplicate-danmaku',
      severity: 'warning',
      title: `存在 ${dupClusterEntries.length} 组完全重复弹幕（可清理 ${duplicateExtraCount} 条冗余）`,
      description: '多组弹幕的起止时间、文本、坐标、字号与颜色完全相同，建议一键去重',
      affectedIds: allDupIds,
      firstTimeMs: dupClusterEntries[0].firstTimeMs,
      count: duplicateExtraCount,
      autoFixId: 'deduplicate',
      sampleText: dupClusterEntries[0].sample
    })
  }

  // 构建字体兼容性清单
  const totalCount = list.length
  const fontInventory: FontUsageEntry[] = Array.from(fontMap.values())
    .map((entry) => {
      const { tier, note } = classifyFontCompatibility(entry.display)
      return {
        font: entry.display,
        count: entry.ids.length,
        percentage: totalCount > 0 ? Number(((entry.ids.length / totalCount) * 100).toFixed(1)) : 0,
        tier,
        note,
        danmakuIds: entry.ids
      }
    })
    .sort((a, b) => b.count - a.count || a.font.localeCompare(b.font))

  const idToStartTime = new Map<string, number>()
  for (const d of list) {
    idToStartTime.set(d.id, getSafeStartTime(d))
  }

  for (const fontEntry of fontInventory) {
    if (fontEntry.tier === 'local-custom') {
      const firstTimeMs = fontEntry.danmakuIds.reduce(
        (min, id) => Math.min(min, idToStartTime.get(id) ?? Infinity),
        Infinity
      )
      issues.push({
        id: `non-standard-font:${fontEntry.font}`,
        ruleId: 'non-standard-font',
        severity: 'info',
        title: `非标准本地字体：${fontEntry.font}（${fontEntry.count} 条）`,
        description: fontEntry.note,
        affectedIds: fontEntry.danmakuIds,
        firstTimeMs: Number.isFinite(firstTimeMs) ? firstTimeMs : 0,
        count: fontEntry.count
      })
    }
  }

  // 同屏密度扫描线分析
  const density = computeDanmakuDensity(list, {
    threshold: options.densityWarningThreshold,
    bucketCount: options.densityBucketCount,
    mediaDurationMs: options.mediaDurationMs
  })

  if (density.exceedsThreshold) {
    const peakActiveIds = getActiveDanmakuIdsAtTime(list, density.peakTimeMs)
    issues.push({
      id: `density-spike:${density.peakTimeMs}`,
      ruleId: 'density-spike',
      severity: 'warning',
      title: `同屏弹幕密度超阈值（峰值 ${density.peakCount} 条 ≥ ${density.threshold}）`,
      description: `在峰值时刻同屏活跃 ${density.peakCount} 条弹幕，可能导致 B 站低配设备/移动端掉帧或限流遮挡`,
      affectedIds: peakActiveIds,
      firstTimeMs: density.peakTimeMs,
      count: density.peakCount
    })
  }

  // 按严重程度排序：error > warning > info，同类按 firstTimeMs 升序
  const severityWeight: Record<PreflightSeverity, number> = { error: 0, warning: 1, info: 2 }
  issues.sort((a, b) => severityWeight[a.severity] - severityWeight[b.severity] || a.firstTimeMs - b.firstTimeMs)

  let errorCount = 0
  let warningCount = 0
  let infoCount = 0
  for (const issue of issues) {
    if (issue.severity === 'error') errorCount += 1
    else if (issue.severity === 'warning') warningCount += 1
    else infoCount += 1
  }

  return {
    totalDanmakus: list.length,
    issues,
    summary: {
      errorCount,
      warningCount,
      infoCount,
      passed: errorCount === 0 && warningCount === 0
    },
    fontInventory,
    density,
    fixableCounts: {
      pureBlack: hitsByRule['pure-black-color'].length,
      deadDanmakus: deadIdSet.size,
      trailingSpaces: hitsByRule['trailing-whitespace'].length,
      duplicates: duplicateExtraCount,
      outOfRangeSize: hitsByRule['size-out-of-range'].length
    }
  }
}

function cloneDanmaku(item: DanmakuItem): DanmakuItem {
  return {
    ...item,
    content: { ...item.content },
    transform: {
      ...item.transform,
      start: { ...item.transform.start },
      end: { ...item.transform.end }
    },
    opacity: { ...item.opacity },
    animation: { ...item.animation }
  }
}

/**
 * 一键修正纯黑 #000000 -> #000001
 */
export function fixPureBlackDanmakus(danmakus: readonly DanmakuItem[]): {
  danmakus: DanmakuItem[]
  fixedIds: string[]
  count: number
} {
  const fixedIds: string[] = []
  const next = danmakus.map((item) => {
    const cloned = cloneDanmaku(item)
    if (isPureBlackDanmaku(cloned)) {
      cloned.content.color = '#000001'
      fixedIds.push(cloned.id)
    }
    return cloned
  })
  return { danmakus: next, fixedIds, count: fixedIds.length }
}

/**
 * 一键清理不可见 / 空文本 / 无效时长废弹幕
 */
export function cleanDeadDanmakus(danmakus: readonly DanmakuItem[]): {
  danmakus: DanmakuItem[]
  removedIds: string[]
  count: number
} {
  const removedIds: string[] = []
  const next: DanmakuItem[] = []
  for (const item of danmakus) {
    if (isEmptyTextDanmaku(item) || isInvisibleDanmaku(item) || isInvalidDurationDanmaku(item)) {
      removedIds.push(item.id)
    } else {
      next.push(cloneDanmaku(item))
    }
  }
  return { danmakus: next, removedIds, count: removedIds.length }
}

/**
 * 一键裁剪行尾冗余空格（仅保留换行与行首缩进）
 */
export function trimTrailingSpacesDanmakus(danmakus: readonly DanmakuItem[]): {
  danmakus: DanmakuItem[]
  fixedIds: string[]
  count: number
  savedChars: number
} {
  const fixedIds: string[] = []
  let savedChars = 0
  const next = danmakus.map((item) => {
    const cloned = cloneDanmaku(item)
    const raw = typeof cloned.content.text === 'string' ? cloned.content.text : ''
    const saved = countTrailingWhitespaceChars(raw)
    if (saved > 0) {
      cloned.content.text = raw
        .split('\n')
        .map((line) => line.replace(/[ \t]+$/, ''))
        .join('\n')
      fixedIds.push(cloned.id)
      savedChars += saved
    }
    return cloned
  })
  return { danmakus: next, fixedIds, count: fixedIds.length, savedChars }
}

/**
 * 一键去重完全重复弹幕（保留每组中层级最低/最先出现的一条）
 */
export function deduplicateDanmakus(danmakus: readonly DanmakuItem[]): {
  danmakus: DanmakuItem[]
  removedIds: string[]
  count: number
} {
  // 按 (layer, index) 优先保留层级最低的条目
  const indexed = danmakus.map((item, idx) => ({ item, idx }))
  const bestBySig = new Map<string, number>()
  for (const entry of indexed) {
    const sig = buildDuplicateSignature(entry.item)
    const prevIdx = bestBySig.get(sig)
    if (prevIdx === undefined) {
      bestBySig.set(sig, entry.idx)
    } else {
      const prevLayer = Number.isFinite(danmakus[prevIdx].layer) ? danmakus[prevIdx].layer : 0
      const curLayer = Number.isFinite(entry.item.layer) ? entry.item.layer : 0
      if (curLayer < prevLayer) {
        bestBySig.set(sig, entry.idx)
      }
    }
  }

  const keepIndices = new Set(bestBySig.values())
  const removedIds: string[] = []
  const next: DanmakuItem[] = []
  for (let i = 0; i < danmakus.length; i += 1) {
    if (keepIndices.has(i)) {
      next.push(cloneDanmaku(danmakus[i]))
    } else {
      removedIds.push(danmakus[i].id)
    }
  }
  return { danmakus: next, removedIds, count: removedIds.length }
}

/**
 * 一键修正越界字号至 B 站 M7 规范区间 10~127
 */
export function clampFontSizeDanmakus(danmakus: readonly DanmakuItem[]): {
  danmakus: DanmakuItem[]
  fixedIds: string[]
  count: number
} {
  const fixedIds: string[] = []
  const next = danmakus.map((item) => {
    const cloned = cloneDanmaku(item)
    if (isSizeOutOfRange(cloned)) {
      const raw = Number.isFinite(cloned.content.size) ? cloned.content.size : 25
      cloned.content.size = Math.max(10, Math.min(127, Math.round(raw)))
      fixedIds.push(cloned.id)
    }
    return cloned
  })
  return { danmakus: next, fixedIds, count: fixedIds.length }
}
