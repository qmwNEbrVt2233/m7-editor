<template>
  <div class="speed-curve-editor">
    <div class="curve-presets">
      <button
        v-for="preset in SPEED_CURVE_PRESETS"
        :key="preset.id"
        type="button"
        class="curve-preset-btn"
        :class="{ active: activePreset === preset.id }"
        @click="applyPreset(preset.id)"
      >
        {{ preset.label }}
      </button>
    </div>

    <div class="curve-canvas-wrap">
      <svg
        ref="svgRef"
        class="curve-svg"
        :viewBox="`0 0 ${VIEW_W} ${VIEW_H}`"
        preserveAspectRatio="none"
        @pointerdown="onSvgPointerDown"
        @pointermove="onSvgPointerMove"
        @pointerup="onSvgPointerUp"
        @pointercancel="onSvgPointerUp"
        @dblclick.prevent="onSvgDoubleClick"
        @contextmenu.prevent="onSvgContextMenu"
      >
        <!-- Background & [0,1] progress band -->
        <rect x="0" y="0" :width="VIEW_W" :height="VIEW_H" fill="#15161b" rx="4" />
        <rect
          :x="PAD_L"
          :y="mapY(1)"
          :width="PLOT_W"
          :height="Math.max(1, mapY(0) - mapY(1))"
          fill="rgba(255, 255, 255, 0.025)"
        />

        <!-- Vertical grid lines (25%, 50%, 75%) -->
        <line
          v-for="gx in [0.25, 0.5, 0.75]"
          :key="`gx-${gx}`"
          :x1="mapX(gx)"
          :y1="PAD_T"
          :x2="mapX(gx)"
          :y2="VIEW_H - PAD_B"
          stroke="rgba(255,255,255,0.06)"
          stroke-width="1"
        />

        <!-- Horizontal grid lines -->
        <line
          v-for="gy in [0.25, 0.5, 0.75]"
          :key="`gy-${gy}`"
          :x1="PAD_L"
          :y1="mapY(gy)"
          :x2="VIEW_W - PAD_R"
          :y2="mapY(gy)"
          stroke="rgba(255,255,255,0.05)"
          stroke-width="1"
        />

        <!-- Y=0 and Y=1 reference bounds -->
        <line
          :x1="PAD_L"
          :y1="mapY(1)"
          :x2="VIEW_W - PAD_R"
          :y2="mapY(1)"
          stroke="rgba(100,181,246,0.32)"
          stroke-dasharray="4 3"
          stroke-width="1"
        />
        <line
          :x1="PAD_L"
          :y1="mapY(0)"
          :x2="VIEW_W - PAD_R"
          :y2="mapY(0)"
          stroke="rgba(100,181,246,0.32)"
          stroke-dasharray="4 3"
          stroke-width="1"
        />

        <!-- Diagonal linear reference -->
        <line
          :x1="mapX(0)"
          :y1="mapY(0)"
          :x2="mapX(1)"
          :y2="mapY(1)"
          stroke="rgba(255,255,255,0.1)"
          stroke-dasharray="3 4"
          stroke-width="1"
        />

        <!-- Instantaneous speed magnitude backdrop -->
        <path
          v-if="speedAreaPath"
          :d="speedAreaPath"
          fill="rgba(76, 175, 80, 0.14)"
          stroke="rgba(76, 175, 80, 0.34)"
          stroke-width="1"
        />

        <!-- Main cubic Bezier progress curve -->
        <path
          :d="curveSvgPath"
          fill="none"
          stroke="#64b5f6"
          stroke-width="2.2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />

        <!-- Tangent handles -->
        <g v-for="(node, idx) in normalizedNodes" :key="`h-${idx}`">
          <template v-if="idx > 0">
            <line
              :x1="mapX(node.x)"
              :y1="mapY(node.y)"
              :x2="mapX(node.handleIn.x)"
              :y2="mapY(node.handleIn.y)"
              :stroke="idx === selectedIndex ? 'rgba(100,181,246,0.85)' : 'rgba(155,168,185,0.38)'"
              stroke-dasharray="3 2"
              stroke-width="1"
            />
            <circle
              :cx="mapX(node.handleIn.x)"
              :cy="mapY(node.handleIn.y)"
              r="4.2"
              :fill="idx === selectedIndex ? '#64b5f6' : '#7a8799'"
              stroke="#121318"
              stroke-width="1.2"
              class="drag-handle"
            />
          </template>
          <template v-if="idx < normalizedNodes.length - 1">
            <line
              :x1="mapX(node.x)"
              :y1="mapY(node.y)"
              :x2="mapX(node.handleOut.x)"
              :y2="mapY(node.handleOut.y)"
              :stroke="idx === selectedIndex ? 'rgba(100,181,246,0.85)' : 'rgba(155,168,185,0.38)'"
              stroke-dasharray="3 2"
              stroke-width="1"
            />
            <circle
              :cx="mapX(node.handleOut.x)"
              :cy="mapY(node.handleOut.y)"
              r="4.2"
              :fill="idx === selectedIndex ? '#64b5f6' : '#7a8799'"
              stroke="#121318"
              stroke-width="1.2"
              class="drag-handle"
            />
          </template>
        </g>

        <!-- Playhead indicator -->
        <g v-if="playheadProgress !== undefined">
          <line
            :x1="mapX(clampedPlayhead)"
            :y1="PAD_T"
            :x2="mapX(clampedPlayhead)"
            :y2="VIEW_H - PAD_B"
            stroke="rgba(255, 107, 107, 0.72)"
            stroke-width="1.2"
          />
          <circle
            :cx="mapX(clampedPlayhead)"
            :cy="mapY(playheadY)"
            r="4.2"
            fill="#ff6b6b"
            stroke="#fff"
            stroke-width="1.2"
          />
        </g>

        <!-- Anchor nodes -->
        <g v-for="(node, idx) in normalizedNodes" :key="`n-${idx}`">
          <circle
            :cx="mapX(node.x)"
            :cy="mapY(node.y)"
            :r="idx === selectedIndex ? 6.2 : 5"
            :fill="idx === selectedIndex ? '#4caf50' : idx === 0 || idx === normalizedNodes.length - 1 ? '#ffd166' : '#e4e8f0'"
            stroke="#101216"
            stroke-width="1.6"
            class="drag-anchor"
          />
        </g>

        <!-- Axis labels -->
        <text :x="PAD_L - 4" :y="mapY(1) + 3" class="axis-label" text-anchor="end">1.0</text>
        <text :x="PAD_L - 4" :y="mapY(0) + 3" class="axis-label" text-anchor="end">0.0</text>
        <text :x="PAD_L" :y="VIEW_H - 4" class="axis-label" text-anchor="start">0%</text>
        <text :x="mapX(0.5)" :y="VIEW_H - 4" class="axis-label" text-anchor="middle">时间</text>
        <text :x="VIEW_W - PAD_R" :y="VIEW_H - 4" class="axis-label" text-anchor="end">100%</text>
      </svg>
    </div>

    <div class="curve-toolbar">
      <div class="curve-toolbar-left">
        <button type="button" class="mini-btn" title="在当前区间中点插入新控制节点" @click="insertNodeAtMidpoint">
          + 插点
        </button>
        <button
          type="button"
          class="mini-btn"
          :disabled="!canDeleteSelected"
          title="删除选中中间节点（也可右键节点删除）"
          @click="deleteSelectedNode"
        >
          删点
        </button>
        <button type="button" class="mini-btn" title="上下翻转进度 (1 - P)" @click="invertProgress">
          翻转
        </button>
        <label v-if="isInteriorSelected" class="inline-check">
          <input
            type="checkbox"
            :checked="Boolean(selectedNode?.broken)"
            @change="toggleSelectedBroken(($event.target as HTMLInputElement).checked)"
          />
          <span>折角</span>
        </label>
      </div>
      <span class="curve-node-count">{{ normalizedNodes.length }} 节点</span>
    </div>

    <div v-if="selectedNode" class="node-inspector">
      <span class="node-tag">
        {{ selectedIndex === 0 ? '起点 S' : selectedIndex === normalizedNodes.length - 1 ? '终点 E' : `节点 #${selectedIndex + 1}` }}
      </span>
      <label class="inspector-field">
        <span>T</span>
        <input
          type="number"
          step="0.01"
          min="0"
          max="1"
          :disabled="!isInteriorSelected"
          :value="Number(selectedNode.x.toFixed(3))"
          @change="onManualNodeChange('x', Number(($event.target as HTMLInputElement).value))"
        />
      </label>
      <label class="inspector-field">
        <span>P</span>
        <input
          type="number"
          step="0.05"
          min="-0.5"
          max="1.5"
          :value="Number(selectedNode.y.toFixed(3))"
          @change="onManualNodeChange('y', Number(($event.target as HTMLInputElement).value))"
        />
      </label>
      <span class="inspector-hint">双击曲线加点 · Alt 拖柄打断对称</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  clamp,
  clamp01,
  createSpeedCurvePreset,
  evaluateSpeedCurve,
  evaluateSpeedCurveDerivative,
  normalizeSpeedCurveNodes,
  sampleSpeedCurvePolyline,
  splitSpeedCurveAt,
  type SpeedCurveNode,
  type SpeedCurvePresetId,
} from '@/utils/animation/animationBaker'

