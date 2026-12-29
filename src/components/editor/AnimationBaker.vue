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
                <button type="button" class="mini-btn" @click="applyBezierPreset('arc')">重置</button>
              </template>

              <template v-else-if="activeTab === 'camera'">
                <button type="button" class="mini-btn" @click="resetCameraPivotToCenter">锚点居中</button>
                <button type="button" class="mini-btn" @click="resetCameraParams">重置镜头</button>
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

          <div class="stage-viewport">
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
              <p class="empty-sub">在时间轴或预览区选中弹幕后，即可在此实时预览并烘焙效果</p>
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
              <span v-if="activeTab === 'camera' && estimatedOutputCount > 1500" class="stat-pill warn">
                数量较大，建议降低 FPS 或缩小时间区间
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
          <!-- ═══ Tab 1: 贝塞尔路径烘焙 ═══ -->
          <template v-if="activeTab === 'bezier'">
            <section class="control-card">
              <div class="card-header">
                <h3>路径预设与载入</h3>
                <button
                  type="button"
                  class="link-btn"
                  :disabled="selectedDanmakus.length === 0"
                  title="复制当前选中弹幕的文本、字体、字号、颜色、描边、时间，并将路径起点对齐到该弹幕起点"
                  @click="loadBezierFromSelected"
                >
                  从当前选中弹幕载入样式与起点
                </button>
              </div>
              <div class="card-body">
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
                <div class="hint-line">
                  当前 {{ bezierNodes.length }} 个锚点 · 选中节点：{{ selectedNodeIndex >= 0 ? `#${selectedNodeIndex + 1}` : '无' }}
                </div>
              </div>
            </section>

            <section class="control-card">
              <div class="card-header">
                <h3>弹幕样式与颜色</h3>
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
              </div>
            </section>

            <section class="control-card">
              <div class="card-header">
                <h3>时间、分段与速度曲线</h3>
              </div>
              <div class="card-body">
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

                <label class="slider-field">
                  <div class="slider-head">
                    <span>分段数量 (2~200)</span>
                    <span class="val-tag">{{ bezierOpts.segments }} 段</span>
                  </div>
                  <div class="slider-with-num">
                    <input v-model.number="bezierOpts.segments" type="range" min="2" max="200" step="1" />
                    <input v-model.number="bezierOpts.segments" type="number" min="2" max="200" class="num-input small" />
                  </div>
                </label>

                <label class="field-stack">
                  <span>速度曲线（弧长重参数化）</span>
                  <select v-model="bezierOpts.speedProfile" class="select-input">
                    <option value="linear">近似匀速（弧长均匀）</option>
                    <option value="ease-in">Ease In（缓入加速）</option>
                    <option value="ease-out">Ease Out（缓出减速）</option>
                    <option value="ease-in-out">Ease In-Out（两头缓中间快）</option>
                    <option value="custom-bezier">自定义 Cubic-Bezier</option>
                  </select>
                </label>

                <div v-if="bezierOpts.speedProfile === 'custom-bezier'" class="custom-bezier-box">
                  <div class="field-row four-col">
                    <label class="field-stack">
                      <span>x1</span>
                      <input v-model.number="bezierOpts.customX1" type="number" min="0" max="1" step="0.05" class="num-input" />
                    </label>
                    <label class="field-stack">
                      <span>y1</span>
                      <input v-model.number="bezierOpts.customY1" type="number" min="-1" max="2" step="0.05" class="num-input" />
                    </label>
                    <label class="field-stack">
                      <span>x2</span>
                      <input v-model.number="bezierOpts.customX2" type="number" min="0" max="1" step="0.05" class="num-input" />
                    </label>
                    <label class="field-stack">
                      <span>y2</span>
                      <input v-model.number="bezierOpts.customY2" type="number" min="-1" max="2" step="0.05" class="num-input" />
                    </label>
                  </div>
                  <svg class="easing-mini-svg" viewBox="0 0 120 60" aria-hidden="true">
                    <rect x="8" y="6" width="104" height="48" fill="#151518" stroke="#333" rx="3" />
                    <path :d="customEasingSvgPath" fill="none" stroke="#64b5f6" stroke-width="2" />
                  </svg>
                </div>

                <label class="slider-field">
                  <div class="slider-head">
                    <span>接缝重叠 (ms，消除帧间闪烁)</span>
                    <span class="val-tag">{{ bezierOpts.seamOverlapMs }} ms</span>
                  </div>
                  <input v-model.number="bezierOpts.seamOverlapMs" type="range" min="0" max="50" step="1" />
                </label>
              </div>
            </section>

            <section class="control-card">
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

          <!-- ═══ Tab 2: 虚拟 2D 镜头 / 震屏烘焙 ═══ -->
          <template v-else-if="activeTab === 'camera'">
            <section class="control-card">
              <div class="card-header">
                <h3>作用对象与时间范围</h3>
              </div>
              <div class="card-body">
                <div class="segmented full">
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: cameraOpts.replaceSelected }"
                    @click="cameraOpts.replaceSelected = true"
                  >
                    替换选中弹幕
                  </button>
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: !cameraOpts.replaceSelected }"
                    @click="cameraOpts.replaceSelected = false"
                  >
                    生成新副本
                  </button>
                </div>

                <div class="segmented full compact">
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: cameraOpts.timeSpanMode === 'selection' }"
                    @click="cameraOpts.timeSpanMode = 'selection'"
                  >
                    跟随选中范围 ({{ selectionBounds.startMs }}~{{ selectionBounds.endMs }}ms)
                  </button>
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: cameraOpts.timeSpanMode === 'custom' }"
                    @click="cameraOpts.timeSpanMode = 'custom'"
                  >
                    自定义时间段
                  </button>
                </div>

                <div v-if="cameraOpts.timeSpanMode === 'custom'" class="field-row two-col">
                  <label class="field-stack">
                    <span>起始时间 (ms)</span>
                    <input v-model.number="cameraOpts.startMs" type="number" min="0" step="50" class="num-input" />
                  </label>
                  <label class="field-stack">
                    <span>结束时间 (ms)</span>
                    <input v-model.number="cameraOpts.endMs" type="number" min="1" step="50" class="num-input" />
                  </label>
                </div>
              </div>
            </section>

            <section class="control-card">
              <div class="card-header">
                <h3>镜头平移 / 缩放 / 旋转</h3>
                <div class="quick-pills">
                  <button type="button" class="mini-btn" @click="applyCameraPreset('zoom-in')">推近</button>
                  <button type="button" class="mini-btn" @click="applyCameraPreset('zoom-out')">拉远</button>
                  <button type="button" class="mini-btn" @click="applyCameraPreset('impact')">重击震屏</button>
                </div>
              </div>
              <div class="card-body">
                <div class="field-row two-col">
                  <label class="field-stack">
                    <span>平移起点 X / Y</span>
                    <div class="pair-nums">
                      <input v-model.number="cameraOpts.panStartX" type="number" step="10" class="num-input" placeholder="X" />
                      <input v-model.number="cameraOpts.panStartY" type="number" step="10" class="num-input" placeholder="Y" />
                    </div>
                  </label>
                  <label class="field-stack">
                    <span>平移终点 X / Y</span>
                    <div class="pair-nums">
                      <input v-model.number="cameraOpts.panEndX" type="number" step="10" class="num-input" placeholder="X" />
                      <input v-model.number="cameraOpts.panEndY" type="number" step="10" class="num-input" placeholder="Y" />
                    </div>
                  </label>
                </div>

                <div class="field-row two-col">
                  <label class="field-stack">
                    <span>缩放起点 (倍)</span>
                    <input v-model.number="cameraOpts.zoomStart" type="number" min="0.1" max="6" step="0.05" class="num-input" />
                  </label>
                  <label class="field-stack">
                    <span>缩放终点 (倍)</span>
                    <input v-model.number="cameraOpts.zoomEnd" type="number" min="0.1" max="6" step="0.05" class="num-input" />
                  </label>
                </div>

                <div class="field-row two-col">
                  <label class="field-stack">
                    <span>旋转起点 (°)</span>
                    <input v-model.number="cameraOpts.rotStart" type="number" min="-720" max="720" step="5" class="num-input" />
                  </label>
                  <label class="field-stack">
                    <span>旋转终点 (°)</span>
                    <input v-model.number="cameraOpts.rotEnd" type="number" min="-720" max="720" step="5" class="num-input" />
                  </label>
                </div>

                <div class="field-row two-col">
                  <label class="field-stack">
                    <span>缩放/旋转中心 X</span>
                    <input v-model.number="cameraOpts.pivotX" type="number" step="10" class="num-input" />
                  </label>
                  <label class="field-stack">
                    <div class="label-with-btn">
                      <span>缩放/旋转中心 Y</span>
                      <button type="button" class="link-btn" @click="resetCameraPivotToCenter">画布中心</button>
                    </div>
                    <input v-model.number="cameraOpts.pivotY" type="number" step="10" class="num-input" />
                  </label>
                </div>
              </div>
            </section>

            <section class="control-card">
              <div class="card-header">
                <h3>程序化震屏（Shake）</h3>
                <button type="button" class="link-btn" @click="randomizeCameraSeed">随机种子</button>
              </div>
              <div class="card-body">
                <div class="field-row three-col">
                  <label class="field-stack">
                    <span>振幅 X (px)</span>
                    <input v-model.number="cameraOpts.shakeAmpX" type="number" min="0" max="300" step="2" class="num-input" />
                  </label>
                  <label class="field-stack">
                    <span>振幅 Y (px)</span>
                    <input v-model.number="cameraOpts.shakeAmpY" type="number" min="0" max="300" step="2" class="num-input" />
                  </label>
                  <label class="field-stack">
                    <span>旋转抖动 (°)</span>
                    <input v-model.number="cameraOpts.shakeRotDeg" type="number" min="0" max="90" step="0.5" class="num-input" />
                  </label>
                </div>

                <div class="field-row three-col">
                  <label class="field-stack">
                    <span>频率 (Hz)</span>
                    <input v-model.number="cameraOpts.shakeFreqHz" type="number" min="0.5" max="60" step="1" class="num-input" />
                  </label>
                  <label class="field-stack">
                    <span>衰减包络</span>
                    <select v-model="cameraOpts.shakeDecay" class="select-input">
                      <option value="none">无衰减</option>
                      <option value="exponential">指数衰减</option>
                      <option value="fade-in-out">渐入渐出</option>
                    </select>
                  </label>
                  <label class="field-stack">
                    <span>确定性种子</span>
                    <input v-model.number="cameraOpts.shakeSeed" type="number" step="1" class="num-input" />
                  </label>
                </div>
              </div>
            </section>

            <section class="control-card">
              <div class="card-header">
                <h3>采样帧率与缓动</h3>
              </div>
              <div class="card-body">
                <div class="field-stack">
                  <span>采样 FPS</span>
                  <div class="segmented full compact">
                    <button
                      v-for="fps in FPS_CHOICES"
                      :key="fps"
                      type="button"
                      class="seg-btn"
                      :class="{ active: cameraOpts.fps === fps }"
                      @click="cameraOpts.fps = fps"
                    >
                      {{ fps }} FPS
                    </button>
                  </div>
                </div>

                <div class="field-row two-col">
                  <label class="field-stack">
                    <span>镜头缓动曲线</span>
                    <select v-model="cameraOpts.easing" class="select-input">
                      <option value="linear">线性匀速</option>
                      <option value="ease-in">Ease In</option>
                      <option value="ease-out">Ease Out</option>
                      <option value="ease-in-out">Ease In-Out</option>
                    </select>
                  </label>
                  <label class="field-stack">
                    <span>接缝重叠 (ms)</span>
                    <input v-model.number="cameraOpts.seamOverlapMs" type="number" min="0" max="50" step="1" class="num-input" />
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
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import type { DanmakuItem } from '@/core/danmaku'
import { formatFontFamilyForCanvas } from '@/core/videoExport/danmakuRenderer'
import { useEditorStore } from '@/store/editor'
import { useNoticeStore } from '@/store/notice'
import { normalizeColor } from '@/utils/validation'
import {
  bakeBezierPath,
  bakeCameraShake,
  bakeColorCrossfade,
  bakeMotionTrail,
  buildBezierArcLengthTable,
  createBezierPreset,
  estimateCameraBakeCount,
  evaluateCameraAt,
  evaluateDanmakuStateAt,
  evaluateSpeedProfile,
  getSelectionTimeBounds,
  interpolateColor,
  resolveCameraWindow,
  sampleBezierByArcFraction,
  sampleBezierPolyline,
  solveCubicBezierY,
  transformPointByCamera,
  type BezierNode,
  type BezierPresetId,
  type CameraShakeDecayMode,
  type ColorCrossfadeMode,
  type ColorCrossfadeStrategy,
  type ColorInterpolationSpace,
  type SpeedProfileId,
  type TrailDecayCurve,
  type TrailLayerPlacement,
} from '@/utils/animationBaker'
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
} from '@/utils/audioReactive'

