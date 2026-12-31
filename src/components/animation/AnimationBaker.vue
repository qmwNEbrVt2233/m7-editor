<template>
  <div
    v-if="visible"
    class="baker-overlay no-select"
    @mousedown.self="closePanel"
  >
    <section
      class="baker-modal"
      role="dialog"
      aria-modal="true"
      aria-label="动画烘焙器"
    >
      <!-- 顶部栏 -->
      <header class="modal-header">
        <div class="header-title-wrap">
          <h2>动画烘焙器</h2>
          <p>Ctrl + B 开关面板 · Escape 关闭 · 按 H 查看文档 · 单步可撤销提交</p>
        </div>

        <div class="mode-tabs" role="tablist" aria-label="烘焙模块">
          <button
            v-for="tab in BAKER_TABS"
            :key="tab.id"
            type="button"
            role="tab"
            class="mode-tab"
            :class="{ active: activeTab === tab.id }"
            :aria-selected="activeTab === tab.id"
            @click="selectTab(tab.id)"
          >
            <span class="mode-tab-title">{{ tab.label }}</span>
            <span class="mode-tab-sub">{{ tab.sub }}</span>
          </button>
        </div>

        <button class="icon-btn" type="button" @click="closePanel">关闭</button>
      </header>

      <!-- 主体双列布局 -->
      <div class="modal-body">
        <!-- 左侧：实时交互预览画布 + 播放头 + 统计与烘焙操作 -->
        <section class="stage-column">
          <div class="stage-toolbar">
            <span class="stage-hint-text">{{ activeStageHint }}</span>

            <div class="stage-toolbar-actions">
              <label class="inline-check compact-check" title="在预览中合成工程里未选中的其余弹幕，呈现提交后的完整最终画面">
                <input v-model="showProjectScene" type="checkbox" />
                <span>完整场景</span>
              </label>
              <label
                v-if="canShowOriginalGhost"
                class="inline-check compact-check"
                title="半透明叠加原始选中弹幕位置用于对比"
              >
                <input v-model="showOriginalGhost" type="checkbox" />
                <span>原位虚影</span>
              </label>
              <label class="inline-check compact-check" title="显示或隐藏路径节点、网格等编辑辅助线（取消勾选可查看纯净最终效果）">
                <input v-model="showStageGuides" type="checkbox" />
                <span>辅助线</span>
              </label>

              <template v-if="activeTab === 'bezier'">
                <label class="inline-check">
                  <input v-model="bezierOpts.closed" type="checkbox" />
                  <span>闭合回路</span>
                </label>
                <button type="button" class="mini-btn" @click="reverseBezierNodes">反转方向</button>
                <button
                  type="button"
                  class="mini-btn"
                  :disabled="bezierNodes.length <= 2 || selectedNodeIndex < 0"
                  @click="deleteSelectedBezierNode"
                >
                  删除节点
                </button>
                <button
                  v-if="bezierTargetMode === 'batch'"
                  type="button"
                  class="mini-btn"
                  @click="resetCameraPivotToCenter"
                >
                  锚点居中
                </button>
                <button type="button" class="mini-btn" @click="resetPathAndCamera">重置</button>
              </template>

              <template v-else-if="activeTab === 'audio'">
                <span v-if="audioState.loading" class="audio-badge loading">解码音频中…</span>
                <span v-else-if="audioState.decoded" class="audio-badge ready">
                  已解码 {{ Math.round(audioState.decoded.durationMs) }}ms · {{ audioState.decoded.sampleRate }}Hz
                </span>
                <span v-else-if="!store.mediaUrl" class="audio-badge warn">未加载媒体</span>
                <button
                  v-if="store.mediaUrl"
                  type="button"
                  class="mini-btn accent"
                  :disabled="audioState.loading"
                  @click="decodeCurrentMedia(true)"
                >
                  {{ audioState.loading ? '解码中…' : '重新分析' }}
                </button>
              </template>
            </div>
          </div>

          <div ref="stageViewportRef" class="stage-viewport">
            <div
              v-if="stageMetrics.screenDrawW > 0 && stageMetrics.screenDrawH > 0"
              class="stage-screen-layer"
              :style="stageScreenStyle"
            >
              <DanmakuPreviewSurface
                ref="previewSurfaceRef"
                :danmakus="finalPreviewDanmakus"
                :ghost-danmakus="previewGhostDanmakus"
                :ghost-opacity="0.24"
                :time-ms="previewCurrentMs"
                :screen-width="store.screenWidth"
                :screen-height="store.screenHeight"
                :display-scale="stageMetrics.scale"
                :active="visible && !showSelectionEmptyOverlay"
                @renderer-mode="activeRendererMode = $event"
              />
            </div>

            <canvas
              ref="stageCanvasRef"
              class="preview-canvas"
              :style="{ cursor: canvasCursor }"
              @pointerdown="onCanvasPointerDown"
              @pointermove="onCanvasPointerMove"
              @pointerup="onCanvasPointerUp"
              @pointerleave="onCanvasPointerLeave"
              @contextmenu.prevent="onCanvasContextMenu"
            />

            <div v-if="showSelectionEmptyOverlay" class="stage-empty-overlay">
              <p class="empty-title">请先选中至少一条弹幕</p>
              <p class="empty-sub">在时间轴或预览区选中弹幕后，即可在此实时预览并批量烘焙效果</p>
              <button
                v-if="activeTab === 'bezier' && bezierTargetMode === 'batch'"
                type="button"
                class="btn-secondary"
                @click="bezierTargetMode = 'create'"
              >
                或切换到「新建单条路径弹幕」
              </button>
            </div>

            <div v-else-if="activeTab === 'audio' && !store.mediaUrl" class="stage-empty-overlay">
              <p class="empty-title">当前工程尚未加载音频或视频媒体</p>
              <p class="empty-sub">请先点击顶边栏「文件 → 导入媒体」载入音频/视频文件，再使用音频律动烘焙</p>
            </div>

            <div v-else-if="activeTab === 'audio' && audioState.error" class="stage-empty-overlay">
              <p class="empty-title">音频解码失败</p>
              <p class="empty-sub">{{ audioState.error }}</p>
              <button type="button" class="btn-secondary" @click="decodeCurrentMedia(true)">重试解码</button>
            </div>
          </div>

          <!-- 播放头预览控制栏 -->
          <div class="scrubber-bar">
            <button
              type="button"
              class="mini-btn play-btn"
              :class="{ accent: previewPlaying }"
              @click="togglePreviewPlayback"
            >
              {{ previewPlaying ? '⏸ 暂停' : '▶ 预览' }}
            </button>
            <input
              v-model.number="previewProgress"
              type="range"
              min="0"
              max="1"
              step="0.001"
              class="scrubber-range"
              aria-label="预览进度"
              @input="onScrubberManualInput"
            />
            <span class="scrubber-time">
              {{ previewCurrentMs }} / {{ previewEndMs }} ms ({{ Math.round(previewProgress * 100) }}%)
            </span>
            <label class="inline-check compact-check">
              <input v-model="previewLoop" type="checkbox" />
              <span>循环</span>
            </label>
          </div>

          <!-- 警告条 -->
          <div v-if="activeWarnings.length > 0" class="warning-strip">
            <span>⚠ {{ activeWarnings[0] }}</span>
          </div>

          <!-- 底部统计与烘焙按钮 -->
          <footer class="stage-footer">
            <div class="stats-row">
              <span class="stat-pill">
                画布 <strong>{{ store.screenWidth }}×{{ store.screenHeight }}</strong>
              </span>
              <span class="stat-pill" :title="`当前预览与主播放器共享同一渲染设置：${activeRendererMode === 'webgl' ? 'WebGL2' : '浏览器 DOM'}`">
                渲染 <strong>{{ activeRendererMode === 'webgl' ? 'WebGL2' : 'DOM' }}</strong>
              </span>
              <span class="stat-pill">
                当前选中 <strong>{{ selectedDanmakus.length }}</strong> 条
              </span>
              <span
                class="stat-pill"
                :class="{
                  warn: estimatedOutputCount > 1500 && estimatedOutputCount <= 4000,
                  danger: estimatedOutputCount > 4000,
                  highlight: estimatedOutputCount > 0 && estimatedOutputCount <= 1500
                }"
              >
                预计输出 <strong>{{ estimatedOutputCount }}</strong> 条
              </span>
              <span v-if="activeTab === 'bezier'" class="stat-pill">
                路径长度 <strong>{{ Math.round(bezierArcLength) }}</strong> px
              </span>
              <span v-if="activeTab === 'bezier' && bezierTargetMode === 'batch' && estimatedOutputCount > 1500" class="stat-pill warn">
                数量较大，建议降低 FPS / 段数或开启合并静止帧
              </span>
            </div>

            <div class="footer-actions">
              <span v-if="statusMessage" class="status-hint" :class="statusTone">{{ statusMessage }}</span>
              <label class="inline-check compact-check">
                <input v-model="closeAfterBake" type="checkbox" />
                <span>烘焙后关闭</span>
              </label>
              <button
                type="button"
                class="btn-primary"
                :disabled="!canCommitBake"
                @click="handleCommitBake"
              >
                {{ bakeButtonLabel }}
              </button>
            </div>
          </footer>
        </section>

        <!-- 右侧：按标签切换的参数控制栏 -->
        <aside class="controls-column have-scrollbar">
          <!-- ═══ Tab 1: 路径与镜头烘焙（批量编辑 / 新建路径） ═══ -->
          <template v-if="activeTab === 'bezier'">
            <section class="control-card">
              <div class="card-header">
                <h3>作用模式与预设</h3>
                <button
                  v-if="bezierTargetMode === 'create'"
                  type="button"
                  class="link-btn"
                  :disabled="selectedDanmakus.length === 0"
                  title="复制当前选中弹幕的文本、字体、字号、颜色、描边、时间，并将路径起点对齐到该弹幕起点"
                  @click="loadBezierFromSelected"
                >
                  从选中弹幕载入样式
                </button>
                <span v-else class="card-badge">批量偏移 · 镜头 · 震屏</span>
              </div>
              <div class="card-body">
                <div class="segmented full">
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: bezierTargetMode === 'batch' }"
                    @click="bezierTargetMode = 'batch'"
                  >
                    批量编辑选中 ({{ selectedDanmakus.length }})
                  </button>
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: bezierTargetMode === 'create' }"
                    @click="bezierTargetMode = 'create'"
                  >
                    新建路径弹幕
                  </button>
                </div>

                <div class="preset-group-label">2D 镜头 / 震屏偏移预设</div>
                <div class="preset-grid">
                  <button
                    v-for="p in CAMERA_PATH_PRESETS"
                    :key="p.id"
                    type="button"
                    class="preset-btn"
                    :class="{ active: activeBezierPreset === p.id }"
                    @click="applyCameraPathPreset(p.id)"
                  >
                    {{ p.label }}
                  </button>
                </div>

                <div class="preset-group-label">贝塞尔几何路径预设</div>
                <div class="preset-grid">
                  <button
                    v-for="p in BEZIER_PRESETS"
                    :key="p.id"
                    type="button"
                    class="preset-btn"
                    :class="{ active: activeBezierPreset === p.id }"
                    @click="applyBezierPreset(p.id)"
                  >
                    {{ p.label }}
                  </button>
                </div>

                <div v-if="selectedBezierNode" class="selected-node-bar">
                  <span class="node-badge">
                    节点 #{{ selectedNodeIndex + 1 }}/{{ bezierNodes.length }}
                    {{ selectedNodeIndex === 0 && bezierTargetMode === 'batch' && batchPathOpts.pathMode === 'offset-start' ? '(0,0 基准)' : '' }}
                  </span>
                  <template v-if="bezierTargetMode === 'batch' && batchPathOpts.pathMode === 'offset-start' && selectedNodeIndex > 0">
                    <label class="inline-coord">
                      <span>ΔX</span>
                      <input
                        type="number"
                        step="5"
                        :value="Math.round(selectedBezierNode.x - bezierNodes[0].x)"
                        @change="updateSelectedNodeOffset('x', Number(($event.target as HTMLInputElement).value))"
                      />
                    </label>
                    <label class="inline-coord">
                      <span>ΔY</span>
                      <input
                        type="number"
                        step="5"
                        :value="Math.round(selectedBezierNode.y - bezierNodes[0].y)"
                        @change="updateSelectedNodeOffset('y', Number(($event.target as HTMLInputElement).value))"
                      />
                    </label>
                  </template>
                  <template v-else>
                    <label class="inline-coord">
                      <span>X</span>
                      <input
                        type="number"
                        step="5"
                        :value="Math.round(selectedBezierNode.x)"
                        @change="updateSelectedNodeAbsolute('x', Number(($event.target as HTMLInputElement).value))"
                      />
                    </label>
                    <label class="inline-coord">
                      <span>Y</span>
                      <input
                        type="number"
                        step="5"
                        :value="Math.round(selectedBezierNode.y)"
                        @change="updateSelectedNodeAbsolute('y', Number(($event.target as HTMLInputElement).value))"
                      />
                    </label>
                  </template>
                </div>
              </div>
            </section>

            <!-- 批量模式专属：路径映射与时间范围 -->
            <section v-if="bezierTargetMode === 'batch'" class="control-card">
              <div class="card-header">
                <h3>批量映射与时间范围</h3>
              </div>
              <div class="card-body">
                <div class="field-stack">
                  <span>路径映射方式</span>
                  <div class="segmented full compact">
                    <button
                      type="button"
                      class="seg-btn"
                      :class="{ active: batchPathOpts.pathMode === 'offset-start' }"
                      title="以路径起点 S 为 (0,0) 偏移基准，画出的路径即叠加到每条弹幕的坐标偏移量"
                      @click="batchPathOpts.pathMode = 'offset-start'"
                    >
                      坐标偏移
                    </button>
                    <button
                      type="button"
                      class="seg-btn"
                      :class="{ active: batchPathOpts.pathMode === 'group-follow' }"
                      title="保持选中弹幕编队相对位置，以选区中心沿路径行进"
                      @click="batchPathOpts.pathMode = 'group-follow'"
                    >
                      编队跟随
                    </button>
                    <button
                      type="button"
                      class="seg-btn"
                      :class="{ active: batchPathOpts.pathMode === 'absolute' }"
                      title="直接将每条选中弹幕的坐标覆写到路径上"
                      @click="batchPathOpts.pathMode = 'absolute'"
                    >
                      覆写路径
                    </button>
                  </div>
                </div>

                <div class="segmented full compact">
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: batchPathOpts.replaceSelected }"
                    @click="batchPathOpts.replaceSelected = true"
                  >
                    替换选中弹幕
                  </button>
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: !batchPathOpts.replaceSelected }"
                    @click="batchPathOpts.replaceSelected = false"
                  >
                    生成新副本
                  </button>
                </div>

                <div class="field-stack">
                  <span>时间范围</span>
                  <div class="segmented full compact">
                    <button
                      type="button"
                      class="seg-btn"
                      :class="{ active: batchPathOpts.timeSpanMode === 'selection' }"
                      @click="batchPathOpts.timeSpanMode = 'selection'"
                    >
                      统一选区
                    </button>
                    <button
                      type="button"
                      class="seg-btn"
                      :class="{ active: batchPathOpts.timeSpanMode === 'per-item' }"
                      @click="batchPathOpts.timeSpanMode = 'per-item'"
                    >
                      各弹幕周期
                    </button>
                    <button
                      type="button"
                      class="seg-btn"
                      :class="{ active: batchPathOpts.timeSpanMode === 'custom' }"
                      @click="batchPathOpts.timeSpanMode = 'custom'"
                    >
                      自定义区间
                    </button>
                  </div>
                </div>

                <div v-if="batchPathOpts.timeSpanMode === 'custom'" class="field-row two-col">
                  <label class="field-stack">
                    <span>起始时间 (ms)</span>
                    <input v-model.number="batchPathOpts.startMs" type="number" min="0" step="50" class="num-input" />
                  </label>
                  <label class="field-stack">
                    <span>结束时间 (ms)</span>
                    <input v-model.number="batchPathOpts.endMs" type="number" min="1" step="50" class="num-input" />
                  </label>
                </div>

                <label v-if="batchPathOpts.pathMode !== 'absolute'" class="inline-check">
                  <input v-model="batchPathOpts.preserveOriginalMotion" type="checkbox" />
                  <span>保留原弹幕运动轨迹（与偏移量叠加）</span>
                </label>
              </div>
            </section>

            <!-- 新建模式专属：单条弹幕样式与起止时间 -->
            <section v-else class="control-card">
              <div class="card-header">
                <h3>弹幕样式与时间</h3>
                <label class="inline-check compact-check">
                  <input v-model="bezierOpts.stroke" type="checkbox" />
                  <span>描边</span>
                </label>
              </div>
              <div class="card-body">
                <label class="field-stack">
                  <span>弹幕文本</span>
                  <input v-model="bezierOpts.text" type="text" class="text-input" placeholder="输入文本或符号，如 ★" />
                </label>

                <div class="field-row two-col">
                  <label class="field-stack">
                    <span>字体</span>
                    <input
                      v-model="bezierOpts.font"
                      type="text"
                      list="baker-font-list"
                      class="text-input"
                    />
                  </label>
                  <label class="field-stack">
                    <span>字号 (10~127)</span>
                    <input v-model.number="bezierOpts.size" type="number" min="10" max="127" class="num-input" />
                  </label>
                </div>

                <div class="field-row two-col">
                  <label class="field-stack">
                    <span>起始颜色</span>
                    <div class="color-pair">
                      <input :value="safeColorHex(bezierOpts.colorStart)" type="color" class="color-input" @input="bezierOpts.colorStart = ($event.target as HTMLInputElement).value.toUpperCase()" />
                      <input v-model="bezierOpts.colorStart" type="text" class="text-input mono compact-hex" />
                    </div>
                  </label>
                  <label class="field-stack">
                    <span>结束颜色</span>
                    <div class="color-pair">
                      <input :value="safeColorHex(bezierOpts.colorEnd)" type="color" class="color-input" @input="bezierOpts.colorEnd = ($event.target as HTMLInputElement).value.toUpperCase()" />
                      <input v-model="bezierOpts.colorEnd" type="text" class="text-input mono compact-hex" />
                    </div>
                  </label>
                </div>

                <div class="field-row two-col align-center">
                  <span class="field-label">色彩插值空间</span>
                  <div class="segmented compact">
                    <button
                      type="button"
                      class="seg-btn"
                      :class="{ active: bezierOpts.colorSpace === 'lab' }"
                      @click="bezierOpts.colorSpace = 'lab'"
                    >
                      CIE Lab（平滑）
                    </button>
                    <button
                      type="button"
                      class="seg-btn"
                      :class="{ active: bezierOpts.colorSpace === 'rgb' }"
                      @click="bezierOpts.colorSpace = 'rgb'"
                    >
                      RGB
                    </button>
                  </div>
                </div>

                <div class="field-row three-col">
                  <label class="field-stack">
                    <span>起始透明度</span>
                    <input v-model.number="bezierOpts.opacityFrom" type="number" min="0" max="1" step="0.05" class="num-input" />
                  </label>
                  <label class="field-stack">
                    <span>结束透明度</span>
                    <input v-model.number="bezierOpts.opacityTo" type="number" min="0" max="1" step="0.05" class="num-input" />
                  </label>
                  <label class="field-stack">
                    <span>起始 Layer</span>
                    <input v-model.number="bezierOpts.baseLayer" type="number" min="0" :max="maxLayerIndex" class="num-input" />
                  </label>
                </div>

                <div class="field-row two-col">
                  <label class="field-stack">
                    <div class="label-with-btn">
                      <span>起始时间 (ms)</span>
                      <button type="button" class="link-btn" @click="bezierOpts.startTime = Math.max(0, Math.round(store.currentTime))">
                        设为播放头
                      </button>
                    </div>
                    <input v-model.number="bezierOpts.startTime" type="number" min="0" step="50" class="num-input" />
                  </label>
                  <label class="field-stack">
                    <span>总时长 (ms)</span>
                    <input v-model.number="bezierOpts.totalDuration" type="number" min="20" max="600000" step="100" class="num-input" />
                  </label>
                </div>
              </div>
            </section>

            <!-- 通用：烘焙方案与采样密度 -->
            <section class="control-card">
              <div class="card-header">
                <h3>烘焙方案与采样密度</h3>
              </div>
              <div class="card-body">
                <div class="segmented full">
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: bezierOpts.bakeStyle === 'smooth' }"
                    title="相邻片段通过 M7 缓动无缝衔接"
                    @click="bezierOpts.bakeStyle = 'smooth'"
                  >
                    平滑运动分段
                  </button>
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: bezierOpts.bakeStyle === 'step' }"
                    title="每帧生成定格弹幕（start = end, moveDuration = 0），严格还原定格/自定义曲线"
                    @click="bezierOpts.bakeStyle = 'step'"
                  >
                    逐帧跳变定格
                  </button>
                </div>

                <div class="segmented full compact">
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: bezierOpts.samplingMetric === 'segments' }"
                    @click="bezierOpts.samplingMetric = 'segments'"
                  >
                    按分段数控制
                  </button>
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: bezierOpts.samplingMetric === 'fps' }"
                    @click="bezierOpts.samplingMetric = 'fps'"
                  >
                    按帧率 (FPS) 控制
                  </button>
                </div>

                <label v-if="bezierOpts.samplingMetric === 'segments'" class="slider-field">
                  <div class="slider-head">
                    <span>分段数量 (2~300)</span>
                    <span class="val-tag">{{ bezierOpts.segments }} 段</span>
                  </div>
                  <div class="slider-with-num">
                    <input v-model.number="bezierOpts.segments" type="range" min="2" max="300" step="1" />
                    <input v-model.number="bezierOpts.segments" type="number" min="2" max="300" class="num-input small" />
                  </div>
                </label>

                <div v-else class="field-stack">
                  <div class="slider-head">
                    <span>采样帧率 (FPS)</span>
                    <span class="val-tag">{{ bezierOpts.fps }} FPS</span>
                  </div>
                  <div class="segmented full compact">
                    <button
                      v-for="fps in FPS_CHOICES"
                      :key="fps"
                      type="button"
                      class="seg-btn"
                      :class="{ active: bezierOpts.fps === fps }"
                      @click="bezierOpts.fps = fps"
                    >
                      {{ fps }}
                    </button>
                  </div>
                </div>

                <label v-if="bezierOpts.bakeStyle === 'step'" class="inline-check">
                  <input v-model="bezierOpts.coalesceStaticFrames" type="checkbox" />
                  <span>合并相同静止帧（停顿段自动合并减少弹幕数）</span>
                </label>

                <label class="slider-field">
                  <div class="slider-head">
                    <span>接缝重叠 (ms，消除帧间闪烁)</span>
                    <span class="val-tag">{{ bezierOpts.seamOverlapMs }} ms</span>
                  </div>
                  <input v-model.number="bezierOpts.seamOverlapMs" type="range" min="0" max="50" step="1" />
                </label>
              </div>
            </section>

            <!-- 通用：可视化多段贝塞尔速度曲线 -->
            <section class="control-card">
              <div class="card-header">
                <h3>速度曲线（多段贝塞尔可视化编辑）</h3>
              </div>
              <div class="card-body">
                <SpeedCurveEditor
                  v-model="speedCurveNodes"
                  :playhead-progress="previewProgress"
                  :active-preset="activeSpeedCurvePreset"
                  @preset-applied="activeSpeedCurvePreset = $event"
                  @curve-edited="activeSpeedCurvePreset = ''"
                />
              </div>
            </section>

            <!-- 批量模式专属：镜头缩放 / 旋转与切线 -->
            <section v-if="bezierTargetMode === 'batch'" class="control-card">
              <div class="card-header">
                <h3>镜头缩放 / 旋转与切线</h3>
                <button type="button" class="link-btn" @click="resetCameraTransformsOnly">重置变换</button>
              </div>
              <div class="card-body">
                <div class="field-row two-col">
                  <label class="field-stack">
                    <span>缩放起点 (倍)</span>
                    <input v-model.number="batchPathOpts.zoomStart" type="number" min="0.1" max="6" step="0.05" class="num-input" />
                  </label>
                  <label class="field-stack">
                    <span>缩放终点 (倍)</span>
                    <input v-model.number="batchPathOpts.zoomEnd" type="number" min="0.1" max="6" step="0.05" class="num-input" />
                  </label>
                </div>

                <div class="field-row two-col">
                  <label class="field-stack">
                    <span>旋转起点 (°)</span>
                    <input v-model.number="batchPathOpts.rotStart" type="number" min="-720" max="720" step="5" class="num-input" />
                  </label>
                  <label class="field-stack">
                    <span>旋转终点 (°)</span>
                    <input v-model.number="batchPathOpts.rotEnd" type="number" min="-720" max="720" step="5" class="num-input" />
                  </label>
                </div>

                <div class="field-row two-col">
                  <label class="field-stack">
                    <span>变换锚点 X</span>
                    <input v-model.number="batchPathOpts.pivotX" type="number" step="10" class="num-input" />
                  </label>
                  <label class="field-stack">
                    <div class="label-with-btn">
                      <span>变换锚点 Y</span>
                      <div class="mini-links">
                        <button type="button" class="link-btn" @click="resetCameraPivotToCenter">画布</button>
                        <button type="button" class="link-btn" :disabled="selectedDanmakus.length === 0" @click="alignPivotToSelection">选区</button>
                      </div>
                    </div>
                    <input v-model.number="batchPathOpts.pivotY" type="number" step="10" class="num-input" />
                  </label>
                </div>

                <label class="inline-check">
                  <input v-model="batchPathOpts.autoRotateTangent" type="checkbox" />
                  <span>沿曲线切线叠加自动旋转</span>
                </label>

                <label v-if="batchPathOpts.autoRotateTangent" class="field-stack">
                  <span>切线角度偏移 (°)</span>
                  <input v-model.number="batchPathOpts.angleOffset" type="number" min="-360" max="360" step="5" class="num-input" />
                </label>
              </div>
            </section>

            <!-- 批量模式专属：程序化震屏 -->
            <section v-if="bezierTargetMode === 'batch'" class="control-card">
              <div class="card-header">
                <h3>程序化震屏（Shake 叠加）</h3>
                <div class="mini-links">
                  <button type="button" class="link-btn" @click="clearShakeParams">清零</button>
                  <button type="button" class="link-btn" @click="randomizeCameraSeed">随机种子</button>
                </div>
              </div>
              <div class="card-body">
                <div class="field-row three-col">
                  <label class="field-stack">
                    <span>振幅 X (px)</span>
                    <input v-model.number="batchPathOpts.shakeAmpX" type="number" min="0" max="300" step="2" class="num-input" />
                  </label>
                  <label class="field-stack">
                    <span>振幅 Y (px)</span>
                    <input v-model.number="batchPathOpts.shakeAmpY" type="number" min="0" max="300" step="2" class="num-input" />
                  </label>
                  <label class="field-stack">
                    <span>旋转抖动 (°)</span>
                    <input v-model.number="batchPathOpts.shakeRotDeg" type="number" min="0" max="90" step="0.5" class="num-input" />
                  </label>
                </div>

                <div class="field-row three-col">
                  <label class="field-stack">
                    <span>频率 (Hz)</span>
                    <input v-model.number="batchPathOpts.shakeFreqHz" type="number" min="0.5" max="60" step="1" class="num-input" />
                  </label>
                  <label class="field-stack">
                    <span>衰减包络</span>
                    <select v-model="batchPathOpts.shakeDecay" class="select-input">
                      <option value="none">无衰减</option>
                      <option value="exponential">指数衰减</option>
                      <option value="fade-in-out">渐入渐出</option>
                    </select>
                  </label>
                  <label class="field-stack">
                    <span>确定性种子</span>
                    <input v-model.number="batchPathOpts.shakeSeed" type="number" step="1" class="num-input" />
                  </label>
                </div>
              </div>
            </section>

            <!-- 新建模式专属：朝向与旋转 -->
            <section v-else class="control-card">
              <div class="card-header">
                <h3>朝向与旋转</h3>
              </div>
              <div class="card-body">
                <label class="inline-check">
                  <input v-model="bezierOpts.autoRotateTangent" type="checkbox" />
                  <span>沿曲线切线自动计算 zRotate</span>
                </label>
                <div class="field-row two-col">
                  <label class="field-stack">
                    <span>{{ bezierOpts.autoRotateTangent ? '切线角度偏移 (°)' : '固定 zRotate (°)' }}</span>
                    <input v-model.number="bezierOpts.angleOffset" type="number" min="-360" max="360" step="5" class="num-input" />
                  </label>
                  <label class="field-stack">
                    <span>yRotate (°)</span>
                    <input v-model.number="bezierOpts.yRotate" type="number" min="0" max="359" step="5" class="num-input" />
                  </label>
                </div>
              </div>
            </section>
          </template>

          <!-- ═══ Tab 3: 双层叠色渐变 ═══ -->
          <template v-else-if="activeTab === 'crossfade'">
            <section class="control-card">
              <div class="card-header">
                <h3>渐变模式与提交方式</h3>
              </div>
              <div class="card-body">
                <div class="segmented full">
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: crossfadeOpts.mode === 'two-color' }"
                    @click="crossfadeOpts.mode = 'two-color'"
                  >
                    双色叠层（2条/弹幕）
                  </button>
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: crossfadeOpts.mode === 'multi-stop' }"
                    @click="crossfadeOpts.mode = 'multi-stop'"
                  >
                    多色停靠点渐变
                  </button>
                </div>

                <div class="segmented full compact">
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: crossfadeOpts.replaceSelected }"
                    @click="crossfadeOpts.replaceSelected = true"
                  >
                    替换选中弹幕
                  </button>
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: !crossfadeOpts.replaceSelected }"
                    @click="crossfadeOpts.replaceSelected = false"
                  >
                    追加新副本
                  </button>
                </div>

                <label class="field-stack">
                  <span>双层叠加策略</span>
                  <select v-model="crossfadeOpts.strategy" class="select-input">
                    <option value="cover">实底覆盖（底层保不透明，顶层 0→目标透明度，无闪烁）</option>
                    <option value="crossfade">双向交叉淡化（底层淡出至 0 + 顶层淡入）</option>
                  </select>
                </label>
              </div>
            </section>

            <section v-if="crossfadeOpts.mode === 'two-color'" class="control-card">
              <div class="card-header">
                <h3>双色配置</h3>
              </div>
              <div class="card-body">
                <label class="inline-check">
                  <input v-model="crossfadeOpts.useSourceColorAsStart" type="checkbox" />
                  <span>使用原弹幕自身颜色作为起始底层色</span>
                </label>

                <div class="field-row two-col">
                  <label class="field-stack">
                    <span>起始色（底层）</span>
                    <div class="color-pair">
                      <input
                        v-model="crossfadeOpts.startColor"
                        type="color"
                        class="color-input"
                        :disabled="crossfadeOpts.useSourceColorAsStart"
                      />
                      <input
                        v-model="crossfadeOpts.startColor"
                        type="text"
                        class="text-input mono compact-hex"
                        :disabled="crossfadeOpts.useSourceColorAsStart"
                      />
                    </div>
                  </label>
                  <label class="field-stack">
                    <span>目标色（顶层，Layer + 1）</span>
                    <div class="color-pair">
                      <input v-model="crossfadeOpts.targetColor" type="color" class="color-input" />
                      <input v-model="crossfadeOpts.targetColor" type="text" class="text-input mono compact-hex" />
                    </div>
                  </label>
                </div>

                <div class="hint-box">
                  利用 M7 双层同轨叠色原理，每条源弹幕仅需 2 条弹幕（零帧爆炸），自动分配相邻 Layer 确保顶层严格渲染在底层之上，完整保留运动、旋转与时间。
                </div>
              </div>
            </section>

            <section v-else class="control-card">
              <div class="card-header">
                <h3>多色停靠点（{{ crossfadeOpts.colorStops.length }} 色）</h3>
                <button
                  type="button"
                  class="mini-btn accent"
                  :disabled="crossfadeOpts.colorStops.length >= 10"
                  @click="addColorStop"
                >
                  + 添加色标
                </button>
              </div>
              <div class="card-body">
                <div class="gradient-preview-strip" :style="{ background: multiStopCssGradient }" />

                <div class="quick-pills wrap">
                  <button type="button" class="mini-btn" @click="applyGradientPreset(['#FF4D6D', '#FFD166', '#06D6A0'])">霓虹三色</button>
                  <button type="button" class="mini-btn" @click="applyGradientPreset(['#FF6B6B', '#F7B267', '#F4845F', '#845EC2'])">日落余晖</button>
                  <button type="button" class="mini-btn" @click="applyGradientPreset(['#00F5D4', '#00BBF9', '#9B5DE5', '#F15BB5'])">赛博极光</button>
                  <button type="button" class="mini-btn" @click="applyGradientPreset(['#FF595E', '#FFCA3A', '#8AC926', '#1982C4', '#6A4C93'])">彩虹光谱</button>
                </div>

                <div class="stops-list">
                  <div v-for="(_stop, idx) in crossfadeOpts.colorStops" :key="idx" class="stop-row">
                    <span class="stop-idx">#{{ idx + 1 }}</span>
                    <input v-model="crossfadeOpts.colorStops[idx]" type="color" class="color-input" />
                    <input v-model="crossfadeOpts.colorStops[idx]" type="text" class="text-input mono compact-hex" />
                    <button
                      type="button"
                      class="mini-btn"
                      :disabled="crossfadeOpts.colorStops.length <= 2"
                      @click="removeColorStop(idx)"
                    >
                      删除
                    </button>
                  </div>
                </div>

                <label class="slider-field">
                  <div class="slider-head">
                    <span>段间接缝重叠 (ms)</span>
                    <span class="val-tag">{{ crossfadeOpts.seamOverlapMs }} ms</span>
                  </div>
                  <input v-model.number="crossfadeOpts.seamOverlapMs" type="range" min="0" max="30" step="1" />
                </label>
              </div>
            </section>
          </template>

          <!-- ═══ Tab 4: 运动残影 / 拖尾 ═══ -->
          <template v-else-if="activeTab === 'trail'">
            <section class="control-card">
              <div class="card-header">
                <h3>残影数量与延迟</h3>
              </div>
              <div class="card-body">
                <label class="slider-field">
                  <div class="slider-head">
                    <span>残影数量 (1~30)</span>
                    <span class="val-tag">{{ trailOpts.trailCount }} 层</span>
                  </div>
                  <div class="slider-with-num">
                    <input v-model.number="trailOpts.trailCount" type="range" min="1" max="30" step="1" />
                    <input v-model.number="trailOpts.trailCount" type="number" min="1" max="30" class="num-input small" />
                  </div>
                </label>

                <label class="slider-field">
                  <div class="slider-head">
                    <span>每层时间延迟步长 (ms)</span>
                    <span class="val-tag">+{{ trailOpts.delayStepMs }} ms</span>
                  </div>
                  <div class="slider-with-num">
                    <input v-model.number="trailOpts.delayStepMs" type="range" min="0" max="300" step="2" />
                    <input v-model.number="trailOpts.delayStepMs" type="number" min="0" max="5000" class="num-input small" />
                  </div>
                </label>

                <div class="field-stack">
                  <span>层级摆放</span>
                  <div class="segmented full compact">
                    <button
                      type="button"
                      class="seg-btn"
                      :class="{ active: trailOpts.layerPlacement === 'below' }"
                      @click="trailOpts.layerPlacement = 'below'"
                    >
                      置于主体下方（推荐）
                    </button>
                    <button
                      type="button"
                      class="seg-btn"
                      :class="{ active: trailOpts.layerPlacement === 'above' }"
                      @click="trailOpts.layerPlacement = 'above'"
                    >
                      置于主体上方
                    </button>
                  </div>
                </div>
              </div>
            </section>

            <section class="control-card">
              <div class="card-header">
                <h3>透明度衰减曲线</h3>
              </div>
              <div class="card-body">
                <div class="segmented full compact">
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: trailOpts.decayCurve === 'linear' }"
                    @click="trailOpts.decayCurve = 'linear'"
                  >
                    线性
                  </button>
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: trailOpts.decayCurve === 'exponential' }"
                    @click="trailOpts.decayCurve = 'exponential'"
                  >
                    指数衰减
                  </button>
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: trailOpts.decayCurve === 'ease-out' }"
                    @click="trailOpts.decayCurve = 'ease-out'"
                  >
                    缓出长尾
                  </button>
                </div>

                <div class="field-row two-col">
                  <label class="field-stack">
                    <span>首层透明度倍率</span>
                    <input v-model.number="trailOpts.initialOpacityScale" type="number" min="0.05" max="1" step="0.05" class="num-input" />
                  </label>
                  <label class="field-stack">
                    <span>最低透明度保底</span>
                    <input v-model.number="trailOpts.minOpacity" type="number" min="0" max="0.5" step="0.02" class="num-input" />
                  </label>
                </div>
              </div>
            </section>

            <section class="control-card">
              <div class="card-header">
                <h3>染色与字号渐变</h3>
              </div>
              <div class="card-body">
                <label class="inline-check">
                  <input v-model="trailOpts.tintEnabled" type="checkbox" />
                  <span>向目标颜色渐进染色（CIE Lab 混合）</span>
                </label>

                <div v-if="trailOpts.tintEnabled" class="field-row two-col align-center">
                  <div class="color-pair">
                    <input v-model="trailOpts.tintColor" type="color" class="color-input" />
                    <input v-model="trailOpts.tintColor" type="text" class="text-input mono compact-hex" />
                  </div>
                  <label class="slider-field">
                    <div class="slider-head">
                      <span>染色强度</span>
                      <span class="val-tag">{{ Math.round(trailOpts.tintStrength * 100) }}%</span>
                    </div>
                    <input v-model.number="trailOpts.tintStrength" type="range" min="0" max="1" step="0.05" />
                  </label>
                </div>

                <label class="slider-field">
                  <div class="slider-head">
                    <span>每层字号变化 (px/层)</span>
                    <span class="val-tag">{{ trailOpts.sizeDeltaPerTrail > 0 ? '+' : '' }}{{ trailOpts.sizeDeltaPerTrail }} px</span>
                  </div>
                  <div class="slider-with-num">
                    <input v-model.number="trailOpts.sizeDeltaPerTrail" type="range" min="-15" max="15" step="1" />
                    <input v-model.number="trailOpts.sizeDeltaPerTrail" type="number" min="-30" max="30" class="num-input small" />
                  </div>
                </label>
              </div>
            </section>
          </template>

          <!-- ═══ Tab 5: 音频律动驱动 ═══ -->
          <template v-else-if="activeTab === 'audio'">
            <section class="control-card">
              <div class="card-header">
                <h3>频段提取与包络参数</h3>
              </div>
              <div class="card-body">
                <label class="field-stack">
                  <span>分析频段</span>
                  <select v-model="audioOpts.band" class="select-input">
                    <option value="sub-bass">超低音 Sub-Bass（20–80 Hz）</option>
                    <option value="bass">低音 Bass（80–250 Hz）</option>
                    <option value="mid">中音 Mid（250–2000 Hz）</option>
                    <option value="high">高音 High（2000–8000 Hz）</option>
                    <option value="full">全频段 Full Spectrum（20–8000 Hz）</option>
                  </select>
                </label>

                <div class="field-row two-col">
                  <label class="field-stack">
                    <span>分析起点 (ms)</span>
                    <input v-model.number="audioOpts.startMs" type="number" min="0" step="100" class="num-input" />
                  </label>
                  <label class="field-stack">
                    <span>分析终点 (ms)</span>
                    <input v-model.number="audioOpts.endMs" type="number" min="100" step="100" class="num-input" />
                  </label>
                </div>

                <div class="quick-pills wrap">
                  <button type="button" class="mini-btn" @click="setAudioRangeFromPlayhead(5000)">从播放头取 5 秒</button>
                  <button type="button" class="mini-btn" @click="setAudioRangeFromPlayhead(10000)">从播放头取 10 秒</button>
                  <button
                    type="button"
                    class="mini-btn"
                    :disabled="selectedDanmakus.length === 0"
                    @click="setAudioRangeFromSelection"
                  >
                    同步选中弹幕范围
                  </button>
                </div>

                <div class="field-stack">
                  <span>采样 FPS</span>
                  <div class="segmented full compact">
                    <button
                      v-for="fps in FPS_CHOICES"
                      :key="fps"
                      type="button"
                      class="seg-btn"
                      :class="{ active: audioOpts.fps === fps }"
                      @click="audioOpts.fps = fps"
                    >
                      {{ fps }} FPS
                    </button>
                  </div>
                </div>

                <div class="field-row two-col">
                  <label class="slider-field">
                    <div class="slider-head">
                      <span>灵敏度</span>
                      <span class="val-tag">{{ audioOpts.sensitivity.toFixed(1) }}×</span>
                    </div>
                    <input v-model.number="audioOpts.sensitivity" type="range" min="0.2" max="5" step="0.1" />
                  </label>
                  <label class="slider-field">
                    <div class="slider-head">
                      <span>阈值门限</span>
                      <span class="val-tag">{{ Math.round(audioOpts.threshold * 100) }}%</span>
                    </div>
                    <input v-model.number="audioOpts.threshold" type="range" min="0" max="0.9" step="0.02" />
                  </label>
                </div>

                <div class="field-row two-col">
                  <label class="slider-field">
                    <div class="slider-head">
                      <span>Attack 起音</span>
                      <span class="val-tag">{{ audioOpts.attackMs }} ms</span>
                    </div>
                    <input v-model.number="audioOpts.attackMs" type="range" min="0" max="300" step="5" />
                  </label>
                  <label class="slider-field">
                    <div class="slider-head">
                      <span>Release 释音</span>
                      <span class="val-tag">{{ audioOpts.releaseMs }} ms</span>
                    </div>
                    <input v-model.number="audioOpts.releaseMs" type="range" min="0" max="800" step="10" />
                  </label>
                </div>
              </div>
            </section>

            <section class="control-card">
              <div class="card-header">
                <h3>输出模式</h3>
              </div>
              <div class="card-body">
                <div class="segmented full">
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: audioOpts.outputMode === 'modulate' }"
                    @click="audioOpts.outputMode = 'modulate'"
                  >
                    调制选中弹幕
                  </button>
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: audioOpts.outputMode === 'visualizer' }"
                    @click="audioOpts.outputMode = 'visualizer'"
                  >
                    生成频谱柱状条
                  </button>
                </div>

                <template v-if="audioOpts.outputMode === 'modulate'">
                  <div class="segmented full compact">
                    <button
                      type="button"
                      class="seg-btn"
                      :class="{ active: audioOpts.replaceSelected }"
                      @click="audioOpts.replaceSelected = true"
                    >
                      替换选中弹幕
                    </button>
                    <button
                      type="button"
                      class="seg-btn"
                      :class="{ active: !audioOpts.replaceSelected }"
                      @click="audioOpts.replaceSelected = false"
                    >
                      生成新副本
                    </button>
                  </div>

                  <div class="field-row two-col">
                    <label class="field-stack">
                      <span>Y 轴弹跳 (px)</span>
                      <input v-model.number="audioOpts.yBouncePx" type="number" min="-300" max="300" step="5" class="num-input" />
                    </label>
                    <label class="field-stack">
                      <span>X 轴抖动 (px)</span>
                      <input v-model.number="audioOpts.xJitterPx" type="number" min="0" max="200" step="2" class="num-input" />
                    </label>
                  </div>

                  <div class="field-row two-col">
                    <label class="field-stack">
                      <span>字号脉冲 (px)</span>
                      <input v-model.number="audioOpts.sizePulsePx" type="number" min="-50" max="80" step="2" class="num-input" />
                    </label>
                    <label class="slider-field">
                      <div class="slider-head">
                        <span>透明度闪烁深度</span>
                        <span class="val-tag">{{ Math.round(audioOpts.opacityFlashDepth * 100) }}%</span>
                      </div>
                      <input v-model.number="audioOpts.opacityFlashDepth" type="range" min="0" max="1" step="0.05" />
                    </label>
                  </div>

                  <label class="slider-field">
                    <div class="slider-head">
                      <span>接缝重叠 (ms)</span>
                      <span class="val-tag">{{ audioOpts.seamOverlapMs }} ms</span>
                    </div>
                    <input v-model.number="audioOpts.seamOverlapMs" type="range" min="0" max="50" step="1" />
                  </label>
                </template>

                <template v-else>
                  <div class="field-row two-col">
                    <label class="field-stack">
                      <span>柱条数量 (4~48)</span>
                      <input v-model.number="audioOpts.barCount" type="number" min="4" max="48" step="1" class="num-input" />
                    </label>
                    <label class="field-stack">
                      <span>排列方向</span>
                      <select v-model="audioOpts.orientation" class="select-input">
                        <option value="vertical">垂直柱状（向上跳动）</option>
                        <option value="horizontal">水平柱状（向右延伸）</option>
                      </select>
                    </label>
                  </div>

                  <div class="field-row three-col">
                    <label class="field-stack">
                      <span>柱块字符</span>
                      <input v-model="audioOpts.barChar" type="text" maxlength="2" class="text-input" />
                    </label>
                    <label class="field-stack">
                      <span>字体</span>
                      <input v-model="audioOpts.barFont" type="text" list="baker-font-list" class="text-input" />
                    </label>
                    <label class="field-stack">
                      <span>起始 Layer</span>
                      <input v-model.number="audioOpts.baseLayer" type="number" min="0" :max="maxLayerIndex" class="num-input" />
                    </label>
                  </div>

                  <div class="field-row two-col">
                    <label class="field-stack">
                      <span>底部颜色</span>
                      <div class="color-pair">
                        <input v-model="audioOpts.baseColor" type="color" class="color-input" />
                        <input v-model="audioOpts.baseColor" type="text" class="text-input mono compact-hex" />
                      </div>
                    </label>
                    <label class="field-stack">
                      <span>峰值颜色</span>
                      <div class="color-pair">
                        <input v-model="audioOpts.peakColor" type="color" class="color-input" />
                        <input v-model="audioOpts.peakColor" type="text" class="text-input mono compact-hex" />
                      </div>
                    </label>
                  </div>

                  <div class="field-row four-col">
                    <label class="field-stack">
                      <span>区域 X</span>
                      <input v-model.number="audioOpts.rectX" type="number" step="10" class="num-input" />
                    </label>
                    <label class="field-stack">
                      <span>区域 Y</span>
                      <input v-model.number="audioOpts.rectY" type="number" step="10" class="num-input" />
                    </label>
                    <label class="field-stack">
                      <span>宽度 W</span>
                      <input v-model.number="audioOpts.rectWidth" type="number" min="20" step="10" class="num-input" />
                    </label>
                    <label class="field-stack">
                      <span>高度 H</span>
                      <input v-model.number="audioOpts.rectHeight" type="number" min="20" step="10" class="num-input" />
                    </label>
                  </div>

                  <div class="quick-pills wrap">
                    <button type="button" class="mini-btn" @click="applyVisualizerLayout('bottom')">底部横排</button>
                    <button type="button" class="mini-btn" @click="applyVisualizerLayout('center')">居中区域</button>
                    <button type="button" class="mini-btn" @click="applyVisualizerLayout('left')">左侧竖排</button>
                  </div>

                  <div class="field-row two-col align-center">
                    <label class="field-stack">
                      <span>透明度</span>
                      <input v-model.number="audioOpts.barOpacity" type="number" min="0.05" max="1" step="0.05" class="num-input" />
                    </label>
                    <div class="inline-checks-col">
                      <label class="inline-check compact-check">
                        <input v-model="audioOpts.barStroke" type="checkbox" />
                        <span>描边</span>
                      </label>
                      <label class="inline-check compact-check">
                        <input v-model="audioOpts.coalesceStaticFrames" type="checkbox" />
                        <span>合并静止帧</span>
                      </label>
                    </div>
                  </div>
                </template>
              </div>
            </section>
          </template>
        </aside>
      </div>

      <datalist id="baker-font-list">
        <option value="Microsoft YaHei" />
        <option value="SimHei" />
        <option value="SimSun" />
        <option value="KaiTi" />
        <option value="FangSong" />
        <option value="Consolas" />
        <option value="Arial" />
      </datalist>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, toRaw, watch } from 'vue'
