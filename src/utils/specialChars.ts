import { writeText as tauriWriteText } from '@tauri-apps/plugin-clipboard-manager'
import { formatFontFamilyForCanvas } from '@/core/videoExport/danmakuRenderer'
import { isTauriRuntime } from '@/utils/tauriBackend'

export type SpecialCharCategoryId =
  | 'm7-common'
  | 'recent'
  | 'favorites'
  | 'blocks'
  | 'geometric'
  | 'box-drawing'
  | 'whitespace'
  | 'stars-decor'
  | 'arrows'
  | 'math-tech'
  | 'brackets-num'
  | 'letters-kana'
  | 'braille'
  | 'kaomoji'
  | 'emoji'
  | 'unicode-blocks'

export interface SpecialCharSkinVariant {
  char: string
  name: string
}

export interface SpecialCharItem {
  char: string
  name: string
  unicodeName?: string
  codePoint: string
  utf16Length: number
  keywords?: string[]
  tip?: string
  badge?: string
  isWhitespace?: boolean
  isWide?: boolean
  emojiGroup?: number
  skins?: SpecialCharSkinVariant[]
  isCustom?: boolean
}

export interface SpecialCharCategoryMeta {
  id: SpecialCharCategoryId
  label: string
  icon: string
  dividerBefore?: boolean
}

export interface UnicodeBlockMeta {
  id: string
  nameZh: string
  nameEn: string
  start: number
  end: number
}

export interface EmojiGroupMeta {
  order: number
  key: string
  label: string
}

export interface EmojiDataset {
  items: SpecialCharItem[]
  groups: EmojiGroupMeta[]
}

export interface SpecialCharPreferences {
  previewFont: string
  insertMode: 'insert' | 'copy'
  skinToneIndex: number // 0 = default, 1..5 = light..dark
  panelX: number | null
  panelY: number | null
}

type UnicodeNameModule = typeof import('unicode-name')

const STORAGE_RECENT_KEY = 'm7-editor-special-chars-recent'
const STORAGE_FAVORITES_KEY = 'm7-editor-special-chars-favorites'
const STORAGE_PREFS_KEY = 'm7-editor-special-chars-prefs'
const MAX_RECENT_ITEMS = 48
const MAX_CUSTOM_RANGE_CHARS = 512

export const PREVIEW_FONT_OPTIONS = [
  { value: 'auto', label: '跟随当前弹幕' },
  { value: 'Microsoft YaHei', label: '微软雅黑 (Microsoft YaHei)' },
  { value: 'SimHei', label: '黑体 (SimHei)' },
  { value: 'SimSun', label: '宋体 (SimSun)' },
  { value: 'NSimSun', label: '新宋体 (NSimSun)' },
  { value: 'FangSong', label: '仿宋 (FangSong)' },
  { value: 'system', label: '系统默认' },
] as const

export const SKIN_TONE_OPTIONS = [
  { index: 0, label: '默认', sample: '👋' },
  { index: 1, label: '较浅', sample: '👋🏻' },
  { index: 2, label: '中浅', sample: '👋🏼' },
  { index: 3, label: '中等', sample: '👋🏽' },
  { index: 4, label: '中深', sample: '👋🏾' },
  { index: 5, label: '较深', sample: '👋🏿' },
] as const

export const SPECIAL_CHAR_CATEGORIES: readonly SpecialCharCategoryMeta[] = [
  { id: 'm7-common', label: 'M7 常用', icon: '★' },
  { id: 'recent', label: '最近使用', icon: '◷' },
  { id: 'favorites', label: '我的收藏', icon: '☆' },
  { id: 'blocks', label: '方块像素', icon: '█', dividerBefore: true },
  { id: 'geometric', label: '几何斜角', icon: '◣' },
  { id: 'box-drawing', label: '制表线条', icon: '╋' },
  { id: 'whitespace', label: '空白对齐', icon: '␣' },
  { id: 'stars-decor', label: '星花装饰', icon: '✦' },
  { id: 'arrows', label: '箭头方向', icon: '→' },
  { id: 'math-tech', label: '数学科技', icon: '∑' },
  { id: 'brackets-num', label: '序号括号', icon: '①' },
  { id: 'letters-kana', label: '希腊假名', icon: 'α' },
  { id: 'braille', label: '盲文点阵', icon: '⣿' },
  { id: 'kaomoji', label: '颜文字', icon: '顏' },
  { id: 'emoji', label: 'Emoji 表情', icon: '☺', dividerBefore: true },
  { id: 'unicode-blocks', label: 'Unicode 区块', icon: 'Ω' },
]

export const UNICODE_BLOCKS: readonly UnicodeBlockMeta[] = [
  { id: 'block-elements', nameZh: '方块元素', nameEn: 'Block Elements', start: 0x2580, end: 0x259f },
  { id: 'geometric-shapes', nameZh: '几何图形', nameEn: 'Geometric Shapes', start: 0x25a0, end: 0x25ff },
  { id: 'box-drawing', nameZh: '制表符', nameEn: 'Box Drawing', start: 0x2500, end: 0x257f },
  { id: 'misc-symbols', nameZh: '杂项符号', nameEn: 'Miscellaneous Symbols', start: 0x2600, end: 0x26ff },
  { id: 'dingbats', nameZh: '装饰符号', nameEn: 'Dingbats', start: 0x2700, end: 0x27bf },
  { id: 'arrows', nameZh: '箭头', nameEn: 'Arrows', start: 0x2190, end: 0x21ff },
  { id: 'supplemental-arrows-a', nameZh: '补充箭头-A', nameEn: 'Supplemental Arrows-A', start: 0x27f0, end: 0x27ff },
  { id: 'supplemental-arrows-b', nameZh: '补充箭头-B', nameEn: 'Supplemental Arrows-B', start: 0x2900, end: 0x297f },
  { id: 'math-operators', nameZh: '数学运算符', nameEn: 'Mathematical Operators', start: 0x2200, end: 0x22ff },
  { id: 'misc-technical', nameZh: '杂项技术符号', nameEn: 'Miscellaneous Technical', start: 0x2300, end: 0x23ff },
  { id: 'enclosed-alphanumerics', nameZh: '带圈字母数字', nameEn: 'Enclosed Alphanumerics', start: 0x2460, end: 0x24ff },
  { id: 'general-punctuation', nameZh: '通用标点与空白', nameEn: 'General Punctuation', start: 0x2000, end: 0x206f },
  { id: 'superscripts-subscripts', nameZh: '上标和下标', nameEn: 'Superscripts and Subscripts', start: 0x2070, end: 0x209f },
  { id: 'currency-symbols', nameZh: '货币符号', nameEn: 'Currency Symbols', start: 0x20a0, end: 0x20cf },
  { id: 'letterlike-symbols', nameZh: '类字母符号', nameEn: 'Letterlike Symbols', start: 0x2100, end: 0x214f },
  { id: 'number-forms', nameZh: '数字形式', nameEn: 'Number Forms', start: 0x2150, end: 0x218f },
  { id: 'braille-patterns', nameZh: '盲文点阵', nameEn: 'Braille Patterns', start: 0x2800, end: 0x28ff },
  { id: 'misc-symbols-arrows', nameZh: '杂项符号和箭头', nameEn: 'Miscellaneous Symbols and Arrows', start: 0x2b00, end: 0x2bff },
  { id: 'cjk-symbols', nameZh: 'CJK 符号和标点', nameEn: 'CJK Symbols and Punctuation', start: 0x3000, end: 0x303f },
  { id: 'hiragana', nameZh: '平假名', nameEn: 'Hiragana', start: 0x3040, end: 0x309f },
  { id: 'katakana', nameZh: '片假名', nameEn: 'Katakana', start: 0x30a0, end: 0x30ff },
  { id: 'bopomofo', nameZh: '注音符号', nameEn: 'Bopomofo', start: 0x3100, end: 0x312f },
  { id: 'enclosed-cjk', nameZh: '带圈 CJK 字母月份', nameEn: 'Enclosed CJK Letters and Months', start: 0x3200, end: 0x32ff },
  { id: 'cjk-compatibility', nameZh: 'CJK 兼容单位符号', nameEn: 'CJK Compatibility', start: 0x3300, end: 0x33ff },
  { id: 'greek-coptic', nameZh: '希腊字母与科普特语', nameEn: 'Greek and Coptic', start: 0x0370, end: 0x03ff },
  { id: 'cyrillic', nameZh: '西里尔字母', nameEn: 'Cyrillic', start: 0x0400, end: 0x04ff },
  { id: 'latin-1-supplement', nameZh: '拉丁文补充-1', nameEn: 'Latin-1 Supplement', start: 0x0080, end: 0x00ff },
  { id: 'halfwidth-fullwidth', nameZh: '半角和全角形式', nameEn: 'Halfwidth and Fullwidth Forms', start: 0xff00, end: 0xffef },
  { id: 'geometric-extended', nameZh: '几何图形扩展', nameEn: 'Geometric Shapes Extended', start: 0x1f780, end: 0x1f7ff },
  { id: 'ornamental-dingbats', nameZh: '装饰符号扩展', nameEn: 'Ornamental Dingbats', start: 0x1f650, end: 0x1f67f },
  { id: 'musical-symbols', nameZh: '音乐符号', nameEn: 'Musical Symbols', start: 0x1d100, end: 0x1d1ff },
  { id: 'playing-cards', nameZh: '扑克牌', nameEn: 'Playing Cards', start: 0x1f0a0, end: 0x1f0ff },
  { id: 'mahjong-domino', nameZh: '麻将与骨牌', nameEn: 'Mahjong & Domino Tiles', start: 0x1f000, end: 0x1f09f },
  { id: 'emoticons', nameZh: '表情符号区', nameEn: 'Emoticons', start: 0x1f600, end: 0x1f64f },
  { id: 'misc-pictographs', nameZh: '杂项符号和象形文字', nameEn: 'Misc Symbols and Pictographs', start: 0x1f300, end: 0x1f5ff },
  { id: 'symbols-legacy', nameZh: '复古计算机图形块', nameEn: 'Symbols for Legacy Computing', start: 0x1fb00, end: 0x1fbff },
]

