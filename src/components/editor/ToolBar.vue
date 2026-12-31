<template>
  <div v-show="showAdvancedTools" class="advanced-tools have-scrollbar no-select">
    <div class="advanced-header">高级工具</div>

    <div class="advanced-tabs">
      <button
        class="advanced-tab"
        :class="{ active: activeAdvancedPanel === 'stroke' }"
        @click="activeAdvancedPanel = 'stroke'"
      >
        描边
      </button>
      <button
        class="advanced-tab"
        :class="{ active: activeAdvancedPanel === `calculator` }"
        @click="activeAdvancedPanel = `calculator`"
      >
        计算
      </button>
      <button
        class="advanced-tab"
        :class="{ active: activeAdvancedPanel === 'command' }"
        @click="activeAdvancedPanel = 'command'"
      >
        命令
      </button>
    </div>

    <div v-if="activeAdvancedPanel === 'stroke'" class="advanced-panel">
      <div class="advanced-field">
        <label>描边宽度</label>
        <input
          v-model="strokeWidthInput"
          type="number"
          min="1"
          max="500"
          step="1"
          class="advanced-input"
          @change="normalizeStrokeWidthInput"
        />
      </div>

      <div class="advanced-field">
        <label>描边颜色</label>
        <div class="color-row">
          <input
            v-model="strokeColorPicker"
            type="color"
            class="color-picker"
            @input="handleStrokeColorPickerInput"
          />
          <input
            v-model="strokeColorText"
            type="text"
            class="advanced-input color-text"
            placeholder="#000001"
            @change="handleStrokeColorTextChange"
          />
        </div>
      </div>

      <button
        type="button"
        class="apply-btn"
        :disabled="!hasSelection"
        @click="handleApplyStroke"
      >
        应用
      </button>
    </div>

    <div v-if="activeAdvancedPanel === 'calculator'" class="advanced-panel">
      <div class="advanced-field">
        <label>角度</label>
        <input
          v-model="calculatorAngleInput"
          type="text"
          class="advanced-input"
          placeholder="留空使用自身角度，支持+/-相对调整"
          @change="validateCalculatorAngleInput"
        />
      </div>

      <div class="advanced-field">
        <label>长度</label>
        <input
          v-model="calculatorLengthInput"
          type="number"
          class="advanced-input"
          step="1"
          placeholder="输入长度"
        />
      </div>
      
      <button
        type="button"
        class="apply-btn"
        :disabled="!hasSelection"
        @click="handleApplyLength"
      >
        应用
      </button>

      <div class="advanced-field checkbox">
        <label>
          <input
            v-model="lockAngleEnabled"
            type="checkbox"
            @change="onLockAngleToggle"
          />开启锁定角度
        </label>
      </div>
    </div>
    <div v-if="activeAdvancedPanel === 'command'" class="advanced-panel command-panel">
      <div class="command-input-wrapper">
        <textarea
          ref="commandTextareaRef"
          v-model="commandInput"
          class="advanced-text-input have-scrollbar"
          data-special-char-target="高级工具 · 命令"
          placeholder="输入命令后按 Enter（↑↓ 历史，Tab 补全）"
          @input="onCommandInput"
          @click="updateAutocomplete"
          @keyup="onCommandKeyup"
          @keydown="onCommandKeydown"
          @blur="onCommandBlur"
        />

        <!-- 自动补全下拉框 -->
        <div
          v-if="showAutocomplete && autocompleteSuggestions.length > 0"
          class="command-autocomplete have-scrollbar"
        >
          <button
            v-for="(item, idx) in autocompleteSuggestions"
            :key="`${item.category}-${item.label}`"
            type="button"
            class="autocomplete-item"
            :class="{ active: idx === autocompleteIndex }"
            @mousedown.prevent="acceptAutocomplete(item)"
          >
            <span class="ac-badge" :class="item.category">{{ formatCategoryLabel(item.category) }}</span>
            <span class="ac-label">{{ item.label }}</span>
            <span class="ac-desc">{{ item.description }}</span>
          </button>
        </div>
      </div>

      <div class="command-toolbar-row">
        <button
          type="button"
          class="cmd-btn primary"
          :disabled="!commandInput.trim()"
          @click="handleCommandSubmit"
        >
          执行
        </button>
        <button
          type="button"
          class="cmd-btn"
          :class="{ active: showPinForm }"
          :disabled="!commandInput.trim()"
          title="将当前命令收藏为快捷按钮"
          @click="togglePinForm"
        >
          ★ 收藏
        </button>
        <button
          v-if="commandHistory.length > 0"
          type="button"
          class="cmd-btn"
          :class="{ active: showHistoryList }"
          title="查看最近执行的命令历史"
          @click="showHistoryList = !showHistoryList"
        >
          历史({{ commandHistory.length }})
        </button>
      </div>

      <!-- 收藏标签输入行 -->
      <div v-if="showPinForm" class="pin-form">
        <input
          ref="pinLabelInputRef"
          v-model="pinLabelInput"
          type="text"
          class="advanced-input pin-label-input"
          placeholder="输入收藏名称..."
          @keydown.enter.prevent="savePinnedCommand"
          @keydown.escape.stop="showPinForm = false"
        />
        <div class="pin-form-actions">
          <button type="button" class="cmd-btn primary" @click="savePinnedCommand">保存</button>
          <button type="button" class="cmd-btn" @click="showPinForm = false">取消</button>
        </div>
      </div>

      <!-- 收藏 / 置顶命令 Chips -->
      <div v-if="pinnedCommands.length > 0" class="pinned-section">
        <div class="section-mini-title">收藏命令</div>
        <div class="pinned-chips">
          <div
            v-for="pin in pinnedCommands"
            :key="pin.id"
            class="pinned-chip"
            :title="`${pin.command}\n点击填充，点击 ▶ 立即执行，右键删除`"
            @contextmenu.prevent="removePinnedCommand(pin.id)"
          >
            <button
              type="button"
              class="chip-fill-btn"
              @click="fillCommand(pin.command)"
            >
              ★ {{ pin.label }}
            </button>
            <button
              type="button"
              class="chip-run-btn"
              title="立即执行此命令"
              @click.stop="runPinnedCommand(pin.command)"
            >
              ▶
            </button>
            <button
              type="button"
              class="chip-remove-btn"
              title="移除收藏"
              @click.stop="removePinnedCommand(pin.id)"
            >
              ×
            </button>
          </div>
        </div>
      </div>

      <!-- 最近历史列表 -->
      <div v-if="showHistoryList && commandHistory.length > 0" class="history-section">
        <div class="section-mini-title">
          <span>最近执行</span>
          <button type="button" class="clear-history-link" @click="clearCommandHistory">清空</button>
        </div>
        <div class="history-items have-scrollbar">
          <button
            v-for="(cmd, idx) in commandHistory"
            :key="`${idx}-${cmd}`"
            type="button"
            class="history-item-btn"
            :title="cmd"
            @click="fillCommand(cmd)"
          >
            {{ cmd }}
          </button>
        </div>
      </div>

      <div class="command-hint">
        ↑↓ 浏览历史 · Tab 接受补全 · 右键收藏标签删除
      </div>
    </div>
  </div>

  <div class="toolbar no-select">
    <div class="tool-group framed-group">
      <div class="mode-selector">
        <button
          class="mode-btn"
          :class="{ active: scopeMode === 'S' }"
          @click="scopeMode = 'S'"
          title="Start: 作用于起始坐标"
        >S</button>
        <button
          class="mode-btn"
          :class="{ active: scopeMode === 'E' }"
          @click="scopeMode = 'E'"
          title="End: 作用于结束坐标"
        >E</button>
        <button
          class="mode-btn"
          :class="{ active: scopeMode === 'B' }"
          @click="scopeMode = 'B'"
          title="Both: 作用于起始与结束坐标"
        >B</button>
      </div>

      <div class="group-tools">
        <button
          ref="pickButtonRef"
          type="button"
          class="tool-btn"
          :class="{ active: isPicking }"
          :disabled="!hasSelection"
          :title="isPicking ? '点击播放器画面以拾取坐标，再次点击或按 Esc 取消' : '拾取定位 (1)'"
          @click="handlePickTool"
        >
          <img src="/src/assets/icons/Pick_and_locate.svg" alt="拾取定位" />
        </button>
        <button
          class="tool-btn"
          :disabled="!hasSelection"
          title="垂直居中 (2)"
          @click="handleVerticalCenter"
        >
          <img src="/src/assets/icons/horizontal_centering.svg" alt="垂直居中" />
        </button>
        <button
          class="tool-btn"
          :disabled="!hasSelection"
          title="水平居中 (3)"
          @click="handleHorizontalCenter"
        >
          <img src="/src/assets/icons/vertical_centering.svg" alt="水平居中" />
        </button>
      </div>
    </div>

    <div class="divider"></div>

    <div class="group-tools2">
      <button
        class="tool-btn"
        :disabled="!hasSelection"
        title="水平镜像 (4)"
        @click="handleHorizontalMirror"
      >
        <img src="/src/assets/icons/horizontal_mirror.svg" alt="水平镜像" />
      </button>

      <button
        class="tool-btn"
        :disabled="!hasSelection"
        title="垂直镜像 (5)"
        @click="handleVerticalMirror"
      >
        <img src="/src/assets/icons/vertical_mirror.svg" alt="垂直镜像" />
      </button>
    </div>
    
    <div class="group-tools2">
      <button
        class="tool-btn"
        :disabled="!hasSelection"
        title="将起始坐标应用至结束坐标 (Ctrl + ArrowDown)"
        @click="handleCopyStartToEnd"
      >
        <img src="/src/assets/icons/S_to_E.svg" alt="起始坐标应用至结束坐标" />
      </button>
      <button
        class="tool-btn"
        :disabled="!hasSelection"
        title="将结束坐标应用至起始坐标 (Ctrl + ArrowUp)"
        @click="handleCopyEndToStart"
      >
        <img src="/src/assets/icons/E_to_S.svg" alt="结束坐标应用至起始坐标" />
      </button>
    </div>

    <button
      class="tool-btn"
      :disabled="!hasSelection"
      title="互换结束与起始坐标 (6)"
      @click="handleSwapStartAndEnd"
    >
      <img src="/src/assets/icons/S_E_exchange.svg" alt="互换结束与起始坐标" />
    </button>

    <button
      class="tool-btn"
      :disabled="!hasSelection"
      title="根据坐标计算z轴旋转角度 (7)"
      @click="handleCalculateZRotation"
    >
      <img src="/src/assets/icons/zRotate_calculate.svg" alt="计算Z轴旋转" />
    </button>

    <div class="divider"></div>

    <div class="group-tools2">
      <button
        class="tool-btn"
        :disabled="!hasSelection"
        title="行分隔 (8)"
        @click="handleLineSplit"
      >
        <img src="/src/assets/icons/Split_by_line.svg" alt="行分隔" />
      </button>

      <button
        class="tool-btn"
        :disabled="!hasSelection"
        title="字分隔 (9)"
        @click="handleLetterSplit"
      >
        <img src="/src/assets/icons/Split_by_letter.svg" alt="字分隔" />
      </button>
    </div>

    <button
      class="tool-btn"
      :disabled="!hasSelection"
      title="时间分割 (\)"
      @click="handleTimeSplit"
    >
      <img src="/src/assets/icons/cut.svg" alt="时间分割" />
    </button>

    <div class="divider"></div>

    <button
      class="advanced-tool-btn"
      :class="{ active: showAdvancedTools }"
      title="高级工具 (/)"
      @click="toggleAdvancedTools"
    >
      <img src="/src/assets/icons/advanced_tools.svg" alt="高级工具" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useEditorStore } from '@/store/editor'
