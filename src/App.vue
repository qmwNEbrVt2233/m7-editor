<template>
  <div class="app-container">
    <div v-if="editorReady" class="main-content">
      <div class="player-section">
        <Player />
      </div>
      <div v-if="!store.screenRecordingMode" class="toolbar-section">
        <ToolBar />
      </div>
      <div v-if="!store.screenRecordingMode" class="editor-section">
        <EditorPanel />
      </div>
    </div>
    <div
      v-if="editorReady && !store.screenRecordingMode"
      class="timeline-container"
      :style="{ height: timelineHeight + 'px' }"
      @mousedown="onTimelineDragStart"
    >
      <Timeline />
      <div class="timeline-resize-handle" @mousedown.stop="onResizeStart" />
    </div>

    <TopSidebar
      v-if="editorReady"
      @export-video="showVideoExport = true"
      @export-bas="openBasExportDialog"
    />
    <VideoExportDialog v-model:visible="showVideoExport" />
    <BasExportDialog
      :visible="editorReady && store.showBasExport && !store.screenRecordingMode"
      @update:visible="store.showBasExport = $event"
    />
    <SubtitleImportDialog
      :visible="editorReady && store.showSubtitleImporter && !store.screenRecordingMode"
      @update:visible="store.showSubtitleImporter = $event"
    />
    <SettingsPanel
      :visible="editorReady && store.showSettingsPanel && !store.screenRecordingMode"
      @update:visible="store.showSettingsPanel = $event"
    />

    <CreationTools
      :visible="editorReady && store.showCreationTools && !store.screenRecordingMode"
      @update:visible="store.showCreationTools = $event"
    />
    <CharArtGenerator
      :visible="editorReady && store.showCharArtGenerator && !store.screenRecordingMode"
      @update:visible="store.showCharArtGenerator = $event"
    />
    <AnimationBaker
      :visible="editorReady && store.showAnimationBaker && !store.screenRecordingMode"
      @update:visible="store.showAnimationBaker = $event"
    />
    <DanmakuTemplateManager v-if="editorReady && store.showTemplateManager && !store.screenRecordingMode" />
    <SpecialCharPicker
      :visible="editorReady && store.showSpecialCharPicker && !store.screenRecordingMode"
      @update:visible="store.showSpecialCharPicker = $event"
    />
    <HistoryPanel
      :visible="editorReady && store.showHistoryPanel && !store.screenRecordingMode"
      @update:visible="store.showHistoryPanel = $event"
    />
    <DanmakuOutlineDrawer
      ref="outlineDrawerRef"
      :visible="editorReady && store.showOutlineDrawer && !store.screenRecordingMode"
      @update:visible="store.showOutlineDrawer = $event"
    />

    <!-- 自动保存崩溃恢复非阻塞横幅 -->
    <Transition name="recovery-fade">
      <div
        v-if="store.pendingRecoverySnapshot && !store.screenRecordingMode"
        class="recovery-banner no-select"
        role="status"
      >
        <div class="recovery-info">
          <span class="recovery-icon">⚠</span>
          <span class="recovery-text">
            检测到未保存的自动保存进度：
            <strong>{{ store.pendingRecoverySnapshot.projectName || '未命名工程' }}</strong>
            （{{ store.pendingRecoverySnapshot.danmakuCount }} 条弹幕，保存于 {{ formatRecoveryTime(store.pendingRecoverySnapshot.savedAt) }}）
          </span>
        </div>
        <div class="recovery-actions">
          <button
            type="button"
            class="recovery-btn primary"
            :disabled="isRecovering"
            @click="handleRestoreRecovery"
          >
            {{ isRecovering ? '正在恢复...' : '恢复上次未保存进度' }}
          </button>
          <button
            type="button"
            class="recovery-btn"
            :disabled="isRecovering"
            @click="handleDismissRecovery"
          >
            忽略并清除
          </button>
        </div>
      </div>
    </Transition>

    <ProjectManager
      :visible="store.showProjectManager"
      @close="store.showProjectManager = false"
      @loaded="editorReady = true"
    />
    <About />
    <GlobalNotice />
  </div>
</template>

<script setup lang="ts">
import { ref, watch, onMounted, onUnmounted } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import Player from './components/player/Player.vue'
import VideoExportDialog from './components/dialogs/VideoExportDialog.vue'
import BasExportDialog from './components/dialogs/BasExportDialog.vue'
import SubtitleImportDialog from './components/dialogs/SubtitleImportDialog.vue'
import SettingsPanel from './components/preference/SettingsPanel.vue'
import TopSidebar from './components/layout/TopSideBar.vue'
import EditorPanel from './components/editor/editorPanel.vue'
import Timeline from './components/timeline/timeline.vue'
import ToolBar from './components/editor/ToolBar.vue'
import CreationTools from './components/creation/creationTools.vue'
import CharArtGenerator from './components/tools/CharArtGenerator.vue'
import AnimationBaker from './components/animation/AnimationBaker.vue'
import DanmakuTemplateManager from './components/tools/TemplateManager.vue'
import SpecialCharPicker from './components/tools/SpecialCharPicker.vue'
import HistoryPanel from './components/editor/HistoryPanel.vue'
import DanmakuOutlineDrawer from './components/editor/DanmakuOutlineDrawer.vue'
import About from './components/preference/about.vue'
import ProjectManager from './components/layout/projectManager.vue'
import GlobalNotice from './components/layout/GlobalNotice.vue'
import { useEditorStore } from './store/editor'
import { useNoticeStore } from './store/notice'
import { useHelpStore } from './store/help.ts'
import type { EditorApiMethod } from './core/editor/editorApi'
import { isTauriRuntime } from './platform/tauriBackend'
import {
  generateDanmakuDraftsFromAgentRules,
  type AgentCreationRequest
} from './utils/creation/danmakuGenerator'
import { runVideoFrameCaptureInRenderWindow } from './core/videoExport/exportCoordinator'

const store = useEditorStore()
const notice = useNoticeStore()
const help = useHelpStore()
const nativeRuntime = isTauriRuntime()
type McpCommandPayload = {
  requestId: string
  method: string
  params?: Record<string, unknown>
}
let stopMcpListener: (() => void) | null = null
let isUnmounted = false
let stopTimelineResize: (() => void) | null = null
let skippingProjectManager = false
let autoSaveTimer: ReturnType<typeof setInterval> | null = null
const showVideoExport = ref(false)
const editorReady = ref(!store.InitializationPhase)