export function formatCodePoints(str: string): string {
  const cps = Array.from(str)
  if (cps.length === 0) return ''
  if (cps.length > 6) {
    return `${cps.length} 码点`
  }
  return cps
    .map((ch) => {
      const cp = ch.codePointAt(0)
      return cp === undefined ? '' : `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`
    })
    .filter(Boolean)
    .join(' ')
}

function makeItem(
  char: string,
  name: string,
  extra?: Partial<Omit<SpecialCharItem, 'char' | 'name' | 'codePoint' | 'utf16Length'>>
): SpecialCharItem {
  return {
    char,
    name,
    codePoint: formatCodePoints(char),
    utf16Length: char.length,
    ...extra,
  }
}

interface CuratedMeta {
  name: string
  keywords?: string[]
  tip?: string
  badge?: string
  isWhitespace?: boolean
}

const KNOWN_CHAR_META: Record<string, CuratedMeta> = {
  // 方块与像素
  '█': { name: '实心全方块', keywords: ['block', 'full', '方块', '色块', '遮罩', '像素'], tip: '微软雅黑下横向与多行拼接近乎无缝，M7 背景/遮罩核心字符' },
  '▀': { name: '上半方块', keywords: ['upper half', 'block', '上半', '方块'], tip: '适合双倍纵向像素精度拼图' },
  '▄': { name: '下半方块', keywords: ['lower half', 'block', '下半', '方块'], tip: '适合双倍纵向像素精度拼图' },
  '▌': { name: '左半方块', keywords: ['left half', 'block', '左半', '方块'] },
  '▐': { name: '右半方块', keywords: ['right half', 'block', '右半', '方块'] },
  '░': { name: '浅阴影块', keywords: ['light shade', '阴影', '网点', '像素', '渐变'] },
  '▒': { name: '中阴影块', keywords: ['medium shade', '阴影', '网点', '像素', '渐变'] },
  '▓': { name: '深阴影块', keywords: ['dark shade', '阴影', '网点', '像素', '渐变'] },
  '▁': { name: '下 1/8 方块', keywords: ['lower one eighth', '频谱', '进度条', '细条'] },
  '▂': { name: '下 2/8 方块', keywords: ['lower one quarter', '频谱', '进度条'] },
  '▃': { name: '下 3/8 方块', keywords: ['lower three eighths', '频谱', '进度条'] },
  '▅': { name: '下 5/8 方块', keywords: ['lower five eighths', '频谱', '进度条'] },
  '▆': { name: '下 6/8 方块', keywords: ['lower three quarters', '频谱', '进度条'] },
  '▇': { name: '下 7/8 方块', keywords: ['lower seven eighths', '频谱', '进度条'] },
  '▉': { name: '左 7/8 方块', keywords: ['left seven eighths', '进度条', '方块'] },
  '▊': { name: '左 6/8 方块', keywords: ['left three quarters', '进度条', '方块'] },
  '▋': { name: '左 5/8 方块', keywords: ['left five eighths', '进度条', '方块'] },
  '▍': { name: '左 3/8 方块', keywords: ['left three eighths', '进度条', '方块'] },
  '▎': { name: '左 2/8 方块', keywords: ['left one quarter', '进度条', '方块'] },
  '▏': { name: '左 1/8 方块', keywords: ['left one eighth', '细竖线', '光标', '方块'] },
  '▔': { name: '上 1/8 方块', keywords: ['upper one eighth', '细横线'] },
  '▕': { name: '右 1/8 方块', keywords: ['right one eighth', '细竖线'] },
  '▖': { name: '左下象限块', keywords: ['quadrant lower left', '像素', '象限'] },
  '▗': { name: '右下象限块', keywords: ['quadrant lower right', '像素', '象限'] },
  '▘': { name: '左上象限块', keywords: ['quadrant upper left', '像素', '象限'] },
  '▝': { name: '右上象限块', keywords: ['quadrant upper right', '像素', '象限'] },
  '▙': { name: '缺右上象限块', keywords: ['quadrant', '像素', '象限'] },
  '▚': { name: '主对角象限块', keywords: ['quadrant diagonal', '棋盘', '像素'] },
  '▛': { name: '缺右下象限块', keywords: ['quadrant', '像素', '象限'] },
  '▜': { name: '缺左下象限块', keywords: ['quadrant', '像素', '象限'] },
  '▞': { name: '副对角象限块', keywords: ['quadrant diagonal', '棋盘', '像素'] },
  '▟': { name: '缺左上象限块', keywords: ['quadrant', '像素', '象限'] },

  // 几何与斜角
  '◣': { name: '左下直角三角形', keywords: ['triangle', 'lower left', '斜角', '三角', '拼图'], tip: '黑体(SimHei)下与 █ 严格 1:1 等宽全格，斜角字符画核心图元' },
  '◥': { name: '右上直角三角形', keywords: ['triangle', 'upper right', '斜角', '三角', '拼图'], tip: '黑体(SimHei)下与 ◣ 互补拼成完整方格' },
  '◤': { name: '左上直角三角形', keywords: ['triangle', 'upper left', '斜角', '三角', '拼图'], tip: '黑体(SimHei)下与 ◢ 互补拼成完整方格' },
  '◢': { name: '右下直角三角形', keywords: ['triangle', 'lower right', '斜角', '三角', '拼图'], tip: '黑体(SimHei)下与 █ 严格 1:1 等宽全格，斜角字符画核心图元' },
  '▲': { name: '实心上三角', keywords: ['triangle', 'up', '三角', '向上'] },
  '▼': { name: '实心下三角', keywords: ['triangle', 'down', '三角', '向下'] },
  '◀': { name: '实心左三角', keywords: ['triangle', 'left', '三角', '向左'] },
  '▶': { name: '实心右三角', keywords: ['triangle', 'right', '三角', '向右', '播放'] },
  '△': { name: '空心上三角', keywords: ['triangle', 'white', '空心', '三角'] },
  '▽': { name: '空心下三角', keywords: ['triangle', 'white', '空心', '三角'] },
  '◁': { name: '空心左三角', keywords: ['triangle', 'white', '空心', '三角'] },
  '▷': { name: '空心右三角', keywords: ['triangle', 'white', '空心', '三角'] },
  '●': { name: '实心圆', keywords: ['circle', 'dot', '圆', '圆点', '粒子'], tip: 'M7 粒子、光点、圆弧拟合最常用的圆形字符' },
  '○': { name: '空心圆', keywords: ['circle', 'white', '圆圈', '圆环', '光环'] },
  '◎': { name: '双心圆 / 靶心', keywords: ['bullseye', 'circle', '圆', '同心圆', '准星'] },
  '◉': { name: '鱼眼实心圆环', keywords: ['fisheye', 'circle', '圆', '准星', '单选'] },
  '■': { name: '实心正方形', keywords: ['square', 'black', '方块', '正方形'] },
  '□': { name: '空心正方形', keywords: ['square', 'white', '方框', '正方形'] },
  '▪': { name: '小实心方块', keywords: ['small square', '小方块', '点'] },
  '▫': { name: '小空心方块', keywords: ['small square', '小方框'] },
  '▬': { name: '实心横矩形', keywords: ['rectangle', 'bar', '矩形', '横条'] },
  '▭': { name: '空心横矩形', keywords: ['rectangle', '矩形', '框'] },
  '▮': { name: '实心竖矩形', keywords: ['vertical rectangle', '竖条', '光标'] },
  '▯': { name: '空心竖矩形', keywords: ['vertical rectangle', '竖框'] },
  '◆': { name: '实心菱形', keywords: ['diamond', '菱形', '钻石'] },
  '◇': { name: '空心菱形', keywords: ['diamond', '空心', '菱形'] },
  '◈': { name: '镶嵌菱形', keywords: ['diamond', '菱形', '装饰'] },
  '◊': { name: '细菱形', keywords: ['lozenge', '菱形'] },
  '◐': { name: '左黑右白半圆', keywords: ['circle half', '半圆'] },
  '◑': { name: '左白右黑半圆', keywords: ['circle half', '半圆'] },
  '◒': { name: '上白下黑半圆', keywords: ['circle half', '半圆'] },
  '◓': { name: '上黑下白半圆', keywords: ['circle half', '半圆'] },
  '◖': { name: '左实心半圆', keywords: ['left half circle', '半圆', '胶囊'] },
  '◗': { name: '右实心半圆', keywords: ['right half circle', '半圆', '胶囊'] },
  '⬤': { name: '特大实心圆', keywords: ['large circle', '大圆', '圆形'] },
  '⬡': { name: '空心六边形', keywords: ['hexagon', '六边形', '蜂窝'] },
  '⬢': { name: '实心六边形', keywords: ['hexagon', '六边形', '蜂窝'] },
  '⬟': { name: '实心五边形', keywords: ['pentagon', '五边形'] },

  // 线条与制表
  '━': { name: '粗水平线', keywords: ['heavy horizontal', '横线', '线条', '激光', '分割线'], tip: '适合做进度条、扫描线、激光束和装饰分割线' },
  '┃': { name: '粗垂直线', keywords: ['heavy vertical', '竖线', '线条'] },
  '─': { name: '细水平线', keywords: ['light horizontal', '横线', '线条', '分割线'] },
  '│': { name: '细垂直线', keywords: ['light vertical', '竖线', '线条'] },
  '═': { name: '双水平线', keywords: ['double horizontal', '双线', '边框'] },
  '║': { name: '双垂直线', keywords: ['double vertical', '双线', '边框'] },
  '┏': { name: '粗左上角', keywords: ['corner', 'box', '粗边框', '转角'] },
  '┓': { name: '粗右上角', keywords: ['corner', 'box', '粗边框', '转角'] },
  '┗': { name: '粗左下角', keywords: ['corner', 'box', '粗边框', '转角'] },
  '┛': { name: '粗右下角', keywords: ['corner', 'box', '粗边框', '转角'] },
  '╋': { name: '粗十字交叉', keywords: ['cross', 'box', '十字', '准星'] },
  '╭': { name: '圆角左上', keywords: ['arc', 'round', '圆角', '边框'] },
  '╮': { name: '圆角右上', keywords: ['arc', 'round', '圆角', '边框'] },
  '╰': { name: '圆角左下', keywords: ['arc', 'round', '圆角', '边框'] },
  '╯': { name: '圆角右下', keywords: ['arc', 'round', '圆角', '边框'] },
  '╱': { name: '右上斜线', keywords: ['diagonal', '斜线'] },
  '╲': { name: '右下斜线', keywords: ['diagonal', '斜线'] },
  '╳': { name: '对角叉线', keywords: ['diagonal cross', '交叉', '斜叉'] },

  // 空白与对齐
  '\u3000': { name: '全角空格 (CJK)', keywords: ['ideographic space', '全角空格', '空格', '对齐', '占位'], tip: '宽度与汉字/全角方块 █ 严格一致，M7 排版对齐必备', badge: '全角', isWhitespace: true },
  ' ': { name: '半角空格 (ASCII)', keywords: ['space', '半角空格', '空格', '对齐'], tip: '在黑体/宋体等常见字体下约为全角空格的一半宽', badge: '半角', isWhitespace: true },
  '\u2800': { name: '盲文空白 (Braille Blank)', keywords: ['braille blank', '盲文空白', '透明占位', '空格'], tip: '不被浏览器/平台折叠的可见占位空白，B站弹幕常用', badge: '盲空', isWhitespace: true },
  '\u2002': { name: 'EN 空格 (半字宽)', keywords: ['en space', '空格', '半字'], badge: 'EN', isWhitespace: true },
  '\u2003': { name: 'EM 空格 (全字宽)', keywords: ['em space', '空格', '全字'], badge: 'EM', isWhitespace: true },
  '\u2004': { name: '三分之一 EM 空格', keywords: ['three-per-em', '空格', '微调'], badge: '1/3', isWhitespace: true },
  '\u2005': { name: '四分之一 EM 空格', keywords: ['four-per-em', '空格', '微调'], badge: '1/4', isWhitespace: true },
  '\u2006': { name: '六分之一 EM 空格', keywords: ['six-per-em', '空格', '微调'], badge: '1/6', isWhitespace: true },
  '\u2007': { name: '数字等宽空格', keywords: ['figure space', '数字空格', '表格对齐'], badge: '数字', isWhitespace: true },
  '\u2008': { name: '标点宽度空格', keywords: ['punctuation space', '标点空格'], badge: '标点', isWhitespace: true },
  '\u2009': { name: '窄空格 (Thin Space)', keywords: ['thin space', '窄空格', '细空格', '微调'], tip: '适合精细微调字距和边缘对齐', badge: '细空', isWhitespace: true },
  '\u200a': { name: '极窄空格 (Hair Space)', keywords: ['hair space', '极窄空格', '发丝空格', '微调'], badge: '极细', isWhitespace: true },
  '\u00a0': { name: '不换行空格 (NBSP)', keywords: ['nbsp', 'no-break space', '不间断空格'], tip: '防止首尾空格被折叠或自动断行', badge: 'NBSP', isWhitespace: true },
  '\u202f': { name: '窄不换行空格', keywords: ['narrow nbsp', '窄空格'], badge: '窄NB', isWhitespace: true },
  '\u205f': { name: '中等数学空格', keywords: ['medium mathematical space', '数学空格'], badge: '数学', isWhitespace: true },
  '\u200b': { name: '零宽空格 (ZWSP)', keywords: ['zero width space', '零宽', '隐形'], badge: 'ZWSP', isWhitespace: true },
  '\u200c': { name: '零宽非连接符 (ZWNJ)', keywords: ['zwnj', 'zero width', '零宽'], badge: 'ZWNJ', isWhitespace: true },
  '\u200d': { name: '零宽连接符 (ZWJ)', keywords: ['zwj', 'zero width joiner', '零宽'], badge: 'ZWJ', isWhitespace: true },
  '\u2060': { name: '词连接符 (Word Joiner)', keywords: ['word joiner', '零宽', '不断行'], badge: 'WJ', isWhitespace: true },
  '\u3164': { name: '韩文填充符 (隐形宽占位)', keywords: ['hangul filler', '隐形空格', '占位'], tip: '全角宽度且常被视为普通字符而非空白，适合特殊防折叠占位', badge: '韩填', isWhitespace: true },
  '\u2000': { name: 'EN QUAD 空格', keywords: ['en quad', '空格'], badge: 'ENQ', isWhitespace: true },
  '\u2001': { name: 'EM QUAD 空格', keywords: ['em quad', '空格'], badge: 'EMQ', isWhitespace: true },

  // 星花装饰
  '★': { name: '实心五角星', keywords: ['star', '星星', '五角星', '星形'] },
  '☆': { name: '空心五角星', keywords: ['star', '星星', '五角星', '空心'] },
  '✦': { name: '实心四角星', keywords: ['sparkle', 'star', '四角星', '星芒', '闪光'], tip: 'M7 闪光粒子与星光特效超高频字符' },
  '✧': { name: '空心四角星', keywords: ['sparkle', 'star', '四角星', '星芒', '闪光'] },
  '✩': { name: '重轮廓星', keywords: ['star', '星星'] },
  '✪': { name: '圆内五角星', keywords: ['circled star', '星星'] },
  '✫': { name: '空心中心星', keywords: ['star', '星星'] },
  '✬': { name: '实心中心星', keywords: ['star', '星星'] },
  '✭': { name: '描边星', keywords: ['star', '星星'] },
  '✮': { name: '粗描边星', keywords: ['star', '星星'] },
  '✯': { name: '风车星', keywords: ['pinwheel star', '星星', '风车'] },
  '✰': { name: '立体阴影星', keywords: ['shadowed star', '星星'] },
  '✶': { name: '六角星', keywords: ['six pointed star', '星芒', '六芒星'] },
  '✷': { name: '八角星', keywords: ['eight pointed star', '星芒', '闪光'] },
  '✸': { name: '粗八角星', keywords: ['star', '星芒'] },
  '✹': { name: '十二角星', keywords: ['twelve pointed star', '星芒', '太阳'] },
  '✺': { name: '十六角星', keywords: ['sixteen pointed star', '星芒', '烟花'] },
  '✻': { name: '泪滴六瓣星', keywords: ['asterisk', '花瓣', '雪花'] },
  '✼': { name: '空心六瓣星', keywords: ['asterisk', '花瓣', '雪花'] },
  '✽': { name: '粗泪滴星', keywords: ['asterisk', '花瓣'] },
  '✾': { name: '六瓣花', keywords: ['florette', '花朵', '装饰'] },
  '✿': { name: '实心五瓣花', keywords: ['florette', '花朵', '樱花', '装饰'] },
  '❀': { name: '空心五瓣花', keywords: ['florette', '花朵', '樱花', '装饰'] },
  '❁': { name: '八瓣花', keywords: ['florette', '花朵', '装饰'] },
  '❂': { name: '圆内八瓣星', keywords: ['sunburst', '花纹', '徽章'] },
  '❃': { name: '四叶花纹', keywords: ['florette', '花纹', '装饰'] },
  '❄': { name: '雪花', keywords: ['snowflake', '雪', '雪花', '冬季'] },
  '❅': { name: '紧密三叶雪花', keywords: ['snowflake', '雪', '雪花'] },
  '❆': { name: '粗雪花', keywords: ['snowflake', '雪', '雪花'] },
  '❇': { name: '星花闪耀', keywords: ['sparkle', '闪耀', '星星'] },
  '❈': { name: '粗星花闪耀', keywords: ['sparkle', '闪耀', '星星'] },
  '❉': { name: '气球星花', keywords: ['sparkle', '花朵', '雪花'] },
  '❊': { name: '八叶风车花', keywords: ['propeller', '花朵', '装饰'] },
  '❋': { name: '粗八叶星花', keywords: ['asterisk', '星花', '烟花'] },
  '♪': { name: '八分音符', keywords: ['music', 'note', '音符', '音乐', '歌词'] },
  '♫': { name: '连尾八分音符', keywords: ['music', 'note', '双音符', '音乐', '歌词'] },
  '♩': { name: '四分音符', keywords: ['music', 'note', '音符', '音乐'] },
  '♬': { name: '连尾十六分音符', keywords: ['music', 'note', '双音符', '音乐'] },
  '♭': { name: '降音号', keywords: ['flat', 'music', '降调', '音乐'] },
  '♮': { name: '还原号', keywords: ['natural', 'music', '还原', '音乐'] },
  '♯': { name: '升音号', keywords: ['sharp', 'music', '升调', '音乐'] },
  '♥': { name: '实心爱心', keywords: ['heart', '红心', '爱心', '喜欢'] },
  '♡': { name: '空心爱心', keywords: ['heart', '空心', '爱心'] },
  '❤': { name: '粗实心爱心', keywords: ['heavy heart', '爱心', '红心'] },
  '❥': { name: '倾斜实心爱心', keywords: ['rotated heart', '爱心'] },
  '❦': { name: '花叶爱心', keywords: ['floral heart', '花饰', '爱心'] },
  '❧': { name: '右向花叶爱心', keywords: ['floral heart', '花饰', '爱心'] },
  '♠': { name: '黑桃', keywords: ['spade', '扑克', '花色'] },
  '♤': { name: '空心黑桃', keywords: ['spade', '扑克'] },
  '♣': { name: '梅花', keywords: ['club', '扑克', '花色'] },
  '♧': { name: '空心梅花', keywords: ['club', '扑克'] },
  '♦': { name: '方块扑克', keywords: ['diamond', '扑克', '菱形'] },
  '♢': { name: '空心方块扑克', keywords: ['diamond', '扑克'] },
  '☀': { name: '太阳', keywords: ['sun', '太阳', '天气', '晴天'] },
  '☁': { name: '云朵', keywords: ['cloud', '云', '天气'] },
  '☂': { name: '雨伞', keywords: ['umbrella', '伞', '雨天'] },
  '☃': { name: '雪人', keywords: ['snowman', '雪人', '冬天'] },
  '☄': { name: '彗星 / 流星', keywords: ['comet', '彗星', '流星'] },
  '☽': { name: '上弦月', keywords: ['moon', '月亮', '月牙'] },
  '☾': { name: '下弦月', keywords: ['moon', '月亮', '月牙'] },
  '☼': { name: '光芒太阳', keywords: ['sun', '太阳', '光芒'] },
  '⚡': { name: '闪电', keywords: ['lightning', '高能', '闪电', '雷电'] },
  '※': { name: '参考号 / 米字标', keywords: ['reference mark', '米字', '注释', '星标'] },
  '❖': { name: '四菱花', keywords: ['diamond', '四叶菱形', '装饰'] },
  '✓': { name: '对勾', keywords: ['check', '勾', '正确', '完成'] },
  '✔': { name: '粗对勾', keywords: ['heavy check', '勾', '正确'] },
  '✕': { name: '乘叉', keywords: ['cross', '叉', '关闭'] },
  '✖': { name: '粗乘叉', keywords: ['heavy cross', '叉', '错误'] },
  '✗': { name: '手写叉', keywords: ['ballot x', '叉', '错误'] },
  '✘': { name: '粗手写叉', keywords: ['heavy ballot x', '叉', '错误'] },
  '•': { name: '实心圆点', keywords: ['bullet', '圆点', '间隔号', '项目符号'] },
  '·': { name: '中圆点', keywords: ['middle dot', '间隔号', '点'] },
  '⚠': { name: '警告三角', keywords: ['warning', '警告', '注意'] },
  '⚙': { name: '齿轮', keywords: ['gear', '设置', '齿轮'] },
  '☯': { name: '太极阴阳', keywords: ['yin yang', '太极', '阴阳'] },
  '☮': { name: '和平符号', keywords: ['peace', '和平'] },
  '☢': { name: '辐射警告', keywords: ['radioactive', '辐射', '核能'] },
  '☣': { name: '生化警告', keywords: ['biohazard', '生化'] },
  '⚔': { name: '交叉双剑', keywords: ['swords', '剑', '战斗'] },
  '⚓': { name: '船锚', keywords: ['anchor', '锚'] },
  '♔': { name: '空心皇冠 / 白王', keywords: ['crown', 'king', '皇冠', '象棋'] },
  '♕': { name: '空心后冠 / 白后', keywords: ['crown', 'queen', '皇冠', '象棋'] },
  '♚': { name: '实心皇冠 / 黑王', keywords: ['crown', 'king', '皇冠', '象棋'] },
  '♛': { name: '实心后冠 / 黑后', keywords: ['crown', 'queen', '皇冠', '象棋'] },
  '♀': { name: '女性符号', keywords: ['female', '女', '金星'] },
  '♂': { name: '男性符号', keywords: ['male', '男', '火星'] },

  // 箭头
  '←': { name: '左箭头', keywords: ['left arrow', '左', '箭头'] },
  '↑': { name: '上箭头', keywords: ['up arrow', '上', '箭头'] },
  '→': { name: '右箭头', keywords: ['right arrow', '右', '箭头'] },
  '↓': { name: '下箭头', keywords: ['down arrow', '下', '箭头'] },
  '↔': { name: '左右双箭头', keywords: ['left right arrow', '双向', '箭头'] },
  '↕': { name: '上下双箭头', keywords: ['up down arrow', '双向', '箭头'] },
  '↖': { name: '左上箭头', keywords: ['north west arrow', '斜箭头'] },
  '↗': { name: '右上箭头', keywords: ['north east arrow', '斜箭头'] },
  '↘': { name: '右下箭头', keywords: ['south east arrow', '斜箭头'] },
  '↙': { name: '左下箭头', keywords: ['south west arrow', '斜箭头'] },
  '⇐': { name: '双线左箭头', keywords: ['double left arrow', '双箭头'] },
  '⇑': { name: '双线上箭头', keywords: ['double up arrow', '双箭头'] },
  '⇒': { name: '双线右箭头', keywords: ['double right arrow', '双箭头', '推出'] },
  '⇓': { name: '双线下箭头', keywords: ['double down arrow', '双箭头'] },
  '⇔': { name: '双线左右箭头', keywords: ['double left right arrow', '等价'] },
  '↩': { name: '向左弯曲返回箭头', keywords: ['return', 'undo', '返回', '撤销'] },
  '↪': { name: '向右弯曲前进箭头', keywords: ['forward', 'redo', '前进'] },
  '↺': { name: '逆时针旋转箭头', keywords: ['counterclockwise', '逆时针', '刷新', '旋转'] },
  '↻': { name: '顺时针旋转箭头', keywords: ['clockwise', '顺时针', '刷新', '旋转'] },
  '➜': { name: '粗圆头右箭头', keywords: ['heavy arrow', '右箭头'] },
  '➤': { name: '实心燕尾右箭头', keywords: ['arrowhead', '右箭头', '指示'] },

  // 数学与科技
  '±': { name: '正负号', keywords: ['plus minus', '正负'] },
  '×': { name: '乘号', keywords: ['multiply', '乘', '叉'] },
  '÷': { name: '除号', keywords: ['divide', '除'] },
  '≠': { name: '不等于', keywords: ['not equal', '不等'] },
  '≈': { name: '约等于', keywords: ['almost equal', '约等'] },
  '≤': { name: '小于等于', keywords: ['less equal', '小于等于'] },
  '≥': { name: '大于等于', keywords: ['greater equal', '大于等于'] },
  '∞': { name: '无穷大', keywords: ['infinity', '无限', '无穷'] },
  '∑': { name: '求和符号', keywords: ['sum', 'sigma', '求和'] },
  '∏': { name: '连乘符号', keywords: ['product', '连乘'] },
  '√': { name: '根号', keywords: ['sqrt', 'radical', '根号', '平方根'] },
  '∫': { name: '积分符号', keywords: ['integral', '积分'] },
  '∂': { name: '偏导数', keywords: ['partial', '偏微分'] },
  '∇': { name: '梯度 / Nabla', keywords: ['nabla', '梯度', '倒三角'] },
  '∈': { name: '属于', keywords: ['element of', '集合', '属于'] },
  '∉': { name: '不属于', keywords: ['not element', '集合'] },
  '∪': { name: '并集', keywords: ['union', '集合', '并集'] },
  '∩': { name: '交集', keywords: ['intersection', '集合', '交集'] },
  '⊂': { name: '真子集', keywords: ['subset', '集合', '子集'] },
  '∀': { name: '任意 / 全称量词', keywords: ['for all', '任意', '逻辑'] },
  '∃': { name: '存在量词', keywords: ['exists', '存在', '逻辑'] },
  '∴': { name: '所以', keywords: ['therefore', '所以'] },
  '∵': { name: '因为', keywords: ['because', '因为'] },
  '⊕': { name: '异或 / 圆加', keywords: ['xor', 'oplus', '异或', '准星'] },
  '⊗': { name: '张量积 / 圆乘', keywords: ['otimes', '圆叉'] },
  '⊙': { name: '圆点 / 太阳符号', keywords: ['odot', '圆心', '眼睛'] },
  '°': { name: '度', keywords: ['degree', '角度', '温度'] },
  '℃': { name: '摄氏度', keywords: ['celsius', '温度', '摄氏度'] },
  '℉': { name: '华氏度', keywords: ['fahrenheit', '温度', '华氏度'] },
  '‰': { name: '千分号', keywords: ['per mille', '千分比'] },
  '‱': { name: '万分号', keywords: ['per ten thousand', '万分比'] },
  '⌘': { name: 'Command 键', keywords: ['command', 'mac', '按键', '科技'] },
  '⌥': { name: 'Option 键', keywords: ['option', 'alt', '按键'] },
  '⇧': { name: 'Shift 键', keywords: ['shift', '上档', '按键'] },
  '⏎': { name: '回车键', keywords: ['return', 'enter', '回车'] },
  '⌫': { name: '退格键', keywords: ['backspace', '删除', '退格'] },
  '⏯': { name: '播放/暂停', keywords: ['play pause', '播放', '暂停', '媒体'] },
  '⏭': { name: '下一首', keywords: ['next track', '下一首', '媒体'] },
  '⏮': { name: '上一首', keywords: ['previous track', '上一首', '媒体'] },
  '⏹': { name: '停止', keywords: ['stop', '停止', '媒体'] },
  '⏺': { name: '录制', keywords: ['record', '录制', '媒体'] },
}

