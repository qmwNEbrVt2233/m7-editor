<template>
  <div v-if="visible" class="settings-overlay no-select" @mousedown.self="close">
    <section
      class="settings-modal"
      role="dialog"
      aria-modal="true"
      aria-label="编辑器设置与 XML 发送前体检"
    >
      <!-- 左侧分类导航 -->
      <aside class="settings-sidebar have-scrollbar">
        <div class="sidebar-header">
          <h2>设置</h2>
          <span class="sidebar-shortcut">Ctrl + ,</span>
        </div>

        <nav class="sidebar-nav have-scrollbar" role="tablist" aria-orientation="vertical">
          <button
            type="button"
            role="tab"
            class="nav-item"
            :class="{ active: activeTab === 'general' }"
            :aria-selected="activeTab === 'general'"
            @click="selectTab('general')"
          >
            <span class="nav-title">常规与编辑</span>
            <span class="nav-sub">步长 · 层数 · 自动保存 · 预处理</span>
          </button>

          <button
            type="button"
            role="tab"
            class="nav-item"
            :class="{ active: activeTab === 'player' }"
            :aria-selected="activeTab === 'player'"
            @click="selectTab('player')"
          >
            <span class="nav-title">播放器与渲染</span>
            <span class="nav-sub">{{ store.screenWidth }}×{{ store.screenHeight }} · {{ store.previewRenderer === 'webgl' ? 'WebGL2' : 'DOM' }}</span>
          </button>

          <button
            type="button"
            role="tab"
            class="nav-item"
            :class="{ active: activeTab === 'timeline' }"
            :aria-selected="activeTab === 'timeline'"
            @click="selectTab('timeline')"
          >
            <div class="nav-title-row">
              <span class="nav-title">时间轴与辅助</span>
              <span
                v-if="store.timelineBpm.enabled || store.timelineLoop.enabled"
                class="nav-dot dot-active"
                title="BPM 节拍或 A-B 循环已开启"
              />
            </div>
            <span class="nav-sub">频谱 · 波形 · BPM · 标记 · 循环</span>
          </button>

          <div class="nav-divider" />

          <button
            type="button"
            role="tab"
            class="nav-item nav-item-xml"
            :class="{ active: activeTab === 'xml-export' }"
            :aria-selected="activeTab === 'xml-export'"
            @click="selectTab('xml-export')"
          >
            <div class="nav-title-row">
              <span class="nav-title">XML 导出与体检</span>
              <span
                v-if="preflightBadge"
                class="nav-badge"
                :class="`badge-${preflightBadge.level}`"
              >
                {{ preflightBadge.text }}
              </span>
            </div>
            <span class="nav-sub">规范体检 · 密度热力图 · 导出 XML</span>
          </button>
        </nav>

        <div class="sidebar-footer">
          <span class="footer-tip">按 <kbd>H</kbd> 查看帮助 · <kbd>Esc</kbd> 关闭</span>
        </div>
      </aside>

      <!-- 右侧内容区 -->
      <div class="settings-main">
        <header class="settings-header">
          <div class="settings-header-text">
            <h3>{{ currentTabMeta.title }}</h3>
            <p>{{ currentTabMeta.desc }}</p>
          </div>
          <button type="button" class="close-btn" aria-label="关闭设置面板" @click="close">✕</button>
        </header>

        <!-- Tab 1: 常规与编辑 -->
        <div v-if="activeTab === 'general'" class="settings-content have-scrollbar">
          <section class="settings-card">
            <h4 class="card-title">时间轴与新建弹幕</h4>

            <div class="setting-row">
              <div class="setting-info">
                <label class="setting-label" for="settings-playhead-step">播放头移动步长</label>
                <p class="setting-desc">方向键左右微调距离，支持毫秒（如 <code>33</code>）或帧率（如 <code>/60</code>），自动保存为全局设置。</p>
              </div>
              <div class="setting-control col-control">
                <input
                  id="settings-playhead-step"
                  v-model="playheadStepInput"
                  type="text"
                  class="dark-input"
                  placeholder="如 33 或 /60"
                  @change="onPlayheadStepChange"
                />
                <div class="preset-chips">
                  <button type="button" class="chip-btn" @click="applyPlayheadStepPreset('/24')">24fps</button>
                  <button type="button" class="chip-btn" @click="applyPlayheadStepPreset('/30')">30fps</button>
                  <button type="button" class="chip-btn" @click="applyPlayheadStepPreset('/60')">60fps</button>
                  <button type="button" class="chip-btn" @click="applyPlayheadStepPreset('/120')">120fps</button>
                </div>
              </div>
            </div>

            <div class="setting-row">
              <div class="setting-info">
                <label class="setting-label" for="settings-danmaku-duration">新建弹幕默认生存时间</label>
                <p class="setting-desc">按 <kbd>;</kbd> 创建弹幕时的默认时长，支持毫秒（如 <code>1000</code>）或步长倍率（如 <code>*2</code>）。当前：<strong>{{ store.danmakuDuration.value }}{{ store.danmakuDuration.mode === 'multiplier' ? ' 倍' : ' ms' }}</strong></p>
              </div>
              <div class="setting-control col-control">
                <input
                  id="settings-danmaku-duration"
                  v-model="danmakuDurationInput"
                  type="text"
                  class="dark-input"
                  placeholder="如 1000 或 *2"
                  @change="onDanmakuDurationChange"
                />
                <div class="preset-chips">
                  <button type="button" class="chip-btn" @click="applyDanmakuDurationPreset('500')">500ms</button>
                  <button type="button" class="chip-btn" @click="applyDanmakuDurationPreset('1000')">1000ms</button>
                  <button type="button" class="chip-btn" @click="applyDanmakuDurationPreset('2000')">2000ms</button>
                  <button type="button" class="chip-btn" @click="applyDanmakuDurationPreset('*1')">*1 步长</button>
                  <button type="button" class="chip-btn" @click="applyDanmakuDurationPreset('*2')">*2 步长</button>
                </div>
              </div>
            </div>

            <div class="setting-row">
              <div class="setting-info">
                <label class="setting-label" for="settings-max-layers">最大轨道层数（maxLayers）</label>
                <p class="setting-desc">时间轴轨道总数与自动避让层级的上限（1 ~ 10000），不可低于当前已有弹幕使用的最高层。</p>
              </div>
              <div class="setting-control">
                <input
                  id="settings-max-layers"
                  v-model="maxLayersInput"
                  type="number"
                  min="1"
                  max="10000"
                  class="dark-input compact-input"
                  @change="onMaxLayersChange"
                />
              </div>
            </div>
          </section>

          <section class="settings-card">
            <h4 class="card-title">自动保存与崩溃恢复</h4>

            <div class="setting-row">
              <div class="setting-info">
                <label class="setting-label" for="settings-autosave">自动保存恢复快照间隔</label>
                <p class="setting-desc">仅当工作区存在未保存更改时定期写入本地恢复快照；显式保存工程后自动清理，间隔选项自动保存为全局设置。当前状态：<strong>{{ autoSaveStatusLabel }}</strong></p>
              </div>
              <div class="setting-control">
                <select
                  id="settings-autosave"
                  v-model="autoSaveIntervalInput"
                  class="dark-select"
                  @change="onAutoSaveIntervalChange"
                >
                  <option value="off">关闭</option>
                  <option value="30">每 30 秒</option>
                  <option value="60">每 60 秒</option>
                  <option value="180">每 180 秒</option>
                </select>
              </div>
            </div>
          </section>

          <section class="settings-card">
            <h4 class="card-title">编辑与导入预处理</h4>

            <label class="check-card-row">
              <input
                v-model="allowNegativeValues"
                type="checkbox"
                @change="onAllowNegativeValuesChange"
              />
              <div class="check-card-text">
                <strong>允许坐标与数值负值</strong>
                <span>开启后取消编辑、居中、镜像和描边时的负值钳制，允许弹幕从画布外进入（随工程保存）。</span>
              </div>
            </label>

            <label class="check-card-row">
              <input
                v-model="importXmlDurationOffsetEnabled"
                type="checkbox"
                @change="onImportDurationOffsetChange"
              />
              <div class="check-card-text">
                <strong>对导入 XML 进行 -50ms 处理</strong>
                <span>导入 B 站 XML 弹幕时自动将生存时间减去 50ms，抵消常见工具导出时附加的抗闪烁余量。</span>
              </div>
            </label>

            <div class="card-note">
              XML 导出相关的「按百分比导出」与「导出 +50ms 处理」已迁移至
              <button type="button" class="inline-link" @click="selectTab('xml-export')">XML 导出与体检</button>
              页面，修改后实时联动体检结果。
            </div>
          </section>
        </div>

        <!-- Tab 2: 播放器与渲染 -->
        <div v-else-if="activeTab === 'player'" class="settings-content have-scrollbar">
          <section class="settings-card">
            <h4 class="card-title">画布尺寸与视口缩放</h4>

            <div class="setting-row">
              <div class="setting-info">
                <label class="setting-label">工程画布分辨率（px）</label>
                <p class="setting-desc">决定预览坐标系、XML 比例坐标换算以及视频导出的目标宽高比（随工程保存）。</p>
              </div>
              <div class="setting-control col-control">
                <div class="dimension-inputs">
                  <label class="dim-field">
                    <span>宽</span>
                    <input
                      v-model="screenWidthInput"
                      type="number"
                      min="10"
                      max="16384"
                      class="dark-input dim-input"
                      @change="onScreenSizeChange"
                    />
                  </label>
                  <span class="dim-sep">×</span>
                  <label class="dim-field">
                    <span>高</span>
                    <input
                      v-model="screenHeightInput"
                      type="number"
                      min="10"
                      max="16384"
                      class="dark-input dim-input"
                      @change="onScreenSizeChange"
                    />
                  </label>
                </div>
                <div class="preset-chips">
                  <button type="button" class="chip-btn" @click="applyScreenPreset(800, 450)">800×450</button>
                  <button type="button" class="chip-btn" @click="applyScreenPreset(1280, 720)">1280×720</button>
                  <button type="button" class="chip-btn" @click="applyScreenPreset(1920, 1080)">1920×1080</button>
                  <button type="button" class="chip-btn" @click="applyScreenPreset(640, 480)">640×480 (4:3)</button>
                </div>
              </div>
            </div>

            <div class="setting-row">
              <div class="setting-info">
                <label class="setting-label" for="settings-screen-scale">播放器预览缩放（%）</label>
                <p class="setting-desc">仅影响编辑区预览窗口的显示大小（10% ~ 1000%），不影响实际坐标和导出分辨率。</p>
              </div>
              <div class="setting-control col-control">
                <div class="inline-unit">
                  <input
                    id="settings-screen-scale"
                    v-model.lazy="screenScaleInput"
                    type="number"
                    min="10"
                    max="1000"
                    class="dark-input compact-input"
                    @change="onScreenScaleChange"
                  />
                  <span class="unit-label">%</span>
                </div>
                <div class="preset-chips">
                  <button type="button" class="chip-btn" @click="applyScreenScalePreset(50)">50%</button>
                  <button type="button" class="chip-btn" @click="applyScreenScalePreset(75)">75%</button>
                  <button type="button" class="chip-btn" @click="applyScreenScalePreset(100)">100%</button>
                  <button type="button" class="chip-btn" @click="applyScreenScalePreset(125)">125%</button>
                </div>
              </div>
            </div>
          </section>

          <section class="settings-card">
            <h4 class="card-title">实时预览渲染引擎（随工程保存，视频导出默认跟随此设置）</h4>
            <div class="radio-cards">
              <button
                type="button"
                class="radio-card"
                :class="{ active: previewRenderer === 'dom' }"
                @click="selectPreviewRenderer('dom')"
              >
                <div class="radio-card-head">
                  <strong>浏览器 DOM（默认）</strong>
                  <span class="radio-tag">排版一致</span>
                </div>
                <p>对象池化原生 DOM 渲染，在小字号字间距、系统回退字体、描边与 3D 透视上与默认 DOM 离屏视频导出及工具栏测量完全一致。</p>
              </button>

              <button
                type="button"
                class="radio-card"
                :class="{ active: previewRenderer === 'webgl' }"
                @click="selectPreviewRenderer('webgl')"
              >
                <div class="radio-card-head">
                  <strong>WebGL2</strong>
                  <span class="radio-tag">高密度 GPU</span>
                </div>
                <p>GPU 纹理图集与实例化批处理，超高密度场景预览帧率更高，并与开启 WebGL 时的离屏视频导出一致；不支持 WebGL2 时自动回退 DOM。</p>
              </button>
            </div>
          </section>
        </div>

        <!-- Tab 3: 时间轴与辅助 -->
        <div v-else-if="activeTab === 'timeline'" class="settings-content have-scrollbar">
          <!-- 外观与音频图层 -->
          <section class="settings-card">
            <h4 class="card-title">轨道外观与音频可视化</h4>

            <label class="check-card-row">
              <input
                v-model="danmakuColorForBlock"
                type="checkbox"
                @change="onDanmakuColorForBlockChange"
              />
              <div class="check-card-text">
                <strong>使用弹幕颜色渲染时间轴弹幕块</strong>
                <span>勾选后时间轴上的弹幕块直接呈现弹幕自身颜色，便于按色彩区分内容。</span>
              </div>
            </label>

            <div class="visual-layer-box">
              <label class="check-card-row compact-check">
                <input
                  v-model="showSpectrogram"
                  type="checkbox"
                  @change="onSpectrogramVisibilityChange"
                />
                <div class="check-card-text">
                  <strong>显示音频频谱图</strong>
                  <span>在时间轴背景中渲染音频频谱（需已导入媒体文件）。</span>
                </div>
              </label>

              <div v-if="showSpectrogram" class="sub-control-row">
                <span class="sub-label">频谱配色：</span>
                <select
                  v-model="spectrogramColorScheme"
                  class="dark-select compact-select"
                  @change="onSpectrogramColorSchemeChange"
                >
                  <option value="default">默认彩色</option>
                  <option value="customize">自定义单色</option>
                </select>
                <template v-if="spectrogramColorScheme === 'customize'">
                  <input
                    type="color"
                    :value="spectrogramColorPickerValue"
                    class="color-picker"
                    @input="onSpectrogramColorPickerInput"
                    @change="onSpectrogramColorChange"
                  />
                  <input
                    v-model.lazy="spectrogramCustomColor"
                    type="text"
                    class="dark-input color-hex-input"
                    placeholder="#00BBFF"
                    @change="onSpectrogramColorChange"
                  />
                </template>
              </div>
            </div>

            <div class="visual-layer-box">
              <label class="check-card-row compact-check">
                <input
                  v-model="showWaveform"
                  type="checkbox"
                  @change="onWaveformVisibilityChange"
                />
                <div class="check-card-text">
                  <strong>显示音频波形图</strong>
                  <span>通过 Web Audio API 渲染多分辨率时域音频波形，可与频谱图共存。</span>
                </div>
              </label>

              <div v-if="showWaveform" class="sub-control-row">
                <span class="sub-label">波形颜色：</span>
                <input
                  type="color"
                  :value="waveformColorPickerValue"
                  class="color-picker"
                  title="选择音频波形颜色"
                  @input="onWaveformColorPickerInput"
                  @change="onWaveformColorChange"
                />
                <input
                  v-model.lazy="waveformColorInput"
                  type="text"
                  class="dark-input color-hex-input"
                  placeholder="#64B5F6"
                  @change="onWaveformColorChange"
                />
              </div>
            </div>
          </section>

          <!-- BPM 节拍网格与变速分段（Tempo Map） -->
          <section class="settings-card">
            <div class="card-title-row">
              <div class="bpm-header-left">
                <h4 class="card-title">BPM 节拍网格与变速分段（{{ store.timelineBpm.segments.length }} 段）</h4>
                <span class="card-shortcut">快捷键 G</span>
              </div>
              <div class="card-action-row">
                <button
                  type="button"
                  class="btn-sm btn-accent"
                  title="在当前播放头位置添加新的变速/变拍号分段"
                  @click="addBpmSegmentAtPlayhead"
                >
                  + 在播放头添加变速段
                </button>
                <button
                  type="button"
                  class="btn-sm"
                  title="跟随音乐节拍连续点击，自动测算并写入当前播放头所在分段的 BPM"
                  @click="onTapTempoClick"
                >
                  Tap 测速 (#{{ activeBpmSpan.index + 1 }})
                </button>
              </div>
            </div>

            <div class="bpm-toolbar-row">
              <div class="inline-checks">
                <label class="inline-check-label">
                  <input
                    type="checkbox"
                    :checked="store.timelineBpm.enabled"
                    @change="onBpmEnabledToggle"
                  />
                  <span>显示节拍网格 (G)</span>
                </label>
                <label class="inline-check-label">
                  <input
                    type="checkbox"
                    :checked="store.timelineBpm.snapEnabled"
                    @change="onBpmSnapToggle"
                  />
                  <span>吸附节拍线</span>
                </label>
              </div>
              <span class="bpm-active-badge">
                当前播放头（{{ formatTimelineTime(store.currentTime) }}）生效：
                <strong>#{{ activeBpmSpan.index + 1 }} · {{ activeBpmSpan.segment.bpm }} BPM · {{ activeBpmSpan.segment.beatsPerBar }}/4</strong>
              </span>
            </div>

            <div v-if="tapTempoHint" class="field-hint bpm-tap-hint">{{ tapTempoHint }}</div>

            <div class="bpm-segment-head">
              <span class="bpm-col-idx">段</span>
              <span class="bpm-col-time">起点 / 偏移 (ms)</span>
              <span class="bpm-col-bpm">BPM</span>
              <span class="bpm-col-beats">拍数</span>
              <span class="bpm-col-sub">细分</span>
              <span class="bpm-col-label">段名（可选）</span>
              <span class="bpm-col-ops">操作</span>
            </div>

            <div class="bpm-segment-list have-scrollbar">
              <div
                v-for="(seg, idx) in store.timelineBpm.segments"
                :key="seg.id"
                class="bpm-segment-row"
                :class="{ active: activeBpmSpan.segment.id === seg.id }"
              >
                <button
                  type="button"
                  class="bpm-seg-jump"
                  :title="`跳转到第 ${idx + 1} 段起点 (${formatTimelineTime(Math.max(0, seg.timeMs))})`"
                  @click="store.setTime(Math.max(0, seg.timeMs))"
                >
                  #{{ idx + 1 }}
                </button>

                <div class="bpm-col-time field-with-btn">
                  <input
                    type="number"
                    class="dark-input bpm-num-input"
                    :value="seg.timeMs"
                    :min="idx === 0 ? -600000 : 0"
                    max="3600000"
                    step="1"
                    :title="idx === 0 ? '首段起点偏移（ms，支持负值用于提前起拍）' : '该变速段起点时间（ms，>= 0）'"
                    @change="onBpmSegmentTimeChange(seg.id, idx, $event)"
                  />
                  <button
                    type="button"
                    class="btn-xs"
                    title="将该段起点对齐到当前播放头"
                    @click="alignBpmSegmentToPlayhead(seg.id)"
                  >
                    对齐
                  </button>
                </div>

                <input
                  type="number"
                  class="dark-input bpm-col-bpm bpm-num-input"
                  :value="seg.bpm"
                  min="20"
                  max="400"
                  step="0.5"
                  title="BPM (20~400)"
                  @change="onBpmSegmentBpmChange(seg.id, $event)"
                />

                <input
                  type="number"
                  class="dark-input bpm-col-beats bpm-num-input"
                  :value="seg.beatsPerBar"
                  min="2"
                  max="12"
                  step="1"
                  title="每小节拍数 (2~12)"
                  @change="onBpmSegmentBeatsChange(seg.id, $event)"
                />

                <select
                  class="dark-select bpm-col-sub"
                  :value="String(seg.subdivisions)"
                  title="拍内细分"
                  @change="onBpmSegmentSubdivisionChange(seg.id, $event)"
                >
                  <option value="1">1</option>
                  <option value="2">1/2</option>
                  <option value="4">1/4</option>
                  <option value="8">1/8</option>
                </select>

                <input
                  type="text"
                  class="dark-input bpm-col-label"
                  :value="seg.label || ''"
                  maxlength="64"
                  placeholder="如 Intro / 副歌"
                  @change="onBpmSegmentLabelChange(seg.id, $event)"
                />

                <div class="bpm-col-ops">
                  <button
                    type="button"
                    class="marker-del-btn"
                    :disabled="store.timelineBpm.segments.length <= 1"
                    :title="store.timelineBpm.segments.length <= 1 ? '至少保留 1 个基础 BPM 分段' : '删除此变速段'"
                    @click="store.removeTimelineBpmSegment(seg.id)"
                  >
                    ×
                  </button>
                </div>
              </div>
            </div>
          </section>

          <!-- A-B 循环播放 -->
          <section class="settings-card">
            <div class="card-title-row">
              <h4 class="card-title">A-B 循环播放</h4>
              <span class="card-shortcut">Shift+I / Shift+O / L</span>
            </div>

            <div class="inline-checks">
              <label class="inline-check-label">
                <input
                  type="checkbox"
                  :checked="store.timelineLoop.enabled"
                  @change="onLoopEnabledToggle"
                />
                <span>启用 A-B 循环播放 (L)</span>
              </label>
            </div>

            <div class="compact-form-grid">
              <div class="compact-field">
                <label>起点 A (ms)</label>
                <div class="field-with-btn">
                  <input
                    v-model="loopStartInput"
                    type="number"
                    min="0"
                    step="1"
                    class="dark-input"
                    @change="onLoopStartChange"
                  />
                  <button type="button" class="btn-sm" @click="setLoopStartNow">设为当前</button>
                </div>
              </div>

              <div class="compact-field">
                <label>终点 B (ms)</label>
                <div class="field-with-btn">
                  <input
                    v-model="loopEndInput"
                    type="number"
                    min="0"
                    step="1"
                    class="dark-input"
                    @change="onLoopEndChange"
                  />
                  <button type="button" class="btn-sm" @click="setLoopEndNow">设为当前</button>
                </div>
              </div>
            </div>

            <div class="loop-summary">
              <template v-if="store.timelineLoop.endMs > store.timelineLoop.startMs">
                当前区间：<strong>{{ formatTimelineTime(store.timelineLoop.startMs) }} ~ {{ formatTimelineTime(store.timelineLoop.endMs) }}</strong>
                （{{ ((store.timelineLoop.endMs - store.timelineLoop.startMs) / 1000).toFixed(2) }}s）
              </template>
              <template v-else>
                尚未设置有效循环区间
              </template>
            </div>

            <div class="card-action-row">
              <button
                type="button"
                class="btn-sm"
                :disabled="store.timelineLoop.endMs <= store.timelineLoop.startMs"
                @click="store.setTime(store.timelineLoop.startMs)"
              >
                跳到起点 A
              </button>
              <button
                type="button"
                class="btn-sm btn-danger-sm"
                :disabled="store.timelineLoop.endMs <= store.timelineLoop.startMs"
                @click="store.clearTimelineLoop()"
              >
                清除区间
              </button>
            </div>
          </section>

          <!-- 时间轴标记列表管理 -->
          <section class="settings-card">
            <div class="card-title-row">
              <h4 class="card-title">时间轴标记管理（{{ store.timelineMarkers.length }}）</h4>
              <div class="card-action-row">
                <button type="button" class="btn-sm btn-accent" @click="addMarkerAtPlayhead">+ 添加标记 (M)</button>
                <button
                  type="button"
                  class="btn-sm"
                  :disabled="store.timelineMarkers.length === 0"
                  @click="store.jumpToPrevMarker()"
                >
                  ‹ 上一个 (,)
                </button>
                <button
                  type="button"
                  class="btn-sm"
                  :disabled="store.timelineMarkers.length === 0"
                  @click="store.jumpToNextMarker()"
                >
                  下一个 (.) ›
                </button>
                <button
                  v-if="store.timelineMarkers.length > 0"
                  type="button"
                  class="btn-sm btn-danger-sm"
                  @click="clearAllMarkers"
                >
                  清空全部
                </button>
              </div>
            </div>

            <div v-if="store.timelineMarkers.length === 0" class="empty-markers">
              暂无时间轴标记。按 <kbd>M</kbd> 键或点击上方按钮可在当前播放头（{{ formatTimelineTime(store.currentTime) }}）添加标记。
            </div>

            <div v-else class="marker-list have-scrollbar">
              <div
                v-for="marker in store.timelineMarkers"
                :key="marker.id"
                class="marker-item"
              >
                <input
                  type="color"
                  class="marker-color-input"
                  :value="marker.color"
                  title="修改标记颜色"
                  @input="onMarkerItemColorChange(marker.id, $event)"
                />
                <button
                  type="button"
                  class="marker-time-btn"
                  :title="`跳转到 ${formatTimelineTime(marker.time)}`"
                  @click="store.setTime(marker.time)"
                >
                  {{ formatTimelineTime(marker.time) }}
                </button>
                <input
                  type="text"
                  class="dark-input marker-label-input"
                  :value="marker.label"
                  placeholder="标记名称"
                  maxlength="120"
                  @change="onMarkerItemLabelChange(marker.id, $event)"
                />
                <input
                  type="number"
                  class="dark-input marker-ms-input"
                  :value="marker.time"
                  min="0"
                  step="1"
                  title="精确时间 (ms)"
                  @change="onMarkerItemTimeChange(marker.id, $event)"
                />
                <span class="unit-label">ms</span>
                <button
                  type="button"
                  class="marker-del-btn"
                  title="删除标记"
                  @click="store.removeTimelineMarker(marker.id)"
                >
                  ×
                </button>
              </div>
            </div>
          </section>
        </div>

        <!-- Tab 4: XML 导出与体检 -->
        <div v-else-if="activeTab === 'xml-export'" class="settings-xml-pane">
          <PreflightDialog
            :visible="visible && activeTab === 'xml-export'"
            embedded
            @open-tab="selectTab"
            @update:visible="onEmbeddedVisibleChange"
          />
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useEditorStore, type SettingsPanelTab } from '@/store/editor'
import { useNoticeStore } from '@/store/notice'
import { parseAutoSaveInterval } from '@/storage/autoSaveStorage'
import { normalizeColor } from '@/utils/common/validation'
import { formatTime as formatTimelineTime } from '@/utils/common/time'
import { runPreflightCheck } from '@/utils/io/preflightChecker'
import {
  DEFAULT_WAVEFORM_COLOR,
  clampBeatsPerBar,
  clampBpmOffsetMs,
  clampBpmValue,
  getBpmSegmentAtTime,
  normalizeBeatSubdivision,
  recordTapTempo
} from '@/core/timeline/timelineRhythm'
import type { PreviewRendererMode } from '@/platform/tauriBackend'
import PreflightDialog from '../dialogs/PreflightDialog.vue'

