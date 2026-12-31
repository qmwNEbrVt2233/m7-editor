import type { DanmakuItem } from '../danmaku/danmaku.ts'
import { normalizeColor } from '../../utils/common/validation.ts'

export interface TrackMeta {
  name?: string
  locked?: boolean
  hidden?: boolean
  solo?: boolean
  color?: string
}

export type TrackSettingsMap = Record<number, TrackMeta>

export interface DanmakuGroup {
  id: string
  name: string
  color: string
  danmakuIds: string[]
}

export const TRACK_COLOR_PALETTE: readonly string[] = [
  '#64B5F6',
  '#4CAF50',
  '#FFB74D',
  '#E57373',
  '#BA68C8',
  '#4DD0E1',
  '#FFD54F',
  '#F06292',
  '#81C784',
  '#90A4AE'
]

export const GROUP_COLOR_PALETTE: readonly string[] = [
  '#64B5F6',
  '#FFB74D',
  '#BA68C8',
  '#4DD0E1',
  '#F06292',
  '#AED581',
  '#FF8A65',
  '#9575CD',
  '#4DB6AC',
  '#FFF176'
]

export function isTrackMetaEmpty(meta?: TrackMeta | null): boolean {
  if (!meta) return true
  const hasName = typeof meta.name === 'string' && meta.name.trim().length > 0
  const hasColor = typeof meta.color === 'string' && meta.color.trim().length > 0
  return !hasName && !meta.locked && !meta.hidden && !meta.solo && !hasColor
}

export function cleanTrackMeta(meta?: TrackMeta | null): TrackMeta | null {
  if (!meta || typeof meta !== 'object') return null
  const cleaned: TrackMeta = {}
  if (typeof meta.name === 'string') {
    const trimmed = meta.name.trim().slice(0, 64)
    if (trimmed) cleaned.name = trimmed
  }
  if (meta.locked === true) cleaned.locked = true
  if (meta.hidden === true) cleaned.hidden = true
  if (meta.solo === true) cleaned.solo = true
  if (typeof meta.color === 'string' && meta.color.trim()) {
    const normalized = normalizeColor(meta.color)
    if (normalized) cleaned.color = normalized
  }
  return isTrackMetaEmpty(cleaned) ? null : cleaned
}

export function hasAnySoloTrack(settings: TrackSettingsMap): boolean {
  for (const key of Object.keys(settings)) {
    const layer = Number(key)
    if (settings[layer]?.solo === true) return true
  }
  return false
}

export function hasAnyHiddenTrack(settings: TrackSettingsMap): boolean {
  for (const key of Object.keys(settings)) {
    const layer = Number(key)
    if (settings[layer]?.hidden === true) return true
  }
  return false
}

export function hasAnyLockedTrack(settings: TrackSettingsMap): boolean {
  for (const key of Object.keys(settings)) {
    const layer = Number(key)
    if (settings[layer]?.locked === true) return true
  }
  return false
}

/**
 * Computes effective layer visibility for live preview.
 * If ANY layer has `solo: true`, only soloed non-hidden layers render;
 * otherwise all non-hidden layers render.
 */
export function isLayerVisible(layer: number, settings: TrackSettingsMap, anySoloOverride?: boolean): boolean {
  const safeLayer = Number.isFinite(layer) ? Math.max(0, Math.trunc(layer)) : 0
  const meta = settings[safeLayer]
  if (meta?.hidden === true) return false
  const anySolo = anySoloOverride !== undefined ? anySoloOverride : hasAnySoloTrack(settings)
  if (anySolo) {
    return meta?.solo === true
  }
  return true
}

export function isLayerLocked(layer: number, settings: TrackSettingsMap): boolean {
  const safeLayer = Number.isFinite(layer) ? Math.max(0, Math.trunc(layer)) : 0
  return settings[safeLayer]?.locked === true
}

