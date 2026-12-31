<template>
  <section
    v-if="visible"
    ref="panelRef"
    class="special-char-picker no-select"
    data-special-char-picker="true"
    role="dialog"
    aria-label="特殊字符输入面板"
    :style="panelStyle"
    @keydown="onPanelKeydown"
  >
    <!-- 顶部可拖动标题栏 -->
    <header
      class="picker-header"
      @mousedown="onDragStart"
      @dblclick="resetPanelPosition"
    >
      <div class="header-left">
        <span class="header-title">Ω 特殊字符</span>
        <kbd class="shortcut-badge">Ctrl + /</kbd>
      </div>

      <div class="header-right">
        <button
          type="button"
          class="mode-pill"
          :class="{
            active: insertMode === 'insert' && Boolean(activeTargetLabel),
            copy: insertMode === 'copy',
          }"
          :title="insertMode === 'insert'
            ? (activeTargetLabel ? `点击字符将插入到：${activeTargetLabel}（点击切换为仅复制模式）` : '当前无焦点输入框，点击字符将复制到剪贴板（点击切换为仅复制模式）')
            : '仅复制模式：点击字符直接复制到剪贴板（点击切换为自动插入模式）'"
          @mousedown.stop.prevent
          @click.stop="toggleInsertMode"
        >
          <span class="mode-dot" />
          <span class="mode-text">{{ targetStatusText }}</span>
        </button>

        <button
          type="button"
          class="close-btn"
          aria-label="关闭特殊字符面板"
          title="关闭 (Esc)"
          @mousedown.stop.prevent
          @click.stop="closePanel(true)"
        >
          ✕
        </button>
      </div>
    </header>

    <!-- 搜索与控制栏 -->
    <div class="picker-controls">
      <div class="search-row">
        <input
          ref="searchInputRef"
          v-model="searchQuery"
          type="text"
          class="search-input"
          placeholder="搜索中文/英文/Emoji，或输码点如 U+2588 / 2580..259F"
          aria-label="搜索特殊字符"
          @keydown.enter.prevent="insertTopSearchResult"
        />
        <button
          v-if="searchQuery"
          type="button"
          class="search-clear-btn"
          title="清空搜索"
          @mousedown.prevent
          @click="clearSearch"
        >
          ✕
        </button>
      </div>

      <div class="options-row">
        <label class="option-group font-option-group" title="使用目标字体预览字符形态与实测字宽">
          <span class="option-label">预览字体</span>
          <select v-model="previewFont" class="compact-select">
            <option
              v-for="opt in previewFontOptions"
              :key="opt.value"
              :value="opt.value"
            >
              {{ opt.label }}
            </option>
          </select>
        </label>

        <div class="option-group repeat-group" title="每次点击插入/复制的重复次数">
          <span class="option-label">连发</span>
          <div class="repeat-presets">
            <button
              v-for="n in [1, 2, 4, 8]"
              :key="n"
              type="button"
              class="mini-chip"
              :class="{ active: repeatCount === n }"
              @mousedown.prevent
              @click="repeatCount = n"
            >
              ×{{ n }}
            </button>
            <input
              v-model.number="repeatCount"
              type="number"
              min="1"
              max="64"
              class="repeat-input"
              aria-label="自定义连发次数"
              @change="normalizeRepeatCount"
            />
          </div>
        </div>

        <button
          type="button"
          class="mini-chip compose-toggle"
          :class="{ active: composeMode }"
          title="开启后点击字符先暂存到下方组合栏，拼好后再一次性插入或复制"
          @mousedown.prevent
          @click="composeMode = !composeMode"
        >
          组合栏
        </button>
      </div>

      <!-- 可选组合暂存栏 -->
      <div v-if="composeMode" class="compose-bar">
        <input
          v-model="composeBuffer"
          type="text"
          class="compose-input"
          :style="{ fontFamily: resolvedPreviewCssFont }"
          placeholder="点击下方字符拼接组合串，如 ★━━━♪━━━★"
        />
        <span class="compose-len" :class="{ warn: composeBuffer.length > 255 }">
          {{ composeBuffer.length }}字
        </span>
        <button
          type="button"
          class="mini-action-btn primary"
          :disabled="!composeBuffer"
          @mousedown.prevent
          @click="commitComposeBuffer('insert')"
        >
          插入
        </button>
        <button
          type="button"
          class="mini-action-btn"
          :disabled="!composeBuffer"
          @mousedown.prevent
          @click="commitComposeBuffer('copy')"
        >
          复制
        </button>
        <button
          type="button"
          class="mini-action-btn"
          :disabled="!composeBuffer"
          title="清空组合栏"
          @mousedown.prevent
          @click="composeBuffer = ''"
        >
          清空
        </button>
      </div>
    </div>

    <!-- 主体：左侧分类栏 + 右侧字符网格 -->
    <div class="picker-body">
      <nav class="category-rail have-scrollbar" aria-label="特殊字符分类">
        <template v-for="cat in SPECIAL_CHAR_CATEGORIES" :key="cat.id">
          <div v-if="cat.dividerBefore" class="category-divider" />
          <button
            type="button"
            class="category-btn"
            :class="{ active: !isSearching && activeCategory === cat.id }"
            @mousedown.prevent
            @click="selectCategory(cat.id)"
          >
            <span class="category-icon">{{ cat.icon }}</span>
            <span class="category-label">{{ cat.label }}</span>
            <span v-if="cat.id === 'recent' && recentItems.length > 0" class="category-count">
              {{ recentItems.length }}
            </span>
            <span v-else-if="cat.id === 'favorites' && favoriteItems.length > 0" class="category-count">
              {{ favoriteItems.length }}
            </span>
          </button>
        </template>
      </nav>

      <div class="content-pane">
        <!-- 分类子栏：Emoji 分组与肤色 -->
        <div v-if="!isSearching && activeCategory === 'emoji'" class="sub-toolbar">
          <div class="sub-chips have-scrollbar">
            <button
              type="button"
              class="mini-chip"
              :class="{ active: activeEmojiGroup === -1 }"
              @mousedown.prevent
              @click="activeEmojiGroup = -1"
            >
              全部
            </button>
            <button
              v-for="group in emojiGroups"
              :key="group.key"
              type="button"
              class="mini-chip"
              :class="{ active: activeEmojiGroup === group.order }"
              @mousedown.prevent
              @click="activeEmojiGroup = group.order"
            >
              {{ group.label }}
            </button>
          </div>
          <div class="skin-tone-row" title="选择支持肤色变体的 Emoji 肤色">
            <button
              v-for="tone in SKIN_TONE_OPTIONS"
              :key="tone.index"
              type="button"
              class="skin-btn"
              :class="{ active: skinToneIndex === tone.index }"
              :title="`肤色：${tone.label}`"
              @mousedown.prevent
              @click="skinToneIndex = tone.index"
            >
              {{ tone.sample }}
            </button>
          </div>
        </div>

        <!-- 分类子栏：Unicode 区块选择器与自定义码点范围 -->
        <div v-if="!isSearching && activeCategory === 'unicode-blocks'" class="sub-toolbar unicode-toolbar">
          <select
            v-model="selectedUnicodeBlockId"
            class="compact-select block-select"
            aria-label="选择 Unicode 区块"
          >
            <option
              v-for="block in UNICODE_BLOCKS"
              :key="block.id"
              :value="block.id"
            >
              {{ block.nameZh }} ({{ block.nameEn }} · U+{{ formatHex(block.start) }}–{{ formatHex(block.end) }})
            </option>
          </select>

          <div class="range-jump">
            <input
              v-model="customRangeInput"
              type="text"
              class="range-input"
              placeholder="范围如 2600..267F"
              @keydown.enter.prevent="applyCustomRangeJump"
            />
            <button
              type="button"
              class="mini-action-btn"
              @mousedown.prevent
              @click="applyCustomRangeJump"
            >
              跳转
            </button>
          </div>
        </div>

        <!-- 分类子栏：收藏与自定义添加 -->
        <div v-if="!isSearching && activeCategory === 'favorites'" class="sub-toolbar custom-add-toolbar">
          <input
            v-model="customCharInput"
            type="text"
            class="custom-char-input"
            placeholder="输入自定义字符或串 (如 ████)"
            @keydown.enter.prevent="addCustomFavorite"
          />
          <input
            v-model="customCharNameInput"
            type="text"
            class="custom-name-input"
            placeholder="名称(可选)"
            @keydown.enter.prevent="addCustomFavorite"
          />
          <button
            type="button"
            class="mini-action-btn primary"
            :disabled="!customCharInput"
            @mousedown.prevent
            @click="addCustomFavorite"
          >
            + 添加
          </button>
        </div>

        <!-- 字符滚动网格区 -->
        <div
          ref="gridScrollRef"
          class="char-grid-scroll have-scrollbar"
          @scroll="onGridScroll"
        >
          <!-- 搜索时的码点直出区 -->
          <div v-if="isSearching && searchResult.codePointItems.length > 0" class="grid-section">
            <div class="grid-section-title">
              <span>码点直出 ({{ searchResult.codePointItems.length }}{{ searchResult.codePointTruncated ? '+' : '' }})</span>
              <span class="section-hint">点击直接输入，按 Enter 输入首项</span>
            </div>
            <div class="char-grid" :style="{ fontFamily: resolvedPreviewCssFont }">
              <button
                v-for="item in searchResult.codePointItems"
                :key="`cp-${item.char}`"
                type="button"
                class="char-tile"
                :class="{
                  wide: item.isWide,
                  whitespace: item.isWhitespace,
                  starred: favoriteCharSet.has(item.char),
                }"
                :title="`${item.name} (${item.codePoint})`"
                @mousedown.prevent
                @mouseenter="inspectItem(item)"
                @focus="inspectItem(item)"
                @click="handleItemClick(item)"
                @contextmenu.prevent="handleItemRightClick(item)"
              >
                <span v-if="item.isWhitespace" class="ws-badge">{{ item.badge || '空' }}</span>
                <span v-else class="char-glyph">{{ item.char }}</span>
                <span v-if="favoriteCharSet.has(item.char)" class="star-dot" aria-hidden="true" />
              </button>
            </div>
          </div>

          <!-- 加载中状态 -->
          <div v-if="isCurrentLoading" class="grid-empty">
            正在加载字符数据库…
          </div>

          <!-- 空状态 -->
          <div
            v-else-if="displayedItems.length === 0 && (!isSearching || searchResult.codePointItems.length === 0)"
            class="grid-empty"
          >
            <template v-if="isSearching">
              未找到与「{{ searchQuery.trim() }}」匹配的字符，可尝试输入十六进制码点如 <code>U+2588</code>
            </template>
            <template v-else-if="activeCategory === 'recent'">
              暂无最近使用记录，点击任意特殊字符后会自动记录在这里
            </template>
            <template v-else-if="activeCategory === 'favorites'">
              暂无收藏字符，右键任意字符或点击底部 ☆ 即可收藏，或在上方添加自定义字符
            </template>
            <template v-else>
              当前分类下暂无可显示字符
            </template>
          </div>

          <!-- 主字符网格 -->
          <div v-else-if="displayedItems.length > 0" class="grid-section">
            <div v-if="isSearching" class="grid-section-title">
              <span>匹配结果 ({{ allCurrentItems.length }})</span>
              <span v-if="isSearchIndexLoading" class="section-hint">正在扩展索引…</span>
            </div>
            <div v-else-if="activeCategory === 'recent' && recentItems.length > 0" class="grid-section-title">
              <span>最近使用 ({{ recentItems.length }})</span>
              <button
                type="button"
                class="text-link-btn"
                @mousedown.prevent
                @click="clearRecentItems"
              >
                清空记录
              </button>
            </div>

            <div class="char-grid" :style="{ fontFamily: resolvedPreviewCssFont }">
              <button
                v-for="item in displayedItems"
                :key="item.char"
                type="button"
                class="char-tile"
                :class="{
                  wide: item.isWide,
                  whitespace: item.isWhitespace,
                  starred: favoriteCharSet.has(item.char),
                }"
                :title="`${item.name} (${item.codePoint}) · 左键${insertMode === 'copy' ? '复制' : '插入'} / 右键收藏`"
                @mousedown.prevent
                @mouseenter="inspectItem(item)"
                @focus="inspectItem(item)"
                @click="handleItemClick(item)"
                @contextmenu.prevent="handleItemRightClick(item)"
              >
                <span v-if="item.isWhitespace" class="ws-badge">{{ item.badge || '空' }}</span>
                <span v-else class="char-glyph">{{ resolveDisplayChar(item) }}</span>
                <span v-if="favoriteCharSet.has(item.char)" class="star-dot" aria-hidden="true" />
              </button>
            </div>

            <div v-if="displayedItems.length < allCurrentItems.length" class="load-more-row">
              <button
                type="button"
                class="mini-action-btn"
                @mousedown.prevent
                @click="renderLimit += RENDER_BATCH_SIZE"
              >
                加载更多 ({{ displayedItems.length }} / {{ allCurrentItems.length }})
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 底部详情检视与操作栏 -->
    <footer class="picker-footer">
      <div class="inspector-preview" :style="{ fontFamily: resolvedPreviewCssFont }">
        <span v-if="inspectedItem?.isWhitespace" class="ws-preview-box">
          {{ inspectedItem.badge || '空' }}
        </span>
        <span v-else class="inspector-glyph">
          {{ inspectedChar || 'Ω' }}
        </span>
      </div>

      <div class="inspector-info">
        <div class="inspector-name-row">
          <span class="inspector-name" :title="inspectedDisplayTitle">
            {{ inspectedItem ? inspectedItem.name : '悬停字符查看详情，点击直接输入' }}
          </span>
          <span v-if="inspectedUnicodeName && inspectedUnicodeName !== inspectedItem?.name" class="inspector-uname">
            {{ inspectedUnicodeName }}
          </span>
        </div>

        <div class="inspector-meta-row">
          <template v-if="inspectedItem">
            <span class="meta-pill">{{ inspectedItem.codePoint }}</span>
            <span
              class="meta-pill"
              :class="{ warn: inspectedChar.length > 1 }"
              title="按 JS 字符串长度计算，对应 B 站 M7 单条 255 字符上限"
            >
              {{ inspectedChar.length }} 字
            </span>
            <span
              v-if="inspectedEmWidth !== null"
              class="meta-pill"
              :title="`在当前预览字体 (${resolvedPreviewFontLabel}) 下的实测相对字宽`"
            >
              宽 {{ inspectedEmWidth.toFixed(2) }}em
            </span>
            <span v-if="inspectedItem.tip" class="meta-tip" :title="inspectedItem.tip">
              {{ inspectedItem.tip }}
            </span>
          </template>
          <span v-else class="meta-tip">
            支持左键插入/复制 · 右键收藏 · 支持 U+XXXX 码点直输
          </span>
        </div>
      </div>

      <div class="inspector-actions">
        <span v-if="feedbackText" class="feedback-badge" :class="feedbackTone">
          {{ feedbackText }}
        </span>
        <button
          v-if="inspectedItem"
          type="button"
          class="footer-icon-btn"
          :class="{ starred: favoriteCharSet.has(inspectedChar) }"
          :title="favoriteCharSet.has(inspectedChar) ? '取消收藏' : '加入收藏'"
          @mousedown.prevent
          @click="toggleFavorite(inspectedItem)"
        >
          {{ favoriteCharSet.has(inspectedChar) ? '★' : '☆' }}
        </button>
        <button
          v-if="inspectedItem"
          type="button"
          class="mini-action-btn"
          title="复制到剪贴板"
          @mousedown.prevent
          @click="copyInspectedItem"
        >
          复制
        </button>
      </div>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useEditorStore } from '@/store/editor'
