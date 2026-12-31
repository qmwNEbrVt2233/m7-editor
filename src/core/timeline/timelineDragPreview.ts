import type { DanmakuItem } from '../danmaku/danmaku'

export type TimelineDragMode = 'move' | 'resize-left' | 'resize-right'

export interface TimelineDragPreviewItem {
  danmaku: DanmakuItem
  initialStartTime: number
  initialLayer: number
  initialDuration: number
}

export interface TimelineDragPreview {
  mode: TimelineDragMode
  deltaTime: number
  deltaLayer: number
  deltaDuration: number
  maxLayerIndex: number
  minBlockDuration: number
  items: ReadonlyMap<string, TimelineDragPreviewItem>
}

export interface TimelineDragGeometry {
  startTime: number
  duration: number
  layer: number
}

export function resolveTimelineDragPreviewGeometry(
  item: Pick<TimelineDragPreviewItem, 'initialStartTime' | 'initialLayer' | 'initialDuration'>,
  preview: Pick<TimelineDragPreview, 'mode' | 'deltaTime' | 'deltaLayer' | 'deltaDuration' | 'maxLayerIndex' | 'minBlockDuration'>
): TimelineDragGeometry {
  if (preview.mode === 'move') {
    return {
      startTime: Math.max(0, item.initialStartTime + preview.deltaTime),
      duration: item.initialDuration,
      layer: Math.max(0, Math.min(preview.maxLayerIndex, item.initialLayer + preview.deltaLayer))
    }
  }
  if (preview.mode === 'resize-left') {
    const initialEnd = item.initialStartTime + item.initialDuration
    const newStart = Math.max(0, item.initialStartTime + preview.deltaTime)
    const clampedStart = Math.min(newStart, initialEnd - preview.minBlockDuration)
    return {
      startTime: clampedStart,
      duration: Math.max(preview.minBlockDuration, Math.round(initialEnd - clampedStart)),
      layer: item.initialLayer
    }
  }
  return {
    startTime: item.initialStartTime,
    duration: Math.max(preview.minBlockDuration, Math.round(item.initialDuration + preview.deltaDuration)),
    layer: item.initialLayer
  }
}
