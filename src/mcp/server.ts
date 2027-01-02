import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, extname, join, resolve } from 'node:path'
import { McpServer } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { z } from 'zod'
import { compressIdList, expandIdList } from '../utils/common/idRange.ts'

type BridgeDescriptor = { port: number; token: string; pid?: number }
type CachedBridge = { descriptor: BridgeDescriptor; overridePath?: string }

const APP_IDENTIFIER = 'com.jerryeee.m7-editor'
const MAX_DANMAKU_JSON_BYTES = 900 * 1024
const MAX_INPUT_JSON_FILE_BYTES = 32 * 1024 * 1024
const MAX_DANMAKU_FILE_ITEMS = 10_000
const MAX_LOG_ADDITIONAL_INFO_CHARS = 16 * 1024

let activeBridgeCache: CachedBridge | null = null

function appMcpDescriptorDirectory(): string {
  let configDirectory: string
  if (process.platform === 'win32') {
    configDirectory = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming')
  } else if (process.platform === 'darwin') {
    configDirectory = join(homedir(), 'Library', 'Application Support')
  } else {
    configDirectory = process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
  }
  return join(configDirectory, APP_IDENTIFIER, 'mcp')
}

function parseBridgeDescriptor(rawText: string): BridgeDescriptor | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText) as unknown
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const record = parsed as Record<string, unknown>
  if (
    typeof record.port !== 'number' ||
    !Number.isInteger(record.port) ||
    record.port <= 0 ||
    record.port > 65535 ||
    typeof record.token !== 'string' ||
    record.token.length === 0
  ) {
    return null
  }
  if (record.pid !== undefined && (typeof record.pid !== 'number' || !Number.isInteger(record.pid) || record.pid <= 0)) {
    return null
  }
  return {
    port: record.port,
    token: record.token,
    ...(typeof record.pid === 'number' ? { pid: record.pid } : {})
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ESRCH') {
      return false
    }
    return true
  }
}

class DescriptorOverrideError extends Error {}

async function readBridgeDescriptors(): Promise<BridgeDescriptor[]> {
  const override = process.env.M7_EDITOR_MCP_DESCRIPTOR?.trim()
  if (override) {
    let rawText: string
    try {
      rawText = await readFile(override, 'utf8')
    } catch (error) {
      throw new DescriptorOverrideError(
        `无法读取 M7_EDITOR_MCP_DESCRIPTOR 指定的桥接描述文件 (${override})：${error instanceof Error ? error.message : String(error)}`
      )
    }
    const descriptor = parseBridgeDescriptor(rawText)
    if (!descriptor) {
      throw new DescriptorOverrideError(`M7_EDITOR_MCP_DESCRIPTOR 指定的桥接描述文件格式无效 (${override})`)
    }
    return [descriptor]
  }

  const descriptorDirectories = [...new Set([appMcpDescriptorDirectory(), tmpdir()])]
  const namesByDirectory = await Promise.all(descriptorDirectories.map(async (directory) => {
    try {
      const names = await readdir(directory)
      return names
        .filter((name) => /^m7-editor-mcp-bridge-[a-f0-9]{24}\.json$/.test(name))
        .map((name) => ({ directory, name }))
    } catch {
      return []
    }
  }))
  const candidateResults = await Promise.all(namesByDirectory.flat().map(async ({ directory, name }) => {
    const path = join(directory, name)
    try {
      return { path, modifiedAt: (await stat(path)).mtimeMs }
    } catch {
      return null
    }
  }))
  const candidates = candidateResults.filter((candidate): candidate is NonNullable<typeof candidate> => candidate !== null)
  candidates.sort((left, right) => right.modifiedAt - left.modifiedAt)

  const descriptors: BridgeDescriptor[] = []
  for (const candidate of candidates) {
    try {
      const descriptor = parseBridgeDescriptor(await readFile(candidate.path, 'utf8'))
      if (!descriptor) continue
      if (descriptor.pid !== undefined && !isProcessAlive(descriptor.pid)) continue
      descriptors.push(descriptor)
    } catch {
      // Ignore partial or stale descriptor files and try the next recent editor session.
    }
  }
  return descriptors
}

const longBridgeMethods = new Set([
  'editor.captureFrame',
  'editor.exportVideo',
  'editor.getVideoExportStatus',
  'editor.cancelVideoExport'
])

type RpcAttemptResult =
  | { kind: 'ok'; result: unknown }
  | { kind: 'app_error'; message: string }
  | { kind: 'auth_failed' }
  | { kind: 'not_ready'; message: string }
  | { kind: 'bad_response'; message: string }
  | { kind: 'timeout' }
  | { kind: 'refused' }

function isTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const name = 'name' in error ? String(error.name) : ''
  return name === 'TimeoutError' || name === 'AbortError'
}

async function dispatchRpcToDescriptor(
  descriptor: BridgeDescriptor,
  method: string,
  requestBody: string
): Promise<RpcAttemptResult> {
  let response: Response
  try {
    response = await fetch('http://127.0.0.1:' + descriptor.port + '/rpc', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + descriptor.token,
        'content-type': 'application/json'
      },
      body: requestBody,
      signal: AbortSignal.timeout(
        method === 'editor.captureFrame'
          ? 125_000
          : longBridgeMethods.has(method)
            ? 95_000
            : 35_000
      )
    })
  } catch (error) {
    return isTimeoutError(error) ? { kind: 'timeout' } : { kind: 'refused' }
  }

  let payload: { result?: unknown; error?: string }
  try {
    payload = await response.json() as { result?: unknown; error?: string }
  } catch {
    return { kind: 'bad_response', message: '编辑器桥接返回了无效响应（HTTP ' + response.status + '）' }
  }

  if (response.status === 401) {
    return { kind: 'auth_failed' }
  }
  if (response.status === 503) {
    return {
      kind: 'not_ready',
      message: payload?.error || '编辑器界面尚未连接 MCP 桥，请稍后重试'
    }
  }
  if (!response.ok || payload?.error) {
    return {
      kind: 'app_error',
      message: payload?.error || '编辑器桥接调用失败（HTTP ' + response.status + '）'
    }
  }
  return { kind: 'ok', result: payload.result }
}

async function callEditor(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
  const requestBody = JSON.stringify({ requestId: randomUUID(), method, params })
  if (Buffer.byteLength(requestBody, 'utf8') > MAX_DANMAKU_JSON_BYTES) {
    throw new Error('MCP 桥接请求超过 900 KiB，请减少弹幕数量或缩小 JSON 文件')
  }

  const currentOverride = process.env.M7_EDITOR_MCP_DESCRIPTOR?.trim() || undefined
  let skippedCacheKey: string | null = null
  let notReadyMessage: string | null = null
  let badResponseMessage: string | null = null
  let authFailedCount = 0

  if (activeBridgeCache && activeBridgeCache.overridePath === currentOverride) {
    const cachedDescriptor = activeBridgeCache.descriptor
    const attempt = await dispatchRpcToDescriptor(cachedDescriptor, method, requestBody)
    if (attempt.kind === 'ok') {
      return attempt.result
    }
    if (attempt.kind === 'app_error') {
      throw new Error(attempt.message)
    }
    if (attempt.kind === 'timeout') {
      throw new Error('编辑器服务无响应：桥接请求超时，请检查编辑器是否阻塞或正在处理长耗时任务')
    }
    if (attempt.kind === 'not_ready') {
      notReadyMessage = attempt.message
    } else if (attempt.kind === 'auth_failed') {
      authFailedCount++
    } else if (attempt.kind === 'bad_response') {
      badResponseMessage = attempt.message
    }
    skippedCacheKey = `${cachedDescriptor.port}:${cachedDescriptor.token}`
    activeBridgeCache = null
  }

  let descriptors: BridgeDescriptor[]
  try {
    descriptors = await readBridgeDescriptors()
  } catch (error) {
    if (error instanceof DescriptorOverrideError) throw error
    throw new Error('编辑器服务离线：请先启动 m7-editor 桌面应用；MCP 已检查应用配置目录和系统临时目录')
  }
  if (!descriptors.length) {
    throw new Error('编辑器服务离线：未在应用配置目录或系统临时目录找到会话描述文件；请启动 m7-editor')
  }

  for (const descriptor of descriptors) {
    const descriptorKey = `${descriptor.port}:${descriptor.token}`
    if (skippedCacheKey && descriptorKey === skippedCacheKey) {
      continue
    }

    const attempt = await dispatchRpcToDescriptor(descriptor, method, requestBody)
    if (attempt.kind === 'ok') {
      activeBridgeCache = { descriptor, overridePath: currentOverride }
      return attempt.result
    }
    if (attempt.kind === 'app_error') {
      activeBridgeCache = { descriptor, overridePath: currentOverride }
      throw new Error(attempt.message)
    }
    if (attempt.kind === 'timeout') {
      throw new Error('编辑器服务无响应：已连接到编辑器桥接端口，但请求超时；请检查编辑器是否阻塞或正在处理长耗时任务')
    }
    if (attempt.kind === 'not_ready') {
      notReadyMessage ??= attempt.message
      continue
    }
    if (attempt.kind === 'auth_failed') {
      authFailedCount++
      continue
    }
    if (attempt.kind === 'bad_response') {
      badResponseMessage ??= attempt.message
      continue
    }
  }

  if (notReadyMessage) {
    throw new Error(notReadyMessage)
  }
  if (authFailedCount > 0) {
    throw new Error('编辑器服务离线：找到桥接描述文件，但没有可用的鉴权会话；请重启 m7-editor')
  }
  if (badResponseMessage) {
    throw new Error(badResponseMessage)
  }
  throw new Error(
    `编辑器服务离线：找到 ${descriptors.length} 个过期的桥接描述文件，但对应的本机端口均未监听（m7-editor 可能未运行或上次异常退出）；请启动 m7-editor`
  )
}

function normalizeColorString(rawColor: string): string | null {
  const color = rawColor.trim()
  if (/^#[A-Fa-f0-9]{6}$/.test(color)) {
    return color.toUpperCase()
  }
  const shortHex = color.match(/^#([A-Fa-f0-9])([A-Fa-f0-9])([A-Fa-f0-9])$/)
  if (shortHex) {
    return `#${shortHex[1]}${shortHex[1]}${shortHex[2]}${shortHex[2]}${shortHex[3]}${shortHex[3]}`.toUpperCase()
  }
  const rgbMatch = color.match(/^rgb\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i)
  if (rgbMatch) {
    const channels = [rgbMatch[1], rgbMatch[2], rgbMatch[3]].map((part) => {
      const value = Number.parseInt(part, 10)
      return Math.min(255, Math.max(0, value)).toString(16).padStart(2, '0')
    })
    return `#${channels.join('')}`.toUpperCase()
  }
  return null
}

function isValidColorInput(value: string): boolean {
  return normalizeColorString(value) !== null
}

function isValidAlphaValue(value: number | string): boolean {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 && value <= 1
  }
  const trimmed = value.trim()
  if (!trimmed) return false
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function validateAndNormalizeDanmakuDraft(raw: Record<string, unknown>, index: number): Record<string, unknown> {
  const label = `第 ${index + 1} 条弹幕`
  if (!isFiniteNumber(raw.startTime) || raw.startTime < 0) {
    throw new Error(`${label}的 startTime 必须是大于等于 0 的有限数字`)
  }
  if (!isFiniteNumber(raw.layer) || raw.layer < 0) {
    throw new Error(`${label}的 layer 必须是大于等于 0 的有限数字`)
  }
  if (!isRecord(raw.content)) {
    throw new Error(`${label}缺少有效的 content 对象`)
  }
  if (typeof raw.content.text !== 'string') {
    throw new Error(`${label}的 content.text 必须是字符串`)
  }
  if (typeof raw.content.font !== 'string' || !raw.content.font.trim()) {
    throw new Error(`${label}的 content.font 必须是非空字符串`)
  }
  if (!isFiniteNumber(raw.content.size) || raw.content.size <= 0 || raw.content.size > 2000) {
    throw new Error(`${label}的 content.size 必须是 0 到 2000 之间的有效数字`)
  }
  if (typeof raw.content.color !== 'string') {
    throw new Error(`${label}的 content.color 必须是颜色字符串`)
  }
  const normalizedColor = normalizeColorString(raw.content.color)
  if (!normalizedColor) {
    throw new Error(`${label}的 content.color 颜色格式无效（支持 #RGB、#RRGGBB 或 rgb(r,g,b)）`)
  }
  if (typeof raw.content.stroke !== 'boolean') {
    throw new Error(`${label}的 content.stroke 必须是布尔值`)
  }
  if (
    !isRecord(raw.transform) ||
    !isRecord(raw.transform.start) ||
    !isRecord(raw.transform.end) ||
    !isFiniteNumber(raw.transform.start.x) ||
    !isFiniteNumber(raw.transform.start.y) ||
    !isFiniteNumber(raw.transform.end.x) ||
    !isFiniteNumber(raw.transform.end.y) ||
    !isFiniteNumber(raw.transform.zRotate) ||
    !isFiniteNumber(raw.transform.yRotate)
  ) {
    throw new Error(`${label}的 transform 字段结构或坐标/角度数值无效`)
  }
  if (
    !isRecord(raw.opacity) ||
    !isFiniteNumber(raw.opacity.from) ||
    !isFiniteNumber(raw.opacity.to) ||
    raw.opacity.from < 0 || raw.opacity.from > 1 ||
    raw.opacity.to < 0 || raw.opacity.to > 1
  ) {
    throw new Error(`${label}的 opacity.from 与 opacity.to 必须是 0 到 1 之间的有限数字`)
  }
  if (!isRecord(raw.animation)) {
    throw new Error(`${label}缺少有效的 animation 对象`)
  }
  if (raw.animation.duration !== undefined && (!isFiniteNumber(raw.animation.duration) || raw.animation.duration <= 0)) {
    throw new Error(`${label}的 animation.duration 必须是大于 0 的有限数字`)
  }
  if (!isFiniteNumber(raw.animation.moveDuration) || raw.animation.moveDuration < 0) {
    throw new Error(`${label}的 animation.moveDuration 必须是非负有限数字`)
  }
  if (!isFiniteNumber(raw.animation.delay) || raw.animation.delay < 0) {
    throw new Error(`${label}的 animation.delay 必须是非负有限数字`)
  }
  if (raw.animation.easing !== 'speedup' && raw.animation.easing !== 'speeddown') {
    throw new Error(`${label}的 animation.easing 必须是 speedup 或 speeddown`)
  }

  return {
    ...raw,
    content: {
      ...raw.content,
      color: normalizedColor
    }
  }
}

function extractDanmakuDrafts(parsed: unknown, sourceLabel: string, maxCount = MAX_DANMAKU_FILE_ITEMS): Record<string, unknown>[] {
  let drafts: unknown[]
  if (Array.isArray(parsed)) {
    drafts = parsed
  } else if (isRecord(parsed)) {
    if (Array.isArray(parsed.danmakus)) drafts = parsed.danmakus
    else if (Array.isArray(parsed.items)) drafts = parsed.items
    else drafts = [parsed]
  } else {
    throw new Error(`${sourceLabel}必须包含弹幕对象、弹幕数组，或带 danmakus/items 数组的工程对象`)
  }
  if (drafts.length === 0 || drafts.some((item) => !isRecord(item))) {
    throw new Error(`${sourceLabel}中没有有效的弹幕对象`)
  }
  if (drafts.length > maxCount) {
    throw new Error(`${sourceLabel}包含的弹幕数量超过单次上限（${maxCount} 条）`)
  }
  return (drafts as Record<string, unknown>[]).map((draft, index) => validateAndNormalizeDanmakuDraft(draft, index))
}

async function readJsonFile(rawPath: string, label: string, maxBytes = MAX_INPUT_JSON_FILE_BYTES): Promise<{ path: string; parsed: unknown }> {
  const path = resolveRequiredPath(rawPath, label)
  let fileStat
  try {
    fileStat = await stat(path)
  } catch (error) {
    throw new Error(`无法读取 ${label} 文件：${error instanceof Error ? error.message : String(error)}`)
  }
  if (!fileStat.isFile()) throw new Error(`${label} 必须指向一个文件`)
  if (fileStat.size > maxBytes) {
    throw new Error(`${label} 文件不能超过 ${Math.round(maxBytes / (1024 * 1024))} MiB`)
  }
  let parsed: unknown
  try {
    const raw = (await readFile(path, 'utf8')).replace(/^\uFEFF/, '')
    parsed = JSON.parse(raw) as unknown
  } catch (error) {
    throw new Error(`${label} JSON 文件格式无效：${error instanceof Error ? error.message : String(error)}`)
  }
  return { path, parsed }
}

async function assertWritableOutputPath(rawPath: string, label = 'outputPath'): Promise<string> {
  const path = resolveRequiredPath(rawPath, label)
  try {
    const existing = await stat(path)
    if (existing.isDirectory()) {
      throw new Error(`${label} 不能指向已存在的目录`)
    }
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return path
    }
    if (error instanceof Error && error.message.includes('不能指向已存在的目录')) {
      throw error
    }
    throw new Error(`无法检查 ${label} 路径：${error instanceof Error ? error.message : String(error)}`)
  }
  return path
}