const SPEED_CURVE_PRESETS: ReadonlyArray<{ id: SpeedCurvePresetId; label: string }> = [
  { id: 'linear', label: '匀速' },
  { id: 'ease-in', label: '缓入' },
  { id: 'ease-out', label: '缓出' },
  { id: 'ease-in-out', label: '缓入缓出' },
  { id: 'burst-hold', label: '急停再加速' },
  { id: 'bounce', label: '弹性回弹' },
  { id: 'ping-pong', label: '往返折返' },
  { id: 'steps', label: '阶梯停顿' },
]

const VIEW_W = 360
const VIEW_H = 166
const PAD_L = 30
const PAD_R = 12
const PAD_T = 14
const PAD_B = 18
const PLOT_W = VIEW_W - PAD_L - PAD_R
const PLOT_H = VIEW_H - PAD_T - PAD_B

const props = defineProps<{
  modelValue: SpeedCurveNode[]
  playheadProgress?: number
  activePreset?: SpeedCurvePresetId | ''
}>()

const emit = defineEmits<{
  'update:modelValue': [nodes: SpeedCurveNode[]]
  'preset-applied': [preset: SpeedCurvePresetId]
  'curve-edited': []
}>()

const svgRef = ref<SVGSVGElement | null>(null)
const selectedIndex = ref(0)

