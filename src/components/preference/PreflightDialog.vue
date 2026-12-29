<template>
  <component
    :is="embedded ? 'div' : 'div'"
    v-if="visible"
    :class="embedded ? 'preflight-embedded' : 'preflight-overlay'"
    @mousedown.self="!embedded && close()"
  >
    <section
      :class="embedded ? 'preflight-embedded-shell' : 'preflight-modal'"
      :role="embedded ? undefined : 'dialog'"
      :aria-modal="embedded ? undefined : 'true'"
      aria-label="发送前体检与 XML 导出"
    >
      <header v-if="!embedded" class="modal-header no-select">
        <div class="header-title-wrap">
          <h2>XML 导出与发送前体检 · Bilibili M7 Preflight</h2>
          <p>Ctrl+Shift+K 开关 · 实时检测 M7 规范、导出风险、字体兼容性与同屏密度峰值 · 按 H 查看帮助</p>
        </div>
        <div class="header-actions">
          <button type="button" class="btn-secondary" @click="refreshReport">重新体检</button>
          <button type="button" class="close-btn" aria-label="关闭" @click="close">✕</button>
        </div>
      </header>

      <div class="modal-body have-scrollbar">
        <!-- XML 导出参数配置（直接联动下方体检结果） -->
        <section class="xml-export-options-card no-select">
          <div class="xml-options-header">
            <h3>XML 导出选项</h3>
            <div class="xml-options-meta">
              <span class="ctx-pill">当前画布 {{ store.screenWidth }}×{{ store.screenHeight }}</span>
              <button
                v-if="embedded"
                type="button"
                class="link-action-btn"
                title="跳转到播放器与渲染设置修改画布尺寸"
                @click="emit('open-tab', 'player')"
              >
                修改画布尺寸
              </button>
            </div>
          </div>
          <div class="xml-options-grid">
            <label class="xml-option-item">
              <input
                type="checkbox"
                :checked="store.exportXmlAsRatio"
                @change="onExportXmlAsRatioChange"
              />
              <div class="xml-option-text">
                <strong>XML 按百分比导出</strong>
                <span>按当前画布宽高换算为 0~1 比例坐标；超出画布范围的坐标会被强制截断为 0.999，并在下方体检中标为错误</span>
              </div>
            </label>
            <label class="xml-option-item">
              <input
                type="checkbox"
                :checked="store.exportXmlDurationOffsetEnabled"
                @change="onExportXmlDurationOffsetChange"
              />
              <div class="xml-option-text">
                <strong>对导出 XML 进行 +50ms 处理</strong>
                <span>导出时将每条弹幕的生存时间自动增加 50ms，减少多段衔接运动时的帧间隙闪烁</span>
              </div>
            </label>
          </div>
        </section>

        <!-- 概览 KPI 条 -->
        <section class="kpi-strip no-select">
          <div class="kpi-card">
            <span class="kpi-label">总弹幕数</span>
            <strong class="kpi-value">{{ report.totalDanmakus }}</strong>
          </div>
          <div class="kpi-card" :class="report.summary.errorCount > 0 ? 'kpi-error' : 'kpi-ok'">
            <span class="kpi-label">错误</span>
            <strong class="kpi-value">{{ report.summary.errorCount }}</strong>
          </div>
          <div class="kpi-card" :class="report.summary.warningCount > 0 ? 'kpi-warn' : 'kpi-ok'">
            <span class="kpi-label">警告</span>
            <strong class="kpi-value">{{ report.summary.warningCount }}</strong>
          </div>
          <div class="kpi-card kpi-info">
            <span class="kpi-label">提示</span>
            <strong class="kpi-value">{{ report.summary.infoCount }}</strong>
          </div>
          <div class="kpi-card" :class="densityKpiClass">
            <span class="kpi-label">峰值同屏密度</span>
            <strong class="kpi-value">{{ report.density.peakCount }} 条</strong>
          </div>
        </section>

        <!-- 同屏弹幕密度热力图卡片 -->
        <section class="density-card">
          <div class="density-header no-select">
            <div class="density-title-group">
              <h3>同屏弹幕密度热力图 & 曲线</h3>
              <span class="density-meta">
                全局峰值 <strong>{{ report.density.peakCount }} 条</strong>
                @ <button
                  v-if="report.density.peakCount > 0"
                  type="button"
                  class="link-time"
                  @click="jumpToTime(report.density.peakTimeMs)"
                >{{ formatTime(report.density.peakTimeMs) }}</button>
                <span v-else>00:00.000</span>
                · 平均同屏 {{ report.density.averageConcurrent }} 条
              </span>
            </div>

            <div class="density-controls">
              <label class="threshold-label">
                <span>告警阈值</span>
                <select v-model="thresholdPreset" class="dark-select compact" @change="onThresholdPresetChange">
                  <option value="100">100 条</option>
                  <option value="200">200 条</option>
                  <option value="300">300 条</option>
                  <option value="custom">自定义</option>
                </select>
                <input
                  v-if="thresholdPreset === 'custom'"
                  v-model.number="densityThreshold"
                  type="number"
                  min="10"
                  max="5000"
                  step="10"
                  class="dark-input threshold-input"
                />
              </label>

              <label class="inline-check" title="点击热力图或峰值标签时，同步选中该时刻所有活跃弹幕">
                <input v-model="selectActiveOnSeek" type="checkbox" />
                <span>点击跳转并选中活跃弹幕</span>
              </label>
            </div>
          </div>

          <div
            ref="chartWrapRef"
            class="heatmap-canvas-wrap"
            @mousemove="onCanvasMouseMove"
            @mouseleave="onCanvasMouseLeave"
            @click="onCanvasClick"
          >
            <canvas ref="heatmapCanvasRef" class="heatmap-canvas"></canvas>
            <div
              v-if="hoverInfo"
              class="chart-tooltip"
              :style="{ left: `${hoverInfo.tooltipX}px` }"
            >
              <div class="tooltip-time">{{ formatTime(hoverInfo.timeMs) }}</div>
              <div class="tooltip-stat">
                同屏峰值 <strong>{{ hoverInfo.maxConcurrent }}</strong> 条
                <span class="tooltip-avg">（均 {{ hoverInfo.avgConcurrent }}）</span>
              </div>
              <div class="tooltip-hint">点击跳转播放头</div>
            </div>
          </div>

          <!-- Top 5 峰值尖峰快捷跳转 -->
          <div class="spikes-bar no-select">
            <span class="spikes-label">Top 5 峰值尖峰：</span>
            <span v-if="report.density.topSpikes.length === 0" class="spikes-empty">暂无活跃弹幕</span>
            <button
              v-for="(spike, idx) in report.density.topSpikes"
              :key="`${spike.timeMs}-${idx}`"
              type="button"
              class="spike-chip"
              :class="spikeSeverityClass(spike.count)"
              @click="jumpToTime(spike.timeMs)"
            >
              <span class="spike-rank">#{{ idx + 1 }}</span>
              <strong>{{ spike.count }}条</strong>
              <span class="spike-time">@ {{ formatTime(spike.timeMs) }}</span>
            </button>
          </div>
        </section>

        <!-- 一键安全自动修复工具条 -->
        <section class="autofix-card no-select">
          <div class="autofix-header">
            <h3>一键安全自动修复</h3>
            <span class="autofix-hint">每项修复均记录单条可撤销快照（Ctrl+Z 一键还原）</span>
          </div>
          <div class="autofix-buttons">
            <button
              type="button"
              class="fix-btn"
              :disabled="report.fixableCounts.pureBlack === 0 || fixing"
              @click="runAutoFix('fix-pure-black')"
            >
              <span>修正纯黑 #000000 → #000001</span>
              <span class="fix-count">{{ report.fixableCounts.pureBlack }}</span>
            </button>
            <button
              type="button"
              class="fix-btn"
              :disabled="report.fixableCounts.deadDanmakus === 0 || fixing"
              @click="runAutoFix('clean-dead-danmakus')"
            >
              <span>清理不可见/空文本废弹幕</span>
              <span class="fix-count">{{ report.fixableCounts.deadDanmakus }}</span>
            </button>
            <button
              type="button"
              class="fix-btn"
              :disabled="report.fixableCounts.trailingSpaces === 0 || fixing"
              @click="runAutoFix('trim-trailing-spaces')"
            >
              <span>裁剪行尾冗余空格</span>
              <span class="fix-count">{{ report.fixableCounts.trailingSpaces }}</span>
            </button>
            <button
              type="button"
              class="fix-btn"
              :disabled="report.fixableCounts.duplicates === 0 || fixing"
              @click="runAutoFix('deduplicate')"
            >
              <span>去重完全重复弹幕</span>
              <span class="fix-count">{{ report.fixableCounts.duplicates }}</span>
            </button>
            <button
              type="button"
              class="fix-btn"
              :disabled="report.fixableCounts.outOfRangeSize === 0 || fixing"
              @click="runAutoFix('clamp-font-size')"
            >
              <span>修正越界字号 (10~127)</span>
              <span class="fix-count">{{ report.fixableCounts.outOfRangeSize }}</span>
            </button>
          </div>
        </section>

        <!-- 下半区：问题列表 / 字体兼容性清单 -->
        <section class="details-card">
          <div class="details-toolbar no-select">
            <div class="segmented" role="tablist">
              <button
                type="button"
                role="tab"
                class="seg-btn"
                :class="{ active: activeTab === 'issues' }"
                :aria-selected="activeTab === 'issues'"
                @click="activeTab = 'issues'"
              >
                体检问题 ({{ report.issues.length }})
              </button>
              <button
                type="button"
                role="tab"
                class="seg-btn"
                :class="{ active: activeTab === 'fonts' }"
                :aria-selected="activeTab === 'fonts'"
                @click="activeTab = 'fonts'"
              >
                字体兼容性清单 ({{ report.fontInventory.length }})
              </button>
            </div>

            <div v-if="activeTab === 'issues'" class="severity-filters">
              <button
                type="button"
                class="filter-pill"
                :class="{ active: severityFilter === 'all' }"
                @click="severityFilter = 'all'"
              >
                全部 ({{ report.issues.length }})
              </button>
              <button
                type="button"
                class="filter-pill pill-error"
                :class="{ active: severityFilter === 'error' }"
                @click="severityFilter = 'error'"
              >
                错误 ({{ report.summary.errorCount }})
              </button>
              <button
                type="button"
                class="filter-pill pill-warn"
                :class="{ active: severityFilter === 'warning' }"
                @click="severityFilter = 'warning'"
              >
                警告 ({{ report.summary.warningCount }})
              </button>
              <button
                type="button"
                class="filter-pill pill-info"
                :class="{ active: severityFilter === 'info' }"
                @click="severityFilter = 'info'"
              >
                提示 ({{ report.summary.infoCount }})
              </button>
            </div>
          </div>

          <!-- 问题列表视图 -->
          <div v-if="activeTab === 'issues'" class="issues-list have-scrollbar">
            <div v-if="filteredIssues.length === 0" class="empty-pass">
              <strong v-if="report.issues.length === 0">✓ 发送前体检通过，未发现规范或兼容问题</strong>
              <span v-else>当前筛选级别下没有问题条目</span>
            </div>

            <div
              v-for="issue in filteredIssues"
              :key="issue.id"
              class="issue-row"
              :class="`sev-${issue.severity}`"
              @click="selectAndJumpIssue(issue)"
            >
              <span class="sev-badge">{{ severityLabel(issue.severity) }}</span>
              <div class="issue-main">
                <div class="issue-title-line">
                  <strong>{{ issue.title }}</strong>
                  <span v-if="issue.sampleText" class="issue-sample">「{{ issue.sampleText }}」</span>
                </div>
                <p class="issue-desc">{{ issue.description }}</p>
              </div>
              <div class="issue-actions">
                <span class="issue-time mono">{{ formatTime(issue.firstTimeMs) }}</span>
                <button
                  v-if="issue.autoFixId"
                  type="button"
                  class="btn-inline-fix"
                  :disabled="fixing"
                  @click.stop="runAutoFix(issue.autoFixId)"
                >
                  修复
                </button>
                <button
                  type="button"
                  class="btn-inline-jump"
                  @click.stop="selectAndJumpIssue(issue)"
                >
                  定位
                </button>
              </div>
            </div>
          </div>

          <!-- 字体兼容性清单视图 -->
          <div v-else class="fonts-table-wrap have-scrollbar">
            <div v-if="report.fontInventory.length === 0" class="empty-pass">
              <span>当前工程暂无弹幕</span>
            </div>
            <table v-else class="fonts-table">
              <thead>
                <tr>
                  <th>字体名称</th>
                  <th class="col-num">弹幕数</th>
                  <th class="col-pct">占比</th>
                  <th class="col-tier">跨平台兼容性</th>
                  <th>说明</th>
                  <th class="col-act">操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="entry in report.fontInventory" :key="entry.font" @click="selectFontDanmakus(entry)">
                  <td class="font-name-cell">{{ entry.font }}</td>
                  <td class="col-num mono">{{ entry.count }}</td>
                  <td class="col-pct mono">{{ entry.percentage }}%</td>
                  <td class="col-tier">
                    <span class="tier-badge" :class="`tier-${entry.tier}`">{{ tierLabel(entry.tier) }}</span>
                  </td>
                  <td class="font-note">{{ entry.note }}</td>
                  <td class="col-act">
                    <button type="button" class="btn-inline-jump" @click.stop="selectFontDanmakus(entry)">
                      选中 ({{ entry.count }})
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <footer class="modal-footer no-select">
        <span class="footer-status">
          <template v-if="report.summary.passed">
            <span class="status-dot dot-ok"></span>
            未检测到错误或警告，可安全导出 XML
          </template>
          <template v-else>
            <span class="status-dot" :class="report.summary.errorCount > 0 ? 'dot-error' : 'dot-warn'"></span>
            发现 {{ report.summary.errorCount }} 项错误、{{ report.summary.warningCount }} 项警告、{{ report.summary.infoCount }} 项提示
          </template>
        </span>
        <div class="footer-actions">
          <button type="button" class="btn-secondary" @click="refreshReport">重新体检</button>
          <button
            type="button"
            class="btn-export-xml"
            :class="{ 'btn-export-warn': !report.summary.passed }"
            :disabled="exportingXml"
            @click="handleExportXml"
          >
            {{ exportingXml ? '正在导出...' : (report.summary.passed ? '导出 XML' : '仍要导出 XML') }}
          </button>
          <button v-if="!embedded" type="button" class="btn-secondary" @click="close">关闭</button>
        </div>
      </footer>
    </section>
  </component>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useEditorStore } from '@/store/editor'