import { useHelpStore } from '@/store/help'
import { useNoticeStore } from '@/store/notice'
import { formatFontFamilyForCanvas } from '@/core/render/danmakuRenderer'
import {
  PREVIEW_FONT_OPTIONS,
  SKIN_TONE_OPTIONS,
  SPECIAL_CHAR_CATEGORIES,
  UNICODE_BLOCKS,
  buildSpecialCharItemFromRaw,
  copySpecialCharToClipboard,
  getCachedEmojiDataset,
  getStaticCategoryItems,
  loadEmojiDataset,
  loadFavoriteSpecialChars,
  loadRecentSpecialChars,
  loadSpecialCharPreferences,
  loadUnicodeBlockItems,
  loadUnicodeNameModule,
  loadUnicodeSearchIndex,
  lookupUnicodeNameSync,
  measureGlyphEmWidth,
  saveFavoriteSpecialChars,
  saveRecentSpecialChars,
  saveSpecialCharPreferences,
  searchSpecialChars,
  type EmojiGroupMeta,
  type SpecialCharCategoryId,
  type SpecialCharItem,
} from '@/utils/specialChars/specialChars'
import {
  getActiveSpecialCharTarget,
  insertTextIntoActiveTarget,
  refreshActiveSpecialCharTarget,
  startSpecialCharTargetTracking,
  useSpecialCharTargetRef,
} from '@/utils/specialChars/specialCharTarget'

