<template>
  <div class="timeline-shell">
    <!-- 左侧可折叠轨道头面板 -->
    <div
      class="track-header-rail no-select"
      :class="{ collapsed: trackRailCollapsed }"
      @mousedown.stop
      @wheel.prevent="onTrackRailWheel"
    >
      <div class="track-rail-top">
        <button
          type="button"
          class="rail-icon-btn rail-collapse-btn"
          :title="trackRailCollapsed ? '展开轨道管理栏' : '折叠轨道管理栏'"
          @click="trackRailCollapsed = !trackRailCollapsed"
        >
          {{ trackRailCollapsed ? '»' : '«' }}
        </button>

        <template v-if="!trackRailCollapsed">
          <span class="rail-title">轨道</span>
          <div class="rail-global-actions">
            <button
              type="button"
              class="rail-reset-btn hide"
              :class="{ active: store.hasAnyHiddenTrack }"
              :disabled="!store.hasAnyHiddenTrack"
              title="取消全部隐藏"
              aria-label="取消全部隐藏"
              @click="store.clearAllTrackHides()"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20C6.5 20 2.73 16.11 1 12c.74-1.75 1.94-3.36 3.5-4.64" />
                <path d="M9.9 4.24A10.8 10.8 0 0 1 12 4c5.5 0 9.27 3.89 11 8a17.6 17.6 0 0 1-2.16 3.19" />
                <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                <line x1="2" y1="2" x2="22" y2="22" />
              </svg>
            </button>
            <button
              type="button"
              class="rail-reset-btn solo"
              :class="{ active: store.hasAnySoloTrack }"
              :disabled="!store.hasAnySoloTrack"
              title="取消全部独奏"
              aria-label="取消全部独奏"
              @click="store.clearAllTrackSolos()"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
                <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z" />
                <path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
              </svg>
            </button>
            <button
              type="button"
              class="rail-reset-btn lock"
              :class="{ active: store.hasAnyLockedTrack }"
              :disabled="!store.hasAnyLockedTrack"
              title="取消全部锁定"
              aria-label="取消全部锁定"
              @click="store.clearAllTrackLocks()"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="4" y="11" width="16" height="10" rx="2" />
                <path d="M8 11V7a4 4 0 0 1 8 0v4" />
              </svg>
            </button>
          </div>
        </template>
      </div>

      <div class="track-rail-body">
        <div
          v-for="layer in visibleLayers"
          :key="layer"
          class="track-header-row"
          :class="{
            locked: isLayerLockedState(layer - 1),
            hiddenTrack: !isLayerVisibleState(layer - 1),
            solo: Boolean(store.trackSettings[layer - 1]?.solo)
          }"
          :style="{
            top: (layer - 1) * rowHeight - tracksScrollTop + 'px',
            height: rowHeight + 'px',
            borderLeftColor: store.trackSettings[layer - 1]?.color || 'transparent'
          }"
        >
          <template v-if="trackRailCollapsed">
            <div
              class="collapsed-track-cell"
              :title="getTrackHeaderTooltip(layer - 1)"
              @click="trackRailCollapsed = false"
            >
              <span class="collapsed-track-idx">L{{ layer }}</span>
              <span class="collapsed-status-dots">
                <i v-if="store.trackSettings[layer - 1]?.hidden" class="dot hide" />
                <i v-if="store.trackSettings[layer - 1]?.solo" class="dot solo" />
                <i v-if="store.trackSettings[layer - 1]?.locked" class="dot lock" />
              </span>
            </div>
          </template>

          <template v-else>
            <button
              type="button"
              class="track-color-dot"
              :style="{ backgroundColor: store.trackSettings[layer - 1]?.color || '#555' }"
              title="设置轨道标记颜色"
              @click.stop="toggleTrackColorPicker($event, layer - 1)"
            />

            <input
              v-if="renamingTrackLayer === layer - 1"
              ref="trackRenameInputRef"
              v-model="renamingTrackValue"
              type="text"
              class="track-rename-input"
              placeholder="轨道名称"
              @keydown.enter.prevent="commitTrackRename(layer - 1)"
              @keydown.escape.stop="cancelTrackRename"
              @blur="commitTrackRename(layer - 1)"
              @mousedown.stop
            />
            <span
              v-else
              class="track-name-label"
              :title="`${getTrackHeaderTooltip(layer - 1)}（双击重命名）`"
              @dblclick.stop="startTrackRename(layer - 1)"
            >
              {{ getTrackLabel(layer - 1) }}
            </span>

            <div class="track-row-controls">
              <button
                type="button"
                class="track-ctrl-btn hide"
                :class="{ active: Boolean(store.trackSettings[layer - 1]?.hidden) }"
                :title="store.trackSettings[layer - 1]?.hidden ? '取消隐藏此轨道' : '隐藏此轨道（仅预览生效，不影响 XML 导出）'"
                :aria-label="store.trackSettings[layer - 1]?.hidden ? '取消隐藏轨道' : '隐藏轨道'"
                @click.stop="store.toggleTrackHide(layer - 1)"
              >
                <svg v-if="store.trackSettings[layer - 1]?.hidden" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20C6.5 20 2.73 16.11 1 12c.74-1.75 1.94-3.36 3.5-4.64" />
                  <path d="M9.9 4.24A10.8 10.8 0 0 1 12 4c5.5 0 9.27 3.89 11 8a17.6 17.6 0 0 1-2.16 3.19" />
                  <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                  <line x1="2" y1="2" x2="22" y2="22" />
                </svg>
                <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </button>
              <button
                type="button"
                class="track-ctrl-btn solo"
                :class="{ active: Boolean(store.trackSettings[layer - 1]?.solo) }"
                :title="store.trackSettings[layer - 1]?.solo ? '取消独奏此轨道' : '独奏此轨道（仅预览生效）'"
                :aria-label="store.trackSettings[layer - 1]?.solo ? '取消独奏轨道' : '独奏轨道'"
                @click.stop="store.toggleTrackSolo(layer - 1)"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
                  <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z" />
                  <path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
                </svg>
              </button>
              <button
                type="button"
                class="track-ctrl-btn lock"
                :class="{ active: Boolean(store.trackSettings[layer - 1]?.locked) }"
                :title="store.trackSettings[layer - 1]?.locked ? '解锁此轨道' : '锁定此轨道（禁止拖动、缩放、编辑或删除）'"
                :aria-label="store.trackSettings[layer - 1]?.locked ? '解锁轨道' : '锁定轨道'"
                @click.stop="store.toggleTrackLock(layer - 1)"
              >
                <svg v-if="store.trackSettings[layer - 1]?.locked" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="4" y="11" width="16" height="10" rx="2" />
                  <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                </svg>
                <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="4" y="11" width="16" height="10" rx="2" />
                  <path d="M8 11V7a4 4 0 0 1 7.6-1.7" />
                </svg>
              </button>
            </div>
          </template>
        </div>
      </div>
    </div>

    <!-- 轨道颜色快捷拾色弹层 -->
    <div
      v-if="colorPickerLayer !== null"
      class="track-color-popover no-select"
      :style="{ top: colorPickerPos.top + 'px', left: colorPickerPos.left + 'px' }"
      @mousedown.stop
      @click.stop
    >
      <div class="palette-swatches">
        <button
          v-for="hex in TRACK_COLOR_PALETTE"
          :key="hex"
          type="button"
          class="palette-swatch"
          :class="{ active: store.trackSettings[colorPickerLayer]?.color?.toUpperCase() === hex.toUpperCase() }"
          :style="{ backgroundColor: hex }"
          :title="hex"
          @click="selectTrackColor(colorPickerLayer, hex)"
        />
      </div>
      <div class="palette-custom-row">
        <input
          type="color"
          class="palette-custom-picker"
          :value="getTrackCustomColorValue(colorPickerLayer)"
          title="自定义轨道颜色"
          @input="onCustomTrackColorInput(colorPickerLayer, $event)"
        />
        <input
          type="text"
          class="palette-hex-input"
          :value="store.trackSettings[colorPickerLayer]?.color || ''"
          placeholder="#64B5F6"
          maxlength="9"
          @change="onCustomTrackColorHexChange(colorPickerLayer, $event)"
          @keydown.enter.prevent="onCustomTrackColorHexChange(colorPickerLayer, $event)"
        />
      </div>
      <button
        type="button"
        class="palette-clear-btn"
        title="清除轨道颜色"
        @click="selectTrackColor(colorPickerLayer, '')"
      >
        清除
      </button>
    </div>

    <!-- 右侧时间轴视口 -->
    <div
      class="timeline"
      ref="timelineRef"
      @mousedown="onMouseDown"
    >
      <!-- 刻度 -->
      <div class="ruler">
        <!-- A-B 循环高亮区域 -->
        <div
          v-if="loopGeometry && loopGeometry.visible"
          class="loop-region"
          :class="{ active: store.timelineLoop.enabled }"
          :style="{ left: loopGeometry.clampedLeft + 'px', width: loopGeometry.clampedWidth + 'px' }"
          :title="`A-B 循环区间: ${formatTimelineMs(store.timelineLoop.startMs)} - ${formatTimelineMs(store.timelineLoop.endMs)}（双击切换启用）`"
          @dblclick.stop="store.toggleTimelineLoop()"
        />
        <div
          v-if="loopGeometry && loopGeometry.showStartHandle"
          class="loop-handle loop-handle-a"
          :class="{ active: store.timelineLoop.enabled }"
          :style="{ left: loopGeometry.startX + 'px' }"
          :title="`循环起点 A: ${formatTimelineMs(store.timelineLoop.startMs)}（拖动调整）`"
          @mousedown.stop="onLoopHandleMouseDown($event, 'start')"
        >
          <span class="loop-handle-tag">A</span>
        </div>
        <div
          v-if="loopGeometry && loopGeometry.showEndHandle"
          class="loop-handle loop-handle-b"
          :class="{ active: store.timelineLoop.enabled }"
          :style="{ left: loopGeometry.endX + 'px' }"
          :title="`循环终点 B: ${formatTimelineMs(store.timelineLoop.endMs)}（拖动调整）`"
          @mousedown.stop="onLoopHandleMouseDown($event, 'end')"
        >
          <span class="loop-handle-tag">B</span>
        </div>

        <!-- BPM 节拍标尺小节号 -->
        <template v-if="store.timelineBpm.enabled && visibleBarLabels.length > 0">
          <span
            v-for="line in visibleBarLabels"
            :key="`bar-lbl-${line.segmentIndex ?? 0}-${line.barIndex}-${line.timeMs}`"
            class="bpm-bar-label"
            :style="{ left: (line.timeMs - offset) * scale + 3 + 'px' }"
          >
            {{ line.barIndex }}
          </span>
        </template>

        <!-- BPM 变速段旗标 -->
        <template v-if="store.timelineBpm.enabled && visibleBpmSegmentFlags.length > 0">
          <button
            v-for="seg in visibleBpmSegmentFlags"
            :key="`bpm-seg-${seg.id}`"
            type="button"
            class="bpm-segment-flag"
            :style="{ left: (seg.timeMs - offset) * scale + 'px' }"
            :title="`变速段 #${seg.index + 1}${seg.label ? `「${seg.label}」` : ''} · ${seg.bpm} BPM · ${seg.beatsPerBar}/4 (${formatTimelineMs(seg.timeMs)}) — 单击跳转，双击编辑`"
            @mousedown.stop
            @click.stop="store.setTime(seg.timeMs)"
            @dblclick.stop="store.openSettingsPanel('timeline')"
          >
            ♩{{ seg.bpm }}{{ seg.beatsPerBar !== 4 ? ` ${seg.beatsPerBar}/4` : '' }}{{ seg.label ? ` ${seg.label}` : '' }}
          </button>
        </template>

        <div
          v-for="tick in ticks"
          :key="tick.time"
          class="tick"
          :class="{ 'major': tick.isMajor }"
          :style="{ left: tick.x + 'px' }"
        >
          <span v-if="tick.isMajor" class="tick-label">
            {{ tick.label }}
          </span>
        </div>

        <!-- 时间轴标记旗标 -->
        <div
          v-for="marker in visibleMarkers"
          :key="marker.id"
          class="marker-flag"
          :class="{ editing: editingMarkerId === marker.id }"
          :style="{ left: (marker.time - offset) * scale + 'px', '--marker-color': marker.color }"
          :title="`${marker.label || '未命名标记'} (${formatTimelineMs(marker.time)} / ${marker.time}ms) — 点击编辑，拖动调整时间`"
          @mousedown.stop="onMarkerMouseDown($event, marker)"
          @contextmenu.prevent.stop="openMarkerPopover(marker, true)"
        >
          <span class="marker-pin" />
          <span v-if="marker.label" class="marker-label">{{ marker.label }}</span>
        </div>
      </div>

      <!-- 播放头 -->
      <div
        ref="playheadRef"
        class="playhead"
      ></div>

      <!-- 吸附参考线 -->
      <div
        v-if="snappedGuideTime !== null && (dragMode !== null || draggingMarkerId !== null || draggingLoopHandle !== null)"
        class="snap-guide"
        :class="snappedGuideSource ? `snap-source-${snappedGuideSource}` : ''"
        :style="{ left: (snappedGuideTime - offset) * scale + 'px' }"
      ></div>

      <SpectrogramLayer
        :scale="scale"
        :offset="offset"
        :container-width="containerWidth"
      />

      <WaveformLayer
        :scale="scale"
        :offset="offset"
        :container-width="containerWidth"
      />

      <!-- BPM 节拍网格覆盖层 -->
      <div v-if="store.timelineBpm.enabled" class="beat-grid-layer" aria-hidden="true">
        <div
          v-for="line in visibleBeatGridLines"
          :key="`beat-${line.segmentIndex ?? 0}-${line.kind}-${line.timeMs}`"
          class="beat-grid-line"
          :class="[`beat-${line.kind}`, { 'beat-segment-start': line.isSegmentStart && (line.segmentIndex ?? 0) > 0 }]"
          :style="{ left: (line.timeMs - offset) * scale + 'px' }"
        />
      </div>

      <!-- A-B 循环轨道区间高亮 -->
      <div
        v-if="store.timelineLoop.enabled && loopGeometry && loopGeometry.visible"
        class="loop-track-overlay"
        :style="{ left: loopGeometry.clampedLeft + 'px', width: loopGeometry.clampedWidth + 'px' }"
        aria-hidden="true"
      />

      <!-- 标记垂直辅助线 -->
      <div v-if="visibleMarkers.length > 0" class="marker-guide-layer" aria-hidden="true">
        <div
          v-for="marker in visibleMarkers"
          :key="`guide-${marker.id}`"
          class="marker-guide-line"
          :style="{ left: (marker.time - offset) * scale + 'px', borderLeftColor: marker.color }"
        />
      </div>

      <!-- 标记快速编辑弹窗（Teleport 到 body，避免时间轴高度较小时被裁剪） -->
      <Teleport to="body">
        <div
          v-if="editingMarker"
          class="marker-popover"
          :style="markerPopoverStyle"
          @mousedown.stop
          @click.stop
          @keydown.esc.stop.prevent="closeMarkerPopover"
        >
          <div class="marker-popover-header">
            <span>编辑标记</span>
            <button type="button" class="marker-popover-close" title="关闭" @click="closeMarkerPopover">×</button>
          </div>
          <div class="marker-popover-row">
            <label>标签</label>
            <input
              ref="markerLabelInputRef"
              v-model="markerLabelInput"
              type="text"
              class="marker-popover-input"
              placeholder="输入标记名称"
              maxlength="120"
              @input="commitMarkerLabel"
              @keydown.enter.prevent="closeMarkerPopover"
            />
          </div>
          <div class="marker-popover-row">
            <label>时间(ms)</label>
            <input
              v-model="markerTimeInput"
              type="number"
              min="0"
              step="1"
              class="marker-popover-input"
              @change="commitMarkerTime"
              @keydown.enter.prevent="commitMarkerTime(); closeMarkerPopover()"
            />
          </div>
          <div class="marker-popover-row">
            <label>颜色</label>
            <div class="marker-color-presets">
              <button
                v-for="preset in MARKER_COLOR_PRESETS"
                :key="preset"
                type="button"
                class="marker-color-dot"
                :class="{ active: markerColorInput.toUpperCase() === preset }"
                :style="{ backgroundColor: preset }"
                :title="preset"
                @click="selectMarkerColor(preset)"
              />
              <input
                type="color"
                class="marker-color-custom"
                :value="markerColorInput"
                title="自定义标记颜色"
                @input="onCustomMarkerColorInput"
              />
            </div>
          </div>
          <div class="marker-popover-actions">
            <button type="button" class="marker-btn" @click="jumpToEditingMarker">跳转</button>
            <button type="button" class="marker-btn marker-btn-danger" @click="deleteEditingMarker">删除</button>
            <button type="button" class="marker-btn marker-btn-primary" @click="closeMarkerPopover">完成</button>
          </div>
        </div>
      </Teleport>

      <!-- 弹幕块 -->
      <div
      class="tracks have-scrollbar"
      ref="tracksRef"
      @scroll="onTracksScroll"
      :style="{ opacity: tracksOpacity, display: tracksHidden ? 'none' : 'block' }">
        <!-- 轨道行背景（锁定/隐藏状态指示） -->
        <div
          v-for="layer in visibleLayers"
          :key="`bg-${layer}`"
          class="track-row-bg"
          :class="{
            locked: isLayerLockedState(layer - 1),
            hiddenTrack: !isLayerVisibleState(layer - 1)
          }"
          :style="{ top: (layer - 1) * rowHeight + 'px', height: rowHeight + 'px' }"
        />

        <div
          v-for="layer in visibleLayers"
          :key="layer"
          class="track-row"
          :style="{ top: (layer - 1) * rowHeight + 'px' }"
        >
          <div
            v-for="item in (visibleBlockItemsByLayer[layer - 1] || [])"
            :key="item.d.id"
            class="block"
            :class="{
              selected: item.selected,
              locked: item.locked,
              hiddenTrack: item.hiddenTrack,
              grouped: Boolean(item.groupColor)
            }"
            :style="item.blockStyle"
            :title="item.blockTooltip"
            @mousedown.stop="onBlockMouseDown($event, item.d)"
            @click.stop="onSelect($event, item.d)"
            @mouseenter="onBlockMouseEnter(item.d.id)"
            @mouseleave="onBlockMouseLeave"
          >
            <!-- 编组颜色标识条 -->
            <span
              v-if="item.groupColor"
              class="block-group-bar"
              :style="{ backgroundColor: item.groupColor }"
            />

            <!-- 宽度过小时隐藏文字 -->
            <span
              v-if="item.showText"
              class="block-text"
              :style="item.textStyle"
            >
              {{ item.d.content.text }}
            </span>

            <!-- 手柄只在悬停且轨道未锁定时渲染 -->
            <template v-if="hoveredBlockId === item.d.id && !item.locked">
              <div class="handle left" @mousedown.stop="onResizeStart($event, item.d, 'left')" />
              <div class="handle right" @mousedown.stop="onResizeStart($event, item.d, 'right')" />
            </template>
          </div>
        </div>

        <!-- 用于显示滚动条的占位符 -->
        <div class="scrollbar-spacer" :style="{ height: scrollbarSpacerHeight + 'px' }"></div>
        
        <!-- 框选矩形 -->
        <div
          v-if="selectionBoxStyle"
          class="selection-box"
          :style="selectionBoxStyle"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, nextTick, onMounted, onUnmounted, watch, toRaw } from 'vue'
