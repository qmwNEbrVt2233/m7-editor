<template>
  <div v-if="!store.screenRecordingMode" class="controls no-select">
    <div class="logo-container" @mouseenter="showShortcutsNow" @mouseleave="hideShortcutsWithDelay">
      <a
        role="button"
        tabindex="0"
        title="关于与使用文档"
        @click="help.show('about')"
        @keydown.enter.prevent="help.show('about')"
        @keydown.space.prevent="help.show('about')"
      ><img src="/favicon.svg" width="35" height="35" alt="logo"></a>
    </div>
    <div v-show="showShortcuts" class="shortcuts-tooltip have-scrollbar" @mouseenter="showShortcutsNow" @mouseleave="hideShortcutsWithDelay">
      <div class="shortcuts-content">
          <h3>快捷键</h3>
          
          <div class="shortcuts-section">
            <h4>工程与页面</h4>
            <table class="shortcuts-table">
              <tbody>
                <tr><td>H（短按）</td><td>打开 / 关闭当前上下文帮助</td></tr>
                <tr><td>H（按住）</td><td>临时隐藏选中弹幕；松开恢复</td></tr>
                <tr><td>Shift + H（按住）</td><td>仅显示选中弹幕；松开恢复</td></tr>
                <tr><td>Space</td><td>播放 / 暂停</td></tr>
                <tr><td>`</td><td>开启 / 关闭 工程管理</td></tr>
                <tr><td>'</td><td>打开 / 关闭 弹幕模板</td></tr>
                <tr><td>Ctrl + '</td><td>打开 / 关闭 字符字 / 字符画生成器</td></tr>
                <tr><td>Ctrl + /</td><td>打开 / 关闭 特殊字符输入面板（输入框内可用）</td></tr>
                <tr><td>Ctrl + Shift + H</td><td>打开 / 关闭 历史快照面板</td></tr>
                <tr><td>Ctrl + F</td><td>打开 / 聚焦 弹幕大纲与搜索抽屉</td></tr>
                <tr><td>Ctrl + S</td><td>{{ store.projectMode === 'folder' ? (nativeRuntime ? '保存文件夹工程' : '保存本地工程') : '导出工程 JSON' }}</td></tr>
                <tr v-if="nativeRuntime && store.projectMode === 'folder'"><td>Ctrl + Alt + S</td><td>保存并备份文件夹工程</td></tr>
                <tr v-if="store.projectMode === 'single'"><td>Ctrl + D</td><td>保存工程到本地缓存</td></tr>
                <tr v-if="store.projectMode === 'single'"><td>Ctrl + Delete</td><td>清空本地缓存工程</td></tr>
                <tr><td>Ctrl + Shift + Delete</td><td>清空所有缓存</td></tr>
                <tr><td>Shift + Tab</td><td>手动刷新渲染缓存</td></tr>
                <tr><td>Ctrl + Alt + Space</td><td>开启录屏模式</td></tr>
                <tr><td>Escape</td><td>关闭录屏模式</td></tr>
                <tr><td>Ctrl + Shift + R</td><td>刷新界面</td></tr>
              </tbody>
            </table>
          </div>

          <div class="shortcuts-section">
            <h4>弹幕编辑</h4>
            <table class="shortcuts-table">
              <tbody>
                <tr><td>;</td><td>在当前播放头创建一条新弹幕</td></tr>
                <tr><td>Delete</td><td>删除当前选中的弹幕</td></tr>
                <tr><td>Ctrl + C</td><td>复制选中的弹幕</td></tr>
                <tr><td>Ctrl + Alt + C</td><td>复制当前帧的弹幕，保留当前状态</td></tr>
                <tr><td>Ctrl + V</td><td>粘贴弹幕</td></tr>
                <tr><td>Ctrl + A</td><td>全选弹幕</td></tr>
                <tr><td>Ctrl + R</td><td>反选弹幕</td></tr>
                <tr><td>Ctrl + Backspace</td><td>清空选择状态</td></tr>
                <tr><td>Ctrl + G</td><td>将选中弹幕创建逻辑编组（需 ≥ 2 条）</td></tr>
                <tr><td>Ctrl + Shift + G</td><td>取消选中弹幕的逻辑编组</td></tr>
                <tr><td>Ctrl + Z</td><td>撤销</td></tr>
                <tr><td>Ctrl + Y</td><td>重做</td></tr>
                <tr><td>[</td><td>将播放头移动到弹幕的开始位置</td></tr>
                <tr><td>]</td><td>将播放头移动到弹幕的结束位置</td></tr>
                <tr><td>Shift + Enter</td><td>编辑文本字段时换行</td></tr>
                <tr><td>Enter</td><td>将弹幕数据写入</td></tr>
                <tr><td>0</td><td>切换SEB应用范围</td></tr>
                <tr><td>1</td><td>拾取定位工具</td></tr>
                <tr><td>2</td><td>垂直居中工具</td></tr>
                <tr><td>3</td><td>水平居中工具</td></tr>
                <tr><td>4</td><td>水平镜像工具</td></tr>
                <tr><td>5</td><td>垂直镜像工具</td></tr>
                <tr><td>6</td><td>互换结束与起始坐标工具</td></tr>
                <tr><td>7</td><td>z轴旋转计算工具</td></tr>
                <tr><td>8</td><td>行分隔工具</td></tr>
                <tr><td>9</td><td>字分隔工具</td></tr>
                <tr><td>\</td><td>时间分割工具</td></tr>
                <tr><td>/</td><td>展开高级工具面板</td></tr>
                <tr><td>Tab / ↑↓（命令框内）</td><td>命令自动补全 / 浏览历史命令</td></tr>
                <tr><td>Ctrl + ArrowDown</td><td>将起始坐标应用至结束坐标</td></tr>
                <tr><td>Ctrl + ArrowUp</td><td>将结束坐标应用至起始坐标</td></tr>
              </tbody>
            </table>
          </div>

          <div class="shortcuts-section">
            <h4>时间轴与播放头</h4>
            <table class="shortcuts-table">
              <tbody>
                <tr><td>Ctrl + Drag / Click</td><td>多选弹幕</td></tr>
                <tr><td>Alt + Click</td><td>点击已编组弹幕时仅选中单条成员</td></tr>
                <tr><td>ArrowLeft</td><td>按步长向左移动播放头</td></tr>
                <tr><td>ArrowRight</td><td>按步长向右移动播放头</td></tr>
                <tr><td>ArrowUp</td><td>向上移动视图，若有选中的弹幕则将其layer-1</td></tr>
                <tr><td>ArrowDown</td><td>向下移动视图，若有选中的弹幕则将其layer+1</td></tr>
                <tr><td>Ctrl + ArrowLeft</td><td>向左平移时间轴一半视图</td></tr>
                <tr><td>Ctrl + ArrowRight</td><td>向右平移时间轴一半视图</td></tr>
                <tr><td>Ctrl + Alt + ArrowLeft</td><td>向左平移时间轴 30 秒</td></tr>
                <tr><td>Ctrl + Alt + ArrowRight</td><td>向右平移时间轴 30 秒</td></tr>
                <tr><td>Ctrl + - / Alt + 滚轮</td><td>缩小时间轴视图</td></tr>
                <tr><td>Ctrl + = / Alt + 滚轮</td><td>放大时间轴视图</td></tr>
                <tr><td>I</td><td>切换选中弹幕时是否高亮弹幕块背景</td></tr>
                <tr><td>O</td><td>切换时间轴轨道透明度</td></tr>
                <tr><td>P</td><td>按下时隐藏轨道</td></tr>
              </tbody>
            </table>
          </div>

          <div class="shortcuts-section">
            <h4>高级创建工具</h4>
            <table class="shortcuts-table">
              <tbody>
                <tr><td>Ctrl + ;</td><td>唤出高级创建工具</td></tr>
                <tr><td>Delete</td><td>删除当前选中的预设</td></tr>
                <tr><td>0</td><td>高级创建工具创建</td></tr>
                <tr><td>1</td><td>高级创建工具面板写入</td></tr>
                <tr><td>2</td><td>解析剪贴板中的弹幕并对应到高级创建工具面板起始参数</td></tr>
                <tr><td>3</td><td>解析剪贴板中的弹幕并对应到高级创建工具面板结束参数</td></tr>
                <tr><td>4</td><td>交换高级创建工具面板起始&结束参数</td></tr>
                <tr><td>5</td><td>切换是否在创建后自动关闭面板</td></tr>
                <tr><td>6</td><td>清空预设列表</td></tr>
                <tr><td>7</td><td>切换高级创建工具面板写入模式</td></tr>
                <tr><td>8</td><td>切换是否使用表达式</td></tr>
                <tr><td>9</td><td>重置高级创建工具面板</td></tr>
              </tbody>
            </table>
          </div>

          <div class="shortcuts-section">
            <h4>弹幕模板管理器</h4>
            <table class="shortcuts-table">
              <tbody>
                <tr><td>'</td><td>打开 / 关闭弹幕模板管理器</td></tr>
                <tr><td>C</td><td>从选中弹幕创建模板</td></tr>
                <tr><td>R</td><td>刷新模板列表</td></tr>
                <tr><td>Delete</td><td>删除选中的模板</td></tr>
                <tr><td>Enter</td><td>插入选中的模板</td></tr>
                <tr><td>S</td><td>保存当前模板</td></tr>
                <tr><td>Escape</td><td>关闭模板管理器</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

    <button @click="toggle" class="btn">
      <svg  v-if="store.playing" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" width="100" height="100" viewBox="0 -8 100 100" xml:space="preserve" style="width: 13px; height: 13px;">
        <g transform="matrix(0.11 0 0 0.77 29.84 50)" id="obj-6"  >
          <rect style="stroke: rgb(255,255,255); stroke-opacity: 0; stroke-width: 0; stroke-dasharray: none; stroke-linecap: butt; stroke-dashoffset: 0; stroke-linejoin: miter; stroke-miterlimit: 4; fill: rgb(255,255,255); fill-rule: nonzero; opacity: 1;" vector-effect="non-scaling-stroke"  x="-99" y="-59" rx="0" ry="0" width="198" height="118" />
        </g>
        <g transform="matrix(0.11 0 0 0.77 70.09 49.79)" id="obj-8"  >
          <rect style="stroke: rgb(255,255,255); stroke-opacity: 0; stroke-width: 0; stroke-dasharray: none; stroke-linecap: butt; stroke-dashoffset: 0; stroke-linejoin: miter; stroke-miterlimit: 4; fill: rgb(255,255,255); fill-rule: nonzero; opacity: 1;" vector-effect="non-scaling-stroke"  x="-99" y="-59" rx="0" ry="0" width="198" height="118" />
        </g>
      </svg>

      <svg v-if="!store.playing" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" width="100" height="100" viewBox="-7 -5 100 100" xml:space="preserve" style="width: 13px; height: 13px;">
        <g transform="matrix(0 0.58 -0.62 0 50.58 49.91)" id="obj-5"  >
          <path style="stroke: rgb(255,255,255); stroke-opacity: 0; stroke-width: 0; stroke-dasharray: none; stroke-linecap: butt; stroke-dashoffset: 0; stroke-linejoin: round; stroke-miterlimit: 4; fill: rgb(255,255,255); fill-rule: nonzero; opacity: 1;" vector-effect="non-scaling-stroke"  transform=" translate(-100, -90)" d="M 100 10 L 185 170 L 15 170 L 100 10 Z" stroke-linecap="round" />
        </g>
      </svg>

    </button>

    <select v-model="activeMenu" class="menu-select">
      <option value="file">文件</option>
      <option value="config">配置</option>
      <option value="player">播放器</option>
      <option value="preprocess">预处理</option>
      <option value="assistant">辅助</option>
    </select>

    <div v-if="activeMenu === 'file'" class="menu-panel">
      <button @click="importMedia" class="btn">导入媒体</button>
      <button class="btn" @click="emit('exportVideo')">导出视频</button>
      <button @click="saveProject" class="btn">{{ store.projectMode === 'folder' ? '保存工程' : '导出工程' }}</button>
      <button v-if="nativeRuntime && store.projectMode === 'folder'" @click="backupProject" class="btn">保存并备份</button>
      <button v-if="!nativeRuntime && store.projectMode === 'folder'" @click="exportManagedProject" class="btn">导出工程</button>
      <button v-if="store.projectMode === 'single'" @click="importProject" class="btn">导入工程</button>
      <button @click="exportXml" class="btn">导出XML</button>
      <button v-if="store.projectMode === 'single'" @click="importXml" class="btn">导入XML</button>
      <button v-if="store.projectMode === 'single'" @click="saveCache" class="btn">保存缓存</button>
      <button v-if="store.projectMode === 'single'" @click="loadCache" class="btn">加载缓存</button>
      <button v-if="store.projectMode === 'single'" @click="clearCache" class="btn btn-danger">清空缓存工程</button>
      <span v-if="store.projectMode === 'folder'" class="status-text">当前：{{ store.activeFolderProjectConfig?.name }}</span>
    </div>

    <div v-if="activeMenu === 'config'" class="menu-panel">
      <div class="config-group">
        <span>播放头移动步长:</span>
        <input
          type="text"
          v-model="playheadStepInput"
          @change="onPlayheadStepChange"
          placeholder="如 33 或 /60"
          class="dark-input"
          title="输入毫秒数(如33)或帧率(如/60表示60fps)"
        />
      </div>
      
      <div class="divider"></div>

      <div class="config-group">
        <span>新建弹幕生存时间:</span>
        <input
          type="text"
          v-model="danmakuDurationInput"
          @change="onDanmakuDurationChange"
          placeholder="如 1000 或 *2"
          class="dark-input"
          title="输入毫秒数(如1000)或倍数(如*2表示2倍moveDuration)"
        />
        <span class="status-text">当前: {{ store.danmakuDuration.value }}{{ store.danmakuDuration.mode === 'multiplier' ? '倍' : 'ms' }}</span>
      </div>

      <div class="divider"></div>

      <div class="config-group">
        <span>Layer:</span>
        <input
          type="number"
          v-model="maxLayersInput"
          @change="onMaxLayersChange"
          min="1"
          max="10000"
          class="dark-input"
        />
      </div>

      <div class="divider"></div>

      <div class="config-group">
        <span>自动保存:</span>
        <select
          v-model="autoSaveIntervalInput"
          class="menu-select auto-save-select"
          aria-label="自动保存间隔"
          title="仅在存在未保存更改时定期写入崩溃恢复快照，显式保存后自动清除"
          @change="onAutoSaveIntervalChange"
        >
          <option value="off">关闭</option>
          <option value="30">30 秒</option>
          <option value="60">60 秒</option>
          <option value="180">180 秒</option>
        </select>
        <span class="status-text auto-save-status">{{ autoSaveStatusLabel }}</span>
      </div>
    </div>

    <div v-if="activeMenu === 'player'" class="menu-panel">
      <div class="config-group">
        <span>宽:</span>
        <input
          type="number"
          v-model="screenWidthInput"
          @change="onScreenSizeChange"
          min="10"
          max="16384"
          class="dark-input"
        />
      </div>

      <div class="config-group">
        <span>高:</span>
        <input
          type="number"
          v-model="screenHeightInput"
          @change="onScreenSizeChange"
          min="10"
          max="16384"
          class="dark-input"
        />
      </div>

      <div class="config-group">
        <span>缩放:</span>
        <input
          type="number"
          v-model.lazy="screenScaleInput"
          @change="onScreenScaleChange"
          min="10"
          max="1000"
          class="dark-input"
        />
      </div>

      <div class="divider"></div>

      <div class="config-group">
        <span>预览渲染：</span>
        <select
          v-model="previewRenderer"
          class="menu-select"
          aria-label="预览渲染模式"
          title="WebGL2 性能更高且与 WebGL2 视频导出一致；浏览器 DOM 与逐帧截图导出及原生排版完全一致"
          @change="onPreviewRendererChange"
        >
          <option value="webgl">WebGL2</option>
          <option value="dom">DOM</option>
        </select>
      </div>
    </div>

    <div v-if="activeMenu === 'preprocess'" class="menu-panel">
      <label class="config-group checkbox-group">
        <input
          type="checkbox"
          v-model="allowNegativeValues"
          @change="onAllowNegativeValuesChange"
        />
        <span>允许负值</span>
      </label>

      <div class="divider"></div>

      <label class="config-group checkbox-group">
        <input
          type="checkbox"
          v-model="exportXmlAsRatio"
          @change="onExportRatioChange"
        />
        <span>XML按百分比导出</span>
      </label>

      <div class="divider"></div>

      <label class="config-group checkbox-group">
        <input
          type="checkbox"
          v-model="importXmlDurationOffsetEnabled"
          @change="onImportDurationOffsetChange"
        />
        <span>对导入xml进行-50ms处理</span>
      </label>

      <label class="config-group checkbox-group">
        <input
          type="checkbox"
          v-model="exportXmlDurationOffsetEnabled"
          @change="onExportDurationOffsetChange"
        />
        <span>对导出xml进行+50ms处理</span>
      </label>
    </div>

    <div v-if="activeMenu === 'assistant'" class="menu-panel">
      <label class="config-group checkbox-group">
        <input
        type="checkbox"
        v-model="danmakuColorForBlock"
        @change="onDanmakuColorForBlockChange"
        />
        <span>使用弹幕颜色渲染弹幕块</span>
      </label>

      <div class="divider"></div>

      <label class="config-group checkbox-group">
        <input
          type="checkbox"
          v-model="showSpectrogram"
          @change="onSpectrogramvisibilityChange"
        />
        <span>显示频谱图</span>
      </label>

      <select v-model="spectrogramColorScheme" class="menu-select" @change="onSpectrogramColorSchemeChange">
        <option value="default">默认彩色</option>
        <option value="customize">自定义</option>
      </select>

      <div v-if="spectrogramColorScheme === 'customize'" class="config-group">
        <input
          type="color"
          :value="spectrogramColorPickerValue"
          @input="onSpectrogramColorPickerInput"
          @change="onSpectrogramColorChange"
          class="color-picker"
          style="padding: 8px 10px"
        />
        <input
          type="text"
          v-model.lazy="spectrogramCustomColor"
          @change="onSpectrogramColorChange"
          placeholder="#FFFFFF"
          class="dark-input"
        />
      </div>

      <div class="divider"></div>

      <button
        type="button"
        class="btn"
        :class="{ 'btn-active': store.showHistoryPanel }"
        title="查看并跳转历史快照 (Ctrl + Shift + H)"
        @click="toggleHistoryPanel"
      >
        历史快照
      </button>

      <button
        type="button"
        class="btn"
        :class="{ 'btn-active': store.showOutlineDrawer }"
        title="搜索、筛选与管理全部弹幕和编组 (Ctrl + F)"
        @click="toggleOutlineDrawer"
      >
        弹幕大纲
      </button>
    </div>
    
    <input
      type="file"
      ref="mediaInput"
      @change="onMediaFileChange"
      style="display: none"
      accept="video/*,audio/*"
    />
    <input
      type="file"
      ref="projectInput"
      @change="onFileChange"
      style="display: none"
      accept=".json"
    />
    <input
      type="file"
      ref="xmlInput"
      @change="onXmlFileChange"
      style="display: none"
      accept=".xml,text/xml,application/xml"
    />
  </div>
</template>

<script setup lang="ts">
import { useEditorStore } from '@/store/editor'
import { useNoticeStore } from '@/store/notice'
import { useHelpStore } from '@/store/help'
import { loadProject } from '@/localStorage/projectStorage'
import { parseAutoSaveInterval } from '@/localStorage/autoSaveStorage'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { normalizeColor } from '@/utils/validation'
import {
  getFileInputPath,
  isTauriRuntime,
  openMediaFileWithTauri,
  registerMediaPath,
  type PreviewRendererMode
} from '@/utils/tauriBackend'

const store = useEditorStore()
const emit = defineEmits<{
  exportVideo: []
}>()
const notice = useNoticeStore()
const help = useHelpStore()
const nativeRuntime = isTauriRuntime()
const mediaInput = ref<HTMLInputElement | null>(null)
const projectInput = ref<HTMLInputElement | null>(null)
const xmlInput = ref<HTMLInputElement | null>(null)
const activeMenu = ref<'file' | 'config' | 'player' | 'preprocess'| 'assistant' >('file')
const showShortcuts = ref(false)
let shortcutsHideTimer: ReturnType<typeof setTimeout> | null = null
let lastMediaBlobUrl: string | null = null

const playheadStepInput = ref(`${store.playheadStepMs.toFixed(6)}`)

function formatDanmakuDurationInput(): string {
  return store.danmakuDuration.mode === 'multiplier'
    ? `*${store.danmakuDuration.value}`
    : `${store.danmakuDuration.value}`
}

const danmakuDurationInput = ref(formatDanmakuDurationInput())

const screenWidthInput = ref(String(store.screenWidth))
const screenHeightInput = ref(String(store.screenHeight))
const screenScaleInput = ref(String(store.screenScale))
const maxLayersInput = ref(String(store.maxLayers))
const allowNegativeValues = ref(store.allowNegativeValues)
const exportXmlAsRatio = ref(store.exportXmlAsRatio)
const importXmlDurationOffsetEnabled = ref(store.importXmlDurationOffsetEnabled)
const exportXmlDurationOffsetEnabled = ref(store.exportXmlDurationOffsetEnabled)
const previewRenderer = ref<PreviewRendererMode>(store.previewRenderer)
const showSpectrogram = ref(store.showSpectrogram)
const spectrogramColorScheme = ref<'default' | 'customize'>(store.spectrogramColorScheme === 'default' ? 'default' : 'customize')
const spectrogramCustomColor = ref(store.spectrogramCustomColor)
const danmakuColorForBlock = ref(store.danmakuColorForBlock)
const autoSaveIntervalInput = ref<string>(String(store.autoSaveInterval))

const autoSaveStatusLabel = computed(() => {
  if (store.autoSaveInterval === 'off') return '已关闭'
  if (!store.lastAutoSavedAt) return '待触发'
  const date = new Date(store.lastAutoSavedAt)
  if (Number.isNaN(date.getTime())) return '待触发'
  const pad = (v: number) => String(v).padStart(2, '0')
  return `已存 ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
})