import { useNoticeStore } from '@/store/notice'
import { formatTime } from '@/utils/time'
import {
  clampFontSizeDanmakus,
  cleanDeadDanmakus,
  deduplicateDanmakus,
  fixPureBlackDanmakus,
  getActiveDanmakuIdsAtTime,
  runPreflightCheck,
  trimTrailingSpacesDanmakus,
  type FontCompatibilityTier,
  type FontUsageEntry,
  type PreflightAutoFixId,
  type PreflightIssue,
  type PreflightReport,
  type PreflightSeverity
} from '@/utils/preflightChecker'

const props = withDefaults(defineProps<{
  visible: boolean
  embedded?: boolean
}>(), {
  embedded: false
})

const emit = defineEmits<{
  'update:visible': [visible: boolean]
  'open-tab': [tab: 'general' | 'player' | 'timeline' | 'xml-export']
}>()

const store = useEditorStore()
const notice = useNoticeStore()
const exportingXml = ref(false)

const activeTab = ref<'issues' | 'fonts'>('issues')
const severityFilter = ref<'all' | PreflightSeverity>('all')
const thresholdPreset = ref<'100' | '200' | '300' | 'custom'>('100')
const densityThreshold = ref(100)
const selectActiveOnSeek = ref(true)
const fixing = ref(false)
const manualRefreshTick = ref(0)

