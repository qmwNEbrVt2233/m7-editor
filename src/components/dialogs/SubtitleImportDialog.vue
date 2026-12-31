<template>
  <div
    v-if="visible"
    class="subtitle-import-overlay"
    @mousedown.self="close"
    @dragover.prevent="onDragOver"
    @dragleave="onDragLeave"
    @drop.prevent="onDropFile"
  >
    <section
      class="subtitle-import-modal"
      :class="{ 'is-dragging': isDraggingFile }"
      role="dialog"
      aria-modal="true"
      aria-label="导入字幕或外部工程"
    >
      <header class="modal-header no-select">
        <div class="header-title-wrap">
          <h2>导入字幕 / 外部工程</h2>
          <p>支持 SRT / LRC / ASS / SSA / AviUtl EXO · Ctrl+Shift+I 开关 · 按 H 查看帮助</p>
        </div>

        <div class="header-controls">
          <div class="segmented" role="tablist" aria-label="输入方式">
            <button
              type="button"
              role="tab"
              class="seg-btn"
              :class="{ active: inputMode === 'file' }"
              :aria-selected="inputMode === 'file'"
              @click="inputMode = 'file'"
            >
              文件导入
            </button>
            <button
              type="button"
              role="tab"
              class="seg-btn"
              :class="{ active: inputMode === 'paste' }"
              :aria-selected="inputMode === 'paste'"
              @click="inputMode = 'paste'"
            >
              直接粘贴文本
            </button>
          </div>
          <button type="button" class="close-btn" aria-label="关闭" @click="close">✕</button>
        </div>
      </header>

      <div class="modal-body">
        <!-- 输入区 -->
        <section class="source-bar">
          <div v-if="inputMode === 'file'" class="dropzone" :class="{ active: isDraggingFile }" @click="triggerFilePicker">
            <input
              ref="fileInputRef"
              type="file"
              accept=".srt,.lrc,.ass,.ssa,.exo,.txt"
              style="display: none"
              @change="onFileInputChange"
            />
            <div class="dropzone-main">
              <strong v-if="!loadedFileName">点击选择或拖拽字幕 / AviUtl EXO 文件到此处</strong>
              <strong v-else class="loaded-file-name">已加载：{{ loadedFileName }}</strong>
              <span class="dropzone-hint">支持 .srt · .lrc · .ass · .ssa · .exo（自动识别 UTF-8 / Shift-JIS / GBK / UTF-16）</span>
            </div>
            <button type="button" class="btn-secondary" @click.stop="triggerFilePicker">
              {{ loadedFileName ? '重新选择' : '浏览文件' }}
            </button>
          </div>

          <div v-else class="paste-box">
            <div class="paste-toolbar">
              <span class="paste-label">粘贴 SRT / LRC / ASS / SSA / EXO 文本内容（实时解析预览）</span>
              <div class="paste-actions">
                <button type="button" class="btn-mini" @click="pasteFromClipboard">从剪贴板粘贴</button>
                <button type="button" class="btn-mini" :disabled="!pastedText" @click="clearPasteText">清空</button>
              </div>
            </div>
            <textarea
              v-model="pastedText"
              class="paste-textarea have-scrollbar"
              rows="5"
              placeholder="在此粘贴字幕文本，例如：&#10;1&#10;00:00:01,000 --> 00:00:04,500&#10;第一句台词&#10;&#10;或 [00:12.00]歌词 / [Script Info] ASS / [exedit] EXO"
            ></textarea>
          </div>

          <!-- 解析状态摘要条 -->
          <div class="parse-status-row">
            <label class="format-select-wrap">
              <span>识别格式</span>
              <select v-model="formatOverride" class="dark-select compact-select">
                <option value="auto">自动检测</option>
                <option value="srt">SRT (.srt)</option>
                <option value="lrc">LRC (.lrc)</option>
                <option value="ass">ASS / SSA (.ass/.ssa)</option>
                <option value="exo">AviUtl EXO (.exo)</option>
              </select>
            </label>

            <template v-if="parseResult">
              <span class="badge badge-format">{{ formatLabel(parseResult.format) }}</span>
              <span v-if="parseResult.encoding" class="badge badge-neutral">{{ parseResult.encoding.toUpperCase() }}</span>
              <span class="badge badge-info">原始 {{ parseResult.cues.length }} 条 → 生成 {{ convertedResult.danmakus.length }} 条</span>
              <span v-if="convertedResult.danmakus.length > 0" class="badge badge-neutral">
                时间范围 {{ formatTime(convertedResult.minStartTime) }} ~ {{ formatTime(convertedResult.maxEndTime) }}
              </span>
              <span v-if="parseResult.sourceResolution" class="badge badge-neutral">
                源画布 {{ parseResult.sourceResolution.width }}×{{ parseResult.sourceResolution.height }}
              </span>
              <span v-if="parseResult.metadata.fps" class="badge badge-neutral">
                {{ parseResult.metadata.fps }} fps
              </span>
            </template>
            <span v-else-if="parseError" class="status-error">{{ parseError }}</span>
            <span v-else class="status-muted">请选择文件或粘贴文本以开始预览</span>
          </div>

          <!-- 警告信息 -->
          <div v-if="allWarnings.length > 0" class="warnings-box have-scrollbar">
            <div v-for="(warn, idx) in allWarnings" :key="idx" class="warning-line">
              ⚠ {{ warn }}
            </div>
          </div>
        </section>

        <!-- 下半部分：左侧配置 + 右侧预览表 -->
        <div class="workspace-grid">
          <aside class="options-column have-scrollbar">
            <section class="option-group">
              <h3>默认样式</h3>
              <div class="form-grid-2">
                <label class="field-item full-span">
                  <span>默认字体</span>
                  <input
                    v-model="defaultFont"
                    type="text"
                    list="subtitle-import-font-presets"
                    class="dark-input"
                    placeholder="Microsoft YaHei"
                  />
                  <datalist id="subtitle-import-font-presets">
                    <option value="Microsoft YaHei">微软雅黑</option>
                    <option value="SimHei">黑体</option>
                    <option value="SimSun">宋体</option>
                    <option value="NSimSun">新宋体</option>
                    <option value="FangSong">仿宋</option>
                    <option value="KaiTi">楷体</option>
                    <option value="Arial">Arial</option>
                  </datalist>
                </label>

                <label class="field-item">
                  <span>字号 (10~127)</span>
                  <input
                    v-model.number="defaultSize"
                    type="number"
                    min="10"
                    max="127"
                    class="dark-input"
                  />
                </label>

                <label class="field-item">
                  <span>默认颜色</span>
                  <div class="color-row">
                    <input
                      type="color"
                      :value="colorPickerValue"
                      class="color-picker"
                      @input="onColorPickerInput"
                    />
                    <input
                      v-model="defaultColor"
                      type="text"
                      class="dark-input"
                      placeholder="#FFFFFF"
                    />
                  </div>
                </label>
              </div>

              <label class="checkbox-row">
                <input v-model="defaultStroke" type="checkbox" />
                <span>默认开启描边</span>
              </label>

              <label v-if="hasSourceStyling" class="checkbox-row">
                <input v-model="overrideSourceStyle" type="checkbox" />
                <span>强制使用上述默认样式覆盖源文件字体/字号/颜色</span>
              </label>
            </section>

            <section class="option-group">
              <h3>位置与排版</h3>
              <label class="field-item">
                <span>位置模式</span>
                <select v-model="positionMode" class="dark-select">
                  <option value="bottom-center">底部居中（标准字幕位）</option>
                  <option value="center">屏幕正中</option>
                  <option value="top-center">顶部居中</option>
                  <option value="preserve-source" :disabled="!canPreserveSourceCoords">
                    保留源坐标（ASS / EXO）{{ canPreserveSourceCoords ? '' : ' — 当前源无坐标' }}
                  </option>
                </select>
              </label>

              <label v-if="parseResult?.sourceResolution" class="checkbox-row">
                <input v-model="scaleFromSourceResolution" type="checkbox" />
                <span>
                  按画布比例缩放坐标与字号（{{ parseResult.sourceResolution.width }}×{{ parseResult.sourceResolution.height }}
                  → {{ store.screenWidth }}×{{ store.screenHeight }}）
                </span>
              </label>

              <label class="checkbox-row">
                <input v-model="splitMultiline" type="checkbox" />
                <span>将多行字幕拆分为独立弹幕条目（逐行垂直排列）</span>
              </label>
            </section>

            <section v-if="effectiveFormat === 'lrc'" class="option-group">
              <h3>LRC 歌词选项</h3>
              <div class="form-grid-2">
                <label class="field-item">
                  <span>末行默认时长 (ms)</span>
                  <input
                    v-model.number="lrcDefaultDurationMs"
                    type="number"
                    min="100"
                    max="60000"
                    step="100"
                    class="dark-input"
                  />
                </label>
                <label class="field-item">
                  <span>单行最大时长 (ms, 0=不限)</span>
                  <input
                    v-model.number="lrcMaxDurationMs"
                    type="number"
                    min="0"
                    max="120000"
                    step="500"
                    class="dark-input"
                  />
                </label>
              </div>
              <label class="field-item">
                <span>增强卡拉 OK 标签 &lt;mm:ss.xx&gt;</span>
                <select v-model="lrcKaraokeMode" class="dark-select">
                  <option value="strip">移除标签（按整行导入）</option>
                  <option value="split">按标签拆分为逐词/逐段弹幕</option>
                </select>
              </label>
            </section>

            <section class="option-group">
              <h3>时间与写入方式</h3>
              <label class="field-item">
                <span>时间偏移 (ms，支持负值)</span>
                <input
                  v-model.number="timeOffsetMs"
                  type="number"
                  step="100"
                  class="dark-input"
                />
              </label>

              <label class="checkbox-row">
                <input v-model="alignEarliestToPlayhead" type="checkbox" />
                <span>将最早一条对齐到当前播放头（{{ formatTime(store.currentTime) }}）</span>
              </label>

              <div class="write-mode-row">
                <label class="radio-card" :class="{ active: importMode === 'merge' }">
                  <input v-model="importMode" type="radio" value="merge" />
                  <div>
                    <strong>合并到当前工程</strong>
                    <span>保留已有 {{ store.danmakus.length }} 条弹幕并自动避让 Layer</span>
                  </div>
                </label>
                <label class="radio-card danger" :class="{ active: importMode === 'replace' }">
                  <input v-model="importMode" type="radio" value="replace" />
                  <div>
                    <strong>替换当前工程</strong>
                    <span>清空现有弹幕并写入导入结果（支持 Ctrl+Z 撤销）</span>
                  </div>
                </label>
              </div>
            </section>
          </aside>

          <!-- 右侧预览表 -->
          <section class="preview-column">
            <div class="preview-header no-select">
              <strong>导入预览（共 {{ convertedResult.danmakus.length }} 条）</strong>
              <span v-if="convertedResult.danmakus.length > PREVIEW_LIMIT" class="preview-limit-hint">
                仅预览前 {{ PREVIEW_LIMIT }} 条，确认后将导入全部 {{ convertedResult.danmakus.length }} 条
              </span>
            </div>

            <div class="preview-table-wrap have-scrollbar">
              <div v-if="convertedResult.danmakus.length === 0" class="preview-empty">
                <p v-if="parseError">{{ parseError }}</p>
                <p v-else>暂无可预览的弹幕条目</p>
              </div>
              <table v-else class="preview-table">
                <thead>
                  <tr>
                    <th class="col-idx">#</th>
                    <th class="col-time">开始时间</th>
                    <th class="col-dur">时长</th>
                    <th class="col-pos">坐标 (S→E)</th>
                    <th class="col-style">样式</th>
                    <th class="col-text">文本内容</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(item, idx) in previewRows" :key="idx">
                    <td class="col-idx">{{ idx + 1 }}</td>
                    <td class="col-time mono">{{ formatTime(item.startTime) }}</td>
                    <td class="col-dur mono">{{ item.animation.duration }}ms</td>
                    <td class="col-pos mono">
                      <template v-if="item.transform.start.x === item.transform.end.x && item.transform.start.y === item.transform.end.y">
                        ({{ item.transform.start.x }}, {{ item.transform.start.y }})
                      </template>
                      <template v-else>
                        ({{ item.transform.start.x }},{{ item.transform.start.y }})→({{ item.transform.end.x }},{{ item.transform.end.y }})
                      </template>
                    </td>
                    <td class="col-style">
                      <span class="swatch" :style="{ backgroundColor: item.content.color }"></span>
                      <span class="mono">{{ item.content.size }}px</span>
                    </td>
                    <td class="col-text" :title="item.content.text">
                      {{ item.content.text.replace(/\n/g, ' ↵ ') }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>

      <footer class="modal-footer no-select">
        <span class="footer-hint">
          <template v-if="convertedResult.danmakus.length > 0">
            {{ importMode === 'replace' ? '替换写入' : '合并写入' }} {{ convertedResult.danmakus.length }} 条弹幕 · 自动生成单条可撤销历史快照
          </template>
          <template v-else>
            支持 SRT / LRC / ASS / SSA / AviUtl EXO
          </template>
        </span>
        <div class="footer-actions">
          <button type="button" class="btn-secondary" @click="close">取消</button>
          <button
            type="button"
            class="btn-primary"
            :disabled="importing || convertedResult.danmakus.length === 0"
            @click="confirmImport"
          >
            {{ importing ? '正在导入…' : `确认导入 (${convertedResult.danmakus.length} 条)` }}
          </button>
        </div>
      </footer>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { readText } from '@tauri-apps/plugin-clipboard-manager'
import { useEditorStore } from '@/store/editor'
import { useNoticeStore } from '@/store/notice'
import { formatTime } from '@/utils/common/time'
import { normalizeColor } from '@/utils/common/validation'
import { isTauriRuntime } from '@/platform/tauriBackend'
import {
  convertSubtitleCuesToDanmakus,
  parseSubtitleBytes,
  parseSubtitleText,
  type LrcKaraokeMode,
  type SubtitleFormat,
  type SubtitleFormatInput,
  type SubtitleParseResult,
  type SubtitlePositionMode
} from '@/utils/io/subtitleImporter'

const props = defineProps<{
  visible: boolean
}>()

const emit = defineEmits<{
  'update:visible': [visible: boolean]
}>()

const PREVIEW_LIMIT = 200

const store = useEditorStore()
const notice = useNoticeStore()

const fileInputRef = ref<HTMLInputElement | null>(null)
const inputMode = ref<'file' | 'paste'>('file')
const isDraggingFile = ref(false)
const loadedFileName = ref('')
const loadedBytes = ref<Uint8Array | null>(null)
const pastedText = ref('')
const formatOverride = ref<SubtitleFormatInput>('auto')

// 导入配置
const defaultFont = ref('Microsoft YaHei')
const defaultSize = ref(32)
const defaultColor = ref('#FFFFFF')
const defaultStroke = ref(true)
const overrideSourceStyle = ref(false)
const positionMode = ref<SubtitlePositionMode>('bottom-center')
const scaleFromSourceResolution = ref(true)
const splitMultiline = ref(false)
const timeOffsetMs = ref(0)
const alignEarliestToPlayhead = ref(false)
const importMode = ref<'merge' | 'replace'>('merge')

// LRC 选项
const lrcDefaultDurationMs = ref(3000)
const lrcMaxDurationMs = ref(8000)
const lrcKaraokeMode = ref<LrcKaraokeMode>('strip')

const importing = ref(false)
const parseError = ref('')
const parseResult = ref<SubtitleParseResult | null>(null)

const colorPickerValue = computed(() => {
  return (normalizeColor(defaultColor.value) || '#FFFFFF').toLowerCase()
})

const effectiveFormat = computed<SubtitleFormat | null>(() => {
  if (parseResult.value) return parseResult.value.format
  return formatOverride.value === 'auto' ? null : formatOverride.value
})

const canPreserveSourceCoords = computed(() => Boolean(parseResult.value?.metadata.hasSourceCoords))

const hasSourceStyling = computed(() => {
  if (!parseResult.value) return false
  if (parseResult.value.format === 'ass' || parseResult.value.format === 'exo') return true
  return parseResult.value.cues.some((cue) => Boolean(cue.color || cue.font || cue.size))
})

function formatLabel(format: SubtitleFormat): string {
  switch (format) {
    case 'srt': return 'SRT'
    case 'lrc': return 'LRC'
    case 'ass': return 'ASS / SSA'
    case 'exo': return 'AviUtl EXO'
  }
}

function runParse(autoSelectPositionMode = false) {
  parseError.value = ''
  const parseOptions = {
    format: formatOverride.value,
    lrcDefaultDurationMs: Number.isFinite(lrcDefaultDurationMs.value) ? lrcDefaultDurationMs.value : 3000,
    lrcMaxDurationMs: Number.isFinite(lrcMaxDurationMs.value) ? lrcMaxDurationMs.value : 8000,
    lrcKaraokeMode: lrcKaraokeMode.value
  }

  try {
    if (inputMode.value === 'file') {
      if (!loadedBytes.value || loadedBytes.value.length === 0) {
        parseResult.value = null
        return
      }
      parseResult.value = parseSubtitleBytes(loadedBytes.value, {
        ...parseOptions,
        fileName: loadedFileName.value
      })
    } else {
      if (!pastedText.value.trim()) {
        parseResult.value = null
        return
      }
      parseResult.value = parseSubtitleText(pastedText.value, parseOptions)
    }

    if (autoSelectPositionMode && parseResult.value) {
      positionMode.value = parseResult.value.metadata.hasSourceCoords
        ? 'preserve-source'
        : 'bottom-center'
    } else if (parseResult.value && !parseResult.value.metadata.hasSourceCoords && positionMode.value === 'preserve-source') {
      positionMode.value = 'bottom-center'
    }

    if (parseResult.value && parseResult.value.cues.length === 0) {
      parseError.value = '解析完成，但未提取到有效字幕/文本条目'
    }
  } catch (error) {
    parseResult.value = null
    parseError.value = error instanceof Error ? error.message : String(error)
  }
}

const convertedResult = computed(() => {
  if (!parseResult.value || parseResult.value.cues.length === 0) {
    return { danmakus: [], warnings: [], minStartTime: 0, maxEndTime: 0 }
  }
  return convertSubtitleCuesToDanmakus(parseResult.value, {
    screenWidth: store.screenWidth,
    screenHeight: store.screenHeight,
    defaultFont: defaultFont.value,
    defaultSize: Number.isFinite(defaultSize.value) ? defaultSize.value : 32,
    defaultColor: defaultColor.value,
    defaultStroke: defaultStroke.value,
    positionMode: positionMode.value,
    scaleFromSourceResolution: scaleFromSourceResolution.value,
    overrideSourceStyle: overrideSourceStyle.value,
    timeOffsetMs: Number.isFinite(timeOffsetMs.value) ? timeOffsetMs.value : 0,
    alignEarliestToMs: alignEarliestToPlayhead.value ? store.currentTime : undefined,
    splitMultiline: splitMultiline.value,
    allowNegativeCoords: store.allowNegativeValues
  })
})

const previewRows = computed(() => convertedResult.value.danmakus.slice(0, PREVIEW_LIMIT))

const allWarnings = computed(() => {
  const list: string[] = []
  if (parseResult.value?.warnings?.length) list.push(...parseResult.value.warnings)
  if (convertedResult.value.warnings.length) list.push(...convertedResult.value.warnings)
  return [...new Set(list)]
})

watch(
  [inputMode, pastedText, formatOverride, lrcDefaultDurationMs, lrcMaxDurationMs, lrcKaraokeMode],
  () => {
    if (props.visible) {
      runParse(false)
    }
  }
)

watch(
  () => props.visible,
  (open) => {
    if (open) {
      isDraggingFile.value = false
      runParse(false)
    }
  }
)

function triggerFilePicker() {
  fileInputRef.value?.click()
}

async function loadSelectedFile(file: File) {
  try {
    const buffer = await file.arrayBuffer()
    loadedFileName.value = file.name
    loadedBytes.value = new Uint8Array(buffer)
    inputMode.value = 'file'
    formatOverride.value = 'auto'
    runParse(true)
  } catch (error) {
    parseError.value = `读取文件失败：${error instanceof Error ? error.message : String(error)}`
  }
}

function onFileInputChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) {
    void loadSelectedFile(file)
  }
  input.value = ''
}