const spectrogramColorPickerValue = computed(() => {
  const normalized = normalizeColor(spectrogramCustomColor.value)
  return (normalized || '#00BBFF').toLowerCase()
})

function revokePreviousMediaBlobUrl() {
  if (lastMediaBlobUrl) {
    URL.revokeObjectURL(lastMediaBlobUrl)
    lastMediaBlobUrl = null
  }
}

// ── 事件处理函数 ──

function onPlayheadStepChange(e: Event) {
  const input = (e.target as HTMLInputElement).value.trim()
  if (!input) {
    playheadStepInput.value = `${store.playheadStepMs.toFixed(6)}`
    return
  }

  let stepMs = NaN
  if (input.startsWith('/')) {
    const fpsStr = input.slice(1).trim()
    if (/^\d+(?:\.\d+)?$/.test(fpsStr)) {
      const fps = Number(fpsStr)
      if (Number.isFinite(fps) && fps > 0) {
        stepMs = 1000 / fps
      }
    }
  } else if (/^\d+(?:\.\d+)?$/.test(input)) {
    const ms = Number(input)
    if (Number.isFinite(ms) && ms > 0) {
      stepMs = ms
    }
  }

  if (!Number.isFinite(stepMs) || stepMs <= 0 || stepMs > 10000) {
    notice.alert('播放头步长必须是 (0, 10000] ms 之间的正数，或使用 /帧率（如 /60）', 'warn')
    playheadStepInput.value = `${store.playheadStepMs.toFixed(6)}`
    return
  }

  store.setPlayheadStepMs(stepMs)
  playheadStepInput.value = `${store.playheadStepMs.toFixed(6)}`
}

