<template>
  <Transition name="outline-slide">
    <aside
      v-if="visible"
      class="outline-drawer no-select"
      role="dialog"
      aria-label="工程大纲与搜索抽屉"
    >
      <header class="drawer-header">
        <div class="header-left">
          <span class="header-title">工程大纲</span>
          <kbd class="shortcut-badge">Ctrl+F</kbd>
          <span class="count-summary">
            显示 {{ filteredRows.length }} / {{ store.danmakus.length }} 条 · 已选 {{ store.selectedCount }} 条
          </span>
        </div>
        <div class="header-right">
          <button
            type="button"
            class="hdr-btn"
            :disabled="!canLocateSelected"
            title="滚动并定位到当前选中的第一条弹幕"
            @click="locateSelected"
          >
            定位选中项
          </button>
          <button
            type="button"
            class="hdr-btn"
            :disabled="filteredRows.length === 0"
            title="选中全部符合当前筛选条件的弹幕"
            @click="selectAllFiltered"
          >
            全选筛选结果
          </button>
          <button
            type="button"
            class="hdr-btn danger"
            :disabled="filteredRows.length === 0"
            title="删除全部符合当前筛选条件的弹幕"
            @click="deleteFiltered"
          >
            删除筛选结果
          </button>
          <button
            type="button"
            class="close-btn"
            title="关闭 (Esc)"
            aria-label="关闭工程大纲"
            @click="emit('update:visible', false)"
          >
            ✕
          </button>
        </div>
      </header>

      <!-- 搜索与筛选栏 -->
      <div class="filter-bar">
        <div class="search-box" :class="{ invalid: Boolean(regexError) }">
          <input
            ref="searchInputRef"
            v-model="searchQuery"
            type="text"
            class="search-input"
            placeholder="搜索文本、ID、字体、颜色、轨道名或编组..."
            aria-label="搜索弹幕"
          />
          <button
            v-if="searchQuery"
            type="button"
            class="search-clear"
            title="清空搜索"
            @click="searchQuery = ''"
          >
            ✕
          </button>
          <button
            type="button"
            class="regex-toggle"
            :class="{ active: useRegex }"
            title="切换正则表达式搜索"
            @click="useRegex = !useRegex"
          >
            .*
          </button>
        </div>

        <select v-model="layerFilter" class="filter-select" aria-label="按轨道筛选">
          <option value="all">全部轨道</option>
          <option
            v-for="opt in layerFilterOptions"
            :key="opt.layer"
            :value="String(opt.layer)"
          >
            {{ opt.label }}
          </option>
        </select>

        <select v-model="groupFilter" class="filter-select" aria-label="按编组筛选">
          <option value="all">全部编组</option>
          <option value="ungrouped">未编组</option>
          <option
            v-for="group in store.danmakuGroups"
            :key="group.id"
            :value="group.id"
          >
            ● {{ group.name }} ({{ group.danmakuIds.length }})
          </option>
        </select>

        <label class="visible-only-toggle" title="仅列出当前预览可见的轨道（受隐藏/独奏控制）">
          <input v-model="visibleOnly" type="checkbox" />
          <span>仅可见轨道</span>
        </label>
      </div>

      <div v-if="regexError" class="regex-error-bar">
        正则表达式无效：{{ regexError }}
      </div>

      <!-- 编组快捷管理条 -->
      <div v-if="store.danmakuGroups.length > 0 || store.selectedCount >= 2" class="groups-bar">
        <div class="groups-actions">
          <button
            type="button"
            class="group-action-btn primary"
            :disabled="store.selectedCount < 2"
            title="将当前选中的弹幕创建编组 (Ctrl+G)"
            @click="store.groupSelectedDanmakus()"
          >
            + 编组选中
          </button>
          <button
            type="button"
            class="group-action-btn"
            :disabled="!hasGroupedSelection"
            title="取消当前选中弹幕的编组 (Ctrl+Shift+G)"
            @click="store.ungroupSelectedDanmakus()"
          >
            取消编组
          </button>
        </div>

        <div class="group-chips have-scrollbar">
          <div
            v-for="group in store.danmakuGroups"
            :key="group.id"
            class="group-chip"
            :class="{ active: groupFilter === group.id }"
          >
            <button
              type="button"
              class="group-color-btn"
              :style="{ backgroundColor: group.color }"
              title="点击切换编组颜色"
              @click.stop="cycleGroupColor(group.id, group.color)"
            />
            <input
              v-if="editingGroupId === group.id"
              ref="groupRenameInputRef"
              v-model="editingGroupName"
              type="text"
              class="group-rename-input"
              @keydown.enter.prevent="commitGroupRename(group.id)"
              @keydown.escape.stop="cancelGroupRename"
              @blur="commitGroupRename(group.id)"
            />
            <button
              v-else
              type="button"
              class="group-chip-label"
              :title="`点击全选编组「${group.name}」(${group.danmakuIds.length} 条)；双击重命名`"
              @click="store.selectGroup(group.id, $event.ctrlKey || $event.metaKey)"
              @dblclick.stop="startGroupRename(group.id, group.name)"
            >
              {{ group.name }}
              <span class="group-count">{{ group.danmakuIds.length }}</span>
            </button>
            <button
              type="button"
              class="group-chip-icon"
              title="重命名编组"
              @click.stop="startGroupRename(group.id, group.name)"
            >
              ✎
            </button>
            <button
              type="button"
              class="group-chip-icon danger"
              title="解散编组"
              @click.stop="store.dissolveGroup(group.id)"
            >
              ×
            </button>
          </div>
        </div>
      </div>

      <!-- 表格区域（水平滚动同步表头与内容，垂直虚拟滚动） -->
      <div class="table-scroll-shell have-scrollbar">
        <div class="table-header">
          <button type="button" class="col col-id sortable" @click="toggleSort('id')">
            ID <span class="sort-arrow">{{ sortArrow('id') }}</span>
          </button>
          <button type="button" class="col col-layer sortable" @click="toggleSort('layer')">
            轨道 <span class="sort-arrow">{{ sortArrow('layer') }}</span>
          </button>
          <div class="col col-group">组</div>
          <button type="button" class="col col-start sortable" @click="toggleSort('startTime')">
            开始时间 <span class="sort-arrow">{{ sortArrow('startTime') }}</span>
          </button>
          <button type="button" class="col col-duration sortable" @click="toggleSort('duration')">
            时长 <span class="sort-arrow">{{ sortArrow('duration') }}</span>
          </button>
          <button type="button" class="col col-text sortable" @click="toggleSort('text')">
            文本内容 <span class="sort-arrow">{{ sortArrow('text') }}</span>
          </button>
          <button type="button" class="col col-size sortable" @click="toggleSort('size')">
            字号 <span class="sort-arrow">{{ sortArrow('size') }}</span>
          </button>
          <div class="col col-color">颜色</div>
          <div class="col col-coords">坐标 (S → E)</div>
        </div>

        <!-- 虚拟滚动表体 -->
        <div
          ref="tableBodyRef"
          class="table-body have-scrollbar"
          @scroll="onTableScroll"
        >
          <div v-if="filteredRows.length === 0" class="empty-state">
            {{ store.danmakus.length === 0 ? '当前工程暂无弹幕' : '没有符合筛选条件的弹幕' }}
          </div>
          <div
            v-else
            class="virtual-spacer"
            :style="{ height: `${totalHeight}px` }"
          >
            <div
              class="virtual-slice"
              :style="{ transform: `translateY(${offsetY}px)` }"
            >
              <div
                v-for="row in visibleRows"
                :key="row.d.id"
                class="table-row"
                :class="{
                  selected: selectedIdSet.has(row.d.id),
                  locked: row.isLocked,
                  hiddenTrack: !row.isVisible
                }"
                :style="{ height: `${ROW_HEIGHT}px` }"
                @click="onRowClick($event, row.d)"
              >
                <div class="col col-id mono" :title="row.d.id">{{ row.d.id }}</div>

                <div class="col col-layer" :title="row.trackTooltip">
                  <span
                    v-if="row.trackColor"
                    class="track-dot"
                    :style="{ backgroundColor: row.trackColor }"
                  />
                  <span class="layer-name">{{ row.trackLabel }}</span>
                  <span v-if="row.isLocked" class="mini-badge lock" title="轨道已锁定">锁</span>
                  <span v-if="!row.isVisible" class="mini-badge hide" title="轨道当前在预览中隐藏">隐</span>
                </div>

                <div class="col col-group">
                  <span
                    v-if="row.group"
                    class="group-dot"
                    :style="{ backgroundColor: row.group.color }"
                    :title="`编组：${row.group.name}`"
                  />
                  <span v-else class="muted">-</span>
                </div>

                <div class="col col-start mono" :title="`${row.d.startTime} ms`">
                  {{ formatTime(row.d.startTime) }}
                </div>

                <div class="col col-duration mono">
                  {{ row.d.animation?.duration ?? 0 }}ms
                </div>

                <div
                  class="col col-text"
                  :class="{ emptyText: !row.d.content?.text }"
                  :title="row.d.content?.text || '(空文本)'"
                >
                  {{ row.d.content?.text || '(空)' }}
                </div>

                <div class="col col-size mono">
                  {{ row.d.content?.size ?? 0 }}
                </div>

                <div class="col col-color mono" :title="row.d.content?.color">
                  <span
                    class="color-swatch"
                    :style="{ backgroundColor: row.d.content?.color || '#ffffff' }"
                  />
                  <span class="color-hex">{{ row.d.content?.color || '#ffffff' }}</span>
                </div>

                <div class="col col-coords mono" :title="row.coordsText">
                  {{ row.coordsText }}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </aside>
  </Transition>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue'