import { subscribePlaybackTick, useEditorStore } from '@/store/editor'
import { useNoticeStore } from '@/store/notice'
import { historyManager } from '@/core/editor/history'
import {
  formatLockedTracksSummary,
  getLockedDanmakusFromIds,
  TRACK_COLOR_PALETTE
} from '@/core/timeline/trackWorkflow'
import {
  resolveTimelineDragPreviewGeometry,
  type TimelineDragMode,
  type TimelineDragPreview,
  type TimelineDragPreviewItem
} from '@/core/timeline/timelineDragPreview'
import { normalizeColor } from '@/utils/common/validation'
import { blendColor } from '@/utils/creation/parser'
import { formatTime as formatTimelineMs } from '@/utils/common/time'
import {
  MARKER_COLOR_PRESETS,
  MARKER_NEAR_TOLERANCE_MS,
  MIN_LOOP_SPAN_MS,
  findMarkerNearTime,
  findNearestCombinedSnapTarget,
  generateVisibleBeatGridLines,
  type SnapTargetSource,
  type TimelineMarker
} from '@/core/timeline/timelineRhythm'
import { useHelpStore } from '@/store/help'
import SpectrogramLayer from './SpectrogramLayer.vue'
import WaveformLayer from './WaveformLayer.vue'

const store = useEditorStore()
const notice = useNoticeStore()
const help = useHelpStore()
const timelineRef = ref<HTMLElement | null>(null)
const tracksRef = ref<HTMLElement | null>(null)
const playheadRef = ref<HTMLElement | null>(null)
let lastPlayheadX = Number.NaN
let unsubscribePlaybackTick: (() => void) | null = null

const MIN_SCALE = 0.01
const MAX_SCALE = 3

function sanitizeScale(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0.1
  }
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, value))
}

function sanitizeOffset(value: number): number {
  if (!Number.isFinite(value)) {
    return 0
  }
  return Math.max(0, value)
}

// tracks样式控制
const tracksOpacityLevels = [0.7, 0.8, 0.9, 1]
const tracksOpacityIndex = ref(3)
const tracksOpacity = computed(() => tracksOpacityLevels[tracksOpacityIndex.value])
const tracksHidden = ref(false)
const useOriginalColorWhenSelect = ref(false)

// 轨道头侧栏状态
const trackRailCollapsed = ref(false)
const renamingTrackLayer = ref<number | null>(null)
const renamingTrackValue = ref('')
const trackRenameInputRef = ref<HTMLInputElement[] | HTMLInputElement | null>(null)
const colorPickerLayer = ref<number | null>(null)
const colorPickerPos = ref({ top: 0, left: 0 })

function isLayerLockedState(layer: number): boolean {
  void store.trackSettingsRevision
  return store.isLayerLocked(layer)
}

function isLayerVisibleState(layer: number): boolean {
  void store.trackSettingsRevision
  return store.isLayerVisible(layer)
}

function getTrackLabel(layer: number): string {
  void store.trackSettingsRevision
  return store.getTrackDisplayName(layer)
}

function getTrackHeaderTooltip(layer: number): string {
  void store.trackSettingsRevision
  const meta = store.trackSettings[layer]
  const custom = meta?.name?.trim()
  const base = custom ? `L${layer + 1} · ${custom}` : `L${layer + 1}`
  const flags: string[] = []
  if (meta?.hidden) flags.push('已隐藏')
  if (meta?.solo) flags.push('独奏中')
  if (meta?.locked) flags.push('已锁定')
  return flags.length ? `${base} [${flags.join(' / ')}]` : base
}

function startTrackRename(layer: number) {
  colorPickerLayer.value = null
  renamingTrackLayer.value = layer
  renamingTrackValue.value = store.trackSettings[layer]?.name ?? ''
  void nextTick(() => {
    const raw = trackRenameInputRef.value
    const el = Array.isArray(raw) ? raw[0] : raw
    el?.focus()
    el?.select()
  })
}

function commitTrackRename(layer: number) {
  if (renamingTrackLayer.value !== layer) return
  store.setTrackName(layer, renamingTrackValue.value)
  renamingTrackLayer.value = null
}

function cancelTrackRename() {
  renamingTrackLayer.value = null
}

function toggleTrackColorPicker(event: MouseEvent, layer: number) {
  if (colorPickerLayer.value === layer) {
    colorPickerLayer.value = null
    return
  }
  const btn = event.currentTarget as HTMLElement | null
  const rect = btn?.getBoundingClientRect()
  if (rect) {
    const popoverHeight = 132
    const top = Math.min(window.innerHeight - popoverHeight - 8, Math.max(8, rect.bottom + 4))
    const left = Math.min(window.innerWidth - 190, Math.max(8, rect.left))
    colorPickerPos.value = { top, left }
  }
  colorPickerLayer.value = layer
}

function getTrackCustomColorValue(layer: number): string {
  const normalized = normalizeColor(store.trackSettings[layer]?.color || '')
  return (normalized || '#64B5F6').toLowerCase()
}

function onCustomTrackColorInput(layer: number, event: Event) {
  const next = (event.target as HTMLInputElement).value.toUpperCase()
  store.setTrackColor(layer, next)
}

function onCustomTrackColorHexChange(layer: number, event: Event) {
  const input = event.target as HTMLInputElement
  const raw = input.value.trim()
  if (!raw) {
    store.setTrackColor(layer, '')
    return
  }
  const normalized = normalizeColor(raw)
  if (!normalized) {
    notice.alert('轨道颜色格式无效，请输入 #RRGGBB', 'warn')
    input.value = store.trackSettings[layer]?.color || ''
    return
  }
  store.setTrackColor(layer, normalized)
  input.value = normalized
}

function selectTrackColor(layer: number, color: string) {
  store.setTrackColor(layer, color)
  colorPickerLayer.value = null
}

function onTrackRailWheel(e: WheelEvent) {
  if (!tracksRef.value || e.deltaY === 0) return
  if (e.altKey || e.shiftKey) return
  tracksRef.value.scrollTop += e.deltaY
  tracksScrollTop.value = tracksRef.value.scrollTop
}

function onDocumentMouseDownForTrackPopover() {
  if (colorPickerLayer.value !== null) {
    colorPickerLayer.value = null
  }
}

const selectedIdSet = computed(() => new Set(store.selectedIds))

// 时间轴核心参数
const scale = ref(sanitizeScale(store.timelineScale)) // 1ms = 0.1px
const offset = ref(sanitizeOffset(store.timelineOffset))

// 可视宽度（从容器动态获取）
const containerWidth = ref(800)

const rowHeight = 30

// ---------- 纵向虚拟滚动相关 ----------
const tracksScrollTop = ref(0)
const tracksViewHeight = ref(0)

function onTracksScroll() {
  if (!tracksRef.value) return
  tracksScrollTop.value = tracksRef.value.scrollTop
}

function updateTracksViewHeight() {
  if (tracksRef.value) {
    tracksViewHeight.value = tracksRef.value.clientHeight
  }
}

// 可见的层范围（1-based）
const visibleLayers = computed(() => {
  const maxLayer = store.maxLayers
  if (maxLayer <= 0) return []
  
  const startIdx = Math.floor(tracksScrollTop.value / rowHeight) // 0-based
  const endIdx = Math.ceil((tracksScrollTop.value + tracksViewHeight.value) / rowHeight)
  const startLayer = Math.max(1, startIdx + 1)
  const endLayer = Math.min(maxLayer, endIdx)
  
  const layers: number[] = []
  for (let i = startLayer; i <= endLayer; i++) {
    layers.push(i)
  }
  return layers
})

let tracksResizeObserver: ResizeObserver | null = null

const hoveredBlockId = ref<string | null>(null)

function onBlockMouseEnter(id: string) {
  hoveredBlockId.value = id
}
function onBlockMouseLeave() {
  hoveredBlockId.value = null
}

// 初始化容器宽度
function initContainerWidth() {
  const timelineEl = timelineRef.value
  if (timelineEl) {
    containerWidth.value = timelineEl.clientWidth
  }
}

function handleWindowResize() {
  initContainerWidth()
  updateTracksViewHeight()
}

function syncTracksScrollTop(nextTop: number) {
  if (!tracksRef.value) {
    return
  }

  const maxScrollTop = Math.max(0, tracksRef.value.scrollHeight - tracksRef.value.clientHeight)
  const clampedTop = Math.max(0, Math.min(maxScrollTop, Number.isFinite(nextTop) ? nextTop : 0))
  tracksRef.value.scrollTo({ top: clampedTop, behavior: 'instant' as ScrollBehavior })
  tracksScrollTop.value = clampedTop
}

function nudgeTracksScroll(delta: number) {
  if (!tracksRef.value || delta === 0) {
    return
  }

  syncTracksScrollTop(tracksRef.value.scrollTop + delta)
}

function syncPlayheadPosition(timeMs = store.currentTime) {
  const el = playheadRef.value
  if (!el) return
  const safeTime = Number.isFinite(timeMs) ? Math.max(0, timeMs) : 0
  const x = (safeTime - offset.value) * scale.value
  if (x === lastPlayheadX) return
  lastPlayheadX = x
  el.style.transform = `translate3d(${x}px, 0, 0)`
}

function ensurePlayheadVisible(timeMs = store.currentTime) {
  if (!Number.isFinite(scale.value) || scale.value <= 0 || containerWidth.value <= 0) {
    return
  }
  const visibleDuration = containerWidth.value / scale.value
  if (!Number.isFinite(visibleDuration) || visibleDuration <= 0) {
    return
  }

  const currentTime = Number.isFinite(timeMs) ? Math.max(0, timeMs) : 0
  const visibleStart = offset.value
  const visibleEnd = visibleStart + visibleDuration
  const edgePaddingPx = containerWidth.value
  const edgePaddingTime = edgePaddingPx / scale.value

  if (currentTime < visibleStart) {
    offset.value = Math.max(0, currentTime - edgePaddingTime)
    return
  }

  if (currentTime > visibleEnd) {
    offset.value = Math.max(0, currentTime - visibleDuration + edgePaddingTime)
  }
}