function openBasExportDialog() {
  store.showSubtitleImporter = false
  store.showSettingsPanel = false
  store.showCreationTools = false
  store.showCharArtGenerator = false
  store.showAnimationBaker = false
  store.showTemplateManager = false
  store.showBasExport = true
  help.hide()
}
const isRecovering = ref(false)
const outlineDrawerRef = ref<InstanceType<typeof DanmakuOutlineDrawer> | null>(null)

function formatRecoveryTime(ts: number): string {
  const date = new Date(ts)
  if (Number.isNaN(date.getTime())) return '未知时间'
  const pad = (v: number) => String(v).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

async function handleRestoreRecovery() {
  if (isRecovering.value) return
  isRecovering.value = true
  try {
    const ok = await store.restorePendingRecovery()
    if (ok) {
      editorReady.value = true
    }
  } catch (error) {
    notice.alert(error instanceof Error ? error.message : String(error), 'error', '恢复自动保存失败', error)
  } finally {
    isRecovering.value = false
  }
}

async function handleDismissRecovery() {
  await store.clearAutoSaveRecovery()
  notice.log('[自动保存] 已忽略并清除上次恢复快照', 'info')
}

function restartAutoSaveTimer() {
  if (autoSaveTimer !== null) {
    clearInterval(autoSaveTimer)
    autoSaveTimer = null
  }
  if (!editorReady.value || store.autoSaveInterval === 'off') {
    return
  }
  const intervalMs = store.autoSaveInterval * 1000
  autoSaveTimer = setInterval(() => {
    void store.performAutoSaveIfDirty()
  }, intervalMs)
}

function getMaxTimelineHeight() {
  return Math.max(100, window.innerHeight - 120)
}

function clampTimelineHeight(height: number) {
  if (!Number.isFinite(height)) return 100
  return Math.max(100, Math.min(getMaxTimelineHeight(), height))
}

function computeDefaultTimelineHeight() {
  const scaledScreenHeight = (store.screenHeight * store.screenScale) / 100
  return clampTimelineHeight(window.innerHeight - scaledScreenHeight - 80)
}

function computeRecordingScreenScale() {
  const height = Math.max(1, store.screenHeight)
  const width = Math.max(1, store.screenWidth)
  return Math.max(10, Math.floor(Math.min(window.innerHeight / height, window.innerWidth / width) * 100))
}

const timelineHeight = ref(computeDefaultTimelineHeight())
const screenScaleBeforeRecording = ref(store.screenScale)
const currentTimeBeforeRecording = ref(store.currentTime)
const timeLineOffsetBeforeRecording = ref(store.timelineOffset)
const playbackRateBeforeRecording = ref(store.playbackRate)
const H_LONG_PRESS_MS = 150
const DANMAKU_VISIBILITY_EVENT = 'danmaku-selection-visibility'

async function handleMcpCommand(payload: McpCommandPayload) {
  const { requestId, method, params = {} } = payload
  let result: unknown = null
  let error: string | null = null
  let shouldReload = false
  try {
    if (method === 'editor.getState') {
      result = { ...store.getMcpEditorState(), ready: editorReady.value }
    } else if (method === 'editor.getFileSystemState') {
      result = await store.refreshFileSystemState()
    } else if (method === 'editor.checkFolderProjectPath') {
      if (typeof params.name !== 'string' || !params.name.trim()) {
        throw new Error('工程名称不能为空')
      }
      result = await store.checkFolderProjectPathState(
        params.name,
        typeof params.parentDir === 'string' ? params.parentDir : undefined
      )
    } else if (method === 'editor.createFolderProject') {
      if (typeof params.name !== 'string' || !params.name.trim()) {
        throw new Error('工程名称不能为空')
      }
      result = await store.createFolderProjectFromInput({
        name: params.name,
        parentDir: typeof params.parentDir === 'string' ? params.parentDir : undefined,
        fromCurrent: params.fromCurrent === true,
        fromProjectPath: typeof params.fromProjectPath === 'string' ? params.fromProjectPath : undefined,
        mediaPath: typeof params.mediaPath === 'string' ? params.mediaPath : undefined,
        copyMedia: typeof params.copyMedia === 'boolean' ? params.copyMedia : true,
        description: typeof params.description === 'string' ? params.description : ''
      })
      editorReady.value = true
    } else if (method === 'editor.loadFolderProject') {
      if (typeof params.projectPath !== 'string' || !params.projectPath.trim()) {
        throw new Error('工程路径不能为空')
      }
      result = await store.loadFolderProjectFromPath(params.projectPath)
      editorReady.value = true
    } else if (method === 'editor.importFolderProject') {
      if (typeof params.projectPath !== 'string' || !params.projectPath.trim()) {
        throw new Error('工程路径不能为空')
      }
      result = await store.importFolderProjectFromPath(params.projectPath)
      editorReady.value = true
    } else if (method === 'editor.editFolderProject') {
      if (typeof params.projectPath !== 'string' || !params.projectPath.trim()) {
        throw new Error('工程路径不能为空')
      }
      result = await store.editFolderProjectByInput({
        projectPath: params.projectPath,
        name: typeof params.name === 'string' ? params.name : undefined,
        newParentDir: typeof params.newParentDir === 'string' ? params.newParentDir : undefined,
        mediaUseExternalLink: typeof params.mediaUseExternalLink === 'boolean' ? params.mediaUseExternalLink : undefined,
        mediaExternalPath: typeof params.mediaExternalPath === 'string' ? params.mediaExternalPath : undefined,
        description: typeof params.description === 'string' ? params.description : undefined
      })
    } else if (method === 'editor.deleteFolderProject') {
      if (typeof params.projectPath !== 'string' || !params.projectPath.trim()) {
        throw new Error('工程路径不能为空')
      }
      result = await store.deleteFolderProjectByPath(params.projectPath, true)
    } else if (method === 'editor.importSingleProject') {
      if (typeof params.projectPath !== 'string' || !params.projectPath.trim()) {
        throw new Error('工程文件路径不能为空')
      }
      result = await store.importSingleProjectFromPath(params.projectPath)
      editorReady.value = true
    } else if (method === 'editor.importXmlDanmakus') {
      if (typeof params.xmlPath !== 'string' || !params.xmlPath.trim()) {
        throw new Error('XML 文件路径不能为空')
      }
      result = await store.importXmlFromPath(params.xmlPath)
      editorReady.value = true
    } else if (method === 'editor.skipFolderProject') {
      result = await store.skipProjectManager()
      editorReady.value = true
    } else if (method === 'editor.reloadApp') {
      await store.cancelVideoExport().catch(() => {})
      shouldReload = true
      notice.log('[MCP] 即将重新加载应用（历史快照与未保存状态将被清空）', 'warn')
      result = {
        ok: true,
        reloading: true,
        warning: '应用即将重载，所有内存历史快照和未保存的更改都会被清空'
      }
    } else if (method === 'editor.getDanmakus') {
      if (!editorReady.value) throw new Error('编辑器尚未加载工程')
      if (typeof params.outputPath === 'string' && params.outputPath.trim()) {
        result = await store.exportMcpDanmakusToFile({
          outputPath: params.outputPath,
          select: typeof params.select === 'string' ? params.select : undefined,
          ids: Array.isArray(params.ids) ? params.ids as string[] : undefined,
          offset: typeof params.offset === 'number' ? params.offset : undefined,
          limit: typeof params.limit === 'number' ? params.limit : undefined
        })
      } else {
        result = store.getMcpDanmakus(params as { select?: string; ids?: string[]; offset?: number; limit?: number; idsOnly?: boolean })
      }
    } else if (method === 'editor.getLogs') {
      result = store.getMcpLogs(params as { type?: string; offset?: number; limit?: number })
    } else if (method === 'editor.getHistorySnapshots') {
      if (!editorReady.value) throw new Error('编辑器尚未加载工程')
      result = store.getMcpHistorySnapshots()
    } else if (method === 'editor.getHistorySnapshot') {
      if (!editorReady.value) throw new Error('编辑器尚未加载工程')
      if (typeof params.snapshotId !== 'string' || !params.snapshotId) throw new Error('快照 ID 不能为空')
      if (typeof params.outputPath === 'string' && params.outputPath.trim()) {
        result = await store.exportMcpHistorySnapshotToFile(params.snapshotId, {
          outputPath: params.outputPath,
          offset: typeof params.offset === 'number' ? params.offset : undefined,
          limit: typeof params.limit === 'number' ? params.limit : undefined
        })
      } else {
        result = store.getMcpHistorySnapshot(params.snapshotId, params as { offset?: number; limit?: number })
      }
    } else if (method === 'editor.jumpToHistorySnapshot') {
      if (!editorReady.value) throw new Error('编辑器尚未加载工程')
      result = await store.jumpToHistorySnapshotForMcp(params as { snapshotId?: string; index?: number })
    } else if (method === 'editor.runPreflightCheck') {
      if (!editorReady.value) throw new Error('编辑器尚未加载工程')
      result = await store.runPreflightForMcp(params as {
        exportXmlAsRatio?: boolean
        exportXmlDurationOffsetEnabled?: boolean
        allowNegativeValues?: boolean
        densityWarningThreshold?: number
        outputPath?: string
      })
    } else if (method === 'editor.exportXml') {
      if (!editorReady.value) throw new Error('编辑器尚未加载工程')
      result = await store.exportXmlForMcp(params as {
        outputPath: string
        asRatio?: boolean
        durationOffsetEnabled?: boolean
        allowNegativeValues?: boolean
        strict?: boolean
      })
    } else if (method === 'editor.exportBas') {
      if (!editorReady.value) throw new Error('编辑器尚未加载工程')
      result = await store.exportBasForMcp(params as any)
    } else if (method === 'editor.importSubtitles') {
      if (!editorReady.value) throw new Error('编辑器尚未加载工程')
      result = await store.importSubtitlesForMcp(params as any)
    } else if (method === 'editor.manageGroups') {
      if (!editorReady.value) throw new Error('编辑器尚未加载工程')
      result = await store.manageGroupsForMcp(params as any)
    } else if (method === 'editor.manageTracks') {
      if (!editorReady.value) throw new Error('编辑器尚未加载工程')
      result = await store.manageTracksForMcp(params as any)
    } else if (method === 'editor.manageMarkers') {
      if (!editorReady.value) throw new Error('编辑器尚未加载工程')
      result = await store.manageMarkersForMcp(params as any)
    } else if (method === 'editor.manageBpm') {
      if (!editorReady.value) throw new Error('编辑器尚未加载工程')
      result = await store.manageBpmForMcp(params as any)
    } else if (method === 'editor.createDanmakusFromFile') {
      if (!editorReady.value) throw new Error('编辑器尚未加载工程，暂不能创建弹幕')
      if (typeof params.jsonPath !== 'string' || !params.jsonPath.trim()) {
        throw new Error('jsonPath 不能为空')
      }
      if (params.relativeToCurrentTime !== undefined) {
        throw new Error('不再支持 relativeToCurrentTime，请改为传入具体的 alignToTimeMs（毫秒）或省略以保留绝对 startTime')
      }
      if (
        params.alignToTimeMs !== undefined &&
        (typeof params.alignToTimeMs !== 'number' || !Number.isFinite(params.alignToTimeMs) || params.alignToTimeMs < 0)
      ) {
        throw new Error('alignToTimeMs 必须是非负有限数字')
      }
      const response = await store.createDanmakusFromJsonFileForMcp(
        params.jsonPath,
        params.alignToTimeMs as number | undefined
      )
      result = response
      reportMcpEditResult('@danmaku.create', response)
    } else if (method === 'editor.createGeneratedDanmakus') {
      if (!editorReady.value) throw new Error('编辑器尚未加载工程，暂不能创建弹幕')
      const input = params as AgentCreationRequest & { alignToTimeMs?: number; relativeToCurrentTime?: unknown }
      if (input.relativeToCurrentTime !== undefined) {
        throw new Error('不再支持 relativeToCurrentTime，请改为传入具体的 alignToTimeMs（毫秒）或省略以保留绝对 startTime')
      }
      if (
        input.alignToTimeMs !== undefined &&
        (typeof input.alignToTimeMs !== 'number' || !Number.isFinite(input.alignToTimeMs) || input.alignToTimeMs < 0)
      ) {
        throw new Error('alignToTimeMs 必须是非负有限数字')
      }
      const drafts = await generateDanmakuDraftsFromAgentRules(input, input.alignToTimeMs ?? 0, store.allowNegativeValues)
      const response = await store.applyFieldUpdate('@danmaku.create', {
        danmakus: drafts,
        ...(input.alignToTimeMs !== undefined ? { alignToTimeMs: input.alignToTimeMs } : {})
      }, { fromMcp: true })
      result = response
      reportMcpEditResult('@danmaku.create', response)
    } else if (method === 'editor.captureFrame') {
      if (!editorReady.value) throw new Error('编辑器尚未加载工程，暂不能获取画面')
      const rawTimes = Array.isArray(params.timesMs)
        ? params.timesMs
        : typeof params.timeMs === 'number'
          ? [params.timeMs]
          : null
      if (!rawTimes || rawTimes.length === 0 || rawTimes.length > 25) {
        throw new Error('截图时间参数无效（支持单帧 timeMs 或 1~25 帧 timesMs）')
      }
      const timesMs = rawTimes.map((t) => {
        if (typeof t !== 'number' || !Number.isFinite(t) || t < 0) {
          throw new Error('截图时间必须是非负有限数字')
        }
        return t
      })
      const isMulti = timesMs.length > 1
      const maxDimension = params.maxDimension ?? (isMulti ? 1600 : 1280)
      if (typeof maxDimension !== 'number' || !Number.isInteger(maxDimension)) {
        throw new Error('maxDimension 必须是整数')
      }
      const columns = params.columns !== undefined ? Number(params.columns) : undefined
      if (columns !== undefined && (!Number.isInteger(columns) || columns < 1 || columns > 10)) {
        throw new Error('columns 必须是 1~10 的整数')
      }
      const showTimestamp = typeof params.showTimestamp === 'boolean' ? params.showTimestamp : true
      notice.log(
        isMulti
          ? `MCP 正在渲染 ${timesMs.length} 帧网格拼图`
          : `MCP 正在渲染 ${Math.round(timesMs[0])} ms 的画面`,
        'info'
      )
      const frame = await runVideoFrameCaptureInRenderWindow({
        screenWidth: store.screenWidth,
        screenHeight: store.screenHeight,
        mediaDuration: store.mediaDuration,
        mediaUrl: store.mediaUrl,
        mediaFilePath: store.mediaUrl ? store.mediaFilePath : '',
        danmakus: store.danmakus
      }, {
        timesMs,
        ...(columns !== undefined ? { columns } : {}),
        showTimestamp,
        maxDimension
      }, maxDimension)
      result = frame
      notice.log(
        isMulti
          ? `MCP 已返回 ${frame.width}×${frame.height} 网格拼图（${timesMs.length} 帧）`
          : `MCP 已返回 ${frame.width}×${frame.height} 帧图像`,
        'success'
      )
    } else if (method === 'editor.measureText') {
      if (!editorReady.value) throw new Error('编辑器尚未加载工程，暂不能测量文字')
      const hasItems = Array.isArray(params.items)
      const items = hasItems
        ? params.items as Array<{ text: string; font?: string; size?: number; zRotate?: number; stroke?: boolean }>
        : [{
          text: params.text as string,
          font: params.font as string | undefined,
          size: params.size as number | undefined,
          zRotate: params.zRotate as number | undefined,
          stroke: params.stroke as boolean | undefined
        }]
      const measured = await store.measureTextForMcp(items)
      result = hasItems
        ? measured
        : { ...measured.items[0], screen: measured.screen }
    } else if (method === 'editor.saveFolderProject' || method === 'editor.backupFolderProject') {
      if (!editorReady.value) throw new Error('编辑器尚未加载工程')
      result = await store.saveFolderProjectForMcp(method === 'editor.backupFolderProject')
    } else if (method === 'editor.exportVideo') {
      if (!editorReady.value) throw new Error('编辑器尚未加载工程，暂不能导出视频')
      result = await store.exportVideoForMcp(params as any)
    } else if (method === 'editor.getVideoExportStatus') {
      result = await store.getVideoExportStatusForMcp(params as any)
    } else if (method === 'editor.cancelVideoExport') {
      result = await store.cancelVideoExportForMcp(params as any)
    } else if (method === 'editor.applyFieldUpdate') {
      if (!editorReady.value) throw new Error('编辑器尚未加载工程，暂不能编辑')
      if (typeof params.field !== 'string' || !params.field) throw new Error('字段或操作名称不能为空')
      const field = params.field
      const response = await store.applyFieldUpdate(field, params.method as EditorApiMethod, {
        fromMcp: true,
        ...(typeof params.select === 'string' ? { select: params.select } : {}),
        ...(Array.isArray(params.ids) ? { ids: params.ids as string[] } : {}),
        ...(typeof params.allowNegative === 'boolean' ? { allowNegative: params.allowNegative } : {})
      })
      result = response
      reportMcpEditResult(field, response)
    } else {
      throw new Error('不支持的编辑器桥接方法：' + method)
    }
  } catch (cause) {
    error = cause instanceof Error ? cause.message : String(cause)
    notice.alert('MCP：' + error, 'warn')
  }

  try {
    await invoke('complete_mcp_request', { requestId, result, error })
  } catch (cause) {
    console.error('[MCP] 返回编辑器操作结果失败:', cause)
  }

  if (shouldReload && !error) {
    await invoke('set_mcp_frontend_ready', { ready: false }).catch(() => {})
    window.location.reload()
  }
}

function reportMcpEditResult(field: string, response: Awaited<ReturnType<typeof store.applyFieldUpdate>>) {
  if (!response.ok) {
    notice.alert('MCP 编辑失败：' + response.message, 'warn')
    return
  }

  response.warnings.forEach((warning) => notice.alert('MCP：' + warning, 'warn'))
  const summary = field === '@selection.filter'
    ? 'MCP 筛选完成：当前选中 ' + response.selectedIds.length + ' 条弹幕'
    : field === '@editor.settings'
      ? 'MCP 已更新画布或层数设置'
      : field === '@danmaku.create'
        ? 'MCP 已创建 ' + response.createdIds.length + ' 条弹幕'
        : 'MCP 编辑完成：修改 ' + response.changedIds.length + ' 条，新增 ' + response.createdIds.length + ' 条弹幕'
  if (response.changedIds.length || response.createdIds.length || field === '@selection.filter' || field.startsWith('@history.') || field.startsWith('@editor.')) {
    notice.log(summary, 'success')
  }
}

type DanmakuVisibilityMode = 'hide' | 'only'

let activeHMode: DanmakuVisibilityMode | null = null
let hPressTimer: ReturnType<typeof setTimeout> | null = null
let hPressWasLong = false
let hPressCanShowHelp = false
let hPressCanApplyVisibility = false

function isTextEditingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }

  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable ||
    Boolean(target.closest('[contenteditable="true"], [contenteditable=""]'))
  )
}

