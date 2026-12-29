<template>
  <div
    v-if="visible"
    class="bas-export-mask no-select"
    @click.self="close"
  >
    <section
      class="bas-export-card"
      role="dialog"
      aria-modal="true"
      aria-label="M7 导出 BAS 高级弹幕"
    >
      <header class="dialog-header">
        <div class="header-title-group">
          <strong>M7 → BAS 高级弹幕导出</strong>
          <kbd class="shortcut-badge">Ctrl + Shift + B</kbd>
        </div>
        <div class="header-actions">
          <button
            type="button"
            class="icon-button"
            title="查看 BAS 导出文档"
            aria-label="查看 BAS 导出文档"
            @click="openHelp"
          >?</button>
          <button
            type="button"
            class="icon-button"
            title="关闭 (Esc)"
            aria-label="关闭"
            @click="close"
          >✕</button>
        </div>
      </header>

      <div class="dialog-main">
        <!-- 左侧配置面板 -->
        <aside class="controls-pane have-scrollbar">
          <div class="control-block">
            <div class="control-label">导出范围</div>
            <div class="segmented-group">
              <button
                type="button"
                class="seg-btn"
                :class="{ active: scope === 'selected' }"
                :disabled="selectedCount === 0"
                :title="selectedCount === 0 ? '当前未选中任何弹幕' : `仅导出选中的 ${selectedCount} 条弹幕`"
                @click="scope = 'selected'"
              >
                当前选中 ({{ selectedCount }})
              </button>
              <button
                type="button"
                class="seg-btn"
                :class="{ active: scope === 'all' }"
                @click="scope = 'all'"
              >
                全部弹幕 ({{ totalCount }})
              </button>
            </div>
          </div>

          <div class="control-block">
            <div class="control-label">
              <span>坐标模式</span>
              <span class="label-meta">画布 {{ store.screenWidth }}×{{ store.screenHeight }}</span>
            </div>
            <div class="segmented-group">
              <button
                type="button"
                class="seg-btn"
                :class="{ active: coordinateMode === 'percent' }"
                @click="coordinateMode = 'percent'"
              >
                百分比自适应 (%)（推荐）
              </button>
              <button
                type="button"
                class="seg-btn"
                :class="{ active: coordinateMode === 'pixel' }"
                @click="coordinateMode = 'pixel'"
              >
                绝对像素 (px)
              </button>
            </div>
            <p class="control-hint">
              {{ coordinateMode === 'percent'
                ? 'x/y 与 fontSize 自动按画布换算为 %（BAS 中 fontSize % 始终以画布宽度为基准），全分辨率等比自适应。'
                : '直接输出画布像素坐标与 px 字号，适合固定分辨率舞台或二次手工精调。' }}
            </p>
          </div>

          <div class="control-block">
            <label class="checkbox-row">
              <input v-model="mergeChains" type="checkbox" />
              <span>智能链路合并（连续分段合并为单个 <code>then</code> 链）</span>
            </label>
            <div v-if="mergeChains" class="inline-fields">
              <label class="mini-field">
                <span>衔接容差 (ms)</span>
                <input
                  v-model.number="seamToleranceMs"
                  type="number"
                  min="0"
                  max="2000"
                  step="10"
                />
              </label>
              <label class="mini-field">
                <span>位置容差 (px)</span>
                <input
                  v-model.number="positionTolerancePx"
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                />
              </label>
            </div>
            <p class="control-hint">
              自动识别外观一致、首尾衔接的多条 M7 分段（含 +50ms 抗闪烁重叠），合并为单个 BAS 对象并大幅压缩脚本体积。
            </p>
          </div>

          <div class="control-block">
            <div class="control-label">时间原点</div>
            <div class="segmented-group">
              <button
                type="button"
                class="seg-btn"
                :class="{ active: timeOrigin === 'relative' }"
                @click="timeOrigin = 'relative'"
              >
                相对首条归零 (0s 起)
              </button>
              <button
                type="button"
                class="seg-btn"
                :class="{ active: timeOrigin === 'absolute' }"
                @click="timeOrigin = 'absolute'"
              >
                保留绝对时间轴偏移
              </button>
            </div>
          </div>

          <div class="control-block">
            <div class="control-label">导出格式</div>
            <div class="segmented-group">
              <button
                type="button"
                class="seg-btn"
                :class="{ active: format === 'bas' }"
                @click="format = 'bas'"
              >
                纯 BAS 脚本 (.bas)
              </button>
              <button
                type="button"
                class="seg-btn"
                :class="{ active: format === 'xml' }"
                @click="format = 'xml'"
              >
                B 站模式 9 XML (.xml)
              </button>
            </div>

            <div v-if="format === 'xml'" class="xml-split-box">
              <label class="checkbox-row">
                <input v-model="splitScenes" type="checkbox" />
                <span>按场景空隙 / 单条体积自动拆分多条 BAS 弹幕</span>
              </label>
              <div v-if="splitScenes" class="inline-fields">
                <label class="mini-field">
                  <span>空隙阈值 (ms)</span>
                  <input
                    v-model.number="sceneGapThresholdMs"
                    type="number"
                    min="0"
                    max="60000"
                    step="500"
                  />
                </label>
                <label class="mini-field">
                  <span>体积上限 (KB，0=不限)</span>
                  <input
                    v-model.number="maxSceneKb"
                    type="number"
                    min="0"
                    max="1024"
                    step="8"
                  />
                </label>
              </div>
            </div>
          </div>

          <div class="control-block">
            <label class="checkbox-row">
              <input v-model="includeComments" type="checkbox" />
              <span>包含原始 M7 ID / 时序单行注释 (<code>//</code>)</span>
            </label>
          </div>
        </aside>

        <!-- 右侧统计、诊断与代码预览 -->
        <div class="preview-pane">
          <!-- 实时统计栏 -->
          <div class="stats-bar">
            <div class="stat-card">
              <span class="stat-label">源 M7 弹幕</span>
              <strong class="stat-value">
                {{ exportResult.stats.sourceCount }} 条
              </strong>
              <span v-if="exportResult.stats.skippedCount > 0" class="stat-sub">
                已跳过 {{ exportResult.stats.skippedCount }} 条
              </span>
            </div>
            <div class="stat-card">
              <span class="stat-label">BAS 对象</span>
              <strong class="stat-value">
                {{ exportResult.stats.basObjectCount }} 个
              </strong>
              <span v-if="exportResult.stats.mergedChainCount > 0" class="stat-sub accent">
                含 {{ exportResult.stats.mergedChainCount }} 条合并链
              </span>
            </div>
            <div class="stat-card">
              <span class="stat-label">实体精简率</span>
              <strong
                class="stat-value"
                :class="{ positive: exportResult.stats.reductionPercent > 0 }"
              >
                {{ exportResult.stats.reductionPercent.toFixed(1) }}%
              </strong>
              <span class="stat-sub">
                {{ exportResult.stats.exportedSourceCount }} → {{ exportResult.stats.basObjectCount }}
              </span>
            </div>
            <div class="stat-card">
              <span class="stat-label">脚本大小</span>
              <strong class="stat-value">{{ formattedByteSize }}</strong>
              <span v-if="exportResult.stats.sceneCount > 1" class="stat-sub">
                已拆分为 {{ exportResult.stats.sceneCount }} 条场景
              </span>
            </div>
            <div class="stat-card">
              <span class="stat-label">基准触发 stime</span>
              <strong class="stat-value">{{ formattedBaseTime }}</strong>
              <span class="stat-sub">总时长 {{ formattedDuration }}</span>
            </div>
          </div>

          <!-- 诊断与告警区 -->
          <div v-if="exportResult.diagnostics.length > 0" class="diagnostics-box">
            <div class="diagnostics-header">
              <span>转换诊断与兼容提示 ({{ exportResult.diagnostics.length }})</span>
              <button
                type="button"
                class="text-toggle-btn"
                @click="diagnosticsCollapsed = !diagnosticsCollapsed"
              >
                {{ diagnosticsCollapsed ? '展开' : '收起' }}
              </button>
            </div>
            <ul v-show="!diagnosticsCollapsed" class="diagnostics-list have-scrollbar">
              <li
                v-for="(item, idx) in exportResult.diagnostics"
                :key="idx"
                class="diag-item"
                :class="item.level"
              >
                <span class="diag-badge">{{ item.level === 'warn' ? '警告' : '提示' }}</span>
                <span class="diag-text">{{ item.message }}</span>
              </li>
            </ul>
          </div>

          <!-- 实时代码预览 -->
          <div class="code-panel">
            <div class="code-panel-header">
              <div class="code-meta">
                <span class="format-pill">{{ format === 'xml' ? 'Mode-9 XML' : 'BAS v2' }}</span>
                <span>共 {{ allLines.length.toLocaleString() }} 行</span>
                <span v-if="isPreviewTruncated" class="truncate-note">
                  （预览前 {{ PREVIEW_LINE_LIMIT.toLocaleString() }} 行，复制与导出均包含完整内容）
                </span>
              </div>
              <button
                v-if="isPreviewTruncated"
                type="button"
                class="text-toggle-btn"
                @click="showFullPreview = true"
              >
                展开全部
              </button>
              <button
                v-else-if="showFullPreview && allLines.length > PREVIEW_LINE_LIMIT"
                type="button"
                class="text-toggle-btn"
                @click="showFullPreview = false"
              >
                收起预览
              </button>
            </div>

            <div class="code-viewer have-scrollbar">
              <div v-if="exportResult.stats.exportedSourceCount === 0" class="empty-preview">
                当前范围内没有可导出的可见弹幕（空文本、时长 ≤ 0 或全程透明弹幕会被跳过）。
              </div>
              <div v-else class="code-grid">
                <div class="line-numbers" aria-hidden="true">
                  <span v-for="n in visibleLines.length" :key="n">{{ n }}</span>
                </div>
                <pre class="code-content"><code>{{ visiblePreviewText }}</code></pre>
              </div>
            </div>
          </div>
        </div>
      </div>

      <footer class="dialog-footer">
        <span class="footer-tip">
          严格遵循 BAS v2 规范：def 先于 set · 无空格缓动 · 正交通道无冲突 · 黑描边 0x000001
        </span>
        <div class="footer-buttons">
          <button type="button" class="secondary-button" @click="close">关闭</button>
          <button
            type="button"
            class="secondary-button copy-button"
            :class="{ copied: justCopied }"
            :disabled="!canExport"
            @click="copyOutput"
          >
            {{ justCopied ? '✓ 已复制' : '复制代码' }}
          </button>
          <button
            type="button"
            class="primary-button"
            :disabled="!canExport"
            @click="exportToFile"
          >
            导出文件 ({{ format === 'xml' ? '.xml' : '.bas' }})
          </button>
        </div>
      </footer>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, toRaw, watch } from 'vue'