const chartWrapRef = ref<HTMLElement | null>(null)
const heatmapCanvasRef = ref<HTMLCanvasElement | null>(null)
let resizeObserver: ResizeObserver | null = null

const hoverInfo = ref<{
  bucketIndex: number
  timeMs: number
  maxConcurrent: number
  avgConcurrent: number
  mouseX: number
  tooltipX: number
} | null>(null)

const CHART_PADDING = { left: 42, right: 14, top: 14, bottom: 26 }

const safeThreshold = computed(() => {
  const n = Number(densityThreshold.value)
  return Number.isFinite(n) && n >= 1 ? Math.round(n) : 100
})

const report = computed<PreflightReport>(() => {
  // 显式依赖版本号与刷新计数器，确保编辑/撤销后体检立即同步
  void store.danmakusRevision
  void manualRefreshTick.value
  if (!props.visible) {
    return runPreflightCheck([], {
      screenWidth: store.screenWidth,
      screenHeight: store.screenHeight,
      exportXmlAsRatio: store.exportXmlAsRatio,
      exportXmlDurationOffsetEnabled: store.exportXmlDurationOffsetEnabled,
      densityWarningThreshold: safeThreshold.value,
      densityBucketCount: 220,
      mediaDurationMs: store.mediaDuration
    })
  }
  return runPreflightCheck(store.danmakus, {
    screenWidth: store.screenWidth,
    screenHeight: store.screenHeight,
    exportXmlAsRatio: store.exportXmlAsRatio,
    exportXmlDurationOffsetEnabled: store.exportXmlDurationOffsetEnabled,
    densityWarningThreshold: safeThreshold.value,
    densityBucketCount: 220,
    mediaDurationMs: store.mediaDuration
  })
})