import type { DanmakuItem } from '@/core/danmaku/danmaku'
import { GROUP_COLOR_PALETTE, type DanmakuGroup } from '@/core/timeline/trackWorkflow'
import { useEditorStore } from '@/store/editor'
import { useNoticeStore } from '@/store/notice'
import { formatTime } from '@/utils/common/time'

type SortKey = 'id' | 'startTime' | 'layer' | 'duration' | 'size' | 'text'
type SortDir = 'asc' | 'desc'

interface OutlineRow {
  d: DanmakuItem
  trackLabel: string
  trackTooltip: string
  trackColor: string
  isLocked: boolean
  isVisible: boolean
  group: DanmakuGroup | null
  coordsText: string
}

const props = defineProps<{
  visible: boolean
}>()

const emit = defineEmits<{
  'update:visible': [value: boolean]
}>()

const ROW_HEIGHT = 32
const OVERSCAN = 8

const store = useEditorStore()
const notice = useNoticeStore()

const searchInputRef = ref<HTMLInputElement | null>(null)
const tableBodyRef = ref<HTMLElement | null>(null)
const groupRenameInputRef = ref<HTMLInputElement[] | HTMLInputElement | null>(null)

const searchQuery = ref('')
const useRegex = ref(false)
const layerFilter = ref<string>('all')
const groupFilter = ref<string>('all')
const visibleOnly = ref(false)
const sortKey = ref<SortKey>('startTime')
const sortDir = ref<SortDir>('asc')

