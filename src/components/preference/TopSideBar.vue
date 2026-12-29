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

    <div
      v-show="showShortcuts"
      class="shortcuts-tooltip have-scrollbar"
      @mouseenter="onShortcutsMouseEnter"
      @mouseleave="onShortcutsMouseLeave"
      @mousedown.stop
    >
      <div class="shortcuts-content">
        <div class="shortcuts-header">
          <h3>快捷键</h3>
          <div class="shortcuts-search-wrap">
            <input
              ref="shortcutSearchInputRef"
              v-model="shortcutSearchQuery"
              type="text"
              class="shortcuts-search-input"
              placeholder="搜索快捷键或功能..."
              aria-label="搜索快捷键"
              @focus="onShortcutSearchFocus"
              @blur="onShortcutSearchBlur"
              @keydown.esc.stop.prevent="onShortcutSearchEsc"
            />
            <button
              v-if="shortcutSearchQuery"
              type="button"
              class="shortcuts-search-clear"
              title="清除搜索"
              aria-label="清除搜索"
              @mousedown.prevent
              @click="shortcutSearchQuery = ''"
            >
              ×
            </button>
          </div>
          <span v-if="shortcutSearchQuery.trim()" class="shortcuts-match-count">
            {{ totalFilteredShortcuts }} 项
          </span>
        </div>

        <div v-if="filteredShortcutSections.length === 0" class="shortcuts-empty">
          未找到匹配「{{ shortcutSearchQuery.trim() }}」的快捷键
        </div>

        <div
          v-for="section in filteredShortcutSections"
          :key="section.title"
          class="shortcuts-section"
        >
          <h4>{{ section.title }}</h4>
          <table class="shortcuts-table">
            <tbody>
              <tr v-for="(item, idx) in section.items" :key="`${section.title}-${idx}`">
                <td>{{ item.keys }}</td>
                <td>{{ item.desc }}</td>
              </tr>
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
          :class="{ 'btn-open': activeDropdown === 'more' }"
          title="更多导入、导出与缓存操作"
          @click="toggleDropdown('more', $event)"
        >
          <span style="margin-right: 10px;">更多</span>
          <span>
            <svg v-if="activeDropdown !== 'more'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 272.59 177.2" style="width: 10px; height: 10px;">
              <path
              style="fill: #fff; stroke: #D4D4D4; stroke-miterlimit: 10; stroke-width: 31px;"
              d="M134.46,133.04L31.8,17.79s-9.12-2.85-13.67,1.44c-4.55,4.29-1.81,14.49-1.81,14.49l104.44,119.59s8.6,8.39,13.13,8.39c4.53,0,12.14-9.14,12.14-9.14l110.56-122.42s2.31-9.77-3.09-13.5c-4.85-3.34-13.88,1.7-13.88,1.7l-105.17,114.7Z"/>
            </svg>
            <svg v-if="activeDropdown === 'more'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 272.59 177.2" style="width: 10px; height: 10px;">
              <path
              style="fill: #fff; stroke: #D4D4D4; stroke-miterlimit: 10; stroke-width: 31px;"
              d="M134.46,44.15L31.8,159.41s-9.12,2.85-13.67-1.44c-4.55-4.29-1.81-14.49-1.81-14.49L120.76,23.89s8.6-8.39,13.13-8.39c4.53,0,12.14,9.14,12.14,9.14l110.56,122.42s2.31,9.77-3.09,13.5c-4.85,3.34-13.88-1.7-13.88-1.7l-105.17-114.7Z"/>
            </svg>
          </span>
        </button>

        <div v-if="activeDropdown === 'more'" class="dropdown-menu" @mousedown.stop @click.stop>
          <button type="button" class="dropdown-item" @click="runDropdownAction(openSubtitleImporter)">
            <span>导入字幕 / 工程（SRT/LRC/ASS/EXO）</span>
            <kbd>Ctrl+Shift+I</kbd>
          </button>
          <button type="button" class="dropdown-item" @click="runDropdownAction(() => emit('exportBas'))">
            <span>导出 BAS 高级弹幕</span>
            <kbd>Ctrl+Shift+B</kbd>
          </button>
          <button
            v-if="!nativeRuntime && store.projectMode === 'folder'"
            type="button"
            class="dropdown-item"
            @click="runDropdownAction(exportManagedProject)"
          >
            <span>导出工程 JSON</span>
          </button>

          <template v-if="store.projectMode === 'single'">
            <div class="dropdown-divider" />
            <button type="button" class="dropdown-item" @click="runDropdownAction(importProject)">
              <span>导入工程 JSON</span>
            </button>
            <button type="button" class="dropdown-item" @click="runDropdownAction(importXml)">
              <span>导入 XML 弹幕</span>
            </button>
            <div class="dropdown-divider" />
            <button type="button" class="dropdown-item" @click="runDropdownAction(saveCache)">
              <span>保存到本地缓存</span>
              <kbd>Ctrl+D</kbd>
            </button>
            <button type="button" class="dropdown-item" @click="runDropdownAction(loadCache)">
              <span>加载本地缓存</span>
            </button>
            <button type="button" class="dropdown-item dropdown-item-danger" @click="runDropdownAction(clearCache)">
              <span>清空缓存工程</span>
              <kbd>Ctrl+Del</kbd>
            </button>
          </template>
        </div>
      </div>
    </div>

    <div class="divider" />

    <!-- 所有独立窗口工具下拉菜单 -->
    <div class="bar-group">
      <div class="dropdown-anchor">
        <button
          type="button"
          class="btn"
          :class="{ 'btn-open': activeDropdown === 'tools', 'btn-active': hasActiveToolWindow }"
          title="打开各项独立窗口工具"
          @click="toggleDropdown('tools', $event)"
        >
          <span style="margin-right: 10px;">工具</span>
          <span>
            <svg v-if="activeDropdown !== 'tools'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 272.59 177.2" style="width: 10px; height: 10px;">
              <path
              style="fill: #fff; stroke: #D4D4D4; stroke-miterlimit: 10; stroke-width: 31px;"
              d="M134.46,133.04L31.8,17.79s-9.12-2.85-13.67,1.44c-4.55,4.29-1.81,14.49-1.81,14.49l104.44,119.59s8.6,8.39,13.13,8.39c4.53,0,12.14-9.14,12.14-9.14l110.56-122.42s2.31-9.77-3.09-13.5c-4.85-3.34-13.88,1.7-13.88,1.7l-105.17,114.7Z"/>
            </svg>
            <svg v-if="activeDropdown === 'tools'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 272.59 177.2" style="width: 10px; height: 10px;">
              <path
              style="fill: #fff; stroke: #D4D4D4; stroke-miterlimit: 10; stroke-width: 31px;"
              d="M134.46,44.15L31.8,159.41s-9.12,2.85-13.67-1.44c-4.55-4.29-1.81-14.49-1.81-14.49L120.76,23.89s8.6-8.39,13.13-8.39c4.53,0,12.14,9.14,12.14,9.14l110.56,122.42s2.31,9.77-3.09,13.5c-4.85,3.34-13.88-1.7-13.88-1.7l-105.17-114.7Z"/>
            </svg>
          </span>
        </button>

        <div v-if="activeDropdown === 'tools'" class="dropdown-menu dropdown-menu-tools" @mousedown.stop @click.stop>
          <button
            type="button"
            class="dropdown-item"
            :class="{ active: store.showCreationTools }"
            @click="runDropdownAction(toggleCreationTools)"
          >
            <span class="dropdown-item-label">
              <span class="item-dot" :class="{ on: store.showCreationTools }" />
              高级创建工具
            </span>
            <kbd>Ctrl+;</kbd>
          </button>
          <button
            type="button"
            class="dropdown-item"
            :class="{ active: store.showCharArtGenerator }"
            @click="runDropdownAction(toggleCharArtGenerator)"
          >
            <span class="dropdown-item-label">
              <span class="item-dot" :class="{ on: store.showCharArtGenerator }" />
              字符字 / 字符画生成器
            </span>
            <kbd>Ctrl+'</kbd>
          </button>
          <button
            type="button"
            class="dropdown-item"
            :class="{ active: store.showAnimationBaker }"
            @click="runDropdownAction(toggleAnimationBaker)"
          >
            <span class="dropdown-item-label">
              <span class="item-dot" :class="{ on: store.showAnimationBaker }" />
              动画烘焙器
            </span>
            <kbd>Ctrl+B</kbd>
          </button>
          <button
            type="button"
            class="dropdown-item"
            :class="{ active: store.showTemplateManager }"
            @click="runDropdownAction(toggleTemplateManager)"
          >
            <span class="dropdown-item-label">
              <span class="item-dot" :class="{ on: store.showTemplateManager }" />
              弹幕模板管理器
            </span>
            <kbd>'</kbd>
          </button>
          <button
            type="button"
            class="dropdown-item"
            :class="{ active: store.showSpecialCharPicker }"
            @click="runDropdownAction(toggleSpecialCharPicker)"
          >
            <span class="dropdown-item-label">
              <span class="item-dot" :class="{ on: store.showSpecialCharPicker }" />
              特殊字符输入面板
            </span>
            <kbd>Ctrl+/</kbd>
          </button>

          <div class="dropdown-divider" />

          <button
            type="button"
            class="dropdown-item"
            :class="{ active: store.showHistoryPanel }"
            @click="runDropdownAction(toggleHistoryPanel)"
          >
            <span class="dropdown-item-label">
              <span class="item-dot" :class="{ on: store.showHistoryPanel }" />
              历史快照面板
            </span>
            <kbd>Ctrl+Shift+H</kbd>
          </button>
          <button
            type="button"
            class="dropdown-item"
            :class="{ active: store.showOutlineDrawer }"
            @click="runDropdownAction(toggleOutlineDrawer)"
          >
            <span class="dropdown-item-label">
              <span class="item-dot" :class="{ on: store.showOutlineDrawer }" />
              工程大纲
            </span>
            <kbd>Ctrl+F</kbd>
          </button>
          <button
            v-if="!store.InitializationPhase"
            type="button"
            class="dropdown-item"
            :class="{ active: store.showProjectManager }"
            @click="runDropdownAction(toggleProjectManager)"
          >
            <span class="dropdown-item-label">
              <span class="item-dot" :class="{ on: store.showProjectManager }" />
              工程管理
            </span>
            <kbd>`</kbd>
          </button>
        </div>
      </div>
    </div>

    <div class="divider" />

    <!-- 统一设置入口 -->
    <button
      type="button"
      class="btn"
      :class="{ 'btn-active': store.showSettingsPanel }"
      title="打开设置面板：编辑、播放器、时间轴辅助与 XML 体检导出 (Ctrl + ,)"
      @click="openSettingsTab()"
    >
      ⚙ 设置
    </button>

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
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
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

interface ShortcutEntry {
  keys: string
  desc: string
}

interface ShortcutSection {
  title: string
  items: ShortcutEntry[]
}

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
const shortcutSearchInputRef = ref<HTMLInputElement | null>(null)
const showShortcuts = ref(false)
const shortcutSearchQuery = ref('')
const shortcutSearchFocused = ref(false)
const pointerInsideShortcuts = ref(false)
const activeDropdown = ref<'more' | 'tools' | null>(null)
let shortcutsHideTimer: ReturnType<typeof setTimeout> | null = null
let lastMediaBlobUrl: string | null = null

const hasActiveToolWindow = computed(() =>
  store.showCreationTools ||
  store.showCharArtGenerator ||
  store.showAnimationBaker ||
  store.showTemplateManager ||
  store.showSpecialCharPicker ||
  store.showHistoryPanel ||
  store.showOutlineDrawer ||
  store.showProjectManager
)

const shortcutSections = computed<ShortcutSection[]>(() => {
  const projectItems: ShortcutEntry[] = [
    { keys: 'H（短按）', desc: '打开 / 关闭当前上下文帮助' },
    { keys: 'H（按住）', desc: '临时隐藏选中弹幕；松开恢复' },
    { keys: 'Shift + H（按住）', desc: '仅显示选中弹幕；松开恢复' },
    { keys: 'Space', desc: '播放 / 暂停' },
    { keys: '`', desc: '开启 / 关闭 工程管理' },
    { keys: "'", desc: '打开 / 关闭 弹幕模板管理器' },
    { keys: "Ctrl + '", desc: '打开 / 关闭 字符字 / 字符画生成器' },
    { keys: 'Ctrl + B', desc: '打开 / 关闭 动画烘焙器' },
    { keys: 'Ctrl + /', desc: '打开 / 关闭 特殊字符输入面板（输入框内可用）' },
    { keys: 'Ctrl + ,', desc: '打开 / 关闭 设置面板' },
    { keys: 'Ctrl + Shift + K', desc: '打开 / 关闭 XML 导出与发送前体检（设置面板）' },
    { keys: 'Ctrl + Shift + B', desc: '打开 / 关闭 M7 → BAS 高级弹幕导出面板' },
    { keys: 'Ctrl + Shift + I', desc: '打开 / 关闭 字幕 / 工程导入（SRT / LRC / ASS / EXO）' },
    { keys: 'Ctrl + Shift + H', desc: '打开 / 关闭 历史快照面板' },
    { keys: 'Ctrl + F', desc: '打开 / 聚焦 工程大纲与搜索抽屉' },
    {
      keys: 'Ctrl + S',
      desc: store.projectMode === 'folder'
        ? (nativeRuntime ? '保存文件夹工程' : '保存本地工程')
        : '导出工程 JSON'
    }
  ]

  if (nativeRuntime && store.projectMode === 'folder') {
    projectItems.push({ keys: 'Ctrl + Alt + S', desc: '保存并备份文件夹工程' })
  }
  if (store.projectMode === 'single') {
    projectItems.push(
      { keys: 'Ctrl + D', desc: '保存工程到本地缓存' },
      { keys: 'Ctrl + Delete', desc: '清空本地缓存工程' }
    )
  }

  projectItems.push(
    { keys: 'Ctrl + Shift + Delete', desc: '清空所有缓存' },
    { keys: 'Shift + Tab', desc: '手动刷新渲染缓存' },
    { keys: 'Ctrl + Alt + Space', desc: '开启录屏模式' },
    { keys: 'Escape', desc: '关闭录屏模式 / 弹窗' },
    { keys: 'Ctrl + Shift + R', desc: '刷新界面' }
  )

  return [
    {
      title: '工程与页面',
      items: projectItems
    },
    {
      title: '弹幕编辑',
      items: [
        { keys: ';', desc: '在当前播放头创建一条新弹幕' },
        { keys: 'Delete', desc: '删除当前选中的弹幕' },
        { keys: 'Ctrl + C', desc: '复制选中的弹幕' },
        { keys: 'Ctrl + Alt + C', desc: '复制当前帧的弹幕，保留当前状态' },
        { keys: 'Ctrl + V', desc: '粘贴弹幕' },
        { keys: 'Ctrl + A', desc: '全选弹幕' },
        { keys: 'Ctrl + R', desc: '反选弹幕' },
        { keys: 'Ctrl + Backspace', desc: '清空选择状态' },
        { keys: 'Ctrl + G', desc: '将选中弹幕编组（≥ 2 条）' },
        { keys: 'Ctrl + Shift + G', desc: '取消选中弹幕编组' },
        { keys: 'Alt + Click', desc: '在时间轴中单独选中编组内的单条弹幕' },
        { keys: 'Ctrl + Z', desc: '撤销' },
        { keys: 'Ctrl + Y', desc: '重做' },
        { keys: '[', desc: '将播放头移动到弹幕的开始位置' },
        { keys: ']', desc: '将播放头移动到弹幕的结束位置' },
        { keys: 'Shift + Enter', desc: '编辑文本字段时换行' },
        { keys: 'Enter', desc: '将弹幕数据写入' },
        { keys: '0', desc: '切换SEB应用范围' },
        { keys: '1', desc: '拾取定位工具' },
        { keys: '2', desc: '垂直居中工具' },
        { keys: '3', desc: '水平居中工具' },
        { keys: '4', desc: '水平镜像工具' },
        { keys: '5', desc: '垂直镜像工具' },
        { keys: '6', desc: '互换结束与起始坐标工具' },
        { keys: '7', desc: 'z轴旋转计算工具' },
        { keys: '8', desc: '行分隔工具' },
        { keys: '9', desc: '字分隔工具' },
        { keys: '\\', desc: '时间分割工具' },
        { keys: '/', desc: '展开高级工具面板' },
        { keys: 'Ctrl + ArrowDown', desc: '将起始坐标应用至结束坐标' },
        { keys: 'Ctrl + ArrowUp', desc: '将结束坐标应用至起始坐标' }
      ]
    },
    {
      title: '时间轴与播放头',
      items: [
        { keys: 'Ctrl + Drag / Click', desc: '多选弹幕' },
        { keys: 'ArrowLeft', desc: '按步长向左移动播放头' },
        { keys: 'ArrowRight', desc: '按步长向右移动播放头' },
        { keys: 'ArrowUp', desc: '向上移动视图，若有选中的弹幕则将其layer-1' },
        { keys: 'ArrowDown', desc: '向下移动视图，若有选中的弹幕则将其layer+1' },
        { keys: 'Ctrl + ArrowLeft', desc: '向左平移时间轴一半视图' },
        { keys: 'Ctrl + ArrowRight', desc: '向右平移时间轴一半视图' },
        { keys: 'Ctrl + Alt + ArrowLeft', desc: '向左平移时间轴 30 秒' },
        { keys: 'Ctrl + Alt + ArrowRight', desc: '向右平移时间轴 30 秒' },
        { keys: 'Ctrl + - / Alt + 滚轮', desc: '缩小时间轴视图' },
        { keys: 'Ctrl + = / Alt + 滚轮', desc: '放大时间轴视图' },
        { keys: 'M', desc: '在播放头添加标记（50ms 内已有标记则打开编辑）' },
        { keys: ', / .', desc: '跳转到上一个 / 下一个时间轴标记' },
        { keys: 'G', desc: '开启 / 关闭 BPM 节拍网格' },
        { keys: 'Shift + I / Shift + O', desc: '将当前播放头设为 A-B 循环起点 A / 终点 B' },
        { keys: 'L', desc: '开启 / 关闭 A-B 循环播放' },
        { keys: 'I', desc: '切换选中弹幕时是否高亮弹幕块背景' },
        { keys: 'O', desc: '切换时间轴轨道透明度' },
        { keys: 'P', desc: '按下时隐藏轨道' }
      ]
    },
    {
      title: '高级创建工具',
      items: [
        { keys: 'Ctrl + ;', desc: '唤出高级创建工具' },
        { keys: 'Delete', desc: '删除当前选中的预设' },
        { keys: '0', desc: '高级创建工具创建' },
        { keys: '1', desc: '高级创建工具面板写入' },
        { keys: '2', desc: '解析剪贴板中的弹幕并对应到高级创建工具面板起始参数' },
        { keys: '3', desc: '解析剪贴板中的弹幕并对应到高级创建工具面板结束参数' },
        { keys: '4', desc: '交换高级创建工具面板起始&结束参数' },
        { keys: '5', desc: '切换是否在创建后自动关闭面板' },
        { keys: '6', desc: '清空预设列表' },
        { keys: '7', desc: '切换高级创建工具面板写入模式' },
        { keys: '8', desc: '切换是否使用表达式' },
        { keys: '9', desc: '重置高级创建工具面板' }
      ]
    },
    {
      title: '弹幕模板管理器',
      items: [
        { keys: "'", desc: '打开 / 关闭弹幕模板管理器' },
        { keys: 'C', desc: '从选中弹幕创建模板' },
        { keys: 'R', desc: '刷新模板列表' },
        { keys: 'Delete', desc: '删除选中的模板' },
        { keys: 'Enter', desc: '插入选中的模板' },
        { keys: 'S', desc: '保存当前模板' },
        { keys: 'Escape', desc: '关闭模板管理器' }
      ]
    }
  ]
})