function onDanmakuDurationChange(e: Event) {
  const input = (e.target as HTMLInputElement).value.trim()
  if (!input) {
    danmakuDurationInput.value = formatDanmakuDurationInput()
    return
  }

  if (input.startsWith('*')) {
    const multiplierStr = input.slice(1).trim()
    if (!/^\d+(?:\.\d+)?$/.test(multiplierStr)) {
      notice.alert('倍率格式无效，请输入如 *2 的正数', 'warn')
      danmakuDurationInput.value = formatDanmakuDurationInput()
      return
    }
    const multiplier = Number(multiplierStr)
    if (!Number.isFinite(multiplier) || multiplier <= 0 || multiplier > 10000) {
      notice.alert('生存时间倍率必须在 (0, 10000] 之间', 'warn')
      danmakuDurationInput.value = formatDanmakuDurationInput()
      return
    }
    store.setDanmakuDuration('multiplier', multiplier)
    danmakuDurationInput.value = `*${multiplier}`
    return
  }

  if (!/^\d+(?:\.\d+)?$/.test(input)) {
    notice.alert('生存时间格式无效，请输入正数（ms）或倍率（如 *2）', 'warn')
    danmakuDurationInput.value = formatDanmakuDurationInput()
    return
  }
  const ms = Number(input)
  if (!Number.isFinite(ms) || ms <= 0 || ms > 600000) {
    notice.alert('新建弹幕生存时间必须在 (0, 600000] ms 之间', 'warn')
    danmakuDurationInput.value = formatDanmakuDurationInput()
    return
  }
  const clampedMs = Math.max(100, Math.round(ms))
  if (clampedMs !== Math.round(ms)) {
    notice.log('[配置] 新建弹幕生存时间最小为 100ms，已自动修正为 100ms', 'warn')
  }
  store.setDanmakuDuration('ms', clampedMs)
  danmakuDurationInput.value = `${clampedMs}`
}