const filteredIssues = computed(() => {
  if (severityFilter.value === 'all') return report.value.issues
  return report.value.issues.filter((item) => item.severity === severityFilter.value)
})

const densityKpiClass = computed(() => {
  const peak = report.value.density.peakCount
  const th = report.value.density.threshold
  if (peak >= th) return 'kpi-error'
  if (peak >= th * 0.5) return 'kpi-warn'
  return 'kpi-ok'
})

function onThresholdPresetChange() {
  if (thresholdPreset.value !== 'custom') {
    densityThreshold.value = Number(thresholdPreset.value)
  }
}

function onExportXmlAsRatioChange(event: Event) {
  const checked = (event.target as HTMLInputElement).checked
  store.setExportXmlAsRatio(checked)
}

function onExportXmlDurationOffsetChange(event: Event) {
  const checked = (event.target as HTMLInputElement).checked
  store.setExportXmlDurationOffsetEnabled(checked)
}

async function handleExportXml() {
  if (exportingXml.value) return
  exportingXml.value = true
  try {
    await store.downloadXml()
  } finally {
    exportingXml.value = false
  }
}

function refreshReport() {
  manualRefreshTick.value += 1
  notice.log(`[发送前体检] 扫描完成：${report.value.totalDanmakus} 条弹幕，${report.value.summary.errorCount} 错误，${report.value.summary.warningCount} 警告`, 'info')
}

function severityLabel(severity: PreflightSeverity): string {
  switch (severity) {
    case 'error': return '错误'
    case 'warning': return '警告'
    case 'info': return '提示'
  }
}

function tierLabel(tier: FontCompatibilityTier): string {
  switch (tier) {
    case 'standard': return '跨平台常见'
    case 'os-specific': return '单平台常见'
    case 'local-custom': return '本地冷门'
  }
}

function spikeSeverityClass(count: number): string {
  const th = report.value.density.threshold
  if (count >= th) return 'spike-danger'
  if (count >= th * 0.5) return 'spike-warn'
  return 'spike-ok'
}

function densityColorForRatio(ratio: number): string {
  if (ratio >= 1) return '#f44336'
  if (ratio >= 0.5) return '#ffb300'
  return '#4caf50'
}

function ensureTimelineTimeVisible(timeMs: number) {
  const scale = Math.max(0.01, store.timelineScale || 0.1)
  const approxViewDurationMs = Math.max(2000, 640 / scale)
  if (timeMs < store.timelineOffset || timeMs > store.timelineOffset + approxViewDurationMs) {
    store.setTimelineView(store.timelineScale, Math.max(0, Math.round(timeMs - approxViewDurationMs * 0.2)))
  }
}

function jumpToTime(timeMs: number) {
  const safeTime = Math.max(0, Math.round(timeMs))
  store.setTime(safeTime)
  ensureTimelineTimeVisible(safeTime)
  if (selectActiveOnSeek.value) {
    const activeIds = getActiveDanmakuIdsAtTime(store.danmakus, safeTime)
    store.selectedIds = activeIds
    notice.log(`[发送前体检] 已跳转至 ${formatTime(safeTime)}，选中当前帧 ${activeIds.length} 条活跃弹幕`, 'info')
  } else {
    notice.log(`[发送前体检] 已跳转至 ${formatTime(safeTime)}`, 'info')
  }
}

function selectAndJumpIssue(issue: PreflightIssue) {
  if (issue.affectedIds.length > 0) {
    store.selectedIds = [...issue.affectedIds]
  }
  const targetTime = Math.max(0, Math.round(issue.firstTimeMs))
  store.setTime(targetTime)
  ensureTimelineTimeVisible(targetTime)
  notice.log(
    `[发送前体检] 已定位「${issue.title}」并选中 ${issue.affectedIds.length} 条弹幕（${formatTime(targetTime)}）`,
    'info'
  )
}

function selectFontDanmakus(entry: FontUsageEntry) {
  store.selectedIds = [...entry.danmakuIds]
  const firstItem = store.danmakus.find((d) => d.id === entry.danmakuIds[0])
  if (firstItem) {
    const t = Math.max(0, Math.round(firstItem.startTime))
    store.setTime(t)
    ensureTimelineTimeVisible(t)
  }
  notice.log(`[发送前体检] 已选中字体「${entry.font}」关联的 ${entry.danmakuIds.length} 条弹幕`, 'info')
}

async function runAutoFix(fixId: PreflightAutoFixId) {
  if (fixing.value) return
  fixing.value = true
  try {
    if (fixId === 'fix-pure-black') {
      const res = await store.applyPreflightBatchMutation((list) => {
        const out = fixPureBlackDanmakus(list)
        return { danmakus: out.danmakus, affectedIds: out.fixedIds }
      }, '发送前体检：修正纯黑 #000000 → #000001')
      if (res.changed) {
        notice.log(`[发送前体检] 已将 ${res.affectedIds.length} 条纯黑弹幕修正为 #000001`, 'success')
      }
    } else if (fixId === 'clean-dead-danmakus') {
      const res = await store.applyPreflightBatchMutation((list) => {
        const out = cleanDeadDanmakus(list)
        return { danmakus: out.danmakus, affectedIds: out.removedIds }
      }, '发送前体检：清理不可见/空文本废弹幕')
      if (res.changed) {
        notice.log(`[发送前体检] 已清理 ${res.affectedIds.length} 条不可见/空文本/无效时长废弹幕`, 'success')
      }
    } else if (fixId === 'trim-trailing-spaces') {
      let savedChars = 0
      const res = await store.applyPreflightBatchMutation((list) => {
        const out = trimTrailingSpacesDanmakus(list)
        savedChars = out.savedChars
        return { danmakus: out.danmakus, affectedIds: out.fixedIds }
      }, '发送前体检：裁剪行尾冗余空格')
      if (res.changed) {
        notice.log(`[发送前体检] 已裁剪 ${res.affectedIds.length} 条弹幕的行尾空格（共节省 ${savedChars} 字符）`, 'success')
      }
    } else if (fixId === 'deduplicate') {
      const res = await store.applyPreflightBatchMutation((list) => {
        const out = deduplicateDanmakus(list)
        return { danmakus: out.danmakus, affectedIds: out.removedIds }
      }, '发送前体检：去重完全重复弹幕')
      if (res.changed) {
        notice.log(`[发送前体检] 已移除 ${res.affectedIds.length} 条完全重复的冗余弹幕`, 'success')
      }
    } else if (fixId === 'clamp-font-size') {
      const res = await store.applyPreflightBatchMutation((list) => {
        const out = clampFontSizeDanmakus(list)
        return { danmakus: out.danmakus, affectedIds: out.fixedIds }
      }, '发送前体检：修正越界字号至 10~127')
      if (res.changed) {
        notice.log(`[发送前体检] 已修正 ${res.affectedIds.length} 条弹幕的字号至 10~127 区间`, 'success')
      }
    }
  } catch (error) {
    notice.alert(error instanceof Error ? error.message : String(error), 'error', '自动修复失败', error)
  } finally {
    fixing.value = false
  }
}