function onDragOver() {
  isDraggingFile.value = true
}

function onDragLeave(event: DragEvent) {
  if (event.currentTarget === event.target) {
    isDraggingFile.value = false
  }
}

function onDropFile(event: DragEvent) {
  isDraggingFile.value = false
  const file = event.dataTransfer?.files?.[0]
  if (file) {
    void loadSelectedFile(file)
  }
}

async function pasteFromClipboard() {
  try {
    let text = ''
    if (isTauriRuntime()) {
      try {
        text = await readText()
      } catch {
        text = await navigator.clipboard.readText()
      }
    } else {
      text = await navigator.clipboard.readText()
    }
    if (text) {
      pastedText.value = text
      formatOverride.value = 'auto'
      runParse(true)
    }
  } catch (error) {
    notice.alert('读取剪贴板失败，请直接在文本框内按 Ctrl+V 粘贴', 'warn', '剪贴板提示', error)
  }
}

function clearPasteText() {
  pastedText.value = ''
  parseResult.value = null
  parseError.value = ''
}

function onColorPickerInput(event: Event) {
  defaultColor.value = (event.target as HTMLInputElement).value.toUpperCase()
}

async function confirmImport() {
  const items = convertedResult.value.danmakus
  if (importing.value || items.length === 0) return

  if (importMode.value === 'replace' && store.danmakus.length > 0) {
    const confirmed = await notice.confirm(
      `确定使用这 ${items.length} 条导入弹幕替换当前工程中的 ${store.danmakus.length} 条弹幕吗？（导入后仍可通过 Ctrl+Z 撤销）`
    )
    if (!confirmed) return
  }

  importing.value = true
  try {
    const fmt = parseResult.value ? formatLabel(parseResult.value.format) : '字幕'
    const label = importMode.value === 'replace'
      ? `替换导入 ${fmt} (${items.length}条)`
      : `导入 ${fmt} (${items.length}条)`

    const res = await store.importSubtitleDanmakus(items, {
      mode: importMode.value,
      historyLabel: label
    })

    if (res.count > 0) {
      store.setTime(convertedResult.value.minStartTime)
      notice.log(
        `[字幕导入] 已${importMode.value === 'replace' ? '替换' : '合并'}导入 ${res.count} 条 ${fmt} 弹幕`,
        'success'
      )
      emit('update:visible', false)
    }
  } catch (error) {
    notice.alert(error instanceof Error ? error.message : String(error), 'error', '导入失败', error)
  } finally {
    importing.value = false
  }
}