function onScreenSizeChange() {
  const widthStr = String(screenWidthInput.value).trim()
  const heightStr = String(screenHeightInput.value).trim()
  if (!/^\d+(?:\.\d+)?$/.test(widthStr) || !/^\d+(?:\.\d+)?$/.test(heightStr)) {
    notice.alert('播放器宽高必须是 10 到 16384 之间的有效数字', 'warn')
    screenWidthInput.value = String(store.screenWidth)
    screenHeightInput.value = String(store.screenHeight)
    return
  }
  const width = Math.round(Number(widthStr))
  const height = Math.round(Number(heightStr))
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 10 || width > 16384 || height < 10 || height > 16384) {
    notice.alert('播放器宽高必须在 10 到 16384 之间', 'warn')
    screenWidthInput.value = String(store.screenWidth)
    screenHeightInput.value = String(store.screenHeight)
    return
  }

  store.setScreenSize(width, height)
  screenWidthInput.value = String(store.screenWidth)
  screenHeightInput.value = String(store.screenHeight)
}

function onScreenScaleChange() {
  const scaleStr = String(screenScaleInput.value).trim()
  if (!/^\d+(?:\.\d+)?$/.test(scaleStr)) {
    notice.alert('播放器缩放比例必须是 10 到 1000 之间的数字', 'warn')
    screenScaleInput.value = String(store.screenScale)
    return
  }
  const scale = Math.round(Number(scaleStr))
  if (!Number.isFinite(scale) || scale < 10 || scale > 1000) {
    notice.alert('播放器缩放比例必须在 10% 到 1000% 之间', 'warn')
    screenScaleInput.value = String(store.screenScale)
    return
  }
  store.setScreenScale(scale)
  screenScaleInput.value = String(store.screenScale)
}