const scrollTop = ref(0)
const viewportHeight = ref(360)
let bodyResizeObserver: ResizeObserver | null = null

const editingGroupId = ref<string | null>(null)
const editingGroupName = ref('')

const selectedIdSet = computed(() => new Set(store.selectedIds))

const hasGroupedSelection = computed(() => {
  const groupMap = store.danmakuGroupMap
  return store.selectedIds.some((id) => groupMap.has(id))
})

const compiledRegex = computed<{ regex: RegExp | null; error: string | null }>(() => {
  const q = searchQuery.value.trim()
  if (!useRegex.value || !q) return { regex: null, error: null }
  try {
    return { regex: new RegExp(q, 'i'), error: null }
  } catch (err) {
    return { regex: null, error: err instanceof Error ? err.message : '正则语法错误' }
  }
})

const regexError = computed(() => compiledRegex.value.error)

const layerFilterOptions = computed(() => {
  void store.danmakusRevision
  void store.trackSettingsRevision
  const usedLayers = new Set<number>()
  const rawList = toRaw(store.danmakus) as DanmakuItem[]
  for (let i = 0; i < rawList.length; i += 1) {
    const layer = Math.max(0, Math.trunc(Number(rawList[i]?.layer) || 0))
    usedLayers.add(layer)
  }
  for (const key of Object.keys(store.trackSettings)) {
    const layer = Number(key)
    if (Number.isInteger(layer) && layer >= 0) usedLayers.add(layer)
  }
  return Array.from(usedLayers)
    .sort((a, b) => a - b)
    .map((layer) => {
      const meta = store.trackSettings[layer]
      const custom = meta?.name?.trim()
      const flags: string[] = []
      if (meta?.locked) flags.push('锁')
      if (meta?.hidden) flags.push('隐')
      if (meta?.solo) flags.push('独')
      const flagStr = flags.length ? ` [${flags.join('/')}]` : ''
      return {
        layer,
        label: custom ? `L${layer + 1} · ${custom}${flagStr}` : `L${layer + 1}${flagStr}`
      }
    })
})