export const EDITOR_QUICK_CHARS: readonly { char: string; label: string; title: string }[] = [
  { char: '█', label: '█', title: '实心全方块 (U+2588)' },
  { char: '◣', label: '◣', title: '左下直角三角形 (U+25E3)' },
  { char: '◥', label: '◥', title: '右上直角三角形 (U+25E5)' },
  { char: '◤', label: '◤', title: '左上直角三角形 (U+25E4)' },
  { char: '◢', label: '◢', title: '右下直角三角形 (U+25E2)' },
  { char: '●', label: '●', title: '实心圆 (U+25CF)' },
  { char: '★', label: '★', title: '实心五角星 (U+2605)' },
  { char: '━', label: '━', title: '粗水平线 (U+2501)' },
  { char: '\u3000', label: '全空', title: '全角空格 (U+3000)' },
]

function itemFromCodePoint(cp: number, fallbackPrefix = '符号'): SpecialCharItem {
  const char = String.fromCodePoint(cp)
  const meta = KNOWN_CHAR_META[char]
  const hex = `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`
  return makeItem(char, meta?.name || `${fallbackPrefix} ${hex}`, {
    keywords: meta?.keywords,
    tip: meta?.tip,
    badge: meta?.badge,
    isWhitespace: meta?.isWhitespace,
  })
}