function formatAxisTick(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function drawHeatmap() {
  const canvas = heatmapCanvasRef.value
  const wrap = chartWrapRef.value
  if (!canvas || !wrap) return

  const rect = wrap.getBoundingClientRect()
  const width = Math.max(240, Math.floor(rect.width))
  const height = Math.max(120, Math.floor(rect.height))
  const dpr = Math.min(2, window.devicePixelRatio || 1)

  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
  }

  const ctx = canvas.getContext('2d')
  if (!ctx) return

  ctx.save()
  ctx.scale(dpr, dpr)

  // 背景
  ctx.fillStyle = '#151515'
  ctx.fillRect(0, 0, width, height)

  const plotLeft = CHART_PADDING.left
  const plotRight = width - CHART_PADDING.right
  const plotTop = CHART_PADDING.top
  const plotBottom = height - CHART_PADDING.bottom
  const plotW = Math.max(1, plotRight - plotLeft)
  const plotH = Math.max(1, plotBottom - plotTop)

  const density = report.value.density
  const buckets = density.buckets
  const threshold = density.threshold
  const yMax = Math.max(10, Math.ceil(Math.max(density.peakCount * 1.15, threshold * 1.1) / 10) * 10)

  // 水平网格线 & Y 轴刻度
  ctx.font = '11px Consolas, monospace'
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  const yTicks = 4
  for (let i = 0; i <= yTicks; i += 1) {
    const val = Math.round((yMax * i) / yTicks)
    const y = plotBottom - (val / yMax) * plotH
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(plotLeft, y)
    ctx.lineTo(plotRight, y)
    ctx.stroke()

    ctx.fillStyle = '#7e7e7e'
    ctx.fillText(String(val), plotLeft - 6, y)
  }

  // 时间 X 轴刻度
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  const xTicks = Math.min(8, Math.max(4, Math.floor(plotW / 100)))
  for (let i = 0; i <= xTicks; i += 1) {
    const frac = i / xTicks
    const x = plotLeft + frac * plotW
    const tMs = frac * density.timelineEndMs
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)'
    ctx.beginPath()
    ctx.moveTo(x, plotTop)
    ctx.lineTo(x, plotBottom)
    ctx.stroke()

    ctx.fillStyle = '#858585'
    ctx.fillText(formatAxisTick(tMs), x, plotBottom + 8)
  }

  // 热力图柱条 + 底部热度色带
  const n = buckets.length
  const barW = plotW / Math.max(1, n)
  const stripHeight = 5

  for (let i = 0; i < n; i += 1) {
    const b = buckets[i]
    const x = plotLeft + i * barW
    const ratio = b.maxConcurrent / threshold
    const color = densityColorForRatio(ratio)

    if (b.maxConcurrent > 0) {
      const h = (b.maxConcurrent / yMax) * (plotH - stripHeight - 2)
      const y = plotBottom - stripHeight - 1 - h
      ctx.fillStyle = ratio >= 1
        ? 'rgba(244, 67, 54, 0.34)'
        : ratio >= 0.5
          ? 'rgba(255, 179, 0, 0.3)'
          : 'rgba(76, 175, 80, 0.28)'
      ctx.fillRect(x, y, Math.max(1, barW + 0.35), h)

      // 底部热力色带
      const intensity = Math.min(1, Math.max(0.25, b.maxConcurrent / Math.max(1, Math.min(threshold, density.peakCount))))
      ctx.globalAlpha = intensity
      ctx.fillStyle = color
      ctx.fillRect(x, plotBottom - stripHeight, Math.max(1, barW + 0.35), stripHeight)
      ctx.globalAlpha = 1
    } else {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.04)'
      ctx.fillRect(x, plotBottom - stripHeight, Math.max(1, barW + 0.35), stripHeight)
    }
  }

  // 顶部平滑折线轮廓
  if (n > 0 && density.peakCount > 0) {
    ctx.beginPath()
    for (let i = 0; i < n; i += 1) {
      const b = buckets[i]
      const cx = plotLeft + (i + 0.5) * barW
      const cy = plotBottom - stripHeight - 1 - (b.maxConcurrent / yMax) * (plotH - stripHeight - 2)
      if (i === 0) ctx.moveTo(cx, cy)
      else ctx.lineTo(cx, cy)
    }
    const strokeGrad = ctx.createLinearGradient(0, plotBottom, 0, plotTop)
    const warnStop = Math.min(1, Math.max(0, (threshold / yMax)))
    const midStop = warnStop * 0.5
    strokeGrad.addColorStop(0, '#4caf50')
    strokeGrad.addColorStop(Math.min(1, midStop), '#ffb300')
    strokeGrad.addColorStop(Math.min(1, warnStop), '#f44336')
    strokeGrad.addColorStop(1, '#ff5252')
    ctx.strokeStyle = strokeGrad
    ctx.lineWidth = 1.8
    ctx.stroke()
  }

  // 阈值告警虚线
  const thY = plotBottom - stripHeight - 1 - (threshold / yMax) * (plotH - stripHeight - 2)
  if (thY >= plotTop && thY <= plotBottom) {
    ctx.save()
    ctx.setLineDash([5, 4])
    ctx.strokeStyle = 'rgba(244, 67, 54, 0.72)'
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.moveTo(plotLeft, thY)
    ctx.lineTo(plotRight, thY)
    ctx.stroke()
    ctx.restore()

    ctx.fillStyle = '#ff8a80'
    ctx.textAlign = 'right'
    ctx.textBaseline = 'bottom'
    ctx.fillText(`阈值 ${threshold}`, plotRight - 4, Math.max(plotTop + 12, thY - 3))
  }

  // 当前播放头位置标记
  if (density.timelineEndMs > 0) {
    const playheadFrac = Math.max(0, Math.min(1, store.currentTime / density.timelineEndMs))
    const px = plotLeft + playheadFrac * plotW
    ctx.strokeStyle = '#64b5f6'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(px, plotTop)
    ctx.lineTo(px, plotBottom)
    ctx.stroke()
  }

  // 鼠标悬停十字线
  if (hoverInfo.value) {
    const hx = Math.max(plotLeft, Math.min(plotRight, hoverInfo.value.mouseX))
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(hx, plotTop)
    ctx.lineTo(hx, plotBottom)
    ctx.stroke()
  }

  ctx.restore()
}

