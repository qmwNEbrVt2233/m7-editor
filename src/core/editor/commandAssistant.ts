export const COMMAND_HISTORY_STORAGE_KEY = 'm7-editor-command-history'
export const COMMAND_PINNED_STORAGE_KEY = 'm7-editor-command-pinned'
export const MAX_COMMAND_HISTORY = 50

export interface PinnedCommand {
  id: string
  label: string
  command: string
}

export type CommandSuggestionCategory = 'prefix' | 'field' | 'keyword' | 'func'

export interface CommandSuggestion {
  label: string
  insertText: string
  category: CommandSuggestionCategory
  description: string
  cursorBackOffset?: number
}

export interface CommandAutocompleteResult {
  tokenStart: number
  tokenEnd: number
  query: string
  suggestions: CommandSuggestion[]
}

interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

const NUMERIC_FIELD_SUGGESTIONS: readonly CommandSuggestion[] = [
  { label: 'layer', insertText: 'layer', category: 'field', description: '所在轨道层级（从 0 开始）' },
  { label: 'startTime', insertText: 'startTime', category: 'field', description: '开始时间（ms）' },
  { label: 'size', insertText: 'size', category: 'field', description: '字体大小（10~127）' },
  { label: 'startX', insertText: 'startX', category: 'field', description: '起点 X 坐标' },
  { label: 'startY', insertText: 'startY', category: 'field', description: '起点 Y 坐标' },
  { label: 'endX', insertText: 'endX', category: 'field', description: '终点 X 坐标' },
  { label: 'endY', insertText: 'endY', category: 'field', description: '终点 Y 坐标' },
  { label: 'zRotate', insertText: 'zRotate', category: 'field', description: 'Z 轴旋转角度' },
  { label: 'yRotate', insertText: 'yRotate', category: 'field', description: 'Y 轴旋转角度' },
  { label: 'opacityFrom', insertText: 'opacityFrom', category: 'field', description: '初始透明度（0~1）' },
  { label: 'opacityTo', insertText: 'opacityTo', category: 'field', description: '结束透明度（0~1）' },
  { label: 'duration', insertText: 'duration', category: 'field', description: '生存时间（ms）' },
  { label: 'moveDuration', insertText: 'moveDuration', category: 'field', description: '运动时间（ms）' },
  { label: 'delay', insertText: 'delay', category: 'field', description: '运动延迟（ms）' }
]

const FILTER_ONLY_FIELD_SUGGESTIONS: readonly CommandSuggestion[] = [
  { label: 'id', insertText: 'id', category: 'field', description: '弹幕 ID（仅筛选）' },
  { label: 'endTime', insertText: 'endTime', category: 'field', description: '结束时间 startTime + duration（仅筛选）' },
  { label: 'text', insertText: 'text', category: 'field', description: '文本内容（仅筛选）' },
  { label: 'font', insertText: 'font', category: 'field', description: '字体名称（仅筛选）' },
  { label: 'color', insertText: 'color', category: 'field', description: '颜色值（仅筛选）' },
  { label: 'stroke', insertText: 'stroke', category: 'field', description: '是否描边（true/false）' },
  { label: 'easing', insertText: 'easing', category: 'field', description: '缓动模式（speedup/speeddown）' },
  { label: 'group', insertText: 'group', category: 'field', description: '所属编组名/ID（支持 none/any）' },
  { label: 'groupId', insertText: 'groupId', category: 'field', description: '所属编组 ID（支持 none/any）' },
  { label: 'track', insertText: 'track', category: 'field', description: '所在轨道名（自定义名或 L1/L2…）' },
  { label: 'trackLocked', insertText: 'trackLocked', category: 'field', description: '轨道是否锁定（true/false）' },
  { label: 'trackHidden', insertText: 'trackHidden', category: 'field', description: '轨道是否隐藏（true/false）' },
  { label: 'trackSolo', insertText: 'trackSolo', category: 'field', description: '轨道是否独奏（true/false）' },
  { label: 'trackVisible', insertText: 'trackVisible', category: 'field', description: '轨道预览是否可见（true/false）' }
]