function canApplyDanmakuVisibilityShortcut() {
  return (
    editorReady.value &&
    store.selectedIds.length > 0 &&
    !store.screenRecordingMode &&
    !store.showCreationTools &&
    !store.showCharArtGenerator &&
    !store.showAnimationBaker &&
    !store.showProjectManager &&
    !store.showTemplateManager &&
    !store.showBasExport &&
    !store.showSubtitleImporter &&
    !store.showSettingsPanel &&
    !help.isVisible &&
    !notice.isVisible &&
    !isTextEditingTarget(document.activeElement)
  )
}

function dispatchDanmakuVisibility(mode: DanmakuVisibilityMode | null) {
  window.dispatchEvent(new CustomEvent(DANMAKU_VISIBILITY_EVENT, { detail: mode }))
}

function beginHPress(event: KeyboardEvent) {
  if (activeHMode !== null) {
    return
  }

  activeHMode = event.shiftKey ? 'only' : 'hide'
  hPressWasLong = false
  hPressCanShowHelp = !event.shiftKey && !store.screenRecordingMode
  hPressCanApplyVisibility = canApplyDanmakuVisibilityShortcut()
  hPressTimer = setTimeout(() => {
    hPressWasLong = true
    if (hPressCanApplyVisibility && canApplyDanmakuVisibilityShortcut()) {
      dispatchDanmakuVisibility(activeHMode)
    }
  }, H_LONG_PRESS_MS)
}