function resolvePointerTime(event: MouseEvent) {
  const wrap = chartWrapRef.value
  if (!wrap) return null
  const rect = wrap.getBoundingClientRect()
  const mouseX = event.clientX - rect.left
  const plotLeft = CHART_PADDING.left
  const plotRight = rect.width - CHART_PADDING.right
  const plotW = Math.max(1, plotRight - plotLeft)
  const clampedX = Math.max(plotLeft, Math.min(plotRight, mouseX))
  const frac = (clampedX - plotLeft) / plotW
  const density = report.value.density
  const timeMs = Math.round(frac * density.timelineEndMs)
  const bucketIndex = Math.min(
    density.buckets.length - 1,
    Math.max(0, Math.floor(frac * density.buckets.length))
  )
  const bucket = density.buckets[bucketIndex]
  const tooltipX = Math.min(Math.max(8, clampedX + 12), Math.max(8, rect.width - 175))
  return {
    mouseX: clampedX,
    tooltipX,
    timeMs,
    bucketIndex,
    maxConcurrent: bucket?.maxConcurrent ?? 0,
    avgConcurrent: bucket?.avgConcurrent ?? 0
  }
}

function onCanvasMouseMove(event: MouseEvent) {
  const info = resolvePointerTime(event)
  if (!info) return
  hoverInfo.value = info
  drawHeatmap()
}

function onCanvasMouseLeave() {
  hoverInfo.value = null
  drawHeatmap()
}

function onCanvasClick(event: MouseEvent) {
  const info = resolvePointerTime(event)
  if (!info) return
  jumpToTime(info.timeMs)
  drawHeatmap()
}

function setupResizeObserver() {
  resizeObserver?.disconnect()
  resizeObserver = null
  if (!chartWrapRef.value || typeof ResizeObserver === 'undefined') return
  resizeObserver = new ResizeObserver(() => {
    drawHeatmap()
  })
  resizeObserver.observe(chartWrapRef.value)
}

watch(
  () => props.visible,
  async (open) => {
    if (!open) {
      hoverInfo.value = null
      resizeObserver?.disconnect()
      resizeObserver = null
      return
    }
    await nextTick()
    setupResizeObserver()
    drawHeatmap()
  },
  { immediate: true }
)

watch(
  [report, () => store.currentTime],
  () => {
    if (props.visible) {
      drawHeatmap()
    }
  }
)

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
})

function close() {
  emit('update:visible', false)
}
</script>

<style scoped>
.preflight-overlay {
  position: fixed;
  inset: 0;
  z-index: 9995;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.58);
  backdrop-filter: blur(3px);
  color: #e4e4e4;
}

.preflight-embedded {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  height: 100%;
  color: #e4e4e4;
}

.preflight-embedded-shell {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  height: 100%;
  background: transparent;
  overflow: hidden;
}

.xml-export-options-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  background: #252525;
  border: 1px solid #353535;
  border-radius: 8px;
}

.xml-options-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.xml-options-header h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: #f0f0f0;
}

.xml-options-meta {
  display: flex;
  align-items: center;
  gap: 8px;
}

.link-action-btn {
  padding: 2px 6px;
  border: 1px solid rgba(100, 181, 246, 0.35);
  border-radius: 4px;
  background: rgba(100, 181, 246, 0.1);
  color: #90caf9;
  font-size: 11.5px;
  cursor: pointer;
}

.link-action-btn:hover {
  background: rgba(100, 181, 246, 0.2);
  color: #e3f2fd;
}

.xml-options-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 10px;
}

.xml-option-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 9px 11px;
  border-radius: 6px;
  background: #1b1b1b;
  border: 1px solid #333;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.xml-option-item:hover {
  border-color: #4a4a4a;
  background: #202020;
}

.xml-option-item input[type='checkbox'] {
  margin-top: 2px;
  width: 15px;
  height: 15px;
  accent-color: #4caf50;
  cursor: pointer;
  flex-shrink: 0;
}