const props = defineProps<{
  visible: boolean
}>()

const emit = defineEmits<{
  'update:visible': [value: boolean]
}>()

const PANEL_WIDTH = 560
const PANEL_HEIGHT = 516
const RENDER_BATCH_SIZE = 240

const store = useEditorStore()
const help = useHelpStore()
const notice = useNoticeStore()
const trackedTarget = useSpecialCharTargetRef()

const savedPrefs = loadSpecialCharPreferences()

const panelRef = ref<HTMLElement | null>(null)
const searchInputRef = ref<HTMLInputElement | null>(null)
const gridScrollRef = ref<HTMLElement | null>(null)

const activeCategory = ref<SpecialCharCategoryId>('m7-common')
const searchQuery = ref('')
const previewFont = ref<string>(savedPrefs.previewFont)
const insertMode = ref<'insert' | 'copy'>(savedPrefs.insertMode)
const skinToneIndex = ref<number>(savedPrefs.skinToneIndex)
const repeatCount = ref<number>(1)
const composeMode = ref<boolean>(false)
const composeBuffer = ref<string>('')

const panelX = ref<number>(savedPrefs.panelX ?? computeDefaultPanelPos().x)
const panelY = ref<number>(savedPrefs.panelY ?? computeDefaultPanelPos().y)

const recentItems = ref<SpecialCharItem[]>(loadRecentSpecialChars())
const favoriteItems = ref<SpecialCharItem[]>(loadFavoriteSpecialChars())

// 自定义收藏添加
const customCharInput = ref('')
const customCharNameInput = ref('')

// Emoji 懒加载状态
const emojiItems = ref<SpecialCharItem[]>(getCachedEmojiDataset()?.items ?? [])
const emojiGroups = ref<EmojiGroupMeta[]>(getCachedEmojiDataset()?.groups ?? [])
const emojiLoading = ref(false)
const activeEmojiGroup = ref<number>(-1)

// Unicode 区块懒加载状态
const selectedUnicodeBlockId = ref<string>(UNICODE_BLOCKS[0].id)
const unicodeBlockItems = ref<SpecialCharItem[]>([])
const unicodeBlockLoading = ref(false)
const customRangeInput = ref('')