import { writeText } from '@tauri-apps/plugin-clipboard-manager'
import {
  exportM7ToBas,
  type BasCoordinateMode,
  type BasExportFormat,
  type BasTimeOriginMode,
} from '@/core/basExporter'
import { saveBlobWithFallback, useEditorStore } from '@/store/editor'
import { useNoticeStore } from '@/store/notice'
import { useHelpStore } from '@/store/help'
import { isTauriRuntime } from '@/utils/tauriBackend'

const PREVIEW_LINE_LIMIT = 1500

const props = defineProps<{
  visible: boolean
}>()

const emit = defineEmits<{
  'update:visible': [visible: boolean]
}>()

const store = useEditorStore()
const notice = useNoticeStore()
const help = useHelpStore()

const scope = ref<'selected' | 'all'>('all')
const coordinateMode = ref<BasCoordinateMode>('percent')
const mergeChains = ref(true)
const seamToleranceMs = ref(50)
const positionTolerancePx = ref(2)
const timeOrigin = ref<BasTimeOriginMode>('relative')
const format = ref<BasExportFormat>('bas')
const splitScenes = ref(false)
const sceneGapThresholdMs = ref(3000)
const maxSceneKb = ref(64)
const includeComments = ref(true)

const diagnosticsCollapsed = ref(false)
const showFullPreview = ref(false)
const justCopied = ref(false)
let copyResetTimer: ReturnType<typeof setTimeout> | null = null