function compareIds(a: string, b: string): number {
  const numA = /^\d+$/.test(a) ? Number(a) : NaN
  const numB = /^\d+$/.test(b) ? Number(b) : NaN
  if (Number.isFinite(numA) && Number.isFinite(numB)) {
    return numA - numB
  }
  return a.localeCompare(b)
}

const filteredRows = computed<OutlineRow[]>(() => {
  void store.danmakusRevision
  void store.trackSettingsRevision
  void store.groupsRevision

  const rawList = toRaw(store.danmakus) as DanmakuItem[]
  const groupMap = store.danmakuGroupMap
  const trackSettings = store.trackSettings
  const query = searchQuery.value.trim()
  const lowerQuery = query.toLowerCase()
  const regexInfo = compiledRegex.value
  const targetLayer = layerFilter.value === 'all' ? null : Number(layerFilter.value)
  const targetGroup = groupFilter.value
  const onlyVis = visibleOnly.value

  if (useRegex.value && query && regexInfo.error) {
    return []
  }

  const rows: OutlineRow[] = []

  for (let i = 0; i < rawList.length; i += 1) {
    const d = rawList[i]
    if (!d) continue
    const layer = Math.max(0, Math.trunc(Number(d.layer) || 0))

    if (targetLayer !== null && layer !== targetLayer) continue

    const isVisible = store.isLayerVisible(layer)
    if (onlyVis && !isVisible) continue

    const group = groupMap.get(d.id) ?? null
    if (targetGroup === 'ungrouped') {
      if (group) continue
    } else if (targetGroup !== 'all') {
      if (!group || group.id !== targetGroup) continue
    }

    const meta = trackSettings[layer]
    const customName = meta?.name?.trim() || ''
    const trackLabel = customName || `L${layer + 1}`

    if (query) {
      const text = d.content?.text ?? ''
      const id = d.id ?? ''
      const font = d.content?.font ?? ''
      const color = d.content?.color ?? ''
      const groupName = group?.name ?? ''
      if (useRegex.value && regexInfo.regex) {
        const re = regexInfo.regex
        const matched =
          re.test(text) ||
          re.test(id) ||
          re.test(font) ||
          re.test(color) ||
          re.test(trackLabel) ||
          re.test(`L${layer + 1}`) ||
          (groupName ? re.test(groupName) : false)
        if (!matched) continue
      } else {
        const matched =
          text.toLowerCase().includes(lowerQuery) ||
          id.toLowerCase().includes(lowerQuery) ||
          font.toLowerCase().includes(lowerQuery) ||
          color.toLowerCase().includes(lowerQuery) ||
          trackLabel.toLowerCase().includes(lowerQuery) ||
          `l${layer + 1}`.includes(lowerQuery) ||
          (groupName ? groupName.toLowerCase().includes(lowerQuery) : false)
        if (!matched) continue
      }
    }

    const sx = Math.round(Number(d.transform?.start?.x) || 0)
    const sy = Math.round(Number(d.transform?.start?.y) || 0)
    const ex = Math.round(Number(d.transform?.end?.x) || 0)
    const ey = Math.round(Number(d.transform?.end?.y) || 0)

    rows.push({
      d,
      trackLabel,
      trackTooltip: customName ? `L${layer + 1} · ${customName}` : `L${layer + 1}`,
      trackColor: meta?.color || '',
      isLocked: meta?.locked === true,
      isVisible,
      group,
      coordsText: `(${sx},${sy}) → (${ex},${ey})`
    })
  }

  const key = sortKey.value
  const dir = sortDir.value === 'asc' ? 1 : -1

  rows.sort((a, b) => {
    let cmp = 0
    if (key === 'id') {
      cmp = compareIds(a.d.id, b.d.id)
    } else if (key === 'startTime') {
      cmp = (a.d.startTime || 0) - (b.d.startTime || 0)
      if (cmp === 0) cmp = (a.d.layer || 0) - (b.d.layer || 0)
    } else if (key === 'layer') {
      cmp = (a.d.layer || 0) - (b.d.layer || 0)
      if (cmp === 0) cmp = (a.d.startTime || 0) - (b.d.startTime || 0)
    } else if (key === 'duration') {
      cmp = (a.d.animation?.duration || 0) - (b.d.animation?.duration || 0)
    } else if (key === 'size') {
      cmp = (a.d.content?.size || 0) - (b.d.content?.size || 0)
    } else if (key === 'text') {
      cmp = (a.d.content?.text || '').localeCompare(b.d.content?.text || '', 'zh-Hans-CN')
    }
    if (cmp === 0) {
      cmp = compareIds(a.d.id, b.d.id)
    }
    return cmp * dir
  })

  return rows
})

