import type {
  FolderProjectConfig,
  FolderProjectPayload,
  FolderProjectSummary
} from '@/platform/tauriBackend'

const DB_NAME = 'm7-editor-web-projects'
const DB_VERSION = 1
const STORE_NAME = 'projects'
const FALLBACK_STORAGE_KEY = 'm7-editor-web-projects-fallback'

export interface WebProjectRecord {
  id: string
  version: string
  name: string
  description: string
  createdAt: number
  lastChangeAt: number
  project: Record<string, any>
}

export interface CreateWebProjectInput {
  name: string
  version: string
  fromProject?: any
  description?: string
}

export interface EditWebProjectInput {
  projectId: string
  name?: string
  description?: string
}

let dbPromise: Promise<IDBDatabase> | null = null

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null
}

function generateWebProjectId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `web_${crypto.randomUUID()}`
  }
  return `web_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`
}

function normalizeNameKey(name: string): string {
  return name.trim().toLocaleLowerCase()
}

export function validateWebProjectJson(project: unknown): Record<string, any> {
  if (!project || typeof project !== 'object' || Array.isArray(project)) {
    throw new Error('工程数据格式无效（根节点必须是对象）')
  }
  const candidate = project as Record<string, any>
  if (candidate.danmakus !== undefined && !Array.isArray(candidate.danmakus)) {
    throw new Error('工程数据格式无效（danmakus 必须是数组）')
  }
  return candidate
}

/**
 * 深拷贝并剥离媒体字段与 Vue 响应式代理，保证可安全写入 IndexedDB 且不存储任何媒体/路径信息
 */
export function sanitizeWebProjectData(project: unknown, version: string, createdAt: number): Record<string, any> {
  const validated = validateWebProjectJson(project)
  const plain = JSON.parse(JSON.stringify(validated)) as Record<string, any>
  plain.meta = {
    ...(plain.meta && typeof plain.meta === 'object' && !Array.isArray(plain.meta) ? plain.meta : {}),
    version: typeof plain.meta?.version === 'string' && plain.meta.version ? plain.meta.version : version,
    createdAt: typeof plain.meta?.createdAt === 'number' && Number.isFinite(plain.meta.createdAt)
      ? plain.meta.createdAt
      : createdAt
  }
  plain.media = {}
  return plain
}

function createEmptyWebProjectData(version: string, createdAt: number): Record<string, any> {
  return {
    meta: {
      version,
      createdAt
    },
    timeline: {},
    media: {},
    player: {
      screenWidth: 800,
      screenHeight: 450,
      maxLayers: 100,
      previewRenderer: 'dom'
    },
    preprocess: {},
    danmakus: []
  }
}

function toProjectConfig(record: WebProjectRecord): FolderProjectConfig {
  return {
    version: record.version,
    name: record.name,
    createdAt: record.createdAt,
    lastChangeAt: record.lastChangeAt,
    lastBackUpAt: null,
    projectFile: '',
    media: null,
    description: record.description
  }
}

function toProjectSummary(record: WebProjectRecord): FolderProjectSummary {
  return {
    path: record.id,
    config: toProjectConfig(record),
    projectExists: true,
    mediaPath: null,
    mediaExists: false
  }
}

function toProjectPayload(record: WebProjectRecord): FolderProjectPayload {
  return {
    path: record.id,
    config: toProjectConfig(record),
    project: sanitizeWebProjectData(record.project, record.version, record.createdAt),
    mediaFile: null,
    warnings: []
  }
}

function formatStorageError(error: unknown, fallbackMessage: string): Error {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return new Error('浏览器本地存储空间不足，请删除不需要的工程或使用导出工程 JSON 备份')
  }
  if (error instanceof Error && error.message) {
    return error
  }
  return new Error(fallbackMessage)
}