const totalCount = computed(() => store.danmakus.length)
const selectedCount = computed(() => store.selectedIds.length)

const targetDanmakus = computed(() => {
  // 依赖 danmakusRevision 确保原地字段修改也能及时触发预览刷新
  void store.danmakusRevision
  const rawList = toRaw(store.danmakus)
  if (scope.value === 'selected' && store.selectedIds.length > 0) {
    const selectedSet = new Set(store.selectedIds)
    return rawList.filter((d) => selectedSet.has(d.id))
  }
  return rawList
})

const safeSeamToleranceMs = computed(() => {
  const n = Number(seamToleranceMs.value)
  return Number.isFinite(n) ? Math.max(0, Math.min(2000, n)) : 50
})

const safePositionTolerancePx = computed(() => {
  const n = Number(positionTolerancePx.value)
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 2
})

const safeSceneGapThresholdMs = computed(() => {
  const n = Number(sceneGapThresholdMs.value)
  return Number.isFinite(n) ? Math.max(0, Math.min(60000, n)) : 3000
})

const safeMaxSceneBytes = computed(() => {
  const kb = Number(maxSceneKb.value)
  if (!Number.isFinite(kb) || kb <= 0) return 0
  return Math.round(Math.min(1024, kb) * 1024)
})

const exportResult = computed(() => {
  if (!props.visible) {
    return exportM7ToBas([], { includeComments: false })
  }
  return exportM7ToBas(targetDanmakus.value, {
    screenWidth: store.screenWidth,
    screenHeight: store.screenHeight,
    coordinateMode: coordinateMode.value,
    timeOrigin: timeOrigin.value,
    format: format.value,
    mergeChains: mergeChains.value,
    seamToleranceMs: safeSeamToleranceMs.value,
    positionTolerancePx: safePositionTolerancePx.value,
    includeComments: includeComments.value,
    splitScenes: splitScenes.value,
    sceneGapThresholdMs: safeSceneGapThresholdMs.value,
    maxSceneBytes: safeMaxSceneBytes.value,
  })
})