const filteredShortcutSections = computed<ShortcutSection[]>(() => {
  const raw = shortcutSearchQuery.value.trim().toLocaleLowerCase()
  if (!raw) return shortcutSections.value
  const tokens = raw.split(/\s+/).filter(Boolean)
  const matched: ShortcutSection[] = []
  for (const section of shortcutSections.value) {
    const titleLower = section.title.toLocaleLowerCase()
    const items = section.items.filter((item) => {
      const hay = `${titleLower} ${item.keys.toLocaleLowerCase()} ${item.desc.toLocaleLowerCase()}`
      return tokens.every((tok) => hay.includes(tok))
    })
    if (items.length > 0) {
      matched.push({ title: section.title, items })
    }
  }
  return matched
})

const totalFilteredShortcuts = computed(() =>
  filteredShortcutSections.value.reduce((sum, sec) => sum + sec.items.length, 0)
)

function revokePreviousMediaBlobUrl() {
  if (lastMediaBlobUrl) {
    URL.revokeObjectURL(lastMediaBlobUrl)
    lastMediaBlobUrl = null
  }
}

function toggleDropdown(kind: 'more' | 'tools', event?: MouseEvent) {
  activeDropdown.value = activeDropdown.value === kind ? null : kind
  ;(event?.currentTarget as HTMLElement | null)?.blur()
}