const normalizedNodes = computed(() => normalizeSpeedCurveNodes(props.modelValue))

watch(
  () => normalizedNodes.value.length,
  (len) => {
    if (selectedIndex.value >= len) {
      selectedIndex.value = Math.max(0, len - 1)
    }
  }
)

const yRange = computed(() => {
  let minY = -0.22
  let maxY = 1.22
  for (const n of normalizedNodes.value) {
    minY = Math.min(minY, n.y - 0.1, n.handleIn.y - 0.05, n.handleOut.y - 0.05)
    maxY = Math.max(maxY, n.y + 0.1, n.handleIn.y + 0.05, n.handleOut.y + 0.05)
  }
  return {
    min: clamp(minY, -0.8, -0.2),
    max: clamp(maxY, 1.2, 1.8),
  }
})

function mapX(t: number): number {
  return PAD_L + clamp01(t) * PLOT_W
}

function mapY(y: number): number {
  const { min, max } = yRange.value
  const frac = (y - min) / Math.max(0.01, max - min)
  return PAD_T + (1 - frac) * PLOT_H
}

function unmapX(sx: number): number {
  return clamp01((sx - PAD_L) / PLOT_W)
}

function unmapY(sy: number): number {
  const { min, max } = yRange.value
  const frac = 1 - (sy - PAD_T) / PLOT_H
  return clamp(min + frac * (max - min), -0.5, 1.5)
}