const allLines = computed(() => {
  const text = exportResult.value.output
  return text ? text.split('\n') : []
})

const isPreviewTruncated = computed(() => (
  !showFullPreview.value && allLines.value.length > PREVIEW_LINE_LIMIT
))

const visibleLines = computed(() => (
  isPreviewTruncated.value
    ? allLines.value.slice(0, PREVIEW_LINE_LIMIT)
    : allLines.value
))

const visiblePreviewText = computed(() => visibleLines.value.join('\n'))

const canExport = computed(() => (
  exportResult.value.stats.exportedSourceCount > 0 && exportResult.value.output.length > 0
))

const formattedByteSize = computed(() => {
  const bytes = exportResult.value.stats.scriptByteSize
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(2)} KB`
})

function formatTimestampMs(ms: number): string {
  const safe = Math.max(0, Math.round(ms))
  const minutes = Math.floor(safe / 60000)
  const seconds = Math.floor((safe % 60000) / 1000)
  const millis = safe % 1000
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`
}

const formattedBaseTime = computed(() => {
  const ms = exportResult.value.stats.baseTimeMs
  return `${formatTimestampMs(ms)} (${(ms / 1000).toFixed(2)}s)`
})

const formattedDuration = computed(() => {
  const ms = exportResult.value.stats.totalDurationMs
  return `${(ms / 1000).toFixed(2)}s`
})

function sanitizeFilenameBase(rawName?: string | null): string {
  if (typeof rawName !== 'string') return 'danmaku'
  const cleaned = rawName
    .trim()
    .replace(/\.(json|xml|bas|txt)$/i, '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '')
  return cleaned || 'danmaku'
}

async function copyTextWithFallback(text: string): Promise<void> {
  if (isTauriRuntime()) {
    try {
      await writeText(text)
      return
    } catch {
      // 回退至浏览器剪贴板 API
    }
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return
    } catch {
      // 回退至隐藏 textarea
    }
  }
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.style.position = 'fixed'
  textarea.style.left = '-9999px'
  textarea.style.top = '0'
  document.body.appendChild(textarea)
  textarea.focus()
  textarea.select()
  const ok = document.execCommand('copy')
  document.body.removeChild(textarea)
  if (!ok) {
    throw new Error('剪贴板写入失败，请手动选中代码复制')
  }
}