function itemsFromRange(start: number, end: number, fallbackPrefix: string): SpecialCharItem[] {
  const list: SpecialCharItem[] = []
  for (let cp = start; cp <= end; cp += 1) {
    list.push(itemFromCodePoint(cp, fallbackPrefix))
  }
  return list
}

function itemsFromChars(chars: string[], fallbackPrefix = '符号'): SpecialCharItem[] {
  const seen = new Set<string>()
  const list: SpecialCharItem[] = []
  for (const ch of chars) {
    if (!ch || seen.has(ch)) continue
    seen.add(ch)
    const meta = KNOWN_CHAR_META[ch]
    const cpHex = formatCodePoints(ch)
    list.push(
      makeItem(ch, meta?.name || `${fallbackPrefix} ${cpHex}`, {
        keywords: meta?.keywords,
        tip: meta?.tip,
        badge: meta?.badge,
        isWhitespace: meta?.isWhitespace,
      })
    )
  }
  return list
}

const M7_COMMON_ITEMS: SpecialCharItem[] = itemsFromChars([
  '█', '▀', '▄', '▌', '▐', '░', '▒', '▓',
  '◣', '◥', '◤', '◢', '▲', '▼', '◀', '▶',
  '●', '○', '◎', '■', '□', '◆', '◇', '•',
  '━', '┃', '─', '│', '┏', '┓', '┗', '┛',
  '★', '☆', '✦', '✧', '✶', '❄', '♪', '♫',
  '♥', '♡', '←', '↑', '→', '↓', '↗', '↘',
  '\u3000', ' ', '\u2800', '\u2002', '\u2003', '\u2009',
], 'M7 常用')

