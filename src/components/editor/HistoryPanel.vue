<template>
  <Transition name="history-slide">
    <aside
      v-if="visible"
      class="history-panel no-select"
      role="dialog"
      aria-label="历史快照面板"
    >
      <header class="panel-header">
        <div class="header-left">
          <span class="header-title">历史快照</span>
          <kbd class="shortcut-badge">Ctrl+Shift+H</kbd>
        </div>
        <div class="header-right">
          <span class="slot-badge">
            {{ totalCount > 0 ? `#${currentIndex + 1} / ${totalCount}` : '0 / 0' }}
          </span>
          <button
            type="button"
            class="close-btn"
            title="关闭 (Esc)"
            aria-label="关闭历史快照面板"
            @click="emit('update:visible', false)"
          >
            ✕
          </button>
        </div>
      </header>

      <div class="panel-actions">
        <button
          type="button"
          class="action-btn"
          :disabled="!store.canUndo"
          title="撤销 (Ctrl+Z)"
          @click="handleUndo"
        >
          ↶ 撤销
        </button>
        <button
          type="button"
          class="action-btn"
          :disabled="!store.canRedo"
          title="重做 (Ctrl+Y)"
          @click="handleRedo"
        >
          ↷ 重做
        </button>
        <button
          type="button"
          class="action-btn order-btn"
          :title="newestFirst ? '当前：最新在前（点击切换为时间正序）' : '当前：时间正序（点击切换为最新在前）'"
          @click="newestFirst = !newestFirst"
        >
          {{ newestFirst ? '↓ 最新在前' : '↑ 时间正序' }}
        </button>
      </div>

      <div ref="listRef" class="snapshot-list have-scrollbar">
        <div v-if="displayedSnapshots.length === 0" class="empty-state">
          暂无历史快照记录
        </div>

        <button
          v-for="item in displayedSnapshots"
          :key="item.snapshotId"
          type="button"
          class="snapshot-item"
          :class="{
            current: item.isCurrent,
            future: item.index > currentIndex
          }"
          :data-snapshot-index="item.index"
          @click="handleJump(item.index)"
        >
          <div class="snapshot-top">
            <div class="snapshot-title-group">
              <span class="snapshot-index">#{{ item.index + 1 }}</span>
              <span class="snapshot-desc" :title="item.description || '编辑操作'">
                {{ item.description || (item.index === 0 ? '编辑器初始状态' : '编辑操作') }}
              </span>
            </div>
            <span v-if="item.isCurrent" class="state-pill current-pill">当前</span>
            <span v-else-if="item.index > currentIndex" class="state-pill future-pill">重做栈</span>
          </div>

          <div class="snapshot-meta">
            <div class="delta-badges">
              <span
                v-if="item.addedCount === 0 && item.modifiedCount === 0 && item.deletedCount === 0"
                class="delta-badge base"
              >
                初始基线
              </span>
              <span v-if="item.addedCount > 0" class="delta-badge added">
                +{{ item.addedCount }} 新增
              </span>
              <span v-if="item.modifiedCount > 0" class="delta-badge modified">
                ~{{ item.modifiedCount }} 修改
              </span>
              <span v-if="item.deletedCount > 0" class="delta-badge deleted">
                -{{ item.deletedCount }} 删除
              </span>
            </div>

            <span class="snapshot-time" :title="formatClockTime(item.createdAt)">
              {{ formatRelativeTime(item.createdAt, nowTick) }} · {{ formatClockTime(item.createdAt) }}
            </span>
          </div>
        </button>
      </div>
    </aside>
  </Transition>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useEditorStore } from '@/store/editor'

const props = defineProps<{
  visible: boolean
}>()

const emit = defineEmits<{
  'update:visible': [value: boolean]
}>()

const store = useEditorStore()
const listRef = ref<HTMLElement | null>(null)
const newestFirst = ref(false)
const nowTick = ref(Date.now())
let tickTimer: ReturnType<typeof setInterval> | null = null

const currentIndex = computed(() => store.historyCurrentIndex)
const totalCount = computed(() => store.historySnapshotsMeta.length)

const displayedSnapshots = computed(() => {
  const list = store.historySnapshotsMeta
  return newestFirst.value ? [...list].reverse() : list
})

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function formatClockTime(ts: number): string {
  const date = new Date(ts)
  if (Number.isNaN(date.getTime())) return '--:--:--'
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
}