async function copyOutput() {
  if (!canExport.value) return
  try {
    await copyTextWithFallback(exportResult.value.output)
    justCopied.value = true
    if (copyResetTimer !== null) {
      clearTimeout(copyResetTimer)
    }
    copyResetTimer = setTimeout(() => {
      justCopied.value = false
      copyResetTimer = null
    }, 1800)
    notice.log(
      `[BAS 导出] 已复制 ${format.value === 'xml' ? '模式 9 XML' : 'BAS v2 脚本'}（${exportResult.value.stats.basObjectCount} 个对象，${formattedByteSize.value}）`,
      'success'
    )
  } catch (error) {
    notice.alert(
      error instanceof Error ? error.message : String(error),
      'error',
      '复制失败',
      error
    )
  }
}

async function exportToFile() {
  if (!canExport.value) return
  const baseName = sanitizeFilenameBase(store.activeFolderProjectConfig?.name)
  const isXml = format.value === 'xml'
  const filename = isXml ? `${baseName}_bas.xml` : `${baseName}.bas`
  const mimeType = isXml ? 'application/xml;charset=utf-8' : 'text/plain;charset=utf-8'
  const blob = new Blob([exportResult.value.output], { type: mimeType })

  try {
    const saved = await saveBlobWithFallback(
      blob,
      filename,
      isXml
        ? {
            description: 'Bilibili 模式 9 BAS XML 弹幕文件',
            accept: {
              'application/xml': ['.xml'],
              'text/xml': ['.xml'],
            },
          }
        : {
            description: 'Bilibili BAS 高级弹幕脚本',
            accept: {
              'text/plain': ['.bas', '.txt'],
            },
          }
    )
    if (saved) {
      notice.log(
        `[BAS 导出] 已导出 ${filename}（${exportResult.value.stats.basObjectCount} 个对象，${formattedByteSize.value}）`,
        'success'
      )
    }
  } catch (error) {
    notice.alert(
      error instanceof Error ? error.message : String(error),
      'error',
      '导出 BAS 文件失败',
      error
    )
  }
}

function openHelp() {
  help.show('import-export-bas')
}

function close() {
  emit('update:visible', false)
}

function handleKeyDown(event: KeyboardEvent) {
  if (!props.visible || event.isComposing || help.isVisible || notice.isVisible) {
    return
  }
  if (event.key === 'Escape') {
    if (event.target instanceof HTMLSelectElement) return
    event.preventDefault()
    event.stopPropagation()
    close()
  }
}

watch(
  () => props.visible,
  (visible) => {
    if (!visible) {
      window.removeEventListener('keydown', handleKeyDown, true)
      return
    }
    showFullPreview.value = false
    justCopied.value = false
    // 若打开时已有选中弹幕，默认切换到当前选中；否则导出全部
    scope.value = store.selectedIds.length > 0 ? 'selected' : 'all'
    window.addEventListener('keydown', handleKeyDown, true)
  }
)

watch(selectedCount, (count) => {
  if (count === 0 && scope.value === 'selected') {
    scope.value = 'all'
  }
})

watch(
  [format, scope, coordinateMode, mergeChains, timeOrigin, splitScenes],
  () => {
    showFullPreview.value = false
  }
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeyDown, true)
  if (copyResetTimer !== null) {
    clearTimeout(copyResetTimer)
    copyResetTimer = null
  }
})
</script>

<style scoped>
.bas-export-mask {
  position: fixed;
  inset: 0;
  z-index: 9995;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.52);
  backdrop-filter: blur(3px);
  padding: 16px;
  color: #e8e8e8;
}