function openDatabase(): Promise<IDBDatabase> {
  if (!hasIndexedDb()) {
    return Promise.reject(new Error('当前浏览器环境不支持 IndexedDB'))
  }
  if (dbPromise) {
    return dbPromise
  }

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION)
    } catch (error) {
      dbPromise = null
      reject(formatStorageError(error, '无法打开浏览器工程数据库'))
      return
    }

    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' })
      }
    }

    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => {
        db.close()
        dbPromise = null
      }
      db.onclose = () => {
        dbPromise = null
      }
      resolve(db)
    }

    request.onerror = () => {
      dbPromise = null
      reject(formatStorageError(request.error, '打开浏览器工程数据库失败'))
    }

    request.onblocked = () => {
      dbPromise = null
      reject(new Error('浏览器工程数据库正被其他标签页占用，请关闭其他标签页后重试'))
    }
  })

  return dbPromise
}

function readFallbackRecords(): WebProjectRecord[] {
  try {
    const raw = localStorage.getItem(FALLBACK_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is WebProjectRecord => (
      Boolean(item) &&
      typeof item === 'object' &&
      !Array.isArray(item) &&
      typeof (item as WebProjectRecord).id === 'string' &&
      typeof (item as WebProjectRecord).name === 'string'
    ))
  } catch {
    return []
  }
}

function writeFallbackRecords(records: WebProjectRecord[]): void {
  try {
    localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(records))
  } catch (error) {
    throw formatStorageError(error, '保存浏览器本地工程失败')
  }
}

async function getAllRecords(): Promise<WebProjectRecord[]> {
  if (!hasIndexedDb()) {
    return readFallbackRecords()
  }

  const db = await openDatabase()
  return new Promise<WebProjectRecord[]>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly')
    const store = tx.objectStore(STORE_NAME)
    const request = store.getAll()

    request.onsuccess = () => {
      const result = Array.isArray(request.result) ? request.result : []
      resolve(result.filter((item): item is WebProjectRecord => (
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as WebProjectRecord).id === 'string' &&
        typeof (item as WebProjectRecord).name === 'string'
      )))
    }
    request.onerror = () => reject(formatStorageError(request.error, '读取本地工程列表失败'))
    tx.onabort = () => reject(formatStorageError(tx.error, '读取本地工程列表已中止'))
  })
}

async function getRecordById(projectId: string): Promise<WebProjectRecord | null> {
  if (!hasIndexedDb()) {
    return readFallbackRecords().find((item) => item.id === projectId) ?? null
  }

  const db = await openDatabase()
  return new Promise<WebProjectRecord | null>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly')
    const store = tx.objectStore(STORE_NAME)
    const request = store.get(projectId)

    request.onsuccess = () => {
      const item = request.result as WebProjectRecord | undefined
      resolve(item && typeof item === 'object' ? item : null)
    }
    request.onerror = () => reject(formatStorageError(request.error, '读取本地工程失败'))
    tx.onabort = () => reject(formatStorageError(tx.error, '读取本地工程已中止'))
  })
}

async function putRecord(record: WebProjectRecord): Promise<void> {
  if (!hasIndexedDb()) {
    const records = readFallbackRecords()
    const index = records.findIndex((item) => item.id === record.id)
    if (index >= 0) {
      records[index] = record
    } else {
      records.push(record)
    }
    writeFallbackRecords(records)
    return
  }

  const db = await openDatabase()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    const store = tx.objectStore(STORE_NAME)
    store.put(record)

    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(formatStorageError(tx.error, '保存本地工程失败'))
    tx.onabort = () => reject(formatStorageError(tx.error, '保存本地工程已中止'))
  })
}

async function deleteRecordById(projectId: string): Promise<void> {
  if (!hasIndexedDb()) {
    const records = readFallbackRecords().filter((item) => item.id !== projectId)
    writeFallbackRecords(records)
    return
  }

  const db = await openDatabase()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    const store = tx.objectStore(STORE_NAME)
    store.delete(projectId)

    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(formatStorageError(tx.error, '删除本地工程失败'))
    tx.onabort = () => reject(formatStorageError(tx.error, '删除本地工程已中止'))
  })
}