const props = defineProps<{
  visible: boolean
}>()

const emit = defineEmits<{
  'update:visible': [visible: boolean]
}>()

const store = useEditorStore()
const notice = useNoticeStore()

const activeTab = computed(() => store.activeSettingsTab)

function selectTab(tab: SettingsPanelTab) {
  store.activeSettingsTab = tab
}

function close() {
  emit('update:visible', false)
}

function onEmbeddedVisibleChange(nextVisible: boolean) {
  if (!nextVisible) {
    close()
  }
}

const TAB_META: Record<SettingsPanelTab, { title: string; desc: string }> = {
  general: {
    title: '常规与编辑',
    desc: '管理播放头步长、默认新建弹幕时长、最大轨道数、自动保存与编辑/导入预处理'
  },
  player: {
    title: '播放器与渲染',
    desc: '配置画布宽高、预览视口缩放以及 WebGL2 / 浏览器 DOM 实时预览渲染引擎'
  },
  timeline: {
    title: '时间轴与辅助',
    desc: '配置弹幕块色彩、频谱图与音频波形、BPM 节拍网格、A-B 循环与时间轴标记'
  },
  'xml-export': {
    title: 'XML 导出与发送前体检',
    desc: '配置 XML 导出选项、实时扫描规范风险与同屏密度峰值，确认无误后一键导出 XML'
  }
}