export function getTrackDisplayName(layer: number, settings: TrackSettingsMap): string {
  const safeLayer = Number.isFinite(layer) ? Math.max(0, Math.trunc(layer)) : 0
  const custom = settings[safeLayer]?.name?.trim()
  return custom || `L${safeLayer + 1}`
}

export function getLockedDanmakusFromIds(
  danmakus: readonly DanmakuItem[],
  ids: readonly string[],
  settings: TrackSettingsMap
): DanmakuItem[] {
  if (!ids.length || !hasAnyLockedTrack(settings)) return []
  const idSet = new Set(ids)
  const locked: DanmakuItem[] = []
  for (let i = 0; i < danmakus.length; i += 1) {
    const d = danmakus[i]
    if (idSet.has(d.id) && isLayerLocked(d.layer, settings)) {
      locked.push(d)
    }
  }
  return locked
}

export function formatLockedTracksSummary(
  lockedDanmakus: readonly DanmakuItem[],
  settings: TrackSettingsMap
): string {
  const layers = Array.from(new Set(lockedDanmakus.map((d) => Math.max(0, Math.trunc(Number(d.layer) || 0)))))
    .sort((a, b) => a - b)
  const labels = layers.slice(0, 4).map((layer) => {
    const custom = settings[layer]?.name?.trim()
    return custom ? `L${layer + 1}(${custom})` : `L${layer + 1}`
  })
  if (layers.length > 4) {
    labels.push(`等 ${layers.length} 个轨道`)
  }
  return labels.join('、')
}

export function sanitizeTrackSettings(raw: unknown): TrackSettingsMap {
  const result: TrackSettingsMap = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return result
  }
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d+$/.test(key)) continue
    const layer = Number.parseInt(key, 10)
    if (!Number.isSafeInteger(layer) || layer < 0) continue
    const cleaned = cleanTrackMeta(value as TrackMeta)
    if (cleaned) {
      result[layer] = cleaned
    }
  }
  return result
}

export function serializeTrackSettings(settings: TrackSettingsMap): Record<string, TrackMeta> | undefined {
  const serialized: Record<string, TrackMeta> = {}
  const keys = Object.keys(settings)
    .map((k) => Number(k))
    .filter((n) => Number.isInteger(n) && n >= 0)
    .sort((a, b) => a - b)

  let count = 0
  for (const layer of keys) {
    const cleaned = cleanTrackMeta(settings[layer])
    if (cleaned) {
      serialized[String(layer)] = cleaned
      count += 1
    }
  }
  return count > 0 ? serialized : undefined
}

export function generateGroupId(existingGroups: readonly DanmakuGroup[]): string {
  const used = new Set(existingGroups.map((g) => g.id))
  let candidate = `grp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  while (used.has(candidate)) {
    candidate = `grp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  }
  return candidate
}

export function pickNextGroupColor(existingGroups: readonly DanmakuGroup[]): string {
  const usageCounts = new Map<string, number>()
  for (const color of GROUP_COLOR_PALETTE) {
    usageCounts.set(color.toUpperCase(), 0)
  }
  for (const group of existingGroups) {
    const key = group.color.toUpperCase()
    if (usageCounts.has(key)) {
      usageCounts.set(key, (usageCounts.get(key) ?? 0) + 1)
    }
  }
  let bestColor = GROUP_COLOR_PALETTE[0]
  let bestCount = Infinity
  for (const color of GROUP_COLOR_PALETTE) {
    const count = usageCounts.get(color.toUpperCase()) ?? 0
    if (count < bestCount) {
      bestCount = count
      bestColor = color
    }
  }
  return bestColor
}

export function generateNextGroupName(existingGroups: readonly DanmakuGroup[]): string {
  const usedNames = new Set(existingGroups.map((g) => g.name.trim()))
  let index = existingGroups.length + 1
  while (usedNames.has(`编组 ${index}`)) {
    index += 1
  }
  return `编组 ${index}`
}