async function writeFileAtomic(targetPath: string, data: string | Uint8Array): Promise<void> {
  const dir = dirname(targetPath)
  await mkdir(dir, { recursive: true })
  const tempPath = join(dir, `.m7-mcp-${process.pid}-${randomUUID()}.tmp`)
  try {
    await writeFile(tempPath, data)
    await rename(tempPath, targetPath)
  } catch (error) {
    await unlink(tempPath).catch(() => {})
    throw error
  }
}

function resolveIdsArg(ids: string | string[], maxCount = 10_000): string[] {
  if (typeof ids === 'string') {
    return expandIdList(ids, maxCount)
  }
  const unique = [...new Set(ids.map((item) => item.trim()).filter(Boolean))]
  if (unique.length === 0) {
    throw new Error('弹幕 ID 列表不能为空')
  }
  if (unique.length > maxCount) {
    throw new Error(`弹幕 ID 数量超过上限（${maxCount} 个）`)
  }
  return unique
}

async function extractIdsFromFile(rawPath: string, label: string, maxCount = 10_000): Promise<string[]> {
  const { parsed } = await readJsonFile(rawPath, label)
  if (typeof parsed === 'string') {
    return expandIdList(parsed, maxCount)
  }
  const collectStringIds = (list: unknown[]) => {
    const ids: string[] = []
    const seen = new Set<string>()
    for (const item of list) {
      let id: string | null = null
      if (typeof item === 'string') {
        id = item.trim()
      } else if (isRecord(item) && typeof item.id === 'string') {
        id = item.id.trim()
      }
      if (!id) {
        throw new Error(`${label} 中的 ID 列表包含无效或空的条目`)
      }
      if (!seen.has(id)) {
        seen.add(id)
        ids.push(id)
      }
    }
    if (ids.length === 0) throw new Error(`${label} 中未找到有效弹幕 ID`)
    if (ids.length > maxCount) throw new Error(`${label} 包含的 ID 数量超过上限（${maxCount} 个）`)
    return ids
  }
  if (Array.isArray(parsed)) {
    return collectStringIds(parsed)
  }
  if (isRecord(parsed)) {
    if (typeof parsed.ids === 'string') return expandIdList(parsed.ids, maxCount)
    if (Array.isArray(parsed.ids)) return collectStringIds(parsed.ids)
    if (Array.isArray(parsed.danmakus)) return collectStringIds(parsed.danmakus)
    if (Array.isArray(parsed.items)) return collectStringIds(parsed.items)
  }
  throw new Error(`${label} 必须包含 ID 范围字符串、ID 数组，或带 ids/danmakus/items 字段的对象`)
}

async function validateDanmakusJsonFile(jsonPath: string): Promise<string> {
  const { path, parsed } = await readJsonFile(jsonPath, 'jsonPath')
  extractDanmakuDrafts(parsed, 'JSON 文件', MAX_DANMAKU_FILE_ITEMS)
  return path
}

const emptyInput = z.strictObject({})
const scopeInput = z.enum(['S', 'E', 'B']).describe('S 仅起始坐标，E 仅结束坐标，B 两端坐标')
const idsParamInput = z.union([
  z.string().trim().min(1, '弹幕 ID 列表不能为空'),
  z.array(z.string().trim().min(1, '弹幕 ID 不能为空')).min(1).max(10_000)
]).describe('弹幕 ID 列表，支持压缩范围字符串（如 "1~3,7,19"）或字符串数组；与 select、idsPath 互斥')
const selectParamInput = z.string().trim().min(1, '筛选命令不能为空').max(16_000).describe(
  '筛选命令（可省略 /s），支持 id/startTime/endTime/layer/text/font/size/color/stroke/easing/group/groupId/track/trackLocked/trackHidden/trackSolo/trackVisible、区间 ~、! 取反及 all/none/selecting；与 ids、idsPath 互斥'
)
const idsPathParamInput = z.string().trim().min(1, 'idsPath 不能为空').describe(
  '本机 JSON 文件路径（读取 ID 范围字符串、ID 数组或含 ids/danmakus 的对象）；与 select、ids 互斥'
)
const allowNegativeParamInput = z.boolean().optional().describe(
  '可选：本次操作是否允许负坐标/负值（不改变工程持久设置；省略时沿用工程当前 allowNegativeValues）'
)

type TargetSelectionInput = {
  select?: string
  ids?: string | string[]
  idsPath?: string
}

function validateTargetSelection(
  input: TargetSelectionInput,
  context: z.RefinementCtx,
  required: boolean
) {
  const count = (input.select !== undefined ? 1 : 0)
    + (input.ids !== undefined ? 1 : 0)
    + (input.idsPath !== undefined ? 1 : 0)
  if (required && count === 0) {
    context.addIssue({
      code: 'custom',
      message: '请指定操作目标：在 select、ids 和 idsPath 中三选一（MCP 操作与界面选区隔离，不再隐式读取当前选区）'
    })
  } else if (count > 1) {
    context.addIssue({
      code: 'custom',
      message: 'select、ids 和 idsPath 互斥，请仅传入其中一项'
    })
  }
}

async function resolveTargetPayload(input: TargetSelectionInput): Promise<{ select?: string; ids?: string[] }> {
  if (input.select !== undefined) {
    return { select: input.select }
  }
  if (input.ids !== undefined) {
    return { ids: resolveIdsArg(input.ids, 10_000) }
  }
  if (input.idsPath !== undefined) {
    return { ids: await extractIdsFromFile(input.idsPath, 'idsPath', 10_000) }
  }
  return {}
}

function resultForMcp(value: unknown) {
  const result = value as { ok?: boolean; code?: string; message?: string } | null
  const isError = result?.ok === false
  if (
    value && typeof value === 'object' &&
    typeof (value as Record<string, unknown>).dataBase64 === 'string' &&
    typeof (value as Record<string, unknown>).mimeType === 'string'
  ) {
    const frame = value as {
      dataBase64: string
      mimeType: string
      width: number
      height: number
      timeMs?: number
      timesMs?: number[]
      columns?: number
      rows?: number
      frames?: unknown[]
      outputPath?: string
      returnImage?: boolean
    }
    const metadata: Record<string, unknown> = {
      mimeType: frame.mimeType,
      width: frame.width,
      height: frame.height,
      ...(frame.timeMs !== undefined ? { timeMs: frame.timeMs } : {}),
      ...(frame.timesMs !== undefined ? { timesMs: frame.timesMs } : {}),
      ...(frame.columns !== undefined ? { columns: frame.columns } : {}),
      ...(frame.rows !== undefined ? { rows: frame.rows } : {}),
      ...(frame.frames !== undefined ? { frames: frame.frames } : {}),
      ...(frame.outputPath ? { outputPath: frame.outputPath } : {})
    }
    if (frame.outputPath && frame.returnImage === false) {
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(metadata) }]
      }
    }
    return {
      content: [
        { type: 'text' as const, text: JSON.stringify(metadata) },
        { type: 'image' as const, data: frame.dataBase64, mimeType: frame.mimeType }
      ]
    }
  }
  const errorMessage = result?.message || '编辑失败'
  const text = isError
    ? (result?.code ? `[${result.code}] ${errorMessage}` : errorMessage)
    : (JSON.stringify(value) ?? 'null')
  return isError
    ? { content: [{ type: 'text' as const, text }], isError: true }
    : { content: [{ type: 'text' as const, text }] }
}

function stripNullish<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, val] of Object.entries(obj)) {
    if (val !== null && val !== undefined) {
      out[key] = val
    }
  }
  return out
}

function compactEditorApiResult(value: unknown): unknown {
  if (!isRecord(value) || value.ok === false) return value
  const changedIds = Array.isArray(value.changedIds) ? value.changedIds as string[] : []
  const createdIds = Array.isArray(value.createdIds) ? value.createdIds as string[] : []
  const matchedIds = Array.isArray(value.selectedIds) ? value.selectedIds as string[] : []
  const warnings = Array.isArray(value.warnings) ? value.warnings as string[] : []

  const compact: Record<string, unknown> = { ok: true }
  if (changedIds.length > 0) {
    compact.changedCount = changedIds.length
    compact.changedIds = compressIdList(changedIds)
  }
  if (createdIds.length > 0) {
    compact.createdCount = createdIds.length
    compact.createdIds = compressIdList(createdIds)
  }
  if (changedIds.length === 0 && createdIds.length === 0 && matchedIds.length > 0) {
    compact.matchedCount = matchedIds.length
    compact.matchedIds = compressIdList(matchedIds)
  }
  if (warnings.length > 0) {
    compact.warnings = warnings
  }
  return compact
}

function compactPreflightReport(value: unknown): unknown {
  if (!isRecord(value)) return value
  const issues = Array.isArray(value.issues)
    ? value.issues.map((issue) => {
        if (!isRecord(issue)) return issue
        const affected = Array.isArray(issue.affectedIds) ? compressIdList(issue.affectedIds as string[]) : ''
        return stripNullish({
          ruleId: issue.ruleId,
          severity: issue.severity,
          title: issue.title,
          description: issue.description,
          count: issue.count,
          firstTimeMs: issue.firstTimeMs,
          ...(affected ? { affectedIds: affected } : {}),
          autoFixId: issue.autoFixId,
          sampleText: issue.sampleText
        })
      })
    : undefined
  const fontInventory = Array.isArray(value.fontInventory)
    ? value.fontInventory.map((entry) => {
        if (!isRecord(entry)) return entry
        const ids = Array.isArray(entry.danmakuIds) ? compressIdList(entry.danmakuIds as string[]) : ''
        return {
          font: entry.font,
          count: entry.count,
          percentage: entry.percentage,
          tier: entry.tier,
          note: entry.note,
          ...(ids ? { danmakuIds: ids } : {})
        }
      })
    : undefined
  return stripNullish({
    ...value,
    ...(issues !== undefined ? { issues } : {}),
    ...(fontInventory !== undefined ? { fontInventory } : {})
  })
}

function compactBasExportResult(value: unknown): unknown {
  if (!isRecord(value)) return value
  const diagnostics = Array.isArray(value.diagnostics)
    ? value.diagnostics.map((d) => {
        if (!isRecord(d)) return d
        const ids = Array.isArray(d.danmakuIds) ? compressIdList(d.danmakuIds as string[]) : ''
        return stripNullish({
          level: d.level,
          message: d.message,
          ...(ids ? { danmakuIds: ids } : {})
        })
      })
    : undefined
  return stripNullish({
    ...value,
    ...(diagnostics !== undefined && diagnostics.length > 0 ? { diagnostics } : { diagnostics: undefined })
  })
}

function compactGroupsResult(value: unknown): unknown {
  if (!isRecord(value)) return value
  const groups = Array.isArray(value.groups)
    ? value.groups.map((g) => {
        if (!isRecord(g)) return g
        const ids = Array.isArray(g.danmakuIds) ? compressIdList(g.danmakuIds as string[]) : ''
        return {
          id: g.id,
          name: g.name,
          color: g.color,
          count: Array.isArray(g.danmakuIds) ? g.danmakuIds.length : 0,
          danmakuIds: ids
        }
      })
    : undefined
  return stripNullish({
    ...value,
    ...(groups !== undefined ? { groups } : {})
  })
}

function compactEditorState(value: unknown): unknown {
  if (!isRecord(value)) return value
  const uiSelectedIds = Array.isArray(value.uiSelectedIds) ? compressIdList(value.uiSelectedIds as string[]) : ''
  const compact: Record<string, unknown> = {
    version: value.version,
    ready: value.ready,
    projectMode: value.projectMode,
    ...(value.activeFolderProject ? { activeFolderProject: value.activeFolderProject } : {}),
    showProjectManager: value.showProjectManager,
    danmakuCount: value.danmakuCount,
    ...(value.timelineRange ? { timelineRange: value.timelineRange } : {}),
    uiSelectedCount: value.uiSelectedCount ?? 0,
    uiSelectedIds,
    screen: value.screen,
    maxLayers: value.maxLayers,
    ...(value.projectSettings ? { projectSettings: value.projectSettings } : {}),
    groupsCount: value.groupsCount ?? 0,
    ...(Array.isArray(value.groups) && value.groups.length > 0 ? { groups: value.groups } : {}),
    customTracksCount: value.customTracksCount ?? 0,
    markersCount: value.markersCount ?? 0,
    ...(value.bpm ? { bpm: value.bpm } : {}),
    canUndo: value.canUndo,
    canRedo: value.canRedo,
    media: isRecord(value.media)
      ? (value.media.hasMedia === false ? { hasMedia: false } : stripNullish(value.media))
      : value.media,
    useWebglVideoExport: value.useWebglVideoExport,
    videoExportEncoder: value.videoExportEncoder,
    videoExportContainer: value.videoExportContainer,
    videoExportCodec: value.videoExportCodec,
    videoExport: isRecord(value.videoExport) ? stripNullish(value.videoExport) : value.videoExport
  }
  return compact
}