// ===== 缩放功能 =====
function setScaleAt(newScale: number, anchorTime: number, anchorX: number) {
  if (!Number.isFinite(newScale) || !Number.isFinite(anchorTime) || !Number.isFinite(anchorX)) {
    return
  }
  const clampedScale = sanitizeScale(newScale)
  scale.value = clampedScale
  offset.value = Math.max(0, anchorTime - anchorX / clampedScale)
}

function getDefaultZoomAnchor(): { anchorTime: number; anchorX: number } {
  const playheadTime = Number.isFinite(store.currentTime) ? Math.max(0, store.currentTime) : 0
  const currentPlayheadX = (playheadTime - offset.value) * scale.value
  if (currentPlayheadX >= 0 && currentPlayheadX <= containerWidth.value) {
    return { anchorTime: playheadTime, anchorX: currentPlayheadX }
  }
  const centerX = containerWidth.value / 2
  return { anchorTime: offset.value + centerX / scale.value, anchorX: centerX }
}

function isTimelineModalOpen(): boolean {
  return (
    store.showCreationTools ||
    store.showCharArtGenerator ||
    store.showAnimationBaker ||
    store.showTemplateManager ||
    store.showSubtitleImporter ||
    store.showSettingsPanel ||
    store.showBasExport ||
    store.screenRecordingMode ||
    notice.isVisible ||
    help.isVisible ||
    store.showProjectManager
  )
}

function isTextEditingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable ||
    Boolean(target.closest('[contenteditable="true"], [contenteditable=""]'))
  )
}

function handleZoom(e: KeyboardEvent) {
  const zoomStep = 1.2
  let newScale = scale.value

  if ((e.ctrlKey || e.metaKey) && (e.key === '-' || e.key === '_')) {
    e.preventDefault()
    newScale = scale.value / zoomStep
  } else if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
    e.preventDefault()
    newScale = scale.value * zoomStep
  } else {
    return
  }

  const { anchorTime, anchorX } = getDefaultZoomAnchor()
  setScaleAt(newScale, anchorTime, anchorX)
}

function handleWheelZoom(e: WheelEvent) {
  if (isTimelineModalOpen()) {
    return
  }

  if (e.altKey) {
    e.preventDefault()
    if (e.deltaY === 0) {
      return
    }

    const zoomStep = e.deltaY < 0 ? 1.2 : 1 / 1.2
    const rect = timelineRef.value?.getBoundingClientRect()
    const isOverTimeline =
      rect !== undefined &&
      e.clientX >= rect.left &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom

    if (isOverTimeline && rect) {
      const cursorX = e.clientX - rect.left
      const cursorTime = offset.value + cursorX / scale.value
      setScaleAt(scale.value * zoomStep, cursorTime, cursorX)
    } else {
      const { anchorTime, anchorX } = getDefaultZoomAnchor()
      setScaleAt(scale.value * zoomStep, anchorTime, anchorX)
    }
    return
  }

  if (
    e.shiftKey &&
    !e.ctrlKey &&
    !e.metaKey &&
    e.deltaY !== 0 &&
    timelineRef.value &&
    timelineRef.value.contains(e.target as Node)
  ) {
    e.preventDefault()
    offset.value = Math.max(0, offset.value + e.deltaY / scale.value)
  }
}

// ===== 平移功能 =====
function handlePan(e: KeyboardEvent) {
  const isCtrl = e.ctrlKey || e.metaKey
  const isAlt = e.altKey
  const stepMs = Number.isFinite(store.playheadStepMs) && store.playheadStepMs > 0
    ? store.playheadStepMs
    : 16.666667

  const quantizeTime = (t: number, step: number) => Math.round(t / step) * step

  // 计算移动的距离
  let panDistance = 0 // 0表示不移动

  if (isCtrl && isAlt && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    // Ctrl+Alt: 移动30000ms (30秒)
    panDistance = 30000
  } else if (isCtrl && !isAlt && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    // Ctrl: 移动视图的一半
    panDistance = containerWidth.value * 0.5 / scale.value
  } else if (!isCtrl && !isAlt && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    // 普通方向键: 移动播放头到最近的stepMs的整数倍位置（排除当前位置）
    const current = Number.isFinite(store.currentTime) ? Math.max(0, store.currentTime) : 0
    const ratio = current / stepMs
    const snapEpsilon = Math.min(0.5, stepMs * 0.25)

    let newTime: number

    if (e.key === 'ArrowLeft') {
      let base = Math.floor(ratio) * stepMs
      if (Math.abs(current - base) < snapEpsilon) {
        base -= stepMs
      }
      newTime = Math.max(0, base)
    } else {
      let base = Math.ceil(ratio) * stepMs
      if (Math.abs(current - base) < snapEpsilon) {
        base += stepMs
      }
      newTime = base
    }

    newTime = Math.max(0, quantizeTime(newTime, stepMs))
    store.setTime(newTime)
    e.preventDefault()
    return
  }

  // 如果需要平移视图
  if (panDistance > 0 && Number.isFinite(panDistance)) {
    e.preventDefault()

    // 平移视图
    if (e.key === 'ArrowLeft') {
      offset.value = Math.max(0, offset.value - panDistance)
    } else if (e.key === 'ArrowRight') {
      offset.value = offset.value + panDistance
    }

    // 同时平移播放头（Ctrl+方向键和Ctrl+Alt+方向键都平移播放头）
    let newTime = e.key === 'ArrowLeft'
      ? Math.max(0, store.currentTime - panDistance)
      : store.currentTime + panDistance

    newTime = Math.max(0, quantizeTime(newTime, stepMs))
    store.setTime(newTime)
  }
}

function handleKeyboardShortcuts(e: KeyboardEvent) {
  if (e.isComposing || e.keyCode === 229) {
    return
  }

  const isCtrl = e.ctrlKey || e.metaKey
  const isAlt = e.altKey
  const isShift = e.shiftKey
  const lowerKey = e.key.toLowerCase()

  if (isTimelineModalOpen() || isTextEditingTarget(e.target)) {
    if ((e.code === 'KeyR' && isCtrl && !isAlt) || (e.key === 'F5' && isCtrl && !isAlt && !isShift)) {
      e.preventDefault()
      return
    }
    return
  }

  handleZoom(e)
  handlePan(e)

  // ====== 节奏、标记与 A-B 循环快捷键 ======

  // `Escape` 关闭标记编辑弹窗
  if (e.key === 'Escape' && editingMarkerId.value !== null) {
    e.preventDefault()
    closeMarkerPopover()
    return
  }

  // `M` 在播放头添加标记（若 50ms 内已有标记则打开快速编辑弹窗）
  if ((lowerKey === 'm' || e.code === 'KeyM') && !isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    const currentMs = Math.max(0, Math.round(Number.isFinite(store.currentTime) ? store.currentTime : 0))
    const nearby = findMarkerNearTime(store.timelineMarkers, currentMs, MARKER_NEAR_TOLERANCE_MS)
    if (nearby) {
      openMarkerPopover(nearby, true)
    } else {
      const created = store.addTimelineMarker(currentMs)
      closeMarkerPopover()
      notice.log(`[时间轴] 已添加标记 ${created.label} (${formatTimelineMs(created.time)})`, 'info')
    }
    return
  }

  // `,` 跳转播放头到上一个标记
  if ((e.key === ',' || e.code === 'Comma') && !isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    const prev = store.jumpToPrevMarker()
    if (prev) {
      ensurePlayheadVisible(prev.time)
    }
    return
  }

  // `.` 跳转播放头到下一个标记
  if ((e.key === '.' || e.code === 'Period') && !isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    const next = store.jumpToNextMarker()
    if (next) {
      ensurePlayheadVisible(next.time)
    }
    return
  }

  // `G` 切换 BPM 节拍网格显示
  if ((lowerKey === 'g' || e.code === 'KeyG') && !isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    const enabled = store.toggleTimelineBpmGrid()
    notice.log(`[时间轴] BPM 节拍网格已${enabled ? '开启' : '关闭'}`, 'info')
    return
  }

  // `Shift + I` 将播放头设为 A-B 循环起点 A
  if ((lowerKey === 'i' || e.code === 'KeyI') && isShift && !isCtrl && !isAlt) {
    e.preventDefault()
    const range = store.setTimelineLoopStart(Math.round(store.currentTime))
    notice.log(`[时间轴] 已设置循环起点 A (${formatTimelineMs(range.startMs)} - ${formatTimelineMs(range.endMs)})`, 'info')
    return
  }

  // `Shift + O` 将播放头设为 A-B 循环终点 B
  if ((lowerKey === 'o' || e.code === 'KeyO') && isShift && !isCtrl && !isAlt) {
    e.preventDefault()
    const range = store.setTimelineLoopEnd(Math.round(store.currentTime))
    notice.log(`[时间轴] 已设置循环终点 B (${formatTimelineMs(range.startMs)} - ${formatTimelineMs(range.endMs)})`, 'info')
    return
  }

  // `L` 切换 A-B 循环播放
  if ((lowerKey === 'l' || e.code === 'KeyL') && !isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    const enabled = store.toggleTimelineLoop()
    notice.log(`[时间轴] A-B 循环播放已${enabled ? '开启' : '关闭'}`, 'info')
    return
  }

  // ====== tracks样式操作 ======
  
  // `o` 切换tracks透明度
  if (lowerKey === 'o' && !isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    tracksOpacityIndex.value = (tracksOpacityIndex.value + 1) % tracksOpacityLevels.length
    const currentOpacity = tracksOpacity.value
    console.log(`[快捷键] 切换tracks透明度: ${(currentOpacity * 100).toFixed(0)}%`)
    return
  }
  
  // `p` 按住隐藏tracks，松开恢复
  if (lowerKey === 'p' && !isCtrl && !isAlt && !isShift && !e.repeat) {
    e.preventDefault()
    tracksHidden.value = true
    console.log(`[快捷键] 隐藏tracks`)
    return
  }

  // `i` 切换选中弹幕块时是否高亮
  if (lowerKey === 'i' && !isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    useOriginalColorWhenSelect.value = !useOriginalColorWhenSelect.value
    console.log(`[快捷键] 切换选中弹幕块时是否高亮`)
    return
  }

  // 操作视图上下或弹幕层级
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !isCtrl && !isAlt && !isShift) {
    if (store.selectedIds.length > 0) {
      e.preventDefault()
      store.moveSelectedLayers(e.key === 'ArrowUp' ? -1 : 1)
      nudgeTracksScroll(e.key === 'ArrowUp' ? -rowHeight : rowHeight)
    }
    return
  }
  
  // ====== 弹幕创建/删除/复制/粘贴 ======
  
  // `;` 创建单条弹幕
  if (e.key === ';' && !isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    if (store.replaceDefaultDanmakuWithTemplate && store.insertSelectedDanmakuTemplate()) {
      console.log('[快捷键] 插入选中模板')
    } else {
      store.createSingleDanmaku()
      console.log('[快捷键] 创建单条弹幕')
    }
    return
  }
  
  // `del` 删除弹幕
  if (e.key === 'Delete' && !isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    if (store.selectedIds.length > 0) {
      store.deleteSelectedDanmakus()
      console.log('[快捷键] 删除选中弹幕')
    }
    return
  }
  
  // `ctrl+alt+c` 复制当前帧弹幕
  if (lowerKey === 'c' && isCtrl && !isShift && isAlt) {
    e.preventDefault()
    store.copyCurrentFrameDanmakus()
    console.log('[快捷键] 复制当前帧弹幕')
    return
  }
  
  // `ctrl+c` 复制
  if (lowerKey === 'c' && isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    store.copySelectedDanmakus()
    console.log('[快捷键] 复制弹幕')
    return
  }
  
  // `ctrl+v` 粘贴
  if (lowerKey === 'v' && isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    store.pasteDanmakus().catch((err) => {
      console.error('[快捷键] 粘贴失败:', err)
    })
    console.log('[快捷键] 粘贴弹幕')
    return
  }
  
  // ====== 弹幕选中相关操作 ======
  
  // `ctrl+a` 全选弹幕
  if (lowerKey === 'a' && isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    const allIds = store.danmakus.map((d: any) => d.id)
    store.selectedIds = allIds
    console.log('[快捷键] 全选弹幕')
    return
  }
  
  // `ctrl+r` 反选弹幕
  if (lowerKey === 'r' && isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    const allIds = store.danmakus.map((d: any) => d.id)
    const selectedSet = new Set(store.selectedIds)
    const result: string[] = []
    
    allIds.forEach((id: string) => {
      if (!selectedSet.has(id)) {
        result.push(id)
      }
    })
    
    store.selectedIds = result
    console.log('[快捷键] 反选弹幕')
    return
  }

  // `ctrl + Backspace` 清空选择
  if (e.key === `Backspace` && isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    store.clearSelection()
    return
  }

  // `ctrl+g` 编组选中弹幕
  if (lowerKey === 'g' && isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    store.groupSelectedDanmakus()
    return
  }

  // `ctrl+shift+g` 取消选中弹幕的编组
  if (lowerKey === 'g' && isCtrl && !isAlt && isShift) {
    e.preventDefault()
    store.ungroupSelectedDanmakus()
    return
  }
  
  // ====== 回滚/重做 ======
  
  // `ctrl+z` 撤销
  if (lowerKey === 'z' && isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    store.undo()
    window.dispatchEvent(new CustomEvent('danmaku-update-buffer', { detail: { time: store.currentTime } }))
    console.log('[快捷键] 撤销')
    return
  }
  
  // `ctrl+y` / `ctrl+shift+z` 重做
  if ((lowerKey === 'y' && isCtrl && !isAlt && !isShift) || (lowerKey === 'z' && isCtrl && !isAlt && isShift)) {
    e.preventDefault()
    store.redo()
    window.dispatchEvent(new CustomEvent('danmaku-update-buffer', { detail: { time: store.currentTime } }))
    console.log('[快捷键] 重做')
    return
  }
  
  // ====== 定位播放头到弹幕位置 ======
  
  // `[` 移动播放头到当前操作弹幕的起始位置
  if (e.key === '[' && !isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    const targetId = activeBlockId.value || store.selectedIds[0]
    if (targetId) {
      const danmaku = store.danmakus.find((d: any) => d.id === targetId)
      if (danmaku && Number.isFinite(danmaku.startTime)) {
        store.setTime(Math.max(0, Math.round(danmaku.startTime)))
        console.log('[快捷键] 移动播放头到弹幕起始位置:', danmaku.startTime)
      }
    }
    return
  }
  
  // `]` 移动播放头到当前操作弹幕的结束位置
  if (e.key === ']' && !isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    const targetId = activeBlockId.value || store.selectedIds[0]
    if (targetId) {
      const danmaku = store.danmakus.find((d: any) => d.id === targetId)
      if (danmaku) {
        const endTime = Number(danmaku.startTime) + (Number(danmaku.animation?.duration) || 0)
        if (Number.isFinite(endTime)) {
          store.setTime(Math.max(0, Math.round(endTime)))
          console.log('[快捷键] 移动播放头到弹幕结束位置:', endTime)
        }
      }
    }
    return
  }
}