function onExportRatioChange() {
  store.setExportXmlAsRatio(exportXmlAsRatio.value)
}

function onAllowNegativeValuesChange() {
  store.setAllowNegativeValues(allowNegativeValues.value)
}

function onImportDurationOffsetChange() {
  store.setImportXmlDurationOffsetEnabled(importXmlDurationOffsetEnabled.value)
}

function onExportDurationOffsetChange() {
  store.setExportXmlDurationOffsetEnabled(exportXmlDurationOffsetEnabled.value)
}

function onMaxLayersChange() {
  const rawStr = String(maxLayersInput.value).trim()
  if (!/^\d+$/.test(rawStr)) {
    notice.alert('Layer 最大层数必须是 1 到 10000 之间的正整数', 'warn')
    maxLayersInput.value = String(store.maxLayers)
    return
  }
  const maxLayers = Number(rawStr)
  if (!Number.isFinite(maxLayers) || maxLayers < 1 || maxLayers > 10000) {
    notice.alert('Layer 最大层数必须在 1 到 10000 之间', 'warn')
    maxLayersInput.value = String(store.maxLayers)
    return
  }
  store.setMaxLayers(maxLayers)
  if (store.maxLayers > maxLayers) {
    notice.alert(`当前已有弹幕使用到第 ${store.maxLayers} 层，最大层数未能调低到 ${maxLayers}`, 'warn')
  }
  maxLayersInput.value = String(store.maxLayers)
}