function closeDropdown() {
  activeDropdown.value = null
}

function runDropdownAction(action: () => void | Promise<void>) {
  closeDropdown()
  void action()
}

function onDocumentMouseDown(event: MouseEvent) {
  const target = event.target instanceof Element ? event.target : null
  if (activeDropdown.value && !target?.closest('.dropdown-anchor')) {
    closeDropdown()
  }
  if (showShortcuts.value && !target?.closest('.shortcuts-tooltip') && !target?.closest('.logo-container')) {
    shortcutSearchFocused.value = false
    pointerInsideShortcuts.value = false
    showShortcuts.value = false
  }
}

function onDocumentKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape' && activeDropdown.value) {
    closeDropdown()
  }
}

function hideShortcutsWithDelay() {
  if (shortcutSearchFocused.value) return
  if (shortcutsHideTimer) clearTimeout(shortcutsHideTimer)
  shortcutsHideTimer = setTimeout(() => {
    if (!shortcutSearchFocused.value && !pointerInsideShortcuts.value) {
      showShortcuts.value = false
    }
    shortcutsHideTimer = null
  }, 140)
}

function showShortcutsNow() {
  if (shortcutsHideTimer) {
    clearTimeout(shortcutsHideTimer)
    shortcutsHideTimer = null
  }
  showShortcuts.value = true
}