const totalHeight = computed(() => filteredRows.value.length * ROW_HEIGHT)

const startIndex = computed(() => {
  return Math.max(0, Math.floor(scrollTop.value / ROW_HEIGHT) - OVERSCAN)
})

const endIndex = computed(() => {
  const visibleCount = Math.ceil(viewportHeight.value / ROW_HEIGHT) + OVERSCAN * 2
  return Math.min(filteredRows.value.length, startIndex.value + visibleCount)
})

const offsetY = computed(() => startIndex.value * ROW_HEIGHT)

const visibleRows = computed(() => {
  return filteredRows.value.slice(startIndex.value, endIndex.value)
})

const canLocateSelected = computed(() => {
  if (store.selectedIds.length === 0 || filteredRows.value.length === 0) return false
  const selectedSet = selectedIdSet.value
  return filteredRows.value.some((row) => selectedSet.has(row.d.id))
})

function toggleSort(key: SortKey) {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    sortKey.value = key
    sortDir.value = 'asc'
  }
}

function sortArrow(key: SortKey): string {
  if (sortKey.value !== key) return ''
  return sortDir.value === 'asc' ? '▲' : '▼'
}

function onTableScroll(event: Event) {
  const el = event.currentTarget as HTMLElement
  scrollTop.value = el.scrollTop
  viewportHeight.value = el.clientHeight
}

function onRowClick(event: MouseEvent, d: DanmakuItem) {
  const multi = event.ctrlKey || event.metaKey
  store.selectDanmaku(d.id, multi)
  if (!multi && Number.isFinite(d.startTime)) {
    store.setTime(Math.max(0, Math.round(d.startTime)))
  }
}

function locateSelected() {
  if (!tableBodyRef.value || store.selectedIds.length === 0) return
  const selectedSet = selectedIdSet.value
  const index = filteredRows.value.findIndex((row) => selectedSet.has(row.d.id))
  if (index < 0) {
    notice.log('当前选中的弹幕不在筛选结果中', 'warn')
    return
  }
  const targetTop = Math.max(0, index * ROW_HEIGHT - Math.floor(viewportHeight.value / 2) + ROW_HEIGHT)
  tableBodyRef.value.scrollTo({ top: targetTop, behavior: 'smooth' })
  scrollTop.value = targetTop
  const target = filteredRows.value[index].d
  if (Number.isFinite(target.startTime)) {
    store.setTime(Math.max(0, Math.round(target.startTime)))
  }
}

function selectAllFiltered() {
  if (filteredRows.value.length === 0) return
  store.selectedIds = filteredRows.value.map((row) => row.d.id)
  notice.log(`已选中筛选结果中的 ${filteredRows.value.length} 条弹幕`, 'info')
}