import { useNoticeStore } from '@/store/notice'
import { useHelpStore } from '@/store/help'
import { normalizeColor, roundToInteger } from '@/utils/common/validation'
import {
  applyCommandSuggestion,
  getCommandAutocompleteSuggestions,
  loadCommandHistory,
  loadPinnedCommands,
  pushCommandHistory,
  saveCommandHistory,
  savePinnedCommands,
  type CommandSuggestion,
  type CommandSuggestionCategory,
  type PinnedCommand
} from '@/core/editor/commandAssistant'

type ScopeMode = 'S' | 'E' | 'B'
type Axis = 'x' | 'y'
type AdvancedPanel = 'stroke' | 'calculator' | 'command'

const ANGLE_INPUT_REGEX = /^[+-]?\d+(?:\.\d+)?$/
const store = useEditorStore()
const notice = useNoticeStore()
const help = useHelpStore()
const scopeMode = ref<ScopeMode>('B')
const isPicking = ref(false)
const showAdvancedTools = ref(false)
const activeAdvancedPanel = ref<AdvancedPanel>('stroke')
const strokeWidthInput = ref('2')
const strokeColorText = ref('#000001')
const strokeColorPicker = ref('#000001')
const calculatorAngleInput = ref('')
const calculatorLengthInput = ref('200')
const lockAngleEnabled = ref(false)
const commandInput = ref('')
const commandTextareaRef = ref<HTMLTextAreaElement | null>(null)
const pinLabelInputRef = ref<HTMLInputElement | null>(null)
const commandHistory = ref<string[]>(loadCommandHistory())
const historyNavIndex = ref(-1)
const historyDraft = ref('')
const pinnedCommands = ref<PinnedCommand[]>(loadPinnedCommands())
const showPinForm = ref(false)
const pinLabelInput = ref('')
const showHistoryList = ref(false)
const autocompleteSuggestions = ref<CommandSuggestion[]>([])
const autocompleteIndex = ref(0)
const showAutocomplete = ref(false)
const pickButtonRef = ref<HTMLButtonElement | null>(null)
const selectedDanmakus = computed(() => store.getSelectedDanmakus)
const hasSelection = computed(() => selectedDanmakus.value.length > 0)
const selectedCoordinateSnapshot = computed(() => {
  if (!lockAngleEnabled.value) return []
  return selectedDanmakus.value.map((danmaku) => ({
    id: danmaku.id,
    endX: danmaku.transform.end.x,
    endY: danmaku.transform.end.y
  }))
})
let pickAbortController: AbortController | null = null
let pickTimerId: ReturnType<typeof setTimeout> | null = null
let applyingLockedAngle = false
let suppressLockedAngleWatch = false

function isTextEditingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable
  )
}

async function applyApi(field: string, method: string | number | boolean | Record<string, unknown>) {
  const result = await store.applyFieldUpdate(field, method)
  if (!result.ok) {
    notice.alert(result.message, 'warn')
    return result
  }
  result.warnings.forEach((warning) => notice.alert(warning, 'warn'))
  return result
}

function cancelPickMode() {
  if (pickTimerId !== null) {
    clearTimeout(pickTimerId)
    pickTimerId = null
  }
  pickAbortController?.abort()
  pickAbortController = null
  isPicking.value = false
}

function toggleAdvancedTools() {
  showAdvancedTools.value = !showAdvancedTools.value
}

function handleStrokeColorPickerInput() {
  strokeColorText.value = strokeColorPicker.value.toUpperCase()
}

function handleStrokeColorTextChange() {
  const normalized = normalizeColor(strokeColorText.value)
  if (!normalized) {
    notice.alert('描边颜色格式无效，请输入 #RRGGBB 或 rgb(...)', 'warn')
    strokeColorText.value = strokeColorPicker.value.toUpperCase()
    return
  }
  const fullHex = normalized.length === 4
    ? `#${normalized[1]}${normalized[1]}${normalized[2]}${normalized[2]}${normalized[3]}${normalized[3]}`
    : normalized
  strokeColorText.value = fullHex
  strokeColorPicker.value = fullHex.toLowerCase()
}

