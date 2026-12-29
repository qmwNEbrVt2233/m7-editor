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
      ><img src="/favicon.svg" width="32" height="32" alt="logo"></a>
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
              <tr><td>Ctrl + B</td><td>打开 / 关闭 动画烘焙器</td></tr>
              <tr><td>Ctrl + /</td><td>打开 / 关闭 特殊字符输入面板（输入框内可用）</td></tr>
              <tr><td>Ctrl + ,</td><td>打开 / 关闭 设置面板</td></tr>
              <tr><td>Ctrl + Shift + K</td><td>打开 / 关闭 XML 导出与发送前体检（设置面板）</td></tr>
              <tr><td>Ctrl + Shift + B</td><td>打开 / 关闭 M7 → BAS 高级弹幕导出面板</td></tr>
              <tr><td>Ctrl + Shift + I</td><td>打开 / 关闭 字幕 / 工程导入（SRT / LRC / ASS / EXO）</td></tr>
              <tr><td>Ctrl + Shift + H</td><td>打开 / 关闭 历史快照面板</td></tr>
              <tr><td>Ctrl + F</td><td>打开 / 聚焦 弹幕大纲与搜索抽屉</td></tr>
              <tr><td>Ctrl + S</td><td>{{ store.projectMode === 'folder' ? (nativeRuntime ? '保存文件夹工程' : '保存本地工程') : '导出工程 JSON' }}</td></tr>
              <tr v-if="nativeRuntime && store.projectMode === 'folder'"><td>Ctrl + Alt + S</td><td>保存并备份文件夹工程</td></tr>
              <tr v-if="store.projectMode === 'single'"><td>Ctrl + D</td><td>保存工程到本地缓存</td></tr>
              <tr v-if="store.projectMode === 'single'"><td>Ctrl + Delete</td><td>清空本地缓存工程</td></tr>
              <tr><td>Ctrl + Shift + Delete</td><td>清空所有缓存</td></tr>
              <tr><td>Shift + Tab</td><td>手动刷新渲染缓存</td></tr>
              <tr><td>Ctrl + Alt + Space</td><td>开启录屏模式</td></tr>
              <tr><td>Escape</td><td>关闭录屏模式 / 弹窗</td></tr>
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
              <tr><td>Ctrl + G</td><td>将选中弹幕编组（≥ 2 条）</td></tr>
              <tr><td>Ctrl + Shift + G</td><td>取消选中弹幕编组</td></tr>
              <tr><td>Alt + Click</td><td>在时间轴中单独选中编组内的单条弹幕</td></tr>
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
              <tr><td>M</td><td>在播放头添加标记（50ms 内已有标记则打开编辑）</td></tr>
              <tr><td>, / .</td><td>跳转到上一个 / 下一个时间轴标记</td></tr>
              <tr><td>G</td><td>开启 / 关闭 BPM 节拍网格</td></tr>
              <tr><td>Shift + I / Shift + O</td><td>将当前播放头设为 A-B 循环起点 A / 终点 B</td></tr>
              <tr><td>L</td><td>开启 / 关闭 A-B 循环播放</td></tr>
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

    <!-- 播放/暂停 -->
    <button type="button" class="btn btn-icon" :title="store.playing ? '暂停 (Space)' : '播放 (Space)'" @click="toggle">
      <svg v-if="store.playing" xmlns="http://www.w3.org/2000/svg" viewBox="0 -8 100 100" style="width: 13px; height: 13px;">
        <g transform="matrix(0.11 0 0 0.77 29.84 50)">
          <rect style="fill: #fff;" x="-99" y="-59" width="198" height="118" />
        </g>
        <g transform="matrix(0.11 0 0 0.77 70.09 49.79)">
          <rect style="fill: #fff;" x="-99" y="-59" width="198" height="118" />
        </g>
      </svg>
      <svg v-else xmlns="http://www.w3.org/2000/svg" viewBox="-7 -5 100 100" style="width: 13px; height: 13px;">
        <g transform="matrix(0 0.58 -0.62 0 50.58 49.91)">
          <path style="fill: #fff;" transform="translate(-100, -90)" d="M 100 10 L 185 170 L 15 170 L 100 10 Z" />
        </g>
      </svg>
    </button>

    <div class="divider" />

    <!-- 核心文件操作 -->
    <div class="bar-group">
      <button type="button" class="btn" @click="importMedia">导入媒体</button>
      <button type="button" class="btn" @click="saveProject">{{ store.projectMode === 'folder' ? '保存工程' : '导出工程' }}</button>
      <button v-if="nativeRuntime && store.projectMode === 'folder'" type="button" class="btn" title="保存并备份文件夹工程 (Ctrl + Alt + S)" @click="backupProject">保存并备份</button>
      <button type="button" class="btn" title="打开发送前体检并导出 XML (Ctrl + Shift + K)" @click="openXmlExportPreflight">导出 XML</button>
      <button type="button" class="btn" @click="emit('exportVideo')">导出视频</button>

      <!-- 更多文件下拉 -->
      <div class="dropdown-anchor">
        <button
          type="button"
          class="btn"
          :class="{ 'btn-open': showMoreFileMenu }"
          title="更多导入、导出与缓存操作"
          @click="toggleMoreFileMenu($event)"
        >
          更多 ▾
        </button>

        <div v-if="showMoreFileMenu" class="dropdown-menu" @mousedown.stop @click.stop>
          <button type="button" class="dropdown-item" @click="runMoreAction(openSubtitleImporter)">
            <span>导入字幕 / 工程（SRT/LRC/ASS/EXO）</span>
            <kbd>Ctrl+Shift+I</kbd>
          </button>
          <button type="button" class="dropdown-item" @click="runMoreAction(() => emit('exportBas'))">
            <span>导出 BAS 高级弹幕</span>
            <kbd>Ctrl+Shift+B</kbd>
          </button>
          <button
            v-if="!nativeRuntime && store.projectMode === 'folder'"
            type="button"
            class="dropdown-item"
            @click="runMoreAction(exportManagedProject)"
          >
            <span>导出工程 JSON</span>
          </button>

          <template v-if="store.projectMode === 'single'">
            <div class="dropdown-divider" />
            <button type="button" class="dropdown-item" @click="runMoreAction(importProject)">
              <span>导入工程 JSON</span>
            </button>
            <button type="button" class="dropdown-item" @click="runMoreAction(importXml)">
              <span>导入 XML 弹幕</span>
            </button>
            <div class="dropdown-divider" />
            <button type="button" class="dropdown-item" @click="runMoreAction(saveCache)">
              <span>保存到本地缓存</span>
              <kbd>Ctrl+D</kbd>
            </button>
            <button type="button" class="dropdown-item" @click="runMoreAction(loadCache)">
              <span>加载本地缓存</span>
            </button>
            <button type="button" class="dropdown-item dropdown-item-danger" @click="runMoreAction(clearCache)">
              <span>清空缓存工程</span>
              <kbd>Ctrl+Del</kbd>
            </button>
          </template>
        </div>
      </div>
    </div>

    <div class="divider" />

    <!-- 高频工具入口 -->
    <div class="bar-group">
      <button
        type="button"
        class="btn btn-baker"
        :class="{ 'btn-active': store.showAnimationBaker }"
        title="打开动画烘焙器 (Ctrl + B)"
        @click="openAnimationBaker"
      >
        动画烘焙器
      </button>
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

    <div class="divider" />

    <!-- 状态指示与统一设置入口 -->
    <div class="bar-group">
      <button
        v-if="store.timelineBpm.enabled"
        type="button"
        class="status-pill"
        title="BPM 节拍网格已开启 — 点击前往设置调整 (G)"
        @click="openSettingsTab('timeline')"
      >
        <span class="status-dot" />
        BPM {{ store.timelineBpm.bpm }}
      </button>
      <button
        v-if="store.timelineLoop.enabled"
        type="button"
        class="status-pill"
        title="A-B 循环播放已开启 — 点击前往设置调整 (L)"
        @click="openSettingsTab('timeline')"
      >
        <span class="status-dot" />
        A-B 循环
      </button>
      <button
        type="button"
        class="btn btn-settings"
        :class="{ 'btn-active': store.showSettingsPanel }"
        title="打开设置面板：编辑、播放器、时间轴辅助与 XML 体检导出 (Ctrl + ,)"
        @click="openSettingsTab()"
      >
        ⚙ 设置
      </button>
    </div>

    <span
      v-if="store.projectMode === 'folder' && store.activeFolderProjectConfig?.name"
      class="status-text"
      :title="`当前工程：${store.activeFolderProjectConfig.name}`"
    >
      {{ store.activeFolderProjectConfig.name }}
    </span>

    <input
      ref="mediaInput"
      type="file"
      style="display: none"
      accept="video/*,audio/*"
      @change="onMediaFileChange"
    />
    <input
      ref="projectInput"
      type="file"
      style="display: none"
      accept=".json"
      @change="onFileChange"
    />
    <input
      ref="xmlInput"
      type="file"
      style="display: none"
      accept=".xml,text/xml,application/xml"
      @change="onXmlFileChange"
    />
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useEditorStore, type SettingsPanelTab } from '@/store/editor'
import { useNoticeStore } from '@/store/notice'
import { useHelpStore } from '@/store/help'
import { loadProject } from '@/localStorage/projectStorage'
import {
  getFileInputPath,
  isTauriRuntime,
  openMediaFileWithTauri,
  registerMediaPath
} from '@/utils/tauriBackend'