function handleKeyboardUp(e: KeyboardEvent) {
  // `p` 松开恢复tracks
  if (e.key.toLowerCase() === 'p') {
    if (tracksHidden.value) {
      tracksHidden.value = false
      console.log(`[快捷键] 恢复tracks`)
    }
  }
}

function onWindowBlur() {
  if (tracksHidden.value) {
    tracksHidden.value = false
  }
  draggingMarkerId.value = null
  markerDragMoved.value = false
  draggingLoopHandle.value = null
  snappedGuideTime.value = null
  snappedGuideSource.value = null
  onMouseUp()
}

function onGlobalMouseDown(e: MouseEvent) {
  if (editingMarkerId.value === null) return
  const target = e.target instanceof Element ? e.target : null
  if (target?.closest('.marker-popover') || target?.closest('.marker-flag')) {
    return
  }
  closeMarkerPopover()
}

onMounted(() => {
  initContainerWidth()
  updateTracksViewHeight()
  syncPlayheadPosition(store.currentTime)
  unsubscribePlaybackTick = subscribePlaybackTick((timeMs) => {
    ensurePlayheadVisible(timeMs)
    syncPlayheadPosition(timeMs)
  })
  window.addEventListener('mousedown', onGlobalMouseDown)
  window.addEventListener('mousemove', onMouseMove)
  window.addEventListener('mouseup', onMouseUp)
  window.addEventListener('mousedown', onDocumentMouseDownForTrackPopover)
  window.addEventListener('blur', onWindowBlur)
  window.addEventListener('keydown', handleKeyboardShortcuts)
  window.addEventListener('keyup', handleKeyboardUp)
  window.addEventListener('wheel', handleWheelZoom, { passive: false })
  window.addEventListener('resize', handleWindowResize)
  // 初始化时确保第一次垂直范围正确
  if (tracksRef.value) {
    syncTracksScrollTop(store.timelineScrollTop)
    requestAnimationFrame(() => {
      syncTracksScrollTop(store.timelineScrollTop)
    })
  }
  if (tracksRef.value || timelineRef.value) {
    tracksResizeObserver = new ResizeObserver(() => {
      initContainerWidth()
      updateTracksViewHeight()
    })
    if (tracksRef.value) {
      tracksResizeObserver.observe(tracksRef.value)
    }
    if (timelineRef.value) {
      tracksResizeObserver.observe(timelineRef.value)
    }
  }
})

onUnmounted(() => {
  unsubscribePlaybackTick?.()
  unsubscribePlaybackTick = null
  window.removeEventListener('mousedown', onGlobalMouseDown)
  window.removeEventListener('mousemove', onMouseMove)
  window.removeEventListener('mouseup', onMouseUp)
  window.removeEventListener('mousedown', onDocumentMouseDownForTrackPopover)
  window.removeEventListener('blur', onWindowBlur)
  window.removeEventListener('keydown', handleKeyboardShortcuts)
  window.removeEventListener('keyup', handleKeyboardUp)
  window.removeEventListener('wheel', handleWheelZoom)
  window.removeEventListener('resize', handleWindowResize)
  clearSuppressClick()
  cancelPendingMoveFrame()
  draggingDanmakusMap.clear()
  dragInitialStates.clear()
  dragPreviewItems.clear()
  draggingIdSet.clear()
  dragPreview.value = null
  store.setTimelineDragPreview(null)
  dragCachesPrepared = false
  cachedSnapTargets = new Float64Array(0)
  if (offsetAnimationFrame !== null) {
    cancelAnimationFrame(offsetAnimationFrame)
    offsetAnimationFrame = null
  }
  if (tracksResizeObserver) {
    tracksResizeObserver.disconnect()
    tracksResizeObserver = null
  }
})

watch(
  [offset, scale],
  () => {
    syncPlayheadPosition(store.currentTime)
  }
)

watch(
  [scale, offset, tracksScrollTop],
  ([nextScale, nextOffset, nextScrollTop]) => {
    if (
      store.timelineScale !== nextScale ||
      store.timelineOffset !== nextOffset ||
      store.timelineScrollTop !== nextScrollTop
    ) {
      store.setTimelineView(nextScale, nextOffset, nextScrollTop)
    }
  }
)

watch(
  () => [store.timelineScale, store.timelineOffset, store.timelineScrollTop] as const,
  ([nextScale, nextOffset, nextScrollTop]) => {
    const safeScale = sanitizeScale(nextScale)
    const safeOffset = sanitizeOffset(nextOffset)
    const safeScrollTop = Math.max(0, Number.isFinite(nextScrollTop) ? nextScrollTop : 0)
    if (scale.value !== safeScale) {
      scale.value = safeScale
    }
    if (offset.value !== safeOffset) {
      offset.value = safeOffset
    }
    if (tracksScrollTop.value !== safeScrollTop) {
      syncTracksScrollTop(safeScrollTop)
      requestAnimationFrame(() => {
        syncTracksScrollTop(safeScrollTop)
      })
    }
  }
)

// ===== 刻度计算 =====
// 预设步长
const TIME_STEPS = [100, 500, 1000, 2000, 5000, 10000]

const ticks = computed(() => {
  const list: any[] = []
  const currentScale = scale.value
  if (!Number.isFinite(currentScale) || currentScale <= 0 || containerWidth.value <= 0) {
    return list
  }

  // 目标：主刻度之间的物理间距保持在 80px - 160px 左右
  const targetPx = 100
  const idealStep = targetPx / currentScale

  // 找到最合适的步长
  const step = TIME_STEPS.find(s => s >= idealStep) || 20000
  // 子刻度：固定将主刻度五等分
  const subStep = step / 5

  const start = Math.floor(offset.value / subStep) * subStep
  const end = offset.value + containerWidth.value / currentScale

  for (let t = start; t < end; t += subStep) {
    const currentTime = Math.round(t * 1000) / 1000 // 防止浮点误差
    const rem = Math.abs(currentTime % step)
    const isMajor = rem < 0.001 || Math.abs(rem - step) < 0.001

    list.push({
      time: currentTime,
      x: (currentTime - offset.value) * currentScale,
      isMajor,
      // 只有主刻度返回格式化后的数字串，子刻度不返回内容
      label: isMajor ? formatTime(currentTime) : ''
    })
  }

  return list
})

// ===== BPM 节拍网格、标记与 A-B 循环可视化 =====
const visibleBeatGridLines = computed(() => {
  const currentScale = scale.value
  if (!store.timelineBpm.enabled || !Number.isFinite(currentScale) || currentScale <= 0 || containerWidth.value <= 0) {
    return []
  }
  const viewStart = offset.value
  const viewEnd = viewStart + containerWidth.value / currentScale
  return generateVisibleBeatGridLines(store.timelineBpm, viewStart, viewEnd, currentScale)
})

const visibleBarLines = computed(() => visibleBeatGridLines.value.filter((line) => line.kind === 'bar'))

const visibleBarLabels = computed(() => {
  const bars = visibleBarLines.value
  const currentScale = scale.value
  if (bars.length === 0 || !Number.isFinite(currentScale) || currentScale <= 0) return []
  const kept: typeof bars = []
  let lastX = -Infinity
  for (const bar of bars) {
    const x = (bar.timeMs - offset.value) * currentScale
    if (x - lastX >= 32) {
      kept.push(bar)
      lastX = x
    }
  }
  return kept
})

const visibleBpmSegmentFlags = computed(() => {
  const bpm = store.timelineBpm
  const currentScale = scale.value
  if (!bpm.enabled || !Number.isFinite(currentScale) || currentScale <= 0 || containerWidth.value <= 0) {
    return []
  }
  const segments = bpm.segments ?? []
  if (segments.length <= 1 && !segments[0]?.label) return []
  const marginMs = 140 / currentScale
  const minTime = Math.max(0, offset.value - marginMs)
  const maxTime = offset.value + containerWidth.value / currentScale + marginMs
  return segments
    .map((seg, index) => ({ ...seg, index }))
    .filter((seg) => seg.timeMs >= 0 && seg.timeMs >= minTime && seg.timeMs <= maxTime)
})

const visibleMarkers = computed(() => {
  const currentScale = scale.value
  if (!Number.isFinite(currentScale) || currentScale <= 0 || containerWidth.value <= 0) {
    return []
  }
  const marginMs = 140 / currentScale
  const minTime = offset.value - marginMs
  const maxTime = offset.value + containerWidth.value / currentScale + marginMs
  return store.timelineMarkers.filter((m) => m.time >= minTime && m.time <= maxTime)
})

const loopGeometry = computed(() => {
  const loop = store.timelineLoop
  const currentScale = scale.value
  const width = containerWidth.value
  if (!loop || loop.endMs <= loop.startMs || !Number.isFinite(currentScale) || currentScale <= 0 || width <= 0) {
    return null
  }
  const startX = (loop.startMs - offset.value) * currentScale
  const endX = (loop.endMs - offset.value) * currentScale
  const visible = endX >= -12 && startX <= width + 12
  const clampedLeft = Math.max(0, startX)
  const clampedRight = Math.min(width, endX)
  const clampedWidth = Math.max(0, clampedRight - clampedLeft)
  return {
    startX,
    endX,
    clampedLeft,
    clampedWidth,
    visible,
    showStartHandle: startX >= -16 && startX <= width + 16,
    showEndHandle: endX >= -16 && endX <= width + 16
  }
})

// ===== 标记快速编辑弹窗与拖动 =====
const editingMarkerId = ref<string | null>(null)
const markerLabelInputRef = ref<HTMLInputElement | null>(null)
const markerLabelInput = ref('')
const markerTimeInput = ref('0')
const markerColorInput = ref('#FFB74D')

const draggingMarkerId = ref<string | null>(null)
const markerDragMoved = ref(false)
const markerDragStartClientX = ref(0)

const draggingLoopHandle = ref<'start' | 'end' | null>(null)

const editingMarker = computed<TimelineMarker | null>(() => {
  if (!editingMarkerId.value) return null
  return store.timelineMarkers.find((m) => m.id === editingMarkerId.value) ?? null
})

watch(
  editingMarker,
  (marker) => {
    if (!marker) {
      if (editingMarkerId.value !== null) {
        editingMarkerId.value = null
      }
      return
    }
    markerLabelInput.value = marker.label
    markerTimeInput.value = String(marker.time)
    markerColorInput.value = marker.color
  },
  { immediate: true }
)

const markerPopoverStyle = computed(() => {
  const marker = editingMarker.value
  const timelineEl = timelineRef.value
  if (!marker || !timelineEl) return {}
  void containerWidth.value
  void tracksViewHeight.value
  const rect = timelineEl.getBoundingClientRect()
  const popoverWidth = 260
  const popoverHeight = 186
  const markerScreenX = rect.left + (marker.time - offset.value) * scale.value
  const clampedLeft = Math.max(8, Math.min(window.innerWidth - popoverWidth - 8, markerScreenX - popoverWidth * 0.5))
  const belowTop = rect.top + 32
  const top = belowTop + popoverHeight <= window.innerHeight - 8
    ? belowTop
    : Math.max(8, rect.top - popoverHeight - 6)
  return {
    left: `${Math.round(clampedLeft)}px`,
    top: `${Math.round(top)}px`
  }
})

function openMarkerPopover(marker: TimelineMarker, focusLabel = false) {
  editingMarkerId.value = marker.id
  markerLabelInput.value = marker.label
  markerTimeInput.value = String(marker.time)
  markerColorInput.value = marker.color
  if (focusLabel) {
    nextTick(() => {
      markerLabelInputRef.value?.focus()
      markerLabelInputRef.value?.select()
    })
  }
}

function closeMarkerPopover() {
  editingMarkerId.value = null
}

function commitMarkerLabel() {
  if (!editingMarkerId.value) return
  store.updateTimelineMarker(editingMarkerId.value, { label: markerLabelInput.value })
}

function commitMarkerTime() {
  if (!editingMarkerId.value) return
  const parsed = Number(markerTimeInput.value)
  if (!Number.isFinite(parsed) || parsed < 0) {
    if (editingMarker.value) {
      markerTimeInput.value = String(editingMarker.value.time)
    }
    return
  }
  const rounded = Math.max(0, Math.round(parsed))
  store.updateTimelineMarker(editingMarkerId.value, { time: rounded })
  markerTimeInput.value = String(rounded)
}

function selectMarkerColor(color: string) {
  if (!editingMarkerId.value) return
  const normalized = normalizeColor(color)
  if (!normalized) return
  markerColorInput.value = normalized
  store.updateTimelineMarker(editingMarkerId.value, { color: normalized })
}

function onCustomMarkerColorInput(event: Event) {
  const value = (event.target as HTMLInputElement).value
  selectMarkerColor(value)
}

function jumpToEditingMarker() {
  if (!editingMarker.value) return
  store.setTime(editingMarker.value.time)
  ensurePlayheadVisible(editingMarker.value.time)
}

function deleteEditingMarker() {
  if (!editingMarkerId.value) return
  const id = editingMarkerId.value
  closeMarkerPopover()
  store.removeTimelineMarker(id)
}

function onMarkerMouseDown(e: MouseEvent, marker: TimelineMarker) {
  if (e.button !== 0) return
  clearSuppressClick()
  draggingMarkerId.value = marker.id
  markerDragMoved.value = false
  markerDragStartClientX.value = e.clientX
  snappedGuideTime.value = null
  snappedGuideSource.value = null
}

function onLoopHandleMouseDown(e: MouseEvent, side: 'start' | 'end') {
  if (e.button !== 0) return
  clearSuppressClick()
  closeMarkerPopover()
  draggingLoopHandle.value = side
  snappedGuideTime.value = null
  snappedGuideSource.value = null
}

// 无单位格式化：1000ms -> 1, 1500ms -> 1.5, 500ms -> 500
function formatTime(ms: number) {
  if (ms === 0) return '0'
  return parseFloat((ms / 1000).toFixed(2)).toString()
}

const scrollbarSpacerHeight = computed(() => {
  return Math.max(store.maxLayers * rowHeight, rowHeight)
})

// ===== 弹幕块 =====
const SAFE_HEX_COLOR_CACHE = new Map<string, string>()
const LIGHT_COLOR_CACHE = new Map<string, boolean>()
const SELECTED_COLOR_CACHE = new Map<string, string>()
const MAX_TIMELINE_COLOR_CACHE = 512

function toSafeHexColor(rawColor: unknown, fallback = '#4CAF50'): string {
  if (typeof rawColor !== 'string') return fallback
  const cached = SAFE_HEX_COLOR_CACHE.get(rawColor)
  if (cached !== undefined) return cached
  const normalized = normalizeColor(rawColor) ?? fallback
  if (SAFE_HEX_COLOR_CACHE.size >= MAX_TIMELINE_COLOR_CACHE) {
    SAFE_HEX_COLOR_CACHE.clear()
  }
  SAFE_HEX_COLOR_CACHE.set(rawColor, normalized)
  return normalized
}