function showContextualHelp() {
  if (store.showBasExport) {
    if (!help.isVisible) {
      help.show('import-export-bas')
    } else {
      help.hide()
    }
    return
  }

  if (store.showProjectManager) {
    if (!help.isVisible) {
      help.show('interface-project-manager')
    } else {
      help.hide()
    }
    return
  }

  if (store.showTemplateManager) {
    if (!help.isVisible) {
      help.show('interface-template-manager')
    } else {
      help.hide()
    }
    return
  }

  if (store.showCreationTools) {
    if (!help.isVisible) {
      help.show('interface-creation')
    } else {
      help.hide()
    }
    return
  }

  if (store.showCharArtGenerator) {
    if (!help.isVisible) {
      help.show('interface-char-art')
    } else {
      help.hide()
    }
    return
  }

  if (store.showSubtitleImporter) {
    if (!help.isVisible) {
      help.show('import-export-subtitles')
    } else {
      help.hide()
    }
    return
  }

  if (store.showSettingsPanel) {
    if (!help.isVisible) {
      const sectionByTab = {
        general: 'interface-config',
        player: 'interface-player',
        timeline: 'interface-timeline-rhythm',
        'xml-export': 'interface-preflight'
      } as const
      help.show(sectionByTab[store.activeSettingsTab] || 'interface-config')
    } else {
      help.hide()
    }
    return
  }

  if (store.showAnimationBaker) {
    if (!help.isVisible) {
      help.show('interface-animation-baker')
    } else {
      help.hide()
    }
    return
  }

  if (store.showSpecialCharPicker) {
    if (!help.isVisible) {
      help.show('interface-special-chars')
    } else {
      help.hide()
    }
    return
  }

  if (store.showHistoryPanel || store.showOutlineDrawer) {
    if (!help.isVisible) {
      help.show('interface-history-outline')
    } else {
      help.hide()
    }
    return
  }

  if (store.selectedIds.length !== 0) {
    if (!help.isVisible) {
      help.show('interface-editor')
    } else {
      help.hide()
    }
    return
  }

  help.toggle()
}