function onPreviewRendererChange(event: Event) {
  store.setPreviewRenderer(previewRenderer.value)
  const target = event.target as HTMLElement | null
  target?.blur()
  window.setTimeout(() => target?.blur(), 0)
}

function onSpectrogramvisibilityChange() {
  store.setShowSpectrogram(showSpectrogram.value)
}

function onSpectrogramColorSchemeChange() {
  store.setSpectrogramColorScheme(spectrogramColorScheme.value)
}

function onSpectrogramColorPickerInput(event: Event) {
  spectrogramCustomColor.value = (event.target as HTMLInputElement).value.toUpperCase()
}

function onSpectrogramColorChange() {
  const normalized = normalizeColor(spectrogramCustomColor.value)
  if (!normalized) {
    notice.alert('频谱图颜色格式无效，请输入 #RRGGBB 或 rgb(...)', 'warn')
    spectrogramCustomColor.value = store.spectrogramCustomColor
    return
  }
  spectrogramCustomColor.value = normalized
  store.setSpectrogramCustomColor(normalized)
}

function onDanmakuColorForBlockChange() {
  store.setdanmakuColorForBlock(danmakuColorForBlock.value)
}

function onAutoSaveIntervalChange(event: Event) {
  store.setAutoSaveInterval(parseAutoSaveInterval(autoSaveIntervalInput.value))
  const target = event.target as HTMLElement | null
  target?.blur()
}