async function deleteFiltered() {
  const ids = filteredRows.value.map((row) => row.d.id)
  if (ids.length === 0) return
  const confirmed = await notice.confirm(
    `确定要删除当前筛选出的 ${ids.length} 条弹幕吗？（可通过 Ctrl+Z 撤销）`,
    '删除筛选结果'
  )
  if (!confirmed) return
  const ok = store.deleteDanmakusByIds(ids, `大纲批量删除 ${ids.length} 条弹幕`)
  if (ok) {
    notice.log(`已删除 ${ids.length} 条筛选弹幕`, 'success')
  }
}

function startGroupRename(groupId: string, currentName: string) {
  editingGroupId.value = groupId
  editingGroupName.value = currentName
  void nextTick(() => {
    const raw = groupRenameInputRef.value
    const el = Array.isArray(raw) ? raw[0] : raw
    el?.focus()
    el?.select()
  })
}

function commitGroupRename(groupId: string) {
  if (editingGroupId.value !== groupId) return
  const nextName = editingGroupName.value.trim()
  if (nextName) {
    store.renameGroup(groupId, nextName)
  }
  editingGroupId.value = null
}

function cancelGroupRename() {
  editingGroupId.value = null
}

function cycleGroupColor(groupId: string, currentColor: string) {
  const upper = currentColor.toUpperCase()
  const idx = GROUP_COLOR_PALETTE.findIndex((c) => c.toUpperCase() === upper)
  const nextColor = GROUP_COLOR_PALETTE[(idx + 1) % GROUP_COLOR_PALETTE.length]
  store.setGroupColor(groupId, nextColor)
}

function focusSearchInput() {
  void nextTick(() => {
    searchInputRef.value?.focus()
    searchInputRef.value?.select()
  })
}

defineExpose({ focusSearchInput })

watch(
  () => props.visible,
  (isVisible) => {
    if (isVisible) {
      focusSearchInput()
      void nextTick(() => {
        if (tableBodyRef.value) {
          viewportHeight.value = tableBodyRef.value.clientHeight || 360
        }
      })
    }
  }
)

watch(
  [searchQuery, useRegex, layerFilter, groupFilter, visibleOnly],
  () => {
    scrollTop.value = 0
    if (tableBodyRef.value) {
      tableBodyRef.value.scrollTop = 0
    }
  }
)

watch(
  () => store.danmakuGroups,
  (groups) => {
    if (groupFilter.value !== 'all' && groupFilter.value !== 'ungrouped') {
      if (!groups.some((g) => g.id === groupFilter.value)) {
        groupFilter.value = 'all'
      }
    }
  }
)

onMounted(() => {
  bodyResizeObserver = new ResizeObserver(() => {
    if (tableBodyRef.value) {
      viewportHeight.value = tableBodyRef.value.clientHeight || 360
    }
  })
  if (tableBodyRef.value) {
    bodyResizeObserver.observe(tableBodyRef.value)
  }
})

watch(
  tableBodyRef,
  (el, prev) => {
    if (prev) bodyResizeObserver?.unobserve(prev)
    if (el) {
      bodyResizeObserver?.observe(el)
      viewportHeight.value = el.clientHeight || 360
    }
  },
  { flush: 'post' }
)

onBeforeUnmount(() => {
  bodyResizeObserver?.disconnect()
  bodyResizeObserver = null
})
</script>

<style scoped>
.outline-drawer {
  position: fixed;
  top: 52px;
  right: 12px;
  bottom: 12px;
  width: min(940px, calc(100vw - 24px));
  background: #1e1e1e;
  border: 1px solid #3a3a3a;
  border-radius: 8px;
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.65);
  display: flex;
  flex-direction: column;
  z-index: 900;
  overflow: hidden;
  color: #e0e0e0;
}

.drawer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  background: #252525;
  border-bottom: 1px solid #333;
  flex-shrink: 0;
  flex-wrap: wrap;
}

.header-left,
.header-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.header-title {
  font-size: 14px;
  font-weight: 600;
  color: #f0f0f0;
}