import type { DanmakuItem } from '@/core/danmaku/danmaku'
import { useEditorStore } from '@/store/editor'
import { useNoticeStore } from '@/store/notice'
import { normalizeColor } from '@/utils/common/validation'
import DanmakuPreviewSurface from '../player/DanmakuPreviewSurface.vue'
import SpeedCurveEditor from './SpeedCurveEditor.vue'
import {
  bakeBatchBezierPath,
  bakeBezierPath,
  bakeColorCrossfade,
  bakeMotionTrail,
  buildBezierArcLengthTable,
  computeSelectionCentroid,
  createBezierPreset,
  createCameraPathPreset,
  createSpeedCurvePreset,
  estimateBatchBezierPathCount,
  evaluateSpeedCurve,
  getSelectionTimeBounds,
  resolveBatchTimeWindow,
  sampleBezierByArcFraction,
  sampleBezierPolyline,
  type BatchBezierPathBakeOptions,
  type BatchPathMode,
  type BatchTimeSpanMode,
  type BezierNode,
  type BezierPresetId,
  type CameraPathPresetId,
  type CameraShakeDecayMode,
  type ColorCrossfadeMode,
  type ColorCrossfadeStrategy,
  type ColorInterpolationSpace,
  type PathBakeStyle,
  type PathSamplingMetric,
  type SpeedCurveNode,
  type SpeedCurvePresetId,
  type TrailDecayCurve,
  type TrailLayerPlacement,
  type UnifiedPathPresetId,
} from '@/utils/animation/animationBaker'
import {
  bakeAudioModulation,
  bakeAudioVisualizerBars,
  decodeAudioFromMediaUrl,
  extractBandEnvelope,
  extractSpectrumBins,
  type AudioEnvelopeResult,
  type AudioFrequencyBand,
  type AudioSpectrumMatrix,
  type DecodedMonoAudio,
  type VisualizerOrientation,
} from '@/utils/animation/audioReactive'