function close() {
  emit('update:visible', false)
}
</script>

<style scoped>
.subtitle-import-overlay {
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

.subtitle-import-modal {
  display: flex;
  flex-direction: column;
  width: min(1020px, calc(100vw - 32px));
  max-height: calc(100vh - 36px);
  background: #1e1e1e;
  border: 1px solid #333;
  border-radius: 10px;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.65);
  overflow: hidden;
}

.subtitle-import-modal.is-dragging {
  border-color: #64b5f6;
  box-shadow: 0 0 0 2px rgba(100, 181, 246, 0.35), 0 20px 60px rgba(0, 0, 0, 0.65);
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

.header-controls {
  display: flex;
  align-items: center;
  gap: 10px;
}

.segmented {
  display: inline-flex;
  background: #252525;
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
  transition: all 0.15s ease;
}

.seg-btn:hover {
  color: #fff;
}

.seg-btn.active {
  background: #333;
  color: #64b5f6;
  font-weight: 600;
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
  overflow: hidden;
  flex: 1;
  min-height: 0;
}

.source-bar {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex-shrink: 0;
}

.dropzone {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  background: #252525;
  border: 1.5px dashed #4a4a4a;
  border-radius: 8px;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.dropzone:hover,
.dropzone.active {
  border-color: #64b5f6;
  background: #282d33;
}

.dropzone-main {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.dropzone-main strong {
  font-size: 13px;
  color: #eaeaea;
}

.loaded-file-name {
  color: #64b5f6 !important;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dropzone-hint {
  font-size: 12px;
  color: #909090;
}

.paste-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.paste-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.paste-label {
  font-size: 12px;
  color: #a8a8a8;
}

.paste-actions {
  display: flex;
  gap: 6px;
}

.paste-textarea {
  width: 100%;
  box-sizing: border-box;
  min-height: 92px;
  max-height: 150px;
  padding: 8px 10px;
  border: 1px solid #3c3c3c;
  border-radius: 6px;
  background: #161616;
  color: #e6e6e6;
  font-family: 'Consolas', 'Courier New', monospace;
  font-size: 12px;
  line-height: 1.45;
  resize: vertical;
  outline: none;
}

.paste-textarea:focus {
  border-color: #64b5f6;
}

.parse-status-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12px;
}

.format-select-wrap {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #b0b0b0;
}

.compact-select {
  width: auto !important;
  padding: 4px 8px !important;
  font-size: 12px !important;
}

.badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 8px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
}

.badge-format {
  background: rgba(76, 175, 80, 0.18);
  color: #81c784;
  border: 1px solid rgba(76, 175, 80, 0.45);
}

.badge-info {
  background: rgba(100, 181, 246, 0.16);
  color: #90caf9;
  border: 1px solid rgba(100, 181, 246, 0.35);
}

.badge-neutral {
  background: #282828;
  color: #c2c2c2;
  border: 1px solid #3a3a3a;
}

.status-error {
  color: #ff8a80;
}

.status-muted {
  color: #888;
}

.warnings-box {
  max-height: 76px;
  overflow-y: auto;
  padding: 7px 10px;
  background: rgba(255, 179, 0, 0.1);
  border: 1px solid rgba(255, 179, 0, 0.35);
  border-radius: 6px;
  font-size: 12px;
  color: #ffd54f;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.workspace-grid {
  display: grid;
  grid-template-columns: 350px 1fr;
  gap: 14px;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.options-column {
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow-y: auto;
  padding-right: 4px;
}

.option-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 11px 12px;
  background: #252525;
  border: 1px solid #333;
  border-radius: 8px;
}

.option-group h3 {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  color: #64b5f6;
  letter-spacing: 0.3px;
}

.form-grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.field-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: #b8b8b8;
}