function getSelectedBackgroundColor(baseHex: string): string {
  const cached = SELECTED_COLOR_CACHE.get(baseHex)
  if (cached !== undefined) return cached
  const blended = blendColor(baseHex, '#FFFFFF', 0.2)
  if (SELECTED_COLOR_CACHE.size >= MAX_TIMELINE_COLOR_CACHE) {
    SELECTED_COLOR_CACHE.clear()
  }
  SELECTED_COLOR_CACHE.set(baseHex, blended)
  return blended
}

function isLightColor(safeHex: string): boolean {
  const cached = LIGHT_COLOR_CACHE.get(safeHex)
  if (cached !== undefined) return cached
  const color = safeHex.slice(1)
  const r = parseInt(color.substring(0, 2), 16)
  const g = parseInt(color.substring(2, 4), 16)
  const b = parseInt(color.substring(4, 6), 16)

  const isLight = (0.299 * r + 0.587 * g + 0.114 * b) > 192
  if (LIGHT_COLOR_CACHE.size >= MAX_TIMELINE_COLOR_CACHE) {
    LIGHT_COLOR_CACHE.clear()
  }
  LIGHT_COLOR_CACHE.set(safeHex, isLight)
  return isLight
}

// ---------- 横向虚拟滚动 ----------
const baseVisibleDanmakusByLayer = computed(() => {
  const map: Record<number, any[]> = {}
  // 显式追踪版本与长度，扫描时读取 raw 对象避免数万次 Proxy getter 追踪
  void store.danmakusRevision
  const reactiveList = store.danmakus
  if (!Array.isArray(reactiveList) || !Number.isFinite(scale.value) || scale.value <= 0) return map
  const count = reactiveList.length
  const rawList = toRaw(reactiveList) as any[]
  const visStart = offset.value
  const visEnd = offset.value + containerWidth.value / scale.value
  const maxLayerIdx = store.maxLayers - 1
  for (let i = 0; i < count; i += 1) {
    const d = rawList[i]
    if (!d || typeof d !== 'object') continue
    const blockStart = Number(d.startTime)
    if (!Number.isFinite(blockStart) || blockStart > visEnd) continue
    const duration = Math.max(0, Number(d.animation?.duration) || 0)
    const blockEnd = blockStart + duration
    // 相交即渲染
    if (blockEnd >= visStart) {
      const layer = Math.max(0, Math.min(maxLayerIdx, Math.trunc(Number(d.layer) || 0)))
      if (!map[layer]) map[layer] = []
      map[layer].push(reactiveList[i])
    }
  }
  return map
})

const visibleDanmakusByLayer = computed(() => {
  const preview = dragPreview.value
  const baseMap = baseVisibleDanmakusByLayer.value
  if (!preview || draggingIdSet.size === 0) {
    return baseMap
  }
  if (!Number.isFinite(scale.value) || scale.value <= 0) {
    return baseMap
  }

  const layers = visibleLayers.value
  if (layers.length === 0) {
    return {}
  }

  const visStart = offset.value
  const visEnd = offset.value + containerWidth.value / scale.value
  const minVisibleLayer = layers[0] - 1
  const maxVisibleLayer = layers[layers.length - 1] - 1
  const map: Record<number, any[]> = {}

  for (let i = 0; i < layers.length; i++) {
    const layerIdx = layers[i] - 1
    const source = baseMap[layerIdx]
    if (!source || source.length === 0) continue
    const filtered: any[] = []
    for (let j = 0; j < source.length; j++) {
      const item = source[j]
      if (!draggingIdSet.has(item.id)) {
        filtered.push(item)
      }
    }
    if (filtered.length > 0) {
      map[layerIdx] = filtered
    }
  }

  for (let i = 0; i < draggingIds.value.length; i++) {
    const id = draggingIds.value[i]
    const d = draggingDanmakusMap.get(id)
    const initial = dragInitialStates.get(id)
    if (!d || !initial) continue

    const geom = resolveTimelineDragPreviewGeometry(initial, preview)
    if (geom.layer < minVisibleLayer || geom.layer > maxVisibleLayer) continue
    if (geom.startTime + geom.duration >= visStart && geom.startTime <= visEnd) {
      if (!map[geom.layer]) map[geom.layer] = []
      map[geom.layer].push(d)
    }
  }

  return map
})

type RenderedTimelineBlock = {
  d: any
  selected: boolean
  locked: boolean
  hiddenTrack: boolean
  groupColor: string
  blockTooltip: string
  showText: boolean
  blockStyle: {
    position: 'absolute'
    background: string
    left: string
    width: string
    top: string
  }
  textStyle: {
    left: string
    color: string
  }
}

const visibleBlockItemsByLayer = computed<Record<number, RenderedTimelineBlock[]>>(() => {
  const result: Record<number, RenderedTimelineBlock[]> = {}
  void store.trackSettingsRevision
  void store.groupsRevision
  const layers = visibleLayers.value
  const sourceByLayer = visibleDanmakusByLayer.value
  const currentOffset = offset.value
  const currentScale = scale.value
  const useDanmakuColor = store.danmakuColorForBlock
  const keepOriginalOnSelect = useOriginalColorWhenSelect.value
  const selectedSet = selectedIdSet.value
  const groupMap = store.danmakuGroupMap
  const preview = dragPreview.value
  const maxLayerIndex = Math.max(0, store.maxLayers - 1)

  for (let i = 0; i < layers.length; i += 1) {
    const layerIdx = layers[i] - 1
    const list = sourceByLayer[layerIdx]
    if (!list || list.length === 0) continue

    const items: RenderedTimelineBlock[] = new Array(list.length)
    for (let j = 0; j < list.length; j += 1) {
      const d = list[j]
      const selected = selectedSet.has(d.id)
      const baseColor = useDanmakuColor ? toSafeHexColor(d.content?.color, '#4CAF50') : '#4CAF50'
      const background = selected && !keepOriginalOnSelect
        ? getSelectedBackgroundColor(baseColor)
        : baseColor

      let startTime: number
      let duration: number
      let layer: number
      const initial = preview ? dragInitialStates.get(d.id) : undefined
      if (preview && initial) {
        const geom = resolveTimelineDragPreviewGeometry(initial, preview)
        startTime = geom.startTime
        duration = geom.duration
        layer = geom.layer
      } else {
        startTime = Number(d.startTime) || 0
        duration = Math.max(0, Number(d.animation?.duration) || 0)
        layer = Math.max(0, Math.min(maxLayerIndex, Number(d.layer) || 0))
      }

      const locked = store.isLayerLocked(layer)
      const hiddenTrack = !store.isLayerVisible(layer)
      const group = groupMap.get(d.id) ?? null
      const tooltipParts: string[] = []
      if (d.content?.text) tooltipParts.push(d.content.text)
      if (group) tooltipParts.push(`编组: ${group.name}（Alt+点击单选）`)
      if (locked) tooltipParts.push('轨道已锁定')

      const blockLeft = (startTime - currentOffset) * currentScale
      const pixelWidth = duration * currentScale
      items[j] = {
        d,
        selected,
        locked,
        hiddenTrack,
        groupColor: group ? group.color : '',
        blockTooltip: tooltipParts.join(' · '),
        showText: pixelWidth >= 10,
        blockStyle: {
          position: 'absolute',
          background,
          left: `${blockLeft}px`,
          width: `${Math.max(2, pixelWidth)}px`,
          top: `${layer * rowHeight}px`
        },
        textStyle: {
          left: `${Math.max(0, -blockLeft)}px`,
          color: isLightColor(baseColor) ? '#222' : '#FFF'
        }
      }
    }
    result[layerIdx] = items
  }

  return result
})

// ===== 拖动播放头 =====
const dragging = ref(false)

function onMouseDown(e: MouseEvent) {
  if (e.button !== 0) {
    return
  }
  clearSuppressClick()

  const targetEl = e.target instanceof Element ? e.target : null
  if (targetEl?.closest('.marker-popover')) {
    return
  }
  if (editingMarkerId.value !== null) {
    closeMarkerPopover()
  }
  // 检测是否在空白处点击（用于框选和取消选择）
  const isOnBlock = targetEl?.closest('.block')
  const isOnHandle = targetEl?.closest('.handle')
  const isOnRuler = targetEl?.closest('.ruler')
  const isCtrlPressed = e.ctrlKey || e.metaKey
  
  // 点击空白处取消所有选择
  if (!isOnBlock && !isOnHandle && !isCtrlPressed && !isOnRuler) {
    store.clearSelection()
  }
  
  if (isCtrlPressed && !isOnBlock && !isOnHandle) {
    // 进入框选模式
    isBoxSelectingMode.value = true
    lastAutoScrollAt = 0
    const anchorTime = getTimeFromClientX(e.clientX)
    const anchorLayer = getLayerFromClientY(e.clientY)

    selectionBox.value = {
      visible: true,
      anchorTime,
      anchorLayer,
      anchorClientX: e.clientX,
      anchorClientY: e.clientY,
      pointerClientX: e.clientX,
      pointerClientY: e.clientY
    }
    return
  }
  
  dragging.value = true
  updateTime(e)
}

function updateTime(e: MouseEvent) {
  const rect = timelineRef.value?.getBoundingClientRect()
  if (!rect || !Number.isFinite(scale.value) || scale.value <= 0) {
    return
  }

  const x = e.clientX - rect.left
  const time = roundTime(Math.max(0, x / scale.value + offset.value))
  store.setTime(time)
}

const draggingBlock = ref<null | any>(null)
const dragOffsetMs = ref(0)
const dragInteractionChanged = ref(false)
const snappedGuideTime = ref<number | null>(null)
const snappedGuideSource = ref<SnapTargetSource | null>(null)
const lockedDragNotice = ref<{ startX: number; startY: number; message: string; notified: boolean } | null>(null)

// 记录拖动时所有选中弹幕的初始状态
interface PendingPointerSnapshot {
  clientX: number
  clientY: number
  pageX: number
  pageY: number
}

const dragInitialStates = new Map<string, TimelineDragPreviewItem>()
const dragPreviewItems = new Map<string, TimelineDragPreviewItem>()
const draggingDanmakusMap = new Map<string, any>()
const draggingIdSet = new Set<string>()
const dragPreview = ref<TimelineDragPreview | null>(null)
let dragCachesPrepared = false
let cachedSnapTargets: Float64Array = new Float64Array(0)
let dragMinInitialStartTime = 0
let dragMinInitialLayer = 0
let dragMaxInitialLayer = 0
let dragMoveRafId: number | null = null
let pendingPointerSnapshot: PendingPointerSnapshot | null = null
const dragStartPageX = ref(0)
const dragStartPageY = ref(0)

function publishDragPreview(
  mode: TimelineDragMode,
  deltaTime: number,
  deltaLayer: number,
  deltaDuration: number
) {
  const maxLayerIndex = Math.max(0, store.maxLayers - 1)
  const prev = dragPreview.value
  if (
    prev &&
    prev.mode === mode &&
    prev.deltaTime === deltaTime &&
    prev.deltaLayer === deltaLayer &&
    prev.deltaDuration === deltaDuration &&
    prev.maxLayerIndex === maxLayerIndex
  ) {
    return
  }
  const nextPreview: TimelineDragPreview = {
    mode,
    deltaTime,
    deltaLayer,
    deltaDuration,
    maxLayerIndex,
    minBlockDuration: MIN_BLOCK_DURATION,
    items: dragPreviewItems
  }
  dragPreview.value = nextPreview
  store.setTimelineDragPreview(nextPreview)
}

function cancelPendingMoveFrame() {
  if (dragMoveRafId !== null) {
    cancelAnimationFrame(dragMoveRafId)
    dragMoveRafId = null
  }
  pendingPointerSnapshot = null
}

// 当前操作的弹幕块ID（用于准确标识用户在拖动/resize哪个弹幕块）
const activeBlockId = ref<string | null>(null)

let hasRecordedSnapshotDuringDrag = false
let hasRecordedSnapshotDuringResize = false
let suppressNextBlockClick = false
let suppressClickTimer: ReturnType<typeof setTimeout> | null = null
let lastAutoScrollAt = 0
let offsetAnimationFrame: number | null = null

function clearSuppressClick() {
  suppressNextBlockClick = false
  if (suppressClickTimer !== null) {
    clearTimeout(suppressClickTimer)
    suppressClickTimer = null
  }
}

function scheduleSuppressClickReset() {
  if (suppressClickTimer !== null) {
    clearTimeout(suppressClickTimer)
  }
  suppressClickTimer = setTimeout(() => {
    suppressNextBlockClick = false
    suppressClickTimer = null
  }, 0)
}

const AUTO_SCROLL_X_TRIGGER_PX = 50
const AUTO_SCROLL_Y_TRIGGER_PX = 20
const AUTO_SCROLL_X_STEP_PX = 130
const AUTO_SCROLL_Y_STEP_PX = 30
const AUTO_SCROLL_INTERVAL_MS = 100
const DRAG_THRESHOLD_PX = 3

function animateOffsetTo(targetOffset: number) {
  const clampedTarget = Math.max(0, targetOffset)
  if (!Number.isFinite(clampedTarget)) {
    return
  }

  if (offsetAnimationFrame !== null) {
    cancelAnimationFrame(offsetAnimationFrame)
  }

  const startOffset = offset.value
  const delta = clampedTarget - startOffset
  if (Math.abs(delta) < 0.001) {
    offset.value = clampedTarget
    return
  }

  const startTime = performance.now()
  const duration = 120

  const step = (now: number) => {
    const progress = Math.min(1, (now - startTime) / duration)
    const eased = 1 - Math.pow(1 - progress, 3)
    offset.value = startOffset + delta * eased

    if (progress < 1) {
      offsetAnimationFrame = requestAnimationFrame(step)
    } else {
      offset.value = clampedTarget
      offsetAnimationFrame = null
    }
  }

  offsetAnimationFrame = requestAnimationFrame(step)
}