function compactHistorySnapshots(value: unknown): unknown {
  if (!Array.isArray(value)) return value
  let currentIndex = -1
  const snapshots = value.map((entry) => {
    if (!isRecord(entry)) return entry
    if (entry.isCurrent === true && typeof entry.index === 'number') {
      currentIndex = entry.index
    }
    const changed = Array.isArray(entry.changedIds) ? compressIdList(entry.changedIds as string[]) : ''
    const created = Array.isArray(entry.createdIds) ? compressIdList(entry.createdIds as string[]) : ''
    const deleted = Array.isArray(entry.deletedIds) ? compressIdList(entry.deletedIds as string[]) : ''
    return {
      snapshotId: entry.snapshotId,
      index: entry.index,
      createdAt: entry.createdAt,
      ...(entry.description ? { description: entry.description } : {}),
      ...(entry.isCurrent === true ? { isCurrent: true } : {}),
      ...(changed ? { changedIds: changed } : {}),
      ...(created ? { createdIds: created } : {}),
      ...(deleted ? { deletedIds: deleted } : {})
    }
  })
  return { total: snapshots.length, currentIndex, snapshots }
}

function compactFileSystemState(value: unknown): unknown {
  if (!isRecord(value)) return value
  const projects = Array.isArray(value.projects)
    ? value.projects.map((proj) => {
        if (!isRecord(proj)) return proj
        const next: Record<string, unknown> = { ...stripNullish(proj) }
        if (isRecord(proj.config)) {
          const cfg = stripNullish(proj.config)
          if (cfg.description === '') delete cfg.description
          if (isRecord(cfg.media)) cfg.media = stripNullish(cfg.media)
          next.config = cfg
        }
        return next
      })
    : value.projects
  return {
    ...stripNullish(value),
    ...(projects !== undefined ? { projects } : {})
  }
}

function compactVideoExportResponse(value: unknown): unknown {
  return isRecord(value) ? stripNullish(value) : value
}

function compactGenericResult(value: unknown): unknown {
  if (!isRecord(value)) return value
  const cleaned = stripNullish(value)
  if (Array.isArray(cleaned.warnings) && cleaned.warnings.length === 0) {
    delete cleaned.warnings
  }
  return cleaned
}

function sanitizeLogsResult(value: unknown): unknown {
  if (!isRecord(value) || !Array.isArray(value.items)) return value
  const items = value.items.map((item) => {
    if (!isRecord(item) || item.additionalInfo === undefined) return item
    let serialized: string
    try {
      serialized = JSON.stringify(item.additionalInfo) ?? ''
    } catch {
      serialized = String(item.additionalInfo)
    }
    if (serialized.length <= MAX_LOG_ADDITIONAL_INFO_CHARS) return item
    return {
      ...item,
      additionalInfo: {
        truncated: true,
        originalChars: serialized.length,
        preview: serialized.slice(0, 1024) + '...'
      }
    }
  })
  return { ...value, items }
}

function resolveRequiredPath(value: string, label: string): string {
  if (value.includes('\0')) {
    throw new Error(`${label}不能包含空字符`)
  }
  const trimmed = value.trim()
  if (!trimmed) {
    throw new Error(`${label}不能为空`)
  }
  return resolve(trimmed)
}

function resolveOptionalPath(value?: string): string | undefined {
  if (value !== undefined && value.includes('\0')) {
    throw new Error('路径不能包含空字符')
  }
  const trimmed = value?.trim()
  return trimmed ? resolve(trimmed) : undefined
}