.field-item.full-span {
  grid-column: 1 / -1;
}

.dark-input,
.dark-select {
  width: 100%;
  box-sizing: border-box;
  padding: 6px 8px;
  border: 1px solid #424242;
  border-radius: 4px;
  background: #181818;
  color: #eaeaea;
  font-size: 12px;
  outline: none;
}

.dark-input:focus,
.dark-select:focus {
  border-color: #64b5f6;
}

.color-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.color-picker {
  width: 34px;
  min-width: 34px;
  height: 30px;
  padding: 0;
  border: 1px solid #424242;
  border-radius: 4px;
  background: #181818;
  cursor: pointer;
}

.checkbox-row {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  font-size: 12px;
  color: #cfcfcf;
  cursor: pointer;
  line-height: 1.4;
}

.checkbox-row input[type='checkbox'] {
  margin-top: 2px;
  accent-color: #4caf50;
  cursor: pointer;
}

.write-mode-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.radio-card {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 9px;
  border: 1px solid #3a3a3a;
  border-radius: 6px;
  background: #1c1c1c;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.radio-card input[type='radio'] {
  margin-top: 3px;
  accent-color: #4caf50;
}

.radio-card.active {
  border-color: #4caf50;
  background: rgba(76, 175, 80, 0.1);
}

.radio-card.danger.active {
  border-color: #ff9800;
  background: rgba(255, 152, 0, 0.1);
}