function handleKeyUp(event: KeyboardEvent) {
  if (event.code !== 'KeyH' || activeHMode === null) {
    return
  }

  if (hPressTimer) {
    clearTimeout(hPressTimer)
    hPressTimer = null
  }

  const wasLong = hPressWasLong
  const canShowHelp = hPressCanShowHelp
  activeHMode = null
  hPressWasLong = false
  hPressCanShowHelp = false
  hPressCanApplyVisibility = false

  if (wasLong) {
    dispatchDanmakuVisibility(null)
  } else if (canShowHelp) {
    showContextualHelp()
  }
}

function handleWindowBlur() {
  if (hPressTimer) {
    clearTimeout(hPressTimer)
    hPressTimer = null
  }
  if (hPressWasLong) {
    dispatchDanmakuVisibility(null)
  }
  activeHMode = null
  hPressWasLong = false
  hPressCanShowHelp = false
  hPressCanApplyVisibility = false
}

// 全局快捷键
async function handleKeyDown(e: KeyboardEvent) {
  if (e.isComposing || e.keyCode === 229) {
    return
  }

  const isCtrl = e.ctrlKey || e.metaKey
  const isAlt = e.altKey
  const isShift = e.shiftKey
  const lowerKey = e.key.toLowerCase()

  if (notice.isVisible) {
    return
  }

  // Ctrl+S 保存当前工程（或单文件模式下导出 JSON），即使焦点在输入框内也拦截浏览器默认保存网页
  if ((e.code === 'KeyS' || lowerKey === 's') && isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    if (
      editorReady.value &&
      !store.showProjectManager &&
      !store.showTemplateManager &&
      !help.isVisible &&
      !store.showCreationTools &&
      !store.showCharArtGenerator &&
      !store.showBasExport &&
      !store.showSubtitleImporter &&
      !store.showSettingsPanel &&
      !store.showAnimationBaker
    ) {
      if (isTextEditingTarget(e.target) && e.target instanceof HTMLElement) {
        e.target.blur()
      }
      void store.downloadProject()
    }
    return
  }

  // Ctrl+/ 开关特殊字符输入面板，即使焦点在输入框内也可用
  if ((e.code === 'Slash' || e.key === '/') && isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    if (editorReady.value && !store.screenRecordingMode && !store.showProjectManager && !help.isVisible) {
      store.showSpecialCharPicker = !store.showSpecialCharPicker
    }
    return
  }

  // Esc 优先关闭特殊字符面板（即使焦点不在面板内）
  if (e.key === 'Escape' && store.showSpecialCharPicker && !help.isVisible) {
    e.preventDefault()
    store.showSpecialCharPicker = false
    return
  }

  // Ctrl+, 打开 / 关闭 设置面板（输入框聚焦时同样支持快速开关）
  if ((e.code === 'Comma' || e.key === ',') && isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    if (editorReady.value && !store.screenRecordingMode && !store.showProjectManager) {
      if (store.showSettingsPanel) {
        store.closeSettingsPanel()
      } else {
        store.openSettingsPanel()
        help.hide()
      }
    }
    return
  }

  // Esc 关闭字幕导入 / 设置面板（含 XML 导出与体检，输入框聚焦时也可直接关闭，避免 select 下拉被误拦截）
  if (e.key === 'Escape' && !help.isVisible && !(e.target instanceof HTMLSelectElement)) {
    if (store.showSubtitleImporter) {
      e.preventDefault()
      store.showSubtitleImporter = false
      return
    }
    if (store.showSettingsPanel) {
      e.preventDefault()
      store.closeSettingsPanel()
      return
    }
  }

  // Esc 关闭历史快照面板或工程大纲抽屉（即使焦点在抽屉的搜索输入框内）
  if (e.key === 'Escape' && (store.showOutlineDrawer || store.showHistoryPanel) && !help.isVisible) {
    e.preventDefault()
    store.showOutlineDrawer = false
    store.showHistoryPanel = false
    return
  }

  // Ctrl+F 打开 / 聚焦 工程大纲与搜索抽屉（当大纲已打开时即使在搜索框内也可重新聚焦）
  if ((e.code === 'KeyF' || lowerKey === 'f') && isCtrl && !isAlt && !isShift) {
    if (
      editorReady.value &&
      !store.screenRecordingMode &&
      !store.showProjectManager &&
      !store.showTemplateManager &&
      !store.showCreationTools &&
      !store.showCharArtGenerator &&
      !store.showAnimationBaker &&
      !store.showBasExport &&
      !store.showSubtitleImporter &&
      !store.showSettingsPanel &&
      !help.isVisible
    ) {
      if (store.showOutlineDrawer) {
        e.preventDefault()
        outlineDrawerRef.value?.focusSearchInput()
        return
      }
      if (!isTextEditingTarget(e.target)) {
        e.preventDefault()
        store.showHistoryPanel = false
        store.showOutlineDrawer = true
        return
      }
    }
  }

  if (isTextEditingTarget(e.target)) {
    return
  }

  // Ctrl+Shift+H 打开 / 关闭 历史快照面板
  if ((e.code === 'KeyH' || lowerKey === 'h') && isCtrl && !isAlt && isShift) {
    if (
      editorReady.value &&
      !store.screenRecordingMode &&
      !store.showProjectManager &&
      !store.showTemplateManager &&
      !store.showCreationTools &&
      !store.showCharArtGenerator &&
      !store.showAnimationBaker &&
      !store.showBasExport &&
      !store.showSubtitleImporter &&
      !store.showSettingsPanel &&
      !help.isVisible
    ) {
      e.preventDefault()
      store.showOutlineDrawer = false
      store.showHistoryPanel = !store.showHistoryPanel
      return
    }
  }

  if (e.code === 'Backquote' && !isCtrl && !isAlt && !isShift && !store.InitializationPhase) {
    e.preventDefault()
    store.showProjectManager = !store.showProjectManager
    return
  }

  if ((e.code === 'KeyR' && isCtrl && !isAlt && isShift) || (e.key === 'F5' && isCtrl && !isAlt && !isShift)) {
    e.preventDefault()
    if (store.InitializationPhase) {
      return
    }
    if (store.hasUnsavedWorkspaceChanges()) {
      const confirmed = await notice.confirm('确定要重载页面吗？这将丢失未保存的进度')
      if (!confirmed) {
        return
      }
    }
    window.location.reload()
    return
  }

  if (e.code === 'KeyH' && !isCtrl && !isAlt) {
    e.preventDefault()
    if (!e.repeat) {
      if (canApplyDanmakuVisibilityShortcut()) {
        beginHPress(e)
      } else {
        showContextualHelp()
      }
    }
    return
  }

  if (e.key === 'Escape' && help.isVisible) {
    e.preventDefault()
    help.hide()
    return
  }

  if (!editorReady.value) {
    if (e.key === 'Escape' && store.showProjectManager && store.InitializationPhase && !skippingProjectManager) {
      e.preventDefault()
      skippingProjectManager = true
      try {
        await store.skipProjectManager()
        editorReady.value = true
      } catch (error) {
        notice.alert(error instanceof Error ? error.message : String(error), 'error', '跳过工程失败', error)
      } finally {
        skippingProjectManager = false
      }
    }
    return
  }

  if ((e.code === 'KeyB' || lowerKey === 'b') && isCtrl && !isAlt && isShift && !store.screenRecordingMode && !store.showProjectManager) {
    e.preventDefault()
    const nextVisible = !store.showBasExport
    store.showBasExport = nextVisible
    if (nextVisible) {
      store.showSubtitleImporter = false
      store.showSettingsPanel = false
      store.showCreationTools = false
      store.showCharArtGenerator = false
      store.showAnimationBaker = false
      store.showTemplateManager = false
      help.hide()
    }
    return
  }

  if (e.key === 'Escape' && store.showBasExport) {
    e.preventDefault()
    store.showBasExport = false
    return
  }

  if (e.key === "'" && !isCtrl && !isAlt && !isShift && !store.screenRecordingMode && !store.showProjectManager) {
    e.preventDefault()
    store.showTemplateManager = !store.showTemplateManager
    store.showCreationTools = false
    store.showCharArtGenerator = false
    store.showSubtitleImporter = false
    store.showSettingsPanel = false
    store.showAnimationBaker = false
    store.showBasExport = false
    help.hide()
    return
  }

  if (e.code === 'Quote' && isCtrl && !isAlt && !isShift && !store.screenRecordingMode && !store.showProjectManager) {
    e.preventDefault()
    store.showCharArtGenerator = !store.showCharArtGenerator
    store.showCreationTools = false
    store.showAnimationBaker = false
    store.showTemplateManager = false
    store.showSubtitleImporter = false
    store.showSettingsPanel = false
    store.showBasExport = false
    help.hide()
    return
  }

  if ((e.code === 'KeyB' || lowerKey === 'b') && isCtrl && !isAlt && !isShift && !store.screenRecordingMode && !store.showProjectManager) {
    e.preventDefault()
    store.showAnimationBaker = !store.showAnimationBaker
    store.showCreationTools = false
    store.showCharArtGenerator = false
    store.showTemplateManager = false
    store.showSubtitleImporter = false
    store.showSettingsPanel = false
    store.showBasExport = false
    help.hide()
    return
  }

  if ((e.code === 'KeyI' || lowerKey === 'i') && isCtrl && !isAlt && isShift && !store.screenRecordingMode && !store.showProjectManager && !help.isVisible) {
    e.preventDefault()
    const nextVisible = !store.showSubtitleImporter
    store.showSubtitleImporter = nextVisible
    if (nextVisible) {
      store.showSettingsPanel = false
      store.showCreationTools = false
      store.showCharArtGenerator = false
      store.showAnimationBaker = false
      store.showTemplateManager = false
      store.showBasExport = false
    }
    return
  }

  if ((e.code === 'KeyK' || lowerKey === 'k') && isCtrl && !isAlt && isShift && !store.screenRecordingMode && !store.showProjectManager && !help.isVisible) {
    e.preventDefault()
    if (store.showSettingsPanel && store.activeSettingsTab === 'xml-export') {
      store.closeSettingsPanel()
    } else {
      store.openSettingsPanel('xml-export')
    }
    return
  }

  if (e.key === 'Escape' && store.showProjectManager) {
    e.preventDefault()
    if (store.InitializationPhase) {
      if (skippingProjectManager) return
      skippingProjectManager = true
      try {
        await store.skipProjectManager()
        editorReady.value = true
      } catch (error) {
        notice.alert(error instanceof Error ? error.message : String(error), 'error', '跳过工程失败', error)
      } finally {
        skippingProjectManager = false
      }
    } else {
      store.showProjectManager = false
    }
    return
  }

  if (e.key === 'Escape' && store.showTemplateManager) {
    e.preventDefault()
    store.showTemplateManager = false
    return
  }

  if (e.code === 'Semicolon' && isCtrl && !isAlt && !isShift && !store.screenRecordingMode && !store.showProjectManager) {
    e.preventDefault()
    store.showCreationTools = !store.showCreationTools
    store.showCharArtGenerator = false
    store.showAnimationBaker = false
    store.showTemplateManager = false
    store.showSubtitleImporter = false
    store.showSettingsPanel = false
    store.showBasExport = false
    help.hide()
    return
  }

  if (e.code === 'Escape' && store.showCharArtGenerator) {
    e.preventDefault()
    if (help.isVisible) {
      help.hide()
      return
    }
    store.showCharArtGenerator = false
    return
  }

  if (e.code === 'Escape' && store.showAnimationBaker) {
    e.preventDefault()
    if (help.isVisible) {
      help.hide()
      return
    }
    store.showAnimationBaker = false
    return
  }

  if (e.code === 'Escape' && store.showCreationTools) {
    e.preventDefault()
    if (help.isVisible) {
      help.hide()
      return
    }
    store.showCreationTools = false
    return
  }

  if (e.key === 'Escape' && store.screenRecordingMode) {
    e.preventDefault()
    const confirmed = await notice.confirm('确定要退出屏幕录制模式吗？')
    if (confirmed) {
      store.screenRecordingMode = false
      store.setPlaybackRate(playbackRateBeforeRecording.value)
      store.screenScale = screenScaleBeforeRecording.value
      store.setTime(currentTimeBeforeRecording.value)
      store.timelineOffset = timeLineOffsetBeforeRecording.value
      store.pausePlayback()
      notice.log('已退出录屏模式', 'success')
    }
    return
  }

  if (
    store.showProjectManager ||
    store.showTemplateManager ||
    store.showCharArtGenerator ||
    store.showAnimationBaker ||
    store.showBasExport ||
    store.showSubtitleImporter ||
    store.showSettingsPanel ||
    help.isVisible
  ) {
    return
  }

  const target = e.target instanceof HTMLElement ? e.target : null

  if (store.showCreationTools && target?.closest('.creation-tools-overlay')) {
    return
  }

  // 空格播放/暂停
  if (e.code === 'Space' && !isCtrl && !isAlt && !isShift && !store.screenRecordingMode) {
    e.preventDefault()
    if (store.showCreationTools) {
      return
    }
    if (store.playing) {
      store.pausePlayback()
      return
    } else {
      store.startPlayback()
      return
    }
  }
  
  if ((e.code === 'KeyS' || lowerKey === 's') && isCtrl && isAlt && !isShift && nativeRuntime) {
    e.preventDefault()
    void store.backupActiveFolderProject()
    return
  }

  // `ctrl+d` 保存工程
  if (lowerKey === 'd' && isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    store.saveToLocal()
    return
  }
  
  // `ctrl+del` 清空缓存工程
  if (e.key === 'Delete' && isCtrl && !isAlt && !isShift) {
    e.preventDefault()
    store.clearCache()
    return
  }

  // `ctrl+shift+del` 清空所有缓存
  if (e.key === 'Delete' && isCtrl && !isAlt && isShift) {
    e.preventDefault()
    const confirmed = await notice.confirm('确定要清空所有缓存吗？这将删除所有未保存的工程数据和预设，此操作不可撤销')
    if (confirmed) {
      localStorage.clear()
      notice.log('[快捷键] 清空所有缓存', 'success')
    }
    return
  }

  if (e.code === 'Space' && isCtrl && isAlt && !isShift) {
    e.preventDefault()
    if (!store.screenRecordingMode) {
      screenScaleBeforeRecording.value = store.screenScale
      currentTimeBeforeRecording.value = store.currentTime
      timeLineOffsetBeforeRecording.value = store.timelineOffset
      playbackRateBeforeRecording.value = store.playbackRate
      store.showCreationTools = false
      store.showCharArtGenerator = false
      store.showAnimationBaker = false
      store.showSpecialCharPicker = false
      store.showBasExport = false
      store.showSubtitleImporter = false
      store.showSettingsPanel = false
      store.showHistoryPanel = false
      store.showOutlineDrawer = false
      help.hide()
      store.screenRecordingMode = true
      store.setPlaybackRate(1)
    }
    store.setTime(0)
    store.screenScale = computeRecordingScreenScale()
    store.startPlayback()
  }
}