type BakerTabId = 'bezier' | 'crossfade' | 'trail' | 'audio'
type BezierTargetMode = 'batch' | 'create'

const BAKER_TABS: ReadonlyArray<{ id: BakerTabId; label: string; sub: string }> = [
  { id: 'bezier', label: '路径与镜头', sub: '批量位移/镜头/震屏' },
  { id: 'crossfade', label: '双层叠色渐变', sub: '零帧爆炸变色' },
  { id: 'trail', label: '运动残影', sub: '拖尾衰减染色' },
  { id: 'audio', label: '音频律动', sub: 'FFT 包络/频谱' },
]

const CAMERA_PATH_PRESETS: ReadonlyArray<{ id: CameraPathPresetId; label: string }> = [
  { id: 'cam-pan', label: '平移运镜' },
  { id: 'cam-zoom-in', label: '推近聚焦' },
  { id: 'cam-zoom-out', label: '拉远全景' },
  { id: 'cam-impact', label: '重击震屏' },
  { id: 'cam-handheld', label: '手持漂移' },
  { id: 'cam-orbit', label: '环绕运镜' },
]

const BEZIER_PRESETS: ReadonlyArray<{ id: BezierPresetId; label: string }> = [
  { id: 'arc', label: '抛物弧线' },
  { id: 's-curve', label: 'S 型曲线' },
  { id: 'circle', label: '圆形轨道' },
  { id: 'spiral', label: '螺旋线' },
  { id: 'heart', label: '心形轨迹' },
  { id: 'lissajous', label: '利萨如曲线' },
]