const BLOCKS_ITEMS: SpecialCharItem[] = [
  ...itemsFromRange(0x2580, 0x259f, '方块元素'),
  ...itemsFromChars(['■', '□', '▪', '▫', '▬', '▭', '▮', '▯', '⬛', '⬜'], '方块'),
]

const GEOMETRIC_ITEMS: SpecialCharItem[] = [
  ...itemsFromRange(0x25a0, 0x25ff, '几何图形'),
  ...itemsFromChars([
    '⬟', '⬠', '⬡', '⬢', '⬣', '⬤', '⬥', '⬦', '⬧', '⬨', '⬩', '⬪', '⬫', '⬬', '⬭', '⬮', '⬯',
    '⯀', '⯁', '⯂', '⯃', '⯄', '⯅', '⯆', '⯇', '⯈', '⯊', '⯋', '⯐', '⯑',
  ], '扩展几何'),
]

const BOX_DRAWING_ITEMS: SpecialCharItem[] = itemsFromRange(0x2500, 0x257f, '制表符')

const WHITESPACE_ITEMS: SpecialCharItem[] = itemsFromChars([
  '\u3000', ' ', '\u2800', '\u2002', '\u2003', '\u2004', '\u2005', '\u2006',
  '\u2007', '\u2008', '\u2009', '\u200a', '\u00a0', '\u202f', '\u205f', '\u2000',
  '\u2001', '\u3164', '\u200b', '\u200c', '\u200d', '\u2060',
], '空白')

const STARS_DECOR_ITEMS: SpecialCharItem[] = itemsFromChars([
  '★', '☆', '✦', '✧', '✩', '✪', '✫', '✬', '✭', '✮', '✯', '✰',
  '✶', '✷', '✸', '✹', '✺', '✻', '✼', '✽', '✾', '✿', '❀', '❁',
  '❂', '❃', '❄', '❅', '❆', '❇', '❈', '❉', '❊', '❋', '※', '❖',
  '♪', '♫', '♩', '♬', '♭', '♮', '♯', '♥', '♡', '❤', '❥', '❦',
  '❧', '♠', '♤', '♣', '♧', '♦', '♢', '☀', '☁', '☂', '☃', '☄',
  '☽', '☾', '☼', '⚡', '✓', '✔', '✕', '✖', '✗', '✘', '⚠', '⚙',
  '☯', '☮', '☢', '☣', '⚔', '⚓', '♔', '♕', '♖', '♗', '♘', '♙',
  '♚', '♛', '♜', '♝', '♞', '♟', '♀', '♂', '⚧',
  '♈', '♉', '♊', '♋', '♌', '♍', '♎', '♏', '♐', '♑', '♒', '♓',
  '♠', '♡', '♢', '♣', '♤', '♥', '♦', '♧', '❂', '◈', '◉', '◎',
], '装饰符号')

const ARROWS_ITEMS: SpecialCharItem[] = [
  ...itemsFromRange(0x2190, 0x21ff, '箭头'),
  ...itemsFromChars([
    '➔', '➘', '➙', '➚', '➛', '➜', '➝', '➞', '➟', '➠', '➡', '➢', '➣', '➤', '➥', '➦', '➧', '➨',
    '➩', '➪', '➫', '➬', '➭', '➮', '➯', '➱', '➲', '➳', '➴', '➵', '➶', '➷', '➸', '➹', '➺', '➻',
    '➼', '➽', '➾', '«', '»', '‹', '›',
  ], '箭头'),
]

const MATH_TECH_ITEMS: SpecialCharItem[] = itemsFromChars([
  '±', '×', '÷', '≠', '≈', '≡', '≢', '≤', '≥', '≪', '≫', '∝', '∞', '∑', '∏', '∐',
  '√', '∛', '∜', '∫', '∬', '∭', '∮', '∂', '∇', '∆', '∈', '∉', '∋', '⊂', '⊃', '⊆',
  '⊇', '∪', '∩', '∅', '∀', '∃', '∄', '¬', '∧', '∨', '⊕', '⊗', '⊙', '⊥', '∥', '∠',
  '∟', '∴', '∵', '∶', '∷', '∼', '≅', '⋅', '∘', '∙', '°', '′', '″', '℃', '℉', '‰',
  '‱', 'Å', 'Ω', 'µ', '№', '™', '©', '®', '§', '¶', '†', '‡',
  '⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹', '⁺', '⁻', '⁼', '⁽', '⁾', 'ⁿ',
  '₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉', '₊', '₋', '₌', '₍', '₎',
  '½', '⅓', '⅔', '¼', '¾', '⅕', '⅖', '⅗', '⅘', '⅙', '⅚', '⅛', '⅜', '⅝', '⅞',
  '⌘', '⌥', '⇧', '⌃', '⏎', '⌫', '⌦', '⎋', '⇥', '⇪', '⏏', '⏯', '⏭', '⏮', '⏩', '⏪', '⏹', '⏺', '⏸', '⏱', '⏲', '⏰',
], '数学科技')

const BRACKETS_NUM_ITEMS: SpecialCharItem[] = [
  ...itemsFromChars([
    '⓪', '①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩',
    '⑪', '⑫', '⑬', '⑭', '⑮', '⑯', '⑰', '⑱', '⑲', '⑳',
    '❶', '❷', '❸', '❹', '❺', '❻', '❼', '❽', '❾', '❿',
    '⓵', '⓶', '⓷', '⓸', '⓹', '⓺', '⓻', '⓼', '⓽', '⓾',
    '⑴', '⑵', '⑶', '⑷', '⑸', '⑹', '⑺', '⑻', '⑼', '⑽',
    'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ', 'Ⅶ', 'Ⅷ', 'Ⅸ', 'Ⅹ', 'Ⅺ', 'Ⅻ',
    'ⅰ', 'ⅱ', 'ⅲ', 'ⅳ', 'ⅴ', 'ⅵ', 'ⅶ', 'ⅷ', 'ⅸ', 'ⅹ', 'ⅺ', 'ⅻ',
    '【', '】', '『', '』', '「', '」', '《', '》', '〈', '〉', '〔', '〕',
    '〖', '〗', '〘', '〙', '〚', '〛', '〝', '〞', '「', '」', '（', '）',
    '［', '］', '｛', '｝', '～', '…', '—', '－', '·', '•', '・', '‖', '｜', '＼', '／',
    '〝', '〞', '＂', '＇', '、', '。', '！', '？', '：', '；', '￥', '€', '£', '¥', '¢',
  ], '序号括号'),
]