function handleWindowResize() {
  timelineHeight.value = clampTimelineHeight(timelineHeight.value)
  if (store.screenRecordingMode) {
    store.screenScale = computeRecordingScreenScale()
  }
}

onMounted(() => {
  isUnmounted = false
  if (nativeRuntime) {
    void listen<McpCommandPayload>('mcp-command', (event) => { void handleMcpCommand(event.payload) })
      .then(async (stop) => {
        if (isUnmounted) {
          stop()
          return
        }
        stopMcpListener = stop
        await invoke('set_mcp_frontend_ready', { ready: true })
      })
      .catch((error) => console.error('[MCP] 本机桥事件监听启动失败:', error))
  }
  store.initHistorySync()
  void store.checkPendingAutoSaveRecovery()
  restartAutoSaveTimer()
  void store.loadDanmakuTemplates().catch((error) => console.error('[模板] 加载失败:', error))
  void store.loadCreationToolPresets().catch((error) => console.error('[预设] 加载失败:', error))
  window.addEventListener('keydown', handleKeyDown)
  window.addEventListener('keyup', handleKeyUp)
  window.addEventListener('blur', handleWindowBlur)
  window.addEventListener('resize', handleWindowResize)
})

onUnmounted(() => {
  isUnmounted = true
  stopMcpListener?.()
  stopMcpListener = null
  stopTimelineResize?.()
  stopTimelineResize = null
  if (autoSaveTimer !== null) {
    clearInterval(autoSaveTimer)
    autoSaveTimer = null
  }
  if (nativeRuntime) void invoke('set_mcp_frontend_ready', { ready: false }).catch(() => {})
  if (hPressTimer) {
    clearTimeout(hPressTimer)
    hPressTimer = null
  }
  window.removeEventListener('keydown', handleKeyDown)
  window.removeEventListener('keyup', handleKeyUp)
  window.removeEventListener('blur', handleWindowBlur)
  window.removeEventListener('resize', handleWindowResize)
})