function toggleHistoryPanel() {
  const next = !store.showHistoryPanel
  store.showOutlineDrawer = false
  store.showHistoryPanel = next
}

function toggleOutlineDrawer() {
  const next = !store.showOutlineDrawer
  store.showHistoryPanel = false
  store.showOutlineDrawer = next
}

function hideShortcutsWithDelay() {
  if (shortcutsHideTimer) clearTimeout(shortcutsHideTimer)
  shortcutsHideTimer = setTimeout(() => {
    showShortcuts.value = false
    shortcutsHideTimer = null
  }, 100)
}

function showShortcutsNow() {
  if (shortcutsHideTimer) {
    clearTimeout(shortcutsHideTimer)
    shortcutsHideTimer = null
  }
  showShortcuts.value = true
}

// ── 播放控制 ──

function toggle() {
  if (store.playing) {
    store.pausePlayback()
  } else {
    store.startPlayback()
  }
}

// ── 文件操作 ──

async function importMedia() {
  if (isTauriRuntime()) {
    try {
      const media = await openMediaFileWithTauri()

      if (media) {
        revokePreviousMediaBlobUrl()
        store.setImportedMediaSource(media.url, media.path)
        notice.log('媒体文件路径已设置:' + media.path, 'success')
      }

      return
    } catch (error) {
      notice.log('[媒体] Tauri 文件选择失败，回退到浏览器文件选择', 'warn', error)
    }
  }

  mediaInput.value?.click()
}

async function importProject() {
  if (store.hasUnsavedWorkspaceChanges()) {
    const confirmed = await notice.confirm('确定要加载工程吗？这将丢失未保存的进度')
    if (!confirmed) {
      return
    }
  }
  projectInput.value?.click()
}

async function importXml() {
  if (store.hasUnsavedWorkspaceChanges()) {
    const confirmed = await notice.confirm('确定要加载 XML 弹幕文件吗？这将丢失未保存的进度')
    if (!confirmed) {
      return
    }
  }
  xmlInput.value?.click()
}

async function onMediaFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]

  if (file) {
    const nativePath = getFileInputPath(file)

    if (nativePath && isTauriRuntime()) {
      try {
        const media = await registerMediaPath(nativePath)
        revokePreviousMediaBlobUrl()
        store.setImportedMediaSource(media.url, media.path)
        notice.log('媒体文件路径已设置:' + media.path, 'success')
        input.value = ''
        return
      } catch (error) {
        notice.log('[媒体] 真实路径注册失败，回退到临时 Object URL', 'error', error)
      }
    }

    revokePreviousMediaBlobUrl()
    const url = URL.createObjectURL(file)
    lastMediaBlobUrl = url
    store.setImportedMediaSource(url, '')
    notice.log('媒体文件成功载入:' + file.name, 'success')
  }

  input.value = ''
}

async function saveProject() {
  await store.downloadProject()
}

async function exportManagedProject() {
  await store.exportProjectJsonFile()
}

async function backupProject() {
  await store.backupActiveFolderProject()
}

async function exportXml() {
  await store.downloadXml()
}

function saveCache() {
  store.saveToLocal()
}

async function loadCache() {
  if (store.hasUnsavedWorkspaceChanges() && loadProject()) {
    const confirmed = await notice.confirm('确定要从本地缓存加载工程吗？这将丢失当前未保存的进度')
    if (!confirmed) return
  }
  await store.loadFromLocal()
}

function onFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) {
    store.loadFromFile(file)
  }
  input.value = ''
}

function onXmlFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) {
    store.loadXmlFromFile(file)
  }
  input.value = ''
}

function clearCache() {
  void store.clearCache()
}

// ── 双向同步 store ↔ 本地 ref ──

watch(
  () => store.playheadStepMs,
  (stepMs) => {
    playheadStepInput.value = `${stepMs.toFixed(6)}`
  }
)

watch(
  () => store.danmakuDuration,
  () => {
    danmakuDurationInput.value = formatDanmakuDurationInput()
  },
  { deep: true }
)

watch(
  () => store.screenWidth,
  (width) => {
    screenWidthInput.value = String(width)
  }
)

watch(
  () => store.screenHeight,
  (height) => {
    screenHeightInput.value = String(height)
  }
)

watch(
  () => store.screenScale,
  (scale) => {
    screenScaleInput.value = String(scale)
  }
)

watch(
  () => store.exportXmlAsRatio,
  (enabled) => {
    exportXmlAsRatio.value = enabled
  }
)

watch(
  () => store.importXmlDurationOffsetEnabled,
  (enabled) => {
    importXmlDurationOffsetEnabled.value = enabled
  }
)

watch(
  () => store.exportXmlDurationOffsetEnabled,
  (enabled) => {
    exportXmlDurationOffsetEnabled.value = enabled
  }
)

watch(
  () => store.maxLayers,
  (value) => {
    maxLayersInput.value = String(value)
  }
)

