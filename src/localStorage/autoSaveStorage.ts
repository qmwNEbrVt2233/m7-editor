export type AutoSaveIntervalOption = 'off' | 30 | 60 | 180

export interface AutoSaveRecoverySnapshot {
  id: 'latest'
  savedAt: number
  projectMode: 'single' | 'folder'
  projectPath: string
  projectName: string
  danmakuCount: number
  project: Record<string, any>
}

const DB_NAME = 'm7-editor-autosave'
const DB_VERSION = 1
const STORE_NAME = 'recovery'
const SNAPSHOT_KEY = 'latest'
const FALLBACK_STORAGE_KEY = 'm7-editor-autosave-fallback'
const INTERVAL_PREF_KEY = 'm7-editor-autosave-interval'

let dbPromise: Promise<IDBDatabase> | null = null

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null
}

export function parseAutoSaveInterval(raw: unknown): AutoSaveIntervalOption {
  if (raw === 'off' || raw === 0 || raw === '0') return 'off'
  const num = typeof raw === 'number' ? raw : Number(raw)
  if (num === 30 || num === 60 || num === 180) return num
  return 60
}

export function readAutoSaveIntervalPref(): AutoSaveIntervalOption {
  try {
    if (typeof localStorage === 'undefined') return 60
    const raw = localStorage.getItem(INTERVAL_PREF_KEY)
    if (raw === null) return 60
    return parseAutoSaveInterval(raw)
  } catch {
    return 60
  }
}

export function writeAutoSaveIntervalPref(interval: AutoSaveIntervalOption): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(INTERVAL_PREF_KEY, String(interval))
  } catch {
    // ignore storage errors
  }
}

function sanitizeRecoverySnapshot(input: Omit<AutoSaveRecoverySnapshot, 'id'>): AutoSaveRecoverySnapshot {
  const plainProject = JSON.parse(JSON.stringify(input.project ?? {})) as Record<string, any>
  if (plainProject.media && typeof plainProject.media === 'object') {
    if (typeof plainProject.media.url === 'string' && plainProject.media.url.startsWith('blob:')) {
      plainProject.media.url = ''
    }
  }
  return {
    id: SNAPSHOT_KEY,
    savedAt: Number.isFinite(input.savedAt) ? input.savedAt : Date.now(),
    projectMode: input.projectMode === 'folder' ? 'folder' : 'single',
    projectPath: typeof input.projectPath === 'string' ? input.projectPath : '',
    projectName: typeof input.projectName === 'string' ? input.projectName : '',
    danmakuCount: Number.isFinite(input.danmakuCount) ? Math.max(0, Math.trunc(input.danmakuCount)) : 0,
    project: plainProject
  }
}

function isValidRecoverySnapshot(value: unknown): value is AutoSaveRecoverySnapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.savedAt === 'number' &&
    Number.isFinite(candidate.savedAt) &&
    (candidate.projectMode === 'single' || candidate.projectMode === 'folder') &&
    Boolean(candidate.project) &&
    typeof candidate.project === 'object' &&
    !Array.isArray(candidate.project)
  )
}

function openDatabase(): Promise<IDBDatabase> {
  if (!hasIndexedDb()) {
    return Promise.reject(new Error('IndexedDB unavailable'))
  }
  if (dbPromise) return dbPromise

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION)
    } catch (error) {
      dbPromise = null
      reject(error)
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
      reject(request.error ?? new Error('Failed to open autosave DB'))
    }

    request.onblocked = () => {
      dbPromise = null
      reject(new Error('Autosave DB blocked'))
    }
  })

  return dbPromise
}

function writeFallbackSnapshot(snapshot: AutoSaveRecoverySnapshot): boolean {
  try {
    if (typeof localStorage === 'undefined') return false
    localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(snapshot))
    return true
  } catch {
    return false
  }
}

function readFallbackSnapshot(): AutoSaveRecoverySnapshot | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(FALLBACK_STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    return isValidRecoverySnapshot(parsed) ? parsed : null
  } catch {
    return null
  }
}

function clearFallbackSnapshot(): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.removeItem(FALLBACK_STORAGE_KEY)
  } catch {
    // ignore
  }
}

export async function saveAutoSaveSnapshot(
  input: Omit<AutoSaveRecoverySnapshot, 'id'>
): Promise<boolean> {
  const snapshot = sanitizeRecoverySnapshot(input)

  if (hasIndexedDb()) {
    try {
      const db = await openDatabase()
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite')
        tx.objectStore(STORE_NAME).put(snapshot)
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error ?? new Error('Failed to write autosave snapshot'))
        tx.onabort = () => reject(tx.error ?? new Error('Autosave write aborted'))
      })
      clearFallbackSnapshot()
      return true
    } catch {
      // Fall back to localStorage below
    }
  }

  return writeFallbackSnapshot(snapshot)
}

export async function loadAutoSaveSnapshot(): Promise<AutoSaveRecoverySnapshot | null> {
  if (hasIndexedDb()) {
    try {
      const db = await openDatabase()
      const record = await new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly')
        const req = tx.objectStore(STORE_NAME).get(SNAPSHOT_KEY)
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error ?? new Error('Failed to read autosave snapshot'))
        tx.onabort = () => reject(tx.error ?? new Error('Autosave read aborted'))
      })
      if (isValidRecoverySnapshot(record)) {
        return record
      }
    } catch {
      // Fall back to localStorage below
    }
  }

  return readFallbackSnapshot()
}

export async function clearAutoSaveSnapshot(): Promise<void> {
  clearFallbackSnapshot()
  if (!hasIndexedDb()) return
  try {
    const db = await openDatabase()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).delete(SNAPSHOT_KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear autosave snapshot'))
      tx.onabort = () => reject(tx.error ?? new Error('Autosave clear aborted'))
    })
  } catch {
    // ignore
  }
}