const FILTER_KEYWORD_SUGGESTIONS: readonly CommandSuggestion[] = [
  { label: 'all', insertText: 'all', category: 'keyword', description: '选择全部弹幕' },
  { label: 'none', insertText: 'none', category: 'keyword', description: '清空选择 / 无编组' },
  { label: 'any', insertText: 'any', category: 'keyword', description: '任意已编组（用于 group/groupId）' },
  { label: 'selecting', insertText: 'selecting', category: 'keyword', description: '保留当前已选弹幕' },
  { label: 'true', insertText: 'true', category: 'keyword', description: '布尔真（用于 stroke / track*）' },
  { label: 'false', insertText: 'false', category: 'keyword', description: '布尔假（用于 stroke / track*）' },
  { label: 'speedup', insertText: 'speedup', category: 'keyword', description: '加速缓动' },
  { label: 'speeddown', insertText: 'speeddown', category: 'keyword', description: '减速缓动' }
]

const PREFIX_SUGGESTION: CommandSuggestion = {
  label: '/s',
  insertText: '/s ',
  category: 'prefix',
  description: '筛选选择命令（例如 /s layer:"0~2", text:"<^A>"）'
}

const UPSET_SUGGESTION: CommandSuggestion = {
  label: 'upset',
  insertText: 'upset',
  category: 'keyword',
  description: '在选中弹幕范围内随机打乱该字段值'
}

const MATH_FUNC_SUGGESTIONS: readonly CommandSuggestion[] = [
  { label: 'sin', insertText: 'sin()', category: 'func', description: '正弦函数（弧度）', cursorBackOffset: 1 },
  { label: 'cos', insertText: 'cos()', category: 'func', description: '余弦函数（弧度）', cursorBackOffset: 1 },
  { label: 'tan', insertText: 'tan()', category: 'func', description: '正切函数（弧度）', cursorBackOffset: 1 },
  { label: 'abs', insertText: 'abs()', category: 'func', description: '绝对值', cursorBackOffset: 1 },
  { label: 'sqrt', insertText: 'sqrt()', category: 'func', description: '平方根', cursorBackOffset: 1 },
  { label: 'min', insertText: 'min()', category: 'func', description: '最小值', cursorBackOffset: 1 },
  { label: 'max', insertText: 'max()', category: 'func', description: '最大值', cursorBackOffset: 1 },
  { label: 'floor', insertText: 'floor()', category: 'func', description: '向下取整', cursorBackOffset: 1 },
  { label: 'ceil', insertText: 'ceil()', category: 'func', description: '向上取整', cursorBackOffset: 1 },
  { label: 'round', insertText: 'round()', category: 'func', description: '四舍五入', cursorBackOffset: 1 },
  { label: 'pow', insertText: 'pow()', category: 'func', description: '幂运算 pow(x, y)', cursorBackOffset: 1 },
  { label: 'log', insertText: 'log()', category: 'func', description: '自然对数', cursorBackOffset: 1 },
  { label: 'exp', insertText: 'exp()', category: 'func', description: '指数函数 e^x', cursorBackOffset: 1 },
  { label: 'random', insertText: 'random()', category: 'func', description: '随机数 [0, 1)', cursorBackOffset: 1 },
  { label: 'atan2', insertText: 'atan2()', category: 'func', description: '反正切 atan2(y, x)', cursorBackOffset: 1 },
  { label: 'mod', insertText: 'mod()', category: 'func', description: '取模 mod(x, y)', cursorBackOffset: 1 },
  { label: 'sign', insertText: 'sign()', category: 'func', description: '符号函数 (-1/0/1)', cursorBackOffset: 1 },
  { label: 'pi', insertText: 'pi', category: 'func', description: '圆周率 π' },
  { label: 'e', insertText: 'e', category: 'func', description: '自然常数 e' }
]