.bas-export-card {
  display: flex;
  flex-direction: column;
  width: min(1120px, calc(100vw - 32px));
  height: min(760px, calc(100vh - 32px));
  border: 1px solid #444;
  border-radius: 8px;
  background: #1e1e1e;
  box-shadow: 0 20px 64px rgba(0, 0, 0, 0.6);
  overflow: hidden;
}

.dialog-header,
.dialog-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 18px;
  background: #232426;
  flex-shrink: 0;
}

.dialog-header {
  border-bottom: 1px solid #393a3d;
  font-size: 14px;
}

.header-title-group {
  display: flex;
  align-items: center;
  gap: 10px;
}

.shortcut-badge {
  padding: 2px 6px;
  border: 1px solid #4a4c50;
  border-radius: 3px;
  background: #2d2e31;
  color: #a9adb4;
  font-family: 'Consolas', 'Courier New', monospace;
  font-size: 11px;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.icon-button {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: #b7b7b7;
  font-size: 14px;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}

.icon-button:hover {
  background: rgba(255, 255, 255, 0.08);
  color: #fff;
}

.dialog-main {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}

/* ── 左侧配置区 ── */
.controls-pane {
  width: 340px;
  min-width: 300px;
  flex-shrink: 0;
  padding: 14px 16px;
  border-right: 1px solid #36373a;
  background: #1b1c1e;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.control-block {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding-bottom: 12px;
  border-bottom: 1px solid #2b2c2f;
}

.control-block:last-child {
  border-bottom: none;
  padding-bottom: 0;
}

.control-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 600;
  color: #d4d7dc;
}

.label-meta {
  font-weight: 400;
  color: #8f949d;
  font-size: 11px;
}

.segmented-group {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.seg-btn {
  padding: 7px 8px;
  border: 1px solid #44464a;
  border-radius: 4px;
  background: #252629;
  color: #c7cbd1;
  font-size: 12px;
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s, color 0.15s;
}

.seg-btn:hover:not(:disabled) {
  border-color: #63676e;
  background: #2e3034;
  color: #fff;
}

.seg-btn.active {
  border-color: #3f8ce8;
  background: rgba(36, 118, 210, 0.24);
  color: #eef6ff;
  font-weight: 600;
}

.seg-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.checkbox-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 12px;
  color: #d8dbe0;
  cursor: pointer;
  line-height: 1.45;
}

.checkbox-row input[type='checkbox'] {
  margin-top: 2px;
  accent-color: #4b96f3;
  cursor: pointer;
}

.checkbox-row code {
  padding: 0 4px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.08);
  font-family: 'Consolas', 'Courier New', monospace;
  font-size: 11px;
}

.inline-fields {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 4px;
}

.mini-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 11px;
  color: #9ea3ac;
}

.mini-field input {
  box-sizing: border-box;
  width: 100%;
  padding: 5px 8px;
  border: 1px solid #484a4f;
  border-radius: 3px;
  background: #141517;
  color: #eee;
  font-size: 12px;
  outline: none;
}

.mini-field input:focus {
  border-color: #4b96f3;
}

.xml-split-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 4px;
  padding: 8px 10px;
  border: 1px solid #323438;
  border-radius: 4px;
  background: #161719;
}

.control-hint {
  margin: 0;
  font-size: 11px;
  line-height: 1.45;
  color: #8c919a;
}

/* ── 右侧预览区 ── */
.preview-pane {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px;
  overflow: hidden;
  background: #18191b;
}

.stats-bar {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
  flex-shrink: 0;
}

.stat-card {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid #323438;
  border-radius: 5px;
  background: #202124;
}

.stat-label {
  font-size: 11px;
  color: #9398a1;
}

.stat-value {
  font-size: 13px;
  font-weight: 600;
  color: #f0f2f5;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.stat-value.positive {
  color: #6bd48a;
}

.stat-sub {
  font-size: 10.5px;
  color: #848993;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.stat-sub.accent {
  color: #7ab7ff;
}

/* ── 诊断面板 ── */
.diagnostics-box {
  flex-shrink: 0;
  border: 1px solid #36383d;
  border-radius: 5px;
  background: #202124;
  overflow: hidden;
}