const FPS_CHOICES = [10, 15, 20, 30, 60] as const

const props = defineProps<{
  visible: boolean
}>()

const emit = defineEmits<{
  'update:visible': [value: boolean]
}>()

const store = useEditorStore()
const notice = useNoticeStore()

const activeTab = ref<BakerTabId>('bezier')
const closeAfterBake = ref(false)
const statusMessage = ref('')
const statusTone = ref<'info' | 'success' | 'error'>('info')
let statusTimer: ReturnType<typeof setTimeout> | null = null

const stageViewportRef = ref<HTMLDivElement | null>(null)
const stageCanvasRef = ref<HTMLCanvasElement | null>(null)
const previewSurfaceRef = ref<InstanceType<typeof DanmakuPreviewSurface> | null>(null)
const canvasCursor = ref('crosshair')
let stageResizeObserver: ResizeObserver | null = null
const viewportSize = reactive({ width: 0, height: 0 })

const showProjectScene = ref(true)
const showOriginalGhost = ref(false)
const showStageGuides = ref(true)
const activeRendererMode = ref<'webgl' | 'dom'>(store.previewRenderer)
const LIVE_BAKE_PREVIEW_LIMIT = 12000

// ── 预览播放状态 ──
const previewProgress = ref(0)
const previewPlaying = ref(false)
const previewLoop = ref(true)
let previewRafId: number | null = null
let lastPreviewPerf = 0

// ── 选中弹幕与边界 ──
const selectedDanmakus = computed<DanmakuItem[]>(() => store.getSelectedDanmakus)
const selectionBounds = computed(() => getSelectionTimeBounds(selectedDanmakus.value))
const maxLayerIndex = computed(() => Math.max(0, store.maxLayers - 1))

// ── Tab 1: 路径与镜头（批量 / 新建）状态 ──
const bezierTargetMode = ref<BezierTargetMode>('batch')
const activeBezierPreset = ref<UnifiedPathPresetId | ''>('cam-pan')
const bezierNodes = ref<BezierNode[]>([])
const selectedNodeIndex = ref(0)
const selectedBezierNode = computed(() => bezierNodes.value[selectedNodeIndex.value] ?? null)

const speedCurveNodes = ref<SpeedCurveNode[]>(createSpeedCurvePreset('ease-in-out'))
const activeSpeedCurvePreset = ref<SpeedCurvePresetId | ''>('ease-in-out')

const bezierOpts = reactive({
  closed: false,
  text: '★',
  font: 'Microsoft YaHei',
  size: 42,
  stroke: true,
  colorStart: '#64B5F6',
  colorEnd: '#4CAF50',
  colorSpace: 'lab' as ColorInterpolationSpace,
  startTime: 0,
  totalDuration: 2000,
  bakeStyle: 'smooth' as PathBakeStyle,
  samplingMetric: 'segments' as PathSamplingMetric,
  segments: 24,
  fps: 20 as number,
  coalesceStaticFrames: true,
  seamOverlapMs: 0,
  opacityFrom: 1,
  opacityTo: 1,
  autoRotateTangent: true,
  angleOffset: 0,
  yRotate: 0,
  baseLayer: 0,
})

const batchPathOpts = reactive({
  pathMode: 'offset-start' as BatchPathMode,
  replaceSelected: true,
  timeSpanMode: 'selection' as BatchTimeSpanMode,
  startMs: 0,
  endMs: 2000,
  preserveOriginalMotion: true,
  autoRotateTangent: false,
  angleOffset: 0,
  zoomStart: 1.0,
  zoomEnd: 1.0,
  rotStart: 0,
  rotEnd: 0,
  pivotX: 400,
  pivotY: 225,
  shakeAmpX: 0,
  shakeAmpY: 0,
  shakeRotDeg: 0,
  shakeFreqHz: 14,
  shakeDecay: 'exponential' as CameraShakeDecayMode,
  shakeSeed: 2026,
})

// ── Tab 3: Color Crossfade 状态 ──
const crossfadeOpts = reactive({
  mode: 'two-color' as ColorCrossfadeMode,
  strategy: 'cover' as ColorCrossfadeStrategy,
  replaceSelected: true,
  useSourceColorAsStart: true,
  startColor: '#FFFFFF',
  targetColor: '#64B5F6',
  colorStops: ['#FF4D6D', '#FFD166', '#4CAF50'],
  seamOverlapMs: 0,
})

// ── Tab 4: Motion Trail 状态 ──
const trailOpts = reactive({
  trailCount: 6,
  delayStepMs: 40,
  decayCurve: 'exponential' as TrailDecayCurve,
  initialOpacityScale: 0.7,
  minOpacity: 0.06,
  tintEnabled: true,
  tintColor: '#64B5F6',
  tintStrength: 0.85,
  sizeDeltaPerTrail: 0,
  layerPlacement: 'below' as TrailLayerPlacement,
})

// ── Tab 5: Audio Reactive 状态 ──
const audioState = reactive<{
  mediaUrl: string
  loading: boolean
  error: string
  decoded: DecodedMonoAudio | null
}>({
  mediaUrl: '',
  loading: false,
  error: '',
  decoded: null,
})

let audioDecodeAbort: AbortController | null = null

const audioOpts = reactive({
  band: 'bass' as AudioFrequencyBand,
  startMs: 0,
  endMs: 5000,
  fps: 20 as number,
  sensitivity: 1.4,
  threshold: 0.12,
  attackMs: 25,
  releaseMs: 140,
  outputMode: 'visualizer' as 'modulate' | 'visualizer',
  replaceSelected: true,
  yBouncePx: 36,
  xJitterPx: 0,
  sizePulsePx: 12,
  opacityFlashDepth: 0.45,
  seamOverlapMs: 0,
  barCount: 16,
  orientation: 'vertical' as VisualizerOrientation,
  barChar: '█',
  barFont: 'SimHei',
  barStroke: false,
  baseColor: '#38BDF8',
  peakColor: '#FF4D6D',
  barOpacity: 0.92,
  minBarRatio: 0.08,
  baseLayer: 0,
  rectX: 80,
  rectY: 220,
  rectWidth: 640,
  rectHeight: 190,
  coalesceStaticFrames: true,
})

// ── 派生计算：实时烘焙结果 / 包络 / 统计 ──

const bezierTable = computed(() => buildBezierArcLengthTable(bezierNodes.value, bezierOpts.closed, 64))
const bezierArcLength = computed(() => bezierTable.value.totalLength)

const bezierBakeResult = computed(() =>
  bakeBezierPath({
    nodes: bezierNodes.value,
    closed: bezierOpts.closed,
    text: bezierOpts.text,
    font: bezierOpts.font,
    size: bezierOpts.size,
    stroke: bezierOpts.stroke,
    colorStart: bezierOpts.colorStart,
    colorEnd: bezierOpts.colorEnd,
    colorSpace: bezierOpts.colorSpace,
    startTime: bezierOpts.startTime,
    totalDuration: bezierOpts.totalDuration,
    segments: bezierOpts.segments,
    speedProfile: 'linear',
    speedCurveNodes: speedCurveNodes.value,
    bakeStyle: bezierOpts.bakeStyle,
    samplingMetric: bezierOpts.samplingMetric,
    fps: bezierOpts.fps,
    coalesceStaticFrames: bezierOpts.coalesceStaticFrames,
    seamOverlapMs: bezierOpts.seamOverlapMs,
    opacityFrom: bezierOpts.opacityFrom,
    opacityTo: bezierOpts.opacityTo,
    autoRotateTangent: bezierOpts.autoRotateTangent,
    angleOffset: bezierOpts.angleOffset,
    yRotate: bezierOpts.yRotate,
    baseLayer: bezierOpts.baseLayer,
    maxLayers: store.maxLayers,
    allowNegativeValues: store.allowNegativeValues,
  })
)

const batchBakeOptions = computed<BatchBezierPathBakeOptions>(() => ({
  sources: selectedDanmakus.value,
  nodes: bezierNodes.value,
  closed: bezierOpts.closed,
  pathMode: batchPathOpts.pathMode,
  timeSpanMode: batchPathOpts.timeSpanMode,
  startMs: batchPathOpts.startMs,
  endMs: batchPathOpts.endMs,
  preserveOriginalMotion: batchPathOpts.preserveOriginalMotion,
  speedCurveNodes: speedCurveNodes.value,
  bakeStyle: bezierOpts.bakeStyle,
  samplingMetric: bezierOpts.samplingMetric,
  segments: bezierOpts.segments,
  fps: bezierOpts.fps,
  coalesceStaticFrames: bezierOpts.coalesceStaticFrames,
  seamOverlapMs: bezierOpts.seamOverlapMs,
  autoRotateTangent: batchPathOpts.autoRotateTangent,
  angleOffset: batchPathOpts.angleOffset,
  zoomStart: batchPathOpts.zoomStart,
  zoomEnd: batchPathOpts.zoomEnd,
  rotStart: batchPathOpts.rotStart,
  rotEnd: batchPathOpts.rotEnd,
  pivotX: batchPathOpts.pivotX,
  pivotY: batchPathOpts.pivotY,
  shakeAmpX: batchPathOpts.shakeAmpX,
  shakeAmpY: batchPathOpts.shakeAmpY,
  shakeRotDeg: batchPathOpts.shakeRotDeg,
  shakeFreqHz: batchPathOpts.shakeFreqHz,
  shakeDecay: batchPathOpts.shakeDecay,
  shakeSeed: batchPathOpts.shakeSeed,
  screenWidth: store.screenWidth,
  screenHeight: store.screenHeight,
  maxLayers: store.maxLayers,
  allowNegativeValues: store.allowNegativeValues,
}))

const batchEstimatedCount = computed(() => estimateBatchBezierPathCount(batchBakeOptions.value))

const batchPreviewDownsampled = computed(
  () =>
    activeTab.value === 'bezier' &&
    bezierTargetMode.value === 'batch' &&
    batchEstimatedCount.value > LIVE_BAKE_PREVIEW_LIMIT
)

const batchLiveBakeResult = computed(() => {
  if (
    !props.visible ||
    activeTab.value !== 'bezier' ||
    bezierTargetMode.value !== 'batch' ||
    selectedDanmakus.value.length === 0
  ) {
    return null
  }
  const opts = batchBakeOptions.value
  if (batchEstimatedCount.value <= LIVE_BAKE_PREVIEW_LIMIT) {
    return bakeBatchBezierPath(opts)
  }
  // Downsample preview density proportionally so huge selections stay smooth while still showing true M7 output
  const ratio = Math.max(0.05, Math.min(0.8, 6000 / Math.max(1, batchEstimatedCount.value)))
  return bakeBatchBezierPath({
    ...opts,
    segments: Math.max(2, Math.round(opts.segments * ratio)),
    fps: Math.max(2, Math.round(opts.fps * ratio)),
  })
})

const hasActiveCameraTransform = computed(() => {
  return (
    Math.abs(batchPathOpts.zoomStart - 1) > 1e-3 ||
    Math.abs(batchPathOpts.zoomEnd - 1) > 1e-3 ||
    Math.abs(batchPathOpts.rotStart) > 1e-3 ||
    Math.abs(batchPathOpts.rotEnd) > 1e-3 ||
    Math.abs(batchPathOpts.shakeRotDeg) > 1e-3
  )
})

const crossfadeBakeResult = computed(() =>
  bakeColorCrossfade({
    sources: selectedDanmakus.value,
    mode: crossfadeOpts.mode,
    strategy: crossfadeOpts.strategy,
    useSourceColorAsStart: crossfadeOpts.useSourceColorAsStart,
    startColor: crossfadeOpts.startColor,
    targetColor: crossfadeOpts.targetColor,
    colorStops: crossfadeOpts.colorStops,
    seamOverlapMs: crossfadeOpts.seamOverlapMs,
    maxLayers: store.maxLayers,
    allowNegativeValues: store.allowNegativeValues,
  })
)

const multiStopCssGradient = computed(() => {
  const stops = crossfadeOpts.colorStops.filter(Boolean)
  if (stops.length < 2) return '#444'
  return `linear-gradient(90deg, ${stops.join(', ')})`
})

const trailBakeResult = computed(() =>
  bakeMotionTrail({
    sources: selectedDanmakus.value,
    trailCount: trailOpts.trailCount,
    delayStepMs: trailOpts.delayStepMs,
    decayCurve: trailOpts.decayCurve,
    initialOpacityScale: trailOpts.initialOpacityScale,
    minOpacity: trailOpts.minOpacity,
    tintEnabled: trailOpts.tintEnabled,
    tintColor: trailOpts.tintColor,
    tintStrength: trailOpts.tintStrength,
    sizeDeltaPerTrail: trailOpts.sizeDeltaPerTrail,
    layerPlacement: trailOpts.layerPlacement,
    maxLayers: store.maxLayers,
  })
)

const audioEnvelope = computed<AudioEnvelopeResult>(() => {
  if (!audioState.decoded || activeTab.value !== 'audio') {
    return { timesMs: [], rawValues: [], values: [], peakRaw: 0, durationMs: 0 }
  }
  return extractBandEnvelope(audioState.decoded.pcm, audioState.decoded.sampleRate, {
    startMs: audioOpts.startMs,
    endMs: audioOpts.endMs,
    band: audioOpts.band,
    fps: audioOpts.fps,
    sensitivity: audioOpts.sensitivity,
    threshold: audioOpts.threshold,
    attackMs: audioOpts.attackMs,
    releaseMs: audioOpts.releaseMs,
  })
})

const audioSpectrum = computed<AudioSpectrumMatrix>(() => {
  if (!audioState.decoded || activeTab.value !== 'audio' || audioOpts.outputMode !== 'visualizer') {
    return { timesMs: [], barCount: audioOpts.barCount, bins: [], bandRangesHz: [] }
  }
  return extractSpectrumBins(audioState.decoded.pcm, audioState.decoded.sampleRate, {
    startMs: audioOpts.startMs,
    endMs: audioOpts.endMs,
    barCount: audioOpts.barCount,
    fps: audioOpts.fps,
    sensitivity: audioOpts.sensitivity,
    threshold: audioOpts.threshold,
    attackMs: audioOpts.attackMs,
    releaseMs: audioOpts.releaseMs,
  })
})

const audioVisualizerPreviewBake = computed(() => {
  if (activeTab.value !== 'audio' || audioOpts.outputMode !== 'visualizer' || !audioState.decoded) {
    return null
  }
  return bakeAudioVisualizerBars({
    spectrum: audioSpectrum.value,
    orientation: audioOpts.orientation,
    rectX: audioOpts.rectX,
    rectY: audioOpts.rectY,
    rectWidth: audioOpts.rectWidth,
    rectHeight: audioOpts.rectHeight,
    barChar: audioOpts.barChar,
    font: audioOpts.barFont,
    stroke: audioOpts.barStroke,
    baseColor: audioOpts.baseColor,
    peakColor: audioOpts.peakColor,
    minBarRatio: audioOpts.minBarRatio,
    opacity: audioOpts.barOpacity,
    baseLayer: audioOpts.baseLayer,
    maxLayers: store.maxLayers,
    allowNegativeValues: store.allowNegativeValues,
    coalesceStaticFrames: audioOpts.coalesceStaticFrames,
  })
})

const audioModulationEstimatedCount = computed(() => {
  if (!selectedDanmakus.value.length || audioEnvelope.value.timesMs.length < 2) return 0
  const stepMs = 1000 / Math.max(1, audioOpts.fps)
  let total = 0
  for (const item of selectedDanmakus.value) {
    total += Math.max(1, Math.ceil(Math.max(1, item.animation.duration) / stepMs))
  }
  return total
})

const audioModulationPreviewBake = computed(() => {
  if (
    !props.visible ||
    activeTab.value !== 'audio' ||
    audioOpts.outputMode !== 'modulate' ||
    !audioState.decoded ||
    selectedDanmakus.value.length === 0 ||
    audioEnvelope.value.timesMs.length < 2
  ) {
    return null
  }
  return bakeAudioModulation({
    sources: selectedDanmakus.value,
    envelope: audioEnvelope.value,
    yBouncePx: audioOpts.yBouncePx,
    xJitterPx: audioOpts.xJitterPx,
    sizePulsePx: audioOpts.sizePulsePx,
    opacityFlashDepth: audioOpts.opacityFlashDepth,
    seamOverlapMs: audioOpts.seamOverlapMs,
    maxLayers: store.maxLayers,
    allowNegativeValues: store.allowNegativeValues,
  })
})