// 跨区块 Unicode 名称搜索索引
const unicodeSearchItems = ref<SpecialCharItem[]>([])
const unicodeModRef = ref<Awaited<ReturnType<typeof loadUnicodeNameModule>> | null>(null)
const isSearchIndexLoading = ref(false)

// 渐进渲染数量上限
const renderLimit = ref(RENDER_BATCH_SIZE)

// 底部检视与状态反馈
const inspectedItem = ref<SpecialCharItem | null>(getStaticCategoryItems('m7-common')[0] ?? null)
const feedbackText = ref('')
const feedbackTone = ref<'success' | 'info' | 'warn'>('success')
let feedbackTimer: ReturnType<typeof setTimeout> | null = null
let stopTargetTracking: (() => void) | null = null
let stopDragListeners: (() => void) | null = null

function computeDefaultPanelPos() {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  const x = Math.max(16, Math.min(vw - PANEL_WIDTH - 16, vw - PANEL_WIDTH - 420))
  const y = Math.max(52, Math.min(vh - PANEL_HEIGHT - 16, 68))
  return { x, y }
}

function clampPanelPosition(x: number, y: number) {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const width = panelRef.value?.offsetWidth || Math.min(PANEL_WIDTH, vw - 24)
  const height = panelRef.value?.offsetHeight || Math.min(PANEL_HEIGHT, vh - 24)
  return {
    x: Math.max(8, Math.min(Math.max(8, vw - width - 8), Math.round(x))),
    y: Math.max(8, Math.min(Math.max(8, vh - height - 8), Math.round(y))),
  }
}

const panelStyle = computed(() => ({
  left: `${panelX.value}px`,
  top: `${panelY.value}px`,
}))

const selectedDanmakuFont = computed(() => {
  const first = store.getSelectedDanmakus[0]
  return first?.content?.font?.trim() || 'Microsoft YaHei'
})

const previewFontOptions = computed(() =>
  PREVIEW_FONT_OPTIONS.map((opt) =>
    opt.value === 'auto'
      ? { value: 'auto', label: `跟随当前弹幕 (${selectedDanmakuFont.value})` }
      : opt
  )
)

const resolvedPreviewFontName = computed(() => {
  if (previewFont.value === 'auto') return selectedDanmakuFont.value
  return previewFont.value
})

const resolvedPreviewFontLabel = computed(() => {
  if (resolvedPreviewFontName.value === 'system') return '系统默认'
  return resolvedPreviewFontName.value
})

const resolvedPreviewCssFont = computed(() => {
  if (resolvedPreviewFontName.value === 'system') {
    return 'system-ui, "Segoe UI", "Microsoft YaHei", "Segoe UI Symbol", "Apple Color Emoji", "Segoe UI Emoji", sans-serif'
  }
  return `${formatFontFamilyForCanvas(resolvedPreviewFontName.value)}, "Segoe UI Symbol", "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`
})

const activeTargetLabel = computed(() => {
  if (trackedTarget.value && trackedTarget.value.element.isConnected) {
    return trackedTarget.value.label
  }
  const fallback = getActiveSpecialCharTarget()
  return fallback?.label || ''
})

const targetStatusText = computed(() => {
  if (insertMode.value === 'copy') return '仅复制模式'
  if (activeTargetLabel.value) return activeTargetLabel.value
  return '无输入框(将复制)'
})

const favoriteCharSet = computed(() => new Set(favoriteItems.value.map((i) => i.char)))

const isSearching = computed(() => searchQuery.value.trim().length > 0)

function resolveDisplayChar(item: SpecialCharItem): string {
  if (skinToneIndex.value > 0 && item.skins && item.skins.length >= skinToneIndex.value) {
    return item.skins[skinToneIndex.value - 1].char
  }
  return item.char
}

const searchResult = computed(() => {
  if (!isSearching.value) {
    return { codePointItems: [] as SpecialCharItem[], codePointTruncated: false, items: [] as SpecialCharItem[] }
  }
  return searchSpecialChars(searchQuery.value, {
    favorites: favoriteItems.value,
    emojiItems: emojiItems.value,
    unicodeItems: unicodeSearchItems.value,
    unicodeMod: unicodeModRef.value,
    limit: 360,
  })
})

const isCurrentLoading = computed(() => {
  if (isSearching.value) return false
  if (activeCategory.value === 'emoji') return emojiLoading.value && emojiItems.value.length === 0
  if (activeCategory.value === 'unicode-blocks') return unicodeBlockLoading.value
  return false
})

const allCurrentItems = computed<SpecialCharItem[]>(() => {
  if (isSearching.value) {
    return searchResult.value.items
  }
  if (activeCategory.value === 'recent') {
    return recentItems.value
  }
  if (activeCategory.value === 'favorites') {
    return favoriteItems.value
  }
  if (activeCategory.value === 'emoji') {
    if (activeEmojiGroup.value === -1) return emojiItems.value
    return emojiItems.value.filter((item) => item.emojiGroup === activeEmojiGroup.value)
  }
  if (activeCategory.value === 'unicode-blocks') {
    return unicodeBlockItems.value
  }
  return getStaticCategoryItems(activeCategory.value)
})

const displayedItems = computed(() => allCurrentItems.value.slice(0, renderLimit.value))

const inspectedChar = computed(() => (inspectedItem.value ? resolveDisplayChar(inspectedItem.value) : ''))

const inspectedUnicodeName = computed(() => {
  const item = inspectedItem.value
  if (!item) return ''
  if (item.unicodeName) return item.unicodeName
  if (item.isWide || item.isCustom) return ''
  return unicodeModRef.value?.unicodeName(inspectedChar.value) || lookupUnicodeNameSync(inspectedChar.value) || ''
})

const inspectedDisplayTitle = computed(() => {
  if (!inspectedItem.value) return ''
  return inspectedUnicodeName.value
    ? `${inspectedItem.value.name} · ${inspectedUnicodeName.value}`
    : inspectedItem.value.name
})

const inspectedEmWidth = computed(() => {
  if (!inspectedChar.value) return null
  return measureGlyphEmWidth(inspectedChar.value, resolvedPreviewFontName.value)
})

function formatHex(cp: number): string {
  return cp.toString(16).toUpperCase().padStart(4, '0')
}

function showFeedback(text: string, tone: 'success' | 'info' | 'warn' = 'success') {
  feedbackText.value = text
  feedbackTone.value = tone
  if (feedbackTimer) clearTimeout(feedbackTimer)
  feedbackTimer = setTimeout(() => {
    feedbackText.value = ''
    feedbackTimer = null
  }, 1800)
}