function normalizeStrokeWidthInput() {
  const parsed = Number(strokeWidthInput.value)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    notice.alert('描边宽度必须是大于 0 的数字', 'warn')
    strokeWidthInput.value = '2'
    return
  }
  const clamped = Math.min(500, Math.max(1, Math.round(parsed)))
  strokeWidthInput.value = String(clamped)
}

async function handleApplyStroke() {
  const parsedWidth = Number(strokeWidthInput.value)
  if (!Number.isFinite(parsedWidth) || parsedWidth <= 0) {
    notice.alert('描边宽度必须是大于 0 的数字', 'warn')
    return
  }
  const normalizedColor = normalizeColor(strokeColorText.value)
  if (!normalizedColor) {
    notice.alert('描边颜色格式无效，请输入 #RRGGBB 或 rgb(...)', 'warn')
    return
  }
  const result = await applyApi('@toolbar.stroke', {
    width: Math.min(500, Math.max(1, Math.round(parsedWidth))),
    color: normalizedColor
  })
  if (result.ok) notice.log(`描边完成：新增 ${result.createdIds.length} 条弹幕`, 'success')
}

function formatCategoryLabel(category: CommandSuggestionCategory): string {
  if (category === 'prefix') return '指令'
  if (category === 'field') return '字段'
  if (category === 'keyword') return '关键字'
  return '函数'
}

function updateAutocomplete() {
  const el = commandTextareaRef.value
  const pos = el ? (el.selectionStart ?? commandInput.value.length) : commandInput.value.length
  const res = getCommandAutocompleteSuggestions(commandInput.value, pos, 10)
  autocompleteSuggestions.value = res.suggestions
  autocompleteIndex.value = 0
  showAutocomplete.value = res.suggestions.length > 0
}

function closeAutocomplete() {
  showAutocomplete.value = false
  autocompleteSuggestions.value = []
  autocompleteIndex.value = 0
}

function onCommandInput() {
  historyNavIndex.value = -1
  updateAutocomplete()
}

function onCommandKeyup(event: KeyboardEvent) {
  if (
    event.key === 'ArrowLeft' ||
    event.key === 'ArrowRight' ||
    event.key === 'Home' ||
    event.key === 'End'
  ) {
    updateAutocomplete()
  }
}

function onCommandBlur() {
  window.setTimeout(() => {
    closeAutocomplete()
  }, 120)
}

function acceptAutocomplete(suggestion: CommandSuggestion) {
  const el = commandTextareaRef.value
  const pos = el ? (el.selectionStart ?? commandInput.value.length) : commandInput.value.length
  const applied = applyCommandSuggestion(commandInput.value, pos, suggestion)
  commandInput.value = applied.text
  closeAutocomplete()
  void nextTick(() => {
    const textarea = commandTextareaRef.value
    if (textarea) {
      textarea.focus()
      textarea.setSelectionRange(applied.cursorPos, applied.cursorPos)
    }
  })
}

function isCursorOnFirstLine(el: HTMLTextAreaElement): boolean {
  const pos = el.selectionStart ?? 0
  return !el.value.slice(0, pos).includes('\n')
}

function isCursorOnLastLine(el: HTMLTextAreaElement): boolean {
  const pos = el.selectionEnd ?? el.value.length
  return !el.value.slice(pos).includes('\n')
}

function navigateCommandHistory(direction: 'up' | 'down') {
  if (commandHistory.value.length === 0) return
  if (direction === 'up') {
    if (historyNavIndex.value === -1) {
      historyDraft.value = commandInput.value
      historyNavIndex.value = 0
    } else if (historyNavIndex.value < commandHistory.value.length - 1) {
      historyNavIndex.value += 1
    }
    commandInput.value = commandHistory.value[historyNavIndex.value] ?? ''
  } else {
    if (historyNavIndex.value === -1) return
    if (historyNavIndex.value > 0) {
      historyNavIndex.value -= 1
      commandInput.value = commandHistory.value[historyNavIndex.value] ?? ''
    } else {
      historyNavIndex.value = -1
      commandInput.value = historyDraft.value
    }
  }
  closeAutocomplete()
  void nextTick(() => {
    const el = commandTextareaRef.value
    if (el) {
      const len = el.value.length
      el.setSelectionRange(len, len)
    }
  })
}

function onCommandKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) {
    return
  }

  if (showAutocomplete.value && autocompleteSuggestions.value.length > 0) {
    if (event.key === 'Tab') {
      event.preventDefault()
      acceptAutocomplete(autocompleteSuggestions.value[autocompleteIndex.value] || autocompleteSuggestions.value[0])
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      autocompleteIndex.value = (autocompleteIndex.value + 1) % autocompleteSuggestions.value.length
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      autocompleteIndex.value =
        (autocompleteIndex.value - 1 + autocompleteSuggestions.value.length) % autocompleteSuggestions.value.length
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeAutocomplete()
      return
    }
  }

  const el = event.target as HTMLTextAreaElement
  if (event.key === 'ArrowUp' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    if (isCursorOnFirstLine(el)) {
      event.preventDefault()
      navigateCommandHistory('up')
      return
    }
  }
  if (event.key === 'ArrowDown' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    if (isCursorOnLastLine(el)) {
      event.preventDefault()
      navigateCommandHistory('down')
      return
    }
  }

  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    closeAutocomplete()
    void handleCommandSubmit()
  }
}

async function executeRawCommand(rawCommand: string, clearInputAfterSuccess: boolean) {
  const command = rawCommand.trim()
  if (!command) {
    notice.log('命令为空，未执行', 'warn', rawCommand)
    return
  }
  const field = /^\/s\b/i.test(command) ? '@selection.filter' : '@toolbar.command'
  const result = await store.applyFieldUpdate(field, { command })
  if (result.ok) {
    result.warnings.forEach((warning) => notice.alert(warning, 'warn'))
    commandHistory.value = pushCommandHistory(commandHistory.value, command)
    saveCommandHistory(commandHistory.value)
    historyNavIndex.value = -1
    historyDraft.value = ''
    notice.log(
      field === '@selection.filter'
        ? `筛选命令执行成功：选中 ${result.selectedIds.length} 条弹幕`
        : `命令执行成功：修改 ${result.changedIds.length} 条弹幕`,
      'success',
      rawCommand
    )
    if (clearInputAfterSuccess) {
      commandInput.value = ''
      closeAutocomplete()
    }
  } else {
    notice.log(result.message, 'warn', rawCommand)
  }
}

async function handleCommandSubmit() {
  await executeRawCommand(commandInput.value, true)
}

function togglePinForm() {
  if (!commandInput.value.trim()) return
  showPinForm.value = !showPinForm.value
  if (showPinForm.value) {
    const snippet = commandInput.value.trim().slice(0, 14)
    pinLabelInput.value = snippet
    void nextTick(() => {
      pinLabelInputRef.value?.focus()
      pinLabelInputRef.value?.select()
    })
  }
}