.xml-option-text {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.xml-option-text strong {
  font-size: 12.5px;
  color: #ececec;
  font-weight: 600;
}

.xml-option-text span {
  font-size: 11.5px;
  line-height: 1.45;
  color: #9a9a9a;
}

.footer-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.btn-export-xml {
  padding: 7px 16px;
  border: 1px solid #4caf50;
  border-radius: 5px;
  background: #2e7d32;
  color: #fff;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.btn-export-xml:hover:not(:disabled) {
  background: #388e3c;
}

.btn-export-xml.btn-export-warn {
  background: #8a5600;
  border-color: #ffb300;
  color: #fff8e1;
}

.btn-export-xml.btn-export-warn:hover:not(:disabled) {
  background: #a56800;
}

.btn-export-xml:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.preflight-modal {
  display: flex;
  flex-direction: column;
  width: min(1080px, calc(100vw - 32px));
  max-height: calc(100vh - 36px);
  background: #1e1e1e;
  border: 1px solid #333;
  border-radius: 10px;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.65);
  overflow: hidden;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 18px;
  background: #1a1a1a;
  border-bottom: 1px solid #333;
}

.header-title-wrap h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: #f0f0f0;
}

.header-title-wrap p {
  margin: 3px 0 0;
  font-size: 12px;
  color: #969696;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.close-btn {
  width: 30px;
  height: 30px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: #aaa;
  font-size: 16px;
  cursor: pointer;
}

.close-btn:hover {
  background: #303030;
  color: #fff;
}

.modal-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 18px;
  overflow-y: auto;
  flex: 1;
  min-height: 0;
}

.kpi-strip {
  display: flex;
  align-items: stretch;
  flex-wrap: wrap;
  gap: 8px;
}

.kpi-card {
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-width: 98px;
  padding: 8px 12px;
  background: #252525;
  border: 1px solid #333;
  border-radius: 7px;
}

.kpi-label {
  font-size: 11px;
  color: #989898;
}

.kpi-value {
  font-size: 17px;
  font-weight: 700;
  color: #ececec;
  margin-top: 2px;
}

.kpi-ok {
  border-color: rgba(76, 175, 80, 0.4);
}
.kpi-ok .kpi-value {
  color: #81c784;
}

.kpi-warn {
  border-color: rgba(255, 179, 0, 0.45);
}
.kpi-warn .kpi-value {
  color: #ffd54f;
}

.kpi-error {
  border-color: rgba(244, 67, 54, 0.5);
}
.kpi-error .kpi-value {
  color: #ff8a80;
}

.kpi-info .kpi-value {
  color: #64b5f6;
}

.kpi-context {
  margin-left: auto;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.ctx-pill {
  padding: 4px 8px;
  border-radius: 4px;
  font-size: 11.5px;
  background: #252525;
  border: 1px solid #383838;
  color: #a6a6a6;
}

.ctx-pill.active {
  border-color: rgba(100, 181, 246, 0.45);
  color: #90caf9;
}

.density-card,
.autofix-card,
.details-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  background: #252525;
  border: 1px solid #333;
  border-radius: 8px;
}

.density-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
}

.density-title-group {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 10px;
}

.density-title-group h3,
.autofix-header h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: #f0f0f0;
}

.density-meta {
  font-size: 12px;
  color: #a6a6a6;
}

.link-time {
  padding: 0 3px;
  border: none;
  background: transparent;
  color: #64b5f6;
  font-family: 'Consolas', 'Courier New', monospace;
  font-size: 12px;
  cursor: pointer;
  text-decoration: underline;
}

.density-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 12px;
}

.threshold-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #b0b0b0;
}

.dark-select.compact {
  padding: 4px 7px;
  border: 1px solid #444;
  border-radius: 4px;
  background: #181818;
  color: #e8e8e8;
  font-size: 12px;
}

.dark-input.threshold-input {
  width: 68px;
  padding: 4px 6px;
  border: 1px solid #444;
  border-radius: 4px;
  background: #181818;
  color: #e8e8e8;
  font-size: 12px;
}

.inline-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #c2c2c2;
  cursor: pointer;
}

.inline-check input {
  accent-color: #64b5f6;
  cursor: pointer;
}

.heatmap-canvas-wrap {
  position: relative;
  width: 100%;
  height: 152px;
  border: 1px solid #353535;
  border-radius: 6px;
  overflow: hidden;
  cursor: crosshair;
}

.heatmap-canvas {
  display: block;
  width: 100%;
  height: 100%;
}

.chart-tooltip {
  position: absolute;
  top: 8px;
  pointer-events: none;
  padding: 6px 9px;
  background: rgba(20, 20, 20, 0.92);
  border: 1px solid #4c4c4c;
  border-radius: 5px;
  font-size: 11.5px;
  color: #e8e8e8;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5);
  white-space: nowrap;
}

.tooltip-time {
  font-family: 'Consolas', 'Courier New', monospace;
  color: #64b5f6;
  font-weight: 600;
}

.tooltip-stat {
  margin-top: 2px;
}

.tooltip-avg {
  color: #9e9e9e;
}

.tooltip-hint {
  margin-top: 2px;
  font-size: 10.5px;
  color: #888;
}

.spikes-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
}

.spikes-label {
  color: #9e9e9e;
}

.spikes-empty {
  color: #777;
}

.spike-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 4px;
  border: 1px solid #3f3f3f;
  background: #1b1b1b;
  color: #ddd;
  font-size: 11.5px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.spike-chip:hover {
  border-color: #64b5f6;
  background: #222a33;
}

.spike-rank {
  color: #8a8a8a;
  font-weight: 600;
}

.spike-time {
  font-family: 'Consolas', 'Courier New', monospace;
  color: #9ecdf8;
}

.spike-ok strong {
  color: #81c784;
}

.spike-warn {
  border-color: rgba(255, 179, 0, 0.45);
}
.spike-warn strong {
  color: #ffd54f;
}

.spike-danger {
  border-color: rgba(244, 67, 54, 0.55);
}
.spike-danger strong {
  color: #ff8a80;
}

.autofix-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.autofix-hint {
  font-size: 11.5px;
  color: #909090;
}

.autofix-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.fix-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 11px;
  background: #1b1b1b;
  border: 1px solid #424242;
  border-radius: 5px;
  color: #e4e4e4;
  font-size: 12px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.fix-btn:hover:not(:disabled) {
  border-color: #4caf50;
  background: rgba(76, 175, 80, 0.14);
  color: #fff;
}