function onShortcutsMouseEnter() {
  pointerInsideShortcuts.value = true
  showShortcutsNow()
}

function onShortcutsMouseLeave() {
  pointerInsideShortcuts.value = false
  hideShortcutsWithDelay()
}

function onShortcutSearchFocus() {
  shortcutSearchFocused.value = true
  showShortcutsNow()
}

function onShortcutSearchBlur() {
  shortcutSearchFocused.value = false
  if (!pointerInsideShortcuts.value) {
    hideShortcutsWithDelay()
  }
}

function onShortcutSearchEsc() {
  if (shortcutSearchQuery.value) {
    shortcutSearchQuery.value = ''
    return
  }
  shortcutSearchFocused.value = false
  pointerInsideShortcuts.value = false
  shortcutSearchInputRef.value?.blur()
  showShortcuts.value = false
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

function closeExclusiveModals() {
  store.showSettingsPanel = false
  store.showCreationTools = false
  store.showCharArtGenerator = false
  store.showAnimationBaker = false
  store.showTemplateManager = false
  store.showSubtitleImporter = false
  store.showBasExport = false
}

function openSubtitleImporter() {
  closeExclusiveModals()
  store.showSubtitleImporter = true
}

function toggleCreationTools() {
  const next = !store.showCreationTools
  closeExclusiveModals()
  store.showCreationTools = next
  if (next) help.hide()
}

function toggleCharArtGenerator() {
  const next = !store.showCharArtGenerator
  closeExclusiveModals()
  store.showCharArtGenerator = next
  if (next) help.hide()
}

function toggleAnimationBaker() {
  const next = !store.showAnimationBaker
  closeExclusiveModals()
  store.showAnimationBaker = next
  if (next) help.hide()
}

function toggleTemplateManager() {
  const next = !store.showTemplateManager
  closeExclusiveModals()
  store.showTemplateManager = next
  if (next) help.hide()
}

function toggleSpecialCharPicker() {
  store.showSpecialCharPicker = !store.showSpecialCharPicker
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

function toggleProjectManager() {
  store.showProjectManager = !store.showProjectManager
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
  padding: 10px 14px;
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
  padding: 10px 12px;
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

.status-text {
  color: #9e9e9e;
  font-size: 12px;
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding-left: 2px;
}

/* ── 下拉菜单 ── */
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

.dropdown-menu-tools {
  min-width: 255px;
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

.dropdown-item.active {
  background: rgba(76, 175, 80, 0.16);
  color: #e8f5e9;
}

.dropdown-item-label {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.item-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #555;
  flex-shrink: 0;
}

.item-dot.on {
  background: #4caf50;
  box-shadow: 0 0 6px rgba(76, 175, 80, 0.85);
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
  padding: 0 16px 16px;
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

.shortcuts-header {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 0 10px;
  margin-bottom: 10px;
  background-color: #252525;
  border-bottom: 1px solid #444;
}

.shortcuts-header h3 {
  margin: 0;
  color: #fff;
  font-size: 16px;
  flex-shrink: 0;
}

.shortcuts-search-wrap {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
}

.shortcuts-search-input {
  width: 100%;
  box-sizing: border-box;
  padding: 5px 24px 5px 9px;
  border: 1px solid #4a4a4a;
  border-radius: 4px;
  background: #1a1a1a;
  color: #ececec;
  font-size: 12px;
  outline: none;
}

.shortcuts-search-input:focus {
  border-color: #64b5f6;
}

.shortcuts-search-clear {
  position: absolute;
  right: 4px;
  width: 18px;
  height: 18px;
  padding: 0;
  border: none;
  border-radius: 3px;
  background: transparent;
  color: #9a9a9a;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}

.shortcuts-search-clear:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
}

.shortcuts-match-count {
  font-size: 11.5px;
  color: #90caf9;
  white-space: nowrap;
  flex-shrink: 0;
}

.shortcuts-empty {
  padding: 20px 8px;
  text-align: center;
  font-size: 12.5px;
  color: #999;
}

.shortcuts-section {
  margin-bottom: 14px;
}

.shortcuts-section:last-child {
  margin-bottom: 0;
}

.shortcuts-section h4 {
  margin: 0 0 6px 0;
  color: #f1f1f1;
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
  border-radius: 3px;
}
</style>