function formatRelativeTime(ts: number, now: number): string {
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000))
  if (diffSec < 5) return '刚刚'
  if (diffSec < 60) return `${diffSec}秒前`
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}分钟前`
  const diffHour = Math.floor(diffMin / 60)
  if (diffHour < 24) return `${diffHour}小时前`
  return `${Math.floor(diffHour / 24)}天前`
}

function scrollCurrentIntoView() {
  void nextTick(() => {
    const container = listRef.value
    if (!container) return
    const activeEl = container.querySelector('.snapshot-item.current') as HTMLElement | null
    activeEl?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  })
}

function handleUndo() {
  store.undo()
  window.dispatchEvent(new CustomEvent('danmaku-update-buffer', { detail: { time: store.currentTime } }))
}

function handleRedo() {
  store.redo()
  window.dispatchEvent(new CustomEvent('danmaku-update-buffer', { detail: { time: store.currentTime } }))
}

function handleJump(targetIndex: number) {
  if (targetIndex === currentIndex.value) return
  store.jumpToHistoryIndex(targetIndex)
}

watch(
  () => props.visible,
  (isVisible) => {
    if (isVisible) {
      store.syncHistoryState()
      nowTick.value = Date.now()
      scrollCurrentIntoView()
      if (!tickTimer) {
        tickTimer = setInterval(() => {
          nowTick.value = Date.now()
        }, 10000)
      }
    } else if (tickTimer) {
      clearInterval(tickTimer)
      tickTimer = null
    }
  },
  { immediate: true }
)

watch(
  () => [store.historyCurrentIndex, store.historySnapshotsMeta.length],
  () => {
    if (props.visible) {
      scrollCurrentIntoView()
    }
  }
)

onMounted(() => {
  store.initHistorySync()
})

onBeforeUnmount(() => {
  if (tickTimer) {
    clearInterval(tickTimer)
    tickTimer = null
  }
})
</script>

<style scoped>
.history-panel {
  position: fixed;
  top: 52px;
  right: 12px;
  bottom: 12px;
  width: 376px;
  max-width: calc(100vw - 24px);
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

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  background: #252525;
  border-bottom: 1px solid #333;
  flex-shrink: 0;
}

.header-left,
.header-right {
  display: flex;
  align-items: center;
  gap: 8px;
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

.slot-badge {
  font-size: 12px;
  color: #aaa;
  font-family: 'Consolas', monospace;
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

.panel-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  background: #1b1b1b;
  border-bottom: 1px solid #2e2e2e;
  flex-shrink: 0;
}

.action-btn {
  padding: 5px 10px;
  border-radius: 4px;
  border: 1px solid #3e3e3e;
  background: #282828;
  color: #ddd;
  font-size: 12px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.action-btn:hover:not(:disabled) {
  background: #343434;
  border-color: #555;
  color: #fff;
}

.action-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.order-btn {
  margin-left: auto;
  color: #b0b0b0;
}

.snapshot-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.empty-state {
  text-align: center;
  color: #777;
  padding: 40px 16px;
  font-size: 13px;
}

.snapshot-item {
  width: 100%;
  text-align: left;
  background: #242424;
  border: 1px solid #333;
  border-left: 3px solid transparent;
  border-radius: 5px;
  padding: 8px 10px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 6px;
  transition: background 0.15s, border-color 0.15s, opacity 0.15s;
  color: inherit;
}

.snapshot-item:hover {
  background: #2d2d2d;
  border-color: #4a4a4a;
}

.snapshot-item.current {
  background: rgba(76, 175, 80, 0.14);
  border-color: rgba(76, 175, 80, 0.5);
  border-left-color: #4caf50;
}

.snapshot-item.future {
  opacity: 0.58;
}

.snapshot-item.future:hover {
  opacity: 0.9;
}

.snapshot-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.snapshot-title-group {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 1;
}

.snapshot-index {
  font-size: 11px;
  font-family: 'Consolas', monospace;
  color: #64b5f6;
  background: rgba(100, 181, 246, 0.12);
  padding: 1px 5px;
  border-radius: 3px;
  flex-shrink: 0;
}

.snapshot-desc {
  font-size: 13px;
  color: #ececec;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.state-pill {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 10px;
  flex-shrink: 0;
  font-weight: 600;
}

.current-pill {
  background: #4caf50;
  color: #fff;
}

.future-pill {
  background: #383838;
  color: #aaa;
}

.snapshot-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.delta-badges {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.delta-badge {
  font-size: 11px;
  padding: 1px 5px;
  border-radius: 3px;
  font-family: 'Consolas', monospace;
}

.delta-badge.base {
  background: rgba(160, 160, 160, 0.16);
  color: #b0b0b0;
}

.delta-badge.added {
  background: rgba(76, 175, 80, 0.2);
  color: #81c784;
}

.delta-badge.modified {
  background: rgba(100, 181, 246, 0.2);
  color: #64b5f6;
}

.delta-badge.deleted {
  background: rgba(229, 115, 115, 0.2);
  color: #ef9a9a;
}

.snapshot-time {
  font-size: 11px;
  color: #888;
  font-family: 'Consolas', monospace;
  white-space: nowrap;
}

.history-slide-enter-active,
.history-slide-leave-active {
  transition: transform 0.18s ease, opacity 0.18s ease;
}

.history-slide-enter-from,
.history-slide-leave-to {
  transform: translateX(18px);
  opacity: 0;
}
</style>