.diagnostics-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  font-size: 11.5px;
  font-weight: 600;
  color: #c5c9d0;
  background: #25262a;
  border-bottom: 1px solid #313338;
}

.diagnostics-list {
  list-style: none;
  margin: 0;
  padding: 6px 10px;
  max-height: 112px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.diag-item {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  font-size: 11.5px;
  line-height: 1.45;
  color: #c8ccd3;
}

.diag-badge {
  flex-shrink: 0;
  padding: 1px 5px;
  border-radius: 3px;
  font-size: 10.5px;
  font-weight: 600;
}

.diag-item.warn .diag-badge {
  background: rgba(243, 196, 107, 0.18);
  color: #f3c46b;
  border: 1px solid rgba(243, 196, 107, 0.35);
}

.diag-item.info .diag-badge {
  background: rgba(102, 170, 255, 0.16);
  color: #82baff;
  border: 1px solid rgba(102, 170, 255, 0.3);
}

.text-toggle-btn {
  border: none;
  background: transparent;
  color: #79b6ff;
  font-size: 11.5px;
  cursor: pointer;
  padding: 2px 4px;
}

.text-toggle-btn:hover {
  text-decoration: underline;
}

/* ── 代码预览 ── */
.code-panel {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border: 1px solid #35373b;
  border-radius: 5px;
  background: #131416;
  overflow: hidden;
}

.code-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  background: #222326;
  border-bottom: 1px solid #333539;
  font-size: 11.5px;
  color: #9ea3ac;
  flex-shrink: 0;
}

.code-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.format-pill {
  padding: 1px 6px;
  border-radius: 3px;
  background: rgba(36, 118, 210, 0.25);
  border: 1px solid rgba(75, 150, 243, 0.45);
  color: #a9d0ff;
  font-weight: 600;
  font-size: 11px;
}

.truncate-note {
  color: #b59e6b;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.code-viewer {
  flex: 1;
  min-height: 0;
  overflow: auto;
  user-select: text;
  -webkit-user-select: text;
}

.empty-preview {
  padding: 36px 20px;
  text-align: center;
  font-size: 13px;
  color: #888d96;
}

.code-grid {
  display: flex;
  min-width: 100%;
  width: fit-content;
  font-family: 'Cascadia Code', 'Consolas', 'Fira Code', 'Courier New', monospace;
  font-size: 12px;
  line-height: 1.55;
}

.line-numbers {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  padding: 10px 10px 10px 8px;
  min-width: 38px;
  text-align: right;
  color: #5b6069;
  background: #17181b;
  border-right: 1px solid #292b2f;
  user-select: none;
  -webkit-user-select: none;
}

.code-content {
  margin: 0;
  padding: 10px 14px;
  color: #dce1e8;
  white-space: pre;
  tab-size: 4;
}

/* ── 底部操作栏 ── */
.dialog-footer {
  border-top: 1px solid #393a3d;
  gap: 12px;
}

.footer-tip {
  font-size: 11.5px;
  color: #8d929b;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.footer-buttons {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.secondary-button,
.primary-button {
  padding: 7px 14px;
  border-radius: 4px;
  border: 1px solid #444;
  background: #2d2d2d;
  color: #e0e0e0;
  font-size: 13px;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}

.secondary-button:hover:not(:disabled) {
  background: #3d3d3d;
  border-color: #666;
  color: #fff;
}

.copy-button.copied {
  border-color: #3d9a5c;
  background: rgba(61, 154, 92, 0.24);
  color: #9df2b8;
}

.primary-button {
  background: #2476d2;
  border-color: #2f82de;
  color: #fff;
}

.primary-button:hover:not(:disabled) {
  background: #387ccb;
  border-color: #6182b1;
}

button:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

@media (max-width: 920px) {
  .dialog-main {
    flex-direction: column;
    overflow-y: auto;
  }

  .controls-pane {
    width: auto;
    min-width: 0;
    border-right: none;
    border-bottom: 1px solid #36373a;
    overflow-y: visible;
  }

  .stats-bar {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .code-panel {
    min-height: 260px;
  }

  .footer-tip {
    display: none;
  }
}
</style>