function savePinnedCommand() {
  const command = commandInput.value.trim()
  if (!command) return
  const label = pinLabelInput.value.trim() || command.slice(0, 14)
  const item: PinnedCommand = {
    id: `pin_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    label: label.slice(0, 24),
    command
  }
  pinnedCommands.value = [...pinnedCommands.value, item]
  savePinnedCommands(pinnedCommands.value)
  showPinForm.value = false
  pinLabelInput.value = ''
  notice.log(`已收藏命令「${item.label}」`, 'success')
}

function removePinnedCommand(id: string) {
  pinnedCommands.value = pinnedCommands.value.filter((item) => item.id !== id)
  savePinnedCommands(pinnedCommands.value)
}

function fillCommand(command: string) {
  commandInput.value = command
  historyNavIndex.value = -1
  closeAutocomplete()
  void nextTick(() => {
    const el = commandTextareaRef.value
    if (el) {
      el.focus()
      el.setSelectionRange(command.length, command.length)
    }
  })
}

function runPinnedCommand(command: string) {
  void executeRawCommand(command, false)
}

function clearCommandHistory() {
  commandHistory.value = []
  historyNavIndex.value = -1
  saveCommandHistory([])
  showHistoryList.value = false
}

function validateCalculatorAngleInput(): boolean {
  const trimmed = calculatorAngleInput.value.trim()
  if (!trimmed || ANGLE_INPUT_REGEX.test(trimmed)) {
    return true
  }
  notice.alert('角度格式无效，请留空或输入数字、+数字、-数字', 'warn')
  return false
}

function onLockAngleToggle() {
  if (lockAngleEnabled.value && !validateCalculatorAngleInput()) {
    lockAngleEnabled.value = false
  }
}

async function handleCalculateZRotation() {
  await applyApi('@toolbar.calculateRotation', {})
}

async function handleApplyLength() {
  if (!validateCalculatorAngleInput()) return
  const trimmedLength = String(calculatorLengthInput.value ?? '').trim()
  const parsedLength = Number(trimmedLength)
  if (!trimmedLength || !Number.isFinite(parsedLength)) {
    notice.alert('请输入有效的长度数值', 'warn')
    return
  }
  await applyApi('@toolbar.length', {
    angle: calculatorAngleInput.value.trim(),
    length: parsedLength
  })
}

async function handleLockedAngleUpdate(changedAxis: Axis) {
  applyingLockedAngle = true
  suppressLockedAngleWatch = true
  try {
    const result = await applyApi('@toolbar.lockAngle', { changedAxis, angle: calculatorAngleInput.value.trim() })
    await nextTick()
    if (!result.ok || result.changedIds.length === 0) {
      suppressLockedAngleWatch = false
    }
  } finally {
    applyingLockedAngle = false
    await nextTick()
    suppressLockedAngleWatch = false
  }
}

function handlePickTool() {
  if (!hasSelection.value) return
  if (isPicking.value) {
    cancelPickMode()
    return
  }

  const controller = new AbortController()
  pickAbortController = controller
  isPicking.value = true
  pickTimerId = window.setTimeout(() => {
    pickTimerId = null
    if (controller.signal.aborted) return

    document.addEventListener('click', (event) => {
      const target = event.target as Node | null
      if (target && pickButtonRef.value?.contains(target)) {
        event.preventDefault()
        event.stopPropagation()
        cancelPickMode()
        return
      }

      const screen = document.querySelector('.screen') as HTMLElement | null
      cancelPickMode()
      if (!screen || !target || !screen.contains(target)) return
      const rect = screen.getBoundingClientRect()
      const computedScale = rect.width > 0 && store.screenWidth > 0
        ? rect.width / store.screenWidth
        : store.screenScale / 100
      if (!Number.isFinite(computedScale) || computedScale <= 0) {
        notice.alert('播放器缩放比例无效，无法拾取坐标', 'warn')
        return
      }
      const x = roundToInteger((event.clientX - rect.left) / computedScale, store.allowNegativeValues)
      const y = roundToInteger((event.clientY - rect.top) / computedScale, store.allowNegativeValues)
      void applyApi('@toolbar.pickAt', { x, y, scope: scopeMode.value })
    }, { once: true, capture: true, signal: controller.signal })
  }, 0)
}

async function handleCenterByAxis(axis: Axis) {
  if (!hasSelection.value) return
  await applyApi('@toolbar.center', { axis, scope: scopeMode.value })
}

function handleHorizontalCenter() { void handleCenterByAxis('y') }
function handleVerticalCenter() { void handleCenterByAxis('x') }
async function handleCopyStartToEnd() { await applyApi('@toolbar.copy', { direction: 'startToEnd' }) }
async function handleCopyEndToStart() { await applyApi('@toolbar.copy', { direction: 'endToStart' }) }
async function handleSwapStartAndEnd() { await applyApi('@toolbar.swap', {}) }
async function handleHorizontalMirror() { await applyApi('@toolbar.mirror', { axis: 'horizontal' }) }
async function handleVerticalMirror() { await applyApi('@toolbar.mirror', { axis: 'vertical' }) }
async function handleLineSplit() { await applyApi('@toolbar.split', { mode: 'line' }) }
async function handleLetterSplit() { await applyApi('@toolbar.split', { mode: 'letter' }) }
async function handleTimeSplit() { await applyApi('@toolbar.split', { mode: 'time' }) }

watch(selectedCoordinateSnapshot, (next, previous) => {
  if (suppressLockedAngleWatch) {
    suppressLockedAngleWatch = false
    return
  }
  if (!lockAngleEnabled.value || applyingLockedAngle || !previous || next.length === 0 || next.length !== previous.length) return
  if (!next.every((item, index) => item.id === previous[index]?.id)) return
  const xChanged = next.some((item, index) => item.endX !== previous[index]?.endX)
  const yChanged = next.some((item, index) => item.endY !== previous[index]?.endY)
  if (xChanged !== yChanged) void handleLockedAngleUpdate(xChanged ? 'x' : 'y')
}, { deep: true })

watch(
  () => !hasSelection.value || store.showCreationTools || store.showCharArtGenerator || store.showAnimationBaker || store.showTemplateManager || store.showProjectManager || store.showSubtitleImporter || store.showSettingsPanel || store.showBasExport || store.screenRecordingMode,
  (shouldCancel) => {
    if (shouldCancel && isPicking.value) {
      cancelPickMode()
    }
  }
)

function handleShortcuts(event: KeyboardEvent) {
  if (event.key === 'Escape' && isPicking.value) {
    event.preventDefault()
    event.stopPropagation()
    cancelPickMode()
    return
  }

  const isCtrl = event.ctrlKey || event.metaKey
  const isAlt = event.altKey
  const isShift = event.shiftKey
  if (store.showCreationTools || store.showCharArtGenerator || store.showAnimationBaker || store.showTemplateManager || store.showProjectManager || store.showSubtitleImporter || store.showSettingsPanel || store.showBasExport || store.screenRecordingMode || notice.isVisible || help.isVisible) return
  if (event.repeat || event.isComposing || event.keyCode === 229 || isTextEditingTarget(event.target)) return

  if (!isCtrl && !isAlt && !isShift) {
    switch (event.key) {
      case '0':
        event.preventDefault()
        scopeMode.value = scopeMode.value === 'S' ? 'E' : scopeMode.value === 'E' ? 'B' : 'S'
        break
      case '1': event.preventDefault(); handlePickTool(); break
      case '2': event.preventDefault(); handleVerticalCenter(); break
      case '3': event.preventDefault(); handleHorizontalCenter(); break
      case '4': event.preventDefault(); void handleHorizontalMirror(); break
      case '5': event.preventDefault(); void handleVerticalMirror(); break
      case '6': event.preventDefault(); void handleSwapStartAndEnd(); break
      case '7': event.preventDefault(); void handleCalculateZRotation(); break
      case '8': event.preventDefault(); void handleLineSplit(); break
      case '9': event.preventDefault(); void handleLetterSplit(); break
      case '\\': event.preventDefault(); void handleTimeSplit(); break
      case '/': event.preventDefault(); toggleAdvancedTools(); break
    }
    return
  }
  if (event.key === 'ArrowDown' && isCtrl && !isAlt && !isShift) {
    event.preventDefault()
    void handleCopyStartToEnd()
  }
  if (event.key === 'ArrowUp' && isCtrl && !isAlt && !isShift) {
    event.preventDefault()
    void handleCopyEndToStart()
  }
}

onMounted(() => window.addEventListener('keydown', handleShortcuts, { capture: true }))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleShortcuts, { capture: true })
  cancelPickMode()
})
</script>

<style scoped>
.advanced-tools {
  width: 220px;
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 10px;
  border-right: 1px solid #333;
  box-sizing: border-box;
  margin-right: 7px;
}

.advanced-header {
  font-size: 14px;
  font-weight: 600;
  color: #e0e0e0;
}

.advanced-tabs {
  display: grid;
  grid-auto-flow: column;
  gap: 8px;
}

.advanced-tab {
  height: 32px;
  border: 1px solid #3a3a3a;
  border-radius: 3px;
  background: #252525;
  color: #bfbfbf;
  cursor: pointer;
  transition: all 0.2s ease;
}

.advanced-tab:hover {
  border-color: #555;
  color: #fff;
}

.advanced-tab.active {
  background: #27683b;
  border-color: #4caf50;
  color: #fff;
}

.advanced-panel {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.advanced-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.advanced-field.checkbox input[type='checkbox'] {
  margin-right: 8px;
  width: 16px;
  height: 16px;
  cursor: pointer;
}

.advanced-field label {
  font-size: 12px;
  color: #c9c9c9;
}

.advanced-input {
  height: 34px;
  padding: 0 10px;
  border: 1px solid #3e3e42;
  border-radius: 3px;
  background-color: #3c3c3c;
  color: #e0e0e0;
  box-sizing: border-box;
}

.advanced-input:focus {
  outline: none;
  border-color: #4caf50;
}

.advanced-text-input {
  padding: 8px 10px;
  border: 1px solid #3e3e42;
  border-radius: 3px;
  background-color: #3c3c3c;
  color: #e0e0e0;
  font-size: 13px;
  transition: border-color 0.2s;
  flex: 1;
  min-height: 84px;
  font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
  resize: none;
  box-sizing: border-box;
}

.advanced-text-input:focus {
  outline: none;
  border-color: #4caf50;
  background-color: #444;
}

.advanced-tool-btn img {
  width: 30px;
  height: 30px;
  transition: transform 0.1s ease;
}

.advanced-tool-btn.active img {
  transform: rotate(90deg);
}

.color-row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.color-picker {
  background-color: #3c3c3c;
  padding: 8px 10px;
  width: 50px;
  height: 34px;
  border: 1px solid #3e3e42;
  border-radius: 3px;
  cursor: pointer;
}

.color-text {
  width: 130px;
  flex: 1;
}

.apply-btn {
  height: 36px;
  border: 1px solid #4caf50;
  border-radius: 3px;
  background: #27683b;
  color: #fff;
  cursor: pointer;
  transition: all 0.2s ease;
}

.apply-btn:hover:not(:disabled) {
  background: #2d9647;
}

.apply-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.command-panel {
  flex: 1;
  min-height: 0;
  gap: 8px;
}

.command-input-wrapper {
  position: relative;
  display: flex;
  flex-direction: column;
}

.command-autocomplete {
  position: absolute;
  left: 0;
  right: 0;
  top: calc(100% + 2px);
  max-height: 170px;
  overflow-y: auto;
  background: #222;
  border: 1px solid #4a4a4a;
  border-radius: 4px;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.65);
  z-index: 30;
  display: flex;
  flex-direction: column;
}

.autocomplete-item {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 7px;
  background: transparent;
  border: none;
  border-bottom: 1px solid #2e2e2e;
  color: #e0e0e0;
  text-align: left;
  cursor: pointer;
  font-size: 11.5px;
}

.autocomplete-item:last-child {
  border-bottom: none;
}

.autocomplete-item:hover,
.autocomplete-item.active {
  background: #2e3d4c;
  color: #fff;
}

.ac-badge {
  font-size: 9.5px;
  padding: 1px 4px;
  border-radius: 2px;
  flex-shrink: 0;
}

.ac-badge.prefix { background: rgba(255, 183, 77, 0.22); color: #ffcc80; }
.ac-badge.field { background: rgba(100, 181, 246, 0.22); color: #90caf9; }
.ac-badge.keyword { background: rgba(186, 104, 200, 0.24); color: #ce93d8; }
.ac-badge.func { background: rgba(76, 175, 80, 0.22); color: #a5d6a7; }

.ac-label {
  font-family: 'Consolas', monospace;
  font-weight: 600;
  flex-shrink: 0;
}

.ac-desc {
  color: #999;
  font-size: 10.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
}

.command-toolbar-row {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.cmd-btn {
  padding: 4px 8px;
  border-radius: 3px;
  border: 1px solid #3f3f3f;
  background: #282828;
  color: #d8d8d8;
  font-size: 11.5px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.cmd-btn:hover:not(:disabled) {
  background: #353535;
  border-color: #555;
  color: #fff;
}

.cmd-btn.primary {
  background: #27683b;
  border-color: #4caf50;
  color: #fff;
}

.cmd-btn.primary:hover:not(:disabled) {
  background: #2d8046;
}

.cmd-btn.active {
  border-color: #64b5f6;
  color: #90caf9;
}

.cmd-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.pin-form {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px;
  background: #242424;
  border: 1px solid #3a3a3a;
  border-radius: 4px;
}

.pin-label-input {
  height: 28px;
  font-size: 12px;
}

.pin-form-actions {
  display: flex;
  gap: 6px;
}

.section-mini-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  color: #9a9a9a;
  margin-bottom: 4px;
}

.pinned-section,
.history-section {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.pinned-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.pinned-chip {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  background: #272727;
  border: 1px solid #3f3f3f;
  border-radius: 12px;
  overflow: hidden;
}

.pinned-chip:hover {
  border-color: #64b5f6;
}

.chip-fill-btn {
  background: transparent;
  border: none;
  color: #e0e0e0;
  font-size: 11px;
  padding: 3px 6px;
  cursor: pointer;
  max-width: 128px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chip-fill-btn:hover {
  color: #fff;
}

.chip-run-btn,
.chip-remove-btn {
  background: transparent;
  border: none;
  color: #999;
  font-size: 10px;
  padding: 3px 4px;
  cursor: pointer;
  line-height: 1;
}

.chip-run-btn:hover {
  color: #4caf50;
}

.chip-remove-btn:hover {
  color: #ef9a9a;
}

.clear-history-link {
  background: transparent;
  border: none;
  color: #888;
  font-size: 11px;
  cursor: pointer;
  padding: 0;
}

.clear-history-link:hover {
  color: #ef9a9a;
}

.history-items {
  max-height: 116px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.history-item-btn {
  width: 100%;
  text-align: left;
  padding: 4px 6px;
  border-radius: 3px;
  border: 1px solid #323232;
  background: #242424;
  color: #ccc;
  font-family: 'Consolas', monospace;
  font-size: 11px;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.history-item-btn:hover {
  background: #2f2f2f;
  color: #fff;
}

.command-hint {
  font-size: 10.5px;
  color: #777;
  line-height: 1.4;
}

.toolbar {
  width: 48px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2%;
  background-color: #1e1e1e;
  width: max-content;
  box-sizing: border-box;
}

.advanced-tool-btn,
.tool-btn {
  display: flex;
  justify-content: center;
  align-items: center;
  width: 36px;
  height: 36px;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 3px;
  cursor: pointer;
  transition: all 0.2s ease;
}

.tool-btn:hover:not(:disabled) {
  background-color: #333;
  border-color: #444;
}

.tool-btn.active {
  background-color: #2f4f63;
  border-color: #4d88ad;
}

.tool-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.tool-btn img {
  width: 30px;
  height: 30px;
}

.framed-group {
  display: flex;
  flex-direction: row;
  border: 1px solid #444;
  border-radius: 8px;
  padding: 4px;
  background-color: #252525;
  gap: 4px;
}

.mode-selector {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  border-right: 1px solid #333;
  padding-right: 4px;
}

.mode-btn {
  background: transparent;
  border: 1px solid transparent;
  color: #888;
  font-size: 12px;
  font-weight: bold;
  cursor: pointer;
  border-radius: 4px;
  width: 24px;
  height: 24px;
  display: flex;
  justify-content: center;
  align-items: center;
  transition: all 0.2s;
}

.mode-btn:hover {
  color: #ddd;
}

.mode-btn.active {
  background-color: #4caf50;
  color: #fff;
  border-color: #4caf50;
}

.group-tools {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.group-tools2 {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: 4px;
}

.divider {
  width: 80%;
  height: 1px;
  background-color: #333;
  margin: 4px 0;
}
</style>