export function buildDanmakuToGroupMap(groups: readonly DanmakuGroup[]): Map<string, DanmakuGroup> {
  const map = new Map<string, DanmakuGroup>()
  for (let i = 0; i < groups.length; i += 1) {
    const group = groups[i]
    for (let j = 0; j < group.danmakuIds.length; j += 1) {
      const id = group.danmakuIds[j]
      if (!map.has(id)) {
        map.set(id, group)
      }
    }
  }
  return map
}

export function pruneGroupsByExistingIds(
  groups: readonly DanmakuGroup[],
  validDanmakuIds: ReadonlySet<string>
): DanmakuGroup[] {
  const claimed = new Set<string>()
  const next: DanmakuGroup[] = []

  for (const group of groups) {
    const groupSeen = new Set<string>()
    const filteredIds: string[] = []
    for (const id of group.danmakuIds) {
      if (typeof id === 'string' && validDanmakuIds.has(id) && !claimed.has(id) && !groupSeen.has(id)) {
        groupSeen.add(id)
        filteredIds.push(id)
      }
    }
    if (filteredIds.length >= 2) {
      for (const id of filteredIds) claimed.add(id)
      next.push({
        id: group.id,
        name: group.name,
        color: group.color,
        danmakuIds: filteredIds
      })
    }
  }

  return next
}

export function createGroupFromSelection(
  existingGroups: readonly DanmakuGroup[],
  selectedIds: readonly string[],
  validDanmakuIds: ReadonlySet<string>,
  customName?: string
): { groups: DanmakuGroup[]; createdGroup: DanmakuGroup | null; error?: string } {
  const memberIds: string[] = []
  const seen = new Set<string>()
  for (const id of selectedIds) {
    if (typeof id === 'string' && validDanmakuIds.has(id) && !seen.has(id)) {
      seen.add(id)
      memberIds.push(id)
    }
  }

  if (memberIds.length < 2) {
    return {
      groups: [...existingGroups],
      createdGroup: null,
      error: '至少需要选中 2 条弹幕才能创建编组'
    }
  }

  const memberSet = new Set(memberIds)
  const remainingGroups: DanmakuGroup[] = []

  for (const group of existingGroups) {
    const remainingIds = group.danmakuIds.filter((id) => !memberSet.has(id) && validDanmakuIds.has(id))
    if (remainingIds.length >= 2) {
      remainingGroups.push({
        ...group,
        danmakuIds: remainingIds
      })
    }
  }

  const trimmedName = typeof customName === 'string' ? customName.trim().slice(0, 64) : ''
  const createdGroup: DanmakuGroup = {
    id: generateGroupId(remainingGroups),
    name: trimmedName || generateNextGroupName(remainingGroups),
    color: pickNextGroupColor(remainingGroups),
    danmakuIds: memberIds
  }

  return {
    groups: [...remainingGroups, createdGroup],
    createdGroup
  }
}

export function ungroupSelectedIds(
  existingGroups: readonly DanmakuGroup[],
  selectedIds: readonly string[]
): { groups: DanmakuGroup[]; removedMembersCount: number; dissolvedGroupsCount: number } {
  if (!selectedIds.length || !existingGroups.length) {
    return { groups: [...existingGroups], removedMembersCount: 0, dissolvedGroupsCount: 0 }
  }

  const removeSet = new Set(selectedIds)
  const nextGroups: DanmakuGroup[] = []
  let removedMembersCount = 0
  let dissolvedGroupsCount = 0

  for (const group of existingGroups) {
    const keptIds = group.danmakuIds.filter((id) => !removeSet.has(id))
    const removed = group.danmakuIds.length - keptIds.length
    removedMembersCount += removed
    if (keptIds.length >= 2) {
      nextGroups.push({
        ...group,
        danmakuIds: keptIds
      })
    } else if (removed > 0) {
      dissolvedGroupsCount += 1
    }
  }

  return {
    groups: nextGroups,
    removedMembersCount,
    dissolvedGroupsCount
  }
}