function normalizeRepeatCount() {
  const n = Number(repeatCount.value)
  if (!Number.isFinite(n) || n < 1) {
    repeatCount.value = 1
  } else {
    repeatCount.value = Math.min(64, Math.max(1, Math.round(n)))
  }
}

function persistPreferences() {
  saveSpecialCharPreferences({
    previewFont: previewFont.value,
    insertMode: insertMode.value,
    skinToneIndex: skinToneIndex.value,
    panelX: panelX.value,
    panelY: panelY.value,
  })
}

function toggleInsertMode() {
  insertMode.value = insertMode.value === 'insert' ? 'copy' : 'insert'
  persistPreferences()
}

function clearSearch() {
  searchQuery.value = ''
  searchInputRef.value?.focus()
}

async function ensureEmojiLoaded() {
  if (emojiItems.value.length > 0 || emojiLoading.value) return
  emojiLoading.value = true
  try {
    const dataset = await loadEmojiDataset()
    emojiItems.value = dataset.items
    emojiGroups.value = dataset.groups
  } catch (error) {
    console.error('[SpecialCharPicker] 加载 Emoji 数据失败:', error)
    showFeedback('Emoji 数据加载失败', 'warn')
  } finally {
    emojiLoading.value = false
  }
}

async function ensureUnicodeModuleLoaded() {
  if (unicodeModRef.value) return unicodeModRef.value
  try {
    unicodeModRef.value = await loadUnicodeNameModule()
  } catch (error) {
    console.error('[SpecialCharPicker] 加载 unicode-name 失败:', error)
  }
  return unicodeModRef.value
}

async function ensureUnicodeBlockLoaded(blockId: string) {
  unicodeBlockLoading.value = true
  try {
    await ensureUnicodeModuleLoaded()
    unicodeBlockItems.value = await loadUnicodeBlockItems(blockId)
  } catch (error) {
    console.error('[SpecialCharPicker] 加载 Unicode 区块失败:', error)
    showFeedback('Unicode 区块加载失败', 'warn')
  } finally {
    unicodeBlockLoading.value = false
  }
}

async function ensureSearchDatabasesLoaded() {
  if (isSearchIndexLoading.value) return
  if (emojiItems.value.length > 0 && unicodeSearchItems.value.length > 0 && unicodeModRef.value) return
  isSearchIndexLoading.value = true
  try {
    await Promise.all([
      ensureEmojiLoaded(),
      ensureUnicodeModuleLoaded(),
      loadUnicodeSearchIndex().then((items) => {
        unicodeSearchItems.value = items
      }),
    ])
  } finally {
    isSearchIndexLoading.value = false
  }
}

function selectCategory(id: SpecialCharCategoryId) {
  searchQuery.value = ''
  activeCategory.value = id
  renderLimit.value = RENDER_BATCH_SIZE
  if (gridScrollRef.value) {
    gridScrollRef.value.scrollTop = 0
  }
  if (id === 'emoji') {
    void ensureEmojiLoaded()
  } else if (id === 'unicode-blocks') {
    void ensureUnicodeBlockLoaded(selectedUnicodeBlockId.value)
  }
}

function applyCustomRangeJump() {
  const raw = customRangeInput.value.trim()
  if (!raw) return
  searchQuery.value = raw
  void ensureUnicodeModuleLoaded()
}

function recordRecentItem(item: SpecialCharItem, charToUse: string) {
  const entry: SpecialCharItem = charToUse === item.char
    ? item
    : buildSpecialCharItemFromRaw(charToUse, item.name)
  const filtered = recentItems.value.filter((existing) => existing.char !== entry.char)
  recentItems.value = [entry, ...filtered].slice(0, 48)
  saveRecentSpecialChars(recentItems.value)
}

function clearRecentItems() {
  recentItems.value = []
  saveRecentSpecialChars([])
  showFeedback('已清空最近记录', 'info')
}

function toggleFavorite(item: SpecialCharItem) {
  const charToToggle = resolveDisplayChar(item)
  if (favoriteCharSet.value.has(charToToggle)) {
    favoriteItems.value = favoriteItems.value.filter((f) => f.char !== charToToggle)
    saveFavoriteSpecialChars(favoriteItems.value)
    showFeedback(`已取消收藏 "${charToToggle}"`, 'info')
  } else {
    const entry: SpecialCharItem = charToToggle === item.char
      ? { ...item }
      : buildSpecialCharItemFromRaw(charToToggle, item.name)
    favoriteItems.value = [entry, ...favoriteItems.value]
    saveFavoriteSpecialChars(favoriteItems.value)
    showFeedback(`已收藏 "${charToToggle}"`, 'success')
  }
}

function addCustomFavorite() {
  const raw = customCharInput.value
  if (!raw) return
  const customName = customCharNameInput.value.trim()
  const existingIdx = favoriteItems.value.findIndex((i) => i.char === raw)
  const item = buildSpecialCharItemFromRaw(raw, customName || undefined, true)
  if (existingIdx >= 0) {
    const next = [...favoriteItems.value]
    next.splice(existingIdx, 1)
    favoriteItems.value = [item, ...next]
  } else {
    favoriteItems.value = [item, ...favoriteItems.value]
  }
  saveFavoriteSpecialChars(favoriteItems.value)
  inspectItem(item)
  customCharInput.value = ''
  customCharNameInput.value = ''
  showFeedback(`已添加自定义项 "${raw.length > 8 ? `${raw.slice(0, 8)}…` : raw}"`, 'success')
}

function inspectItem(item: SpecialCharItem) {
  inspectedItem.value = item
  if (!unicodeModRef.value && !item.unicodeName && !item.isWide && !item.isCustom) {
    void ensureUnicodeModuleLoaded()
  }
}

async function emitOutputString(payload: string, modeOverride?: 'insert' | 'copy') {
  const effectiveMode = modeOverride ?? insertMode.value
  if (effectiveMode === 'insert') {
    const result = insertTextIntoActiveTarget(payload)
    if (result.inserted) {
      const preview = payload.length > 10 ? `${payload.slice(0, 10)}…` : payload
      showFeedback(`已插入 "${preview}"`, 'success')
      return
    }
  }

  const copied = await copySpecialCharToClipboard(payload)
  if (copied) {
    const preview = payload.length > 10 ? `${payload.slice(0, 10)}…` : payload
    showFeedback(`已复制 "${preview}"`, 'info')
  } else {
    showFeedback('复制失败，请检查剪贴板权限', 'warn')
  }
}