const LETTERS_KANA_ITEMS: SpecialCharItem[] = [
  ...itemsFromChars([
    'Α', 'Β', 'Γ', 'Δ', 'Ε', 'Ζ', 'Η', 'Θ', 'Ι', 'Κ', 'Λ', 'Μ', 'Ν', 'Ξ', 'Ο', 'Π', 'Ρ', 'Σ', 'Τ', 'Υ', 'Φ', 'Χ', 'Ψ', 'Ω',
    'α', 'β', 'γ', 'δ', 'ε', 'ζ', 'η', 'θ', 'ι', 'κ', 'λ', 'μ', 'ν', 'ξ', 'ο', 'π', 'ρ', 'σ', 'ς', 'τ', 'υ', 'φ', 'χ', 'ψ', 'ω',
    'Ⓐ', 'Ⓑ', 'Ⓒ', 'Ⓓ', 'Ⓔ', 'Ⓕ', 'Ⓖ', 'Ⓗ', 'Ⓘ', 'Ⓙ', 'Ⓚ', 'Ⓛ', 'Ⓜ', 'Ⓝ', 'Ⓞ', 'Ⓟ', 'Ⓠ', 'Ⓡ', 'Ⓢ', 'Ⓣ', 'Ⓤ', 'Ⓥ', 'Ⓦ', 'Ⓧ', 'Ⓨ', 'Ⓩ',
  ], '字母'),
  ...itemsFromChars([
    'あ', 'い', 'う', 'え', 'お', 'か', 'き', 'く', 'け', 'こ', 'さ', 'し', 'す', 'せ', 'そ',
    'た', 'ち', 'つ', 'て', 'と', 'な', 'に', 'ぬ', 'ね', 'の', 'は', 'ひ', 'ふ', 'へ', 'ほ',
    'ま', 'み', 'む', 'め', 'も', 'や', 'ゆ', 'よ', 'ら', 'り', 'る', 'れ', 'ろ', 'わ', 'を', 'ん', 'ー', 'っ', 'ゃ', 'ゅ', 'ょ',
    'ア', 'イ', 'ウ', 'エ', 'オ', 'カ', 'キ', 'ク', 'ケ', 'コ', 'サ', 'シ', 'ス', 'セ', 'ソ',
    'タ', 'チ', 'ツ', 'テ', 'ト', 'ナ', 'ニ', 'ヌ', 'ネ', 'ノ', 'ハ', 'ヒ', 'フ', 'ヘ', 'ホ',
    'マ', 'ミ', 'ム', 'メ', 'モ', 'ヤ', 'ユ', 'ヨ', 'ラ', 'リ', 'ル', 'レ', 'ロ', 'ワ', 'ヲ', 'ン', 'ッ', 'ャ', 'ュ', 'ョ',
  ], '日文假名'),
]

const BRAILLE_ITEMS: SpecialCharItem[] = itemsFromRange(0x2800, 0x28ff, '盲文点阵')

const KAOMOJI_ITEMS: SpecialCharItem[] = [
  makeItem('(｡•̀ᴗ-)✧', '眨眼闪光', { keywords: ['kaomoji', '颜文字', '开心', '眨眼', '可爱'], isWide: true }),
  makeItem('(*╹▽╹*)', '开心微笑', { keywords: ['kaomoji', '颜文字', '开心', '微笑'], isWide: true }),
  makeItem('ヾ(≧▽≦*)o', '激动挥手', { keywords: ['kaomoji', '颜文字', '开心', '兴奋', '撒花'], isWide: true }),
  makeItem('(๑•̀ㅂ•́)و✧', '加油干杯', { keywords: ['kaomoji', '颜文字', '加油', '元气'], isWide: true }),
  makeItem('(・ω< )★', '俏皮眨眼星', { keywords: ['kaomoji', '颜文字', '眨眼', '星星', '卖萌'], isWide: true }),
  makeItem('(｡･ω･｡)ﾉ♡', '送爱心', { keywords: ['kaomoji', '颜文字', '爱心', '喜欢', '表白'], isWide: true }),
  makeItem('✧*｡٩(ˊᗜˋ*)و✧*｡', '欢呼撒花', { keywords: ['kaomoji', '颜文字', '欢呼', '庆祝', '撒花'], isWide: true }),
  makeItem('╰(*°▽°*)╯', '张开双臂开心', { keywords: ['kaomoji', '颜文字', '开心', '欢迎'], isWide: true }),
  makeItem('(o゜▽゜)o☆', '灵光一闪', { keywords: ['kaomoji', '颜文字', '星星', '开心'], isWide: true }),
  makeItem('(≧∇≦)ﾉ', '打招呼', { keywords: ['kaomoji', '颜文字', '你好', '开心'], isWide: true }),
  makeItem('♪(^∇^*)', '哼歌开心', { keywords: ['kaomoji', '颜文字', '音乐', '音符', '开心'], isWide: true }),
  makeItem('φ(゜▽゜*)♪', '听歌写字', { keywords: ['kaomoji', '颜文字', '音乐', '创作'], isWide: true }),
  makeItem('(￣▽￣)""', '微笑流汗', { keywords: ['kaomoji', '颜文字', '尴尬', '微笑'], isWide: true }),
  makeItem('(・_・;)', '冷汗无语', { keywords: ['kaomoji', '颜文字', '尴尬', '冷汗'], isWide: true }),
  makeItem('(°ー°〃)', '呆住', { keywords: ['kaomoji', '颜文字', '发呆', '惊讶'], isWide: true }),
  makeItem('∑(っ °Д °;)っ', '大吃一惊', { keywords: ['kaomoji', '颜文字', '震惊', '惊讶'], isWide: true }),
  makeItem('(ΩДΩ)', '瞳孔地震', { keywords: ['kaomoji', '颜文字', '震惊', '惊讶'], isWide: true }),
  makeItem('(°ロ°) !', '惊呆了', { keywords: ['kaomoji', '颜文字', '惊讶'], isWide: true }),
  makeItem('(つд⊂)', '捂脸哭', { keywords: ['kaomoji', '颜文字', '哭', '伤心', '害羞'], isWide: true }),
  makeItem('(Ｔ▽Ｔ)', '泪流满面', { keywords: ['kaomoji', '颜文字', '哭', '感动'], isWide: true }),
  makeItem('(；′⌒`)', '委屈', { keywords: ['kaomoji', '颜文字', '委屈', '难过'], isWide: true }),
  makeItem('QAQ', '哭哭 QAQ', { keywords: ['kaomoji', '颜文字', '哭', '委屈'], isWide: true }),
  makeItem('Orz', '佩服跪了', { keywords: ['kaomoji', '颜文字', '跪了', '大佬'], isWide: true }),
  makeItem('(╯°□°）╯︵ ┻━┻', '掀桌', { keywords: ['kaomoji', '颜文字', '掀桌', '生气'], isWide: true }),
  makeItem('┬─┬ノ( º _ ºノ)', '放回桌子', { keywords: ['kaomoji', '颜文字', '冷静', '桌子'], isWide: true }),
  makeItem('(ノ｀Д´)ノ', '生气举手', { keywords: ['kaomoji', '颜文字', '生气', '怒'], isWide: true }),
  makeItem('¯\\_(ツ)_/¯', '摊手无奈', { keywords: ['kaomoji', '颜文字', '摊手', '无奈'], isWide: true }),
  makeItem('( ´･ω･)', '淡定猫猫', { keywords: ['kaomoji', '颜文字', '猫', '淡定'], isWide: true }),
  makeItem('(=・ω・=)', 'B站猫猫颜', { keywords: ['kaomoji', '颜文字', '猫', 'bilibili', '2233'], isWide: true }),
  makeItem('(゜-゜)つロ 干杯~', 'B站干杯', { keywords: ['kaomoji', '颜文字', '干杯', 'bilibili'], isWide: true }),
  makeItem('ヽ(✿ﾟ▽ﾟ)ノ', '撒花', { keywords: ['kaomoji', '颜文字', '撒花', '开心'], isWide: true }),
  makeItem('(★ ω ★)', '星星眼', { keywords: ['kaomoji', '颜文字', '崇拜', '星星'], isWide: true }),
  makeItem('(っ´ω`c)', '抱紧卖萌', { keywords: ['kaomoji', '颜文字', '抱抱', '可爱'], isWide: true }),
  makeItem('(¦3[▓▓]', '钻被窝睡觉', { keywords: ['kaomoji', '颜文字', '睡觉', '晚安'], isWide: true }),
  makeItem('(－_－) zzZ', '打盹', { keywords: ['kaomoji', '颜文字', '睡觉', '困'], isWide: true }),
  makeItem('━┳━　━┳━', '盯着你看', { keywords: ['kaomoji', '颜文字', '凝视', '盯'], isWide: true }),
  makeItem('(눈_눈)', '嫌弃盯', { keywords: ['kaomoji', '颜文字', '嫌弃', '盯'], isWide: true }),
  makeItem('(*￣3￣)╭', '飞吻', { keywords: ['kaomoji', '颜文字', '亲亲', '飞吻'], isWide: true }),
  makeItem('(/≧▽≦)/', '举高高欢呼', { keywords: ['kaomoji', '颜文字', '欢呼', '开心'], isWide: true }),
  makeItem('(づ￣ 3￣)づ', '扑过去抱抱', { keywords: ['kaomoji', '颜文字', '抱抱', '亲亲'], isWide: true }),
]

const STATIC_CATEGORY_MAP: Partial<Record<SpecialCharCategoryId, SpecialCharItem[]>> = {
  'm7-common': M7_COMMON_ITEMS,
  'blocks': BLOCKS_ITEMS,
  'geometric': GEOMETRIC_ITEMS,
  'box-drawing': BOX_DRAWING_ITEMS,
  'whitespace': WHITESPACE_ITEMS,
  'stars-decor': STARS_DECOR_ITEMS,
  'arrows': ARROWS_ITEMS,
  'math-tech': MATH_TECH_ITEMS,
  'brackets-num': BRACKETS_NUM_ITEMS,
  'letters-kana': LETTERS_KANA_ITEMS,
  'braille': BRAILLE_ITEMS,
  'kaomoji': KAOMOJI_ITEMS,
}