function createMcpServer() {
  const server = new McpServer({ name: 'm7-editor', version: '2.1.0' }, {
    capabilities: { tools: {} },
    instructions: '控制当前运行的 m7-editor 编辑会话。AI 操作与人类界面选区彻底隔离：所有依赖目标对象的编辑/删除工具必须显式传入 select（筛选命令，支持 id/startTime/endTime/group/track/trackLocked 等与 ! 取反）、ids（压缩范围字符串如 "1~3,7,19" 或数组）或 idsPath，不再隐式读写或覆盖界面选区（仅在用户明确要求操作界面当前选中项时才传 select:"selecting"）。强烈建议采用“程序生成 + 外部文件”工作流（jsonPath / inputPath / idsPath / outputPath）。get_frame 支持单帧 timeMs 或多帧 timesMs / range 自动网格拼图（contact sheet）。制作可发 B 站的合规工程时，请结合 get_editor_state.projectSettings 与目标导出参数，完成后跑 run_preflight_check 确保 0 错误再 export_xml / export_bas / export_video。轨道、编组、时间轴标记与可变 BPM 分段（manage_bpm，含按区间查询节拍/小节精确时间戳）均采用单次批量操作接口。reload_app 会清空内存历史快照与未保存状态，慎用。'
  })

  function registerTool<Schema extends z.ZodType>(
    name: string,
    title: string,
    description: string,
    inputSchema: Schema,
    invoke: (input: z.output<Schema>) => Promise<unknown>,
    readOnly = false
  ) {
    server.registerTool(name, {
      title,
      description,
      inputSchema,
      ...(readOnly ? { annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true } } : {})
    }, async (input) => {
      try {
        return resultForMcp(await invoke(input as z.output<Schema>))
      } catch (error) {
        return {
          content: [{ type: 'text' as const, text: error instanceof Error ? error.message : String(error) }],
          isError: true
        }
      }
    })
  }

  registerTool(
    'get_editor_state',
    '读取编辑器状态',
    '读取当前运行的 m7-editor 会话、工程、画布、工程合规/导出设置（projectSettings）、编组摘要、自定义轨道/标记数量、媒体信息（media）、时间轴弹幕范围（timelineRange）、视频导出状态，以及只读的界面当前选区（uiSelectedIds）。',
    emptyInput,
    async () => compactEditorState(await callEditor('editor.getState')),
    true
  )
  const measureTextEntryInput = z.strictObject({
    text: z.string().max(10_000).describe('要测量的弹幕文本（支持 \\n 换行）'),
    font: z.string().trim().min(1, '字体名称不能为空').default('Microsoft YaHei').describe('字体名称，默认 Microsoft YaHei'),
    size: z.number().finite().min(1, '字号 size 不能小于 1').max(2000, '字号 size 不能超过 2000').default(60).describe('字号（像素），默认 60'),
    zRotate: z.number().finite().default(0).describe('Z 轴旋转角度（度），默认 0'),
    stroke: z.boolean().default(false).describe('是否开启描边，默认 false')
  })
  registerTool(
    'measure_text',
    '测量文字渲染尺寸',
    '只读测量弹幕文本在当前编辑器渲染层的实际像素宽高（rawWidth/rawHeight）、Z 轴旋转后包围盒宽高（width/height）以及居中参考坐标（centerX/centerY）。支持 text（单条）、items（数组）或 inputPath（本机 JSON 文件，最多 2000 条）三选一，并支持 outputPath 将测量结果写入 JSON 文件仅返回摘要。',
    z.strictObject({
      text: z.string().max(10_000).optional().describe('单条测量时的文本；与 items、inputPath 三选一'),
      font: z.string().trim().min(1, '字体名称不能为空').optional().describe('单条测量时的字体，默认 Microsoft YaHei'),
      size: z.number().finite().min(1, '字号 size 不能小于 1').max(2000, '字号 size 不能超过 2000').optional().describe('单条测量时的字号（像素），默认 60'),
      zRotate: z.number().finite().optional().describe('单条测量时的 Z 轴旋转角度（度），默认 0'),
      stroke: z.boolean().optional().describe('单条测量时是否开启描边，默认 false'),
      items: z.array(measureTextEntryInput).min(1).max(100).optional().describe('批量测量的条目数组；与 text、inputPath 三选一'),
      inputPath: z.string().trim().min(1, 'inputPath 不能为空').optional().describe('本机 JSON 文件路径（支持条目数组、{ items: [...] } 或单条对象，最多 2000 条）；与 text、items 三选一'),
      outputPath: z.string().trim().min(1, 'outputPath 不能为空').optional().describe('可选输出 JSON 文件路径；传入时将测量结果写入文件并仅返回摘要')
    }).superRefine((input, context) => {
      const sourceCount = (input.text !== undefined ? 1 : 0) + (input.items !== undefined ? 1 : 0) + (input.inputPath !== undefined ? 1 : 0)
      if (sourceCount !== 1) {
        context.addIssue({ code: 'custom', message: '请在 text、items 和 inputPath 中三选一' })
      }
      if (
        (input.items !== undefined || input.inputPath !== undefined) &&
        (input.font !== undefined || input.size !== undefined || input.zRotate !== undefined || input.stroke !== undefined)
      ) {
        context.addIssue({
          code: 'custom',
          message: '使用 items 或 inputPath 批量测量时，请将 font、size、zRotate、stroke 写在每个条目内，不要与顶层单条参数混用'
        })
      }
    }),
    async (input) => {
      const outPath = input.outputPath ? await assertWritableOutputPath(input.outputPath, 'outputPath') : undefined
      let response: Record<string, unknown>

      if (input.inputPath !== undefined) {
        const { parsed } = await readJsonFile(input.inputPath, 'inputPath')
        const rawEntries = Array.isArray(parsed)
          ? parsed
          : (isRecord(parsed) && Array.isArray(parsed.items))
            ? parsed.items
            : isRecord(parsed)
              ? [parsed]
              : null
        if (!rawEntries) {
          throw new Error('inputPath 必须包含测量条目数组、{ items: [...] } 或单条测量对象')
        }
        const validatedItems = z.array(measureTextEntryInput)
          .min(1, '测量条目不能为空')
          .max(2000, '单次最多测量 2000 条')
          .parse(rawEntries)

        let screen: unknown = null
        const allResults: unknown[] = []
        for (let offset = 0; offset < validatedItems.length; offset += 500) {
          const chunk = validatedItems.slice(offset, offset + 500)
          const batchRes = await callEditor('editor.measureText', { items: chunk }) as { screen?: unknown; items?: unknown[] }
          if (screen === null && batchRes.screen !== undefined) screen = batchRes.screen
          if (Array.isArray(batchRes.items)) allResults.push(...batchRes.items)
        }
        response = { screen, items: allResults }
      } else if (input.items !== undefined) {
        response = await callEditor('editor.measureText', { items: input.items }) as Record<string, unknown>
      } else {
        response = await callEditor('editor.measureText', {
          text: input.text,
          font: input.font ?? 'Microsoft YaHei',
          size: input.size ?? 60,
          zRotate: input.zRotate ?? 0,
          stroke: input.stroke ?? false
        }) as Record<string, unknown>
      }

      if (outPath) {
        const screen = response.screen
        const items = Array.isArray(response.items)
          ? response.items
          : [(() => {
              const { screen: _ignored, ...rest } = response
              return rest
            })()]
        await writeFileAtomic(outPath, JSON.stringify({ screen, items }))
        return { ok: true, outputPath: outPath, count: items.length, screen }
      }
      return response
    },
    true
  )
  registerTool(
    'get_frame',
    '获取指定时间帧或多帧网格拼图',
    '在指定时间点渲染当前工程画面（JPEG）。支持三种互斥时间入参：单帧 timeMs、多帧数组 timesMs（1~25 帧）或等分时间区间 range（{ startMs, endMs, count: 2~25 }）。多帧模式在单次独立渲染窗口内连续截帧并合成网格拼图（contact sheet），自动选择每格像素最大的列数（可用 columns 覆盖），默认在每格左上角叠加时间戳角标（showTimestamp=true）。传入 outputPath 保存到本地文件且默认 returnImage=false 节省上下文；不传 outputPath 时默认返回图片。不移动主窗口播放头或修改工程。',
    z.strictObject({
      timeMs: z.number().finite().nonnegative().optional().describe('单帧时间点（毫秒）；与 timesMs、range 三选一'),
      timesMs: z.array(z.number().finite().nonnegative()).min(1, 'timesMs 至少包含 1 个时间点').max(25, 'timesMs 单次最多 25 帧').optional().describe('多帧时间点数组（毫秒，1~25 帧），超过 1 帧时合成网格拼图；与 timeMs、range 三选一'),
      range: z.strictObject({
        startMs: z.number().finite().nonnegative().describe('区间起点（毫秒）'),
        endMs: z.number().finite().positive().describe('区间终点（毫秒，必须大于 startMs）'),
        count: z.number().int().min(2, 'range.count 至少为 2').max(25, 'range.count 最多为 25').describe('等分采样帧数（2~25，含首尾）')
      }).superRefine((r, ctx) => {
        if (r.endMs <= r.startMs) {
          ctx.addIssue({ code: 'custom', message: 'range.endMs 必须大于 range.startMs' })
        }
      }).optional().describe('等分采样时间区间；与 timeMs、timesMs 三选一'),
      columns: z.number().int().min(1).max(10).optional().describe('可选网格列数（1~10，仅多帧模式有效；省略时自动按画面比例最大化单格清晰度）'),
      showTimestamp: z.boolean().optional().describe('多帧网格模式下是否在每格左上角叠加 #序号 与时间戳角标，默认 true'),
      maxDimension: z.number().int().min(16).max(1920).optional().describe('输出图像最长边像素（16~1920）；单帧默认 1280，多帧网格默认 1600'),
      outputPath: z.string().trim().min(1, 'outputPath 不能为空').optional().describe('可选本地保存路径（推荐 .jpg/.jpeg，输出格式为 JPEG）'),
      returnImage: z.boolean().optional().describe('是否在响应中返回图片；不传 outputPath 时默认 true，传入 outputPath 时默认 false')
    }).superRefine((input, context) => {
      const modeCount = (input.timeMs !== undefined ? 1 : 0)
        + (input.timesMs !== undefined ? 1 : 0)
        + (input.range !== undefined ? 1 : 0)
      if (modeCount !== 1) {
        context.addIssue({ code: 'custom', message: '请在 timeMs、timesMs 和 range 中三选一' })
      }
      const isSingle = input.timeMs !== undefined || (input.timesMs !== undefined && input.timesMs.length === 1)
      if (isSingle && input.columns !== undefined) {
        context.addIssue({ code: 'custom', message: '单帧截图不支持传入 columns 参数' })
      }
    }),
    async (input) => {
      const outPath = input.outputPath ? await assertWritableOutputPath(input.outputPath, 'outputPath') : undefined
      let resolvedTimesMs: number[]
      if (input.timeMs !== undefined) {
        resolvedTimesMs = [input.timeMs]
      } else if (input.timesMs !== undefined) {
        resolvedTimesMs = input.timesMs
      } else {
        const { startMs, endMs, count } = input.range!
        resolvedTimesMs = Array.from({ length: count }, (_, i) => (
          Math.round(startMs + ((endMs - startMs) * i) / (count - 1))
        ))
      }
      const isMulti = resolvedTimesMs.length > 1
      const maxDimension = input.maxDimension ?? (isMulti ? 1600 : 1280)
      const frame = await callEditor('editor.captureFrame', {
        timesMs: resolvedTimesMs,
        maxDimension,
        ...(isMulti && input.columns !== undefined ? { columns: input.columns } : {}),
        ...(isMulti && input.showTimestamp !== undefined ? { showTimestamp: input.showTimestamp } : {})
      }) as {
        dataBase64: string
        mimeType: string
        width: number
        height: number
        timeMs?: number
        timesMs?: number[]
        columns?: number
        rows?: number
        frames?: unknown[]
      }
      const returnImage = input.returnImage ?? (outPath === undefined)
      if (outPath) {
        await writeFileAtomic(outPath, Buffer.from(frame.dataBase64, 'base64'))
        return { ...frame, outputPath: outPath, returnImage }
      }
      return frame
    },
    true
  )
  registerTool(
    'list_danmakus',
    '读取或筛选弹幕',
    '只读查询弹幕，与界面选区彻底隔离。支持通过 select（筛选命令，支持 id/startTime/endTime/group/track 等与 ! 取反）、ids（压缩范围字符串或数组）或 idsPath 指定范围；三者均省略时读取全部弹幕（如需读取用户当前界面选区，可显式传 select:"selecting"）。支持 idsOnly 仅返回压缩 ID 列表，强烈推荐传入 outputPath 直接导出全量弹幕 JSON 到磁盘供脚本分析。',
    z.strictObject({
      select: selectParamInput.optional(),
      ids: idsParamInput.optional(),
      idsPath: idsPathParamInput.optional(),
      offset: z.number().int().nonnegative().max(1_000_000).default(0),
      limit: z.number().int().min(1).max(100_000).optional().describe('读取条数；直接返回时默认 100（上限 500），传入 outputPath 且省略时导出全部匹配项'),
      outputPath: z.string().trim().min(1, 'outputPath 不能为空').optional().describe('可选输出 JSON 文件路径；传入时由桌面端直接写出弹幕文件并仅返回摘要'),
      idsOnly: z.boolean().optional().describe('为 true 时仅返回匹配弹幕总数与压缩 ID 范围字符串；与 outputPath 互斥')
    }).superRefine((input, context) => {
      validateTargetSelection(input, context, false)
      if (input.idsOnly === true && input.outputPath !== undefined) {
        context.addIssue({ code: 'custom', message: 'idsOnly 与 outputPath 不能同时使用' })
      }
      if (input.outputPath === undefined && input.limit !== undefined && input.limit > 500) {
        context.addIssue({ code: 'custom', message: '未使用 outputPath 时 limit 不能超过 500' })
      }
    }),
    async (input) => {
      const outPath = input.outputPath ? await assertWritableOutputPath(input.outputPath, 'outputPath') : undefined
      const target = await resolveTargetPayload(input)

      if (outPath) {
        const res = await callEditor('editor.getDanmakus', {
          ...target,
          offset: input.offset,
          ...(input.limit !== undefined ? { limit: input.limit } : {}),
          outputPath: outPath
        }) as Record<string, unknown>
        return {
          ok: true,
          outputPath: res.outputPath ?? outPath,
          total: res.total,
          offset: res.offset,
          exportedCount: res.exportedCount,
          ...(Array.isArray(res.ids) ? { ids: compressIdList(res.ids as string[]) } : {})
        }
      }

      if (input.idsOnly === true) {
        const res = await callEditor('editor.getDanmakus', {
          ...target,
          idsOnly: true
        }) as { total: number; ids: string[] }
        return {
          total: res.total,
          ids: compressIdList(res.ids)
        }
      }

      return callEditor('editor.getDanmakus', {
        ...target,
        offset: input.offset,
        limit: input.limit ?? 100
      })
    },
    true
  )

  const UPDATABLE_FIELD_PATHS = [
    'layer', 'startTime', 'content.text', 'content.font', 'content.size', 'content.color', 'content.stroke',
    'transform.start.x', 'transform.start.y', 'transform.end.x', 'transform.end.y',
    'transform.zRotate', 'transform.yRotate', 'opacity.from', 'opacity.to',
    'animation.duration', 'animation.moveDuration', 'animation.delay', 'animation.easing'
  ] as const
  const updatableFieldInput = z.enum(UPDATABLE_FIELD_PATHS)
  const upsetMethodInput = z.strictObject({
    op: z.literal('upset'),
    seed: z.number().finite().optional().describe('可选随机种子；传入后可复现相同的打乱顺序')
  }).describe('在目标弹幕范围内随机打乱该字段现有值（仅限传此对象，不能与表达式或赋值混用；避免与文本内容 "upset" 混淆）')
  const fieldMethodInput = z.union([z.string(), z.number().finite(), z.boolean(), upsetMethodInput])

  registerTool(
    'apply_field_update',
    '更新目标弹幕字段',
    '通过统一编辑 API 修改目标弹幕的单个字段，不读写或干扰人类界面选区。必须通过 select、ids 或 idsPath 三选一显式指定目标。支持文本/颜色/字体/描边/缓动/数值赋值、相对运算、随机值、$ 数学表达式或 { "op": "upset", "seed?": 数字 }。',
    z.strictObject({
      select: selectParamInput.optional(),
      ids: idsParamInput.optional(),
      idsPath: idsPathParamInput.optional(),
      field: updatableFieldInput.describe('字段路径，例如 transform.start.x、content.text、opacity.from'),
      method: fieldMethodInput
        .describe('字段输入值/操作方法（数字字段支持 +2、* 等规则及 $表达式），或 { "op": "upset", "seed?": 数字 }'),
      allowNegative: allowNegativeParamInput
    }).superRefine((input, context) => validateTargetSelection(input, context, true)),
    async (input) => compactEditorApiResult(await callEditor('editor.applyFieldUpdate', {
      ...(await resolveTargetPayload(input)),
      field: input.field,
      method: input.method,
      ...(input.allowNegative !== undefined ? { allowNegative: input.allowNegative } : {})
    }))
  )
  const fieldUpdateItemInput = z.strictObject({
    field: updatableFieldInput.describe('字段路径，例如 transform.start.x、content.text、opacity.from'),
    method: fieldMethodInput
      .describe('赋值/运算/随机/$表达式，或 { "op": "upset", "seed?": 数字 }（与表达式互斥）')
  })
  const stepsArraySchema = z.array(
    z.array(fieldUpdateItemInput).min(1).max(50).describe('同一执行步内的更新列表；同一步内共享步前原值快照，字段不可重复')
  ).min(1).max(50).describe('按顺序执行的步骤二维数组，例如 [[{field:"transform.start.x",method:"$endX"},{field:"transform.end.x",method:"$startX"}], [{field:"content.text",method:{op:"upset"}}]]')
    .superRefine((steps, context) => {
      const totalEntries = steps.reduce((total, step) => total + step.length, 0)
      if (totalEntries > 200) {
        context.addIssue({ code: 'custom', message: '所有步骤的更新条目总数不能超过 200' })
      }
      steps.forEach((step, stepIndex) => {
        const seen = new Set<string>()
        for (const item of step) {
          if (seen.has(item.field)) {
            context.addIssue({
              code: 'custom',
              message: `第 ${stepIndex + 1} 步中存在重复字段：${item.field}（如需先后多次修改同一字段，请拆到不同步骤）`
            })
            break
          }
          seen.add(item.field)
        }
      })
    })
  registerTool(
    'apply_field_updates',
    '批量分步更新目标弹幕多字段',
    '在单次原子操作（单个撤销步骤）中，按二维数组 steps 分步更新目标弹幕的多个字段，不读写人类界面选区。必须通过 select、ids 或 idsPath 三选一显式指定目标。支持直接传 steps 或通过 inputPath 读取本机 JSON 文件（{ steps: [...] } 或二维数组）。',
    z.strictObject({
      select: selectParamInput.optional(),
      ids: idsParamInput.optional(),
      idsPath: idsPathParamInput.optional(),
      steps: stepsArraySchema.optional(),
      inputPath: z.string().trim().min(1, 'inputPath 不能为空').optional().describe('本机 JSON 文件路径（包含 { steps: [...] } 或步骤二维数组）；与 steps 二选一'),
      allowNegative: allowNegativeParamInput
    }).superRefine((input, context) => {
      validateTargetSelection(input, context, true)
      if ((input.steps !== undefined) === (input.inputPath !== undefined)) {
        context.addIssue({ code: 'custom', message: '请在 steps 和 inputPath 中二选一' })
      }
    }),
    async (input) => {
      let resolvedSteps = input.steps
      if (input.inputPath !== undefined) {
        const { parsed } = await readJsonFile(input.inputPath, 'inputPath')
        const rawSteps = Array.isArray(parsed)
          ? parsed
          : (isRecord(parsed) ? parsed.steps : undefined)
        resolvedSteps = stepsArraySchema.parse(rawSteps)
      }
      return compactEditorApiResult(await callEditor('editor.applyFieldUpdate', {
        ...(await resolveTargetPayload(input)),
        field: '@danmaku.updateFields',
        method: { steps: resolvedSteps },
        ...(input.allowNegative !== undefined ? { allowNegative: input.allowNegative } : {})
      }))
    }
  )
  const danmakuObjectInput = z.record(z.string(), z.unknown())
  const colorStringInput = z.string().trim().min(1, '颜色不能为空').refine(
    isValidColorInput,
    '颜色格式无效（支持 #RGB、#RRGGBB 或 rgb(r,g,b)）'
  )
  const numericGenerationRule = z.discriminatedUnion('mode', [
    z.strictObject({
      mode: z.literal('range'),
      start: z.number().finite(),
      end: z.number().finite(),
      expression: z.string().trim().min(1, 'expression 不能为空字符串').max(2000).optional().describe('可选数学表达式；支持 S、E、i、n、t、width、height、rawWidth、rawHeight、boxWidth、boxHeight、bezier(...)、seededRandom(seed, index?) 及其他字段路径（注意避免宽高变量的循环引用）')
    }),
    z.strictObject({
      mode: z.literal('relative'),
      start: z.number().finite(),
      step: z.union([z.number().finite(), z.string().trim().min(1, 'step 不能为空')]).describe('creationTools 相对步长，例如 +20、*1.1')
    }),
    z.strictObject({
      mode: z.literal('cycle'),
      values: z.array(z.union([z.number().finite(), z.string().trim().min(1, 'cycle 表达式不能为空').max(1000)])).min(1).max(10_000)
    })
  ])
  const colorGenerationRule = z.discriminatedUnion('mode', [
    z.strictObject({ mode: z.literal('range'), start: colorStringInput, target: colorStringInput }),
    z.strictObject({
      mode: z.literal('relative'),
      start: colorStringInput,
      target: colorStringInput,
      alpha: z.union([z.number().finite(), z.string().trim().min(1)]).refine(
        isValidAlphaValue,
        'alpha 必须是 0 到 1 之间的数字'
      )
    }),
    z.strictObject({ mode: z.literal('cycle'), values: z.array(colorStringInput).min(1).max(10_000) })
  ])
  const textGenerationRule = z.discriminatedUnion('mode', [
    z.strictObject({ mode: z.literal('assign'), value: z.string().max(10_000).describe('文字；可使用反引号模板，例如 `第 ${i + 1} 条`（模板内不允许引用 rawWidth/rawHeight/boxWidth/boxHeight）') }),
    z.strictObject({ mode: z.literal('cycle'), values: z.array(z.string().max(10_000)).min(1).max(10_000) })
  ])
  const fontGenerationRule = z.discriminatedUnion('mode', [
    z.strictObject({ mode: z.literal('assign'), value: z.string().trim().min(1, '字体名称不能为空') }),
    z.strictObject({ mode: z.literal('cycle'), values: z.array(z.string().trim().min(1, '字体名称不能为空')).min(1).max(10_000) })
  ])
  const strokeGenerationRule = z.discriminatedUnion('mode', [
    z.strictObject({ mode: z.literal('assign'), value: z.boolean() }),
    z.strictObject({ mode: z.literal('cycle'), values: z.array(z.boolean()).min(1).max(10_000) })
  ])
  const easingGenerationRule = z.discriminatedUnion('mode', [
    z.strictObject({ mode: z.literal('assign'), value: z.enum(['speedup', 'speeddown']) }),
    z.strictObject({ mode: z.literal('cycle'), values: z.array(z.enum(['speedup', 'speeddown'])).min(1).max(10_000) })
  ])
  const generationRules = z.strictObject({
    layer: numericGenerationRule.optional(),
    startTime: numericGenerationRule.optional(),
    'content.size': numericGenerationRule.optional(),
    'transform.start.x': numericGenerationRule.optional(),
    'transform.start.y': numericGenerationRule.optional(),
    'transform.end.x': numericGenerationRule.optional(),
    'transform.end.y': numericGenerationRule.optional(),
    'transform.zRotate': numericGenerationRule.optional(),
    'transform.yRotate': numericGenerationRule.optional(),
    'opacity.from': numericGenerationRule.optional(),
    'opacity.to': numericGenerationRule.optional(),
    'animation.duration': numericGenerationRule.optional(),
    'animation.moveDuration': numericGenerationRule.optional(),
    'animation.delay': numericGenerationRule.optional(),
    'content.color': colorGenerationRule.optional(),
    'content.text': textGenerationRule.optional(),
    'content.font': fontGenerationRule.optional(),
    'content.stroke': strokeGenerationRule.optional(),
    'animation.easing': easingGenerationRule.optional()
  }).refine((rules) => Object.values(rules).some((rule) => rule !== undefined), 'rules 至少需要提供一个字段规则')
  const generatedRuleFileSchema = z.strictObject({
    quantity: z.number().int().min(1).max(10_000),
    alignToTimeMs: z.number().finite().nonnegative().optional(),
    rules: generationRules
  })

  registerTool(
    'create_generated_danmakus',
    '按 creationTools 规则生成弹幕',
    '用 creationTools 同一规则引擎批量生成并创建弹幕（单次最多 10000 条），不改变人类界面选区。可直接传 quantity + rules，或通过 inputPath 从本机 JSON 文件读取 { quantity, rules, alignToTimeMs? }；省略 alignToTimeMs 时保留规则生成的绝对 startTime；传入 alignToTimeMs（毫秒）时将整批最早的生成弹幕对齐到该时间点并自动分配层级。',
    z.strictObject({
      quantity: z.number().int().min(1).max(10_000).optional(),
      alignToTimeMs: z.number().finite().nonnegative().optional().describe('可选目标对齐时间（毫秒）；传入时将整批最早的生成弹幕对齐到该时间点并按插入规则分配层级；省略时保留规则生成的绝对 startTime'),
      rules: generationRules.optional(),
      inputPath: z.string().trim().min(1, 'inputPath 不能为空').optional().describe('本机 JSON 文件路径（包含 { quantity, rules, alignToTimeMs? }）；与 quantity/rules 二选一')
    }).superRefine((input, context) => {
      if (input.inputPath !== undefined) {
        if (input.quantity !== undefined || input.rules !== undefined) {
          context.addIssue({ code: 'custom', message: '使用 inputPath 时不要同时传入 quantity 或 rules' })
        }
      } else if (input.quantity === undefined || input.rules === undefined) {
        context.addIssue({ code: 'custom', message: '未传入 inputPath 时，quantity 和 rules 均为必填项' })
      }
    }),
    async (input) => {
      let payload: { quantity: number; rules: z.output<typeof generationRules>; alignToTimeMs?: number }
      if (input.inputPath !== undefined) {
        const { parsed } = await readJsonFile(input.inputPath, 'inputPath')
        const spec = generatedRuleFileSchema.parse(parsed)
        const alignToTimeMs = input.alignToTimeMs ?? spec.alignToTimeMs
        payload = {
          quantity: spec.quantity,
          rules: spec.rules,
          ...(alignToTimeMs !== undefined ? { alignToTimeMs } : {})
        }
      } else {
        payload = {
          quantity: input.quantity!,
          rules: input.rules!,
          ...(input.alignToTimeMs !== undefined ? { alignToTimeMs: input.alignToTimeMs } : {})
        }
      }
      return compactEditorApiResult(await callEditor('editor.createGeneratedDanmakus', payload))
    }
  )

  registerTool(
    'create_danmakus',
    '创建弹幕',
    '从本机 JSON 文件（推荐，支持最多 32 MiB / 10000 条且由桌面端直接读取，不占上下文与桥接载荷）或直接传入的弹幕对象/数组创建弹幕。省略 alignToTimeMs 时保留输入弹幕的绝对 startTime；传入 alignToTimeMs（毫秒）时按 insertDanmakus 规则将整批最早的弹幕对齐到该时间点并自动分配层级。输入中的 id 会被忽略。',
    z.strictObject({
      danmaku: z.union([danmakuObjectInput, z.array(danmakuObjectInput).min(1).max(5000)]).optional().describe('一个弹幕对象或弹幕对象数组（大批量建议使用脚本写文件后改传 jsonPath）'),
      jsonPath: z.string().trim().min(1, 'jsonPath 不能为空').optional().describe('推荐：本机 JSON 文件路径；相对路径以 MCP 工作目录为基准。支持弹幕对象、弹幕数组或包含 danmakus/items 数组的工程 JSON（最大 32 MiB、10000 条）'),
      alignToTimeMs: z.number().finite().nonnegative().optional().describe('可选目标对齐时间（毫秒）；传入时将整批最早的弹幕对齐到该时间点并按插入规则分配层级；省略时保留输入弹幕的绝对 startTime')
    }).superRefine((input, context) => {
      if ((input.danmaku !== undefined) === (input.jsonPath !== undefined)) {
        context.addIssue({ code: 'custom', message: '请在 danmaku 对象和 jsonPath 路径中二选一' })
      }
    }),
    async (input) => {
      if (input.jsonPath !== undefined) {
        const resolvedPath = await validateDanmakusJsonFile(input.jsonPath)
        return compactEditorApiResult(await callEditor('editor.createDanmakusFromFile', {
          jsonPath: resolvedPath,
          ...(input.alignToTimeMs !== undefined ? { alignToTimeMs: input.alignToTimeMs } : {})
        }))
      }
      const danmakus = extractDanmakuDrafts(input.danmaku, 'danmaku 参数', 5000)
      return compactEditorApiResult(await callEditor('editor.applyFieldUpdate', {
        field: '@danmaku.create',
        method: {
          danmakus,
          ...(input.alignToTimeMs !== undefined ? { alignToTimeMs: input.alignToTimeMs } : {})
        }
      }))
    }
  )
  registerTool(
    'delete_danmakus',
    '删除目标弹幕',
    '删除目标弹幕，与界面选区隔离。必须在 select（筛选命令）、ids（压缩范围字符串或数组）或 idsPath/inputPath 中指定目标；若指定 ids 中任一项不存在，会整批拒绝且不做部分删除。',
    z.strictObject({
      select: selectParamInput.optional(),
      ids: idsParamInput.optional(),
      idsPath: idsPathParamInput.optional(),
      inputPath: z.string().trim().min(1, 'inputPath 不能为空').optional().describe('idsPath 的兼容别名：本机 JSON 文件路径（包含 ID 范围字符串、ID 数组或含 ids/danmakus 的对象）；与 select、ids、idsPath 互斥')
    }).superRefine((input, context) => {
      const count = (input.select !== undefined ? 1 : 0)
        + (input.ids !== undefined ? 1 : 0)
        + (input.idsPath !== undefined ? 1 : 0)
        + (input.inputPath !== undefined ? 1 : 0)
      if (count !== 1) {
        context.addIssue({ code: 'custom', message: '请在 select、ids、idsPath（或 inputPath）中严格选择一项指定删除目标' })
      }
    }),
    async (input) => {
      const filePath = input.idsPath ?? input.inputPath
      const target = await resolveTargetPayload({
        select: input.select,
        ids: input.ids,
        idsPath: filePath
      })
      return compactEditorApiResult(await callEditor('editor.applyFieldUpdate', {
        ...target,
        field: '@danmaku.delete',
        method: {}
      }))
    }
  )
  registerTool(
    'update_editor_settings',
    '更新工程画布与导出/合规设置',
    '更新工程画布宽高、最大轨道层数、预览渲染引擎（previewRenderer: dom / webgl，随工程保存并作为视频导出默认渲染方式），以及工程级的 XML 导出与负值合规开关（exportXmlAsRatio / exportXmlDurationOffsetEnabled / allowNegativeValues）。',
    z.strictObject({
      screenWidth: z.number().finite().positive().max(16384).optional(),
      screenHeight: z.number().finite().positive().max(16384).optional(),
      maxLayers: z.number().finite().positive().max(10000).optional(),
      previewRenderer: z.enum(['dom', 'webgl']).optional().describe('工程实时预览渲染引擎（dom 为默认，webgl 适合超高密度场景；视频导出默认跟随此设置）'),
      exportXmlAsRatio: z.boolean().optional().describe('是否开启 XML 按百分比（比例）导出'),
      exportXmlDurationOffsetEnabled: z.boolean().optional().describe('是否开启导出 XML 时生存时间 +50ms 处理'),
      allowNegativeValues: z.boolean().optional().describe('是否允许负值坐标与负数值（同时影响发送前体检中负坐标的严重等级）')
    }).refine(
      (input) => Object.values(input).some((v) => v !== undefined),
      '请至少提供一个待更新的设置项'
    ),
    async (input) => compactEditorApiResult(await callEditor('editor.applyFieldUpdate', { field: '@editor.settings', method: input }))
  )
  registerTool(
    'save_folder_project',
    '保存文件夹工程',
    '将当前工程保存到已打开的文件夹工程目录。单文件工程会返回明确错误。',
    emptyInput,
    async () => compactGenericResult(await callEditor('editor.saveFolderProject'))
  )
  registerTool(
    'backup_folder_project',
    '备份文件夹工程',
    '保存当前工程并在文件夹工程的 backup 目录创建备份。单文件工程会返回明确错误。',
    emptyInput,
    async () => compactGenericResult(await callEditor('editor.backupFolderProject'))
  )
  registerTool(
    'get_file_system_state',
    '获取工程文件系统状态',
    '读取应用配置路径、日志目录、默认文件夹工程目录、全局设置以及已注册的文件夹工程列表，并同步刷新界面的工程管理列表；在 ready 为 false 时也可调用。',
    emptyInput,
    async () => compactFileSystemState(await callEditor('editor.getFileSystemState')),
    true
  )
  registerTool(
    'check_folder_project_path',
    '检查文件夹工程路径',
    '检查指定父目录（省略时使用默认工程目录）下按工程名称安全化后的文件夹工程路径是否已存在。',
    z.strictObject({
      name: z.string().trim().min(1),
      parentDir: z.string().optional()
    }),
    async (input) => compactGenericResult(await callEditor('editor.checkFolderProjectPath', {
      name: input.name,
      parentDir: resolveOptionalPath(input.parentDir)
    })),
    true
  )
  registerTool(
    'create_folder_project',
    '创建文件夹工程',
    '创建文件夹工程并立即加载到编辑器（同 UI 手动创建：切换到新工程、重置历史快照、刷新工程列表并关闭工程管理弹窗）。可通过 fromCurrent 从当前画布创建，或通过 fromProjectPath 从已有 JSON 工程文件创建，或留空创建默认空白工程；支持在 ready 为 false 时调用。',
    z.strictObject({
      name: z.string().trim().min(1),
      parentDir: z.string().optional(),
      fromCurrent: z.boolean().optional(),
      fromProjectPath: z.string().optional(),
      mediaPath: z.string().optional(),
      copyMedia: z.boolean().default(true),
      description: z.string().optional()
    }).superRefine((value, context) => {
      if (value.fromCurrent && value.fromProjectPath?.trim()) {
        context.addIssue({ code: 'custom', message: 'fromCurrent 与 fromProjectPath 不能同时指定' })
      }
    }),
    async (input) => compactGenericResult(await callEditor('editor.createFolderProject', {
      name: input.name,
      parentDir: resolveOptionalPath(input.parentDir),
      fromCurrent: input.fromCurrent ?? false,
      fromProjectPath: resolveOptionalPath(input.fromProjectPath),
      mediaPath: resolveOptionalPath(input.mediaPath),
      copyMedia: input.copyMedia,
      description: input.description
    }))
  )
  registerTool(
    'load_folder_project',
    '加载文件夹工程',
    '按工程文件夹路径加载已注册或有效的文件夹工程，重置历史快照、刷新工程列表并关闭工程管理弹窗（非阻塞，不弹确认框）；支持在 ready 为 false 时调用。',
    z.strictObject({ projectPath: z.string().trim().min(1) }),
    async (input) => compactGenericResult(await callEditor('editor.loadFolderProject', {
      projectPath: resolveRequiredPath(input.projectPath, '工程路径')
    }))
  )
  registerTool(
    'import_folder_project',
    '导入文件夹工程',
    '按本地文件夹路径导入外部文件夹工程，将其注册到应用工程列表并立即加载到编辑器（重置历史快照、刷新工程列表并关闭工程管理弹窗）；支持在 ready 为 false 时调用。',
    z.strictObject({ projectPath: z.string().trim().min(1) }),
    async (input) => compactGenericResult(await callEditor('editor.importFolderProject', {
      projectPath: resolveRequiredPath(input.projectPath, '工程路径')
    }))
  )
  registerTool(
    'edit_folder_project',
    '编辑文件夹工程配置',
    '编辑文件夹工程的名称、说明、父目录或媒体引用方式（内部拷贝 vs 外部链接），并刷新工程列表。若目标正是当前打开的文件夹工程，会同步更新内存中的工程路径、配置与媒体绑定，同时保留未保存的弹幕编辑；支持在 ready 为 false 时调用。',
    z.strictObject({
      projectPath: z.string().trim().min(1),
      name: z.string().trim().min(1).optional(),
      newParentDir: z.string().optional(),
      mediaUseExternalLink: z.boolean().optional(),
      mediaExternalPath: z.string().optional(),
      description: z.string().optional()
    }).superRefine((value, context) => {
      const hasUpdate = value.name !== undefined
        || value.newParentDir !== undefined
        || value.mediaUseExternalLink !== undefined
        || value.mediaExternalPath !== undefined
        || value.description !== undefined
      if (!hasUpdate) {
        context.addIssue({
          code: 'custom',
          message: '至少需要提供一个待更新字段（name、newParentDir、mediaUseExternalLink、mediaExternalPath 或 description）'
        })
      }
      if (value.newParentDir !== undefined && !value.newParentDir.trim()) {
        context.addIssue({ code: 'custom', message: 'newParentDir 不能为空字符串' })
      }
    }),
    async (input) => compactGenericResult(await callEditor('editor.editFolderProject', {
      projectPath: resolveRequiredPath(input.projectPath, '工程路径'),
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.newParentDir !== undefined ? { newParentDir: resolveRequiredPath(input.newParentDir, '目标父目录') } : {}),
      ...(input.mediaUseExternalLink !== undefined ? { mediaUseExternalLink: input.mediaUseExternalLink } : {}),
      ...(input.mediaExternalPath !== undefined ? { mediaExternalPath: resolveOptionalPath(input.mediaExternalPath) ?? '' } : {}),
      ...(input.description !== undefined ? { description: input.description } : {})
    }))
  )
  registerTool(
    'delete_folder_project',
    '删除文件夹工程',
    '将已注册的文件夹工程移入系统回收站并从工程列表中移除；若删除的正是当前打开的工程，会与界面一致地切换到单文件模式而不覆盖当前内存状态。仅允许删除已注册工程，不会弹出确认框。',
    z.strictObject({ projectPath: z.string().trim().min(1) }),
    async (input) => compactGenericResult(await callEditor('editor.deleteFolderProject', {
      projectPath: resolveRequiredPath(input.projectPath, '工程路径')
    }))
  )
  registerTool(
    'import_single_project',
    '导入单文件工程（JSON）',
    '读取指定 .json 工程文件并进入单文件模式加载到编辑器（重置历史快照、触发缓冲重构并关闭工程管理弹窗），与工程管理界面顶部的“导入工程”行为一致；支持在 ready 为 false 时调用。',
    z.strictObject({ projectPath: z.string().trim().min(1) }),
    async (input) => compactGenericResult(await callEditor('editor.importSingleProject', {
      projectPath: resolveRequiredPath(input.projectPath, '工程文件路径')
    }))
  )
  registerTool(
    'import_xml_danmakus',
    '导入 XML 弹幕文件',
    '读取指定 Bilibili .xml 弹幕文件并按当前画布尺寸、XML 偏移设置与最大层数解析，切换到单文件模式、重置历史快照、触发缓冲重构并关闭工程管理弹窗，与工程管理界面顶部的“导入 XML”行为一致；支持在 ready 为 false 时调用。',
    z.strictObject({ xmlPath: z.string().trim().min(1) }),
    async (input) => compactGenericResult(await callEditor('editor.importXmlDanmakus', {
      xmlPath: resolveRequiredPath(input.xmlPath, 'XML 文件路径')
    }))
  )
  registerTool(
    'skip_folder_project',
    '跳过或关闭工程管理器',
    '与工程管理弹窗右上角“跳过/关闭”按钮行为一致：若当前处于启动初始化阶段（ready 为 false），则跳过文件夹工程并进入单文件模式（如有本地缓存则加载）；否则仅关闭工程管理弹窗。',
    emptyInput,
    async () => compactGenericResult(await callEditor('editor.skipFolderProject'))
  )
  registerTool(
    'get_editor_logs',
    '查询编辑器日志',
    '读取当前运行会话中最近的界面日志，按时间倒序返回；不会读取磁盘上的旧日志文件。可传入 outputPath 将日志写入 JSON 文件仅返回摘要。',
    z.strictObject({
      type: z.enum(['info', 'success', 'warn', 'error']).optional(),
      offset: z.number().int().nonnegative().max(1_000_000).default(0),
      limit: z.number().int().min(1).max(100_000).optional(),
      outputPath: z.string().trim().min(1, 'outputPath 不能为空').optional().describe('可选输出 JSON 文件路径；传入时将日志写入文件并仅返回摘要')
    }).superRefine((input, context) => {
      if (input.outputPath === undefined && input.limit !== undefined && input.limit > 500) {
        context.addIssue({ code: 'custom', message: '未使用 outputPath 时 limit 不能超过 500' })
      }
    }),
    async (input) => {
      const outPath = input.outputPath ? await assertWritableOutputPath(input.outputPath, 'outputPath') : undefined
      if (!outPath) {
        return sanitizeLogsResult(await callEditor('editor.getLogs', {
          ...(input.type !== undefined ? { type: input.type } : {}),
          offset: input.offset,
          limit: input.limit ?? 100
        }))
      }
      const collected: unknown[] = []
      let total = 0
      let nextOffset = input.offset
      const maxToRead = input.limit ?? Infinity
      while (collected.length < maxToRead) {
        const pageLimit = Math.min(500, maxToRead - collected.length)
        const page = sanitizeLogsResult(await callEditor('editor.getLogs', {
          ...(input.type !== undefined ? { type: input.type } : {}),
          offset: nextOffset,
          limit: pageLimit
        })) as { total?: number; items?: unknown[] }
        total = typeof page.total === 'number' ? page.total : total
        const pageItems = Array.isArray(page.items) ? page.items : []
        if (pageItems.length === 0) break
        collected.push(...pageItems)
        nextOffset += pageItems.length
        if (nextOffset >= total) break
      }
      await writeFileAtomic(outPath, JSON.stringify({
        total,
        offset: input.offset,
        exportedCount: collected.length,
        items: collected
      }))
      return { ok: true, outputPath: outPath, total, offset: input.offset, exportedCount: collected.length }
    },
    true
  )
  registerTool(
    'list_history_snapshots',
    '列出历史快照',
    '列出当前内存撤销历史中的快照 ID、时间、说明和涉及的压缩弹幕 ID（如 "1~3,7,19"）。可传入 outputPath 将快照列表写入 JSON 文件。',
    z.strictObject({
      outputPath: z.string().trim().min(1, 'outputPath 不能为空').optional().describe('可选输出 JSON 文件路径')
    }),
    async (input) => {
      const outPath = input.outputPath ? await assertWritableOutputPath(input.outputPath, 'outputPath') : undefined
      const compacted = compactHistorySnapshots(await callEditor('editor.getHistorySnapshots')) as {
        total?: number
        currentIndex?: number
        snapshots?: unknown[]
      }
      if (outPath) {
        await writeFileAtomic(outPath, JSON.stringify(compacted))
        return {
          ok: true,
          outputPath: outPath,
          total: compacted.total ?? 0,
          currentIndex: compacted.currentIndex ?? -1
        }
      }
      return compacted
    },
    true
  )
  registerTool(
    'get_history_snapshot',
    '查询历史快照弹幕',
    '按快照 ID 查询该历史状态中的弹幕详情，支持 offset/limit 分页或通过 outputPath 直接写出完整快照弹幕到 JSON 文件。先调用 list_history_snapshots 获取快照 ID。',
    z.strictObject({
      snapshotId: z.string().trim().min(1, 'snapshotId 不能为空'),
      offset: z.number().int().nonnegative().max(1_000_000).default(0),
      limit: z.number().int().min(1).max(100_000).optional(),
      outputPath: z.string().trim().min(1, 'outputPath 不能为空').optional().describe('可选输出 JSON 文件路径；传入时由桌面端直接写出快照弹幕并仅返回摘要')
    }).superRefine((input, context) => {
      if (input.outputPath === undefined && input.limit !== undefined && input.limit > 500) {
        context.addIssue({ code: 'custom', message: '未使用 outputPath 时 limit 不能超过 500' })
      }
    }),
    async (input) => {
      const outPath = input.outputPath ? await assertWritableOutputPath(input.outputPath, 'outputPath') : undefined
      if (outPath) {
        return callEditor('editor.getHistorySnapshot', {
          snapshotId: input.snapshotId,
          offset: input.offset,
          ...(input.limit !== undefined ? { limit: input.limit } : {}),
          outputPath: outPath
        })
      }
      return callEditor('editor.getHistorySnapshot', {
        snapshotId: input.snapshotId,
        offset: input.offset,
        limit: input.limit ?? 100
      })
    },
    true
  )
  registerTool(
    'jump_to_history_snapshot',
    '跳转到指定历史快照',
    '按 snapshotId 或 index 一步跳转到撤销栈中的目标历史快照，不覆盖人类界面选区（仅清理已不存在的选中 ID）。先用 list_history_snapshots 查看可用快照。',
    z.strictObject({
      snapshotId: z.string().trim().min(1, 'snapshotId 不能为空').optional().describe('目标快照 ID；与 index 二选一'),
      index: z.number().int().nonnegative().optional().describe('目标快照序号（从 0 开始）；与 snapshotId 二选一')
    }).superRefine((input, context) => {
      if ((input.snapshotId !== undefined) === (input.index !== undefined)) {
        context.addIssue({ code: 'custom', message: '请在 snapshotId 和 index 中二选一' })
      }
    }),
    async (input) => {
      const res = await callEditor('editor.jumpToHistorySnapshot', input) as Record<string, unknown>
      const changedIds = Array.isArray(res.changedIds) ? res.changedIds as string[] : []
      const createdIds = Array.isArray(res.createdIds) ? res.createdIds as string[] : []
      return {
        ok: true,
        snapshotId: res.snapshotId,
        index: res.index,
        danmakuCount: res.danmakuCount,
        ...(changedIds.length > 0 ? { changedCount: changedIds.length, changedIds: compressIdList(changedIds) } : {}),
        ...(createdIds.length > 0 ? { createdCount: createdIds.length, createdIds: compressIdList(createdIds) } : {})
      }
    }
  )
  registerTool(
    'run_preflight_check',
    '发送前规范体检与同屏密度诊断',
    '只读扫描当前工程弹幕的 B 站 M7 规范合规性、字体兼容性清单和同屏密度峰值（Top 5 尖峰）。exportXmlAsRatio / exportXmlDurationOffsetEnabled / allowNegativeValues 省略时默认沿用工程当前设置，也可显式传入以按目标导出配置预检；传入 outputPath 可将含完整密度热力图分桶的报告写入 JSON 文件。',
    z.strictObject({
      exportXmlAsRatio: z.boolean().optional().describe('是否按 XML 百分比导出规则检查超出画布错误（省略时沿用工程设置）'),
      exportXmlDurationOffsetEnabled: z.boolean().optional().describe('是否按导出 +50ms 规则计算运动截断有效时长（省略时沿用工程设置）'),
      allowNegativeValues: z.boolean().optional().describe('是否将负坐标降级为提示而非错误（省略时沿用工程设置）'),
      densityWarningThreshold: z.number().int().min(1).max(10_000).optional().describe('同屏弹幕密度告警阈值，默认 100'),
      outputPath: z.string().trim().min(1, 'outputPath 不能为空').optional().describe('可选输出 JSON 路径，写出完整体检报告（含热力图分桶）')
    }),
    async (input) => {
      const outPath = input.outputPath ? await assertWritableOutputPath(input.outputPath, 'outputPath') : undefined
      return compactPreflightReport(await callEditor('editor.runPreflightCheck', {
        ...(input.exportXmlAsRatio !== undefined ? { exportXmlAsRatio: input.exportXmlAsRatio } : {}),
        ...(input.exportXmlDurationOffsetEnabled !== undefined ? { exportXmlDurationOffsetEnabled: input.exportXmlDurationOffsetEnabled } : {}),
        ...(input.allowNegativeValues !== undefined ? { allowNegativeValues: input.allowNegativeValues } : {}),
        ...(input.densityWarningThreshold !== undefined ? { densityWarningThreshold: input.densityWarningThreshold } : {}),
        ...(outPath ? { outputPath: outPath } : {})
      }))
    },
    true
  )
  registerTool(
    'export_xml',
    '导出 Bilibili M7 XML 弹幕文件',
    '将当前工程全部弹幕直接由桌面端写出为 B 站 M7 .xml 文件（无 900 KiB 桥接上限）。asRatio / durationOffsetEnabled / allowNegativeValues 省略时沿用工程设置；返回实际生效参数及按同组参数计算的体检摘要。设置 strict=true 时若存在 error 级合规问题将拦截导出。',
    z.strictObject({
      outputPath: z.string().trim().min(1, 'outputPath 不能为空').refine(
        (value) => extname(value).toLowerCase() === '.xml',
        'outputPath 必须以 .xml 结尾'
      ),
      asRatio: z.boolean().optional().describe('是否按百分比（比例）坐标导出；省略时沿用工程 exportXmlAsRatio'),
      durationOffsetEnabled: z.boolean().optional().describe('是否对导出 XML 的生存时间 +50ms；省略时沿用工程 exportXmlDurationOffsetEnabled'),
      allowNegativeValues: z.boolean().optional().describe('合规预检判定是否允许负值坐标；省略时沿用工程 allowNegativeValues'),
      strict: z.boolean().default(false).describe('为 true 时先按本次导出参数执行体检，存在任何 error 级违规时拒绝写出文件')
    }),
    async (input) => {
      const outPath = await assertWritableOutputPath(input.outputPath, 'outputPath')
      return compactGenericResult(await callEditor('editor.exportXml', {
        outputPath: outPath,
        ...(input.asRatio !== undefined ? { asRatio: input.asRatio } : {}),
        ...(input.durationOffsetEnabled !== undefined ? { durationOffsetEnabled: input.durationOffsetEnabled } : {}),
        ...(input.allowNegativeValues !== undefined ? { allowNegativeValues: input.allowNegativeValues } : {}),
        strict: input.strict
      }))
    }
  )
  registerTool(
    'export_bas',
    '导出 Bilibili BAS v2 脚本或 Mode-9 XML',
    '将全部或筛选后的弹幕通过内置 M7→BAS v2 引擎直接由桌面端写出为 .bas 脚本或 Mode-9 .xml 文件（无 900 KiB 桥接上限）。支持零容差一致性优先的非重叠对象复用合并（含动态 M7 zIndex / 颜色 / 文本与字号串联）、正交通道拆分、精确二次缓动贝塞尔、按场景自动切分，以及 XML 真实换行转义为 \\n。',
    z.strictObject({
      outputPath: z.string().trim().min(1, 'outputPath 不能为空'),
      select: selectParamInput.optional(),
      ids: idsParamInput.optional(),
      idsPath: idsPathParamInput.optional(),
      format: z.enum(['bas', 'xml']).default('bas').describe('输出格式：bas（纯 BAS 脚本，默认）或 xml（B 站 Mode-9 XML，真实换行自动替换为 \\n）'),
      coordinateMode: z.enum(['percent', 'pixel']).default('percent').describe('坐标模式：percent（默认百分比）或 pixel'),
      timeOrigin: z.enum(['relative', 'absolute']).default('relative').describe('时间原点：relative（默认相对首条归零）或 absolute'),
      mergeChains: z.boolean().default(true).describe('是否启用智能链路合并（默认 true；严格非重叠一致性优先，复用同字体/描边对象并动态分配 M7 zIndex）'),
      includeComments: z.boolean().default(true).describe('是否输出注释（默认 true）'),
      splitScenes: z.boolean().default(false).describe('是否按静默间隔与字节上限拆分场景（默认 false）'),
      sceneGapThresholdMs: z.number().finite().min(100).max(600_000).optional().describe('场景拆分静默间隔阈值（ms，默认 3000）'),
      maxSceneBytes: z.number().int().min(1024).max(10_000_000).optional().describe('单场景最大字节数（默认 65536）')
    }).superRefine((input, context) => {
      validateTargetSelection(input, context, false)
    }),
    async (input) => {
      const outPath = await assertWritableOutputPath(input.outputPath, 'outputPath')
      const target = await resolveTargetPayload(input)
      return compactBasExportResult(await callEditor('editor.exportBas', {
        outputPath: outPath,
        ...target,
        format: input.format,
        coordinateMode: input.coordinateMode,
        timeOrigin: input.timeOrigin,
        mergeChains: input.mergeChains,
        includeComments: input.includeComments,
        splitScenes: input.splitScenes,
        ...(input.sceneGapThresholdMs !== undefined ? { sceneGapThresholdMs: input.sceneGapThresholdMs } : {}),
        ...(input.maxSceneBytes !== undefined ? { maxSceneBytes: input.maxSceneBytes } : {})
      }))
    }
  )
  registerTool(
    'import_subtitles',
    '导入外部字幕或 AviUtl EXO 工程',
    '解析并导入 SRT / LRC（含增强卡拉 OK 标签）/ ASS / SSA / AviUtl EXO（自动识别 UTF-8、Shift-JIS、UTF-16LE 与 GB18030）为 M7 弹幕，不抢占人类界面选区。filePath 由桌面端直接读取字节（最大 32 MiB），与内联 content 二选一；导入记录单个可撤销历史快照。',
    z.strictObject({
      filePath: z.string().trim().min(1, 'filePath 不能为空').optional().describe('本机字幕/EXO 文件路径；与 content 二选一'),
      content: z.string().min(1, 'content 不能为空').max(600_000).optional().describe('直接传入字幕文本内容；与 filePath 二选一'),
      format: z.enum(['auto', 'srt', 'lrc', 'ass', 'exo']).default('auto').describe('格式，默认 auto 自动识别'),
      mode: z.enum(['merge', 'replace']).default('merge').describe('写入模式：merge（合并到当前工程，默认）或 replace（替换当前全部弹幕）'),
      positionMode: z.enum(['bottom-center', 'center', 'top-center', 'preserve-source']).optional().describe('定位模式；省略时有源坐标用 preserve-source，否则 bottom-center'),
      defaultFont: z.string().trim().min(1).optional(),
      defaultSize: z.number().finite().min(10).max(127).optional(),
      defaultColor: colorStringInput.optional(),
      defaultStroke: z.boolean().optional(),
      scaleFromSourceResolution: z.boolean().optional(),
      overrideSourceStyle: z.boolean().optional(),
      timeOffsetMs: z.number().finite().optional().describe('整体时间偏移（ms，支持负值）'),
      alignEarliestToMs: z.number().finite().nonnegative().optional().describe('将最早一条对齐到目标毫秒位置'),
      splitMultiline: z.boolean().optional().describe('是否将多行字幕拆分为独立弹幕'),
      lrcDefaultDurationMs: z.number().finite().positive().optional(),
      lrcMaxDurationMs: z.number().finite().nonnegative().optional(),
      lrcKaraokeMode: z.enum(['strip', 'split']).optional()
    }).superRefine((input, context) => {
      if ((input.filePath !== undefined) === (input.content !== undefined)) {
        context.addIssue({ code: 'custom', message: '请在 filePath 和 content 中二选一' })
      }
    }),
    async (input) => {
      const res = await callEditor('editor.importSubtitles', {
        ...input,
        ...(input.filePath !== undefined ? { filePath: resolveRequiredPath(input.filePath, 'filePath') } : {})
      }) as Record<string, unknown>
      const createdIds = Array.isArray(res.createdIds) ? compressIdList(res.createdIds as string[]) : ''
      return compactGenericResult({
        ...res,
        ...(createdIds ? { createdIds } : {})
      })
    }
  )
  const groupOpSchema = z.discriminatedUnion('op', [
    z.strictObject({
      op: z.literal('create'),
      name: z.string().trim().min(1).max(64).optional(),
      color: colorStringInput.optional(),
      select: selectParamInput.optional(),
      ids: idsParamInput.optional(),
      idsPath: idsPathParamInput.optional()
    }).superRefine((op, ctx) => validateTargetSelection(op, ctx, true)),
    z.strictObject({
      op: z.literal('ungroup'),
      select: selectParamInput.optional(),
      ids: idsParamInput.optional(),
      idsPath: idsPathParamInput.optional()
    }).superRefine((op, ctx) => validateTargetSelection(op, ctx, true)),
    z.strictObject({
      op: z.literal('rename'),
      groupId: z.string().trim().min(1),
      name: z.string().trim().min(1).max(64)
    }),
    z.strictObject({
      op: z.literal('setColor'),
      groupId: z.string().trim().min(1),
      color: colorStringInput
    }),
    z.strictObject({
      op: z.literal('dissolve'),
      groupId: z.string().trim().min(1)
    })
  ])
  const groupOpsArraySchema = z.array(groupOpSchema).min(1).max(200)
  registerTool(
    'manage_groups',
    '查询或批量管理弹幕编组',
    '查询全部逻辑编组，或在单次原子批量调用中执行多项编组操作（create / ungroup / rename / setColor / dissolve）。省略 operations 与 inputPath 时仅返回当前编组列表；传入 operations（或本机 JSON 文件 inputPath）时按顺序原子执行，任一项失败整批回滚。',
    z.strictObject({
      operations: groupOpsArraySchema.optional().describe('批量编组操作列表（最多 200 项）；与 inputPath 互斥，均省略时只读查询'),
      inputPath: z.string().trim().min(1, 'inputPath 不能为空').optional().describe('本机 JSON 文件路径（包含 operations 数组或 { operations: [...] }）；与 operations 互斥'),
      outputPath: z.string().trim().min(1, 'outputPath 不能为空').optional().describe('可选输出 JSON 路径，写出编组列表仅返回摘要')
    }).superRefine((input, context) => {
      if (input.operations !== undefined && input.inputPath !== undefined) {
        context.addIssue({ code: 'custom', message: 'operations 与 inputPath 不能同时传入' })
      }
    }),
    async (input) => {
      const outPath = input.outputPath ? await assertWritableOutputPath(input.outputPath, 'outputPath') : undefined
      let rawOps = input.operations
      if (input.inputPath !== undefined) {
        const { parsed } = await readJsonFile(input.inputPath, 'inputPath')
        const candidate = Array.isArray(parsed) ? parsed : (isRecord(parsed) ? parsed.operations : undefined)
        rawOps = groupOpsArraySchema.parse(candidate)
      }
      const resolvedOps = rawOps
        ? await Promise.all(rawOps.map(async (op) => {
            if (op.op === 'create' || op.op === 'ungroup') {
              const target = await resolveTargetPayload(op)
              const { select: _s, ids: _i, idsPath: _p, ...rest } = op
              return { ...rest, ...target }
            }
            return op
          }))
        : undefined
      return compactGroupsResult(await callEditor('editor.manageGroups', {
        ...(resolvedOps ? { operations: resolvedOps } : {}),
        ...(outPath ? { outputPath: outPath } : {})
      }))
    }
  )
  const trackOpSchema = z.discriminatedUnion('op', [
    z.strictObject({
      op: z.literal('set'),
      layer: z.number().int().nonnegative().optional().describe('单个轨道层号（0 开始）；与 layers 至少传一项'),
      layers: z.array(z.number().int().nonnegative()).min(1).max(500).optional().describe('批量轨道层号数组'),
      name: z.union([z.string().max(64), z.null()]).optional().describe('轨道名；传 "" 或 null 清除自定义名'),
      color: z.union([colorStringInput, z.literal(''), z.null()]).optional().describe('轨道标记色；传 "" 或 null 清除颜色'),
      locked: z.boolean().optional(),
      hidden: z.boolean().optional(),
      solo: z.boolean().optional()
    }).superRefine((op, ctx) => {
      if (op.layer === undefined && (op.layers === undefined || op.layers.length === 0)) {
        ctx.addIssue({ code: 'custom', message: 'set 操作必须提供 layer 或 layers' })
      }
      if (
        op.name === undefined &&
        op.color === undefined &&
        op.locked === undefined &&
        op.hidden === undefined &&
        op.solo === undefined
      ) {
        ctx.addIssue({ code: 'custom', message: 'set 操作至少需提供 name/color/locked/hidden/solo 中的一项' })
      }
    }),
    z.strictObject({
      op: z.literal('clear'),
      layers: z.array(z.number().int().nonnegative()).min(1).max(500).optional().describe('要清空元数据的轨道号列表；省略时清空全部轨道自定义配置')
    }),
    z.strictObject({ op: z.literal('resetHidden') }),
    z.strictObject({ op: z.literal('resetSolo') }),
    z.strictObject({ op: z.literal('resetLocked') }),
    z.strictObject({ op: z.literal('resetVisibility') })
  ])
  const trackOpsArraySchema = z.array(trackOpSchema).min(1).max(500)
  registerTool(
    'manage_tracks',
    '查询或批量管理轨道配置',
    '查询已配置轨道元数据，或在单次原子批量调用中对轨道执行命名、上色、锁定、隐藏、独奏或批量复位。省略 operations 与 inputPath 时仅返回当前轨道配置。',
    z.strictObject({
      operations: trackOpsArraySchema.optional().describe('批量轨道操作列表（最多 500 项）；与 inputPath 互斥，均省略时只读查询'),
      inputPath: z.string().trim().min(1, 'inputPath 不能为空').optional().describe('本机 JSON 文件路径（包含 operations 数组或 { operations: [...] }）；与 operations 互斥')
    }).superRefine((input, context) => {
      if (input.operations !== undefined && input.inputPath !== undefined) {
        context.addIssue({ code: 'custom', message: 'operations 与 inputPath 不能同时传入' })
      }
    }),
    async (input) => {
      let resolvedOps = input.operations
      if (input.inputPath !== undefined) {
        const { parsed } = await readJsonFile(input.inputPath, 'inputPath')
        const candidate = Array.isArray(parsed) ? parsed : (isRecord(parsed) ? parsed.operations : undefined)
        resolvedOps = trackOpsArraySchema.parse(candidate)
      }
      return compactGenericResult(await callEditor('editor.manageTracks', {
        ...(resolvedOps ? { operations: resolvedOps } : {})
      }))
    }
  )
  const markerDraftSchema = z.strictObject({
    time: z.number().finite().nonnegative().describe('时间戳（ms）'),
    label: z.string().max(120).optional(),
    color: colorStringInput.optional()
  })
  const markerOpSchema = z.discriminatedUnion('op', [
    z.strictObject({
      op: z.literal('add'),
      time: z.number().finite().nonnegative(),
      label: z.string().max(120).optional(),
      color: colorStringInput.optional()
    }),
    z.strictObject({
      op: z.literal('update'),
      id: z.string().trim().min(1),
      time: z.number().finite().nonnegative().optional(),
      label: z.string().max(120).optional(),
      color: colorStringInput.optional()
    }).refine(
      (op) => op.time !== undefined || op.label !== undefined || op.color !== undefined,
      'update 至少需提供 time、label 或 color 之一'
    ),
    z.strictObject({
      op: z.literal('remove'),
      ids: z.array(z.string().trim().min(1)).min(1).max(1000)
    }),
    z.strictObject({ op: z.literal('clear') }),
    z.strictObject({
      op: z.literal('replaceAll'),
      markers: z.array(markerDraftSchema).max(2000)
    })
  ])
  const markerOpsArraySchema = z.array(markerOpSchema).min(1).max(1000)
  registerTool(
    'manage_markers',
    '读取或批量管理时间轴标记',
    '读取当前工程的时间轴标记（Markers，常用于卡点/分段参考），或在单次原子批量调用中执行 add / update / remove / clear / replaceAll。省略 operations 与 inputPath 时只读返回全部标记；支持 inputPath / outputPath 文件化批量读写。',
    z.strictObject({
      operations: markerOpsArraySchema.optional().describe('批量标记操作列表（最多 1000 项）；与 inputPath 互斥，均省略时只读查询'),
      inputPath: z.string().trim().min(1, 'inputPath 不能为空').optional().describe('本机 JSON 文件路径（包含 operations 数组或 { operations: [...] }）；与 operations 互斥'),
      outputPath: z.string().trim().min(1, 'outputPath 不能为空').optional().describe('可选输出 JSON 路径，写出全部标记仅返回摘要')
    }).superRefine((input, context) => {
      if (input.operations !== undefined && input.inputPath !== undefined) {
        context.addIssue({ code: 'custom', message: 'operations 与 inputPath 不能同时传入' })
      }
    }),
    async (input) => {
      const outPath = input.outputPath ? await assertWritableOutputPath(input.outputPath, 'outputPath') : undefined
      let resolvedOps = input.operations
      if (input.inputPath !== undefined) {
        const { parsed } = await readJsonFile(input.inputPath, 'inputPath')
        const candidate = Array.isArray(parsed) ? parsed : (isRecord(parsed) ? parsed.operations : undefined)
        resolvedOps = markerOpsArraySchema.parse(candidate)
      }
      return compactGenericResult(await callEditor('editor.manageMarkers', {
        ...(resolvedOps ? { operations: resolvedOps } : {}),
        ...(outPath ? { outputPath: outPath } : {})
      }))
    }
  )
  const beatSubdivisionSchema = z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(8)])
  const bpmSegmentDraftSchema = z.strictObject({
    timeMs: z.number().finite().min(-600_000).max(3_600_000).describe('该变速段起点时间（ms；首段允许负值偏移，后续段 >= 0）'),
    bpm: z.number().finite().min(20).max(400).describe('BPM（20~400）'),
    beatsPerBar: z.number().int().min(2).max(12).optional().describe('每小节拍数（2~12，默认沿用前段或 4）'),
    subdivisions: beatSubdivisionSchema.optional().describe('拍内细分（1/2/4/8）'),
    label: z.string().max(64).optional().describe('可选段名，如 Intro / 副歌')
  })
  const bpmOpSchema = z.discriminatedUnion('op', [
    z.strictObject({
      op: z.literal('setConfig'),
      enabled: z.boolean().optional().describe('是否显示时间轴 BPM 节拍网格'),
      snapEnabled: z.boolean().optional().describe('是否启用吸附到节拍线')
    }).refine(
      (op) => op.enabled !== undefined || op.snapEnabled !== undefined,
      'setConfig 至少需提供 enabled 或 snapEnabled'
    ),
    z.strictObject({
      op: z.literal('add'),
      timeMs: z.number().finite().min(-600_000).max(3_600_000),
      bpm: z.number().finite().min(20).max(400),
      beatsPerBar: z.number().int().min(2).max(12).optional(),
      subdivisions: beatSubdivisionSchema.optional(),
      label: z.string().max(64).optional()
    }),
    z.strictObject({
      op: z.literal('update'),
      id: z.string().trim().min(1),
      timeMs: z.number().finite().min(-600_000).max(3_600_000).optional(),
      bpm: z.number().finite().min(20).max(400).optional(),
      beatsPerBar: z.number().int().min(2).max(12).optional(),
      subdivisions: beatSubdivisionSchema.optional(),
      label: z.union([z.string().max(64), z.null()]).optional()
    }).refine(
      (op) => op.timeMs !== undefined || op.bpm !== undefined || op.beatsPerBar !== undefined || op.subdivisions !== undefined || op.label !== undefined,
      'update 至少需提供 timeMs、bpm、beatsPerBar、subdivisions 或 label 之一'
    ),
    z.strictObject({
      op: z.literal('remove'),
      ids: z.array(z.string().trim().min(1)).min(1).max(500)
    }),
    z.strictObject({
      op: z.literal('replaceSegments'),
      segments: z.array(bpmSegmentDraftSchema).min(1).max(500)
    })
  ])
  const bpmOpsArraySchema = z.array(bpmOpSchema).min(1).max(500)
  const bpmBeatQuerySchema = z.strictObject({
    startMs: z.number().finite().nonnegative().describe('查询起点（ms）'),
    endMs: z.number().finite().positive().describe('查询终点（ms，必须大于 startMs）'),
    level: z.enum(['bar', 'beat', 'sub']).default('beat').describe('查询粒度：bar（小节线）、beat（整拍，默认）或 sub（按各段细分 subdivisions）'),
    maxCount: z.number().int().min(1).max(20_000).optional().describe('最多返回条数；未传 outputPath 时上限 1000，传 outputPath 时最高 20000')
  }).superRefine((q, ctx) => {
    if (q.endMs <= q.startMs) {
      ctx.addIssue({ code: 'custom', message: 'queryBeats.endMs 必须大于 queryBeats.startMs' })
    }
  })
  registerTool(
    'manage_bpm',
    '读取、批量编辑可变 BPM 分段或查询节拍时间点',
    '管理时间轴分段可变 BPM（Tempo Map：支持多变速段与独立拍号/细分）。省略 operations 与 inputPath 时只读返回当前分段配置；传入 operations（或本机 JSON 文件 inputPath）时单次原子批量执行 setConfig / add / update / remove / replaceSegments。额外支持 queryBeats 按时间区间跨变速段精确计算小节/拍/细分时间戳（大批量建议传 outputPath 写盘供脚本对齐卡点）。',
    z.strictObject({
      operations: bpmOpsArraySchema.optional().describe('批量 BPM 分段操作列表（最多 500 项）；与 inputPath 互斥，均省略时只读查询'),
      inputPath: z.string().trim().min(1, 'inputPath 不能为空').optional().describe('本机 JSON 文件路径（包含 operations 数组或 { operations: [...] }）；与 operations 互斥'),
      queryBeats: bpmBeatQuerySchema.optional().describe('可选：基于操作后的最新分段配置，按时间区间计算精确节拍/小节时间戳列表'),
      outputPath: z.string().trim().min(1, 'outputPath 不能为空').optional().describe('可选输出 JSON 路径，将分段与 queryBeats 结果写入磁盘仅返回摘要')
    }).superRefine((input, context) => {
      if (input.operations !== undefined && input.inputPath !== undefined) {
        context.addIssue({ code: 'custom', message: 'operations 与 inputPath 不能同时传入' })
      }
      if (input.outputPath === undefined && input.queryBeats?.maxCount !== undefined && input.queryBeats.maxCount > 1000) {
        context.addIssue({ code: 'custom', message: '未使用 outputPath 时 queryBeats.maxCount 不能超过 1000' })
      }
    }),
    async (input) => {
      const outPath = input.outputPath ? await assertWritableOutputPath(input.outputPath, 'outputPath') : undefined
      let resolvedOps = input.operations
      if (input.inputPath !== undefined) {
        const { parsed } = await readJsonFile(input.inputPath, 'inputPath')
        const candidate = Array.isArray(parsed) ? parsed : (isRecord(parsed) ? parsed.operations : undefined)
        resolvedOps = bpmOpsArraySchema.parse(candidate)
      }
      const queryBeats = input.queryBeats
        ? {
            ...input.queryBeats,
            maxCount: input.queryBeats.maxCount ?? (outPath ? 20_000 : 1000)
          }
        : undefined
      return compactGenericResult(await callEditor('editor.manageBpm', {
        ...(resolvedOps ? { operations: resolvedOps } : {}),
        ...(queryBeats ? { queryBeats } : {}),
        ...(outPath ? { outputPath: outPath } : {})
      }))
    }
  )
  registerTool(
    'apply_stroke',
    '为目标弹幕生成描边副本',
    '为目标弹幕在 8 个方向生成描边副本（若源弹幕属于编组，新副本自动继承该编组），不改变人类界面选区。必须通过 select、ids 或 idsPath 三选一指定目标。',
    z.strictObject({
      select: selectParamInput.optional(),
      ids: idsParamInput.optional(),
      idsPath: idsPathParamInput.optional(),
      width: z.number().finite().min(1).max(1000),
      color: colorStringInput,
      allowNegative: allowNegativeParamInput
    }).superRefine((input, context) => validateTargetSelection(input, context, true)),
    async (input) => compactEditorApiResult(await callEditor('editor.applyFieldUpdate', {
      ...(await resolveTargetPayload(input)),
      field: '@toolbar.stroke',
      method: { width: input.width, color: input.color },
      ...(input.allowNegative !== undefined ? { allowNegative: input.allowNegative } : {})
    }))
  )
  registerTool(
    'center_danmakus',
    '居中目标弹幕',
    '按画布尺寸和文字测量结果居中目标弹幕的 X 或 Y 坐标（含 zRotate 旋转包围盒补偿），不改变人类界面选区。必须通过 select、ids 或 idsPath 三选一指定目标。axis=x 左右居中，axis=y 上下居中。',
    z.strictObject({
      select: selectParamInput.optional(),
      ids: idsParamInput.optional(),
      idsPath: idsPathParamInput.optional(),
      axis: z.enum(['x', 'y']).describe('x：居中 X 坐标（左右居中）；y：居中 Y 坐标（上下居中）'),
      scope: scopeInput.optional(),
      allowNegative: allowNegativeParamInput
    }).superRefine((input, context) => validateTargetSelection(input, context, true)),
    async (input) => compactEditorApiResult(await callEditor('editor.applyFieldUpdate', {
      ...(await resolveTargetPayload(input)),
      field: '@toolbar.center',
      method: { axis: input.axis, ...(input.scope !== undefined ? { scope: input.scope } : {}) },
      ...(input.allowNegative !== undefined ? { allowNegative: input.allowNegative } : {})
    }))
  )
  registerTool(
    'copy_coordinates',
    '复制目标弹幕坐标',
    '在每条目标弹幕内部复制起始坐标或结束坐标（省略 direction 时默认 startToEnd），不改变人类界面选区。必须通过 select、ids 或 idsPath 三选一指定目标。',
    z.strictObject({
      select: selectParamInput.optional(),
      ids: idsParamInput.optional(),
      idsPath: idsPathParamInput.optional(),
      direction: z.enum(['startToEnd', 'endToStart']).default('startToEnd').describe('复制方向：startToEnd（默认）或 endToStart'),
      allowNegative: allowNegativeParamInput
    }).superRefine((input, context) => validateTargetSelection(input, context, true)),
    async (input) => compactEditorApiResult(await callEditor('editor.applyFieldUpdate', {
      ...(await resolveTargetPayload(input)),
      field: '@toolbar.copy',
      method: { direction: input.direction },
      ...(input.allowNegative !== undefined ? { allowNegative: input.allowNegative } : {})
    }))
  )
  registerTool(
    'swap_coordinates',
    '互换目标弹幕坐标',
    '互换目标弹幕的起始坐标与结束坐标，不改变人类界面选区。必须通过 select、ids 或 idsPath 三选一指定目标。',
    z.strictObject({
      select: selectParamInput.optional(),
      ids: idsParamInput.optional(),
      idsPath: idsPathParamInput.optional(),
      allowNegative: allowNegativeParamInput
    }).superRefine((input, context) => validateTargetSelection(input, context, true)),
    async (input) => compactEditorApiResult(await callEditor('editor.applyFieldUpdate', {
      ...(await resolveTargetPayload(input)),
      field: '@toolbar.swap',
      method: {},
      ...(input.allowNegative !== undefined ? { allowNegative: input.allowNegative } : {})
    }))
  )
  registerTool(
    'mirror_danmakus',
    '镜像目标弹幕',
    '按画布宽度或高度镜像目标弹幕，不改变人类界面选区。必须通过 select、ids 或 idsPath 三选一指定目标。',
    z.strictObject({
      select: selectParamInput.optional(),
      ids: idsParamInput.optional(),
      idsPath: idsPathParamInput.optional(),
      axis: z.enum(['horizontal', 'vertical']),
      allowNegative: allowNegativeParamInput
    }).superRefine((input, context) => validateTargetSelection(input, context, true)),
    async (input) => compactEditorApiResult(await callEditor('editor.applyFieldUpdate', {
      ...(await resolveTargetPayload(input)),
      field: '@toolbar.mirror',
      method: { axis: input.axis },
      ...(input.allowNegative !== undefined ? { allowNegative: input.allowNegative } : {})
    }))
  )
  registerTool(
    'calculate_rotation',
    '根据坐标计算目标弹幕旋转角',
    '根据目标弹幕的起点和终点重新计算 Z 轴旋转角，不改变人类界面选区。必须通过 select、ids 或 idsPath 三选一指定目标。',
    z.strictObject({
      select: selectParamInput.optional(),
      ids: idsParamInput.optional(),
      idsPath: idsPathParamInput.optional(),
      allowNegative: allowNegativeParamInput
    }).superRefine((input, context) => validateTargetSelection(input, context, true)),
    async (input) => compactEditorApiResult(await callEditor('editor.applyFieldUpdate', {
      ...(await resolveTargetPayload(input)),
      field: '@toolbar.calculateRotation',
      method: {},
      ...(input.allowNegative !== undefined ? { allowNegative: input.allowNegative } : {})
    }))
  )
  const angleInputSchema = z.string().trim().refine(
    (value) => value === '' || /^[+-]?\d+(?:\.\d+)?$/.test(value),
    '角度格式无效，请留空或输入数字、+数字、-数字'
  ).default('')
  registerTool(
    'set_movement_length',
    '设置目标弹幕运动长度',
    '保留起点，按长度和角度设置目标弹幕的终点坐标，不改变人类界面选区。必须通过 select、ids 或 idsPath 三选一指定目标。角度留空时沿用弹幕现有角度。',
    z.strictObject({
      select: selectParamInput.optional(),
      ids: idsParamInput.optional(),
      idsPath: idsPathParamInput.optional(),
      angle: angleInputSchema,
      length: z.number().finite().min(-100_000).max(100_000),
      allowNegative: allowNegativeParamInput
    }).superRefine((input, context) => validateTargetSelection(input, context, true)),
    async (input) => compactEditorApiResult(await callEditor('editor.applyFieldUpdate', {
      ...(await resolveTargetPayload(input)),
      field: '@toolbar.length',
      method: { angle: input.angle, length: input.length },
      ...(input.allowNegative !== undefined ? { allowNegative: input.allowNegative } : {})
    }))
  )
  registerTool(
    'lock_movement_angle',
    '锁定目标弹幕运动角度',
    '在指定坐标轴变化后投影另一个坐标保持角度不变，不改变人类界面选区。必须通过 select、ids 或 idsPath 三选一指定目标。',
    z.strictObject({
      select: selectParamInput.optional(),
      ids: idsParamInput.optional(),
      idsPath: idsPathParamInput.optional(),
      changedAxis: z.enum(['x', 'y']),
      angle: angleInputSchema,
      allowNegative: allowNegativeParamInput
    }).superRefine((input, context) => validateTargetSelection(input, context, true)),
    async (input) => compactEditorApiResult(await callEditor('editor.applyFieldUpdate', {
      ...(await resolveTargetPayload(input)),
      field: '@toolbar.lockAngle',
      method: { changedAxis: input.changedAxis, angle: input.angle },
      ...(input.allowNegative !== undefined ? { allowNegative: input.allowNegative } : {})
    }))
  )
  registerTool(
    'split_danmakus',
    '分割目标弹幕',
    '将目标弹幕按行（line）、按字（letter）或按指定时间点（time，必填 timeMs）分割（若源弹幕属于编组，新片段自动继承该编组），不改变人类界面选区。必须通过 select、ids 或 idsPath 三选一指定目标。',
    z.strictObject({
      select: selectParamInput.optional(),
      ids: idsParamInput.optional(),
      idsPath: idsPathParamInput.optional(),
      mode: z.enum(['line', 'letter', 'time']),
      timeMs: z.number().finite().nonnegative().optional().describe('时间分割目标时间点（毫秒）；mode 为 time 时必填，mode 为 line 或 letter 时不可传入'),
      allowNegative: allowNegativeParamInput
    }).superRefine((input, context) => {
      validateTargetSelection(input, context, true)
      if (input.mode === 'time' && input.timeMs === undefined) {
        context.addIssue({ code: 'custom', message: 'mode 为 time 时必须传入 timeMs' })
      }
      if (input.mode !== 'time' && input.timeMs !== undefined) {
        context.addIssue({ code: 'custom', message: '只有 mode 为 time 时才能传入 timeMs' })
      }
    }),
    async (input) => compactEditorApiResult(await callEditor('editor.applyFieldUpdate', {
      ...(await resolveTargetPayload(input)),
      field: '@toolbar.split',
      method: { mode: input.mode, ...(input.timeMs !== undefined ? { timeMs: input.timeMs } : {}) },
      ...(input.allowNegative !== undefined ? { allowNegative: input.allowNegative } : {})
    }))
  )
  registerTool(
    'undo_edit',
    '撤销编辑',
    '撤销最近一次独立编辑操作。',
    emptyInput,
    async () => compactEditorApiResult(await callEditor('editor.applyFieldUpdate', { field: '@history.undo', method: null }))
  )
  registerTool(
    'redo_edit',
    '重做编辑',
    '重做最近撤销的编辑操作。',
    emptyInput,
    async () => compactEditorApiResult(await callEditor('editor.applyFieldUpdate', { field: '@history.redo', method: null }))
  )
  const supportedVideoContainerCodecs: Record<'mp4' | 'webm' | 'mkv' | 'mov', readonly string[]> = {
    mp4: ['avc', 'hevc', 'vp9', 'av1'],
    webm: ['vp9', 'av1', 'vp8'],
    mkv: ['avc', 'hevc', 'vp9', 'av1', 'vp8', 'prores'],
    mov: ['avc', 'hevc', 'prores']
  }

  registerTool(
    'export_video',
    '导出视频',
    '将当前工程导出为视频文件（支持 .mp4 / .webm / .mkv / .mov）。outputPath 必填（绝对或相对路径，必须以 .mp4/.webm/.mkv/.mov 结尾，缺失父目录会自动创建）。container 默认由 outputPath 扩展名推断（若显式传入须与扩展名一致）；codec 可选 avc/hevc/vp9/av1/vp8/prores（需与封装容器兼容，默认沿用全局设置或容器默认编码）；encoder 可选 auto（默认，优先 WebCodecs，不支持时回退 FFmpeg）/ webcodecs / ffmpeg（使用本机 FFmpeg 软件编码器）。startMs/endMs 默认为 0 到源视频时长或弹幕最晚结束时间；width/height 默认使用工程画布尺寸（仅传单边时按画布比例自动计算另一边，均须为偶数且比例一致）；fps 默认 60（可选 24/30/60/120）；quality 默认 very-high；useWebgl 默认跟随当前工程的 previewRenderer（previewRenderer 默认为 dom，即默认 false，使用无 WebGL 的浏览器 DOM 离屏图集高速渲染）。waitMs 默认 15000（0~60000 毫秒）：若在 waitMs 内完成则直接返回结果，超时则在后台继续运行并返回 status=running 与 jobId 供 get_video_export_status 查询。导出锁定开始时刻的弹幕快照，期间可继续编辑或截图。',
    z.strictObject({
      outputPath: z.string().trim().min(1, 'outputPath 不能为空').refine(
        (value) => ['.mp4', '.webm', '.mkv', '.mov'].includes(extname(value).toLowerCase()),
        'outputPath 必须以 .mp4、.webm、.mkv 或 .mov 结尾'
      ),
      startMs: z.number().finite().min(0).optional(),
      endMs: z.number().finite().positive().optional(),
      width: z.number().int().min(16).max(7680).refine((value) => value % 2 === 0, 'width 必须是偶数').optional(),
      height: z.number().int().min(16).max(4320).refine((value) => value % 2 === 0, 'height 必须是偶数').optional(),
      fps: z.union([z.literal(24), z.literal(30), z.literal(60), z.literal(120)]).optional(),
      quality: z.enum(['low', 'high', 'very-high', 'near-lossless']).optional(),
      container: z.enum(['mp4', 'webm', 'mkv', 'mov']).optional(),
      codec: z.enum(['avc', 'hevc', 'vp9', 'av1', 'vp8', 'prores']).optional(),
      encoder: z.enum(['auto', 'webcodecs', 'ffmpeg']).optional(),
      useWebgl: z.boolean().optional(),
      waitMs: z.number().int().min(0).max(60000).optional()
    }).superRefine((value, context) => {
      if (value.endMs !== undefined && value.startMs !== undefined && value.endMs <= value.startMs) {
        context.addIssue({ code: 'custom', message: 'endMs 必须大于 startMs' })
      }
      const extContainer = extname(value.outputPath).toLowerCase().slice(1) as 'mp4' | 'webm' | 'mkv' | 'mov'
      if (value.container !== undefined && value.container !== extContainer) {
        context.addIssue({
          code: 'custom',
          message: `outputPath 扩展名 (.${extContainer}) 与指定的 container (${value.container}) 不一致`
        })
      }
      const targetContainer = value.container ?? extContainer
      if (
        value.codec !== undefined &&
        targetContainer in supportedVideoContainerCodecs &&
        !supportedVideoContainerCodecs[targetContainer].includes(value.codec)
      ) {
        context.addIssue({
          code: 'custom',
          message: `封装格式 ${targetContainer.toUpperCase()} 不支持视频编码 ${value.codec}`
        })
      }
      if (value.codec === 'prores' && value.encoder === 'webcodecs') {
        context.addIssue({
          code: 'custom',
          message: 'Apple ProRes 编码不支持 WebCodecs，请将 encoder 设为 ffmpeg 或 auto'
        })
      }
    }),
    async (input) => compactVideoExportResponse(await callEditor('editor.exportVideo', {
      ...input,
      outputPath: resolveRequiredPath(input.outputPath, 'outputPath')
    }))
  )
  registerTool(
    'get_video_export_status',
    '查询视频导出状态',
    '只读查询视频导出任务状态与进度。不传 jobId 时返回当前活跃任务或最近一次任务状态；可传入 waitMs（0~60000 毫秒，默认 0）在任务运行中时等待完成或超时再返回最新快照。',
    z.strictObject({
      jobId: z.string().trim().min(1, 'jobId 不能为空').optional(),
      waitMs: z.number().int().min(0).max(60000).optional()
    }),
    async (input) => compactVideoExportResponse(await callEditor('editor.getVideoExportStatus', input)),
    true
  )
  registerTool(
    'cancel_video_export',
    '取消视频导出',
    '取消正在进行的视频导出任务并等待编码器、独立渲染窗口和临时文件句柄彻底清理完成后返回。不传 jobId 时取消当前活跃任务；若目标任务已结束则安全返回当前状态。',
    z.strictObject({
      jobId: z.string().trim().min(1, 'jobId 不能为空').optional()
    }),
    async (input) => compactVideoExportResponse(await callEditor('editor.cancelVideoExport', input))
  )
  registerTool(
    'reload_app',
    '重新加载应用（慎用）',
    '调用前端 window.location.reload() 强制刷新整个应用。注意：此操作会清空所有内存历史快照（historySnapshots）和未保存的编辑状态，使应用回到初始启动阶段（ready 变为 false）',
    emptyInput,
    () => callEditor('editor.reloadApp')
  )

  return server
}

serveStdio(createMcpServer, {
  onerror: (error) => console.error('[m7-editor MCP] stdio 协议错误：', error.message)
})
console.error('[m7-editor MCP] stdio 服务已启动，正在等待 MCP 客户端请求。')