function handleItemClick(item: SpecialCharItem) {
  inspectItem(item)
  const charToUse = resolveDisplayChar(item)
  recordRecentItem(item, charToUse)
  normalizeRepeatCount()
  const payload = repeatCount.value > 1 ? charToUse.repeat(repeatCount.value) : charToUse

  if (composeMode.value) {
    composeBuffer.value += payload
    showFeedback(`已加入组合栏 (${composeBuffer.value.length}字)`, 'info')
    return
  }

  void emitOutputString(payload)
}

function handleItemRightClick(item: SpecialCharItem) {
  inspectItem(item)
  toggleFavorite(item)
}

function commitComposeBuffer(action: 'insert' | 'copy') {
  if (!composeBuffer.value) return
  void emitOutputString(composeBuffer.value, action)
}

function copyInspectedItem() {
  if (!inspectedItem.value) return
  const charToUse = resolveDisplayChar(inspectedItem.value)
  normalizeRepeatCount()
  const payload = repeatCount.value > 1 ? charToUse.repeat(repeatCount.value) : charToUse
  recordRecentItem(inspectedItem.value, charToUse)
  void emitOutputString(payload, 'copy')
}

function insertTopSearchResult() {
  const first = searchResult.value.codePointItems[0] ?? displayedItems.value[0]
  if (!first) return
  handleItemClick(first)
}

function onGridScroll(event: Event) {
  const el = event.target as HTMLElement
  if (displayedItems.value.length >= allCurrentItems.value.length) return
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 160) {
    renderLimit.value += RENDER_BATCH_SIZE
  }
}

function closePanel(restoreTargetFocus = false) {
  emit('update:visible', false)
  if (restoreTargetFocus) {
    const target = getActiveSpecialCharTarget()
    if (target) {
      nextTick(() => {
        target.element.focus({ preventScroll: true })
        try {
          target.element.setSelectionRange(target.selectionStart, target.selectionEnd)
        } catch {
          // ignore
        }
      })
    }
  }
}

function onPanelKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && !help.isVisible && !notice.isVisible) {
    event.preventDefault()
    event.stopPropagation()
    closePanel(true)
  }
}

function resetPanelPosition() {
  const pos = computeDefaultPanelPos()
  panelX.value = pos.x
  panelY.value = pos.y
  persistPreferences()
}

function onDragStart(event: MouseEvent) {
  if (event.button !== 0) return
  const target = event.target as HTMLElement | null
  if (target?.closest('button, input, select')) return
  event.preventDefault()
  stopDragListeners?.()

  const startX = event.clientX
  const startY = event.clientY
  const initialX = panelX.value
  const initialY = panelY.value

  const onMouseMove = (moveEvent: MouseEvent) => {
    if ((moveEvent.buttons & 1) === 0) {
      cleanup()
      return
    }
    const clamped = clampPanelPosition(
      initialX + (moveEvent.clientX - startX),
      initialY + (moveEvent.clientY - startY)
    )
    panelX.value = clamped.x
    panelY.value = clamped.y
  }

  const cleanup = () => {
    document.removeEventListener('mousemove', onMouseMove)
    document.removeEventListener('mouseup', cleanup)
    window.removeEventListener('blur', cleanup)
    if (stopDragListeners === cleanup) {
      stopDragListeners = null
    }
    persistPreferences()
  }

  stopDragListeners = cleanup
  document.addEventListener('mousemove', onMouseMove)
  document.addEventListener('mouseup', cleanup)
  window.addEventListener('blur', cleanup)
}

function onWindowResize() {
  const clamped = clampPanelPosition(panelX.value, panelY.value)
  panelX.value = clamped.x
  panelY.value = clamped.y
}

watch(
  () => props.visible,
  async (isVisible) => {
    if (!isVisible) return
    refreshActiveSpecialCharTarget()
    const clamped = clampPanelPosition(panelX.value, panelY.value)
    panelX.value = clamped.x
    panelY.value = clamped.y
    if (activeCategory.value === 'emoji') {
      void ensureEmojiLoaded()
    } else if (activeCategory.value === 'unicode-blocks') {
      void ensureUnicodeBlockLoaded(selectedUnicodeBlockId.value)
    }
    await nextTick()
    searchInputRef.value?.focus({ preventScroll: true })
    searchInputRef.value?.select()
  }
)

watch(searchQuery, (val) => {
  renderLimit.value = RENDER_BATCH_SIZE
  if (gridScrollRef.value) {
    gridScrollRef.value.scrollTop = 0
  }
  if (val.trim()) {
    void ensureSearchDatabasesLoaded()
  }
})

watch(selectedUnicodeBlockId, (blockId) => {
  renderLimit.value = RENDER_BATCH_SIZE
  if (gridScrollRef.value) {
    gridScrollRef.value.scrollTop = 0
  }
  if (activeCategory.value === 'unicode-blocks') {
    void ensureUnicodeBlockLoaded(blockId)
  }
})

watch(activeEmojiGroup, () => {
  renderLimit.value = RENDER_BATCH_SIZE
  if (gridScrollRef.value) {
    gridScrollRef.value.scrollTop = 0
  }
})

watch([previewFont, skinToneIndex], () => {
  persistPreferences()
})

onMounted(() => {
  stopTargetTracking = startSpecialCharTargetTracking()
  window.addEventListener('resize', onWindowResize)
})

onBeforeUnmount(() => {
  stopTargetTracking?.()
  stopTargetTracking = null
  stopDragListeners?.()
  stopDragListeners = null
  window.removeEventListener('resize', onWindowResize)
  if (feedbackTimer) {
    clearTimeout(feedbackTimer)
    feedbackTimer = null
  }
})
</script>

<style scoped>
.special-char-picker {
  position: fixed;
  width: min(560px, calc(100vw - 24px));
  height: min(516px, calc(100vh - 24px));
  z-index: 9997;
  display: flex;
  flex-direction: column;
  background: #1e1e1e;
  color: #e0e0e0;
  border: 1px solid #3e3e42;
  border-radius: 8px;
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.58), 0 0 0 1px rgba(78, 201, 176, 0.14);
  overflow: hidden;
  font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
}

.picker-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 12px;
  background: #252526;
  border-bottom: 1px solid #333;
  cursor: move;
  flex-shrink: 0;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.header-title {
  font-size: 14px;
  font-weight: 600;
  color: #f0f0f0;
  white-space: nowrap;
}