.shortcut-badge {
  background: #333;
  border: 1px solid #484848;
  border-radius: 3px;
  padding: 1px 5px;
  font-size: 11px;
  font-family: 'Consolas', monospace;
  color: #64b5f6;
}

.count-summary {
  font-size: 12px;
  color: #9e9e9e;
}

.hdr-btn {
  padding: 4px 10px;
  font-size: 12px;
  border-radius: 4px;
  border: 1px solid #424242;
  background: #2c2c2c;
  color: #e0e0e0;
  cursor: pointer;
  transition: all 0.15s ease;
}

.hdr-btn:hover:not(:disabled) {
  background: #383838;
  border-color: #5d5d5d;
  color: #fff;
}

.hdr-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.hdr-btn.danger {
  background: #4e201b;
  border-color: #7d2e26;
  color: #ffc5c0;
}

.hdr-btn.danger:hover:not(:disabled) {
  background: #6c2821;
  border-color: #a1392f;
  color: #fff;
}

.close-btn {
  width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: #aaa;
  cursor: pointer;
  font-size: 14px;
}

.close-btn:hover {
  background: #333;
  color: #fff;
}

.filter-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background: #1b1b1b;
  border-bottom: 1px solid #2e2e2e;
  flex-shrink: 0;
  flex-wrap: wrap;
}

.search-box {
  flex: 1;
  min-width: 200px;
  display: flex;
  align-items: center;
  background: #2a2a2a;
  border: 1px solid #404040;
  border-radius: 4px;
  padding-right: 4px;
}

.search-box:focus-within {
  border-color: #64b5f6;
}

.search-box.invalid {
  border-color: #e57373;
}

.search-input {
  flex: 1;
  min-width: 0;
  background: transparent;
  border: none;
  color: #ececec;
  font-size: 12.5px;
  padding: 6px 8px;
  outline: none;
}

.search-clear {
  background: transparent;
  border: none;
  color: #888;
  cursor: pointer;
  padding: 2px 6px;
  font-size: 12px;
}

.search-clear:hover {
  color: #fff;
}

.regex-toggle {
  padding: 2px 6px;
  border-radius: 3px;
  border: 1px solid #444;
  background: #333;
  color: #aaa;
  font-family: 'Consolas', monospace;
  font-size: 11px;
  cursor: pointer;
}

.regex-toggle.active {
  background: #1e4b72;
  border-color: #64b5f6;
  color: #fff;
}

.filter-select {
  background: #2a2a2a;
  color: #e0e0e0;
  border: 1px solid #404040;
  border-radius: 4px;
  padding: 5px 8px;
  font-size: 12px;
  outline: none;
  max-width: 170px;
}

.filter-select:focus {
  border-color: #64b5f6;
}

.visible-only-toggle {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: #c8c8c8;
  cursor: pointer;
  white-space: nowrap;
}

.regex-error-bar {
  padding: 4px 12px;
  font-size: 12px;
  background: rgba(229, 115, 115, 0.16);
  color: #ef9a9a;
  border-bottom: 1px solid rgba(229, 115, 115, 0.3);
  flex-shrink: 0;
}

.groups-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  background: #202020;
  border-bottom: 1px solid #2f2f2f;
  flex-shrink: 0;
}

.groups-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.group-action-btn {
  padding: 3px 8px;
  font-size: 11.5px;
  border-radius: 3px;
  border: 1px solid #444;
  background: #2b2b2b;
  color: #d8d8d8;
  cursor: pointer;
}

.group-action-btn.primary {
  background: #245734;
  border-color: #4caf50;
  color: #fff;
}

.group-action-btn:hover:not(:disabled) {
  filter: brightness(1.15);
}

.group-action-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.group-chips {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  flex: 1;
  min-width: 0;
  padding-bottom: 2px;
}

.group-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  background: #2b2b2b;
  border: 1px solid #3f3f3f;
  border-radius: 12px;
  font-size: 11.5px;
  flex-shrink: 0;
}

.group-chip.active {
  border-color: #64b5f6;
  background: rgba(100, 181, 246, 0.14);
}

.group-color-btn {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.35);
  padding: 0;
  cursor: pointer;
  flex-shrink: 0;
}