type BakerTabId = 'bezier' | 'camera' | 'crossfade' | 'trail' | 'audio'

const BAKER_TABS: ReadonlyArray<{ id: BakerTabId; label: string; sub: string }> = [
  { id: 'bezier', label: '贝塞尔路径', sub: '曲线与切线' },
  { id: 'camera', label: '2D 镜头 / 震屏', sub: '平移缩放抖动' },
  { id: 'crossfade', label: '双层叠色渐变', sub: '零帧爆炸变色' },
  { id: 'trail', label: '运动残影', sub: '拖尾衰减染色' },
  { id: 'audio', label: '音频律动', sub: 'FFT 包络/频谱' },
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

const stageCanvasRef = ref<HTMLCanvasElement | null>(null)
const canvasCursor = ref('crosshair')
let stageResizeObserver: ResizeObserver | null = null

// ── 预览播放状态 ──
const previewProgress = ref(0.25)
const previewPlaying = ref(false)
const previewLoop = ref(true)
let previewRafId: number | null = null
let lastPreviewPerf = 0

// ── 选中弹幕与边界 ──
const selectedDanmakus = computed<DanmakuItem[]>(() => store.getSelectedDanmakus)
const selectionBounds = computed(() => getSelectionTimeBounds(selectedDanmakus.value))
const maxLayerIndex = computed(() => Math.max(0, store.maxLayers - 1))

// ── Tab 1: Bezier 状态 ──
const activeBezierPreset = ref<BezierPresetId | ''>('arc')
const bezierNodes = ref<BezierNode[]>([])
const selectedNodeIndex = ref(0)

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
  segments: 24,
  speedProfile: 'linear' as SpeedProfileId,
  customX1: 0.25,
  customY1: 0.1,
  customX2: 0.25,
  customY2: 1.0,
  seamOverlapMs: 16,
  opacityFrom: 1,
  opacityTo: 1,
  autoRotateTangent: true,
  angleOffset: 0,
  yRotate: 0,
  baseLayer: 0,
})