watch(
  () => !store.InitializationPhase,
  (ready) => {
    if (ready) {
      editorReady.value = true
    }
  },
  { immediate: true }
)

watch(
  () => [editorReady.value, store.autoSaveInterval] as const,
  () => {
    restartAutoSaveTimer()
  }
)

watch(
  () =>
    editorReady.value &&
    store.selectedIds.length > 0 &&
    !store.screenRecordingMode &&
    !store.showCreationTools &&
    !store.showCharArtGenerator &&
    !store.showAnimationBaker &&
    !store.showProjectManager &&
    !store.showTemplateManager &&
    !store.showBasExport &&
    !store.showSubtitleImporter &&
    !store.showSettingsPanel &&
    !help.isVisible &&
    !notice.isVisible,
  (available) => {
    if (!available) {
      hPressCanApplyVisibility = false
      if (hPressWasLong) {
        dispatchDanmakuVisibility(null)
      }
    }
  }
)

// 时间轴高度拖动
function onResizeStart(e: MouseEvent) {
  if (e.button !== 0) {
    return
  }
  e.preventDefault()
  stopTimelineResize?.()

  const startY = e.clientY
  const startHeight = timelineHeight.value

  function cleanup() {
    document.removeEventListener('mousemove', onMouseMove)
    document.removeEventListener('mouseup', cleanup)
    window.removeEventListener('blur', cleanup)
    if (stopTimelineResize === cleanup) {
      stopTimelineResize = null
    }
  }

  function onMouseMove(moveEvent: MouseEvent) {
    if ((moveEvent.buttons & 1) === 0) {
      cleanup()
      return
    }
    const delta = moveEvent.clientY - startY
    timelineHeight.value = clampTimelineHeight(startHeight - delta)
  }

  stopTimelineResize = cleanup
  document.addEventListener('mousemove', onMouseMove)
  document.addEventListener('mouseup', cleanup)
  window.addEventListener('blur', cleanup)
}