.radio-card strong {
  display: block;
  font-size: 12px;
  color: #eee;
}

.radio-card span {
  display: block;
  font-size: 11px;
  color: #969696;
  margin-top: 2px;
}

.preview-column {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: #1a1a1a;
  border: 1px solid #333;
  border-radius: 8px;
  overflow: hidden;
}

.preview-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 12px;
  background: #252525;
  border-bottom: 1px solid #333;
  font-size: 12px;
}

.preview-limit-hint {
  color: #a0a0a0;
  font-size: 11px;
}

.preview-table-wrap {
  flex: 1;
  min-height: 220px;
  overflow: auto;
}

.preview-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  min-height: 220px;
  color: #808080;
  font-size: 13px;
  padding: 16px;
  text-align: center;
}

.preview-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.preview-table th {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 7px 8px;
  background: #232323;
  color: #b0b0b0;
  font-weight: 600;
  text-align: left;
  border-bottom: 1px solid #383838;
  white-space: nowrap;
}

.preview-table td {
  padding: 6px 8px;
  border-bottom: 1px solid #292929;
  color: #dcdcdc;
  vertical-align: middle;
}

.preview-table tbody tr:hover {
  background: #252525;
}

.col-idx {
  width: 38px;
  color: #888 !important;
  text-align: right;
}