.shortcut-badge {
  font-size: 11px;
  font-family: 'Consolas', 'Courier New', monospace;
  color: #a9b1b8;
  background: #1b1b1c;
  border: 1px solid #3a3a3d;
  border-radius: 4px;
  padding: 1px 6px;
  white-space: nowrap;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.mode-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 240px;
  height: 26px;
  padding: 0 9px;
  border-radius: 13px;
  border: 1px solid #3e3e42;
  background: #2d2d30;
  color: #c5c5c5;
  font-size: 11.5px;
  cursor: pointer;
  transition: border-color 0.18s, background-color 0.18s, color 0.18s;
}

.mode-pill:hover {
  border-color: #5a5a5e;
  color: #fff;
}

.mode-pill.active {
  border-color: rgba(78, 201, 176, 0.55);
  background: rgba(78, 201, 176, 0.14);
  color: #8ee6d5;
}

.mode-pill.copy {
  border-color: rgba(232, 182, 85, 0.5);
  background: rgba(232, 182, 85, 0.14);
  color: #f5d387;
}

.mode-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #777;
  flex-shrink: 0;
}

.mode-pill.active .mode-dot {
  background: #4ec9b0;
  box-shadow: 0 0 6px rgba(78, 201, 176, 0.75);
}

.mode-pill.copy .mode-dot {
  background: #e8b655;
}

.mode-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.close-btn {
  width: 26px;
  height: 26px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: #b0b0b0;
  font-size: 13px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background-color 0.15s, color 0.15s;
}

.close-btn:hover {
  background: #3a3a3d;
  color: #fff;
}

.picker-controls {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 8px 10px;
  background: #232325;
  border-bottom: 1px solid #333;
  flex-shrink: 0;
}

.search-row {
  position: relative;
  display: flex;
  align-items: center;
}

.search-input {
  width: 100%;
  height: 30px;
  padding: 0 28px 0 10px;
  border: 1px solid #3e3e42;
  border-radius: 4px;
  background: #333336;
  color: #f0f0f0;
  font-size: 12.5px;
  box-sizing: border-box;
  outline: none;
  transition: border-color 0.15s, background-color 0.15s;
}

.search-input:focus {
  border-color: #4ec9b0;
  background: #3b3b3f;
}

.search-clear-btn {
  position: absolute;
  right: 4px;
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 3px;
  background: transparent;
  color: #aaa;
  font-size: 11px;
  cursor: pointer;
}

.search-clear-btn:hover {
  background: #4b4b4f;
  color: #fff;
}

.options-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.option-group {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: #b8b8b8;
}

.font-option-group {
  flex: 1;
  min-width: 165px;
}

.option-label {
  white-space: nowrap;
  color: #9e9e9e;
}

.compact-select {
  height: 25px;
  flex: 1;
  min-width: 0;
  padding: 0 6px;
  border: 1px solid #3e3e42;
  border-radius: 4px;
  background: #2f2f32;
  color: #e0e0e0;
  font-size: 11.5px;
  outline: none;
  cursor: pointer;
}

.compact-select:focus {
  border-color: #4ec9b0;
}

.repeat-presets {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.repeat-input {
  width: 40px;
  height: 24px;
  padding: 0 4px;
  border: 1px solid #3e3e42;
  border-radius: 4px;
  background: #2f2f32;
  color: #e0e0e0;
  font-size: 11.5px;
  font-family: 'Consolas', monospace;
  text-align: center;
  outline: none;
  box-sizing: border-box;
}

.repeat-input:focus {
  border-color: #4ec9b0;
}

.mini-chip {
  height: 24px;
  padding: 0 7px;
  border: 1px solid #3a3a3d;
  border-radius: 4px;
  background: #2a2a2d;
  color: #c8c8c8;
  font-size: 11.5px;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.15s, background-color 0.15s, color 0.15s;
}

.mini-chip:hover {
  border-color: #555;
  color: #fff;
}

.mini-chip.active {
  border-color: #4ec9b0;
  background: rgba(78, 201, 176, 0.2);
  color: #8ee6d5;
}

.compose-toggle {
  margin-left: auto;
}

.compose-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-top: 2px;
}

.compose-input {
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 8px;
  border: 1px solid #3e3e42;
  border-radius: 4px;
  background: #333336;
  color: #f0f0f0;
  font-size: 13px;
  outline: none;
}

.compose-input:focus {
  border-color: #4ec9b0;
}

.compose-len {
  font-size: 11px;
  color: #969696;
  white-space: nowrap;
  font-family: 'Consolas', monospace;
}

.compose-len.warn {
  color: #ff6b6b;
  font-weight: 600;
}

.mini-action-btn {
  height: 26px;
  padding: 0 9px;
  border: 1px solid #444;
  border-radius: 4px;
  background: #323235;
  color: #e0e0e0;
  font-size: 11.5px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.15s, border-color 0.15s;
}

.mini-action-btn:hover:not(:disabled) {
  background: #404044;
  border-color: #5a5a5e;
}

.mini-action-btn.primary {
  background: #27683b;
  border-color: #4caf50;
  color: #fff;
}

.mini-action-btn.primary:hover:not(:disabled) {
  background: #2d8047;
}

.mini-action-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.picker-body {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}

.category-rail {
  width: 126px;
  flex-shrink: 0;
  background: #202022;
  border-right: 1px solid #323235;
  padding: 6px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.category-divider {
  height: 1px;
  background: #323235;
  margin: 4px 2px;
  flex-shrink: 0;
}

.category-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 29px;
  padding: 4px 7px;
  border: 1px solid transparent;
  border-radius: 5px;
  background: transparent;
  color: #c2c2c2;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.14s, color 0.14s, border-color 0.14s;
}

.category-btn:hover {
  background: #2c2c2f;
  color: #fff;
}

.category-btn.active {
  background: rgba(78, 201, 176, 0.16);
  border-color: rgba(78, 201, 176, 0.42);
  color: #7de6d2;
}

.category-icon {
  width: 16px;
  text-align: center;
  font-size: 12.5px;
  flex-shrink: 0;
}