const currentTabMeta = computed(() => TAB_META[activeTab.value] || TAB_META.general)

// 左侧导航角标（仅在面板打开时计算轻量摘要）
const preflightBadge = computed<{ level: 'error' | 'warn' | 'ok'; text: string } | null>(() => {
  if (!props.visible) return null
  void store.danmakusRevision
  const quick = runPreflightCheck(store.danmakus, {
    screenWidth: store.screenWidth,
    screenHeight: store.screenHeight,
    exportXmlAsRatio: store.exportXmlAsRatio,
    exportXmlDurationOffsetEnabled: store.exportXmlDurationOffsetEnabled,
    allowNegativeValues: store.allowNegativeValues,
    densityWarningThreshold: 100,
    densityBucketCount: 64,
    mediaDurationMs: store.mediaDuration
  })
  if (quick.summary.errorCount > 0) {
    return { level: 'error', text: `${quick.summary.errorCount} 错` }
  }
  if (quick.summary.warningCount > 0) {
    return { level: 'warn', text: `${quick.summary.warningCount} 警` }
  }
  return { level: 'ok', text: '通过' }
})

// ── 常规与编辑 ──
function formatDanmakuDurationInput(): string {
  return store.danmakuDuration.mode === 'multiplier'
    ? `*${store.danmakuDuration.value}`
    : `${store.danmakuDuration.value}`
}