const selectedIdSet = computed(() => new Set(selectedDanmakus.value.map((d) => d.id)))

const visibleProjectDanmakus = computed<DanmakuItem[]>(() => {
  void store.danmakusRevision
  void store.trackSettingsRevision
  const all = toRaw(store.danmakus) as DanmakuItem[]
  return all.filter((d) => store.isLayerVisible(d.layer))
})

const unselectedProjectDanmakus = computed<DanmakuItem[]>(() => {
  const sel = selectedIdSet.value
  return visibleProjectDanmakus.value.filter((d) => !sel.has(d.id))
})

const canShowOriginalGhost = computed(() => {
  if (activeTab.value === 'bezier') return bezierTargetMode.value === 'batch' && selectedDanmakus.value.length > 0
  if (activeTab.value === 'crossfade') return selectedDanmakus.value.length > 0
  if (activeTab.value === 'audio') return audioOpts.outputMode === 'modulate' && selectedDanmakus.value.length > 0
  return false
})

const previewGhostDanmakus = computed<readonly DanmakuItem[]>(() => {
  if (!showOriginalGhost.value || !canShowOriginalGhost.value) return []
  return selectedDanmakus.value
})

const finalPreviewDanmakus = computed<DanmakuItem[]>(() => {
  if (!props.visible) return []
  const sceneBase = showProjectScene.value ? unselectedProjectDanmakus.value : []
  const fullSceneBase = showProjectScene.value ? visibleProjectDanmakus.value : []

  if (activeTab.value === 'bezier') {
    if (bezierTargetMode.value === 'batch') {
      const baked = batchLiveBakeResult.value?.danmakus ?? []
      const keepOriginal = batchPathOpts.replaceSelected ? [] : selectedDanmakus.value
      return [...sceneBase, ...keepOriginal, ...baked]
    }
    return [...fullSceneBase, ...bezierBakeResult.value.danmakus]
  }

  if (activeTab.value === 'crossfade') {
    const keepOriginal = crossfadeOpts.replaceSelected ? [] : selectedDanmakus.value
    return [...sceneBase, ...keepOriginal, ...crossfadeBakeResult.value.danmakus]
  }

  if (activeTab.value === 'trail') {
    const updatedSources = selectedDanmakus.value.map((src) => {
      const updated = trailBakeResult.value.updatedSources.find((u) => u.id === src.id)
      return updated ? { ...src, layer: updated.layer } : src
    })
    return [...sceneBase, ...updatedSources, ...trailBakeResult.value.trails]
  }

  if (activeTab.value === 'audio') {
    if (!audioState.decoded) return []
    if (audioOpts.outputMode === 'visualizer') {
      return [...fullSceneBase, ...(audioVisualizerPreviewBake.value?.danmakus ?? [])]
    }
    const baked = audioModulationPreviewBake.value?.danmakus ?? []
    const keepOriginal = audioOpts.replaceSelected ? [] : selectedDanmakus.value
    return [...sceneBase, ...keepOriginal, ...baked]
  }

  return []
})

// ── 预览时间范围计算 ──
const previewTimeRange = computed<{ startMs: number; endMs: number }>(() => {
  if (activeTab.value === 'bezier') {
    if (bezierTargetMode.value === 'batch') {
      return resolveBatchTimeWindow(
        selectedDanmakus.value,
        batchPathOpts.timeSpanMode,
        batchPathOpts.startMs,
        batchPathOpts.endMs
      )
    }
    const s = Math.max(0, Math.round(bezierOpts.startTime))
    return { startMs: s, endMs: s + Math.max(1, Math.round(bezierOpts.totalDuration)) }
  }
  if (activeTab.value === 'crossfade') {
    return { startMs: selectionBounds.value.startMs, endMs: selectionBounds.value.endMs }
  }
  if (activeTab.value === 'trail') {
    const extra = Math.max(0, trailOpts.trailCount * trailOpts.delayStepMs)
    return {
      startMs: selectionBounds.value.startMs,
      endMs: selectionBounds.value.endMs + extra,
    }
  }
  // audio
  if (audioOpts.outputMode === 'modulate' && selectedDanmakus.value.length > 0) {
    return { startMs: selectionBounds.value.startMs, endMs: selectionBounds.value.endMs }
  }
  const s = Math.max(0, Math.round(audioOpts.startMs))
  const e = Math.max(s + 100, Math.round(audioOpts.endMs))
  return { startMs: s, endMs: e }
})

const previewStartMs = computed(() => previewTimeRange.value.startMs)
const previewEndMs = computed(() => previewTimeRange.value.endMs)
const previewCurrentMs = computed(() =>
  Math.round(previewStartMs.value + previewProgress.value * (previewEndMs.value - previewStartMs.value))
)

const estimatedOutputCount = computed(() => {
  switch (activeTab.value) {
    case 'bezier':
      if (bezierTargetMode.value === 'batch') {
        return batchLiveBakeResult.value && !batchPreviewDownsampled.value
          ? batchLiveBakeResult.value.danmakus.length
          : batchEstimatedCount.value
      }
      return bezierBakeResult.value.danmakus.length
    case 'crossfade':
      return crossfadeBakeResult.value.danmakus.length
    case 'trail':
      return trailBakeResult.value.trails.length
    case 'audio':
      return audioOpts.outputMode === 'visualizer'
        ? audioVisualizerPreviewBake.value?.danmakus.length ?? 0
        : audioModulationPreviewBake.value?.danmakus.length ?? audioModulationEstimatedCount.value
    default:
      return 0
  }
})

const activeWarnings = computed<string[]>(() => {
  const list: string[] = []
  if (activeTab.value === 'bezier') {
    if (bezierTargetMode.value === 'batch') {
      if (batchLiveBakeResult.value) {
        list.push(...batchLiveBakeResult.value.warnings)
      }
      if (batchPreviewDownsampled.value) {
        list.push(`预计生成 ${batchEstimatedCount.value} 条（超过 ${LIVE_BAKE_PREVIEW_LIMIT} 条实时预览上限），预览已自动降采样，实际提交按设定参数烘焙`)
      } else if (estimatedOutputCount.value > 4000) {
        list.push(`预计生成 ${estimatedOutputCount.value} 条弹幕（超过 4000 条安全阈值），建议降低 FPS / 分段数或开启合并静止帧`)
      }
    } else {
      list.push(...bezierBakeResult.value.warnings)
    }
  } else if (activeTab.value === 'crossfade') {
    list.push(...crossfadeBakeResult.value.warnings)
  } else if (activeTab.value === 'trail') {
    list.push(...trailBakeResult.value.warnings)
  } else if (activeTab.value === 'audio') {
    if (audioVisualizerPreviewBake.value) {
      list.push(...audioVisualizerPreviewBake.value.warnings)
    }
    if (audioModulationPreviewBake.value) {
      list.push(...audioModulationPreviewBake.value.warnings)
    }
    if (audioOpts.outputMode === 'modulate' && selectedDanmakus.value.length > 0) {
      if (selectionBounds.value.endMs <= audioOpts.startMs || selectionBounds.value.startMs >= audioOpts.endMs) {
        list.push('当前选中弹幕不在音频分析时间段内，可点击「同步选中弹幕范围」对齐')
      }
    }
    if (estimatedOutputCount.value > 4000) {
      list.push(`预计生成 ${estimatedOutputCount.value} 条弹幕（超过 4000 条安全阈值），建议缩小时间段、降低 FPS 或开启合并静止帧`)
    }
  }
  return list
})

const showSelectionEmptyOverlay = computed(() => {
  if (activeTab.value === 'bezier' && bezierTargetMode.value === 'batch') {
    return selectedDanmakus.value.length === 0
  }
  if (activeTab.value === 'crossfade' || activeTab.value === 'trail') {
    return selectedDanmakus.value.length === 0
  }
  if (activeTab.value === 'audio' && audioOpts.outputMode === 'modulate' && store.mediaUrl && !audioState.error) {
    return selectedDanmakus.value.length === 0
  }
  return false
})

const canCommitBake = computed(() => {
  if (estimatedOutputCount.value <= 0) return false
  if (activeTab.value === 'audio' && (!audioState.decoded || audioState.loading)) return false
  if (showSelectionEmptyOverlay.value) return false
  return true
})

const bakeButtonLabel = computed(() => {
  const n = estimatedOutputCount.value
  const styleTag = bezierOpts.bakeStyle === 'step' ? '逐帧' : '平滑'
  const labelMap: Record<BakerTabId, string> = {
    bezier:
      bezierTargetMode.value === 'batch'
        ? batchPathOpts.replaceSelected
          ? `替换并批量烘焙·${styleTag} (${n} 条)`
          : `生成批量副本·${styleTag} (${n} 条)`
        : `烘焙新建路径·${styleTag} (${n} 条)`,
    crossfade: crossfadeOpts.replaceSelected ? `替换并烘焙叠色 (${n} 条)` : `追加叠色副本 (${n} 条)`,
    trail: `生成运动残影 (${n} 条)`,
    audio:
      audioOpts.outputMode === 'visualizer'
        ? `生成频谱柱状条 (${n} 条)`
        : audioOpts.replaceSelected
          ? `替换并烘焙律动 (${n} 条)`
          : `生成律动副本 (${n} 条)`,
  }
  return labelMap[activeTab.value]
})

const activeStageHint = computed(() => {
  switch (activeTab.value) {
    case 'bezier':
      return bezierTargetMode.value === 'batch'
        ? '左键空白加点 · 拖锚点/控制柄编辑位移路径（Alt 断切线）· 右键删点 · 蓝色十字为缩放/旋转中心'
        : '左键空白添加锚点 · 拖拽锚点/控制柄（按住 Alt 打断对称切线）· 右键删除节点'
    case 'crossfade':
      return '实时预览双层叠色过渡 · 顶层自动排布于底层之上（Layer + 1）'
    case 'trail':
      return '实时预览多层级联残影拖尾 · 衰减曲线与 Lab 染色即时可见'
    case 'audio':
      return '上方显示 FFT 频段包络与阈值门限（点击波形可跳转进度）· 下方为画布预览'
    default:
      return ''
  }
})

// ── 通用辅助函数 ──

function safeColorHex(raw: string): string {
  return (normalizeColor(raw) || '#FFFFFF').toLowerCase()
}

function setStatus(msg: string, tone: 'info' | 'success' | 'error' = 'info') {
  statusMessage.value = msg
  statusTone.value = tone
  if (statusTimer) clearTimeout(statusTimer)
  statusTimer = setTimeout(() => {
    statusMessage.value = ''
    statusTimer = null
  }, 4500)
}

function closePanel() {
  stopPreviewPlayback()
  emit('update:visible', false)
}

function selectTab(tab: BakerTabId) {
  activeTab.value = tab
  if (tab === 'audio' && store.mediaUrl && (!audioState.decoded || audioState.mediaUrl !== store.mediaUrl)) {
    void decodeCurrentMedia(false)
  }
  nextTick(() => drawStage())
}

// ── Tab 1 贝塞尔路径与镜头预设操作 ──

function applyBezierPreset(preset: BezierPresetId) {
  const result = createBezierPreset(preset, store.screenWidth, store.screenHeight)
  bezierNodes.value = result.nodes
  bezierOpts.closed = result.closed
  activeBezierPreset.value = preset
  selectedNodeIndex.value = 0
  if (bezierTargetMode.value === 'batch') {
    resetCameraTransformsOnly()
    clearShakeParams()
  }
  drawStage()
}

function applyCameraPathPreset(preset: CameraPathPresetId) {
  const cfg = createCameraPathPreset(preset, store.screenWidth, store.screenHeight)
  bezierTargetMode.value = 'batch'
  bezierNodes.value = cfg.nodes
  bezierOpts.closed = cfg.closed
  batchPathOpts.pathMode = cfg.pathMode
  batchPathOpts.zoomStart = cfg.zoomStart
  batchPathOpts.zoomEnd = cfg.zoomEnd
  batchPathOpts.rotStart = cfg.rotStart
  batchPathOpts.rotEnd = cfg.rotEnd
  batchPathOpts.shakeAmpX = cfg.shakeAmpX
  batchPathOpts.shakeAmpY = cfg.shakeAmpY
  batchPathOpts.shakeRotDeg = cfg.shakeRotDeg
  batchPathOpts.shakeFreqHz = cfg.shakeFreqHz
  batchPathOpts.shakeDecay = cfg.shakeDecay
  resetCameraPivotToCenter()
  speedCurveNodes.value = createSpeedCurvePreset(cfg.speedCurvePreset)
  activeSpeedCurvePreset.value = cfg.speedCurvePreset
  activeBezierPreset.value = preset
  selectedNodeIndex.value = cfg.nodes.length > 1 ? 1 : 0
  drawStage()
}

function updateSelectedNodeAbsolute(axis: 'x' | 'y', val: number) {
  const n = bezierNodes.value[selectedNodeIndex.value]
  if (!n || !Number.isFinite(val)) return
  const delta = val - n[axis]
  n[axis] = val
  n.handleIn[axis] += delta
  n.handleOut[axis] += delta
  activeBezierPreset.value = ''
  drawStage()
}

function updateSelectedNodeOffset(axis: 'x' | 'y', offsetVal: number) {
  const origin = bezierNodes.value[0]
  const n = bezierNodes.value[selectedNodeIndex.value]
  if (!origin || !n || selectedNodeIndex.value === 0 || !Number.isFinite(offsetVal)) return
  const target = origin[axis] + offsetVal
  const delta = target - n[axis]
  n[axis] = target
  n.handleIn[axis] += delta
  n.handleOut[axis] += delta
  activeBezierPreset.value = ''
  drawStage()
}

function loadBezierFromSelected() {
  const first = selectedDanmakus.value[0]
  if (!first) return
  bezierOpts.text = first.content.text || '★'
  bezierOpts.font = first.content.font || 'Microsoft YaHei'
  bezierOpts.size = first.content.size
  bezierOpts.stroke = Boolean(first.content.stroke)
  bezierOpts.colorStart = first.content.color || '#FFFFFF'
  bezierOpts.opacityFrom = first.opacity.from
  bezierOpts.opacityTo = first.opacity.to
  bezierOpts.startTime = Math.max(0, Math.round(first.startTime))
  bezierOpts.baseLayer = Math.max(0, Math.min(maxLayerIndex.value, first.layer))
  bezierOpts.yRotate = first.transform.yRotate

  // Translate entire path so node 0 aligns to selected danmaku start coordinates
  if (bezierNodes.value.length > 0) {
    const dx = first.transform.start.x - bezierNodes.value[0].x
    const dy = first.transform.start.y - bezierNodes.value[0].y
    bezierNodes.value = bezierNodes.value.map((n) => ({
      x: n.x + dx,
      y: n.y + dy,
      handleIn: { x: n.handleIn.x + dx, y: n.handleIn.y + dy },
      handleOut: { x: n.handleOut.x + dx, y: n.handleOut.y + dy },
    }))
    activeBezierPreset.value = ''
  }
  setStatus('已从当前选中弹幕载入样式并对齐路径起点', 'success')
  drawStage()
}

function reverseBezierNodes() {
  bezierNodes.value = [...bezierNodes.value].reverse().map((n) => ({
    x: n.x,
    y: n.y,
    handleIn: { ...n.handleOut },
    handleOut: { ...n.handleIn },
  }))
  activeBezierPreset.value = ''
  drawStage()
}

function deleteSelectedBezierNode() {
  const idx = selectedNodeIndex.value
  if (bezierNodes.value.length <= 2 || idx < 0 || idx >= bezierNodes.value.length) return
  bezierNodes.value.splice(idx, 1)
  selectedNodeIndex.value = Math.min(idx, bezierNodes.value.length - 1)
  activeBezierPreset.value = ''
  drawStage()
}

function resetCameraPivotToCenter() {
  batchPathOpts.pivotX = Math.round(store.screenWidth / 2)
  batchPathOpts.pivotY = Math.round(store.screenHeight / 2)
}

function alignPivotToSelection() {
  if (selectedDanmakus.value.length === 0) return
  const c = computeSelectionCentroid(selectedDanmakus.value, previewCurrentMs.value)
  batchPathOpts.pivotX = Math.round(c.x)
  batchPathOpts.pivotY = Math.round(c.y)
}

function randomizeCameraSeed() {
  batchPathOpts.shakeSeed = Math.floor(Math.random() * 99999) + 1
}

function clearShakeParams() {
  batchPathOpts.shakeAmpX = 0
  batchPathOpts.shakeAmpY = 0
  batchPathOpts.shakeRotDeg = 0
}

function resetCameraTransformsOnly() {
  batchPathOpts.zoomStart = 1
  batchPathOpts.zoomEnd = 1
  batchPathOpts.rotStart = 0
  batchPathOpts.rotEnd = 0
  batchPathOpts.autoRotateTangent = false
  batchPathOpts.angleOffset = 0
  resetCameraPivotToCenter()
}