const curveSvgPath = computed(() => {
  const pts = sampleSpeedCurvePolyline(normalizedNodes.value, 24)
  if (pts.length < 2) return ''
  return pts
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${mapX(p.x).toFixed(2)} ${mapY(p.y).toFixed(2)}`)
    .join(' ')
})

const speedAreaPath = computed(() => {
  const samples = 48
  const speeds: number[] = new Array(samples + 1)
  let maxSpd = 0.001
  for (let i = 0; i <= samples; i += 1) {
    const spd = Math.abs(evaluateSpeedCurveDerivative(normalizedNodes.value, i / samples))
    speeds[i] = spd
    if (spd > maxSpd) maxSpd = spd
  }
  const baseY = mapY(0)
  const capH = Math.max(8, (mapY(0) - mapY(1)) * 0.45)
  const parts: string[] = [`M ${mapX(0).toFixed(2)} ${baseY.toFixed(2)}`]
  for (let i = 0; i <= samples; i += 1) {
    const sx = mapX(i / samples)
    const sy = baseY - Math.min(1, speeds[i] / Math.max(2.5, maxSpd)) * capH
    parts.push(`L ${sx.toFixed(2)} ${sy.toFixed(2)}`)
  }
  parts.push(`L ${mapX(1).toFixed(2)} ${baseY.toFixed(2)} Z`)
  return parts.join(' ')
})

const clampedPlayhead = computed(() => clamp01(props.playheadProgress ?? 0))
const playheadY = computed(() => evaluateSpeedCurve(normalizedNodes.value, clampedPlayhead.value))

const selectedNode = computed(() => normalizedNodes.value[selectedIndex.value] ?? null)
const isInteriorSelected = computed(
  () => selectedIndex.value > 0 && selectedIndex.value < normalizedNodes.value.length - 1
)
const canDeleteSelected = computed(
  () => normalizedNodes.value.length > 2 && isInteriorSelected.value
)

function cloneNodes(nodes: readonly SpeedCurveNode[]): SpeedCurveNode[] {
  return nodes.map((n) => ({
    x: n.x,
    y: n.y,
    handleIn: { x: n.handleIn.x, y: n.handleIn.y },
    handleOut: { x: n.handleOut.x, y: n.handleOut.y },
    broken: Boolean(n.broken),
  }))
}

function emitNodes(next: SpeedCurveNode[], fromPreset = false) {
  emit('update:modelValue', normalizeSpeedCurveNodes(next))
  if (!fromPreset) {
    emit('curve-edited')
  }
}

function applyPreset(preset: SpeedCurvePresetId) {
  const nodes = createSpeedCurvePreset(preset)
  selectedIndex.value = 0
  emitNodes(nodes, true)
  emit('preset-applied', preset)
}

function insertNodeAtMidpoint() {
  const nodes = normalizedNodes.value
  const segIdx = Math.min(selectedIndex.value, nodes.length - 2)
  const midT = (nodes[segIdx].x + nodes[segIdx + 1].x) * 0.5
  const { nodes: next, insertedIndex } = splitSpeedCurveAt(nodes, midT)
  selectedIndex.value = insertedIndex
  emitNodes(next)
}

function deleteSelectedNode() {
  if (!canDeleteSelected.value) return
  const next = cloneNodes(normalizedNodes.value)
  next.splice(selectedIndex.value, 1)
  selectedIndex.value = Math.max(0, Math.min(selectedIndex.value, next.length - 1))
  emitNodes(next)
}

function invertProgress() {
  const next = cloneNodes(normalizedNodes.value).map((n) => ({
    ...n,
    y: clamp(1 - n.y, -0.5, 1.5),
    handleIn: { x: n.handleIn.x, y: clamp(1 - n.handleIn.y, -1, 2) },
    handleOut: { x: n.handleOut.x, y: clamp(1 - n.handleOut.y, -1, 2) },
  }))
  emitNodes(next)
}

function toggleSelectedBroken(broken: boolean) {
  if (!isInteriorSelected.value) return
  const next = cloneNodes(normalizedNodes.value)
  const idx = selectedIndex.value
  const node = next[idx]
  node.broken = broken
  if (!broken) {
    // Re-align handleOut opposite to handleIn smoothly
    const prevX = next[idx - 1].x
    const nextX = next[idx + 1].x
    const dx = node.x - node.handleIn.x
    const dy = node.y - node.handleIn.y
    const outX = clamp(node.x + dx, node.x, nextX)
    const scale = dx > 1e-5 ? (outX - node.x) / dx : 1
    node.handleOut = {
      x: outX,
      y: clamp(node.y + dy * scale, -1, 2),
    }
    node.handleIn.x = clamp(node.handleIn.x, prevX, node.x)
  }
  emitNodes(next)
}

function onManualNodeChange(axis: 'x' | 'y', val: number) {
  if (!Number.isFinite(val)) return
  const next = cloneNodes(normalizedNodes.value)
  const idx = selectedIndex.value
  const node = next[idx]
  if (!node) return
  if (axis === 'x') {
    if (!isInteriorSelected.value) return
    const minX = next[idx - 1].x + 0.015
    const maxX = next[idx + 1].x - 0.015
    const clampedX = clamp(val, minX, maxX)
    const dx = clampedX - node.x
    node.x = clampedX
    node.handleIn.x = clamp(node.handleIn.x + dx, next[idx - 1].x, node.x)
    node.handleOut.x = clamp(node.handleOut.x + dx, node.x, next[idx + 1].x)
  } else {
    const clampedY = clamp(val, -0.5, 1.5)
    const dy = clampedY - node.y
    node.y = clampedY
    node.handleIn.y = clamp(node.handleIn.y + dy, -1, 2)
    node.handleOut.y = clamp(node.handleOut.y + dy, -1, 2)
  }
  emitNodes(next)
}

// ── Pointer interaction ──

type DragKind =
  | { kind: 'anchor'; index: number }
  | { kind: 'handleIn'; index: number }
  | { kind: 'handleOut'; index: number }
  | null

let activeDrag: DragKind = null

function getSvgPoint(event: PointerEvent | MouseEvent): { sx: number; sy: number } | null {
  const svg = svgRef.value
  if (!svg) return null
  const rect = svg.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  return {
    sx: ((event.clientX - rect.left) / rect.width) * VIEW_W,
    sy: ((event.clientY - rect.top) / rect.height) * VIEW_H,
  }
}

function hitTest(sx: number, sy: number): DragKind {
  const nodes = normalizedNodes.value
  const handleR = 11
  const anchorR = 12

  // Prioritize selected node handles first
  const order = [selectedIndex.value, ...nodes.map((_, i) => i).filter((i) => i !== selectedIndex.value)]
  for (const i of order) {
    const n = nodes[i]
    if (!n) continue
    if (i < nodes.length - 1) {
      if (Math.hypot(sx - mapX(n.handleOut.x), sy - mapY(n.handleOut.y)) <= handleR) {
        return { kind: 'handleOut', index: i }
      }
    }
    if (i > 0) {
      if (Math.hypot(sx - mapX(n.handleIn.x), sy - mapY(n.handleIn.y)) <= handleR) {
        return { kind: 'handleIn', index: i }
      }
    }
  }

  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i]
    if (Math.hypot(sx - mapX(n.x), sy - mapY(n.y)) <= anchorR) {
      return { kind: 'anchor', index: i }
    }
  }

  return null
}

function onSvgPointerDown(event: PointerEvent) {
  if (event.button !== 0) return
  const pt = getSvgPoint(event)
  if (!pt) return
  const hit = hitTest(pt.sx, pt.sy)
  if (!hit) return
  activeDrag = hit
  selectedIndex.value = hit.index
  ;(event.currentTarget as Element)?.setPointerCapture?.(event.pointerId)
}

function onSvgPointerMove(event: PointerEvent) {
  if (!activeDrag) return
  const pt = getSvgPoint(event)
  if (!pt) return

  const next = cloneNodes(normalizedNodes.value)
  const idx = activeDrag.index
  const node = next[idx]
  if (!node) return

  const prevX = idx > 0 ? next[idx - 1].x : 0
  const nextX = idx < next.length - 1 ? next[idx + 1].x : 1
  const tx = unmapX(pt.sx)
  const ty = unmapY(pt.sy)

  if (activeDrag.kind === 'anchor') {
    const isInterior = idx > 0 && idx < next.length - 1
    const targetX = isInterior ? clamp(tx, prevX + 0.015, nextX - 0.015) : node.x
    const dx = targetX - node.x
    const dy = ty - node.y
    node.x = targetX
    node.y = ty
    node.handleIn.x = clamp(node.handleIn.x + dx, prevX, node.x)
    node.handleIn.y = clamp(node.handleIn.y + dy, -1, 2)
    node.handleOut.x = clamp(node.handleOut.x + dx, node.x, nextX)
    node.handleOut.y = clamp(node.handleOut.y + dy, -1, 2)
  } else if (activeDrag.kind === 'handleIn') {
    const hx = clamp(tx, prevX, node.x)
    const hy = clamp(ty, -1, 2)
    node.handleIn = { x: hx, y: hy }
    if (event.altKey) {
      node.broken = true
    } else if (!node.broken && idx > 0 && idx < next.length - 1) {
      const dx = node.x - hx
      const dy = node.y - hy
      const oppLen = Math.hypot(node.handleOut.x - node.x, node.handleOut.y - node.y)
      const curLen = Math.hypot(dx, dy)
      if (curLen > 1e-5) {
        const dirX = dx / curLen
        const dirY = dy / curLen
        const desiredLen = Math.max(0.02, oppLen)
        let outX = node.x + dirX * desiredLen
        let outY = node.y + dirY * desiredLen
        if (outX > nextX && dirX > 1e-5) {
          const maxLen = (nextX - node.x) / dirX
          outX = nextX
          outY = node.y + dirY * maxLen
        }
        node.handleOut = { x: clamp(outX, node.x, nextX), y: clamp(outY, -1, 2) }
      }
    }
  } else if (activeDrag.kind === 'handleOut') {
    const hx = clamp(tx, node.x, nextX)
    const hy = clamp(ty, -1, 2)
    node.handleOut = { x: hx, y: hy }
    if (event.altKey) {
      node.broken = true
    } else if (!node.broken && idx > 0 && idx < next.length - 1) {
      const dx = hx - node.x
      const dy = hy - node.y
      const oppLen = Math.hypot(node.x - node.handleIn.x, node.y - node.handleIn.y)
      const curLen = Math.hypot(dx, dy)
      if (curLen > 1e-5) {
        const dirX = dx / curLen
        const dirY = dy / curLen
        const desiredLen = Math.max(0.02, oppLen)
        let inX = node.x - dirX * desiredLen
        let inY = node.y - dirY * desiredLen
        if (inX < prevX && dirX > 1e-5) {
          const maxLen = (node.x - prevX) / dirX
          inX = prevX
          inY = node.y - dirY * maxLen
        }
        node.handleIn = { x: clamp(inX, prevX, node.x), y: clamp(inY, -1, 2) }
      }
    }
  }

  emitNodes(next)
}

function onSvgPointerUp(event: PointerEvent) {
  if (activeDrag) {
    activeDrag = null
    ;(event.currentTarget as Element)?.releasePointerCapture?.(event.pointerId)
  }
}

function onSvgDoubleClick(event: MouseEvent) {
  const pt = getSvgPoint(event)
  if (!pt) return
  const t = clamp(unmapX(pt.sx), 0.02, 0.98)
  const { nodes: next, insertedIndex } = splitSpeedCurveAt(normalizedNodes.value, t)
  selectedIndex.value = insertedIndex
  emitNodes(next)
}

function onSvgContextMenu(event: MouseEvent) {
  const pt = getSvgPoint(event)
  if (!pt) return
  const hit = hitTest(pt.sx, pt.sy)
  if (hit && hit.kind === 'anchor' && hit.index > 0 && hit.index < normalizedNodes.value.length - 1) {
    const next = cloneNodes(normalizedNodes.value)
    next.splice(hit.index, 1)
    selectedIndex.value = Math.max(0, Math.min(hit.index, next.length - 1))
    emitNodes(next)
  }
}
</script>

<style scoped>
.speed-curve-editor {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.curve-presets {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
}

.curve-preset-btn {
  padding: 4px 5px;
  border: 1px solid #3a3a42;
  border-radius: 3px;
  background: #2b2b31;
  color: #cfd2da;
  font-size: 10.5px;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: all 0.14s ease;
}

.curve-preset-btn:hover {
  border-color: #64b5f6;
  color: #fff;
}

.curve-preset-btn.active {
  border-color: #4caf50;
  background: #204933;
  color: #fff;
}

.curve-canvas-wrap {
  border: 1px solid #343640;
  border-radius: 5px;
  overflow: hidden;
  background: #15161b;
}

.curve-svg {
  display: block;
  width: 100%;
  height: 162px;
  touch-action: none;
  user-select: none;
}

.drag-anchor {
  cursor: grab;
}

.drag-handle {
  cursor: move;
}

.axis-label {
  fill: rgba(200, 210, 224, 0.55);
  font-size: 9px;
  font-family: Consolas, monospace;
  pointer-events: none;
}

.curve-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.curve-toolbar-left {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.curve-node-count {
  font-family: Consolas, monospace;
  font-size: 10.5px;
  color: #8f9aa8;
}

.mini-btn {
  padding: 3px 7px;
  border: 1px solid #42424a;
  border-radius: 3px;
  background: #2c2c32;
  color: #d4d4dc;
  font-size: 10.5px;
  cursor: pointer;
}

.mini-btn:hover:not(:disabled) {
  background: #3a3a44;
  color: #fff;
}

.mini-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.inline-check {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: #cfd2da;
  cursor: pointer;
}

.inline-check input {
  accent-color: #4caf50;
}

.node-inspector {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  padding: 5px 7px;
  border-radius: 4px;
  border: 1px solid #32343c;
  background: #1d1e23;
  font-size: 11px;
}

.node-tag {
  font-weight: 600;
  color: #ffd166;
  font-family: Consolas, monospace;
}

.inspector-field {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: #aeb6c2;
}

.inspector-field input {
  width: 58px;
  padding: 2px 5px;
  border: 1px solid #3e404a;
  border-radius: 3px;
  background: #2a2c33;
  color: #efefef;
  font-size: 11px;
  font-family: Consolas, monospace;
}

.inspector-field input:disabled {
  opacity: 0.5;
}

.inspector-hint {
  margin-left: auto;
  font-size: 10px;
  color: #828b97;
}
</style>