.category-label {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.category-count {
  font-size: 10px;
  color: #8f8f94;
  font-family: 'Consolas', monospace;
}

.content-pane {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: #1b1b1d;
}

.sub-toolbar {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 7px 9px;
  background: #222225;
  border-bottom: 1px solid #303033;
  flex-shrink: 0;
}

.sub-chips {
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  padding-bottom: 2px;
}

.skin-tone-row {
  display: flex;
  align-items: center;
  gap: 4px;
}

.skin-btn {
  width: 26px;
  height: 24px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: #2a2a2d;
  font-size: 14px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
}

.skin-btn:hover {
  background: #353539;
}

.skin-btn.active {
  border-color: #4ec9b0;
  background: rgba(78, 201, 176, 0.2);
}

.unicode-toolbar {
  gap: 6px;
}

.block-select {
  width: 100%;
}

.range-jump {
  display: flex;
  align-items: center;
  gap: 6px;
}

.range-input {
  flex: 1;
  min-width: 0;
  height: 25px;
  padding: 0 8px;
  border: 1px solid #3e3e42;
  border-radius: 4px;
  background: #2f2f32;
  color: #e0e0e0;
  font-size: 11.5px;
  font-family: 'Consolas', monospace;
  outline: none;
}

.range-input:focus {
  border-color: #4ec9b0;
}

.custom-add-toolbar {
  flex-direction: row;
  align-items: center;
  gap: 6px;
}

.custom-char-input {
  flex: 1.3;
  min-width: 0;
  height: 26px;
  padding: 0 8px;
  border: 1px solid #3e3e42;
  border-radius: 4px;
  background: #2f2f32;
  color: #f0f0f0;
  font-size: 12px;
  outline: none;
}

.custom-name-input {
  flex: 0.9;
  min-width: 0;
  height: 26px;
  padding: 0 8px;
  border: 1px solid #3e3e42;
  border-radius: 4px;
  background: #2f2f32;
  color: #f0f0f0;
  font-size: 12px;
  outline: none;
}

.custom-char-input:focus,
.custom-name-input:focus {
  border-color: #4ec9b0;
}

.char-grid-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 9px 10px;
}

.grid-section + .grid-section {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid #2e2e31;
}

.grid-section-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
  font-size: 11.5px;
  color: #9a9aa0;
}

.section-hint {
  font-size: 11px;
  color: #77777e;
}

.text-link-btn {
  border: none;
  background: transparent;
  color: #7de6d2;
  font-size: 11.5px;
  cursor: pointer;
  padding: 0 2px;
}

.text-link-btn:hover {
  text-decoration: underline;
}

.char-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.char-tile {
  position: relative;
  width: 40px;
  height: 40px;
  padding: 0;
  border: 1px solid #2e2e32;
  border-radius: 5px;
  background: #252528;
  color: #f0f0f0;
  font-size: 19px;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: border-color 0.12s, background-color 0.12s, transform 0.08s;
  font-family: inherit;
}

.char-tile.wide {
  width: auto;
  min-width: 76px;
  max-width: 100%;
  height: 34px;
  padding: 0 10px;
  font-size: 13px;
}

.char-tile.whitespace {
  border-style: dashed;
  border-color: #46464d;
  background: #202024;
}

.char-tile:hover,
.char-tile:focus-visible {
  border-color: #4ec9b0;
  background: #2f3a38;
  outline: none;
}

.char-tile:active {
  transform: scale(0.94);
  background: rgba(78, 201, 176, 0.28);
}

.char-glyph {
  pointer-events: none;
}

.ws-badge {
  font-family: 'Segoe UI', Tahoma, sans-serif;
  font-size: 10px;
  color: #8ee6d5;
  letter-spacing: -0.2px;
  pointer-events: none;
}

.star-dot {
  position: absolute;
  top: 3px;
  right: 3px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #f0c050;
  pointer-events: none;
}

.grid-empty {
  padding: 36px 18px;
  text-align: center;
  color: #888;
  font-size: 12.5px;
  line-height: 1.6;
}

.grid-empty code {
  background: #2c2c30;
  color: #8ee6d5;
  padding: 1px 5px;
  border-radius: 3px;
  font-family: 'Consolas', monospace;
}

.load-more-row {
  display: flex;
  justify-content: center;
  padding-top: 10px;
}

.picker-footer {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  background: #252526;
  border-top: 1px solid #333;
  flex-shrink: 0;
  min-height: 58px;
  box-sizing: border-box;
}

.inspector-preview {
  width: 42px;
  height: 42px;
  flex-shrink: 0;
  border: 1px solid #3e3e42;
  border-radius: 6px;
  background: #1b1b1d;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  padding: 2px;
  box-sizing: border-box;
}

.inspector-glyph {
  font-size: 24px;
  line-height: 1;
  color: #fff;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ws-preview-box {
  font-family: 'Segoe UI', sans-serif;
  font-size: 11px;
  color: #8ee6d5;
  border: 1px dashed #4ec9b0;
  border-radius: 4px;
  padding: 3px 4px;
}

.inspector-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.inspector-name-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}

.inspector-name {
  font-size: 12.5px;
  font-weight: 600;
  color: #efefef;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inspector-uname {
  font-size: 10.5px;
  color: #8c8c92;
  font-family: 'Consolas', monospace;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex-shrink: 1;
}

.inspector-meta-row {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  flex-wrap: nowrap;
  overflow: hidden;
}

.meta-pill {
  font-size: 10.5px;
  font-family: 'Consolas', monospace;
  color: #bcbcc2;
  background: #1b1b1d;
  border: 1px solid #353539;
  border-radius: 3px;
  padding: 1px 5px;
  white-space: nowrap;
  flex-shrink: 0;
}

.meta-pill.warn {
  color: #f5c36a;
  border-color: rgba(245, 195, 106, 0.45);
}

.meta-tip {
  font-size: 11px;
  color: #8c9694;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.inspector-actions {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}

.feedback-badge {
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 4px;
  white-space: nowrap;
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.feedback-badge.success {
  background: rgba(76, 175, 80, 0.2);
  color: #8fe394;
  border: 1px solid rgba(76, 175, 80, 0.45);
}

.feedback-badge.info {
  background: rgba(78, 201, 176, 0.18);
  color: #8ee6d5;
  border: 1px solid rgba(78, 201, 176, 0.4);
}

.feedback-badge.warn {
  background: rgba(245, 180, 75, 0.18);
  color: #f5cb78;
  border: 1px solid rgba(245, 180, 75, 0.45);
}

.footer-icon-btn {
  width: 26px;
  height: 26px;
  border: 1px solid #444;
  border-radius: 4px;
  background: #323235;
  color: #bbb;
  font-size: 14px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
}

.footer-icon-btn:hover {
  background: #404044;
  color: #fff;
}

.footer-icon-btn.starred {
  color: #f0c050;
  border-color: rgba(240, 192, 80, 0.5);
  background: rgba(240, 192, 80, 0.12);
}
</style>