function resetPathAndCamera() {
  if (bezierTargetMode.value === 'batch') {
    applyCameraPathPreset('cam-pan')
  } else {
    applyBezierPreset('arc')
    speedCurveNodes.value = createSpeedCurvePreset('linear')
    activeSpeedCurvePreset.value = 'linear'
  }
}

// ── Tab 3 叠色停靠点管理 ──

function addColorStop() {
  if (crossfadeOpts.colorStops.length >= 10) return
  const last = crossfadeOpts.colorStops[crossfadeOpts.colorStops.length - 1] || '#FFFFFF'
  crossfadeOpts.colorStops.push(last)
}

function removeColorStop(index: number) {
  if (crossfadeOpts.colorStops.length <= 2) return
  crossfadeOpts.colorStops.splice(index, 1)
}

function applyGradientPreset(stops: string[]) {
  crossfadeOpts.colorStops = [...stops]
}

// ── Tab 5 音频解码与快捷布局 ──

async function decodeCurrentMedia(force: boolean) {
  const url = store.mediaUrl
  if (!url) {
    audioState.decoded = null
    audioState.mediaUrl = ''
    audioState.error = ''
    return
  }
  if (!force && audioState.decoded && audioState.mediaUrl === url) {
    return
  }

  audioDecodeAbort?.abort()
  const controller = new AbortController()
  audioDecodeAbort = controller
  audioState.loading = true
  audioState.error = ''

  try {
    const decoded = await decodeAudioFromMediaUrl(url, controller.signal)
    if (controller.signal.aborted) return
    audioState.decoded = decoded
    audioState.mediaUrl = url

    // Set sensible default range (from current playhead, up to 5s, clamped to audio duration)
    const maxMs = Math.max(100, Math.round(decoded.durationMs))
    const start = Math.max(0, Math.min(maxMs - 100, Math.round(store.currentTime)))
    const end = Math.min(maxMs, start + 5000)
    if (audioOpts.endMs > maxMs || audioOpts.endMs <= audioOpts.startMs) {
      audioOpts.startMs = start
      audioOpts.endMs = Math.max(start + 100, end)
    }
    setStatus(`音频解码完成（${Math.round(decoded.durationMs)} ms）`, 'success')
    drawStage()
  } catch (err) {
    if (controller.signal.aborted) return
    audioState.decoded = null
    audioState.error = err instanceof Error ? err.message : String(err)
  } finally {
    if (audioDecodeAbort === controller) {
      audioDecodeAbort = null
    }
    audioState.loading = false
  }
}

function setAudioRangeFromPlayhead(lengthMs: number) {
  const maxMs = audioState.decoded ? Math.round(audioState.decoded.durationMs) : 600000
  const start = Math.max(0, Math.min(Math.max(0, maxMs - 100), Math.round(store.currentTime)))
  audioOpts.startMs = start
  audioOpts.endMs = Math.min(maxMs, start + lengthMs)
}

function setAudioRangeFromSelection() {
  if (selectedDanmakus.value.length === 0) return
  audioOpts.startMs = selectionBounds.value.startMs
  audioOpts.endMs = selectionBounds.value.endMs
}

function applyVisualizerLayout(preset: 'bottom' | 'center' | 'left') {
  const w = store.screenWidth
  const h = store.screenHeight
  if (preset === 'bottom') {
    audioOpts.orientation = 'vertical'
    audioOpts.rectX = Math.round(w * 0.08)
    audioOpts.rectY = Math.round(h * 0.52)
    audioOpts.rectWidth = Math.round(w * 0.84)
    audioOpts.rectHeight = Math.round(h * 0.42)
  } else if (preset === 'center') {
    audioOpts.orientation = 'vertical'
    audioOpts.rectX = Math.round(w * 0.12)
    audioOpts.rectY = Math.round(h * 0.25)
    audioOpts.rectWidth = Math.round(w * 0.76)
    audioOpts.rectHeight = Math.round(h * 0.5)
  } else {
    audioOpts.orientation = 'horizontal'
    audioOpts.rectX = Math.round(w * 0.05)
    audioOpts.rectY = Math.round(h * 0.12)
    audioOpts.rectWidth = Math.round(w * 0.42)
    audioOpts.rectHeight = Math.round(h * 0.76)
  }
}

// ── 预览播放控制 ──

function stopPreviewPlayback() {
  previewPlaying.value = false
  if (previewRafId !== null) {
    cancelAnimationFrame(previewRafId)
    previewRafId = null
  }
}

function togglePreviewPlayback() {
  if (previewPlaying.value) {
    stopPreviewPlayback()
    return
  }
  if (previewProgress.value >= 0.999) {
    previewProgress.value = 0
  }
  previewPlaying.value = true
  lastPreviewPerf = performance.now()
  const tick = (now: number) => {
    if (!previewPlaying.value) {
      previewRafId = null
      return
    }
    const dtMs = Math.max(0, Math.min(100, now - lastPreviewPerf))
    lastPreviewPerf = now
    const spanMs = Math.max(200, previewEndMs.value - previewStartMs.value)
    let next = previewProgress.value + dtMs / spanMs
    if (next >= 1) {
      if (previewLoop.value) {
        next = next % 1
      } else {
        previewProgress.value = 1
        drawStage()
        stopPreviewPlayback()
        return
      }
    }
    previewProgress.value = next
    drawStage()
    previewRafId = requestAnimationFrame(tick)
  }
  previewRafId = requestAnimationFrame(tick)
}

function onScrubberManualInput() {
  drawStage()
}

// ── 画布坐标系与交互 ──

interface StageViewportMetrics {
  canvasW: number
  canvasH: number
  screenX: number
  screenY: number
  screenDrawW: number
  screenDrawH: number
  scale: number
  waveRect: { x: number; y: number; w: number; h: number } | null
}

function computeStageMetrics(canvasW: number, canvasH: number): StageViewportMetrics {
  const sw = Math.max(10, store.screenWidth)
  const sh = Math.max(10, store.screenHeight)
  if (canvasW <= 0 || canvasH <= 0) {
    return {
      canvasW: 0,
      canvasH: 0,
      screenX: 0,
      screenY: 0,
      screenDrawW: 0,
      screenDrawH: 0,
      scale: 1,
      waveRect: null,
    }
  }
  const pad = 24

  let topOffset = pad
  let waveRect: { x: number; y: number; w: number; h: number } | null = null

  if (activeTab.value === 'audio') {
    const waveH = Math.max(84, Math.min(150, Math.round(canvasH * 0.28)))
    waveRect = { x: pad, y: 14, w: Math.max(60, canvasW - pad * 2), h: waveH }
    topOffset = waveRect.y + waveRect.h + 18
  }

  const availW = Math.max(40, canvasW - pad * 2)
  const availH = Math.max(40, canvasH - topOffset - pad)
  const scale = Math.min(availW / sw, availH / sh)
  const drawW = sw * scale
  const drawH = sh * scale
  const screenX = (canvasW - drawW) * 0.5
  const screenY = topOffset + (availH - drawH) * 0.5

  return {
    canvasW,
    canvasH,
    screenX,
    screenY,
    screenDrawW: drawW,
    screenDrawH: drawH,
    scale,
    waveRect,
  }
}

const stageMetrics = computed<StageViewportMetrics>(() =>
  computeStageMetrics(viewportSize.width, viewportSize.height)
)

const stageScreenStyle = computed(() => ({
  left: `${stageMetrics.value.screenX}px`,
  top: `${stageMetrics.value.screenY}px`,
  width: `${stageMetrics.value.screenDrawW}px`,
  height: `${stageMetrics.value.screenDrawH}px`,
}))

function measureStageViewport() {
  const el = stageViewportRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  if (rect.width > 0 && rect.height > 0) {
    viewportSize.width = rect.width
    viewportSize.height = rect.height
  }
}

function canvasToWorld(mx: number, my: number, m: StageViewportMetrics): { x: number; y: number } {
  return {
    x: (mx - m.screenX) / m.scale,
    y: (my - m.screenY) / m.scale,
  }
}

function worldToCanvas(wx: number, wy: number, m: StageViewportMetrics): { x: number; y: number } {
  return {
    x: m.screenX + wx * m.scale,
    y: m.screenY + wy * m.scale,
  }
}

type DragTarget =
  | { kind: 'anchor'; index: number }
  | { kind: 'handleIn'; index: number }
  | { kind: 'handleOut'; index: number }
  | { kind: 'camera-pivot' }
  | { kind: 'audio-scrub' }
  | null

let activeDrag: DragTarget = null

function hitTestBezier(mx: number, my: number, m: StageViewportMetrics): DragTarget {
  const hitR = 10
  // Prefer handles of currently selected node first, then all handles, then anchors (reverse order so end node wins overlap)
  const order = [
    selectedNodeIndex.value,
    ...bezierNodes.value.map((_, i) => i).filter((i) => i !== selectedNodeIndex.value),
  ]
  for (const i of order) {
    const n = bezierNodes.value[i]
    if (!n) continue
    const hOut = worldToCanvas(n.handleOut.x, n.handleOut.y, m)
    if (Math.hypot(mx - hOut.x, my - hOut.y) <= hitR) {
      return { kind: 'handleOut', index: i }
    }
    const hIn = worldToCanvas(n.handleIn.x, n.handleIn.y, m)
    if (Math.hypot(mx - hIn.x, my - hIn.y) <= hitR) {
      return { kind: 'handleIn', index: i }
    }
  }
  for (let i = bezierNodes.value.length - 1; i >= 0; i -= 1) {
    const n = bezierNodes.value[i]
    const p = worldToCanvas(n.x, n.y, m)
    if (Math.hypot(mx - p.x, my - p.y) <= hitR + 1) {
      return { kind: 'anchor', index: i }
    }
  }
  if (bezierTargetMode.value === 'batch' && hasActiveCameraTransform.value) {
    const piv = worldToCanvas(batchPathOpts.pivotX, batchPathOpts.pivotY, m)
    if (Math.hypot(mx - piv.x, my - piv.y) <= 17) {
      return { kind: 'camera-pivot' }
    }
  }
  return null
}

function getCanvasPointerCoords(event: PointerEvent | MouseEvent): { mx: number; my: number; metrics: StageViewportMetrics } | null {
  const canvas = stageCanvasRef.value
  if (!canvas) return null
  const rect = canvas.getBoundingClientRect()
  const mx = event.clientX - rect.left
  const my = event.clientY - rect.top
  return { mx, my, metrics: computeStageMetrics(rect.width, rect.height) }
}

function onCanvasPointerDown(event: PointerEvent) {
  if (event.button !== 0) return
  const info = getCanvasPointerCoords(event)
  if (!info) return
  const { mx, my, metrics } = info

  if (activeTab.value === 'bezier') {
    if (!showStageGuides.value) return
    const hit = hitTestBezier(mx, my, metrics)
    if (hit) {
      activeDrag = hit
      if (hit.kind === 'anchor' || hit.kind === 'handleIn' || hit.kind === 'handleOut') {
        selectedNodeIndex.value = hit.index
      }
      ;(event.currentTarget as HTMLElement)?.setPointerCapture?.(event.pointerId)
      drawStage()
      return
    }
    // Click empty area to append a new anchor node with smooth handles
    const world = canvasToWorld(mx, my, metrics)
    const nodes = bezierNodes.value
    const prev = nodes[nodes.length - 1]
    const dx = prev ? (world.x - prev.x) * 0.25 : 40
    const dy = prev ? (world.y - prev.y) * 0.25 : 0
    if (prev && nodes.length >= 2) {
      const prevPrev = nodes[nodes.length - 2]
      const tdx = (world.x - prevPrev.x) / 6
      const tdy = (world.y - prevPrev.y) / 6
      prev.handleIn = { x: prev.x - tdx, y: prev.y - tdy }
      prev.handleOut = { x: prev.x + tdx, y: prev.y + tdy }
    }
    nodes.push({
      x: world.x,
      y: world.y,
      handleIn: { x: world.x - dx, y: world.y - dy },
      handleOut: { x: world.x + dx, y: world.y + dy },
    })
    selectedNodeIndex.value = nodes.length - 1
    activeBezierPreset.value = ''
    activeDrag = { kind: 'anchor', index: nodes.length - 1 }
    ;(event.currentTarget as HTMLElement)?.setPointerCapture?.(event.pointerId)
    drawStage()
    return
  }

  if (activeTab.value === 'audio' && metrics.waveRect) {
    const wr = metrics.waveRect
    if (mx >= wr.x && mx <= wr.x + wr.w && my >= wr.y && my <= wr.y + wr.h) {
      activeDrag = { kind: 'audio-scrub' }
      previewProgress.value = Math.max(0, Math.min(1, (mx - wr.x) / wr.w))
      ;(event.currentTarget as HTMLElement)?.setPointerCapture?.(event.pointerId)
      drawStage()
    }
  }
}

function onCanvasPointerMove(event: PointerEvent) {
  const info = getCanvasPointerCoords(event)
  if (!info) return
  const { mx, my, metrics } = info

  if (!activeDrag) {
    if (activeTab.value === 'bezier') {
      if (!showStageGuides.value) {
        canvasCursor.value = 'default'
        return
      }
      const hit = hitTestBezier(mx, my, metrics)
      canvasCursor.value = !hit ? 'crosshair' : hit.kind === 'camera-pivot' ? 'move' : 'grab'
    } else if (activeTab.value === 'audio' && metrics.waveRect) {
      const wr = metrics.waveRect
      const insideWave = mx >= wr.x && mx <= wr.x + wr.w && my >= wr.y && my <= wr.y + wr.h
      canvasCursor.value = insideWave ? 'ew-resize' : 'default'
    } else {
      canvasCursor.value = 'default'
    }
    return
  }

  canvasCursor.value = 'grabbing'
  const world = canvasToWorld(mx, my, metrics)

  if (activeDrag.kind === 'anchor') {
    const n = bezierNodes.value[activeDrag.index]
    if (!n) return
    const dx = world.x - n.x
    const dy = world.y - n.y
    n.x = world.x
    n.y = world.y
    n.handleIn = { x: n.handleIn.x + dx, y: n.handleIn.y + dy }
    n.handleOut = { x: n.handleOut.x + dx, y: n.handleOut.y + dy }
    activeBezierPreset.value = ''
    drawStage()
  } else if (activeDrag.kind === 'handleIn') {
    const n = bezierNodes.value[activeDrag.index]
    if (!n) return
    n.handleIn = { x: world.x, y: world.y }
    if (!event.altKey) {
      // Smooth mirrored tangent
      n.handleOut = { x: n.x * 2 - world.x, y: n.y * 2 - world.y }
    }
    activeBezierPreset.value = ''
    drawStage()
  } else if (activeDrag.kind === 'handleOut') {
    const n = bezierNodes.value[activeDrag.index]
    if (!n) return
    n.handleOut = { x: world.x, y: world.y }
    if (!event.altKey) {
      n.handleIn = { x: n.x * 2 - world.x, y: n.y * 2 - world.y }
    }
    activeBezierPreset.value = ''
    drawStage()
  } else if (activeDrag.kind === 'camera-pivot') {
    batchPathOpts.pivotX = Math.round(world.x)
    batchPathOpts.pivotY = Math.round(world.y)
    drawStage()
  } else if (activeDrag.kind === 'audio-scrub' && metrics.waveRect) {
    const wr = metrics.waveRect
    previewProgress.value = Math.max(0, Math.min(1, (mx - wr.x) / wr.w))
    drawStage()
  }
}

function onCanvasPointerUp(event: PointerEvent) {
  if (activeDrag) {
    activeDrag = null
    ;(event.currentTarget as HTMLElement)?.releasePointerCapture?.(event.pointerId)
    canvasCursor.value = activeTab.value === 'bezier' && showStageGuides.value ? 'crosshair' : 'default'
  }
}

function onCanvasPointerLeave() {
  if (!activeDrag) {
    canvasCursor.value = 'default'
  }
}

function onCanvasContextMenu(event: MouseEvent) {
  if (activeTab.value !== 'bezier' || !showStageGuides.value || bezierNodes.value.length <= 2) return
  const info = getCanvasPointerCoords(event)
  if (!info) return
  const hit = hitTestBezier(info.mx, info.my, info.metrics)
  if (hit && hit.kind === 'anchor') {
    bezierNodes.value.splice(hit.index, 1)
    selectedNodeIndex.value = Math.min(hit.index, bezierNodes.value.length - 1)
    activeBezierPreset.value = ''
    drawStage()
  }
}

// ── 透明编辑辅助层绘制引擎（弹幕本体由 DanmakuPreviewSurface 按 PreviewRenderer 渲染） ──

function drawVirtualScreenFrame(ctx: CanvasRenderingContext2D, m: StageViewportMetrics) {
  ctx.save()
  if (showStageGuides.value) {
    // Subtle 4x4 grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.055)'
    ctx.lineWidth = 1
    for (let i = 1; i < 4; i += 1) {
      const gx = m.screenX + (m.screenDrawW * i) / 4
      const gy = m.screenY + (m.screenDrawH * i) / 4
      ctx.beginPath()
      ctx.moveTo(gx, m.screenY)
      ctx.lineTo(gx, m.screenY + m.screenDrawH)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(m.screenX, gy)
      ctx.lineTo(m.screenX + m.screenDrawW, gy)
      ctx.stroke()
    }
  }

  // Border
  ctx.strokeStyle = '#383b44'
  ctx.lineWidth = 1.5
  ctx.strokeRect(m.screenX, m.screenY, m.screenDrawW, m.screenDrawH)

  if (showStageGuides.value) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)'
    ctx.font = '11px Consolas, monospace'
    ctx.textAlign = 'right'
    ctx.textBaseline = 'top'
    ctx.fillText(`${store.screenWidth} × ${store.screenHeight}`, m.screenX + m.screenDrawW - 8, m.screenY + 6)
  }
  ctx.restore()
}