function maybeAutoScrollDuringDrag(
  clientX: number,
  clientY: number,
  measuredTimelineRect?: DOMRect,
  measuredTracksRect?: DOMRect
) {
  if ((!dragMode.value && !isBoxSelectingMode.value) || !timelineRef.value || !tracksRef.value) {
    return
  }

  const now = performance.now()
  if (now - lastAutoScrollAt < AUTO_SCROLL_INTERVAL_MS) {
    return
  }

  const timelineRect = measuredTimelineRect ?? timelineRef.value.getBoundingClientRect()
  const tracksRect = measuredTracksRect ?? tracksRef.value.getBoundingClientRect()
  let didScroll = false

  if (clientX <= timelineRect.left + AUTO_SCROLL_X_TRIGGER_PX) {
    animateOffsetTo(offset.value - AUTO_SCROLL_X_STEP_PX / scale.value)
    didScroll = true
  } else if (clientX >= timelineRect.right - AUTO_SCROLL_X_TRIGGER_PX) {
    animateOffsetTo(offset.value + AUTO_SCROLL_X_STEP_PX / scale.value)
    didScroll = true
  }

  if (clientY <= tracksRect.top + AUTO_SCROLL_Y_TRIGGER_PX) {
    const nextTop = Math.max(0, tracksRef.value.scrollTop - AUTO_SCROLL_Y_STEP_PX)
    if (nextTop !== tracksRef.value.scrollTop) {
      tracksRef.value.scrollTo({ top: nextTop, behavior: 'smooth' })
      didScroll = true
    }
  } else if (clientY >= tracksRect.bottom - AUTO_SCROLL_Y_TRIGGER_PX) {
    const maxScrollTop = Math.max(0, tracksRef.value.scrollHeight - tracksRef.value.clientHeight)
    const nextTop = Math.min(maxScrollTop, tracksRef.value.scrollTop + AUTO_SCROLL_Y_STEP_PX)
    if (nextTop !== tracksRef.value.scrollTop) {
      tracksRef.value.scrollTo({ top: nextTop, behavior: 'smooth' })
      didScroll = true
    }
  }

  if (didScroll) {
    lastAutoScrollAt = now
  }
}

function prepareDragCaches(selectedIds: string[]) {
  dragInitialStates.clear()
  dragPreviewItems.clear()
  draggingDanmakusMap.clear()
  draggingIdSet.clear()
  for (let i = 0; i < selectedIds.length; i++) {
    draggingIdSet.add(selectedIds[i])
  }

  const reactiveList = store.danmakus as any[]
  const rawList = toRaw(store.danmakus) as any[]
  const count = rawList.length
  const maxLayerIndex = Math.max(0, store.maxLayers - 1)
  const rawSnapPoints = new Float64Array(count * 2)
  let snapCount = 0
  let minStart = Infinity
  let minLayer = Infinity
  let maxLayer = -Infinity

  for (let i = 0; i < count; i++) {
    const rawItem = rawList[i]
    if (!rawItem || typeof rawItem !== 'object') continue
    const id = rawItem.id
    if (draggingIdSet.has(id)) {
      const startTime = Number.isFinite(rawItem.startTime) ? rawItem.startTime : 0
      const layer = Math.max(0, Math.min(maxLayerIndex, Number(rawItem.layer) || 0))
      const rawDur = Number(rawItem.animation?.duration)
      const duration = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 0
      const previewItem: TimelineDragPreviewItem = {
        danmaku: rawItem,
        initialStartTime: startTime,
        initialLayer: layer,
        initialDuration: duration
      }
      draggingDanmakusMap.set(id, reactiveList[i])
      dragInitialStates.set(id, previewItem)
      dragPreviewItems.set(id, previewItem)
      if (startTime < minStart) minStart = startTime
      if (layer < minLayer) minLayer = layer
      if (layer > maxLayer) maxLayer = layer
    } else if (Number.isFinite(rawItem.startTime)) {
      const rawDur = Number(rawItem.animation?.duration)
      const dur = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 0
      rawSnapPoints[snapCount++] = rawItem.startTime
      rawSnapPoints[snapCount++] = rawItem.startTime + dur
    }
  }

  dragMinInitialStartTime = Number.isFinite(minStart) ? minStart : 0
  dragMinInitialLayer = Number.isFinite(minLayer) ? minLayer : 0
  dragMaxInitialLayer = Number.isFinite(maxLayer) ? maxLayer : 0

  if (snapCount > 0) {
    const used = rawSnapPoints.subarray(0, snapCount)
    used.sort()
    let write = 1
    for (let i = 1; i < snapCount; i++) {
      if (used[i] !== used[write - 1]) {
        used[write++] = used[i]
      }
    }
    cachedSnapTargets = used.subarray(0, write)
  } else {
    cachedSnapTargets = new Float64Array(0)
  }

  dragCachesPrepared = true
}

function onBlockMouseDown(e: MouseEvent, d: any) {
  if (e.button !== 0) {
    return
  }
  clearSuppressClick()
  cancelPendingMoveFrame()

  const isCtrlPressed = e.ctrlKey || e.metaKey
  const isAltPressed = e.altKey
  // Ctrl按下时不进入拖动模式，让onSelect处理多选
  if (isCtrlPressed) {
    return
  }

  const timelineRect = timelineRef.value?.getBoundingClientRect()
  const tracksElement = tracksRef.value
  if (!timelineRect || !tracksElement || !Number.isFinite(scale.value) || scale.value <= 0) {
    return
  }

  const group = !isAltPressed ? store.getGroupByDanmakuId(d.id) : null
  if (isAltPressed) {
    store.selectDanmaku(d.id, false)
  } else if (group) {
    const allGroupSelected = group.danmakuIds.every((id) => selectedIdSet.value.has(id))
    if (!allGroupSelected) {
      store.selectGroup(group.id, false)
    }
  } else if (!selectedIdSet.value.has(d.id)) {
    store.selectDanmaku(d.id)
  }

  const selectedList = [...store.selectedIds]
  if (!selectedList.includes(d.id)) {
    return
  }

  // 若点击块或当前选中集合包含锁定轨道，允许选中但不启动拖动；仅在实际尝试拖动时提示
  if (store.isLayerLocked(d.layer)) {
    lockedDragNotice.value = {
      startX: e.pageX,
      startY: e.pageY,
      message: `轨道 ${store.getTrackDisplayName(d.layer)} 已锁定，无法拖动弹幕`,
      notified: false
    }
    return
  }
  const lockedItems = getLockedDanmakusFromIds(store.danmakus, selectedList, store.trackSettings)
  if (lockedItems.length > 0) {
    lockedDragNotice.value = {
      startX: e.pageX,
      startY: e.pageY,
      message: `所选弹幕包含已锁定轨道（${formatLockedTracksSummary(lockedItems, store.trackSettings)}），无法拖动`,
      notified: false
    }
    return
  }
  lockedDragNotice.value = null

  dragCachesPrepared = false
  dragPreview.value = null
  draggingBlock.value = d
  dragMode.value = 'move'
  hasRecordedSnapshotDuringDrag = false
  dragInteractionChanged.value = false
  snappedGuideTime.value = null
  lastAutoScrollAt = 0

  draggingIds.value = selectedList
  activeBlockId.value = d.id // 标记当前操作的弹幕块

  const tracksRect = tracksElement.getBoundingClientRect()
  const pointerTime = (e.clientX - timelineRect.left) / scale.value + offset.value
  dragOffsetMs.value = pointerTime - (Number(d.startTime) || 0)
  dragStartLayer.value = clampLayer(Math.floor((e.clientY - tracksRect.top + tracksElement.scrollTop) / rowHeight))

  // 记录全局鼠标位置（用于计算多选拖动的delta）
  dragStartPageX.value = e.pageX
  dragStartPageY.value = e.pageY
}

function commitDragPreview() {
  const preview = dragPreview.value
  if (!preview || draggingIds.value.length === 0) {
    return
  }
  for (let i = 0; i < draggingIds.value.length; i++) {
    const id = draggingIds.value[i]
    const d = draggingDanmakusMap.get(id)
    const initial = dragInitialStates.get(id)
    if (!d || !initial) continue

    const geom = resolveTimelineDragPreviewGeometry(initial, preview)
    if (preview.mode === 'move') {
      d.startTime = geom.startTime
      d.layer = geom.layer
    } else if (preview.mode === 'resize-left') {
      d.startTime = geom.startTime
      d.animation.duration = geom.duration
    } else {
      d.animation.duration = geom.duration
    }
  }
  store.markDanmakusDirty()
}

function finishBlockInteraction() {
  if (dragMoveRafId !== null && pendingPointerSnapshot && dragMode.value) {
    const lastPointer = pendingPointerSnapshot
    cancelPendingMoveFrame()
    applyBlockDragPointer(lastPointer)
  } else {
    cancelPendingMoveFrame()
  }

  const completedMode = dragMode.value
  const hadChanges = dragInteractionChanged.value

  if (hadChanges && completedMode) {
    let blockedByLockedTarget = false
    if (completedMode === 'move' && dragPreview.value) {
      const preview = dragPreview.value
      for (let i = 0; i < draggingIds.value.length; i += 1) {
        const id = draggingIds.value[i]
        const initial = dragInitialStates.get(id)
        if (!initial) continue
        const geom = resolveTimelineDragPreviewGeometry(initial, preview)
        if (geom.layer !== initial.initialLayer && store.isLayerLocked(geom.layer)) {
          blockedByLockedTarget = true
          notice.alert(
            `目标轨道 ${store.getTrackDisplayName(geom.layer)} 已锁定，无法将弹幕拖入锁定轨道`,
            'warn'
          )
          break
        }
      }
    }

    if (!blockedByLockedTarget) {
      commitDragPreview()
      dragPreview.value = null
      store.setTimelineDragPreview(null)
      historyManager.recordSnapshot(
        store.danmakus,
        completedMode === 'move' ? '拖动弹幕' : '调整弹幕时长'
      )
    } else {
      dragPreview.value = null
      store.setTimelineDragPreview(null)
    }
    suppressNextBlockClick = true
    scheduleSuppressClickReset()
  }

  if (offsetAnimationFrame !== null) {
    cancelAnimationFrame(offsetAnimationFrame)
    offsetAnimationFrame = null
  }

  dragMode.value = null
  draggingBlock.value = null
  activeBlockId.value = null
  draggingIds.value = []
  draggingDanmakusMap.clear()
  dragInitialStates.clear()
  dragPreviewItems.clear()
  draggingIdSet.clear()
  dragPreview.value = null
  store.setTimelineDragPreview(null)
  dragCachesPrepared = false
  cachedSnapTargets = new Float64Array(0)
  dragInteractionChanged.value = false
  snappedGuideTime.value = null
  snappedGuideSource.value = null
  hasRecordedSnapshotDuringDrag = false
  hasRecordedSnapshotDuringResize = false
}

const dragMode = ref<'move' | 'resize-left' | 'resize-right' | null>(null)
const draggingIds = ref<string[]>([])

// 记录拖动开始时的layer（用于正确处理滚动时的layer计算）
const dragStartLayer = ref(0)

// 框选相关
interface SelectionBox {
  visible: boolean
  anchorTime: number
  anchorLayer: number
  anchorClientX: number
  anchorClientY: number
  pointerClientX: number
  pointerClientY: number
}

const selectionBox = ref<SelectionBox>({
  visible: false,
  anchorTime: 0,
  anchorLayer: 0,
  anchorClientX: 0,
  anchorClientY: 0,
  pointerClientX: 0,
  pointerClientY: 0
})

// 框选相关
const isBoxSelectingMode = ref(false)

function clampLayer(layer: number) {
  return Math.max(0, Math.min(store.maxLayers - 1, layer))
}

function getTimeFromClientX(clientX: number) {
  const rect = timelineRef.value?.getBoundingClientRect()
  if (!rect || !Number.isFinite(scale.value) || scale.value <= 0) {
    return 0
  }

  const x = clientX - rect.left
  return roundTime(Math.max(0, x / scale.value + offset.value))
}

function getLayerFromClientY(clientY: number) {
  const tracksRect = tracksRef.value?.getBoundingClientRect()
  if (!tracksRect) {
    return 0
  }

  const y = clientY - tracksRect.top + tracksScrollTop.value
  return clampLayer(Math.floor(y / rowHeight))
}

const selectionRange = computed(() => {
  if (!selectionBox.value.visible) {
    return null
  }

  const pointerTime = getTimeFromClientX(selectionBox.value.pointerClientX)
  const pointerLayer = getLayerFromClientY(selectionBox.value.pointerClientY)

  return {
    minTime: Math.min(selectionBox.value.anchorTime, pointerTime),
    maxTime: Math.max(selectionBox.value.anchorTime, pointerTime),
    minLayer: Math.min(selectionBox.value.anchorLayer, pointerLayer),
    maxLayer: Math.max(selectionBox.value.anchorLayer, pointerLayer)
  }
})

const selectionBoxStyle = computed(() => {
  if (!selectionRange.value) {
    return null
  }

  return {
    left: (selectionRange.value.minTime - offset.value) * scale.value + 'px',
    top: selectionRange.value.minLayer * rowHeight + 'px',
    width: (selectionRange.value.maxTime - selectionRange.value.minTime) * scale.value + 'px',
    height: (selectionRange.value.maxLayer - selectionRange.value.minLayer + 1) * rowHeight + 'px'
  }
})

function resetSelectionBox() {
  selectionBox.value = {
    visible: false,
    anchorTime: 0,
    anchorLayer: 0,
    anchorClientX: 0,
    anchorClientY: 0,
    pointerClientX: 0,
    pointerClientY: 0
  }
}

function onSelect(e: MouseEvent, d: any) {
  if (suppressNextBlockClick) {
    clearSuppressClick()
    return
  }
  const multi = e.ctrlKey || e.metaKey
  const isAltPressed = e.altKey
  const group = !isAltPressed ? store.getGroupByDanmakuId(d.id) : null
  if (group) {
    store.selectGroup(group.id, multi)
  } else {
    store.selectDanmaku(d.id, multi)
  }
}

function onResizeStart(e: MouseEvent, d: any, side: 'left' | 'right') {
  if (e.button !== 0) {
    return
  }
  clearSuppressClick()
  cancelPendingMoveFrame()

  const timelineRect = timelineRef.value?.getBoundingClientRect()
  if (!timelineRect || !Number.isFinite(scale.value) || scale.value <= 0) {
    return
  }

  if (store.isLayerLocked(d.layer)) {
    notice.log(`轨道 ${store.getTrackDisplayName(d.layer)} 已锁定，无法调整弹幕时长`, 'warn')
    return
  }

  if (!selectedIdSet.value.has(d.id)) {
    const group = !e.altKey ? store.getGroupByDanmakuId(d.id) : null
    if (group) {
      store.selectGroup(group.id, false)
    } else {
      store.selectDanmaku(d.id)
    }
  }

  const selectedList = [...store.selectedIds]
  if (!selectedList.includes(d.id)) {
    return
  }

  const lockedItems = getLockedDanmakusFromIds(store.danmakus, selectedList, store.trackSettings)
  if (lockedItems.length > 0) {
    notice.log(
      `所选弹幕包含已锁定轨道（${formatLockedTracksSummary(lockedItems, store.trackSettings)}），无法调整时长`,
      'warn'
    )
    return
  }

  dragCachesPrepared = false
  dragPreview.value = null
  dragMode.value = side === 'left' ? 'resize-left' : 'resize-right'
  dragInteractionChanged.value = false
  hasRecordedSnapshotDuringResize = false
  snappedGuideTime.value = null
  lastAutoScrollAt = 0

  draggingIds.value = selectedList
  activeBlockId.value = d.id // 标记当前操作的弹幕块

  // 记录鼠标位置（用于计算resize的delta）
  dragStartPageX.value = e.pageX
  dragStartPageY.value = e.pageY
}