export function getStaticCategoryItems(id: SpecialCharCategoryId): SpecialCharItem[] {
  return STATIC_CATEGORY_MAP[id] ?? []
}

// 预构建静态去重索引供极速搜索
let cachedAllStaticItems: SpecialCharItem[] | null = null
export function getAllStaticSearchableItems(): SpecialCharItem[] {
  if (cachedAllStaticItems) return cachedAllStaticItems
  const seen = new Set<string>()
  const result: SpecialCharItem[] = []
  const order: SpecialCharCategoryId[] = [
    'm7-common',
    'whitespace',
    'blocks',
    'geometric',
    'box-drawing',
    'stars-decor',
    'arrows',
    'math-tech',
    'brackets-num',
    'letters-kana',
    'kaomoji',
    'braille',
  ]
  for (const catId of order) {
    for (const item of getStaticCategoryItems(catId)) {
      if (seen.has(item.char)) continue
      seen.add(item.char)
      result.push(item)
    }
  }
  cachedAllStaticItems = result
  return result
}

// 懒加载 unicode-name（官方 Unicode 18.0.0 字符名称库）
let unicodeNameModulePromise: Promise<UnicodeNameModule> | null = null
let cachedUnicodeNameModule: UnicodeNameModule | null = null

export async function loadUnicodeNameModule(): Promise<UnicodeNameModule> {
  if (cachedUnicodeNameModule) return cachedUnicodeNameModule
  if (!unicodeNameModulePromise) {
    unicodeNameModulePromise = import('unicode-name').then((mod) => {
      cachedUnicodeNameModule = mod
      return mod
    })
  }
  return unicodeNameModulePromise
}

export function lookupUnicodeNameSync(char: string): string | undefined {
  if (!cachedUnicodeNameModule) return undefined
  return cachedUnicodeNameModule.unicodeName(char)
}

const unicodeBlockCache = new Map<string, SpecialCharItem[]>()

export async function loadUnicodeBlockItems(blockId: string): Promise<SpecialCharItem[]> {
  const cached = unicodeBlockCache.get(blockId)
  if (cached) return cached

  const block = UNICODE_BLOCKS.find((b) => b.id === blockId)
  if (!block) return []

  const mod = await loadUnicodeNameModule()
  const items: SpecialCharItem[] = []
  for (let cp = block.start; cp <= block.end; cp += 1) {
    const type = mod.unicodeType(cp)
    if (type !== 'Graphic' && type !== 'Format') continue
    const char = String.fromCodePoint(cp)
    const officialName = mod.unicodeName(cp)
    const meta = KNOWN_CHAR_META[char]
    const hex = `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`
    items.push(
      makeItem(char, meta?.name || officialName || `${block.nameZh} ${hex}`, {
        unicodeName: officialName,
        keywords: meta?.keywords,
        tip: meta?.tip,
        badge: meta?.badge || (type === 'Format' ? 'FMT' : undefined),
        isWhitespace: meta?.isWhitespace || type === 'Format',
      })
    )
  }

  unicodeBlockCache.set(blockId, items)
  return items
}

// 懒加载 emojibase-data/zh（官方 CLDR 中文 Emoji 数据集）
let emojiDatasetPromise: Promise<EmojiDataset> | null = null
let cachedEmojiDataset: EmojiDataset | null = null

export async function loadEmojiDataset(): Promise<EmojiDataset> {
  if (cachedEmojiDataset) return cachedEmojiDataset
  if (!emojiDatasetPromise) {
    emojiDatasetPromise = Promise.all([
      import('emojibase-data/zh/compact.json'),
      import('emojibase-data/zh/messages.json'),
    ]).then(([compactMod, messagesMod]) => {
      const compactList = compactMod.default as Array<{
        unicode: string
        label: string
        hexcode: string
        group?: number
        tags?: string[]
        emoticon?: string | string[]
        skins?: Array<{ unicode: string; label: string }>
      }>
      const messages = messagesMod.default as {
        groups: Array<{ key: string; message: string; order: number }>
      }

      const groups: EmojiGroupMeta[] = messages.groups
        .filter((g) => g.key !== 'component')
        .map((g) => ({
          order: g.order,
          key: g.key,
          label: g.message,
        }))

      const items: SpecialCharItem[] = []
      for (const entry of compactList) {
        if (typeof entry.group !== 'number' || entry.group === 2) continue
        if (!entry.unicode) continue
        const emoticons = Array.isArray(entry.emoticon)
          ? entry.emoticon
          : entry.emoticon
            ? [entry.emoticon]
            : []
        const keywords = [
          ...(entry.tags ?? []),
          ...emoticons,
          entry.hexcode.toLowerCase(),
        ]
        items.push({
          char: entry.unicode,
          name: entry.label || entry.hexcode,
          codePoint: formatCodePoints(entry.unicode),
          utf16Length: entry.unicode.length,
          keywords,
          emojiGroup: entry.group,
          skins: entry.skins?.map((s) => ({
            char: s.unicode,
            name: s.label,
          })),
        })
      }

      cachedEmojiDataset = { items, groups }
      return cachedEmojiDataset
    })
  }
  return emojiDatasetPromise
}

export function getCachedEmojiDataset(): EmojiDataset | null {
  return cachedEmojiDataset
}

// 解析直接码点或范围查询：支持 U+2588 / 2588 / 0x2588 / \u2588 / 2580..259F / U+2600-U+2620
const SINGLE_CP_REGEX = /^(?:u\+|0x|\\u)?([0-9a-f]{4,6})$/i
const RANGE_CP_REGEX = /^(?:u\+|0x|\\u)?([0-9a-f]{2,6})\s*(?:\.\.|-|~|to)\s*(?:u\+|0x|\\u)?([0-9a-f]{2,6})$/i

export function resolveCodePointQuery(
  rawQuery: string,
  unicodeMod: UnicodeNameModule | null
): { items: SpecialCharItem[]; isRange: boolean; truncated: boolean } | null {
  const q = rawQuery.trim()
  if (!q) return null

  const rangeMatch = q.match(RANGE_CP_REGEX)
  if (rangeMatch) {
    const a = parseInt(rangeMatch[1], 16)
    const b = parseInt(rangeMatch[2], 16)
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null
    const start = Math.max(0x20, Math.min(a, b))
    const end = Math.min(0x10ffff, Math.max(a, b))
    if (start > end) return null

    const items: SpecialCharItem[] = []
    let truncated = false
    for (let cp = start; cp <= end; cp += 1) {
      if (cp >= 0xd800 && cp <= 0xdfff) continue
      if (unicodeMod) {
        const t = unicodeMod.unicodeType(cp)
        if (t !== 'Graphic' && t !== 'Format') continue
      }
      if (items.length >= MAX_CUSTOM_RANGE_CHARS) {
        truncated = true
        break
      }
      const char = String.fromCodePoint(cp)
      const meta = KNOWN_CHAR_META[char]
      const officialName = unicodeMod?.unicodeName(cp)
      const hex = `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`
      items.push(
        makeItem(char, meta?.name || officialName || hex, {
          unicodeName: officialName,
          keywords: meta?.keywords,
          tip: meta?.tip,
          badge: meta?.badge,
          isWhitespace: meta?.isWhitespace,
        })
      )
    }
    return { items, isRange: true, truncated }
  }

  const singleMatch = q.match(SINGLE_CP_REGEX)
  if (singleMatch) {
    const cp = parseInt(singleMatch[1], 16)
    if (!Number.isFinite(cp) || cp < 0x20 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
      return null
    }
    const char = String.fromCodePoint(cp)
    const meta = KNOWN_CHAR_META[char]
    const officialName = unicodeMod?.unicodeName(cp)
    const hex = `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`
    return {
      items: [
        makeItem(char, meta?.name || officialName || hex, {
          unicodeName: officialName,
          keywords: meta?.keywords,
          tip: meta?.tip,
          badge: meta?.badge,
          isWhitespace: meta?.isWhitespace,
        }),
      ],
      isRange: false,
      truncated: false,
    }
  }

  return null
}

// 仅索引高频符号区块的官方英文名称，用于英文关键词跨区块搜索
const SEARCHABLE_UNICODE_BLOCK_IDS = [
  'block-elements',
  'geometric-shapes',
  'box-drawing',
  'misc-symbols',
  'dingbats',
  'arrows',
  'math-operators',
  'misc-technical',
  'enclosed-alphanumerics',
  'general-punctuation',
  'superscripts-subscripts',
  'currency-symbols',
  'letterlike-symbols',
  'number-forms',
  'misc-symbols-arrows',
  'cjk-symbols',
]

let unicodeSearchIndexPromise: Promise<SpecialCharItem[]> | null = null
let cachedUnicodeSearchIndex: SpecialCharItem[] | null = null

export async function loadUnicodeSearchIndex(): Promise<SpecialCharItem[]> {
  if (cachedUnicodeSearchIndex) return cachedUnicodeSearchIndex
  if (!unicodeSearchIndexPromise) {
    unicodeSearchIndexPromise = Promise.all(
      SEARCHABLE_UNICODE_BLOCK_IDS.map((id) => loadUnicodeBlockItems(id))
    ).then((chunks) => {
      const seen = new Set<string>()
      const merged: SpecialCharItem[] = []
      for (const chunk of chunks) {
        for (const item of chunk) {
          if (seen.has(item.char)) continue
          seen.add(item.char)
          merged.push(item)
        }
      }
      cachedUnicodeSearchIndex = merged
      return merged
    })
  }
  return unicodeSearchIndexPromise
}