const playheadStepInput = ref(`${store.playheadStepMs.toFixed(6)}`)
const danmakuDurationInput = ref(formatDanmakuDurationInput())
const maxLayersInput = ref(String(store.maxLayers))
const autoSaveIntervalInput = ref<string>(String(store.autoSaveInterval))
const allowNegativeValues = ref(store.allowNegativeValues)
const importXmlDurationOffsetEnabled = ref(store.importXmlDurationOffsetEnabled)

const autoSaveStatusLabel = computed(() => {
  if (store.autoSaveInterval === 'off') return '已关闭'
  if (!store.lastAutoSavedAt) return '待触发'
  const date = new Date(store.lastAutoSavedAt)
  if (Number.isNaN(date.getTime())) return '待触发'
  const pad = (v: number) => String(v).padStart(2, '0')
  return `上次保存 ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
})

function commitPlayheadStep(rawInput: string) {
  const input = rawInput.trim()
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

function onPlayheadStepChange(e: Event) {
  commitPlayheadStep((e.target as HTMLInputElement).value)
}

function applyPlayheadStepPreset(preset: string) {
  commitPlayheadStep(preset)
}

function commitDanmakuDuration(rawInput: string) {
  const input = rawInput.trim()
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

function onDanmakuDurationChange(e: Event) {
  commitDanmakuDuration((e.target as HTMLInputElement).value)
}

function applyDanmakuDurationPreset(preset: string) {
  commitDanmakuDuration(preset)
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

function onAutoSaveIntervalChange() {
  store.setAutoSaveInterval(parseAutoSaveInterval(autoSaveIntervalInput.value))
}

function onAllowNegativeValuesChange() {
  store.setAllowNegativeValues(allowNegativeValues.value)
}

function onImportDurationOffsetChange() {
  store.setImportXmlDurationOffsetEnabled(importXmlDurationOffsetEnabled.value)
}

// ── 播放器与渲染 ──
const screenWidthInput = ref(String(store.screenWidth))
const screenHeightInput = ref(String(store.screenHeight))
const screenScaleInput = ref(String(store.screenScale))
const previewRenderer = ref<PreviewRendererMode>(store.previewRenderer)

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

function applyScreenPreset(width: number, height: number) {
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

function applyScreenScalePreset(scale: number) {
  store.setScreenScale(scale)
  screenScaleInput.value = String(store.screenScale)
}

function selectPreviewRenderer(mode: PreviewRendererMode) {
  previewRenderer.value = mode
  store.setPreviewRenderer(mode)
}

// ── 时间轴与辅助 ──
const danmakuColorForBlock = ref(store.danmakuColorForBlock)
const showSpectrogram = ref(store.showSpectrogram)
const spectrogramColorScheme = ref<'default' | 'customize'>(store.spectrogramColorScheme === 'default' ? 'default' : 'customize')
const spectrogramCustomColor = ref(store.spectrogramCustomColor)
const showWaveform = ref(store.showWaveform)
const waveformColorInput = ref(store.waveformColor)

const tapTimestamps = ref<number[]>([])
const tapTempoHint = ref('')
let tapHintTimer: ReturnType<typeof setTimeout> | null = null

const activeBpmSpan = computed(() => getBpmSegmentAtTime(store.timelineBpm, store.currentTime))

const loopStartInput = ref(String(store.timelineLoop.startMs))
const loopEndInput = ref(String(store.timelineLoop.endMs))

const spectrogramColorPickerValue = computed(() => {
  const normalized = normalizeColor(spectrogramCustomColor.value)
  return (normalized || '#00BBFF').toLowerCase()
})

const waveformColorPickerValue = computed(() => {
  const normalized = normalizeColor(waveformColorInput.value)
  return (normalized || DEFAULT_WAVEFORM_COLOR).toLowerCase()
})

function onDanmakuColorForBlockChange() {
  store.setdanmakuColorForBlock(danmakuColorForBlock.value)
}

function onSpectrogramVisibilityChange() {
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

function onWaveformVisibilityChange() {
  store.setShowWaveform(showWaveform.value)
}

function onWaveformColorPickerInput(event: Event) {
  const next = (event.target as HTMLInputElement).value.toUpperCase()
  waveformColorInput.value = next
  store.setWaveformColor(next)
}

function onWaveformColorChange() {
  const normalized = normalizeColor(waveformColorInput.value)
  if (!normalized) {
    notice.alert('音频波形颜色格式无效，请输入 #RRGGBB 或 rgb(...)', 'warn')
    waveformColorInput.value = store.waveformColor
    return
  }
  waveformColorInput.value = normalized
  store.setWaveformColor(normalized)
}

function onBpmEnabledToggle(event: Event) {
  store.setTimelineBpm({ enabled: (event.target as HTMLInputElement).checked })
}

function onBpmSnapToggle(event: Event) {
  store.setTimelineBpmSnap((event.target as HTMLInputElement).checked)
}

function addBpmSegmentAtPlayhead() {
  const currentMs = Math.max(0, Math.round(Number.isFinite(store.currentTime) ? store.currentTime : 0))
  const existing = store.timelineBpm.segments.find((s) => s.timeMs === currentMs)
  if (existing) {
    notice.alert(`在 ${formatTimelineTime(currentMs)} 处已存在 BPM 分段，请移动播放头后重试`, 'info')
    return
  }
  const seg = store.addTimelineBpmSegment({ timeMs: currentMs })
  notice.log(`已在 ${formatTimelineTime(seg.timeMs)} 添加 BPM 变速段（${seg.bpm} BPM）`, 'success')
}

function onBpmSegmentTimeChange(id: string, index: number, event: Event) {
  const input = event.target as HTMLInputElement
  const raw = Number(input.value)
  const cur = store.timelineBpm.segments.find((s) => s.id === id)
  if (!Number.isFinite(raw)) {
    if (cur) input.value = String(cur.timeMs)
    return
  }
  const clamped = index === 0 ? clampBpmOffsetMs(raw, 0) : Math.max(0, clampBpmOffsetMs(raw, 0))
  store.updateTimelineBpmSegment(id, { timeMs: clamped })
}

function alignBpmSegmentToPlayhead(id: string) {
  const currentMs = Math.max(0, Math.round(Number.isFinite(store.currentTime) ? store.currentTime : 0))
  store.updateTimelineBpmSegment(id, { timeMs: currentMs })
}

function onBpmSegmentBpmChange(id: string, event: Event) {
  const input = event.target as HTMLInputElement
  const raw = Number(input.value)
  const cur = store.timelineBpm.segments.find((s) => s.id === id)
  if (!Number.isFinite(raw)) {
    if (cur) input.value = String(cur.bpm)
    return
  }
  const clamped = clampBpmValue(raw)
  store.updateTimelineBpmSegment(id, { bpm: clamped })
  input.value = String(clamped)
}

function onBpmSegmentBeatsChange(id: string, event: Event) {
  const input = event.target as HTMLInputElement
  const raw = Number(input.value)
  const cur = store.timelineBpm.segments.find((s) => s.id === id)
  if (!Number.isFinite(raw)) {
    if (cur) input.value = String(cur.beatsPerBar)
    return
  }
  const clamped = clampBeatsPerBar(raw)
  store.updateTimelineBpmSegment(id, { beatsPerBar: clamped })
  input.value = String(clamped)
}

function onBpmSegmentSubdivisionChange(id: string, event: Event) {
  const select = event.target as HTMLSelectElement
  const normalized = normalizeBeatSubdivision(Number(select.value))
  store.updateTimelineBpmSegment(id, { subdivisions: normalized })
}

function onBpmSegmentLabelChange(id: string, event: Event) {
  const input = event.target as HTMLInputElement
  store.updateTimelineBpmSegment(id, { label: input.value })
}

function onTapTempoClick() {
  const now = performance.now()
  const result = recordTapTempo(tapTimestamps.value, now)
  tapTimestamps.value = result.taps
  const target = activeBpmSpan.value
  if (result.bpm !== null) {
    store.updateTimelineBpmSegment(target.segment.id, { bpm: result.bpm })
    tapTempoHint.value = `已采样 ${result.taps.length} 次点击 → 第 ${target.index + 1} 段已更新为 ${result.bpm} BPM`
  } else {
    tapTempoHint.value = `请继续按节拍点击（目标：第 ${target.index + 1} 段）…`
  }
  if (tapHintTimer) clearTimeout(tapHintTimer)
  tapHintTimer = setTimeout(() => {
    tapHintTimer = null
    tapTempoHint.value = ''
  }, 3500)
}

function onLoopEnabledToggle(event: Event) {
  const checked = (event.target as HTMLInputElement).checked
  if (checked !== store.timelineLoop.enabled) {
    store.toggleTimelineLoop()
  }
}

function onLoopStartChange() {
  const parsed = Number(loopStartInput.value)
  if (!Number.isFinite(parsed) || parsed < 0) {
    loopStartInput.value = String(store.timelineLoop.startMs)
    return
  }
  store.setTimelineLoopStart(Math.round(parsed))
  loopStartInput.value = String(store.timelineLoop.startMs)
  loopEndInput.value = String(store.timelineLoop.endMs)
}

function onLoopEndChange() {
  const parsed = Number(loopEndInput.value)
  if (!Number.isFinite(parsed) || parsed < 0) {
    loopEndInput.value = String(store.timelineLoop.endMs)
    return
  }
  store.setTimelineLoopEnd(Math.round(parsed))
  loopStartInput.value = String(store.timelineLoop.startMs)
  loopEndInput.value = String(store.timelineLoop.endMs)
}

function setLoopStartNow() {
  store.setTimelineLoopStart(Math.round(store.currentTime))
}

function setLoopEndNow() {
  store.setTimelineLoopEnd(Math.round(store.currentTime))
}

function addMarkerAtPlayhead() {
  const created = store.addTimelineMarker(Math.round(store.currentTime))
  notice.log(`[时间轴] 已添加标记 ${created.label} (${formatTimelineTime(created.time)})`, 'info')
}

async function clearAllMarkers() {
  if (store.timelineMarkers.length === 0) return
  const confirmed = await notice.confirm(`确定要清空全部 ${store.timelineMarkers.length} 个时间轴标记吗？`)
  if (confirmed) {
    store.clearTimelineMarkers()
  }
}

function onMarkerItemColorChange(id: string, event: Event) {
  store.updateTimelineMarker(id, { color: (event.target as HTMLInputElement).value })
}

function onMarkerItemLabelChange(id: string, event: Event) {
  store.updateTimelineMarker(id, { label: (event.target as HTMLInputElement).value })
}

function onMarkerItemTimeChange(id: string, event: Event) {
  const input = event.target as HTMLInputElement
  const parsed = Number(input.value)
  if (!Number.isFinite(parsed) || parsed < 0) {
    const existing = store.timelineMarkers.find((m) => m.id === id)
    if (existing) input.value = String(existing.time)
    return
  }
  const rounded = Math.max(0, Math.round(parsed))
  store.updateTimelineMarker(id, { time: rounded })
  input.value = String(rounded)
}

// ── Store 双向同步 ──
watch(() => store.playheadStepMs, (v) => { playheadStepInput.value = `${v.toFixed(6)}` })
watch(() => store.danmakuDuration, () => { danmakuDurationInput.value = formatDanmakuDurationInput() }, { deep: true })
watch(() => store.maxLayers, (v) => { maxLayersInput.value = String(v) })
watch(() => store.autoSaveInterval, (v) => { autoSaveIntervalInput.value = String(v) })
watch(() => store.allowNegativeValues, (v) => { allowNegativeValues.value = v })
watch(() => store.importXmlDurationOffsetEnabled, (v) => { importXmlDurationOffsetEnabled.value = v })
watch(() => store.screenWidth, (v) => { screenWidthInput.value = String(v) })
watch(() => store.screenHeight, (v) => { screenHeightInput.value = String(v) })
watch(() => store.screenScale, (v) => { screenScaleInput.value = String(v) })
watch(() => store.previewRenderer, (v) => { previewRenderer.value = v })
watch(() => store.danmakuColorForBlock, (v) => { danmakuColorForBlock.value = v })
watch(() => store.showSpectrogram, (v) => { showSpectrogram.value = v })
watch(() => store.spectrogramColorScheme, (v) => { spectrogramColorScheme.value = v === 'default' ? 'default' : 'customize' })
watch(() => store.spectrogramCustomColor, (v) => { spectrogramCustomColor.value = v })
watch(() => store.showWaveform, (v) => { showWaveform.value = v })
watch(() => store.waveformColor, (v) => { waveformColorInput.value = v })
watch(
  () => store.timelineLoop,
  (loop) => {
    loopStartInput.value = String(loop.startMs)
    loopEndInput.value = String(loop.endMs)
  },
  { deep: true }
)

onBeforeUnmount(() => {
  if (tapHintTimer) {
    clearTimeout(tapHintTimer)
    tapHintTimer = null
  }
})
</script>

<style scoped>
.settings-overlay {
  position: fixed;
  inset: 0;
  z-index: 9995;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.58);
  backdrop-filter: blur(3px);
  color: #e4e4e4;
}

.settings-modal {
  display: flex;
  width: min(1140px, calc(100vw - 32px));
  height: min(86vh, 860px);
  background: #1e1e1e;
  border: 1px solid #353535;
  border-radius: 10px;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.68);
  overflow: hidden;
}

/* ── 左侧导航栏 ── */
.settings-sidebar {
  width: 224px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: #181818;
  border-right: 1px solid #2f2f2f;
}

.sidebar-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 16px 14px;
  border-bottom: 1px solid #2c2c2c;
}

.sidebar-header h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: #f0f0f0;
}

.sidebar-shortcut {
  padding: 2px 6px;
  border-radius: 4px;
  background: #282828;
  border: 1px solid #3a3a3a;
  color: #a8a8a8;
  font-family: 'Consolas', monospace;
  font-size: 11px;
}

.sidebar-nav {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.nav-item {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  padding: 10px 12px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: #c8c8c8;
  text-align: left;
  cursor: pointer;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.nav-item:hover {
  background: rgba(255, 255, 255, 0.05);
  color: #fff;
}

.nav-item.active {
  background: rgba(76, 175, 80, 0.16);
  border-color: rgba(76, 175, 80, 0.55);
  color: #fff;
}

.nav-item-xml.active {
  background: rgba(100, 181, 246, 0.16);
  border-color: rgba(100, 181, 246, 0.6);
}

.nav-title-row {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.nav-title {
  font-size: 13.5px;
  font-weight: 600;
}

.nav-sub {
  font-size: 11px;
  color: #888;
  line-height: 1.3;
}

.nav-item.active .nav-sub {
  color: #b7d5bc;
}

.nav-item-xml.active .nav-sub {
  color: #b8dcfa;
}

.nav-divider {
  height: 1px;
  margin: 6px 6px;
  background: #2c2c2c;
}

.nav-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #4caf50;
  box-shadow: 0 0 6px rgba(76, 175, 80, 0.7);
}

.nav-badge {
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1.4;
}

.nav-badge.badge-error {
  background: rgba(244, 67, 54, 0.24);
  color: #ff8a80;
  border: 1px solid rgba(244, 67, 54, 0.5);
}

.nav-badge.badge-warn {
  background: rgba(255, 179, 0, 0.22);
  color: #ffd54f;
  border: 1px solid rgba(255, 179, 0, 0.5);
}

.nav-badge.badge-ok {
  background: rgba(76, 175, 80, 0.2);
  color: #81c784;
  border: 1px solid rgba(76, 175, 80, 0.45);
}

.sidebar-footer {
  padding: 10px 14px;
  border-top: 1px solid #2c2c2c;
  font-size: 11px;
  color: #808080;
}

.sidebar-footer kbd {
  padding: 1px 4px;
  border-radius: 3px;
  background: #2a2a2a;
  border: 1px solid #3f3f3f;
  color: #ccc;
  font-family: 'Consolas', monospace;
  font-size: 10.5px;
}

/* ── 右侧主体 ── */
.settings-main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: #1e1e1e;
}

.settings-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 20px;
  background: #1a1a1a;
  border-bottom: 1px solid #2f2f2f;
  flex-shrink: 0;
}

.settings-header-text h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: #f0f0f0;
}

.settings-header-text p {
  margin: 3px 0 0;
  font-size: 12px;
  color: #969696;
}

.close-btn {
  width: 30px;
  height: 30px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: #aaa;
  font-size: 16px;
  cursor: pointer;
}

.close-btn:hover {
  background: #303030;
  color: #fff;
}

.settings-content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 20px 22px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.settings-xml-pane {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.settings-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 16px;
  background: #252525;
  border: 1px solid #333;
  border-radius: 8px;
}

.card-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.card-title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
  color: #f0f0f0;
}

.card-shortcut {
  font-size: 11px;
  font-family: 'Consolas', monospace;
  color: #8f8f8f;
  padding: 2px 6px;
  border-radius: 4px;
  background: #1b1b1b;
  border: 1px solid #343434;
}

.setting-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding-top: 10px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}

.setting-row:first-of-type {
  padding-top: 0;
  border-top: none;
}

.setting-info {
  flex: 1;
  min-width: 0;
}

.setting-label {
  display: block;
  font-size: 13px;
  font-weight: 500;
  color: #ececec;
}

.setting-desc {
  margin: 4px 0 0;
  font-size: 11.5px;
  line-height: 1.5;
  color: #969696;
}

.setting-desc code,
.setting-desc kbd {
  padding: 1px 4px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.08);
  color: #d8d8d8;
  font-family: 'Consolas', monospace;
  font-size: 11px;
}

.setting-control {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.col-control {
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
}

.dark-input,
.dark-select {
  padding: 6px 9px;
  background: #181818;
  border: 1px solid #404040;
  border-radius: 5px;
  color: #ececec;
  font-size: 12.5px;
  outline: none;
  box-sizing: border-box;
}

.dark-input:focus,
.dark-select:focus {
  border-color: #64b5f6;
}

.compact-input {
  width: 112px;
}

.compact-select {
  padding: 4px 8px;
  font-size: 12px;
}

.preset-chips {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 5px;
}

.chip-btn {
  padding: 3px 7px;
  border: 1px solid #3c3c3c;
  border-radius: 4px;
  background: #1c1c1c;
  color: #b8b8b8;
  font-size: 11px;
  cursor: pointer;
}

.chip-btn:hover {
  border-color: #64b5f6;
  color: #fff;
  background: #27323d;
}

.check-card-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 9px 11px;
  border-radius: 6px;
  background: #1b1b1b;
  border: 1px solid #323232;
  cursor: pointer;
}

.check-card-row:hover {
  border-color: #454545;
}

.check-card-row input[type='checkbox'] {
  margin-top: 2px;
  width: 15px;
  height: 15px;
  accent-color: #4caf50;
  cursor: pointer;
  flex-shrink: 0;
}

.check-card-text {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.check-card-text strong {
  font-size: 12.5px;
  color: #ececec;
}

.check-card-text span {
  font-size: 11.5px;
  line-height: 1.45;
  color: #969696;
}

.card-note {
  padding: 8px 10px;
  border-radius: 6px;
  background: rgba(100, 181, 246, 0.08);
  border: 1px solid rgba(100, 181, 246, 0.25);
  color: #b8d8f8;
  font-size: 12px;
}

.inline-link {
  padding: 0 2px;
  border: none;
  background: transparent;
  color: #64b5f6;
  font-size: 12px;
  font-weight: 600;
  text-decoration: underline;
  cursor: pointer;
}

.dimension-inputs {
  display: flex;
  align-items: center;
  gap: 6px;
}

.dim-field {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: #aaa;
}

.dim-input {
  width: 88px;
}

.dim-sep {
  color: #777;
  font-weight: 600;
}

.inline-unit {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.unit-label {
  font-size: 12px;
  color: #969696;
}

.radio-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 10px;
}

.radio-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 14px;
  border-radius: 8px;
  border: 1px solid #383838;
  background: #1b1b1b;
  color: #d0d0d0;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.radio-card:hover {
  border-color: #555;
}

.radio-card.active {
  border-color: #4caf50;
  background: rgba(76, 175, 80, 0.12);
}

.radio-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.radio-card-head strong {
  font-size: 13px;
  color: #f2f2f2;
}

.radio-tag {
  padding: 2px 6px;
  border-radius: 4px;
  background: #2c2c2c;
  color: #a8d5ad;
  font-size: 10.5px;
}

.radio-card p {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.5;
  color: #9a9a9a;
}

/* ── 时间轴与辅助 ── */
.visual-layer-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 9px 11px;
  border-radius: 6px;
  background: #1b1b1b;
  border: 1px solid #323232;
}

.compact-check {
  padding: 0;
  border: none;
  background: transparent;
}

.sub-control-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding-left: 25px;
}

.sub-label {
  font-size: 12px;
  color: #a6a6a6;
}

.color-picker {
  width: 34px;
  height: 28px;
  padding: 2px;
  border: 1px solid #444;
  border-radius: 4px;
  background: #141414;
  cursor: pointer;
}

.color-hex-input {
  width: 96px;
  font-family: 'Consolas', monospace;
}

.settings-two-col {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
  gap: 14px;
}

.inline-checks {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 14px;
}

.inline-check-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  color: #dcdcdc;
  cursor: pointer;
}

.inline-check-label input {
  accent-color: #4caf50;
  cursor: pointer;
}

.compact-form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.compact-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.compact-field label {
  font-size: 11.5px;
  color: #a6a6a6;
}

.compact-field .dark-input,
.compact-field .dark-select {
  width: 100%;
  min-width: 0;
}

.field-with-btn {
  display: flex;
  align-items: center;
  gap: 6px;
}

.field-with-btn .dark-input {
  flex: 1;
}

.field-hint {
  font-size: 11px;
  color: #81c784;
}

.loop-summary {
  padding: 7px 10px;
  border-radius: 5px;
  background: #1a1a1a;
  border: 1px solid #303030;
  font-size: 12px;
  color: #b5b5b5;
}

.card-action-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.btn-sm {
  padding: 5px 9px;
  border: 1px solid #444;
  border-radius: 4px;
  background: #2e2e2e;
  color: #e0e0e0;
  font-size: 11.5px;
  white-space: nowrap;
  cursor: pointer;
}

.btn-sm:hover:not(:disabled) {
  background: #3a3a3a;
  color: #fff;
}

.btn-sm:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.btn-accent {
  background: #23582a;
  border-color: #4caf50;
  color: #fff;
}

.btn-accent:hover:not(:disabled) {
  background: #2d7036;
}

.btn-danger-sm {
  background: #52201b;
  border-color: #8b3329;
  color: #ffc5c0;
}

.btn-danger-sm:hover:not(:disabled) {
  background: #6c2822;
}

.empty-markers {
  padding: 16px;
  text-align: center;
  font-size: 12px;
  color: #8d8d8d;
  border: 1px dashed #3a3a3a;
  border-radius: 6px;
}

.empty-markers kbd {
  padding: 1px 5px;
  border-radius: 3px;
  background: #303030;
  border: 1px solid #444;
  color: #ddd;
  font-family: 'Consolas', monospace;
}

.marker-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 220px;
  overflow-y: auto;
}

.marker-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 5px;
  background: #1b1b1b;
  border: 1px solid #303030;
}

.marker-color-input {
  width: 24px;
  height: 24px;
  padding: 1px;
  border: 1px solid #444;
  border-radius: 4px;
  background: #141414;
  cursor: pointer;
  flex-shrink: 0;
}

.marker-time-btn {
  padding: 4px 7px;
  border: 1px solid #3e3e3e;
  border-radius: 4px;
  background: #262626;
  color: #64b5f6;
  font-family: 'Consolas', monospace;
  font-size: 11.5px;
  cursor: pointer;
  flex-shrink: 0;
}

.marker-time-btn:hover {
  background: #2d3b49;
}

.marker-label-input {
  flex: 1;
  min-width: 100px;
  padding: 4px 7px;
  font-size: 12px;
}

.marker-ms-input {
  width: 84px;
  padding: 4px 7px;
  font-family: 'Consolas', monospace;
  font-size: 12px;
}

.marker-del-btn {
  width: 24px;
  height: 24px;
  border: 1px solid #444;
  border-radius: 4px;
  background: #2a2a2a;
  color: #bbb;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  flex-shrink: 0;
}

.marker-del-btn:hover {
  background: #6c2822;
  border-color: #a03b31;
  color: #fff;
}

.marker-del-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.bpm-header-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.bpm-toolbar-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
}

.bpm-active-badge {
  font-size: 11.5px;
  color: #9bb4c8;
  background: rgba(77, 208, 225, 0.08);
  border: 1px solid rgba(77, 208, 225, 0.28);
  border-radius: 5px;
  padding: 3px 8px;
}

.bpm-active-badge strong {
  color: #80deea;
  font-family: 'Consolas', monospace;
}

.bpm-tap-hint {
  margin-top: -2px;
}

.bpm-segment-head,
.bpm-segment-row {
  display: grid;
  grid-template-columns: 40px 142px 74px 58px 66px minmax(90px, 1fr) 30px;
  align-items: center;
  gap: 6px;
}

.bpm-segment-head {
  padding: 0 8px;
  font-size: 11px;
  color: #8f8f8f;
}

.bpm-segment-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 220px;
  overflow-y: auto;
}

.bpm-segment-row {
  padding: 6px 8px;
  border-radius: 5px;
  background: #1b1b1b;
  border: 1px solid #303030;
}

.bpm-segment-row.active {
  border-color: rgba(77, 208, 225, 0.55);
  background: rgba(77, 208, 225, 0.07);
}

.bpm-seg-jump {
  padding: 4px 0;
  border: 1px solid #3e3e3e;
  border-radius: 4px;
  background: #262626;
  color: #80deea;
  font-family: 'Consolas', monospace;
  font-size: 11.5px;
  cursor: pointer;
}

.bpm-seg-jump:hover {
  background: #1f3b42;
}

.bpm-num-input {
  width: 100%;
  min-width: 0;
  padding: 4px 6px;
  font-family: 'Consolas', monospace;
  font-size: 12px;
}

.bpm-col-sub {
  width: 100%;
  min-width: 0;
  padding: 4px 4px;
  font-size: 12px;
}

.bpm-col-label {
  width: 100%;
  min-width: 0;
  padding: 4px 7px;
  font-size: 12px;
}

.bpm-col-ops {
  display: flex;
  justify-content: center;
}

.btn-xs {
  padding: 4px 6px;
  border: 1px solid #444;
  border-radius: 4px;
  background: #2a2a2a;
  color: #d0d0d0;
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
}

.btn-xs:hover {
  background: #353535;
  color: #fff;
}

@media (max-width: 820px) {
  .settings-modal {
    flex-direction: column;
    height: calc(100vh - 20px);
  }

  .settings-sidebar {
    width: 100%;
    border-right: none;
    border-bottom: 1px solid #2f2f2f;
  }

  .sidebar-nav {
    flex-direction: row;
    overflow-x: auto;
  }

  .nav-item {
    width: auto;
    min-width: 140px;
  }

  .nav-divider,
  .sidebar-footer {
    display: none;
  }
}
</style>