export function inheritGroupsForDerivedDanmakus(
  existingGroups: readonly DanmakuGroup[],
  createdSourceIds: Readonly<Record<string, string>>,
  validDanmakuIds?: ReadonlySet<string>
): { groups: DanmakuGroup[]; addedCount: number } {
  const entries = Object.entries(createdSourceIds)
  if (existingGroups.length === 0 || entries.length === 0) {
    return { groups: [...existingGroups], addedCount: 0 }
  }

  const danmakuToGroupId = new Map<string, string>()
  const claimed = new Set<string>()
  for (const group of existingGroups) {
    for (const id of group.danmakuIds) {
      claimed.add(id)
      if (!danmakuToGroupId.has(id)) {
        danmakuToGroupId.set(id, group.id)
      }
    }
  }

  const resolveGroupId = (sourceId: string): string | undefined => {
    let current: string | undefined = sourceId
    const visited = new Set<string>()
    while (current && !visited.has(current)) {
      const direct = danmakuToGroupId.get(current)
      if (direct) return direct
      visited.add(current)
      current = createdSourceIds[current]
    }
    return undefined
  }

  const additionsByGroupId = new Map<string, string[]>()
  let addedCount = 0

  for (const [createdId, sourceId] of entries) {
    if (!createdId || !sourceId) continue
    if (validDanmakuIds && !validDanmakuIds.has(createdId)) continue
    if (claimed.has(createdId)) continue
    const groupId = resolveGroupId(sourceId)
    if (!groupId) continue

    let list = additionsByGroupId.get(groupId)
    if (!list) {
      list = []
      additionsByGroupId.set(groupId, list)
    }
    list.push(createdId)
    claimed.add(createdId)
    danmakuToGroupId.set(createdId, groupId)
    addedCount += 1
  }

  if (addedCount === 0) {
    return { groups: [...existingGroups], addedCount: 0 }
  }

  const nextGroups = existingGroups.map((group) => {
    const additions = additionsByGroupId.get(group.id)
    if (!additions || additions.length === 0) return group
    return {
      ...group,
      danmakuIds: [...group.danmakuIds, ...additions]
    }
  })

  return { groups: nextGroups, addedCount }
}

export function sanitizeDanmakuGroups(
  raw: unknown,
  validDanmakuIds?: ReadonlySet<string>
): DanmakuGroup[] {
  if (!Array.isArray(raw)) return []
  const usedGroupIds = new Set<string>()
  const claimedDanmakuIds = new Set<string>()
  const result: DanmakuGroup[] = []

  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i]
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const record = item as Record<string, unknown>
    if (!Array.isArray(record.danmakuIds)) continue

    const groupSeen = new Set<string>()
    const danmakuIds: string[] = []
    for (const rawId of record.danmakuIds) {
      if (typeof rawId !== 'string' || !rawId) continue
      if (validDanmakuIds && !validDanmakuIds.has(rawId)) continue
      if (claimedDanmakuIds.has(rawId) || groupSeen.has(rawId)) continue
      groupSeen.add(rawId)
      danmakuIds.push(rawId)
    }

    if (danmakuIds.length < 2) continue
    for (const id of danmakuIds) claimedDanmakuIds.add(id)

    let groupId = typeof record.id === 'string' && record.id.trim()
      ? record.id.trim()
      : `grp_${i + 1}`
    while (usedGroupIds.has(groupId)) {
      groupId = `${groupId}_${result.length + 1}`
    }
    usedGroupIds.add(groupId)

    const rawName = typeof record.name === 'string' ? record.name.trim().slice(0, 64) : ''
    const name = rawName || `编组 ${result.length + 1}`
    const normalizedColor = typeof record.color === 'string' ? normalizeColor(record.color) : null
    const color = normalizedColor || GROUP_COLOR_PALETTE[result.length % GROUP_COLOR_PALETTE.length]

    result.push({ id: groupId, name, color, danmakuIds })
  }

  return result
}

export function serializeDanmakuGroups(groups: readonly DanmakuGroup[]): DanmakuGroup[] | undefined {
  const sanitized = sanitizeDanmakuGroups(groups)
  return sanitized.length > 0 ? sanitized : undefined
}