function onTimelineDragStart(e: MouseEvent) {
  if ((e.target as HTMLElement).closest('.timeline-resize-handle')) {
    return
  }
}

watch(
  () => [store.screenHeight, store.screenScale] as const,
  () => {
    timelineHeight.value = computeDefaultTimelineHeight()
  }
)
</script>

<style scoped>
.app-container {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100vh;
  background: #1a1a1a;
  color: #fff;
}

.main-content {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  background: #222;
  display: flex;
  flex-direction: row;
}

.player-section {
  flex: 1;
  min-width: 0;
  min-height: 0;
  position: relative;
  overflow: hidden;
  background: #222;
}

.toolbar-section {
  display: flex;
  flex-direction: row;
  padding: 8px;
  background-color: #1e1e1e; 
  border-left: 1px solid #333; 
  width: max-content;
  box-sizing: border-box;
  z-index: 12;
}

.editor-section {
  width: 350px;
  background: #1e1e1e;
  border-left: 1px solid #333;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  z-index: 12;
}

.timeline-container {
  position: relative;
  flex-shrink: 0;
  border-top: 1px solid #444;
  background: #1a1a1a;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.timeline-resize-handle {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 4px;
  background: #444;
  cursor: row-resize;
  transition: background 0.2s;
  z-index: 11;
}

.timeline-resize-handle:hover {
  background: #666;
}

.recovery-banner {
  position: fixed;
  top: 12px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 9500;
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  max-width: calc(100vw - 32px);
  padding: 10px 14px;
  background: #252525;
  border: 1px solid #ffb74d;
  border-left: 4px solid #ffb74d;
  border-radius: 6px;
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.65);
  color: #f0f0f0;
  font-size: 13px;
}

.recovery-info {
  display: flex;
  align-items: center;
  gap: 8px;
}

.recovery-icon {
  color: #ffb74d;
  font-size: 16px;
  line-height: 1;
}

.recovery-text strong {
  color: #64b5f6;
}

.recovery-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.recovery-btn {
  padding: 5px 12px;
  border-radius: 4px;
  border: 1px solid #484848;
  background: #333;
  color: #e0e0e0;
  font-size: 12px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.recovery-btn:hover:not(:disabled) {
  background: #404040;
  color: #fff;
}

.recovery-btn.primary {
  background: #2e7d32;
  border-color: #4caf50;
  color: #fff;
}

.recovery-btn.primary:hover:not(:disabled) {
  background: #388e3c;
}

.recovery-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.recovery-fade-enter-active,
.recovery-fade-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.recovery-fade-enter-from,
.recovery-fade-leave-to {
  opacity: 0;
  transform: translate(-50%, -10px);
}
</style>