// 时间舍入函数，确保精度
function roundTime(time: number) {
  return Math.round(time)
}

const SNAP_DISTANCE_PX = 5
const MIN_BLOCK_DURATION = 10

function getSnapThresholdMs() {
  return SNAP_DISTANCE_PX / Math.max(MIN_SCALE, scale.value)
}

function findNearestSnapTarget(query: number): { target: number; dist: number; source: SnapTargetSource } | null {
  return findNearestCombinedSnapTarget(query, {
    sortedTargets: cachedSnapTargets,
    playheadMs: store.currentTime,
    markers: store.timelineMarkers,
    bpm: store.timelineBpm,
    scalePxPerMs: scale.value
  })
}

function snapRulerControlTime(
  rawTime: number,
  options?: { excludeMarkerId?: string; includePlayhead?: boolean }
): { time: number; guide: number | null; source: SnapTargetSource | null } {
  const threshold = getSnapThresholdMs()
  const markers = options?.excludeMarkerId
    ? store.timelineMarkers.filter((m) => m.id !== options.excludeMarkerId)
    : store.timelineMarkers
  const nearest = findNearestCombinedSnapTarget(rawTime, {
    playheadMs: options?.includePlayhead === false ? undefined : store.currentTime,
    markers,
    bpm: store.timelineBpm,
    scalePxPerMs: scale.value
  })
  if (nearest && nearest.dist <= threshold) {
    const snapped = roundTime(Math.max(0, nearest.target))
    return { time: snapped, guide: snapped, source: nearest.source }
  }
  return { time: roundTime(Math.max(0, rawTime)), guide: null, source: null }
}

function snapTime(time: number): { time: number; guide: number | null; source: SnapTargetSource | null } {
  const threshold = getSnapThresholdMs()
  const nearest = findNearestSnapTarget(time)

  if (nearest && nearest.dist <= threshold) {
    const snapped = roundTime(nearest.target)
    return { time: snapped, guide: snapped, source: nearest.source }
  }

  return { time: roundTime(time), guide: null, source: null }
}

function snapMoveStartTime(startTime: number, duration: number): { startTime: number; guide: number | null; source: SnapTargetSource | null } {
  const threshold = getSnapThresholdMs()
  const endTime = startTime + duration

  const startNearest = findNearestSnapTarget(startTime)
  const endNearest = findNearestSnapTarget(endTime)

  let snappedStartTime = startTime
  let minDistance = Infinity
  let matchedGuide: number | null = null
  let matchedSource: SnapTargetSource | null = null

  if (startNearest && startNearest.dist < minDistance) {
    minDistance = startNearest.dist
    snappedStartTime = startNearest.target
    matchedGuide = startNearest.target
    matchedSource = startNearest.source
  }

  if (endNearest && endNearest.dist < minDistance) {
    minDistance = endNearest.dist
    snappedStartTime = endNearest.target - duration
    matchedGuide = endNearest.target
    matchedSource = endNearest.source
  }

  if (minDistance <= threshold && matchedGuide !== null) {
    return {
      startTime: roundTime(Math.max(0, snappedStartTime)),
      guide: roundTime(matchedGuide),
      source: matchedSource
    }
  }

  return {
    startTime: roundTime(Math.max(0, startTime)),
    guide: null,
    source: null
  }
}

function applyBlockDragPointer(pointer: PendingPointerSnapshot) {
  if (!dragMode.value) return

  // 计算位移距离，防止极其微小的抖动误触发
  const dx = Math.abs(pointer.pageX - dragStartPageX.value)
  const dy = Math.abs(pointer.pageY - dragStartPageY.value)

  if (dragMode.value === 'move' && (dx > DRAG_THRESHOLD_PX || dy > DRAG_THRESHOLD_PX) && !hasRecordedSnapshotDuringDrag) {
    hasRecordedSnapshotDuringDrag = true
    dragInteractionChanged.value = true
  }

  if ((dragMode.value === 'resize-left' || dragMode.value === 'resize-right') && dx > DRAG_THRESHOLD_PX && !hasRecordedSnapshotDuringResize) {
    hasRecordedSnapshotDuringResize = true
    dragInteractionChanged.value = true
  }

  if (!dragInteractionChanged.value) {
    return
  }

  if (!dragCachesPrepared) {
    prepareDragCaches(draggingIds.value)
    if (!activeBlockId.value || !dragInitialStates.has(activeBlockId.value)) {
      finishBlockInteraction()
      return
    }
  }

  const tracksElement = tracksRef.value
  const currentTimeline = timelineRef.value
  if (!tracksElement || !currentTimeline || !Number.isFinite(scale.value) || scale.value <= 0) return
  const tracksRect = tracksElement.getBoundingClientRect()
  const timelineRect = currentTimeline.getBoundingClientRect()

  const x = pointer.clientX - timelineRect.left
  const y = pointer.clientY - tracksRect.top + tracksElement.scrollTop

  const rawTime = x / scale.value + offset.value
  const layer = clampLayer(Math.floor(y / rowHeight))

  if (dragMode.value === 'move') {
    const activeInitial = dragInitialStates.get(activeBlockId.value!)

    if (activeInitial) {
      const rawStartTime = Math.max(0, rawTime - dragOffsetMs.value)
      const snapped = snapMoveStartTime(rawStartTime, activeInitial.initialDuration)
      const proposedDeltaTime = snapped.startTime - activeInitial.initialStartTime
      const deltaTime = Math.max(-dragMinInitialStartTime, proposedDeltaTime)
      snappedGuideTime.value = deltaTime === proposedDeltaTime ? snapped.guide : null
      snappedGuideSource.value = deltaTime === proposedDeltaTime ? snapped.source : null

      const proposedDeltaLayer = layer - dragStartLayer.value
      const deltaLayer = Math.min(
        (store.maxLayers - 1) - dragMaxInitialLayer,
        Math.max(-dragMinInitialLayer, proposedDeltaLayer)
      )

      publishDragPreview('move', deltaTime, deltaLayer, 0)
    }
  }

  if (dragMode.value === 'resize-left') {
    const snapped = snapTime(Math.max(0, rawTime))
    const leftTime = Math.max(0, snapped.time)
    const activeInitial = dragInitialStates.get(activeBlockId.value!)

    if (activeInitial) {
      const end = activeInitial.initialStartTime + activeInitial.initialDuration
      const newStartTime = Math.min(leftTime, end - MIN_BLOCK_DURATION)
      const deltaStartTime = newStartTime - activeInitial.initialStartTime
      snappedGuideTime.value = newStartTime === leftTime ? snapped.guide : null
      snappedGuideSource.value = newStartTime === leftTime ? snapped.source : null

      publishDragPreview('resize-left', deltaStartTime, 0, 0)
    }
  }

  if (dragMode.value === 'resize-right') {
    const snapped = snapTime(Math.max(0, rawTime))
    const rightTime = Math.max(0, snapped.time)
    const activeInitial = dragInitialStates.get(activeBlockId.value!)

    if (activeInitial) {
      const activeEnd = activeInitial.initialStartTime + activeInitial.initialDuration
      const deltaDuration = rightTime - activeEnd
      const canSnap = activeInitial.initialDuration + deltaDuration >= MIN_BLOCK_DURATION
      snappedGuideTime.value = canSnap ? snapped.guide : null
      snappedGuideSource.value = canSnap ? snapped.source : null

      publishDragPreview('resize-right', 0, 0, deltaDuration)
    }
  }

  maybeAutoScrollDuringDrag(pointer.clientX, pointer.clientY, timelineRect, tracksRect)
}

function onMouseMove(e: MouseEvent) {
  if (lockedDragNotice.value) {
    if ((e.buttons & 1) === 0) {
      lockedDragNotice.value = null
    } else if (!lockedDragNotice.value.notified) {
      const dx = Math.abs(e.pageX - lockedDragNotice.value.startX)
      const dy = Math.abs(e.pageY - lockedDragNotice.value.startY)
      if (dx > DRAG_THRESHOLD_PX || dy > DRAG_THRESHOLD_PX) {
        lockedDragNotice.value.notified = true
        notice.log(lockedDragNotice.value.message, 'warn')
      }
    }
    return
  }

  if (
    (isBoxSelectingMode.value || dragging.value || dragMode.value || draggingMarkerId.value || draggingLoopHandle.value) &&
    (e.buttons & 1) === 0
  ) {
    onMouseUp(e)
    return
  }

  // 拖动 A-B 循环手柄
  if (draggingLoopHandle.value) {
    const rect = timelineRef.value?.getBoundingClientRect()
    if (!rect || !Number.isFinite(scale.value) || scale.value <= 0) return
    const rawTime = Math.max(0, (e.clientX - rect.left) / scale.value + offset.value)
    const snapped = snapRulerControlTime(rawTime)
    snappedGuideTime.value = snapped.guide
    snappedGuideSource.value = snapped.source

    if (draggingLoopHandle.value === 'start') {
      const maxStart = Math.max(0, store.timelineLoop.endMs - MIN_LOOP_SPAN_MS)
      const nextStart = Math.min(maxStart, snapped.time)
      store.setTimelineLoop({ startMs: nextStart })
    } else {
      const minEnd = store.timelineLoop.startMs + MIN_LOOP_SPAN_MS
      const nextEnd = Math.max(minEnd, snapped.time)
      store.setTimelineLoop({ endMs: nextEnd })
    }
    return
  }

  // 拖动时间轴标记
  if (draggingMarkerId.value) {
    const dx = Math.abs(e.clientX - markerDragStartClientX.value)
    if (!markerDragMoved.value && dx <= DRAG_THRESHOLD_PX) {
      return
    }
    markerDragMoved.value = true
    const rect = timelineRef.value?.getBoundingClientRect()
    if (!rect || !Number.isFinite(scale.value) || scale.value <= 0) return
    const rawTime = Math.max(0, (e.clientX - rect.left) / scale.value + offset.value)
    const snapped = snapRulerControlTime(rawTime, { excludeMarkerId: draggingMarkerId.value })
    snappedGuideTime.value = snapped.guide
    snappedGuideSource.value = snapped.source
    store.updateTimelineMarker(draggingMarkerId.value, { time: snapped.time })
    return
  }

  // 框选模式
  if (isBoxSelectingMode.value) {
    selectionBox.value.pointerClientX = e.clientX
    selectionBox.value.pointerClientY = e.clientY
    maybeAutoScrollDuringDrag(e.clientX, e.clientY)
    return
  }
  
  // 拖动播放头
  if (dragging.value && !dragMode.value) {
    updateTime(e)
    return
  }

  // 拖动弹幕块（按动画帧合并高频 mousemove）
  if (!dragMode.value) return

  pendingPointerSnapshot = {
    clientX: e.clientX,
    clientY: e.clientY,
    pageX: e.pageX,
    pageY: e.pageY
  }

  if (dragMoveRafId === null) {
    dragMoveRafId = requestAnimationFrame(() => {
      dragMoveRafId = null
      const snapshot = pendingPointerSnapshot
      pendingPointerSnapshot = null
      if (snapshot && dragMode.value) {
        applyBlockDragPointer(snapshot)
      }
    })
  }
}

function onMouseUp(e?: MouseEvent) {
  lockedDragNotice.value = null

  if (draggingLoopHandle.value) {
    draggingLoopHandle.value = null
    snappedGuideTime.value = null
    snappedGuideSource.value = null
    return
  }

  if (draggingMarkerId.value) {
    const markerId = draggingMarkerId.value
    const didMove = markerDragMoved.value
    draggingMarkerId.value = null
    markerDragMoved.value = false
    snappedGuideTime.value = null
    snappedGuideSource.value = null

    if (!didMove) {
      const marker = store.timelineMarkers.find((m) => m.id === markerId)
      if (marker) {
        store.setTime(marker.time)
        openMarkerPopover(marker, false)
      }
    }
    return
  }
  // 框选模式处理
  if (isBoxSelectingMode.value) {
    isBoxSelectingMode.value = false
    const range = selectionRange.value
    
    // 找出被选中的弹幕
    const selectedInBox: string[] = []
    if (range) {
      store.danmakus.forEach((d: any) => {
        const blockStart = d.startTime
        const blockEnd = d.startTime + d.animation.duration
        const intersectsTime = blockEnd > range.minTime && blockStart < range.maxTime
        const intersectsLayer = d.layer >= range.minLayer && d.layer <= range.maxLayer

        if (intersectsTime && intersectsLayer) {
          selectedInBox.push(d.id)
        }
      })
    }
    
    // 更新选中状态：若ctrl键按下则toggle，否则替换
    const isCtrlPressed = e?.ctrlKey || e?.metaKey
    if (selectedInBox.length > 0) {
      if (isCtrlPressed) {
        // Ctrl按下时：toggle模式 - 如果弹幕已选中则取消，如果未选中则添加
        const result = new Set(store.selectedIds)
        selectedInBox.forEach(id => {
          if (result.has(id)) {
            result.delete(id)
          } else {
            result.add(id)
          }
        })
        store.selectedIds = Array.from(result)
      } else {
        // Ctrl未按下：替换选择
        store.selectedIds = selectedInBox
      }
    }
    
    resetSelectionBox()
    if (offsetAnimationFrame !== null) {
      cancelAnimationFrame(offsetAnimationFrame)
      offsetAnimationFrame = null
    }
    return
  }
  
  dragging.value = false
  if (dragMode.value) {
    finishBlockInteraction()
  }
}
</script>

<style scoped>
.timeline-shell {
  --timeline-ruler-height: 26px;
  display: flex;
  flex-direction: row;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #1a1a1a;
}

.track-header-rail {
  width: 176px;
  flex-shrink: 0;
  background: #1e1e1e;
  border-right: 1px solid #3a3a3a;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transition: width 0.14s ease;
}

.track-header-rail.collapsed {
  width: 38px;
}

.track-rail-top {
  height: var(--timeline-ruler-height);
  background: #2b2b2b;
  border-bottom: 1px solid #444;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px 4px 0 4px;
  box-sizing: content-box;
  flex-shrink: 0;
}

.rail-icon-btn {
  width: 20px;
  height: 16px;
  padding: 0;
  border: 1px solid #444;
  border-radius: 3px;
  background: #252525;
  color: #ccc;
  font-size: 11px;
  line-height: 1;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.rail-icon-btn:hover {
  background: #383838;
  color: #fff;
}

.rail-title {
  font-size: 11px;
  color: #aaa;
  font-weight: 600;
  margin-left: 2px;
}

.rail-global-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 3px;
}