// ── Tab 2: Camera & Shake 状态 ──
const cameraOpts = reactive({
  replaceSelected: true,
  timeSpanMode: 'selection' as 'selection' | 'custom',
  startMs: 0,
  endMs: 2000,
  panStartX: 0,
  panStartY: 0,
  panEndX: 0,
  panEndY: 0,
  zoomStart: 1.0,
  zoomEnd: 1.35,
  rotStart: 0,
  rotEnd: 0,
  pivotX: 400,
  pivotY: 225,
  shakeAmpX: 12,
  shakeAmpY: 12,
  shakeRotDeg: 2,
  shakeFreqHz: 14,
  shakeDecay: 'exponential' as CameraShakeDecayMode,
  shakeSeed: 2026,
  fps: 20 as number,
  easing: 'ease-out' as SpeedProfileId,
  seamOverlapMs: 0,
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
    speedProfile: bezierOpts.speedProfile,
    customBezier: [bezierOpts.customX1, bezierOpts.customY1, bezierOpts.customX2, bezierOpts.customY2],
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

const customEasingSvgPath = computed(() => {
  const parts: string[] = []
  const samples = 24
  for (let i = 0; i <= samples; i += 1) {
    const t = i / samples
    const y = solveCubicBezierY(
      bezierOpts.customX1,
      bezierOpts.customY1,
      bezierOpts.customX2,
      bezierOpts.customY2,
      t
    )
    const px = 8 + t * 104
    const py = 54 - Math.max(-0.2, Math.min(1.2, y)) * 48
    parts.push(`${i === 0 ? 'M' : 'L'} ${px.toFixed(1)} ${py.toFixed(1)}`)
  }
  return parts.join(' ')
})

const cameraBakeOptions = computed(() => ({
  sources: selectedDanmakus.value,
  screenWidth: store.screenWidth,
  screenHeight: store.screenHeight,
  timeSpanMode: cameraOpts.timeSpanMode,
  startMs: cameraOpts.startMs,
  endMs: cameraOpts.endMs,
  panStartX: cameraOpts.panStartX,
  panStartY: cameraOpts.panStartY,
  panEndX: cameraOpts.panEndX,
  panEndY: cameraOpts.panEndY,
  zoomStart: cameraOpts.zoomStart,
  zoomEnd: cameraOpts.zoomEnd,
  rotStart: cameraOpts.rotStart,
  rotEnd: cameraOpts.rotEnd,
  pivotX: cameraOpts.pivotX,
  pivotY: cameraOpts.pivotY,
  shakeAmpX: cameraOpts.shakeAmpX,
  shakeAmpY: cameraOpts.shakeAmpY,
  shakeRotDeg: cameraOpts.shakeRotDeg,
  shakeFreqHz: cameraOpts.shakeFreqHz,
  shakeDecay: cameraOpts.shakeDecay,
  shakeSeed: cameraOpts.shakeSeed,
  fps: cameraOpts.fps,
  easing: cameraOpts.easing,
  seamOverlapMs: cameraOpts.seamOverlapMs,
  maxLayers: store.maxLayers,
  allowNegativeValues: store.allowNegativeValues,
}))

const cameraEstimatedCount = computed(() => estimateCameraBakeCount(cameraBakeOptions.value))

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

// ── 预览时间范围计算 ──
const previewTimeRange = computed<{ startMs: number; endMs: number }>(() => {
  if (activeTab.value === 'bezier') {
    const s = Math.max(0, Math.round(bezierOpts.startTime))
    return { startMs: s, endMs: s + Math.max(1, Math.round(bezierOpts.totalDuration)) }
  }
  if (activeTab.value === 'camera') {
    return resolveCameraWindow(
      selectedDanmakus.value,
      cameraOpts.timeSpanMode,
      cameraOpts.startMs,
      cameraOpts.endMs
    )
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
      return bezierBakeResult.value.danmakus.length
    case 'camera':
      return cameraEstimatedCount.value
    case 'crossfade':
      return crossfadeBakeResult.value.danmakus.length
    case 'trail':
      return trailBakeResult.value.trails.length
    case 'audio':
      return audioOpts.outputMode === 'visualizer'
        ? audioVisualizerPreviewBake.value?.danmakus.length ?? 0
        : audioModulationEstimatedCount.value
    default:
      return 0
  }
})

const activeWarnings = computed<string[]>(() => {
  const list: string[] = []
  if (activeTab.value === 'bezier') {
    list.push(...bezierBakeResult.value.warnings)
  } else if (activeTab.value === 'camera') {
    if (cameraEstimatedCount.value > 4000) {
      list.push(`预计生成 ${cameraEstimatedCount.value} 条弹幕（超过 4000 条安全阈值），建议降低 FPS 或缩短区间`)
    }
  } else if (activeTab.value === 'crossfade') {
    list.push(...crossfadeBakeResult.value.warnings)
  } else if (activeTab.value === 'trail') {
    list.push(...trailBakeResult.value.warnings)
  } else if (activeTab.value === 'audio') {
    if (audioVisualizerPreviewBake.value) {
      list.push(...audioVisualizerPreviewBake.value.warnings)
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
  if (activeTab.value === 'camera' || activeTab.value === 'crossfade' || activeTab.value === 'trail') {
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
  const labelMap: Record<BakerTabId, string> = {
    bezier: `烘焙贝塞尔路径 (${n} 条)`,
    camera: cameraOpts.replaceSelected ? `替换并烘焙镜头 (${n} 条)` : `生成镜头副本 (${n} 条)`,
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
      return '左键空白添加锚点 · 拖拽锚点/控制柄（按住 Alt 打断对称切线）· 右键删除节点'
    case 'camera':
      return '拖拽蓝色十字调整镜头缩放/旋转锚点 · 虚线为原始未变换位置'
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

// ── Tab 1 贝塞尔交互与操作 ──

function applyBezierPreset(preset: BezierPresetId) {
  const result = createBezierPreset(preset, store.screenWidth, store.screenHeight)
  bezierNodes.value = result.nodes
  bezierOpts.closed = result.closed
  activeBezierPreset.value = preset
  selectedNodeIndex.value = 0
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

// ── Tab 2 镜头预设与重置 ──

function resetCameraPivotToCenter() {
  cameraOpts.pivotX = Math.round(store.screenWidth / 2)
  cameraOpts.pivotY = Math.round(store.screenHeight / 2)
}

function randomizeCameraSeed() {
  cameraOpts.shakeSeed = Math.floor(Math.random() * 99999) + 1
}

function resetCameraParams() {
  cameraOpts.panStartX = 0
  cameraOpts.panStartY = 0
  cameraOpts.panEndX = 0
  cameraOpts.panEndY = 0
  cameraOpts.zoomStart = 1
  cameraOpts.zoomEnd = 1
  cameraOpts.rotStart = 0
  cameraOpts.rotEnd = 0
  cameraOpts.shakeAmpX = 0
  cameraOpts.shakeAmpY = 0
  cameraOpts.shakeRotDeg = 0
  resetCameraPivotToCenter()
}

function applyCameraPreset(preset: 'zoom-in' | 'zoom-out' | 'impact') {
  resetCameraPivotToCenter()
  if (preset === 'zoom-in') {
    cameraOpts.panStartX = 0
    cameraOpts.panStartY = 0
    cameraOpts.panEndX = 0
    cameraOpts.panEndY = 0
    cameraOpts.zoomStart = 1.0
    cameraOpts.zoomEnd = 1.45
    cameraOpts.rotStart = 0
    cameraOpts.rotEnd = 4
    cameraOpts.shakeAmpX = 0
    cameraOpts.shakeAmpY = 0
    cameraOpts.shakeRotDeg = 0
    cameraOpts.easing = 'ease-out'
  } else if (preset === 'zoom-out') {
    cameraOpts.zoomStart = 1.5
    cameraOpts.zoomEnd = 1.0
    cameraOpts.rotStart = -4
    cameraOpts.rotEnd = 0
    cameraOpts.shakeAmpX = 0
    cameraOpts.shakeAmpY = 0
    cameraOpts.shakeRotDeg = 0
    cameraOpts.easing = 'ease-out'
  } else {
    cameraOpts.zoomStart = 1.18
    cameraOpts.zoomEnd = 1.0
    cameraOpts.rotStart = 0
    cameraOpts.rotEnd = 0
    cameraOpts.shakeAmpX = 24
    cameraOpts.shakeAmpY = 20
    cameraOpts.shakeRotDeg = 4.5
    cameraOpts.shakeFreqHz = 18
    cameraOpts.shakeDecay = 'exponential'
    cameraOpts.easing = 'ease-out'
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
  // Prefer handles of currently selected node first, then all handles, then anchors
  for (let i = 0; i < bezierNodes.value.length; i += 1) {
    const n = bezierNodes.value[i]
    const hOut = worldToCanvas(n.handleOut.x, n.handleOut.y, m)
    if (Math.hypot(mx - hOut.x, my - hOut.y) <= hitR) {
      return { kind: 'handleOut', index: i }
    }
    const hIn = worldToCanvas(n.handleIn.x, n.handleIn.y, m)
    if (Math.hypot(mx - hIn.x, my - hIn.y) <= hitR) {
      return { kind: 'handleIn', index: i }
    }
  }
  for (let i = 0; i < bezierNodes.value.length; i += 1) {
    const n = bezierNodes.value[i]
    const p = worldToCanvas(n.x, n.y, m)
    if (Math.hypot(mx - p.x, my - p.y) <= hitR + 2) {
      return { kind: 'anchor', index: i }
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
    const hit = hitTestBezier(mx, my, metrics)
    if (hit && hit.kind !== 'camera-pivot' && hit.kind !== 'audio-scrub') {
      activeDrag = hit
      selectedNodeIndex.value = hit.index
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

  if (activeTab.value === 'camera') {
    const piv = worldToCanvas(cameraOpts.pivotX, cameraOpts.pivotY, metrics)
    if (Math.hypot(mx - piv.x, my - piv.y) <= 16) {
      activeDrag = { kind: 'camera-pivot' }
      ;(event.currentTarget as HTMLElement)?.setPointerCapture?.(event.pointerId)
      return
    }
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
      canvasCursor.value = hitTestBezier(mx, my, metrics) ? 'grab' : 'crosshair'
    } else if (activeTab.value === 'camera') {
      const piv = worldToCanvas(cameraOpts.pivotX, cameraOpts.pivotY, metrics)
      canvasCursor.value = Math.hypot(mx - piv.x, my - piv.y) <= 16 ? 'move' : 'default'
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
    cameraOpts.pivotX = Math.round(world.x)
    cameraOpts.pivotY = Math.round(world.y)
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
    canvasCursor.value = activeTab.value === 'bezier' ? 'crosshair' : 'default'
  }
}

function onCanvasPointerLeave() {
  if (!activeDrag) {
    canvasCursor.value = 'default'
  }
}

function onCanvasContextMenu(event: MouseEvent) {
  if (activeTab.value !== 'bezier' || bezierNodes.value.length <= 2) return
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

// ── Canvas 2D 绘制引擎 ──

function drawDanmakuGlyph(
  ctx: CanvasRenderingContext2D,
  text: string,
  font: string,
  size: number,
  color: string,
  stroke: boolean,
  x: number,
  y: number,
  zRotateDeg: number,
  opacity: number,
  scale: number
) {
  if (!text || opacity <= 0.005 || size <= 0) return
  ctx.save()
  ctx.globalAlpha = Math.max(0, Math.min(1, opacity))
  ctx.translate(x, y)
  if (zRotateDeg !== 0) {
    ctx.rotate((zRotateDeg * Math.PI) / 180)
  }
  const px = Math.max(4, size * scale)
  ctx.font = `bold ${px}px ${formatFontFamilyForCanvas(font)}`
  ctx.textBaseline = 'top'
  ctx.textAlign = 'left'
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i += 1) {
    const ly = i * px
    if (stroke) {
      ctx.lineWidth = Math.max(1.5, px * 0.06)
      ctx.strokeStyle = 'rgba(0,0,0,0.88)'
      ctx.lineJoin = 'round'
      ctx.strokeText(lines[i], 0, ly)
    }
    ctx.fillStyle = color
    ctx.fillText(lines[i], 0, ly)
  }
  ctx.restore()
}

function drawVirtualScreenFrame(ctx: CanvasRenderingContext2D, m: StageViewportMetrics) {
  ctx.save()
  // Backdrop inside virtual screen
  ctx.fillStyle = '#111216'
  ctx.fillRect(m.screenX, m.screenY, m.screenDrawW, m.screenDrawH)

  // Subtle 4x4 grid
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)'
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

  // Border
  ctx.strokeStyle = '#383b44'
  ctx.lineWidth = 1.5
  ctx.strokeRect(m.screenX, m.screenY, m.screenDrawW, m.screenDrawH)

  // Screen resolution label
  ctx.fillStyle = 'rgba(255, 255, 255, 0.25)'
  ctx.font = '11px Consolas, monospace'
  ctx.textAlign = 'right'
  ctx.textBaseline = 'top'
  ctx.fillText(`${store.screenWidth} × ${store.screenHeight}`, m.screenX + m.screenDrawW - 8, m.screenY + 6)
  ctx.restore()
}

function drawBezierStage(ctx: CanvasRenderingContext2D, m: StageViewportMetrics) {
  const nodes = bezierNodes.value
  if (nodes.length === 0) return

  // 1. Curve polyline
  if (nodes.length >= 2) {
    const poly = sampleBezierPolyline(nodes, bezierOpts.closed, 28)
    if (poly.length >= 2) {
      ctx.save()
      ctx.lineWidth = 2.5
      ctx.strokeStyle = '#64b5f6'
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

    // Segment seam dots showing speed profile distribution
    const baked = bezierBakeResult.value.danmakus
    ctx.save()
    for (let k = 0; k < baked.length; k += 1) {
      const seg = baked[k]
      const pt = worldToCanvas(seg.transform.start.x, seg.transform.start.y, m)
      ctx.fillStyle = seg.content.color
      ctx.globalAlpha = 0.8
      ctx.beginPath()
      ctx.arc(pt.x, pt.y, 2.5, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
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

    // Handles
    for (const h of [hIn, hOut]) {
      ctx.fillStyle = isSel ? '#64b5f6' : '#8592a6'
      ctx.strokeStyle = '#14161a'
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.arc(h.x, h.y, 4.2, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }

    // Anchor node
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
    const tag = i === 0 ? 'S' : !bezierOpts.closed && i === nodes.length - 1 ? 'E' : `${i + 1}`
    ctx.fillText(tag, anchor.x, anchor.y - 8)
    ctx.restore()
  }

  // 3. Live animated danmaku playhead preview
  if (nodes.length >= 2) {
    const tFrac = previewProgress.value
    const arcFrac = evaluateSpeedProfile(bezierOpts.speedProfile, tFrac, [
      bezierOpts.customX1,
      bezierOpts.customY1,
      bezierOpts.customX2,
      bezierOpts.customY2,
    ])
    const sample = sampleBezierByArcFraction(nodes, bezierOpts.closed, bezierTable.value, arcFrac)
    const pt = worldToCanvas(sample.x, sample.y, m)
    const color = interpolateColor(bezierOpts.colorStart, bezierOpts.colorEnd, tFrac, bezierOpts.colorSpace)
    const opacity = bezierOpts.opacityFrom + (bezierOpts.opacityTo - bezierOpts.opacityFrom) * tFrac
    const zRot = bezierOpts.autoRotateTangent
      ? sample.angleDeg + bezierOpts.angleOffset
      : bezierOpts.angleOffset

    // Tangent arrow indicator
    ctx.save()
    ctx.strokeStyle = '#4caf50'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(pt.x, pt.y)
    ctx.lineTo(pt.x + sample.tx * 24, pt.y + sample.ty * 24)
    ctx.stroke()
    ctx.restore()

    drawDanmakuGlyph(
      ctx,
      bezierOpts.text || '★',
      bezierOpts.font,
      bezierOpts.size,
      color,
      bezierOpts.stroke,
      pt.x,
      pt.y,
      zRot,
      opacity,
      m.scale
    )
  }
}

function drawCameraStage(ctx: CanvasRenderingContext2D, m: StageViewportMetrics) {
  const sources = selectedDanmakus.value
  const timeMs = previewCurrentMs.value
  const win = resolveCameraWindow(sources, cameraOpts.timeSpanMode, cameraOpts.startMs, cameraOpts.endMs)
  const cam = evaluateCameraAt(timeMs, win.startMs, win.endMs, cameraBakeOptions.value)

  // Clip inside screen rect with slight overflow fade
  ctx.save()
  ctx.beginPath()
  ctx.rect(m.screenX, m.screenY, m.screenDrawW, m.screenDrawH)
  ctx.clip()

  // Draw original ghost + transformed active danmakus
  for (const item of sources) {
    const st = evaluateDanmakuStateAt(item, timeMs)
    if (!st.visible) continue

    const origCanvas = worldToCanvas(st.x, st.y, m)
    drawDanmakuGlyph(
      ctx,
      item.content.text,
      item.content.font,
      st.size,
      item.content.color,
      false,
      origCanvas.x,
      origCanvas.y,
      st.zRotate,
      st.opacity * 0.22,
      m.scale
    )

    const transformed = transformPointByCamera(st.x, st.y, cam)
    const outCanvas = worldToCanvas(transformed.x, transformed.y, m)
    const scaledSize = Math.max(10, Math.min(127, Math.round(st.size * cam.zoom)))
    drawDanmakuGlyph(
      ctx,
      item.content.text,
      item.content.font,
      scaledSize,
      item.content.color,
      item.content.stroke,
      outCanvas.x,
      outCanvas.y,
      st.zRotate + cam.totalRotDeg,
      st.opacity,
      m.scale
    )
  }
  ctx.restore()

  // Draggable pivot crosshair
  const piv = worldToCanvas(cameraOpts.pivotX, cameraOpts.pivotY, m)
  ctx.save()
  ctx.strokeStyle = '#64b5f6'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.arc(piv.x, piv.y, 9, 0, Math.PI * 2)
  ctx.moveTo(piv.x - 14, piv.y)
  ctx.lineTo(piv.x + 14, piv.y)
  ctx.moveTo(piv.x, piv.y - 14)
  ctx.lineTo(piv.x, piv.y + 14)
  ctx.stroke()
  ctx.fillStyle = '#64b5f6'
  ctx.font = '11px Consolas, monospace'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'bottom'
  ctx.fillText(
    `Pivot (${cameraOpts.pivotX}, ${cameraOpts.pivotY}) · ${cam.zoom.toFixed(2)}× · ${cam.totalRotDeg.toFixed(1)}°`,
    piv.x + 12,
    piv.y - 6
  )
  ctx.restore()
}

function drawBakedPreviewStage(
  ctx: CanvasRenderingContext2D,
  m: StageViewportMetrics,
  items: readonly DanmakuItem[],
  timeMs: number
) {
  const ordered = [...items].sort((a, b) => a.startTime - b.startTime || a.layer - b.layer)
  ctx.save()
  ctx.beginPath()
  ctx.rect(m.screenX, m.screenY, m.screenDrawW, m.screenDrawH)
  ctx.clip()
  for (const item of ordered) {
    const st = evaluateDanmakuStateAt(item, timeMs)
    if (!st.visible) continue
    const pt = worldToCanvas(st.x, st.y, m)
    drawDanmakuGlyph(
      ctx,
      item.content.text,
      item.content.font,
      st.size,
      item.content.color,
      item.content.stroke,
      pt.x,
      pt.y,
      st.zRotate,
      st.opacity,
      m.scale
    )
  }
  ctx.restore()
}

function drawAudioStage(ctx: CanvasRenderingContext2D, m: StageViewportMetrics) {
  const wr = m.waveRect
  const env = audioEnvelope.value
  const timeMs = previewCurrentMs.value

  // 1. Envelope waveform canvas panel
  if (wr) {
    ctx.save()
    ctx.fillStyle = '#14161a'
    ctx.strokeStyle = '#333742'
    ctx.lineWidth = 1
    ctx.fillRect(wr.x, wr.y, wr.w, wr.h)
    ctx.strokeRect(wr.x, wr.y, wr.w, wr.h)

    // Threshold line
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
      // Raw normalized bars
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

      // Smoothed envelope stroke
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

    // Playhead cursor on waveform
    const cursorX = wr.x + previewProgress.value * wr.w
    ctx.strokeStyle = '#ff6b6b'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(cursorX, wr.y)
    ctx.lineTo(cursorX, wr.y + wr.h)
    ctx.stroke()

    // Labels
    ctx.fillStyle = '#9aa8b8'
    ctx.font = '11px Consolas, monospace'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    ctx.fillText(`包络波形 (${audioOpts.band.toUpperCase()} · 阈值 ${Math.round(audioOpts.threshold * 100)}%)`, wr.x + 8, wr.y + 6)
    ctx.restore()
  }

  // 2. Virtual screen preview
  if (!audioState.decoded) return

  if (audioOpts.outputMode === 'visualizer') {
    // Draw layout rectangle indicator
    const r0 = worldToCanvas(audioOpts.rectX, audioOpts.rectY, m)
    ctx.save()
    ctx.strokeStyle = 'rgba(100, 181, 246, 0.45)'
    ctx.setLineDash([4, 4])
    ctx.strokeRect(r0.x, r0.y, audioOpts.rectWidth * m.scale, audioOpts.rectHeight * m.scale)
    ctx.restore()

    const baked = audioVisualizerPreviewBake.value?.danmakus ?? []
    drawBakedPreviewStage(ctx, m, baked, timeMs)
  } else {
    const mod = bakeAudioModulation({
      sources: selectedDanmakus.value,
      envelope: env,
      yBouncePx: audioOpts.yBouncePx,
      xJitterPx: audioOpts.xJitterPx,
      sizePulsePx: audioOpts.sizePulsePx,
      opacityFlashDepth: audioOpts.opacityFlashDepth,
      seamOverlapMs: audioOpts.seamOverlapMs,
      maxLayers: store.maxLayers,
      allowNegativeValues: store.allowNegativeValues,
    })
    drawBakedPreviewStage(ctx, m, mod.danmakus, timeMs)
  }
}

function drawStage() {
  const canvas = stageCanvasRef.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return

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

  // Stage background
  ctx.fillStyle = '#17171a'
  ctx.fillRect(0, 0, rect.width, rect.height)

  const metrics = computeStageMetrics(rect.width, rect.height)
  drawVirtualScreenFrame(ctx, metrics)

  if (activeTab.value === 'bezier') {
    drawBezierStage(ctx, metrics)
  } else if (activeTab.value === 'camera') {
    drawCameraStage(ctx, metrics)
  } else if (activeTab.value === 'crossfade') {
    drawBakedPreviewStage(ctx, metrics, crossfadeBakeResult.value.danmakus, previewCurrentMs.value)
    // Subtle gradient indicator strip along bottom edge of virtual screen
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
  } else if (activeTab.value === 'trail') {
    const previewItems: DanmakuItem[] = [
      ...trailBakeResult.value.trails,
      ...selectedDanmakus.value.map((src) => {
        const updated = trailBakeResult.value.updatedSources.find((u) => u.id === src.id)
        return updated ? { ...src, layer: updated.layer } : src
      }),
    ]
    drawBakedPreviewStage(ctx, metrics, previewItems, previewCurrentMs.value)
  } else if (activeTab.value === 'audio') {
    drawAudioStage(ctx, metrics)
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
      const res = bezierBakeResult.value
      if (!res.danmakus.length) return
      const label = `动画烘焙: 贝塞尔路径 (${res.danmakus.length}条)`
      const committed = store.commitBakedDanmakus({
        drafts: res.danmakus,
        historyLabel: label,
      })
      notice.log(`${label}，已写入工程`, 'success')
      setStatus(`已生成 ${committed.createdIds.length} 条路径弹幕（可 Ctrl+Z 撤销）`, 'success')
    } else if (activeTab.value === 'camera') {
      const res = bakeCameraShake(cameraBakeOptions.value)
      if (!res.danmakus.length) return
      const label = `动画烘焙: 2D镜头与震屏 (${res.danmakus.length}条)`
      const committed = store.commitBakedDanmakus({
        drafts: res.danmakus,
        replaceIds: cameraOpts.replaceSelected ? selectedDanmakus.value.map((d) => d.id) : undefined,
        historyLabel: label,
      })
      res.warnings.forEach((w) => notice.log(`[动画烘焙] ${w}`, 'warn'))
      notice.log(`${label}，已写入工程`, 'success')
      setStatus(`已烘焙 ${committed.createdIds.length} 条镜头切片（可 Ctrl+Z 撤销）`, 'success')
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
  const canvas = stageCanvasRef.value
  if (!canvas || typeof ResizeObserver === 'undefined') return
  stageResizeObserver = new ResizeObserver(() => drawStage())
  stageResizeObserver.observe(canvas)
}

watch(
  () => props.visible,
  async (isVisible) => {
    if (!isVisible) {
      stopPreviewPlayback()
      return
    }
    bezierOpts.startTime = Math.max(0, Math.round(store.currentTime))
    cameraOpts.pivotX = Math.round(store.screenWidth / 2)
    cameraOpts.pivotY = Math.round(store.screenHeight / 2)
    if (selectedDanmakus.value.length > 0) {
      cameraOpts.startMs = selectionBounds.value.startMs
      cameraOpts.endMs = selectionBounds.value.endMs
    }
    if (bezierNodes.value.length < 2) {
      applyBezierPreset('arc')
    }
    if (audioOpts.rectWidth > store.screenWidth || audioOpts.rectHeight > store.screenHeight) {
      applyVisualizerLayout('bottom')
    }
    if (activeTab.value === 'audio' && store.mediaUrl) {
      void decodeCurrentMedia(false)
    }
    await nextTick()
    attachResizeObserver()
    drawStage()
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
    bezierNodes,
    bezierOpts,
    cameraOpts,
    crossfadeOpts,
    trailOpts,
    audioOpts,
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
}

.preview-canvas {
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