watch(
  () => store.previewRenderer,
  (mode) => {
    previewRenderer.value = mode
  }
)

watch(
  () => store.showSpectrogram,
  (enabled) => {
    showSpectrogram.value = enabled
  }
)

watch(
  () => store.spectrogramColorScheme,
  (scheme) => {
    spectrogramColorScheme.value = scheme === 'default' ? 'default' : 'customize'
  }
)

watch(
  () => store.spectrogramCustomColor,
  (color) => {
    spectrogramCustomColor.value = color
  }
)

watch(
  () => store.danmakuColorForBlock,
  (enabled) => {
    danmakuColorForBlock.value = enabled
  }
)

watch(
  () => store.autoSaveInterval,
  (interval) => {
    autoSaveIntervalInput.value = String(interval)
  }
)

onBeforeUnmount(() => {
  if (shortcutsHideTimer) {
    clearTimeout(shortcutsHideTimer)
    shortcutsHideTimer = null
  }
})
</script>

<style scoped lang="css">
.controls {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 8px 12px;
  flex-wrap: wrap;
  z-index: 11;
  background-color: #1e1e1e;
  padding: 3px 12px;
  border-radius: 6px;
  box-shadow: 0 4px 5px rgba(0, 0, 0, 0.4);
  position: fixed;
}

.logo-container {
  position: relative;
  display: flex;
  align-items: center;
}

.logo-container a {
  display: flex;
  align-items: center;
  cursor: pointer;
}

.logo-container a img {
  transition: opacity 0.2s ease;
}

.logo-container a:hover img {
  opacity: 0.8;
}

.help-btn {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  font-weight: 700;
  font-size: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  line-height: 1;
  background: #3a3a3a;
  color: #aaa;
  border: 1px solid #555;
}

.help-btn:hover {
  background: #2196f3;
  color: #fff;
  border-color: #2196f3;
}

.shortcuts-tooltip {
  position: fixed;
  top: 60px;
  left: 16px;
  background-color: #252525;
  border: 1px solid #404040;
  border-radius: 8px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6);
  max-width: calc(100vw - 32px);
  max-height: 80vh;
  overflow-y: auto;
  font-size: 12px;
}

.shortcuts-content {
  padding: 16px;
  min-width: 300px;
}

.shortcuts-content h3 {
  margin: 0 0 16px 0;
  color: #e0e0e0;
  font-size: 14px;
  text-align: center;
  border-bottom: 1px solid #404040;
  padding-bottom: 12px;
}

.shortcuts-section {
  margin-bottom: 16px;
}

.shortcuts-section h4 {
  margin: 0 0 8px 0;
  color: #b0b0b0;
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
}

.shortcuts-table {
  width: 100%;
  border-collapse: collapse;
}

.shortcuts-table tr {
  border-bottom: 1px solid #323232;
}

.shortcuts-table tr:last-child {
  border-bottom: none;
}

.shortcuts-table td {
  padding: 8px 12px;
  color: #d0d0d0;
  text-align: left;
}

.shortcuts-table td:first-child {
  color: #64b5f6;
  font-weight: 500;
  font-family: 'Courier New', monospace;
  width: 180px;
}

.shortcuts-table tr:hover {
  background-color: #2d2d2d;
}

.menu-panel {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.btn {
  padding: 10px 14px;
  background: #2d2d2d;
  color: #e0e0e0;
  border: 1px solid #444;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
  transition: all 0.2s ease;
}

.btn:hover {
  background: #3d3d3d;
  border-color: #666;
  color: #fff;
}

.btn:active {
  background: #222;
}

.btn-active {
  background: #245734;
  border-color: #4caf50;
  color: #fff;
}

.btn-active:hover {
  background: #2c6d40;
  border-color: #66bb6a;
}

.auto-save-select {
  margin: 0 8px;
  padding: 8px 10px;
  font-size: 13px;
}

.auto-save-status {
  white-space: nowrap;
}

.btn-danger {
  background: #5c2018;
  color: #ffb3b3;
  border-color: #8a2e24;
}

.btn-danger:hover {
  background: #7a2820;
  border-color: #a3382d;
  color: #fff;
}

.config-group {
  display: flex;
  align-items: center;
  color: #b0b0b0;
  font-size: 13px;
}

.checkbox-group {
  gap: 8px;
  cursor: pointer;
}

.checkbox-group input[type='checkbox'] {
  cursor: pointer;
}

.dark-input {
  background: #2a2a2a;
  color: #fff;
  border: 1px solid #444;
  width: 80px;
  padding: 10px 8px;
  margin: 0 8px;
  border-radius: 3px;
  outline: none;
  transition: border-color 0.2s;
}

.dark-input:focus {
  border-color: #64b5f6;
}

.status-text {
  color: #888;
  font-size: 12px;
}

.color-picker {
  width: 44px;
  min-width: 44px;
  height: 36px;
  padding: 0;
  border: 1px solid #3e3e42;
  border-radius: 3px;
  background: #3c3c3c;
  cursor: pointer;
}

.divider {
  width: 1px;
  height: 20px;
  background-color: #444;
  margin: 0 4px;
}
</style>