export function searchSpecialChars(
  query: string,
  options: {
    favorites: SpecialCharItem[]
    emojiItems: SpecialCharItem[]
    unicodeItems: SpecialCharItem[]
    unicodeMod: UnicodeNameModule | null
    limit?: number
  }
): {
  codePointItems: SpecialCharItem[]
  codePointTruncated: boolean
  items: SpecialCharItem[]
} {
  const trimmed = query.trim()
  if (!trimmed) {
    return { codePointItems: [], codePointTruncated: false, items: [] }
  }

  const cpResolved = resolveCodePointQuery(trimmed, options.unicodeMod)
  const codePointItems = cpResolved?.items ?? []
  const codePointTruncated = cpResolved?.truncated ?? false

  const lower = trimmed.toLowerCase()
  const tokens = lower.split(/\s+/).filter(Boolean)
  const seen = new Set<string>(codePointItems.map((i) => i.char))
  const exactMatches: SpecialCharItem[] = []
  const scoredMatches: Array<{ item: SpecialCharItem; score: number }> = []

  // 如果用户直接输入/粘贴了 1~2 个非 ASCII 符号，先确保它自身能被反查出来
  const graphemeChars = Array.from(trimmed)
  if (graphemeChars.length === 1 && !/^[a-z0-9]$/i.test(trimmed) && !seen.has(trimmed)) {
    const meta = KNOWN_CHAR_META[trimmed]
    const officialName = options.unicodeMod?.unicodeName(trimmed)
    const directItem = makeItem(trimmed, meta?.name || officialName || formatCodePoints(trimmed), {
      unicodeName: officialName,
      keywords: meta?.keywords,
      tip: meta?.tip,
      badge: meta?.badge,
      isWhitespace: meta?.isWhitespace,
    })
    seen.add(trimmed)
    exactMatches.push(directItem)
  }

  const pools: Array<{ items: SpecialCharItem[]; bonus: number }> = [
    { items: options.favorites, bonus: 30 },
    { items: getAllStaticSearchableItems(), bonus: 20 },
    { items: options.unicodeItems, bonus: 5 },
    { items: options.emojiItems, bonus: 10 },
  ]

  for (const pool of pools) {
    for (const item of pool.items) {
      if (seen.has(item.char)) continue
      const haystackName = item.name.toLowerCase()
      const haystackUnicode = (item.unicodeName || '').toLowerCase()
      const haystackCode = item.codePoint.toLowerCase()
      const haystackKeywords = (item.keywords || []).join(' ').toLowerCase()
      const haystackTip = (item.tip || '').toLowerCase()

      if (item.char === trimmed) {
        seen.add(item.char)
        exactMatches.push(item)
        continue
      }

      let score = 0
      let allMatched = true
      for (const token of tokens) {
        if (haystackName === token) {
          score += 100
        } else if (haystackName.startsWith(token)) {
          score += 65
        } else if (haystackName.includes(token)) {
          score += 45
        } else if (haystackKeywords.includes(token)) {
          score += 38
        } else if (haystackUnicode.includes(token)) {
          score += 28
        } else if (haystackCode.includes(token)) {
          score += 24
        } else if (haystackTip.includes(token)) {
          score += 14
        } else {
          allMatched = false
          break
        }
      }

      if (allMatched && score > 0) {
        seen.add(item.char)
        scoredMatches.push({ item, score: score + pool.bonus })
      }
    }
  }

  scoredMatches.sort((a, b) => b.score - a.score)
  const limit = options.limit ?? 300
  const merged = [...exactMatches, ...scoredMatches.slice(0, limit).map((m) => m.item)]
  return {
    codePointItems,
    codePointTruncated,
    items: merged,
  }
}

export function buildSpecialCharItemFromRaw(
  rawChar: string,
  customName?: string,
  isCustom = false
): SpecialCharItem {
  const meta = KNOWN_CHAR_META[rawChar]
  const officialName = lookupUnicodeNameSync(rawChar)
  const displayName = customName?.trim() || meta?.name || officialName || formatCodePoints(rawChar) || '自定义符号'
  const cpCount = Array.from(rawChar).length
  return makeItem(rawChar, displayName, {
    unicodeName: officialName,
    keywords: meta?.keywords,
    tip: meta?.tip,
    badge: meta?.badge,
    isWhitespace: meta?.isWhitespace,
    isWide: cpCount > 2 || rawChar.length > 3,
    isCustom,
  })
}

// 测量指定字体下的字符宽度（em 比例）
let measureCanvas: HTMLCanvasElement | null = null
let measureCtx: CanvasRenderingContext2D | null = null

export function measureGlyphEmWidth(char: string, fontFamily: string): number | null {
  if (typeof document === 'undefined' || !char) return null
  if (!measureCanvas) {
    measureCanvas = document.createElement('canvas')
    measureCanvas.width = 4
    measureCanvas.height = 4
    measureCtx = measureCanvas.getContext('2d')
  }
  if (!measureCtx) return null
  const sampleSize = 100
  const cssFont = fontFamily === 'system'
    ? 'system-ui, "Segoe UI", "Microsoft YaHei", sans-serif'
    : formatFontFamilyForCanvas(fontFamily)
  measureCtx.font = `${sampleSize}px ${cssFont}`
  const width = measureCtx.measureText(char).width
  if (!Number.isFinite(width)) return null
  return width / sampleSize
}

export async function copySpecialCharToClipboard(text: string): Promise<boolean> {
  if (!text) return false
  if (isTauriRuntime()) {
    try {
      await tauriWriteText(text)
      return true
    } catch {
      // 回退到 Web Clipboard API
    }
  }
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // 回退到 textarea execCommand
    }
  }
  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.style.position = 'fixed'
    textarea.style.left = '-9999px'
    textarea.style.top = '-9999px'
    document.body.appendChild(textarea)
    textarea.focus()
    textarea.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(textarea)
    return ok
  } catch {
    return false
  }
}

// 本地持久化：最近使用 / 收藏自定义 / 面板偏好
interface PersistedCharEntry {
  char: string
  name?: string
  isCustom?: boolean
}

export function loadRecentSpecialChars(): SpecialCharItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_RECENT_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const result: SpecialCharItem[] = []
    const seen = new Set<string>()
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue
      const rec = entry as PersistedCharEntry
      if (typeof rec.char !== 'string' || !rec.char || seen.has(rec.char)) continue
      seen.add(rec.char)
      result.push(buildSpecialCharItemFromRaw(rec.char, rec.name, Boolean(rec.isCustom)))
      if (result.length >= MAX_RECENT_ITEMS) break
    }
    return result
  } catch {
    return []
  }
}

export function saveRecentSpecialChars(items: SpecialCharItem[]) {
  try {
    const compact: PersistedCharEntry[] = items.slice(0, MAX_RECENT_ITEMS).map((item) => ({
      char: item.char,
      name: item.name,
      isCustom: item.isCustom || undefined,
    }))
    localStorage.setItem(STORAGE_RECENT_KEY, JSON.stringify(compact))
  } catch {
    // 忽略存储配额错误
  }
}

const DEFAULT_FAVORITE_CHARS = ['█', '◣', '◥', '◤', '◢', '●', '★', '✦', '━', '♪', '\u3000', '\u2800']

export function loadFavoriteSpecialChars(): SpecialCharItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_FAVORITES_KEY)
    if (raw === null) {
      return DEFAULT_FAVORITE_CHARS.map((ch) => buildSpecialCharItemFromRaw(ch))
    }
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const result: SpecialCharItem[] = []
    const seen = new Set<string>()
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue
      const rec = entry as PersistedCharEntry
      if (typeof rec.char !== 'string' || !rec.char || seen.has(rec.char)) continue
      seen.add(rec.char)
      result.push(buildSpecialCharItemFromRaw(rec.char, rec.name, Boolean(rec.isCustom)))
    }
    return result
  } catch {
    return DEFAULT_FAVORITE_CHARS.map((ch) => buildSpecialCharItemFromRaw(ch))
  }
}

export function saveFavoriteSpecialChars(items: SpecialCharItem[]) {
  try {
    const compact: PersistedCharEntry[] = items.map((item) => ({
      char: item.char,
      name: item.name,
      isCustom: item.isCustom || undefined,
    }))
    localStorage.setItem(STORAGE_FAVORITES_KEY, JSON.stringify(compact))
  } catch {
    // 忽略存储配额错误
  }
}

export function loadSpecialCharPreferences(): SpecialCharPreferences {
  const defaults: SpecialCharPreferences = {
    previewFont: 'auto',
    insertMode: 'insert',
    skinToneIndex: 0,
    panelX: null,
    panelY: null,
  }
  try {
    const raw = localStorage.getItem(STORAGE_PREFS_KEY)
    if (!raw) return defaults
    const parsed = JSON.parse(raw) as Partial<SpecialCharPreferences>
    return {
      previewFont: typeof parsed.previewFont === 'string' && parsed.previewFont ? parsed.previewFont : 'auto',
      insertMode: parsed.insertMode === 'copy' ? 'copy' : 'insert',
      skinToneIndex: typeof parsed.skinToneIndex === 'number' && parsed.skinToneIndex >= 0 && parsed.skinToneIndex <= 5
        ? Math.trunc(parsed.skinToneIndex)
        : 0,
      panelX: typeof parsed.panelX === 'number' && Number.isFinite(parsed.panelX) ? parsed.panelX : null,
      panelY: typeof parsed.panelY === 'number' && Number.isFinite(parsed.panelY) ? parsed.panelY : null,
    }
  } catch {
    return defaults
  }
}

export function saveSpecialCharPreferences(prefs: SpecialCharPreferences) {
  try {
    localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // ignore
  }
}
