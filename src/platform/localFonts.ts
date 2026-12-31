import { isTauriRuntime, listLocalFonts } from './tauriBackend'

export type LocalFontData = {
  family: string
}

type QueryLocalFontsFn = () => Promise<LocalFontData[]>

export type LocalFontsLoadResult =
  | { status: 'loaded'; fonts: LocalFontData[] }
  | { status: 'unsupported' }
  | { status: 'denied' }

let cachedLocalFonts: LocalFontData[] | null = null
let inFlightLoad: Promise<LocalFontsLoadResult> | null = null

function getBrowserQueryLocalFonts(): QueryLocalFontsFn | null {
  if (typeof globalThis === 'undefined') return null
  const globalScope = globalThis as typeof globalThis & { queryLocalFonts?: QueryLocalFontsFn }
  return typeof globalScope.queryLocalFonts === 'function'
    ? globalScope.queryLocalFonts.bind(globalScope)
    : null
}

export function isLocalFontsSupported(): boolean {
  return isTauriRuntime() || Boolean(getBrowserQueryLocalFonts())
}

async function queryBrowserLocalFonts(): Promise<LocalFontsLoadResult> {
  const queryLocalFonts = getBrowserQueryLocalFonts()
  if (!queryLocalFonts) {
    return { status: 'unsupported' }
  }

  try {
    const fonts = await queryLocalFonts()
    const normalized = fonts
      .map(font => ({ family: font.family?.trim() ?? '' }))
      .filter(font => Boolean(font.family))
    cachedLocalFonts = normalized
    return { status: 'loaded', fonts: normalized }
  } catch (error) {
    if (error instanceof DOMException) {
      if (error.name === 'NotAllowedError') {
        return { status: 'denied' }
      }
      if (error.name === 'SecurityError') {
        return { status: 'unsupported' }
      }
    }
    throw error
  }
}

export async function loadSystemLocalFonts(): Promise<LocalFontsLoadResult> {
  if (cachedLocalFonts) {
    return { status: 'loaded', fonts: cachedLocalFonts }
  }

  if (inFlightLoad) {
    return inFlightLoad
  }

  const task = (async (): Promise<LocalFontsLoadResult> => {
    if (isTauriRuntime()) {
      try {
        const families = await listLocalFonts()
        const normalized = families
          .map(family => ({ family: family.trim() }))
          .filter(font => Boolean(font.family))
        cachedLocalFonts = normalized
        return { status: 'loaded', fonts: normalized }
      } catch (error) {
        if (getBrowserQueryLocalFonts()) {
          return queryBrowserLocalFonts()
        }
        throw error
      }
    }

    return queryBrowserLocalFonts()
  })()

  inFlightLoad = task
  try {
    return await task
  } finally {
    if (inFlightLoad === task) {
      inFlightLoad = null
    }
  }
}