export const ALL_COMMAND_FIELDS: readonly string[] = [
  ...NUMERIC_FIELD_SUGGESTIONS.map((s) => s.label),
  ...FILTER_ONLY_FIELD_SUGGESTIONS.map((s) => s.label)
]

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage
  } catch {
    // ignore
  }
  return null
}

export function loadCommandHistory(storage: StorageLike | null = getDefaultStorage()): string[] {
  if (!storage) return []
  try {
    const raw = storage.getItem(COMMAND_HISTORY_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, MAX_COMMAND_HISTORY)
  } catch {
    return []
  }
}

export function pushCommandHistory(
  history: readonly string[],
  command: string,
  maxItems = MAX_COMMAND_HISTORY
): string[] {
  const trimmed = command.trim()
  if (!trimmed) return [...history]
  const next = [trimmed, ...history.filter((entry) => entry !== trimmed)]
  return next.slice(0, Math.max(1, maxItems))
}

export function saveCommandHistory(
  history: readonly string[],
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return
  try {
    storage.setItem(COMMAND_HISTORY_STORAGE_KEY, JSON.stringify(history.slice(0, MAX_COMMAND_HISTORY)))
  } catch {
    // ignore quota errors
  }
}

export function loadPinnedCommands(storage: StorageLike | null = getDefaultStorage()): PinnedCommand[] {
  if (!storage) return []
  try {
    const raw = storage.getItem(COMMAND_PINNED_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is PinnedCommand => (
      Boolean(item) &&
      typeof item === 'object' &&
      !Array.isArray(item) &&
      typeof (item as PinnedCommand).id === 'string' &&
      typeof (item as PinnedCommand).label === 'string' &&
      typeof (item as PinnedCommand).command === 'string' &&
      (item as PinnedCommand).label.trim().length > 0 &&
      (item as PinnedCommand).command.trim().length > 0
    ))
  } catch {
    return []
  }
}

export function savePinnedCommands(
  items: readonly PinnedCommand[],
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return
  try {
    storage.setItem(COMMAND_PINNED_STORAGE_KEY, JSON.stringify(items))
  } catch {
    // ignore quota errors
  }
}

function isInsideQuotes(text: string): boolean {
  let quote: '"' | "'" | null = null
  let escaping = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (escaping) {
      escaping = false
      continue
    }
    if (ch === '\\' && quote) {
      escaping = true
      continue
    }
    if ((ch === '"' || ch === "'") && (!quote || quote === ch)) {
      quote = quote ? null : ch
    }
  }
  return quote !== null
}

function rankAndFilterSuggestions(
  candidates: readonly CommandSuggestion[],
  query: string,
  limit: number
): CommandSuggestion[] {
  const q = query.trim().toLowerCase()
  if (!q) {
    return candidates.slice(0, limit)
  }

  const exactOrPrefix: CommandSuggestion[] = []
  const contains: CommandSuggestion[] = []

  for (const item of candidates) {
    const lower = item.label.toLowerCase()
    if (lower === q) {
      // If user already typed the exact token, keep it only if it's a prefix for other matches or has parens
      if (item.insertText !== item.label) {
        exactOrPrefix.unshift(item)
      }
      continue
    }
    if (lower.startsWith(q)) {
      exactOrPrefix.push(item)
    } else if (lower.includes(q)) {
      contains.push(item)
    }
  }

  return [...exactOrPrefix, ...contains].slice(0, limit)
}