function drawBezierGuides(ctx: CanvasRenderingContext2D, m: StageViewportMetrics) {
  if (!showStageGuides.value) return
  const nodes = bezierNodes.value
  const isBatch = bezierTargetMode.value === 'batch'
  if (nodes.length === 0) return

  // 1. Curve polyline & speed-sampled seam dots
  if (nodes.length >= 2) {
    const poly = sampleBezierPolyline(nodes, bezierOpts.closed, 28)
    if (poly.length >= 2) {
      ctx.save()
      ctx.lineWidth = isBatch ? 2 : 2.5
      ctx.strokeStyle = isBatch ? 'rgba(100, 181, 246, 0.82)' : 'rgba(100, 181, 246, 0.92)'
      ctx.beginPath()
      const first = worldToCanvas(poly[0].x, poly[0].y, m)
      ctx.moveTo(first.x, first.y)
      for (let i = 1; i < poly.length; i += 1) {
        const pt = worldToCanvas(poly[i].x, poly[i].y, m)
        ctx.lineTo(pt.x, pt.y)
      }
      ctx.stroke()
      ctx.restore()
    }

    if (isBatch) {
      const dotCount = Math.min(60, Math.max(4, bezierOpts.samplingMetric === 'segments' ? bezierOpts.segments : 24))
      ctx.save()
      for (let k = 0; k <= dotCount; k += 1) {
        const pFrac = evaluateSpeedCurve(speedCurveNodes.value, k / dotCount)
        const s = sampleBezierByArcFraction(nodes, bezierOpts.closed, bezierTable.value, pFrac, true)
        const pt = worldToCanvas(s.x, s.y, m)
        ctx.fillStyle = '#64b5f6'
        ctx.globalAlpha = 0.65
        ctx.beginPath()
        ctx.arc(pt.x, pt.y, 2.2, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    } else {
      const baked = bezierBakeResult.value.danmakus
      ctx.save()
      for (let k = 0; k < baked.length; k += 1) {
        const seg = baked[k]
        const pt = worldToCanvas(seg.transform.start.x, seg.transform.start.y, m)
        ctx.fillStyle = seg.content.color
        ctx.globalAlpha = 0.82
        ctx.beginPath()
        ctx.arc(pt.x, pt.y, 2.5, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    }
  }

  // 2. Control handles & anchors
  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i]
    const anchor = worldToCanvas(n.x, n.y, m)
    const hIn = worldToCanvas(n.handleIn.x, n.handleIn.y, m)
    const hOut = worldToCanvas(n.handleOut.x, n.handleOut.y, m)
    const isSel = i === selectedNodeIndex.value

    ctx.save()
    ctx.strokeStyle = isSel ? 'rgba(100, 181, 246, 0.85)' : 'rgba(160, 175, 195, 0.4)'
    ctx.lineWidth = 1
    ctx.setLineDash([4, 3])
    ctx.beginPath()
    ctx.moveTo(hIn.x, hIn.y)
    ctx.lineTo(anchor.x, anchor.y)
    ctx.lineTo(hOut.x, hOut.y)
    ctx.stroke()
    ctx.setLineDash([])

    for (const h of [hIn, hOut]) {
      ctx.fillStyle = isSel ? '#64b5f6' : '#8592a6'
      ctx.strokeStyle = '#14161a'
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.arc(h.x, h.y, 4.2, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }

    ctx.fillStyle = isSel ? '#4caf50' : i === 0 ? '#ffd166' : '#e4e8f0'
    ctx.strokeStyle = '#101215'
    ctx.lineWidth = 1.8
    ctx.beginPath()
    ctx.arc(anchor.x, anchor.y, isSel ? 6.8 : 5.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()

    ctx.fillStyle = '#fff'
    ctx.font = 'bold 10px Consolas, monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'bottom'
    const tag =
      i === 0
        ? isBatch && batchPathOpts.pathMode === 'offset-start'
          ? 'S (0,0)'
          : 'S'
        : !bezierOpts.closed && i === nodes.length - 1
          ? 'E'
          : `${i + 1}`
    ctx.fillText(tag, anchor.x, anchor.y - 8)
    ctx.restore()
  }

  // 3. Playhead indicator on path (offset vector / tangent / pivot crosshair)
  if (nodes.length >= 2) {
    const arcFrac = evaluateSpeedCurve(speedCurveNodes.value, previewProgress.value)
    const sample = sampleBezierByArcFraction(nodes, bezierOpts.closed, bezierTable.value, arcFrac, true)
    const curPt = worldToCanvas(sample.x, sample.y, m)
    if (isBatch && batchPathOpts.pathMode === 'offset-start') {
      const originPt = worldToCanvas(nodes[0].x, nodes[0].y, m)
      const dx = Math.round(sample.x - nodes[0].x)
      const dy = Math.round(sample.y - nodes[0].y)
      ctx.save()
      ctx.strokeStyle = '#ffd166'
      ctx.lineWidth = 1.6
      ctx.setLineDash([4, 3])
      ctx.beginPath()
      ctx.moveTo(originPt.x, originPt.y)
      ctx.lineTo(curPt.x, curPt.y)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = '#ffd166'
      ctx.beginPath()
      ctx.arc(curPt.x, curPt.y, 4.5, 0, Math.PI * 2)
      ctx.fill()
      if (Math.hypot(dx, dy) > 2) {
        ctx.font = '11px Consolas, monospace'
        ctx.textAlign = 'left'
        ctx.textBaseline = 'bottom'
        ctx.fillText(`Δ(${dx >= 0 ? '+' : ''}${dx}, ${dy >= 0 ? '+' : ''}${dy})`, curPt.x + 8, curPt.y - 4)
      }
      ctx.restore()
    } else {
      ctx.save()
      ctx.strokeStyle = '#4caf50'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(curPt.x, curPt.y)
      ctx.lineTo(curPt.x + sample.tx * 22, curPt.y + sample.ty * 22)
      ctx.stroke()
      ctx.fillStyle = '#ffd166'
      ctx.beginPath()
      ctx.arc(curPt.x, curPt.y, 4.2, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
  }

  if (isBatch && hasActiveCameraTransform.value) {
    const eased = evaluateSpeedCurve(speedCurveNodes.value, previewProgress.value)
    const curZoom = batchPathOpts.zoomStart + (batchPathOpts.zoomEnd - batchPathOpts.zoomStart) * eased
    const curRot = batchPathOpts.rotStart + (batchPathOpts.rotEnd - batchPathOpts.rotStart) * eased
    const piv = worldToCanvas(batchPathOpts.pivotX, batchPathOpts.pivotY, m)
    ctx.save()
    ctx.strokeStyle = '#38bdf8'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(piv.x, piv.y, 11, 0, Math.PI * 2)
    ctx.moveTo(piv.x - 16, piv.y)
    ctx.lineTo(piv.x + 16, piv.y)
    ctx.moveTo(piv.x, piv.y - 16)
    ctx.lineTo(piv.x, piv.y + 16)
    ctx.stroke()
    ctx.fillStyle = '#38bdf8'
    ctx.font = '11px Consolas, monospace'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    ctx.fillText(
      `Pivot (${batchPathOpts.pivotX}, ${batchPathOpts.pivotY}) · ${curZoom.toFixed(2)}× · ${curRot.toFixed(1)}°`,
      piv.x + 14,
      piv.y + 6
    )
    ctx.restore()
  }
}

function drawAudioOverlay(ctx: CanvasRenderingContext2D, m: StageViewportMetrics) {
  const wr = m.waveRect
  const env = audioEnvelope.value

  // 1. Envelope waveform canvas panel
  if (wr) {
    ctx.save()
    ctx.fillStyle = '#14161a'
    ctx.strokeStyle = '#333742'
    ctx.lineWidth = 1
    ctx.fillRect(wr.x, wr.y, wr.w, wr.h)
    ctx.strokeRect(wr.x, wr.y, wr.w, wr.h)

    const gateY = wr.y + wr.h * (1 - audioOpts.threshold)
    ctx.strokeStyle = 'rgba(255, 183, 77, 0.55)'
    ctx.setLineDash([5, 4])
    ctx.beginPath()
    ctx.moveTo(wr.x, gateY)
    ctx.lineTo(wr.x + wr.w, gateY)
    ctx.stroke()
    ctx.setLineDash([])

    if (env.values.length >= 2) {
      const n = env.values.length
      const denom = env.peakRaw > 1e-8 ? env.peakRaw : 1
      ctx.fillStyle = 'rgba(100, 181, 246, 0.22)'
      ctx.beginPath()
      ctx.moveTo(wr.x, wr.y + wr.h)
      for (let i = 0; i < n; i += 1) {
        const px = wr.x + (i / (n - 1)) * wr.w
        const normRaw = Math.min(1, (env.rawValues[i] / denom) * audioOpts.sensitivity)
        const py = wr.y + wr.h * (1 - normRaw)
        ctx.lineTo(px, py)
      }
      ctx.lineTo(wr.x + wr.w, wr.y + wr.h)
      ctx.closePath()
      ctx.fill()

      ctx.strokeStyle = '#4caf50'
      ctx.lineWidth = 2
      ctx.beginPath()
      for (let i = 0; i < n; i += 1) {
        const px = wr.x + (i / (n - 1)) * wr.w
        const py = wr.y + wr.h * (1 - env.values[i])
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.stroke()
    }

    const cursorX = wr.x + previewProgress.value * wr.w
    ctx.strokeStyle = '#ff6b6b'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(cursorX, wr.y)
    ctx.lineTo(cursorX, wr.y + wr.h)
    ctx.stroke()

    ctx.fillStyle = '#9aa8b8'
    ctx.font = '11px Consolas, monospace'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    ctx.fillText(`包络波形 (${audioOpts.band.toUpperCase()} · 阈值 ${Math.round(audioOpts.threshold * 100)}%)`, wr.x + 8, wr.y + 6)
    ctx.restore()
  }

  // 2. Layout rectangle indicator when in visualizer mode
  if (audioState.decoded && audioOpts.outputMode === 'visualizer' && showStageGuides.value) {
    const r0 = worldToCanvas(audioOpts.rectX, audioOpts.rectY, m)
    ctx.save()
    ctx.strokeStyle = 'rgba(100, 181, 246, 0.45)'
    ctx.setLineDash([4, 4])
    ctx.strokeRect(r0.x, r0.y, audioOpts.rectWidth * m.scale, audioOpts.rectHeight * m.scale)
    ctx.restore()
  }
}

function drawStage() {
  const canvas = stageCanvasRef.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return

  if (Math.abs(viewportSize.width - rect.width) > 0.5 || Math.abs(viewportSize.height - rect.height) > 0.5) {
    viewportSize.width = rect.width
    viewportSize.height = rect.height
  }

  const dpr = Math.max(1, window.devicePixelRatio || 1)
  const targetW = Math.round(rect.width * dpr)
  const targetH = Math.round(rect.height * dpr)
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW
    canvas.height = targetH
  }

  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.save()
  ctx.scale(dpr, dpr)

  // Clear transparent overlay so DanmakuPreviewSurface shows directly underneath
  ctx.clearRect(0, 0, rect.width, rect.height)

  const metrics = computeStageMetrics(rect.width, rect.height)
  drawVirtualScreenFrame(ctx, metrics)

  if (activeTab.value === 'bezier') {
    drawBezierGuides(ctx, metrics)
  } else if (activeTab.value === 'crossfade' && showStageGuides.value) {
    const stripH = 6
    const stripY = metrics.screenY + metrics.screenDrawH - stripH - 6
    const stripX = metrics.screenX + 12
    const stripW = Math.max(40, metrics.screenDrawW - 24)
    const stops =
      crossfadeOpts.mode === 'multi-stop'
        ? crossfadeOpts.colorStops
        : [
            crossfadeOpts.useSourceColorAsStart && selectedDanmakus.value[0]
              ? selectedDanmakus.value[0].content.color
              : crossfadeOpts.startColor,
            crossfadeOpts.targetColor,
          ]
    if (stops.length >= 2) {
      const grad = ctx.createLinearGradient(stripX, 0, stripX + stripW, 0)
      stops.forEach((c, idx) => {
        grad.addColorStop(idx / (stops.length - 1), normalizeColor(c) || '#FFFFFF')
      })
      ctx.save()
      ctx.fillStyle = grad
      ctx.fillRect(stripX, stripY, stripW, stripH)
      ctx.strokeStyle = 'rgba(255,255,255,0.4)'
      ctx.lineWidth = 1
      ctx.strokeRect(stripX, stripY, stripW, stripH)
      const cx = stripX + previewProgress.value * stripW
      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(cx - 1.5, stripY - 3, 3, stripH + 6)
      ctx.restore()
    }
  } else if (activeTab.value === 'audio') {
    drawAudioOverlay(ctx, metrics)
  }

  ctx.restore()
}

// ── 原子提交烘焙结果 ──

async function handleCommitBake() {
  if (!canCommitBake.value) return

  const count = estimatedOutputCount.value
  if (count > 3000) {
    const ok = await notice.confirm(
      `本次动画烘焙预计生成 ${count} 条弹幕，可能会增加预览与导出的渲染开销。是否继续提交？`
    )
    if (!ok) return
  }

  try {
    if (activeTab.value === 'bezier') {
      if (bezierTargetMode.value === 'batch') {
        const res = bakeBatchBezierPath(batchBakeOptions.value)
        if (!res.danmakus.length) return
        const modeLabel = bezierOpts.bakeStyle === 'step' ? '逐帧跳变' : '平滑分段'
        const label = `动画烘焙: 批量路径与镜头·${modeLabel} (${res.danmakus.length}条)`
        const committed = store.commitBakedDanmakus({
          drafts: res.danmakus,
          replaceIds: batchPathOpts.replaceSelected ? selectedDanmakus.value.map((d) => d.id) : undefined,
          historyLabel: label,
        })
        res.warnings.forEach((w) => notice.log(`[动画烘焙] ${w}`, 'warn'))
        notice.log(`${label}，已写入工程`, 'success')
        setStatus(`已烘焙 ${committed.createdIds.length} 条批量路径弹幕（可 Ctrl+Z 撤销）`, 'success')
      } else {
        const res = bezierBakeResult.value
        if (!res.danmakus.length) return
        const modeLabel = bezierOpts.bakeStyle === 'step' ? '逐帧跳变' : '平滑分段'
        const label = `动画烘焙: 贝塞尔路径·${modeLabel} (${res.danmakus.length}条)`
        const committed = store.commitBakedDanmakus({
          drafts: res.danmakus,
          historyLabel: label,
        })
        res.warnings.forEach((w) => notice.log(`[动画烘焙] ${w}`, 'warn'))
        notice.log(`${label}，已写入工程`, 'success')
        setStatus(`已生成 ${committed.createdIds.length} 条路径弹幕（可 Ctrl+Z 撤销）`, 'success')
      }
    } else if (activeTab.value === 'crossfade') {
      const res = crossfadeBakeResult.value
      if (!res.danmakus.length) return
      const label = `动画烘焙: 双层叠色渐变 (${res.danmakus.length}条)`
      const committed = store.commitBakedDanmakus({
        drafts: res.danmakus,
        replaceIds: crossfadeOpts.replaceSelected ? selectedDanmakus.value.map((d) => d.id) : undefined,
        historyLabel: label,
      })
      notice.log(`${label}，已写入工程`, 'success')
      setStatus(`已生成 ${committed.createdIds.length} 条叠色弹幕（可 Ctrl+Z 撤销）`, 'success')
    } else if (activeTab.value === 'trail') {
      const res = trailBakeResult.value
      if (!res.trails.length) return
      const label = `动画烘焙: 运动残影 (${res.trails.length}条)`
      const committed = store.commitBakedDanmakus({
        drafts: res.trails,
        updateItems: res.updatedSources,
        historyLabel: label,
      })
      res.warnings.forEach((w) => notice.log(`[动画烘焙] ${w}`, 'warn'))
      notice.log(`${label}，已写入工程`, 'success')
      setStatus(`已生成 ${committed.createdIds.length} 条残影弹幕（可 Ctrl+Z 撤销）`, 'success')
    } else if (activeTab.value === 'audio') {
      if (audioOpts.outputMode === 'visualizer') {
        const res = audioVisualizerPreviewBake.value
        if (!res || !res.danmakus.length) return
        const label = `动画烘焙: 音频频谱柱状条 (${res.danmakus.length}条)`
        const committed = store.commitBakedDanmakus({
          drafts: res.danmakus,
          historyLabel: label,
        })
        res.warnings.forEach((w) => notice.log(`[动画烘焙] ${w}`, 'warn'))
        notice.log(`${label}，已写入工程`, 'success')
        setStatus(`已生成 ${committed.createdIds.length} 条频谱柱弹幕（可 Ctrl+Z 撤销）`, 'success')
      } else {
        const res = bakeAudioModulation({
          sources: selectedDanmakus.value,
          envelope: audioEnvelope.value,
          yBouncePx: audioOpts.yBouncePx,
          xJitterPx: audioOpts.xJitterPx,
          sizePulsePx: audioOpts.sizePulsePx,
          opacityFlashDepth: audioOpts.opacityFlashDepth,
          seamOverlapMs: audioOpts.seamOverlapMs,
          maxLayers: store.maxLayers,
          allowNegativeValues: store.allowNegativeValues,
        })
        if (!res.danmakus.length) return
        const label = `动画烘焙: 音频律动调制 (${res.danmakus.length}条)`
        const committed = store.commitBakedDanmakus({
          drafts: res.danmakus,
          replaceIds: audioOpts.replaceSelected ? selectedDanmakus.value.map((d) => d.id) : undefined,
          historyLabel: label,
        })
        res.warnings.forEach((w) => notice.log(`[动画烘焙] ${w}`, 'warn'))
        notice.log(`${label}，已写入工程`, 'success')
        setStatus(`已烘焙 ${committed.createdIds.length} 条音频律动切片（可 Ctrl+Z 撤销）`, 'success')
      }
    }

    if (closeAfterBake.value) {
      closePanel()
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    setStatus(`烘焙失败：${msg}`, 'error')
    notice.alert(msg, 'warn', '动画烘焙失败')
  }
}

// ── 生命周期与监听器 ──

function attachResizeObserver() {
  stageResizeObserver?.disconnect()
  stageResizeObserver = null
  const viewport = stageViewportRef.value
  if (!viewport || typeof ResizeObserver === 'undefined') return
  stageResizeObserver = new ResizeObserver(() => {
    measureStageViewport()
    drawStage()
  })
  stageResizeObserver.observe(viewport)
}

watch(
  () => props.visible,
  async (isVisible) => {
    if (!isVisible) {
      stopPreviewPlayback()
      return
    }
    bezierOpts.startTime = Math.max(0, Math.round(store.currentTime))
    batchPathOpts.pivotX = Math.round(store.screenWidth / 2)
    batchPathOpts.pivotY = Math.round(store.screenHeight / 2)
    if (selectedDanmakus.value.length > 0) {
      bezierTargetMode.value = 'batch'
      batchPathOpts.startMs = selectionBounds.value.startMs
      batchPathOpts.endMs = selectionBounds.value.endMs
    } else {
      bezierTargetMode.value = 'create'
    }
    if (bezierNodes.value.length < 2) {
      if (bezierTargetMode.value === 'batch') {
        applyCameraPathPreset('cam-pan')
      } else {
        applyBezierPreset('arc')
      }
    }
    if (audioOpts.rectWidth > store.screenWidth || audioOpts.rectHeight > store.screenHeight) {
      applyVisualizerLayout('bottom')
    }
    if (activeTab.value === 'audio' && store.mediaUrl) {
      void decodeCurrentMedia(false)
    }
    await nextTick()
    measureStageViewport()
    attachResizeObserver()
    drawStage()
    previewSurfaceRef.value?.renderNow()
  },
  { immediate: true }
)

watch(
  () => store.mediaUrl,
  (url) => {
    if (!url) {
      audioDecodeAbort?.abort()
      audioState.decoded = null
      audioState.mediaUrl = ''
      audioState.error = ''
    } else if (props.visible && activeTab.value === 'audio') {
      void decodeCurrentMedia(true)
    }
  }
)

watch(
  [
    activeTab,
    bezierTargetMode,
    bezierNodes,
    speedCurveNodes,
    bezierOpts,
    batchPathOpts,
    crossfadeOpts,
    trailOpts,
    audioOpts,
    showStageGuides,
    () => selectedDanmakus.value,
    () => store.screenWidth,
    () => store.screenHeight,
    () => audioState.decoded,
  ],
  () => {
    if (!props.visible) return
    drawStage()
  },
  { deep: true }
)

watch(
  () => audioOpts.outputMode,
  (mode) => {
    if (mode === 'modulate' && selectedDanmakus.value.length > 0) {
      const maxMs = audioState.decoded ? Math.round(audioState.decoded.durationMs) : Infinity
      const s = Math.max(0, Math.min(selectionBounds.value.startMs, Math.max(0, maxMs - 100)))
      const e = Math.min(maxMs, Math.max(s + 100, selectionBounds.value.endMs))
      if (Number.isFinite(e) && e > s) {
        audioOpts.startMs = s
        audioOpts.endMs = e
      }
    }
  }
)

function isModalTextInput(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable
  )
}

function handleModalKeydown(event: KeyboardEvent) {
  if (!props.visible || event.isComposing || event.keyCode === 229) return
  if (isModalTextInput(event.target)) return

  if (event.code === 'Space' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    event.preventDefault()
    togglePreviewPlayback()
    return
  }

  if (
    activeTab.value === 'bezier' &&
    (event.key === 'Delete' || event.key === 'Backspace') &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey
  ) {
    event.preventDefault()
    deleteSelectedBezierNode()
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleModalKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleModalKeydown)
  stopPreviewPlayback()
  audioDecodeAbort?.abort()
  stageResizeObserver?.disconnect()
  stageResizeObserver = null
  if (statusTimer) {
    clearTimeout(statusTimer)
    statusTimer = null
  }
})
</script>

<style scoped>
.baker-overlay {
  position: fixed;
  inset: 0;
  z-index: 9996;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.6);
  backdrop-filter: blur(4px);
}

.baker-modal {
  width: min(1360px, calc(100vw - 36px));
  height: min(880px, calc(100vh - 36px));
  display: flex;
  flex-direction: column;
  background: #1e1e1e;
  border: 1px solid #333;
  border-radius: 10px;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.56);
  overflow: hidden;
  color: #e4e4e4;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 12px 18px;
  border-bottom: 1px solid #333;
  background: linear-gradient(180deg, #252525 0%, #1e1e1e 100%);
  flex-shrink: 0;
}

.header-title-wrap h2 {
  margin: 0;
  font-size: 16px;
  color: #f4f4f4;
}

.header-title-wrap p {
  margin: 3px 0 0;
  font-size: 11px;
  color: #9aa0a6;
}

.mode-tabs {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.mode-tab {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 6px 11px;
  border: 1px solid #38383c;
  border-radius: 5px;
  background: #252525;
  color: #c4c4c8;
  cursor: pointer;
  transition: all 0.15s ease;
}

.mode-tab:hover {
  border-color: #5a5a62;
  color: #fff;
}

.mode-tab.active {
  background: #204933;
  border-color: #4caf50;
  color: #fff;
}

.mode-tab-title {
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.2;
}

.mode-tab-sub {
  font-size: 10px;
  opacity: 0.78;
  margin-top: 2px;
}

.icon-btn {
  padding: 7px 14px;
  border: 1px solid #444;
  border-radius: 4px;
  background: #2b2b2e;
  color: #ddd;
  font-size: 12px;
  cursor: pointer;
  flex-shrink: 0;
}

.icon-btn:hover {
  background: #38383c;
  color: #fff;
}

.modal-body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 432px;
}

/* 左侧画布列 */
.stage-column {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: #1a1a1a;
  border-right: 1px solid #333;
}

.stage-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 8px 14px;
  border-bottom: 1px solid #2c2c30;
  background: #1e1e1e;
}

.stage-hint-text {
  font-size: 11.5px;
  color: #9ea6b2;
}

.stage-toolbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.audio-badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 4px;
  font-family: Consolas, monospace;
}

.audio-badge.ready {
  background: #1e3529;
  border: 1px solid #35704c;
  color: #8ce99a;
}

.audio-badge.loading {
  background: #1e2d3e;
  border: 1px solid #355f8c;
  color: #64b5f6;
}

.audio-badge.warn {
  background: #3a2b17;
  border: 1px solid #725429;
  color: #ffcc80;
}

.stage-viewport {
  flex: 1;
  min-height: 0;
  position: relative;
  background: #17171a;
  overflow: hidden;
}

.stage-screen-layer {
  position: absolute;
  background: #000;
  overflow: hidden;
  pointer-events: none;
}

.preview-canvas {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
}

.stage-empty-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px;
  text-align: center;
  background: rgba(18, 18, 22, 0.78);
  pointer-events: auto;
}

.empty-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: #ececec;
}