.col-time {
  width: 82px;
  white-space: nowrap;
}

.col-dur {
  width: 66px;
  white-space: nowrap;
}

.col-pos {
  width: 124px;
  white-space: nowrap;
  color: #9e9e9e !important;
}

.col-style {
  width: 72px;
  white-space: nowrap;
}

.col-text {
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mono {
  font-family: 'Consolas', 'Courier New', monospace;
  font-size: 11.5px;
}

.swatch {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 2px;
  border: 1px solid rgba(255, 255, 255, 0.35);
  margin-right: 5px;
  vertical-align: middle;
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

.footer-hint {
  font-size: 12px;
  color: #9a9a9a;
}

.footer-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.btn-mini,
.btn-secondary,
.btn-primary {
  padding: 7px 14px;
  border-radius: 5px;
  font-size: 12.5px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-mini {
  padding: 4px 9px;
  font-size: 11.5px;
  background: #2b2b2b;
  color: #d4d4d4;
  border: 1px solid #444;
}

.btn-mini:hover:not(:disabled) {
  background: #3a3a3a;
  color: #fff;
}

.btn-secondary {
  background: #2d2d2d;
  color: #e0e0e0;
  border: 1px solid #444;
}

.btn-secondary:hover:not(:disabled) {
  background: #3a3a3a;
  border-color: #666;
  color: #fff;
}

.btn-primary {
  background: #388e3c;
  color: #fff;
  border: 1px solid #4caf50;
  font-weight: 600;
}

.btn-primary:hover:not(:disabled) {
  background: #43a047;
}

button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

@media (max-width: 820px) {
  .workspace-grid {
    grid-template-columns: 1fr;
    overflow-y: auto;
  }
}
</style>