.fix-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}

.fix-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  padding: 1px 6px;
  border-radius: 10px;
  background: #333;
  color: #81c784;
  font-family: 'Consolas', 'Courier New', monospace;
  font-size: 11px;
  font-weight: 700;
}

.fix-btn:disabled .fix-count {
  color: #777;
}

.details-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
}

.segmented {
  display: inline-flex;
  background: #1b1b1b;
  border: 1px solid #383838;
  border-radius: 6px;
  padding: 2px;
}

.seg-btn {
  padding: 5px 12px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: #b0b0b0;
  font-size: 12px;
  cursor: pointer;
}

.seg-btn.active {
  background: #333;
  color: #64b5f6;
  font-weight: 600;
}

.severity-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.filter-pill {
  padding: 4px 10px;
  border-radius: 4px;
  border: 1px solid #3c3c3c;
  background: #1b1b1b;
  color: #bdbdbd;
  font-size: 11.5px;
  cursor: pointer;
}

.filter-pill.active {
  border-color: #64b5f6;
  background: rgba(100, 181, 246, 0.16);
  color: #fff;
}

.filter-pill.pill-error.active {
  border-color: #f44336;
  background: rgba(244, 67, 54, 0.18);
  color: #ff8a80;
}

.filter-pill.pill-warn.active {
  border-color: #ffb300;
  background: rgba(255, 179, 0, 0.16);
  color: #ffd54f;
}

.issues-list,
.fonts-table-wrap {
  max-height: 290px;
  overflow-y: auto;
  border: 1px solid #333;
  border-radius: 6px;
  background: #1a1a1a;
}

.empty-pass {
  padding: 28px 16px;
  text-align: center;
  font-size: 13px;
  color: #9e9e9e;
}

.empty-pass strong {
  color: #81c784;
}

.issue-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  border-bottom: 1px solid #282828;
  cursor: pointer;
  transition: background 0.12s ease;
}

.issue-row:last-child {
  border-bottom: none;
}

.issue-row:hover {
  background: #242424;
}

.sev-badge {
  flex-shrink: 0;
  padding: 2px 7px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 700;
}

.sev-error .sev-badge {
  background: rgba(244, 67, 54, 0.2);
  color: #ff8a80;
  border: 1px solid rgba(244, 67, 54, 0.45);
}

.sev-warning .sev-badge {
  background: rgba(255, 179, 0, 0.18);
  color: #ffd54f;
  border: 1px solid rgba(255, 179, 0, 0.4);
}

.sev-info .sev-badge {
  background: rgba(100, 181, 246, 0.18);
  color: #90caf9;
  border: 1px solid rgba(100, 181, 246, 0.4);
}

.issue-main {
  flex: 1;
  min-width: 0;
}

.issue-title-line {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
}

.issue-title-line strong {
  font-size: 12.5px;
  color: #efefef;
}

.issue-sample {
  font-size: 11.5px;
  color: #969696;
}

.issue-desc {
  margin: 3px 0 0;
  font-size: 12px;
  color: #a8a8a8;
  line-height: 1.4;
}

.issue-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.issue-time {
  color: #8ab4f8;
  font-size: 11.5px;
}

.btn-inline-fix,
.btn-inline-jump {
  padding: 4px 8px;
  border-radius: 4px;
  font-size: 11.5px;
  cursor: pointer;
}

.btn-inline-fix {
  background: rgba(76, 175, 80, 0.18);
  border: 1px solid rgba(76, 175, 80, 0.5);
  color: #81c784;
}

.btn-inline-fix:hover:not(:disabled) {
  background: rgba(76, 175, 80, 0.32);
  color: #fff;
}

.btn-inline-jump {
  background: #2b2b2b;
  border: 1px solid #444;
  color: #dcdcdc;
}

.btn-inline-jump:hover {
  border-color: #64b5f6;
  color: #fff;
}

.fonts-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.fonts-table th {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 8px 10px;
  background: #232323;
  color: #b0b0b0;
  text-align: left;
  border-bottom: 1px solid #383838;
}

.fonts-table td {
  padding: 7px 10px;
  border-bottom: 1px solid #282828;
  color: #dcdcdc;
}

.fonts-table tbody tr {
  cursor: pointer;
}

.fonts-table tbody tr:hover {
  background: #242424;
}

.font-name-cell {
  font-weight: 600;
  color: #f0f0f0;
}

.col-num,
.col-pct,
.col-tier,
.col-act {
  white-space: nowrap;
}

.font-note {
  color: #a4a4a4;
  font-size: 11.5px;
}

.tier-badge {
  display: inline-block;
  padding: 2px 7px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
}

.tier-standard {
  background: rgba(76, 175, 80, 0.18);
  color: #81c784;
  border: 1px solid rgba(76, 175, 80, 0.45);
}

.tier-os-specific {
  background: rgba(255, 179, 0, 0.18);
  color: #ffd54f;
  border: 1px solid rgba(255, 179, 0, 0.45);
}

.tier-local-custom {
  background: rgba(244, 67, 54, 0.18);
  color: #ff8a80;
  border: 1px solid rgba(244, 67, 54, 0.45);
}

.mono {
  font-family: 'Consolas', 'Courier New', monospace;
}

.modal-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 18px;
  background: #1a1a1a;
  border-top: 1px solid #333;
}

.footer-status {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: #bdbdbd;
}

.status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.dot-ok {
  background: #4caf50;
}

.dot-warn {
  background: #ffb300;
}

.dot-error {
  background: #f44336;
}

.btn-secondary {
  padding: 7px 14px;
  background: #2d2d2d;
  color: #e0e0e0;
  border: 1px solid #444;
  border-radius: 5px;
  font-size: 12.5px;
  cursor: pointer;
}

.btn-secondary:hover {
  background: #3a3a3a;
  border-color: #666;
  color: #fff;
}
</style>