.group-chip-label {
  background: transparent;
  border: none;
  color: #e0e0e0;
  font-size: 11.5px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 2px;
}

.group-chip-label:hover {
  color: #fff;
}

.group-count {
  color: #999;
  font-size: 10.5px;
  font-family: 'Consolas', monospace;
}

.group-rename-input {
  width: 84px;
  background: #1a1a1a;
  color: #fff;
  border: 1px solid #64b5f6;
  border-radius: 3px;
  padding: 1px 4px;
  font-size: 11.5px;
  outline: none;
}

.group-chip-icon {
  background: transparent;
  border: none;
  color: #888;
  cursor: pointer;
  padding: 0 2px;
  font-size: 11px;
  line-height: 1;
}

.group-chip-icon:hover {
  color: #fff;
}

.group-chip-icon.danger:hover {
  color: #ef9a9a;
}

.table-scroll-shell {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow-x: auto;
  overflow-y: hidden;
}

.table-header,
.table-row {
  display: grid;
  grid-template-columns: 58px 104px 32px 86px 68px minmax(140px, 1.5fr) 50px 88px 142px;
  align-items: center;
  gap: 6px;
  padding: 0 10px;
  box-sizing: border-box;
  min-width: 740px;
}

.table-header {
  height: 30px;
  background: #252525;
  border-bottom: 1px solid #353535;
  font-size: 11.5px;
  font-weight: 600;
  color: #aaa;
  flex-shrink: 0;
  padding-right: 18px;
}

.col {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  display: flex;
  align-items: center;
  gap: 4px;
}

.col.sortable {
  background: transparent;
  border: none;
  color: inherit;
  font: inherit;
  padding: 0;
  cursor: pointer;
  text-align: left;
}

.col.sortable:hover {
  color: #fff;
}

.sort-arrow {
  font-size: 10px;
  color: #64b5f6;
}

.table-body {
  flex: 1;
  min-height: 0;
  min-width: 740px;
  overflow-y: auto;
  overflow-x: hidden;
  position: relative;
}

.virtual-spacer {
  position: relative;
  width: 100%;
}

.virtual-slice {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
}

.table-row {
  border-bottom: 1px solid #282828;
  font-size: 12px;
  cursor: pointer;
  border-left: 3px solid transparent;
  transition: background 0.1s;
}

.table-row:hover {
  background: #2a2a2a;
}

.table-row.selected {
  background: rgba(100, 181, 246, 0.16);
  border-left-color: #64b5f6;
}

.table-row.locked {
  background-image: repeating-linear-gradient(
    -45deg,
    rgba(229, 115, 115, 0.05) 0 6px,
    transparent 6px 12px
  );
}

.table-row.hiddenTrack {
  opacity: 0.55;
}

.mono {
  font-family: 'Consolas', 'Courier New', monospace;
  font-size: 11.5px;
}

.track-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}

.layer-name {
  overflow: hidden;
  text-overflow: ellipsis;
}

.mini-badge {
  font-size: 9.5px;
  padding: 0 3px;
  border-radius: 2px;
  line-height: 1.4;
  flex-shrink: 0;
}

.mini-badge.lock {
  background: rgba(229, 115, 115, 0.25);
  color: #ef9a9a;
}

.mini-badge.hide {
  background: rgba(255, 183, 77, 0.22);
  color: #ffcc80;
}

.col-group {
  justify-content: center;
}

.group-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.35);
}

.muted {
  color: #555;
}

.emptyText {
  color: #666;
  font-style: italic;
}

.color-swatch {
  width: 12px;
  height: 12px;
  border-radius: 2px;
  border: 1px solid rgba(255, 255, 255, 0.25);
  flex-shrink: 0;
}

.color-hex {
  font-size: 11px;
  color: #bbb;
}

.empty-state {
  text-align: center;
  color: #777;
  padding: 48px 16px;
  font-size: 13px;
}

.outline-slide-enter-active,
.outline-slide-leave-active {
  transition: transform 0.18s ease, opacity 0.18s ease;
}

.outline-slide-enter-from,
.outline-slide-leave-to {
  transform: translateX(20px);
  opacity: 0;
}
</style>