.empty-sub {
  margin: 0;
  font-size: 12px;
  color: #9fa6b2;
  max-width: 440px;
  line-height: 1.5;
}

.scrubber-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  border-top: 1px solid #2b2b2f;
  background: #1d1d20;
}

.play-btn {
  min-width: 68px;
  text-align: center;
}

.scrubber-range {
  flex: 1;
  accent-color: #64b5f6;
  cursor: pointer;
}

.scrubber-time {
  font-family: Consolas, monospace;
  font-size: 11px;
  color: #b4beca;
  min-width: 162px;
  text-align: right;
}

.warning-strip {
  padding: 7px 14px;
  border-top: 1px solid #5c4520;
  background: #2c2316;
  color: #f4cd80;
  font-size: 12px;
}

.stage-footer {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 14px;
  border-top: 1px solid #2e2e32;
  background: #1e1e1e;
}

.stats-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.stat-pill {
  padding: 3px 8px;
  border-radius: 4px;
  background: #252525;
  border: 1px solid #35353a;
  font-size: 11px;
  color: #bdbdc4;
}

.stat-pill strong {
  color: #f0f0f0;
  font-weight: 600;
}

.stat-pill.highlight {
  border-color: #316944;
  background: #1b2f23;
  color: #a4ebb6;
}

.stat-pill.highlight strong {
  color: #6ee78e;
}

.stat-pill.warn {
  border-color: #7c5c26;
  background: #332716;
  color: #ffd080;
}

.stat-pill.danger {
  border-color: #7b3030;
  background: #331919;
  color: #ffb2b2;
}

.footer-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  flex-wrap: wrap;
}

.status-hint {
  margin-right: auto;
  font-size: 12px;
  color: #9aa0a6;
}

.status-hint.success {
  color: #7ee29a;
}

.status-hint.error {
  color: #ff9c9c;
}

/* 右侧控制栏 */
.controls-column {
  min-height: 0;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: #1e1e1e;
}

.control-card {
  flex-shrink: 0;
  border: 1px solid #333;
  border-radius: 6px;
  background: #252525;
  overflow: hidden;
}

.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid #303034;
  background: #29292c;
}

.card-header h3 {
  margin: 0;
  font-size: 12.5px;
  color: #64b5f6;
}

.card-badge {
  font-size: 10.5px;
  color: #8fd3a4;
  background: rgba(76, 175, 80, 0.14);
  border: 1px solid rgba(76, 175, 80, 0.35);
  border-radius: 3px;
  padding: 1px 6px;
}

.preset-group-label {
  font-size: 11px;
  color: #9ba5b4;
  margin-top: 2px;
}

.selected-node-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 6px 8px;
  border-radius: 4px;
  border: 1px solid #32343c;
  background: #1d1e23;
}

.node-badge {
  font-size: 11px;
  font-weight: 600;
  color: #ffd166;
  font-family: Consolas, monospace;
  margin-right: auto;
}

.inline-coord {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: #aeb6c2;
}

.inline-coord input {
  width: 62px;
  padding: 2px 5px;
  border: 1px solid #3e404a;
  border-radius: 3px;
  background: #2a2c33;
  color: #efefef;
  font-size: 11px;
  font-family: Consolas, monospace;
}

.mini-links {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.card-body {
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.preset-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.preset-btn {
  padding: 6px 8px;
  border: 1px solid #3c3c42;
  border-radius: 4px;
  background: #2d2d32;
  color: #d4d4da;
  font-size: 11.5px;
  cursor: pointer;
  transition: all 0.14s ease;
}

.preset-btn:hover {
  border-color: #64b5f6;
  color: #fff;
}

.preset-btn.active {
  border-color: #4caf50;
  background: #204933;
  color: #fff;
}

.field-stack {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 11.5px;
  color: #c8c8ce;
}

.field-label {
  font-size: 11.5px;
  color: #c8c8ce;
}

.field-row {
  display: grid;
  gap: 8px;
}

.field-row.two-col {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.field-row.three-col {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.field-row.four-col {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.field-row.align-center {
  align-items: center;
}

.pair-nums {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.text-input,
.num-input,
.select-input {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid #3f3f45;
  border-radius: 4px;
  background: #303035;
  color: #efefef;
  font-size: 12px;
  padding: 5px 8px;
}

.text-input.mono {
  font-family: Consolas, monospace;
}

.num-input.small {
  width: 68px;
  flex-shrink: 0;
  padding: 4px 6px;
}

.text-input:focus,
.num-input:focus,
.select-input:focus {
  outline: none;
  border-color: #64b5f6;
}

.slider-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 11.5px;
  color: #c8c8ce;
}

.slider-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.slider-with-num {
  display: flex;
  align-items: center;
  gap: 8px;
}

.val-tag {
  font-family: Consolas, monospace;
  font-size: 11px;
  color: #64b5f6;
}

input[type='range'] {
  width: 100%;
  accent-color: #4caf50;
  cursor: pointer;
}

.color-pair {
  display: flex;
  align-items: center;
  gap: 6px;
}

.color-input {
  width: 32px;
  height: 27px;
  padding: 2px;
  border: 1px solid #3f3f45;
  border-radius: 4px;
  background: #303035;
  cursor: pointer;
  flex-shrink: 0;
}

.compact-hex {
  min-width: 0;
}

.segmented {
  display: inline-flex;
  border: 1px solid #3d3d43;
  border-radius: 4px;
  overflow: hidden;
  background: #1d1d20;
}

.segmented.full {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  width: 100%;
}

.seg-btn {
  padding: 6px 8px;
  border: none;
  background: transparent;
  color: #b8b8be;
  font-size: 11.5px;
  cursor: pointer;
  transition: background 0.14s, color 0.14s;
}

.segmented.compact .seg-btn {
  padding: 4px 6px;
  font-size: 11px;
}

.seg-btn:hover {
  color: #fff;
}

.seg-btn.active {
  background: #27683b;
  color: #fff;
}

.custom-bezier-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border-radius: 4px;
  border: 1px solid #34343b;
  background: #1d1d21;
}

.easing-mini-svg {
  width: 100%;
  height: 58px;
  display: block;
}

.gradient-preview-strip {
  height: 16px;
  border-radius: 4px;
  border: 1px solid #444;
}

.stops-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.stop-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.stop-idx {
  width: 24px;
  font-family: Consolas, monospace;
  font-size: 11px;
  color: #9aa0a6;
}

.hint-box {
  padding: 7px 9px;
  border-radius: 4px;
  border: 1px solid #2e4c5f;
  background: #1a2630;
  color: #9fd3f7;
  font-size: 11px;
  line-height: 1.45;
}

.hint-line {
  font-size: 11px;
  color: #8f939a;
}

.inline-check {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: #d4d4d8;
  cursor: pointer;
}

.inline-check.compact-check {
  font-size: 11px;
  color: #b4beca;
}

.inline-check input[type='checkbox'] {
  accent-color: #4caf50;
  cursor: pointer;
}

.inline-checks-col {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-top: 12px;
}

.label-with-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.link-btn {
  border: none;
  background: transparent;
  color: #64b5f6;
  font-size: 11px;
  padding: 0;
  cursor: pointer;
}

.link-btn:hover:not(:disabled) {
  text-decoration: underline;
}

.quick-pills {
  display: flex;
  gap: 5px;
}

.quick-pills.wrap {
  flex-wrap: wrap;
}

.btn-primary,
.btn-secondary,
.mini-btn {
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
  transition: all 0.14s ease;
}

.btn-primary {
  padding: 7px 14px;
  border: 1px solid #4caf50;
  background: #27683b;
  color: #fff;
  font-weight: 600;
}

.btn-primary:hover:not(:disabled) {
  background: #2f8349;
}

.btn-secondary {
  padding: 7px 12px;
  border: 1px solid #45454b;
  background: #2e2e33;
  color: #e2e2e2;
}

.btn-secondary:hover:not(:disabled) {
  background: #3a3a41;
  color: #fff;
}

.mini-btn {
  padding: 4px 8px;
  border: 1px solid #424248;
  background: #2c2c31;
  color: #d4d4da;
  font-size: 11px;
  white-space: nowrap;
}

.mini-btn:hover:not(:disabled) {
  background: #3a3a42;
  color: #fff;
}

.mini-btn.accent {
  border-color: #3c82b8;
  background: #1d394e;
  color: #b7e2ff;
}

button:disabled,
input:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

@media (max-width: 1020px) {
  .modal-body {
    grid-template-columns: 1fr;
    grid-template-rows: minmax(280px, 1fr) minmax(260px, 1fr);
  }

  .stage-column {
    border-right: none;
    border-bottom: 1px solid #333;
  }
}
</style>