export async function listWebProjects(): Promise<FolderProjectSummary[]> {
  const records = await getAllRecords()
  return records
    .sort((a, b) => b.lastChangeAt - a.lastChangeAt)
    .map(toProjectSummary)
}

export async function checkWebProjectNameExists(name: string, excludeProjectId?: string): Promise<boolean> {
  const key = normalizeNameKey(name)
  if (!key) return false
  const records = await getAllRecords()
  return records.some((item) => item.id !== excludeProjectId && normalizeNameKey(item.name) === key)
}

export async function createWebProject(input: CreateWebProjectInput): Promise<FolderProjectPayload> {
  const trimmedName = input.name.trim()
  if (!trimmedName) {
    throw new Error('工程名称不能为空')
  }

  const records = await getAllRecords()
  const nameKey = normalizeNameKey(trimmedName)
  if (records.some((item) => normalizeNameKey(item.name) === nameKey)) {
    throw new Error(`已存在同名工程：${trimmedName}`)
  }

  const now = Date.now()
  const project = input.fromProject !== undefined
    ? sanitizeWebProjectData(input.fromProject, input.version, now)
    : createEmptyWebProjectData(input.version, now)

  const record: WebProjectRecord = {
    id: generateWebProjectId(),
    version: input.version,
    name: trimmedName,
    description: typeof input.description === 'string' ? input.description : '',
    createdAt: now,
    lastChangeAt: now,
    project
  }

  await putRecord(record)
  return toProjectPayload(record)
}

export async function loadWebProject(projectId: string): Promise<FolderProjectPayload> {
  const trimmedId = projectId.trim()
  if (!trimmedId) {
    throw new Error('工程标识不能为空')
  }
  const record = await getRecordById(trimmedId)
  if (!record) {
    throw new Error('找不到该工程，可能已被删除')
  }
  return toProjectPayload(record)
}

export async function saveWebProject(
  projectId: string,
  project: unknown,
  version: string
): Promise<FolderProjectPayload> {
  const trimmedId = projectId.trim()
  if (!trimmedId) {
    throw new Error('工程标识不能为空')
  }
  const existing = await getRecordById(trimmedId)
  if (!existing) {
    throw new Error('找不到当前工程，可能已被删除')
  }

  const now = Date.now()
  const updated: WebProjectRecord = {
    ...existing,
    version: version || existing.version,
    lastChangeAt: now,
    project: sanitizeWebProjectData(project, version || existing.version, existing.createdAt)
  }

  await putRecord(updated)
  return toProjectPayload(updated)
}

export async function editWebProject(input: EditWebProjectInput): Promise<FolderProjectSummary> {
  const trimmedId = input.projectId.trim()
  if (!trimmedId) {
    throw new Error('工程标识不能为空')
  }
  const existing = await getRecordById(trimmedId)
  if (!existing) {
    throw new Error('找不到要编辑的工程')
  }

  let nextName = existing.name
  if (input.name !== undefined) {
    const trimmedName = input.name.trim()
    if (!trimmedName) {
      throw new Error('工程名称不能为空')
    }
    if (normalizeNameKey(trimmedName) !== normalizeNameKey(existing.name)) {
      const exists = await checkWebProjectNameExists(trimmedName, existing.id)
      if (exists) {
        throw new Error(`已存在同名工程：${trimmedName}`)
      }
    }
    nextName = trimmedName
  }

  const nextDescription = input.description !== undefined ? input.description : existing.description
  const updated: WebProjectRecord = {
    ...existing,
    name: nextName,
    description: nextDescription,
    lastChangeAt: Date.now()
  }

  await putRecord(updated)
  return toProjectSummary(updated)
}

export async function deleteWebProject(projectId: string): Promise<void> {
  const trimmedId = projectId.trim()
  if (!trimmedId) {
    throw new Error('工程标识不能为空')
  }
  await deleteRecordById(trimmedId)
}