.rail-reset-btn {
  width: 20px;
  height: 18px;
  padding: 0;
  font-size: 10px;
  line-height: 1;
  border-radius: 3px;
  border: 1px solid #3c3c3c;
  background: #232323;
  color: #777;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.rail-reset-btn svg,
.track-ctrl-btn svg {
  width: 12px;
  height: 12px;
  display: block;
  pointer-events: none;
}

.rail-reset-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

.rail-reset-btn.active.hide {
  background: rgba(255, 183, 77, 0.25);
  border-color: #ffb74d;
  color: #ffe0b2;
}

.rail-reset-btn.active.solo {
  background: rgba(100, 181, 246, 0.25);
  border-color: #64b5f6;
  color: #bbdefb;
}

.rail-reset-btn.active.lock {
  background: rgba(229, 115, 115, 0.28);
  border-color: #e57373;
  color: #ffcdd2;
}

.track-rail-body {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  background: #1b1b1b;
}

.track-header-row {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 0 5px;
  box-sizing: border-box;
  border-bottom: 1px solid #282828;
  border-left: 3px solid transparent;
  background: #1e1e1e;
  font-size: 11.5px;
  color: #d0d0d0;
}

.track-header-row:hover {
  background: #252525;
}

.track-header-row.locked {
  background-image: repeating-linear-gradient(
    -45deg,
    rgba(229, 115, 115, 0.08) 0 5px,
    transparent 5px 10px
  );
}

.track-header-row.hiddenTrack {
  opacity: 0.55;
}

.track-header-row.solo {
  background-color: rgba(100, 181, 246, 0.09);
}

.collapsed-track-cell {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  cursor: pointer;
}

.collapsed-track-idx {
  font-size: 10px;
  font-family: 'Consolas', monospace;
  color: #bbb;
  line-height: 1;
}

.collapsed-status-dots {
  display: flex;
  gap: 2px;
}

.collapsed-status-dots .dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  display: block;
}

.collapsed-status-dots .dot.hide { background: #ffb74d; }
.collapsed-status-dots .dot.solo { background: #64b5f6; }
.collapsed-status-dots .dot.lock { background: #e57373; }

.track-color-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.25);
  padding: 0;
  cursor: pointer;
  flex-shrink: 0;
}

.track-color-dot:hover {
  transform: scale(1.15);
}

.track-name-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: text;
  font-size: 11.5px;
}

.track-rename-input {
  flex: 1;
  min-width: 0;
  height: 20px;
  padding: 0 4px;
  background: #141414;
  color: #fff;
  border: 1px solid #64b5f6;
  border-radius: 3px;
  font-size: 11.5px;
  outline: none;
  box-sizing: border-box;
}

.track-row-controls {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.track-ctrl-btn {
  width: 20px;
  height: 20px;
  padding: 0;
  border-radius: 3px;
  border: 1px solid #353535;
  background: #252525;
  color: #8c8c8c;
  font-size: 10.5px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.12s ease;
}

.track-ctrl-btn:hover {
  background: #333;
  color: #e0e0e0;
}

.track-ctrl-btn.active.hide {
  background: rgba(255, 183, 77, 0.28);
  border-color: #ffb74d;
  color: #ffe0b2;
}

.track-ctrl-btn.active.solo {
  background: rgba(100, 181, 246, 0.3);
  border-color: #64b5f6;
  color: #e3f2fd;
}

.track-ctrl-btn.active.lock {
  background: rgba(229, 115, 115, 0.32);
  border-color: #e57373;
  color: #ffebee;
}

.track-color-popover {
  position: fixed;
  z-index: 1200;
  background: #252525;
  border: 1px solid #444;
  border-radius: 6px;
  padding: 8px;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.6);
  display: flex;
  flex-direction: column;
  gap: 7px;
  width: 164px;
  box-sizing: border-box;
}

.palette-swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  align-items: center;
}

.palette-custom-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.palette-custom-picker {
  width: 28px;
  height: 24px;
  padding: 1px;
  border: 1px solid #4a4a4a;
  border-radius: 4px;
  background: #181818;
  cursor: pointer;
  flex-shrink: 0;
}

.palette-hex-input {
  flex: 1;
  min-width: 0;
  height: 24px;
  padding: 0 6px;
  border: 1px solid #444;
  border-radius: 4px;
  background: #181818;
  color: #e4e4e4;
  font-family: 'Consolas', monospace;
  font-size: 11px;
  outline: none;
  box-sizing: border-box;
}

.palette-hex-input:focus {
  border-color: #64b5f6;
}

.palette-swatch {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 2px solid transparent;
  padding: 0;
  cursor: pointer;
}

.palette-swatch.active,
.palette-swatch:hover {
  border-color: #fff;
}

.palette-clear-btn {
  width: 100%;
  margin-top: 2px;
  padding: 3px 6px;
  border-radius: 3px;
  border: 1px solid #444;
  background: #2f2f2f;
  color: #ccc;
  font-size: 11px;
  cursor: pointer;
}

.palette-clear-btn:hover {
  background: #3d3d3d;
  color: #fff;
}

.timeline {
  --timeline-ruler-height: 26px;
  position: relative;
  flex: 1;
  min-width: 0;
  height: 100%;
  background: #222;
  user-select: none;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* 刻度 */
.ruler {
  position: relative;
  height: var(--timeline-ruler-height);
  background: #333;
  border-bottom: 1px solid #444;
  overflow: hidden;
  flex-shrink: 0;
  z-index: 4;
}

/* A-B 循环标尺区域 */
.loop-region {
  position: absolute;
  top: 0;
  bottom: 0;
  background: rgba(100, 181, 246, 0.18);
  border-top: 2px solid #64b5f6;
  z-index: 1;
  cursor: pointer;
}

.loop-region.active {
  background: rgba(76, 175, 80, 0.28);
  border-top-color: #4caf50;
}

.loop-handle {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 10px;
  transform: translateX(-50%);
  cursor: ew-resize;
  z-index: 6;
  display: flex;
  align-items: flex-start;
  justify-content: center;
}

.loop-handle::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 50%;
  width: 2px;
  transform: translateX(-50%);
  background: #64b5f6;
}

.loop-handle.active::after {
  background: #4caf50;
}

.loop-handle-tag {
  position: relative;
  z-index: 1;
  font-size: 9px;
  font-weight: 700;
  line-height: 12px;
  padding: 0 3px;
  border-radius: 0 0 2px 2px;
  background: #64b5f6;
  color: #111;
  pointer-events: none;
}

.loop-handle.active .loop-handle-tag {
  background: #4caf50;
  color: #fff;
}

.loop-track-overlay {
  position: absolute;
  top: var(--timeline-ruler-height);
  bottom: 0;
  background: rgba(76, 175, 80, 0.06);
  border-left: 1px dashed rgba(76, 175, 80, 0.5);
  border-right: 1px dashed rgba(76, 175, 80, 0.5);
  box-sizing: border-box;
  pointer-events: none;
  z-index: 1;
}

/* BPM 节拍网格 */
.bpm-bar-label {
  position: absolute;
  bottom: 2px;
  color: rgba(100, 181, 246, 0.72);
  font-size: 9px;
  font-family: monospace;
  line-height: 1;
  pointer-events: none;
  z-index: 2;
}

.beat-grid-layer {
  position: absolute;
  top: var(--timeline-ruler-height);
  bottom: 0;
  left: 0;
  right: 0;
  pointer-events: none;
  z-index: 1;
  overflow: hidden;
}

.beat-grid-line {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
}

.beat-grid-line.beat-bar {
  background: rgba(100, 181, 246, 0.28);
}

.beat-grid-line.beat-segment-start {
  width: 1.5px;
  background: rgba(77, 208, 225, 0.72);
}

.bpm-segment-flag {
  position: absolute;
  top: 13px;
  transform: translateX(1px);
  padding: 0 5px;
  height: 13px;
  border: 1px solid rgba(77, 208, 225, 0.55);
  border-radius: 3px;
  background: rgba(14, 48, 56, 0.88);
  color: #80deea;
  opacity: 0.8;
  font-family: 'Consolas', monospace;
  font-size: 9px;
  line-height: 11px;
  white-space: nowrap;
  max-width: 130px;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  z-index: 4;
}

.bpm-segment-flag:hover {
  background: rgba(20, 74, 86, 0.96);
  color: #e0f7fa;
  border-color: #4dd0e1;
  opacity: 1;
  z-index: 8;
}

.beat-grid-line.beat-beat {
  background: rgba(255, 255, 255, 0.1);
}

.beat-grid-line.beat-sub {
  background: rgba(255, 255, 255, 0.045);
}

/* 时间轴标记 */
.marker-flag {
  position: absolute;
  bottom: 0;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  transform: translateX(-5px);
  cursor: grab;
  z-index: 7;
  height: 15px;
}

.marker-flag:active {
  cursor: grabbing;
}

.marker-pin {
  width: 10px;
  height: 12px;
  background: var(--marker-color, #ffb74d);
  clip-path: polygon(0 0, 100% 0, 100% 62%, 50% 100%, 0 62%);
  flex-shrink: 0;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.6);
}

.marker-flag.editing .marker-pin {
  filter: brightness(1.2);
  outline: 1px solid #fff;
}

.marker-label {
  max-width: 84px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 10px;
  line-height: 13px;
  padding: 0 4px;
  border-radius: 2px;
  background: rgba(26, 26, 26, 0.85);
  color: #f0f0f0;
  border: 1px solid var(--marker-color, #ffb74d);
  pointer-events: none;
}

.marker-guide-layer {
  position: absolute;
  top: var(--timeline-ruler-height);
  bottom: 0;
  left: 0;
  right: 0;
  pointer-events: none;
  z-index: 1;
  overflow: hidden;
}

.marker-guide-line {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 0;
  border-left: 1px dashed #ffb74d;
  opacity: 0.4;
}

/* 标记快速编辑弹窗 */
.marker-popover {
  position: fixed;
  width: 260px;
  background: #252525;
  border: 1px solid #444;
  border-radius: 6px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6);
  padding: 10px;
  z-index: 1200;
  color: #e0e0e0;
  font-size: 12px;
  box-sizing: border-box;
}

.marker-popover-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  font-weight: 600;
  color: #f0f0f0;
}

.marker-popover-close {
  background: transparent;
  border: none;
  color: #aaa;
  cursor: pointer;
  font-size: 16px;
  line-height: 1;
  padding: 0 4px;
}

.marker-popover-close:hover {
  color: #fff;
}

.marker-popover-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.marker-popover-row label {
  width: 52px;
  flex-shrink: 0;
  color: #b0b0b0;
  font-size: 11px;
}

.marker-popover-input {
  flex: 1;
  min-width: 0;
  background: #1a1a1a;
  color: #fff;
  border: 1px solid #444;
  border-radius: 3px;
  padding: 4px 6px;
  font-size: 12px;
  outline: none;
}

.marker-popover-input:focus {
  border-color: #64b5f6;
}

.marker-color-presets {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.marker-color-dot {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2px solid transparent;
  padding: 0;
  cursor: pointer;
}

.marker-color-dot.active {
  border-color: #fff;
}

.marker-color-custom {
  width: 20px;
  height: 18px;
  padding: 0;
  border: 1px solid #444;
  border-radius: 3px;
  background: #1a1a1a;
  cursor: pointer;
}

.marker-popover-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
  margin-top: 8px;
}

.marker-btn {
  padding: 4px 8px;
  background: #333;
  color: #e0e0e0;
  border: 1px solid #4a4a4a;
  border-radius: 3px;
  cursor: pointer;
  font-size: 11px;
}

.marker-btn:hover {
  background: #404040;
  color: #fff;
}

.marker-btn-primary {
  background: #2e7d32;
  border-color: #4caf50;
  color: #fff;
}

.marker-btn-primary:hover {
  background: #388e3c;
}

.marker-btn-danger {
  background: #5c2018;
  border-color: #8a2e24;
  color: #ffb3b3;
}

.marker-btn-danger:hover {
  background: #7a2820;
  color: #fff;
}

/* 基础刻度线（子刻度） */
.tick {
  position: absolute;
  bottom: 0;
  width: 1px;
  height: 10px;
  background: #555;
}

/* 主刻度线 */
.tick.major {
  height: 20px;
  background: #888;
}

/* 刻度数字 */
.tick-label {
  position: absolute;
  top: -2px;
  left: 4px;
  color: #aaa;
  font-size: 10px;
  font-family: monospace;
  white-space: nowrap;
  pointer-events: none; /* 防止文字干扰鼠标事件 */
}

/* 播放头 */
.playhead {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 2px;
  background: red;
  z-index: 10;
  pointer-events: none;
  will-change: transform;
}

.snap-guide {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 0;
  border-left: 1px dashed #4fc3f7;
  z-index: 10;
  pointer-events: none;
}

.snap-guide.snap-source-marker {
  border-left-color: #ffb74d;
}

.snap-guide.snap-source-bpm {
  border-left-color: #4caf50;
}

/* 轨道 */
.tracks {
  position: relative;
  flex: 1;
  overflow-y: scroll;
  overflow-x: hidden;
  scrollbar-gutter: stable;
  z-index: 2;
}

.track-row-bg {
  position: absolute;
  left: 0;
  right: 0;
  pointer-events: none;
  z-index: 1;
  border-bottom: 1px solid rgba(255, 255, 255, 0.04);
  box-sizing: border-box;
}

.track-row-bg.locked {
  background: repeating-linear-gradient(
    -45deg,
    rgba(229, 115, 115, 0.08) 0 6px,
    rgba(20, 20, 20, 0.14) 6px 12px
  );
}

.track-row-bg.hiddenTrack {
  background-color: rgba(0, 0, 0, 0.25);
}

.block {
  position: absolute;
  height: 28px;
  color: white;
  font-size: 12px;
  overflow: hidden;
  border-radius: 2px;
  clip-path: inset(0);
  outline: 2px solid #d8d8d8;
  outline-offset: -2px;
  z-index: 6;
}

.block.locked {
  cursor: not-allowed;
  outline-style: dashed;
  outline-color: rgba(239, 154, 154, 0.85);
}

.block.hiddenTrack {
  opacity: 0.42;
}

.block-group-bar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 3px;
  pointer-events: none;
  z-index: 2;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.45);
}

.block-text {
  position: absolute;
  top: 0;
  height: 100%;
  line-height: 28px;
  white-space: nowrap;
  padding: 0 6px;
  pointer-events: none;
}

.block.selected {
  outline: 2px solid yellow;
  z-index: 9;
}

.handle {
  position: absolute;
  width: 6px;
  top: 0;
  bottom: 0;
  background: #fff;
  cursor: ew-resize;
  opacity: 0;
  transition: opacity 0.2s;
}

.block:hover .handle {
  opacity: 1;
}

.handle.left {
  left: 0;
}

.handle.right {
  right: 0;
}

.scrollbar-spacer {
  position: relative;
  pointer-events: none;
}

.selection-box {
  position: absolute;
  background: rgba(100, 200, 255, 0.3);
  border: 2px solid rgba(100, 200, 255, 0.9);
  pointer-events: none;
  z-index: 11;
}
</style>