export function getCommandAutocompleteSuggestions(
  input: string,
  cursorPos: number,
  limit = 10
): CommandAutocompleteResult {
  const safePos = Math.max(0, Math.min(input.length, Math.trunc(cursorPos)))
  const beforeCursor = input.slice(0, safePos)

  // Find current token boundary (allow leading '/' for `/s`)
  const tokenMatch = beforeCursor.match(/(\/[A-Za-z0-9_]*|[A-Za-z_][A-Za-z0-9_]*)$/)
  const query = tokenMatch ? tokenMatch[1] : ''
  const tokenStart = tokenMatch ? safePos - query.length : safePos
  const tokenEnd = safePos

  if (!query) {
    return { tokenStart, tokenEnd, query: '', suggestions: [] }
  }

  const trimmedInput = input.trimStart()
  const isFilterMode = /^\/s(?:\s|$)/i.test(trimmedInput)

  // Typing `/...` at start of command
  if (query.startsWith('/')) {
    const prefixBeforeToken = beforeCursor.slice(0, tokenStart).trim()
    if (!prefixBeforeToken) {
      return {
        tokenStart,
        tokenEnd,
        query,
        suggestions: rankAndFilterSuggestions([PREFIX_SUGGESTION], query, limit)
      }
    }
    return { tokenStart, tokenEnd, query, suggestions: [] }
  }

  let candidates: CommandSuggestion[]

  if (isFilterMode) {
    const inQuotes = isInsideQuotes(beforeCursor.slice(0, tokenStart))
    if (inQuotes) {
      // Inside `/s field:"..."` -> suggest keywords, numeric fields, math functions
      candidates = [
        ...FILTER_KEYWORD_SUGGESTIONS.filter((s) => s.label === 'true' || s.label === 'false' || s.label === 'speedup' || s.label === 'speeddown'),
        ...NUMERIC_FIELD_SUGGESTIONS,
        ...MATH_FUNC_SUGGESTIONS
      ]
    } else {
      // Filter rule header -> suggest all 20 filterable fields (inserting `field:""` convenience snippet) + keywords
      const filterFieldSnippets: CommandSuggestion[] = [
        ...NUMERIC_FIELD_SUGGESTIONS,
        ...FILTER_ONLY_FIELD_SUGGESTIONS
      ].map((f) => ({
        ...f,
        insertText: `${f.label}:""`,
        cursorBackOffset: 1
      }))
      candidates = [
        ...filterFieldSnippets,
        ...FILTER_KEYWORD_SUGGESTIONS.filter((s) => s.label === 'all' || s.label === 'none' || s.label === 'selecting')
      ]
    }
  } else {
    // Assignment command mode: check current statement since last `;` or `；`
    const statementBeforeToken = beforeCursor.slice(0, tokenStart).split(/[;；]/).pop() ?? ''
    const hasEquals = statementBeforeToken.includes('=')
    if (hasEquals) {
      // Right-hand side of assignment: `upset`, numeric field variables, math functions
      candidates = [
        UPSET_SUGGESTION,
        ...NUMERIC_FIELD_SUGGESTIONS,
        ...MATH_FUNC_SUGGESTIONS
      ]
    } else {
      // Left-hand side of assignment: writable numeric fields (+ `/s` if at start of whole input)
      const isAtStart = beforeCursor.slice(0, tokenStart).trim().length === 0
      candidates = isAtStart
        ? [PREFIX_SUGGESTION, ...NUMERIC_FIELD_SUGGESTIONS]
        : [...NUMERIC_FIELD_SUGGESTIONS]
    }
  }

  return {
    tokenStart,
    tokenEnd,
    query,
    suggestions: rankAndFilterSuggestions(candidates, query, limit)
  }
}

export function applyCommandSuggestion(
  input: string,
  cursorPos: number,
  suggestion: CommandSuggestion
): { text: string; cursorPos: number } {
  const safePos = Math.max(0, Math.min(input.length, Math.trunc(cursorPos)))
  const beforeCursor = input.slice(0, safePos)
  const tokenMatch = beforeCursor.match(/(\/[A-Za-z0-9_]*|[A-Za-z_][A-Za-z0-9_]*)$/)
  const tokenStart = tokenMatch ? safePos - tokenMatch[1].length : safePos

  const before = input.slice(0, tokenStart)
  const after = input.slice(safePos)
  const nextText = `${before}${suggestion.insertText}${after}`
  const backOffset = suggestion.cursorBackOffset ?? 0
  const nextCursor = Math.max(0, before.length + suggestion.insertText.length - backOffset)
  return { text: nextText, cursorPos: nextCursor }
}