const store = useEditorStore()
const emit = defineEmits<{
  exportVideo: []
  exportBas: []
}>()
const notice = useNoticeStore()
const help = useHelpStore()
const nativeRuntime = isTauriRuntime()

const mediaInput = ref<HTMLInputElement | null>(null)
const projectInput = ref<HTMLInputElement | null>(null)
const xmlInput = ref<HTMLInputElement | null>(null)
const showShortcuts = ref(false)
const showMoreFileMenu = ref(false)
let shortcutsHideTimer: ReturnType<typeof setTimeout> | null = null
let lastMediaBlobUrl: string | null = null

function revokePreviousMediaBlobUrl() {
  if (lastMediaBlobUrl) {
    URL.revokeObjectURL(lastMediaBlobUrl)
    lastMediaBlobUrl = null
  }
}

function toggleMoreFileMenu(event?: MouseEvent) {
  showMoreFileMenu.value = !showMoreFileMenu.value
  ;(event?.currentTarget as HTMLElement | null)?.blur()
}

function closeMoreFileMenu() {
  showMoreFileMenu.value = false
}

function runMoreAction(action: () => void | Promise<void>) {
  closeMoreFileMenu()
  void action()
}

function onDocumentMouseDown(event: MouseEvent) {
  if (!showMoreFileMenu.value) return
  const target = event.target instanceof Element ? event.target : null
  if (target?.closest('.dropdown-anchor')) return
  closeMoreFileMenu()
}

function onDocumentKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape' && showMoreFileMenu.value) {
    closeMoreFileMenu()
  }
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

// ── 文件与面板操作 ──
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
    if (!confirmed) return
  }
  projectInput.value?.click()
}

async function importXml() {
  if (store.hasUnsavedWorkspaceChanges()) {
    const confirmed = await notice.confirm('确定要加载 XML 弹幕文件吗？这将丢失未保存的进度')
    if (!confirmed) return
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

function openXmlExportPreflight() {
  store.openSettingsPanel('xml-export')
  help.hide()
}

function openSettingsTab(tab?: SettingsPanelTab) {
  if (store.showSettingsPanel && (!tab || store.activeSettingsTab === tab)) {
    store.closeSettingsPanel()
    return
  }
  store.openSettingsPanel(tab)
  help.hide()
}

function openSubtitleImporter() {
  store.showSettingsPanel = false
  store.showCreationTools = false
  store.showCharArtGenerator = false
  store.showAnimationBaker = false
  store.showTemplateManager = false
  store.showBasExport = false
  store.showSubtitleImporter = true
}

function openAnimationBaker() {
  store.showAnimationBaker = !store.showAnimationBaker
  if (store.showAnimationBaker) {
    store.showCreationTools = false
    store.showCharArtGenerator = false
    store.showTemplateManager = false
    store.showSubtitleImporter = false
    store.showSettingsPanel = false
    store.showBasExport = false
    help.hide()
  }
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

onMounted(() => {
  window.addEventListener('mousedown', onDocumentMouseDown)
  window.addEventListener('keydown', onDocumentKeyDown)
})

onBeforeUnmount(() => {
  window.removeEventListener('mousedown', onDocumentMouseDown)
  window.removeEventListener('keydown', onDocumentKeyDown)
  if (shortcutsHideTimer) {
    clearTimeout(shortcutsHideTimer)
    shortcutsHideTimer = null
  }
  revokePreviousMediaBlobUrl()
})
</script>

<style scoped>
.controls {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 8px 12px;
  flex-wrap: wrap;
  max-width: calc(100vw - 24px);
  box-sizing: border-box;
  z-index: 11;
  background-color: #1e1e1e;
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid #303030;
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.42);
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

.bar-group {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.divider {
  width: 1px;
  height: 22px;
  background-color: #3a3a3a;
  flex-shrink: 0;
}

.btn {
  padding: 7px 11px;
  background: #2b2b2b;
  color: #e0e0e0;
  border: 1px solid #404040;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12.5px;
  line-height: 1.2;
  white-space: nowrap;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.btn:hover {
  background: #383838;
  border-color: #555;
  color: #fff;
}

.btn:active {
  background: #222;
}

.btn-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 8px 10px;
}

.btn-baker {
  border-color: #3e6b46;
  background: #233526;
  color: #d6f5db;
}

.btn-baker:hover {
  background: #2b4730;
  border-color: #4caf50;
  color: #fff;
}

.btn-settings {
  border-color: #3f5870;
  background: #222f3c;
  color: #d8ecff;
}

.btn-settings:hover {
  background: #2a3e52;
  border-color: #64b5f6;
  color: #fff;
}

.btn-active {
  background: #244a2a;
  border-color: #4caf50;
  color: #fff;
}

.btn-open {
  border-color: #64b5f6;
  background: #2c3540;
  color: #fff;
}

.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 8px;
  border-radius: 999px;
  border: 1px solid rgba(76, 175, 80, 0.55);
  background: rgba(76, 175, 80, 0.15);
  color: #c8f2cc;
  font-size: 11.5px;
  font-family: 'Consolas', monospace;
  cursor: pointer;
}

.status-pill:hover {
  background: rgba(76, 175, 80, 0.28);
  color: #fff;
}

.status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #4caf50;
  box-shadow: 0 0 5px rgba(76, 175, 80, 0.8);
}

.status-text {
  color: #9e9e9e;
  font-size: 12px;
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding-left: 2px;
}

/* ── 更多文件下拉菜单 ── */
.dropdown-anchor {
  position: relative;
}

.dropdown-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  min-width: 245px;
  padding: 6px;
  border-radius: 7px;
  background: #232323;
  border: 1px solid #424242;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.6);
  z-index: 1200;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.dropdown-item {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 9px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: #dfdfdf;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}

.dropdown-item:hover {
  background: #333;
  color: #fff;
}

.dropdown-item kbd {
  padding: 1px 5px;
  border-radius: 3px;
  background: #191919;
  border: 1px solid #3c3c3c;
  color: #9e9e9e;
  font-family: 'Consolas', monospace;
  font-size: 10.5px;
}

.dropdown-item-danger {
  color: #ffb3ad;
}

.dropdown-item-danger:hover {
  background: #5c221b;
  color: #fff;
}

.dropdown-divider {
  height: 1px;
  margin: 4px 4px;
  background: #353535;
}

/* ── 快捷键悬浮提示 ── */
.shortcuts-tooltip {
  position: fixed;
  top: 56px;
  left: 12px;
  background-color: #252525;
  border: 1px solid #444;
  border-radius: 8px;
  padding: 16px;
  z-index: 1000;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6);
  min-width: 500px;
  max-width: 600px;
  max-height: calc(100vh - 76px);
  overflow-y: auto;
  animation: fadeIn 0.2s ease-out;
}

@keyframes fadeIn {
  from {
    opacity: 0;
    transform: translateY(-8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.shortcuts-content h3 {
  margin: 0 0 12px 0;
  color: #fff;
  font-size: 16px;
  border-bottom: 1px solid #444;
  padding-bottom: 8px;
}

.shortcuts-section {
  margin-bottom: 14px;
}

.shortcuts-section:last-child {
  margin-bottom: 0;
}

.shortcuts-section h4 {
  margin: 0 0 6px 0;
  color: #64b5f6;
  font-size: 13px;
  font-weight: 600;
}

.shortcuts-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.shortcuts-table tr {
  border-bottom: 1px solid #333;
}

.shortcuts-table tr:last-child {
  border-bottom: none;
}

.shortcuts-table td {
  padding: 5px 8px;
  color: #ccc;
}

.shortcuts-table td:first-child {
  font-family: 'Courier New', monospace;
  font-weight: 600;
  color: #90caf9;
  white-space: nowrap;
  width: 165px;
  background-color: #1e1e1e;
  border-radius: 3px;
}
</style>
