<template>
  <div
    v-if="visible"
    class="char-art-overlay no-select"
    @mousedown.self="closePanel"
    @dragover.prevent="onDragOver"
    @dragleave="onDragLeave"
    @drop.prevent="onDropFile"
  >
    <section
      class="char-art-modal"
      :class="{ 'is-dragging': isDraggingFile }"
      role="dialog"
      aria-modal="true"
      aria-label="字符字与字符画生成器"
    >
      <header class="modal-header">
        <div class="header-title-wrap">
          <h2>字符字 / 字符画生成器</h2>
          <p>Ctrl + ' 开关面板 · 支持文字、拖拽/粘贴图片、截取视频帧 · 按 H 查看文档</p>
        </div>

        <div class="mode-tabs" role="tablist" aria-label="生成模式">
          <button
            v-for="tab in modeTabs"
            :key="tab.value"
            type="button"
            role="tab"
            class="mode-tab"
            :class="{ active: options.mode === tab.value }"
            :aria-selected="options.mode === tab.value"
            @click="selectMode(tab.value)"
          >
            <span class="mode-tab-title">{{ tab.label }}</span>
            <span class="mode-tab-sub">{{ tab.sub }}</span>
          </button>
        </div>

        <button class="icon-btn" type="button" @click="closePanel">关闭</button>
      </header>

      <div class="modal-body">
        <!-- 左侧：实时画布预览 + 实体/文本详情 + 统计与操作 -->
        <section class="stage-column">
          <div class="stage-toolbar">
            <div class="segmented">
              <button
                type="button"
                class="seg-btn"
                :class="{ active: previewTab === 'canvas' }"
                @click="previewTab = 'canvas'"
              >
                实时预览
              </button>
              <button
                type="button"
                class="seg-btn"
                :class="{ active: previewTab === 'text' }"
                @click="previewTab = 'text'"
              >
                文本 / 实体 ({{ activeDanmakus.length }})
              </button>
            </div>

            <div v-if="previewTab === 'canvas'" class="stage-toolbar-right">
              <div class="segmented compact">
                <button
                  type="button"
                  class="seg-btn"
                  :class="{ active: previewViewMode === 'fit' }"
                  title="紧贴字符画区域放大，便于检查边角和像素细节"
                  @click="previewViewMode = 'fit'"
                >
                  细节放大
                </button>
                <button
                  type="button"
                  class="seg-btn"
                  :class="{ active: previewViewMode === 'canvas' }"
                  title="按当前工程画布宽高比例预览构图位置"
                  @click="previewViewMode = 'canvas'"
                >
                  画布构图
                </button>
              </div>

              <div class="segmented compact">
                <button
                  type="button"
                  class="seg-btn"
                  :class="{ active: previewBackground === 'dark' }"
                  @click="previewBackground = 'dark'"
                >
                  深色
                </button>
                <button
                  type="button"
                  class="seg-btn"
                  :class="{ active: previewBackground === 'checker' }"
                  @click="previewBackground = 'checker'"
                >
                  透明格
                </button>
                <button
                  type="button"
                  class="seg-btn"
                  :class="{ active: previewBackground === 'light' }"
                  @click="previewBackground = 'light'"
                >
                  浅色
                </button>
              </div>

              <label class="inline-check" title="在预览左上角显示原始输入图缩略对照">
                <input v-model="showSourceOverlay" type="checkbox" />
                <span>原图对照</span>
              </label>
            </div>
          </div>

          <div class="stage-viewport">
            <div v-show="previewTab === 'canvas'" class="canvas-stage">
              <canvas ref="previewCanvasRef" class="preview-canvas" />

              <div v-if="showSourceOverlay && sourcePreviewDataUrl" class="source-pip">
                <img :src="sourcePreviewDataUrl" alt="原图对照" />
              </div>

              <div v-if="!activeBitmap" class="stage-empty">
                <template v-if="sourceType === 'image'">
                  <p class="empty-title">尚未载入图片</p>
                  <p class="empty-hint">点击「选择图片」、直接将图片拖入窗口，或按 Ctrl+V 粘贴剪贴板图片</p>
                  <div class="empty-actions">
                    <button type="button" class="btn-primary" @click="triggerImagePicker">选择图片</button>
                    <button type="button" class="btn-secondary" @click="pasteImageFromClipboard">粘贴剪贴板</button>
                    <button
                      v-if="hasVideoElement"
                      type="button"
                      class="btn-secondary"
                      @click="captureCurrentVideoFrame"
                    >
                      截取当前视频帧
                    </button>
                  </div>
                </template>
                <template v-else>
                  <p class="empty-title">请在右侧输入需要转换的文字</p>
                </template>
              </div>
              <div v-else-if="activeDanmakus.length === 0 && !primitiveRunning" class="stage-empty">
                <p class="empty-title">当前参数下没有可见字符</p>
                <p class="empty-hint">尝试调整「判定阈值」、勾选「反色」或取消排除全部颜色</p>
              </div>

              <div v-if="isDraggingFile" class="drop-overlay">
                <span>松开鼠标导入图片</span>
              </div>
            </div>

            <div v-show="previewTab === 'text'" class="inspector-stage have-scrollbar">
              <div v-if="options.mode !== 'color'" class="plain-text-box">
                <div class="inspector-section-title">
                  <span>完整字符文本预览（字体：{{ options.outputFont }}）</span>
                  <button type="button" class="mini-btn" :disabled="!activePlainText" @click="copyPlainText">
                    复制纯文本
                  </button>
                </div>
                <pre
                  class="art-text-pre have-scrollbar"
                  :style="{ fontFamily: previewCssFontFamily, color: options.outputColor }"
                >{{ activePlainText || '（暂无输出）' }}</pre>
              </div>

              <div class="entity-list-box">
                <div class="inspector-section-title">
                  <span>生成的 M7 弹幕实体（共 {{ activeDanmakus.length }} 条）</span>
                  <span v-if="!isMultiScaleColorMode && options.maxCharsPerEntity > 0" class="limit-tag">
                    单条上限 {{ options.maxCharsPerEntity }} 字
                  </span>
                </div>
                <div v-if="activeDanmakus.length === 0" class="inspector-empty">暂无实体</div>
                <div v-else class="entity-cards">
                  <article
                    v-for="(item, index) in displayedEntities"
                    :key="index"
                    class="entity-card"
                  >
                    <div class="entity-card-head">
                      <span class="entity-index">#{{ index + 1 }}</span>
                      <span class="entity-color-chip">
                        <span class="color-dot" :style="{ backgroundColor: item.content.color }" />
                        {{ item.content.color }}
                      </span>
                      <span class="entity-meta">L{{ item.layer }}</span>
                      <span class="entity-meta">{{ item.content.size }}px</span>
                      <span v-if="item.transform.zRotate !== 0" class="entity-meta">{{ item.transform.zRotate }}°</span>
                      <span v-if="item.opacity.from < 1" class="entity-meta">α{{ item.opacity.from }}</span>
                      <span class="entity-meta">({{ item.transform.start.x }}, {{ item.transform.start.y }})</span>
                      <span
                        class="entity-len"
                        :class="{ warn: item.content.text.length > 255 }"
                      >
                        {{ item.content.text.length }}字
                      </span>
                    </div>
                    <pre
                      class="entity-text-pre have-scrollbar"
                      :style="{ fontFamily: formatFontFamilyForCanvas(item.content.font), color: item.content.color }"
                    >{{ item.content.text }}</pre>
                  </article>
                  <div v-if="activeDanmakus.length > displayedEntities.length" class="entity-more-hint">
                    已显示前 {{ displayedEntities.length }} 条，共 {{ activeDanmakus.length }} 条实体
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- 智能几何拟合实时进度与精修控制栏 -->
          <div v-if="isPrimitiveColorMode && activeBitmap" class="primitive-bar">
            <div class="primitive-progress-info">
              <div class="primitive-progress-text">
                <strong>{{ primitiveRunning ? '正在拟合 M7 图元…' : '拟合就绪' }}</strong>
                <span>
                  {{ primitiveSnapshot?.completed ?? 0 }} / {{ primitiveTargetActive }} 条
                  <template v-if="primitiveSnapshot">
                    · 画面还原度 <strong class="sim-val">{{ primitiveSnapshot.similarity }}%</strong>
                  </template>
                </span>
              </div>
              <div class="primitive-bar-actions">
                <button
                  v-if="primitiveRunning"
                  type="button"
                  class="mini-btn"
                  @click="pausePrimitiveFitting"
                >
                  暂停
                </button>
                <button
                  v-else-if="primitiveSession && (primitiveSnapshot?.completed ?? 0) < primitiveTargetActive"
                  type="button"
                  class="mini-btn accent"
                  @click="resumePrimitiveFitting"
                >
                  继续
                </button>
                <button
                  type="button"
                  class="mini-btn accent"
                  :disabled="!primitiveSession || primitiveRunning"
                  title="在当前结果基础上继续叠加 50 条更精细的 M7 弹幕"
                  @click="refinePrimitiveMore(50)"
                >
                  +50 条精修
                </button>
                <button
                  type="button"
                  class="mini-btn"
                  @click="restartPrimitiveFitting(true)"
                >
                  重新拟合
                </button>
              </div>
            </div>
            <div class="progress-track">
              <div class="progress-fill" :style="{ width: `${primitivePercent}%` }" />
            </div>
          </div>

          <!-- 网格彩色模式调色板交互栏 -->
          <div v-if="isGridColorMode && result && result.palette.length > 0" class="palette-bar">
            <div class="palette-head">
              <span>提取调色板（点击色块可隐藏/抠除背景色）</span>
              <button
                v-if="options.excludedColors.length > 0"
                type="button"
                class="mini-btn"
                @click="options.excludedColors = []"
              >
                恢复全部 ({{ options.excludedColors.length }})
              </button>
            </div>
            <div class="palette-swatches have-scrollbar">
              <button
                v-for="swatch in result.palette"
                :key="swatch.hex"
                type="button"
                class="swatch-pill"
                :class="{ excluded: swatch.excluded }"
                :title="`${swatch.hex}（占比 ${(swatch.ratio * 100).toFixed(1)}%）- 点击${swatch.excluded ? '恢复' : '隐藏/抠除'}`"
                @click="toggleExcludeColor(swatch.hex)"
              >
                <span class="swatch-box" :style="{ backgroundColor: swatch.hex }" />
                <span class="swatch-hex">{{ swatch.hex }}</span>
                <span class="swatch-pct">{{ Math.round(swatch.ratio * 100) }}%</span>
              </button>
            </div>
          </div>

          <!-- 警告与快捷修复建议 -->
          <div v-if="!isMultiScaleColorMode && result && result.stats.warnings.length > 0" class="warning-strip">
            <span class="warning-text">{{ result.stats.warnings[0] }}</span>
            <button
              v-if="suggestedFixFont"
              type="button"
              class="mini-btn accent"
              @click="applySuggestedFont(suggestedFixFont.value)"
            >
              切换为 {{ suggestedFixFont.label }}
            </button>
          </div>

          <!-- 底部统计指标与主操作 -->
          <footer class="stage-footer">
            <div class="stats-row">
              <span class="stat-pill">
                实体 <strong>{{ activeStats.entityCount }}</strong>
              </span>
              <span class="stat-pill">
                总字数 <strong>{{ activeStats.totalChars }}</strong>
              </span>
              <span
                class="stat-pill"
                :class="{ danger: activeStats.maxEntityChars > 255 }"
              >
                最长单条 <strong>{{ activeStats.maxEntityChars }}</strong>
              </span>
              <span v-if="activeStats.similarity !== null" class="stat-pill highlight">
                还原度 <strong>{{ activeStats.similarity }}%</strong>
              </span>
              <span v-else-if="activeStats.savedChars > 0" class="stat-pill highlight">
                优化节省 <strong>{{ activeStats.savedChars }}</strong> 字
              </span>
              <span class="stat-pill">
                <template v-if="activeStats.gridLabel">
                  网格 <strong>{{ activeStats.gridLabel }}</strong> ·
                </template>
                {{ activeStats.artWidthPx }}×{{ activeStats.artHeightPx }}px
              </span>
            </div>

            <div class="footer-actions">
              <span v-if="statusMessage" class="status-hint" :class="statusTone">{{ statusMessage }}</span>
              <button
                type="button"
                class="btn-secondary"
                :disabled="activeDanmakus.length === 0"
                @click="copyPlainText"
              >
                复制文本
              </button>
              <button
                type="button"
                class="btn-secondary"
                :disabled="activeDanmakus.length === 0"
                @click="copyDanmakuJson"
              >
                复制 JSON
              </button>
              <button
                type="button"
                class="btn-primary"
                :disabled="activeDanmakus.length === 0"
                @click="handleInsertToProject"
              >
                插入到工程 ({{ activeDanmakus.length }} 条)
              </button>
            </div>
          </footer>
        </section>

        <!-- 右侧：参数控制面板 -->
        <aside class="controls-column have-scrollbar">
          <!-- 1. 输入源 -->
          <section class="control-card">
            <div class="card-header">
              <h3>输入源</h3>
              <div class="segmented compact">
                <button
                  type="button"
                  class="seg-btn"
                  :class="{ active: sourceType === 'text' }"
                  @click="sourceType = 'text'"
                >
                  文字 (字符字)
                </button>
                <button
                  type="button"
                  class="seg-btn"
                  :class="{ active: sourceType === 'image' }"
                  @click="sourceType = 'image'"
                >
                  图片 (字符画)
                </button>
              </div>
            </div>

            <div v-if="sourceType === 'text'" class="card-body">
              <div class="field-stack">
                <span class="label-with-btn">
                  <span>输入文字（支持换行）</span>
                  <button
                    type="button"
                    class="link-btn"
                    title="打开特殊字符面板 (Ctrl + /)"
                    @mousedown.prevent
                    @click="openSpecialCharPickerForCharArt('text')"
                  >
                    Ω 特殊字符
                  </button>
                </span>
                <textarea
                  ref="sourceTextAreaRef"
                  v-model="textSource.text"
                  data-special-char-target="字符画生成器 · 输入文字"
                  rows="2"
                  class="text-area have-scrollbar"
                  placeholder="输入要生成字符字的文字..."
                />
              </div>

              <div class="field-row two-col">
                <label class="field-stack">
                  <span class="label-with-btn">
                    <span>源文字字体</span>
                    <span v-if="isLoadingLocalFonts" class="font-load-tag">读取本地字体…</span>
                    <button
                      v-else-if="localFontsPermissionDenied"
                      type="button"
                      class="link-btn"
                      @click="loadLocalFonts(false)"
                    >
                      授权本地字体
                    </button>
                  </span>
                  <select
                    v-model="textSource.font"
                    class="select-input"
                    @pointerdown="ensureLocalFontsLoaded"
                    @focus="ensureLocalFontsLoaded"
                  >
                    <optgroup label="常用字体">
                      <option v-for="f in builtInFonts" :key="f.value" :value="f.value">{{ f.label }}</option>
                    </optgroup>
                    <optgroup v-if="localFontOptions.length > 0" :label="`本地字体 (${localFontOptions.length})`">
                      <option v-for="f in localFontOptions" :key="f.value" :value="f.value">{{ f.label }}</option>
                    </optgroup>
                  </select>
                </label>

                <div class="field-stack">
                  <span>字形样式</span>
                  <div class="inline-checks-row">
                    <label class="inline-check">
                      <input v-model="textSource.bold" type="checkbox" />
                      <span>粗体</span>
                    </label>
                    <label class="inline-check">
                      <input v-model="textSource.italic" type="checkbox" />
                      <span>斜体</span>
                    </label>
                  </div>
                </div>
              </div>

              <div class="field-row two-col">
                <label class="field-stack">
                  <span>字距 ({{ textSource.letterSpacing }}px)</span>
                  <input v-model.number="textSource.letterSpacing" type="range" min="-15" max="40" step="1" />
                </label>
                <label class="field-stack">
                  <span>行距 ({{ textSource.lineHeight.toFixed(2) }})</span>
                  <input v-model.number="textSource.lineHeight" type="range" min="0.8" max="2" step="0.05" />
                </label>
              </div>

              <div v-if="options.mode === 'color'" class="field-row two-col">
                <label class="field-stack">
                  <span>文字配色</span>
                  <select v-model="textSource.gradientDirection" class="select-input">
                    <option value="horizontal">水平渐变</option>
                    <option value="vertical">垂直渐变</option>
                    <option value="diagonal">斜向渐变</option>
                    <option value="none">纯色</option>
                  </select>
                </label>
                <div class="field-stack">
                  <span>起止颜色</span>
                  <div class="color-pair">
                    <input v-model="textSource.color" type="color" class="color-input" title="起始色" />
                    <input
                      v-if="textSource.gradientDirection !== 'none'"
                      v-model="textSource.gradientEndColor"
                      type="color"
                      class="color-input"
                      title="结束色"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div v-else class="card-body">
              <input
                ref="imageFileInputRef"
                type="file"
                accept="image/*"
                style="display: none"
                @change="onImageFileInputChange"
              />
              <div class="image-source-bar">
                <button type="button" class="btn-secondary" @click="triggerImagePicker">选择图片</button>
                <button type="button" class="btn-secondary" @click="pasteImageFromClipboard">粘贴剪贴板</button>
                <button
                  v-if="hasVideoElement"
                  type="button"
                  class="btn-secondary"
                  @click="captureCurrentVideoFrame"
                >
                  截取视频帧
                </button>
              </div>
              <div v-if="imageMeta" class="image-meta-row">
                <span class="image-meta-name" :title="imageMeta.name">{{ imageMeta.name }}</span>
                <span class="image-meta-dim">
                  {{ imageMeta.width }}×{{ imageMeta.height }}{{ imageMeta.hasAlpha ? ' · 含透明通道' : '' }}
                </span>
              </div>
              <div v-else class="hint-line">支持 PNG / JPG / WebP / SVG，可直接拖拽图片或按 Ctrl+V 粘贴</div>
            </div>
          </section>

          <!-- 2. 精度与转换参数 -->
          <section class="control-card">
            <div class="card-header">
              <h3>精度与转换参数</h3>
            </div>
            <div class="card-body">
              <!-- 彩色字符画：4 种 M7 拼图引擎选择 -->
              <template v-if="options.mode === 'color'">
                <div class="field-stack">
                  <span>彩色拼图引擎</span>
                  <div class="engine-grid">
                    <button
                      type="button"
                      class="engine-btn"
                      :class="{ active: colorEngine === 'primitive' }"
                      @click="onSelectColorEngine('primitive')"
                    >
                      <strong>智能几何拟合</strong>
                      <span>旋转缩放叠色 · 最接近原图</span>
                    </button>
                    <button
                      type="button"
                      class="engine-btn"
                      :class="{ active: colorEngine === 'quadtree' }"
                      @click="onSelectColorEngine('quadtree')"
                    >
                      <strong>多尺度真彩块</strong>
                      <span>瞬时生成 · 细节自动加密</span>
                    </button>
                    <button
                      type="button"
                      class="engine-btn"
                      :class="{ active: colorEngine === 'palette-layer' }"
                      @click="onSelectColorEngine('palette-layer')"
                    >
                      <strong>调色板分层</strong>
                      <span>极少实体 · 支持斜角/ASCII</span>
                    </button>
                    <button
                      type="button"
                      class="engine-btn"
                      :class="{ active: colorEngine === 'rect-merge' }"
                      @click="onSelectColorEngine('rect-merge')"
                    >
                      <strong>同色矩形合并</strong>
                      <span>等距像素风 · 零空格无缝</span>
                    </button>
                  </div>
                </div>

                <!-- 引擎 1：智能几何拟合 (M7 Primitive Fitter) -->
                <template v-if="colorEngine === 'primitive'">
                  <div class="slider-field">
                    <div class="slider-head">
                      <span>目标实体数（越多越细腻）</span>
                      <input
                        v-model.number="primitiveConfig.targetCount"
                        type="number"
                        min="10"
                        max="1500"
                        step="10"
                        class="num-input small"
                      />
                    </div>
                    <input v-model.number="primitiveConfig.targetCount" type="range" min="20" max="600" step="10" />
                  </div>

                  <div class="field-row two-col">
                    <label class="field-stack">
                      <span>M7 图元库</span>
                      <select v-model="primitiveConfig.shapePreset" class="select-input">
                        <option value="mixed">综合 (█矩形 + ◣▲三角 + ●圆 + ━线)</option>
                        <option value="blocks">仅旋转方块与线条 (█)</option>
                        <option value="triangles">仅旋转斜角三角 (◣ ▲)</option>
                        <option value="circles">仅圆点笔触 (●)</option>
                      </select>
                    </label>
                    <label class="field-stack">
                      <span>搜索精度</span>
                      <select v-model="primitiveConfig.quality" class="select-input">
                        <option value="fast">快速预览</option>
                        <option value="balanced">均衡（推荐）</option>
                        <option value="high">高精拟合（更贴合）</option>
                      </select>
                    </label>
                  </div>

                  <div class="slider-field">
                    <div class="slider-head">
                      <span>画面缩放占比（适配画布）</span>
                      <span class="val-tag">{{ Math.round(primitiveConfig.canvasFillRatio * 100) }}%</span>
                    </div>
                    <input v-model.number="primitiveConfig.canvasFillRatio" type="range" min="0.25" max="1" step="0.05" />
                  </div>

                  <div class="inline-checks-row">
                    <label
                      class="inline-check"
                      title="利用半透明弹幕叠加实现柔和过渡与抗锯齿；关闭则为纯不透明矢量风格"
                    >
                      <input v-model="primitiveConfig.allowTransparency" type="checkbox" />
                      <span>半透明叠色（更贴近照片）</span>
                    </label>
                    <label
                      class="inline-check"
                      title="对不透明图片先用 1 条均值色弹幕铺底，大幅提升还原度与无缝感"
                    >
                      <input v-model="primitiveConfig.useBackdrop" type="checkbox" />
                      <span>均值底色铺底</span>
                    </label>
                  </div>

                  <div v-if="primitiveConfig.allowTransparency" class="field-row two-col">
                    <label class="field-stack">
                      <span>最低透明度 ({{ primitiveConfig.minOpacity.toFixed(2) }})</span>
                      <input v-model.number="primitiveConfig.minOpacity" type="range" min="0.15" max="0.85" step="0.05" />
                    </label>
                    <label class="field-stack">
                      <span>最高透明度 ({{ primitiveConfig.maxOpacity.toFixed(2) }})</span>
                      <input v-model.number="primitiveConfig.maxOpacity" type="range" min="0.3" max="1" step="0.05" />
                    </label>
                  </div>
                </template>

                <!-- 引擎 2：多尺度真彩块 (Quadtree) -->
                <template v-else-if="colorEngine === 'quadtree'">
                  <div class="slider-field">
                    <div class="slider-head">
                      <span>目标色块数（高细节区自动加密）</span>
                      <input
                        v-model.number="quadtreeConfig.targetCount"
                        type="number"
                        min="10"
                        max="1500"
                        step="10"
                        class="num-input small"
                      />
                    </div>
                    <input v-model.number="quadtreeConfig.targetCount" type="range" min="20" max="600" step="10" />
                  </div>

                  <div class="field-row two-col">
                    <label class="field-stack">
                      <span>最小细节字号 ({{ quadtreeConfig.minTileSize }}px)</span>
                      <input v-model.number="quadtreeConfig.minTileSize" type="range" min="10" max="36" step="2" />
                    </label>
                    <label class="field-stack">
                      <span>画面缩放占比 ({{ Math.round(quadtreeConfig.canvasFillRatio * 100) }}%)</span>
                      <input v-model.number="quadtreeConfig.canvasFillRatio" type="range" min="0.25" max="1" step="0.05" />
                    </label>
                  </div>
                </template>
              </template>

              <!-- 等距网格模式共用精度参数（方块 / 斜角 / ASCII / 网格彩色） -->
              <template v-if="!isMultiScaleColorMode">
                <div class="slider-field">
                  <div class="slider-head">
                    <span>水平精度（列数）</span>
                    <input
                      v-model.number="options.columns"
                      type="number"
                      min="4"
                      max="240"
                      step="1"
                      class="num-input small"
                      @input="userPickedColumns = true"
                    />
                  </div>
                  <input
                    v-model.number="options.columns"
                    type="range"
                    min="6"
                    max="120"
                    step="1"
                    @input="userPickedColumns = true"
                  />
                </div>

                <div class="field-row two-col align-center">
                  <label class="inline-check">
                    <input v-model="options.autoRows" type="checkbox" />
                    <span>自动按字体比例计算行数</span>
                  </label>
                  <label v-if="!options.autoRows" class="inline-num">
                    <span>行数</span>
                    <input v-model.number="options.rows" type="number" min="1" max="180" step="1" class="num-input small" />
                  </label>
                  <label v-else class="inline-num">
                    <span>纵横比微调</span>
                    <input
                      v-model.number="options.aspectAdjust"
                      type="number"
                      min="0.4"
                      max="2.5"
                      step="0.05"
                      class="num-input small"
                    />
                  </label>
                </div>

                <!-- 网格彩色专有参数 -->
                <template v-if="isGridColorMode">
                  <div v-if="colorEngine === 'palette-layer'" class="field-stack">
                    <span>彩色字符形态</span>
                    <div class="segmented full">
                      <button
                        type="button"
                        class="seg-btn"
                        :class="{ active: options.colorGlyphStyle === 'block' }"
                        @click="onSelectColorGlyphStyle('block')"
                      >
                        方块 █
                      </button>
                      <button
                        type="button"
                        class="seg-btn"
                        :class="{ active: options.colorGlyphStyle === 'triangle' }"
                        @click="onSelectColorGlyphStyle('triangle')"
                      >
                        斜角 █◣◥◤◢
                      </button>
                      <button
                        type="button"
                        class="seg-btn"
                        :class="{ active: options.colorGlyphStyle === 'ascii' }"
                        @click="onSelectColorGlyphStyle('ascii')"
                      >
                        彩色 ASCII
                      </button>
                    </div>
                  </div>

                  <div class="slider-field">
                    <div class="slider-head">
                      <span>调色板颜色数</span>
                      <input
                        v-model.number="options.colorCount"
                        type="number"
                        min="2"
                        max="32"
                        step="1"
                        class="num-input small"
                      />
                    </div>
                    <input v-model.number="options.colorCount" type="range" min="2" max="32" step="1" />
                  </div>

                  <div
                    v-if="colorEngine === 'palette-layer' && options.colorGlyphStyle === 'triangle'"
                    class="field-row two-col align-center"
                  >
                    <label class="inline-check" title="在两色斜向交界处叠加互补的 ◣+◥ 或 ◤+◢ 消除锯齿">
                      <input v-model="options.dualToneDiagonals" type="checkbox" />
                      <span>双色互补斜角 (◣+◥)</span>
                    </label>
                    <label class="field-stack">
                      <span>斜角灵敏度 ({{ Math.round(options.triangleSensitivity * 100) }}%)</span>
                      <input v-model.number="options.triangleSensitivity" type="range" min="0" max="1" step="0.05" />
                    </label>
                  </div>

                  <div v-if="options.colorGlyphStyle === 'block' || colorEngine === 'rect-merge'" class="inline-checks-row">
                    <label
                      class="inline-check"
                      title="利用 M7 层级覆盖关系合并底层色块，显著减少实体与细缝；若需半透明渐变淡入请关闭"
                    >
                      <input v-model="options.useBaseBackdrop" type="checkbox" />
                      <span>层级遮挡/底色铺底优化</span>
                    </label>
                  </div>
                </template>

                <!-- 方块 / 斜角单色参数 -->
                <template v-if="options.mode === 'block' || options.mode === 'triangle'">
                  <div class="inline-checks-row">
                    <label
                      class="inline-check"
                      title="启用 0.5 格半角水平微调（动态规划最优对齐），双半角自动合成为全角空格"
                    >
                      <input v-model="options.halfStepAlign" type="checkbox" />
                      <span>半格精细对齐 (0.5格精度)</span>
                    </label>
                    <label class="inline-check">
                      <input v-model="options.invert" type="checkbox" />
                      <span>反色</span>
                    </label>
                  </div>

                  <div class="slider-field">
                    <div class="slider-head">
                      <span>判定阈值</span>
                      <span class="val-tag">{{ options.threshold }}</span>
                    </div>
                    <input v-model.number="options.threshold" type="range" min="1" max="254" step="1" />
                  </div>

                  <div v-if="options.mode === 'triangle'" class="slider-field">
                    <div class="slider-head">
                      <span>斜角灵敏度（平衡 ◣◥◤◢ 与直边 █）</span>
                      <span class="val-tag">{{ Math.round(options.triangleSensitivity * 100) }}%</span>
                    </div>
                    <input v-model.number="options.triangleSensitivity" type="range" min="0" max="1" step="0.05" />
                  </div>

                  <label class="field-stack">
                    <span>前景判定方式</span>
                    <select v-model="options.sourceMaskMode" class="select-input">
                      <option value="auto">自动（透明图按透明轮廓，不透明图按明暗）</option>
                      <option value="alpha">仅按透明通道轮廓（适合文字 / 抠图 PNG）</option>
                      <option value="luma">按画面明暗亮度（适合照片 / 黑白图）</option>
                    </select>
                  </label>
                </template>

                <!-- ASCII 字符集参数 -->
                <template
                  v-if="options.mode === 'ascii' || (colorEngine === 'palette-layer' && options.mode === 'color' && options.colorGlyphStyle === 'ascii')"
                >
                  <div class="field-row two-col">
                    <label class="field-stack">
                      <span>字符集预设</span>
                      <select :value="matchedAsciiPresetId" class="select-input" @change="onAsciiPresetChange">
                        <option v-for="p in ASCII_CHARSET_PRESETS" :key="p.id" :value="p.id">{{ p.label }}</option>
                        <option value="custom">自定义</option>
                      </select>
                    </label>
                    <div class="field-stack justify-end">
                      <label class="inline-check">
                        <input v-model="options.invert" type="checkbox" />
                        <span>亮暗反转</span>
                      </label>
                    </div>
                  </div>
                  <div class="field-stack">
                    <span class="label-with-btn">
                      <span>字符阶梯（从密到疏，末尾可留空格）</span>
                      <button
                        type="button"
                        class="link-btn"
                        title="打开特殊字符面板 (Ctrl + /)"
                        @mousedown.prevent
                        @click="openSpecialCharPickerForCharArt('ascii')"
                      >
                        Ω 特殊字符
                      </button>
                    </span>
                    <input
                      ref="asciiCharsetInputRef"
                      v-model="options.asciiCharset"
                      data-special-char-target="字符画生成器 · ASCII 字符阶梯"
                      type="text"
                      class="text-input mono"
                    />
                  </div>
                </template>

                <!-- 抖动控制 -->
                <div
                  v-if="options.mode !== 'triangle' && !(colorEngine === 'palette-layer' && options.mode === 'color' && options.colorGlyphStyle === 'triangle')"
                  class="field-row two-col"
                >
                  <label class="field-stack">
                    <span>抖动算法</span>
                    <select v-model="options.dither" class="select-input">
                      <option value="none">无抖动（锐利/省字）</option>
                      <option value="bayer">Bayer 有序抖动（规则网点）</option>
                      <option value="floyd-steinberg">Floyd-Steinberg 误差扩散</option>
                    </select>
                  </label>
                  <label v-if="options.dither !== 'none'" class="field-stack">
                    <span>抖动强度 ({{ Math.round(options.ditherStrength * 100) }}%)</span>
                    <input v-model.number="options.ditherStrength" type="range" min="0.1" max="1" step="0.05" />
                  </label>
                </div>
              </template>

              <!-- 彩色模式共用：自动移除边缘背景 -->
              <div v-if="options.mode === 'color'" class="field-row two-col align-center">
                <label class="inline-check" title="自动识别图片边缘主色并透明化，适合抠掉纯色背景">
                  <input v-model="options.autoRemoveBg" type="checkbox" />
                  <span>自动移除边缘背景色</span>
                </label>
                <label v-if="options.autoRemoveBg" class="field-stack">
                  <span>容差 ({{ options.bgTolerance }})</span>
                  <input v-model.number="options.bgTolerance" type="range" min="2" max="80" step="1" />
                </label>
              </div>

              <!-- 预处理折叠 -->
              <details class="sub-details">
                <summary>画面预处理（亮度 / 对比度 / 裁剪留白）</summary>
                <div class="sub-details-body">
                  <div class="field-row two-col">
                    <label class="field-stack">
                      <span>亮度 ({{ options.brightness }})</span>
                      <input v-model.number="options.brightness" type="range" min="-100" max="100" step="1" />
                    </label>
                    <label class="field-stack">
                      <span>对比度 ({{ options.contrast }})</span>
                      <input v-model.number="options.contrast" type="range" min="-100" max="100" step="1" />
                    </label>
                  </div>
                  <div class="field-row two-col align-center">
                    <label class="field-stack">
                      <span>透明截断 ({{ options.alphaCutoff }})</span>
                      <input v-model.number="options.alphaCutoff" type="range" min="1" max="250" step="1" />
                    </label>
                    <label class="inline-check">
                      <input v-model="options.trimEmptyBorder" type="checkbox" />
                      <span>自动裁剪透明留白</span>
                    </label>
                  </div>
                </div>
              </details>
            </div>
          </section>

          <!-- 3. 实体与长度压缩优化（网格模式显示） -->
          <section v-if="!isMultiScaleColorMode" class="control-card">
            <div class="card-header">
              <h3>长度与实体优化</h3>
            </div>
            <div class="card-body">
              <div class="inline-checks-grid">
                <label class="inline-check" title="将连续两个半角空格自动合成为一个全角空格 (U+3000)">
                  <input v-model="options.mergeHalfSpaces" type="checkbox" />
                  <span>双半角空格 → 全角空格</span>
                </label>
                <label class="inline-check" title="省略每行末尾所有多余空格">
                  <input v-model="options.trimTrailingSpaces" type="checkbox" />
                  <span>省略行尾空格</span>
                </label>
                <label class="inline-check" title="偏移实体 X 坐标以去除左侧公共空白列">
                  <input v-model="options.tightLeftCrop" type="checkbox" />
                  <span>左边界坐标紧缩</span>
                </label>
              </div>

              <div class="field-row limit-row">
                <label class="inline-num">
                  <span>单条字符上限</span>
                  <input
                    v-model.number="options.maxCharsPerEntity"
                    type="number"
                    min="0"
                    max="10000"
                    step="1"
                    class="num-input small"
                    title="设为 0 表示不限制（仅导出视频用）；B 站 M7 规范为 255"
                  />
                </label>
                <div class="quick-pills">
                  <button
                    type="button"
                    class="mini-btn"
                    :class="{ active: options.maxCharsPerEntity === 255 }"
                    @click="options.maxCharsPerEntity = 255"
                  >
                    255 (M7)
                  </button>
                  <button
                    type="button"
                    class="mini-btn"
                    :class="{ active: options.maxCharsPerEntity === 100 }"
                    @click="options.maxCharsPerEntity = 100"
                  >
                    100
                  </button>
                  <button
                    type="button"
                    class="mini-btn"
                    :class="{ active: options.maxCharsPerEntity === 0 }"
                    @click="options.maxCharsPerEntity = 0"
                  >
                    不限
                  </button>
                </div>
              </div>
            </div>
          </section>

          <!-- 4. M7 弹幕属性与定位 -->
          <section class="control-card">
            <div class="card-header">
              <h3>M7 弹幕输出属性</h3>
            </div>
            <div class="card-body">
              <div v-if="isMultiScaleColorMode" class="hint-box">
                当前彩色还原模式会自动为每条弹幕分配最优字体（微软雅黑 / 黑体）与 10~127px 多尺度字号，单条均符合 ≤255 字符规范。
              </div>

              <div v-else class="field-row two-col">
                <label class="field-stack">
                  <span>输出字体</span>
                  <select
                    v-model="options.outputFont"
                    class="select-input"
                    @pointerdown="ensureLocalFontsLoaded"
                    @focus="ensureLocalFontsLoaded"
                    @change="userPickedOutputFont = true"
                  >
                    <optgroup label="常用字体">
                      <option v-for="f in builtInFonts" :key="f.value" :value="f.value">{{ f.label }}</option>
                    </optgroup>
                    <optgroup v-if="localFontOptions.length > 0" :label="`本地字体 (${localFontOptions.length})`">
                      <option v-for="f in localFontOptions" :key="f.value" :value="f.value">{{ f.label }}</option>
                    </optgroup>
                  </select>
                </label>

                <div class="field-stack">
                  <span class="label-with-btn">
                    <span>字号 (10-127)</span>
                    <label class="inline-check compact-check" title="开启后随文字/图片/列数与画布尺寸自动计算最佳 M7 字号">
                      <input v-model="autoFitSize" type="checkbox" />
                      <span>自动自适应</span>
                    </label>
                  </span>
                  <input
                    v-model.number="options.outputSize"
                    type="number"
                    min="10"
                    max="127"
                    step="1"
                    class="num-input"
                    @input="autoFitSize = false"
                  />
                </div>
              </div>

              <div class="field-row three-col align-center">
                <label v-if="options.mode !== 'color'" class="field-stack">
                  <span>颜色</span>
                  <div class="color-pair">
                    <input v-model="options.outputColor" type="color" class="color-input" />
                    <input
                      v-model="options.outputColor"
                      type="text"
                      class="text-input mono compact-hex"
                      @change="normalizeOutputColor"
                    />
                  </div>
                </label>

                <label v-if="!isPrimitiveColorMode" class="field-stack">
                  <span>不透明度 ({{ options.outputOpacity.toFixed(2) }})</span>
                  <input v-model.number="options.outputOpacity" type="range" min="0.05" max="1" step="0.05" />
                </label>

                <div class="field-stack justify-end">
                  <label class="inline-check">
                    <input v-model="options.outputStroke" type="checkbox" />
                    <span>黑色描边</span>
                  </label>
                </div>
              </div>

              <div class="field-row two-col align-center">
                <label class="inline-check">
                  <input v-model="options.centerOnCanvas" type="checkbox" />
                  <span>画布居中 ({{ store.screenWidth }}×{{ store.screenHeight }})</span>
                </label>
                <div v-if="!options.centerOnCanvas" class="xy-row">
                  <label class="inline-num">
                    <span>X</span>
                    <input v-model.number="options.originX" type="number" step="1" class="num-input small" />
                  </label>
                  <label class="inline-num">
                    <span>Y</span>
                    <input v-model.number="options.originY" type="number" step="1" class="num-input small" />
                  </label>
                </div>
              </div>

              <div class="field-row three-col">
                <label class="field-stack">
                  <span class="label-with-btn">
                    <span>开始时间(ms)</span>
                    <button type="button" class="link-btn" @click="syncStartTimeToPlayhead">当前帧</button>
                  </span>
                  <input v-model.number="options.startTime" type="number" min="0" step="10" class="num-input" />
                </label>
                <label class="field-stack">
                  <span>生存时间(ms)</span>
                  <input v-model.number="options.duration" type="number" min="1" step="100" class="num-input" />
                </label>
                <label class="field-stack">
                  <span>起始层</span>
                  <input v-model.number="options.baseLayer" type="number" min="0" step="1" class="num-input" />
                </label>
              </div>

              <div class="inline-checks-row">
                <label class="inline-check" title="插入时自动分配不冲突的轨道层级，并保持色彩由底到顶的叠放顺序">
                  <input v-model="autoAvoidLayer" type="checkbox" />
                  <span>自动避让轨道层级</span>
                </label>
                <label class="inline-check">
                  <input v-model="closeAfterInsert" type="checkbox" />
                  <span>插入后关闭面板</span>
                </label>
              </div>
            </div>
          </section>
        </aside>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import type { DanmakuItem } from '@/core/danmaku/danmaku'
import { useEditorStore } from '@/store/editor'
import { useNoticeStore } from '@/store/notice'
import { formatFontFamilyForCanvas } from '@/core/render/danmakuRenderer'
import { normalizeColor } from '@/utils/common/validation'
import { registerSpecialCharTarget } from '@/utils/specialChars/specialCharTarget'
import {
  ASCII_CHARSET_PRESETS,
  computeAutoFitFontSize,
  createDefaultCharArtOptions,
  createDefaultTextSourceOptions,
  generateCharArtFromBitmap,
  preprocessSourceBitmap,
  rasterizeMediaToBitmap,
  rasterizeTextToBitmap,
  renderDanmakusPreviewToCanvas,
  type CharArtMode,
  type CharArtOptions,
  type CharArtResult,
  type ColorGlyphStyle,
  type SourceBitmap,
  type TextSourceOptions,
} from '@/utils/charArt/charArtGenerator'
import {
  M7PrimitiveSession,
  generateQuadtreeColorArt,
  type PrimitiveProgressSnapshot,
  type PrimitiveQualityLevel,
  type PrimitiveShapePreset,
} from '@/utils/charArt/m7PrimitiveFitter'
import { isLocalFontsSupported, loadSystemLocalFonts } from '@/platform/localFonts'
import { isTauriRuntime } from '@/platform/tauriBackend'

type FontOption = { value: string; label: string }
type ColorEngine = 'primitive' | 'quadtree' | 'palette-layer' | 'rect-merge'

const props = defineProps<{
  visible: boolean
}>()

const emit = defineEmits<{
  (e: 'update:visible', value: boolean): void
}>()

const store = useEditorStore()
const sourceTextAreaRef = ref<HTMLTextAreaElement | null>(null)
const asciiCharsetInputRef = ref<HTMLInputElement | null>(null)

function openSpecialCharPickerForCharArt(kind: 'text' | 'ascii') {
  if (kind === 'text' && sourceTextAreaRef.value) {
    registerSpecialCharTarget(sourceTextAreaRef.value, '字符画生成器 · 输入文字')
  } else if (kind === 'ascii' && asciiCharsetInputRef.value) {
    registerSpecialCharTarget(asciiCharsetInputRef.value, '字符画生成器 · ASCII 字符阶梯')
  }
  store.showSpecialCharPicker = !store.showSpecialCharPicker
}
const notice = useNoticeStore()

const builtInFonts: readonly FontOption[] = [
  { value: 'SimHei', label: '黑体 (SimHei)' },
  { value: 'Microsoft YaHei', label: '微软雅黑 (Microsoft YaHei)' },
  { value: 'SimSun', label: '宋体 (SimSun)' },
  { value: 'NSimSun', label: '新宋体 (NSimSun)' },
  { value: 'FangSong', label: '仿宋 (FangSong)' },
]

const modeTabs: ReadonlyArray<{ value: CharArtMode; label: string; sub: string }> = [
  { value: 'block', label: '方块字符字', sub: '█ + 全/半角空格' },
  { value: 'triangle', label: '斜角字符画', sub: '█ + ◣◥◤◢' },
  { value: 'ascii', label: '经典 ASCII', sub: '灰度字符阶梯' },
  { value: 'color', label: '彩色字符画', sub: '智能拟合 / 真彩拼图' },
]

const sourceType = ref<'text' | 'image'>('text')
const colorEngine = ref<ColorEngine>('primitive')
const previewTab = ref<'canvas' | 'text'>('canvas')
const previewViewMode = ref<'fit' | 'canvas'>('fit')
const previewBackground = ref<'dark' | 'checker' | 'light'>('dark')
const showSourceOverlay = ref(false)
const autoFitSize = ref(true)
const autoAvoidLayer = ref(true)
const closeAfterInsert = ref(false)
const userPickedOutputFont = ref(false)
const userPickedColumns = ref(false)
const isDraggingFile = ref(false)
const statusMessage = ref('')
const statusTone = ref<'info' | 'success' | 'error'>('info')

const textSource = reactive<TextSourceOptions>(createDefaultTextSourceOptions())
const options = reactive<CharArtOptions>(
  createDefaultCharArtOptions({
    screenWidth: store.screenWidth,
    screenHeight: store.screenHeight,
    startTime: Math.max(0, Math.round(store.currentTime)),
    duration: store.getDefaultDanmakuDuration(),
    allowNegativeValues: store.allowNegativeValues,
  })
)

const primitiveConfig = reactive<{
  targetCount: number
  shapePreset: PrimitiveShapePreset
  quality: PrimitiveQualityLevel
  allowTransparency: boolean
  minOpacity: number
  maxOpacity: number
  useBackdrop: boolean
  canvasFillRatio: number
}>({
  targetCount: 140,
  shapePreset: 'mixed',
  quality: 'balanced',
  allowTransparency: true,
  minOpacity: 0.4,
  maxOpacity: 0.9,
  useBackdrop: true,
  canvasFillRatio: 0.9,
})

const quadtreeConfig = reactive({
  targetCount: 160,
  minTileSize: 12,
  canvasFillRatio: 0.9,
})

const imageBitmap = shallowRef<SourceBitmap | null>(null)
const textBitmap = shallowRef<SourceBitmap | null>(null)
const imageMeta = ref<{ name: string; width: number; height: number; hasAlpha: boolean } | null>(null)
const sourcePreviewDataUrl = ref('')

// Results per engine
const result = shallowRef<CharArtResult | null>(null)
const primitiveSession = shallowRef<M7PrimitiveSession | null>(null)
const primitiveSnapshot = shallowRef<PrimitiveProgressSnapshot | null>(null)
const primitiveRunning = ref(false)
const primitiveTargetActive = ref(140)
const primitiveSeed = ref(1337)
const quadtreeResult = shallowRef<{
  danmakus: DanmakuItem[]
  artBounds: { x: number; y: number; width: number; height: number }
  similarity: number
} | null>(null)

const previewCanvasRef = ref<HTMLCanvasElement | null>(null)
const imageFileInputRef = ref<HTMLInputElement | null>(null)

const localFontOptions = ref<FontOption[]>([])
const localFontsLoaded = ref(false)
const localFontsSupported = ref(isLocalFontsSupported())
const localFontsPermissionDenied = ref(false)
const isLoadingLocalFonts = ref(false)

let regenerateTimer: ReturnType<typeof setTimeout> | null = null
let primitiveRafId: number | null = null
let previewResizeObserver: ResizeObserver | null = null
let activeSourceObjectUrl: string | null = null
let isSyncingAutoFit = false
let isRefiningPrimitive = false

const isPrimitiveColorMode = computed(() => options.mode === 'color' && colorEngine.value === 'primitive')
const isQuadtreeColorMode = computed(() => options.mode === 'color' && colorEngine.value === 'quadtree')
const isMultiScaleColorMode = computed(() => isPrimitiveColorMode.value || isQuadtreeColorMode.value)
const isGridColorMode = computed(() => options.mode === 'color' && !isMultiScaleColorMode.value)

const activeBitmap = computed<SourceBitmap | null>(() =>
  sourceType.value === 'text' ? textBitmap.value : imageBitmap.value
)

const hasVideoElement = computed(() => Boolean(store.mediaUrl))
const previewCssFontFamily = computed(() => formatFontFamilyForCanvas(options.outputFont))

const matchedAsciiPresetId = computed(() => {
  const matched = ASCII_CHARSET_PRESETS.find((p) => p.chars === options.asciiCharset)
  return matched ? matched.id : 'custom'
})

const activeDanmakus = computed<DanmakuItem[]>(() => {
  if (isPrimitiveColorMode.value) return primitiveSnapshot.value?.danmakus ?? []
  if (isQuadtreeColorMode.value) return quadtreeResult.value?.danmakus ?? []
  return result.value?.danmakus ?? []
})

const activePlainText = computed(() => {
  if (!isMultiScaleColorMode.value) return result.value?.plainText ?? ''
  return activeDanmakus.value
    .map(
      (d, i) =>
        `// #${i + 1} ${d.content.color} ${d.content.size}px rot=${d.transform.zRotate}° α=${d.opacity.from} (${d.transform.start.x}, ${d.transform.start.y})\n${d.content.text}`
    )
    .join('\n\n')
})

const activeStats = computed(() => {
  const list = activeDanmakus.value
  if (isPrimitiveColorMode.value) {
    let totalChars = 0
    let maxEntityChars = 0
    for (const d of list) {
      const len = d.content.text.length
      totalChars += len
      if (len > maxEntityChars) maxEntityChars = len
    }
    const b = primitiveSnapshot.value?.artBounds
    return {
      entityCount: list.length,
      totalChars,
      maxEntityChars,
      savedChars: 0,
      similarity: primitiveSnapshot.value?.similarity ?? null,
      gridLabel: '',
      artWidthPx: b?.width ?? 0,
      artHeightPx: b?.height ?? 0,
    }
  }
  if (isQuadtreeColorMode.value) {
    let totalChars = 0
    let maxEntityChars = 0
    for (const d of list) {
      const len = d.content.text.length
      totalChars += len
      if (len > maxEntityChars) maxEntityChars = len
    }
    const b = quadtreeResult.value?.artBounds
    return {
      entityCount: list.length,
      totalChars,
      maxEntityChars,
      savedChars: 0,
      similarity: quadtreeResult.value?.similarity ?? null,
      gridLabel: '',
      artWidthPx: b?.width ?? 0,
      artHeightPx: b?.height ?? 0,
    }
  }
  const s = result.value?.stats
  return {
    entityCount: s?.entityCount ?? 0,
    totalChars: s?.totalChars ?? 0,
    maxEntityChars: s?.maxEntityChars ?? 0,
    savedChars: s?.savedChars ?? 0,
    similarity: null as number | null,
    gridLabel: s ? `${s.gridCols}×${s.gridRows}` : '',
    artWidthPx: s?.artWidthPx ?? 0,
    artHeightPx: s?.artHeightPx ?? 0,
  }
})

const primitivePercent = computed(() => {
  const total = Math.max(1, primitiveTargetActive.value)
  const done = primitiveSnapshot.value?.completed ?? 0
  return Math.min(100, Math.round((done / total) * 100))
})

const displayedEntities = computed(() => activeDanmakus.value.slice(0, 80))

const suggestedFixFont = computed<FontOption | null>(() => {
  if (isMultiScaleColorMode.value || !result.value || result.value.stats.warnings.length === 0) return null
  if (options.mode === 'color' && colorEngine.value === 'rect-merge') {
    return options.outputFont !== 'Microsoft YaHei' ? { value: 'Microsoft YaHei', label: '微软雅黑' } : null
  }
  return options.outputFont !== 'SimHei' ? { value: 'SimHei', label: '黑体 SimHei' } : null
})

function setStatus(message: string, tone: 'info' | 'success' | 'error' = 'info') {
  statusMessage.value = message
  statusTone.value = tone
}

function closePanel() {
  stopPrimitiveLoop()
  emit('update:visible', false)
}

function selectMode(mode: CharArtMode) {
  options.mode = mode
  if (!userPickedOutputFont.value) {
    if (mode === 'color' && colorEngine.value === 'rect-merge') {
      options.outputFont = 'Microsoft YaHei'
    } else {
      options.outputFont = 'SimHei'
    }
  }
  if (!userPickedColumns.value) {
    const isAsciiStyle =
      mode === 'ascii' ||
      (mode === 'color' && colorEngine.value === 'palette-layer' && options.colorGlyphStyle === 'ascii')
    options.columns = isAsciiStyle ? 60 : 40
  }
  // When switching to Color mode with no image yet, keep text usable, but if image exists prefer image automatically
  if (mode === 'color' && imageBitmap.value && sourceType.value === 'text') {
    sourceType.value = 'image'
  }
}

function onSelectColorEngine(engine: ColorEngine) {
  colorEngine.value = engine
  if (engine === 'palette-layer') {
    options.colorPacking = 'palette-layer'
    if (!userPickedOutputFont.value) options.outputFont = 'SimHei'
  } else if (engine === 'rect-merge') {
    options.colorPacking = 'rect-merge'
    options.colorGlyphStyle = 'block'
    if (!userPickedOutputFont.value) options.outputFont = 'Microsoft YaHei'
  }
  if (!userPickedColumns.value) {
    const isAsciiStyle = engine === 'palette-layer' && options.colorGlyphStyle === 'ascii'
    options.columns = isAsciiStyle ? 60 : 40
  }
  scheduleRegenerate(true)
}

function onSelectColorGlyphStyle(style: ColorGlyphStyle) {
  options.colorGlyphStyle = style
  if (!userPickedOutputFont.value) {
    options.outputFont = 'SimHei'
  }
  if (!userPickedColumns.value) {
    options.columns = style === 'ascii' ? 60 : 40
  }
}

function applySuggestedFont(font: string) {
  options.outputFont = font
  userPickedOutputFont.value = false
}

function onAsciiPresetChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  const preset = ASCII_CHARSET_PRESETS.find((p) => p.id === value)
  if (preset) {
    options.asciiCharset = preset.chars
  }
}

function toggleExcludeColor(hex: string) {
  const upper = hex.toUpperCase()
  const idx = options.excludedColors.indexOf(upper)
  if (idx >= 0) {
    options.excludedColors.splice(idx, 1)
  } else {
    options.excludedColors.push(upper)
  }
}

function normalizeOutputColor() {
  const normalized = normalizeColor(options.outputColor)
  options.outputColor = normalized ?? '#FFFFFF'
}

function syncStartTimeToPlayhead() {
  options.startTime = Math.max(0, Math.round(store.currentTime))
}

async function loadLocalFonts(silent = true) {
  if (isLoadingLocalFonts.value || localFontsLoaded.value || !localFontsSupported.value) return
  if (silent && localFontsPermissionDenied.value) return

  if (!isLocalFontsSupported()) {
    localFontsSupported.value = false
    return
  }

  isLoadingLocalFonts.value = true
  try {
    const result = await loadSystemLocalFonts()
    if (result.status === 'unsupported') {
      localFontsSupported.value = false
      return
    }
    if (result.status === 'denied') {
      localFontsPermissionDenied.value = true
      if (!silent) {
        setStatus('未获得本地字体访问权限，可在浏览器地址栏授权后重试', 'error')
      }
      return
    }

    const builtInKeys = new Set(builtInFonts.map((f) => f.value.toLowerCase()))
    const unique = new Map<string, string>()
    for (const f of result.fonts) {
      const fam = f.family?.trim()
      if (!fam) continue
      const key = fam.toLowerCase()
      if (!builtInKeys.has(key) && !unique.has(key)) {
        unique.set(key, fam)
      }
    }
    localFontOptions.value = Array.from(unique.values())
      .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
      .map((family) => ({ value: family, label: family }))
    localFontsLoaded.value = true
    localFontsPermissionDenied.value = false
  } catch (error) {
    if (isTauriRuntime()) {
      if (!silent) {
        setStatus(error instanceof Error ? error.message : '读取系统本地字体失败', 'error')
      }
    } else {
      localFontsPermissionDenied.value = true
      if (!silent) {
        setStatus('未获得本地字体访问权限，可在浏览器地址栏授权后重试', 'error')
      }
    }
  } finally {
    isLoadingLocalFonts.value = false
  }
}

function ensureLocalFontsLoaded() {
  if (!localFontsLoaded.value && localFontsSupported.value && !isLoadingLocalFonts.value) {
    void loadLocalFonts(true)
  }
}

function bitmapToThumbnailUrl(bitmap: SourceBitmap | null): string {
  if (!bitmap || typeof document === 'undefined') return ''
  const maxDim = 180
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height))
  const w = Math.max(1, Math.round(bitmap.width * scale))
  const h = Math.max(1, Math.round(bitmap.height * scale))
  const srcCanvas = document.createElement('canvas')
  srcCanvas.width = bitmap.width
  srcCanvas.height = bitmap.height
  const sCtx = srcCanvas.getContext('2d')
  if (!sCtx) return ''
  const imgData = sCtx.createImageData(bitmap.width, bitmap.height)
  imgData.data.set(bitmap.data)
  sCtx.putImageData(imgData, 0, 0)

  const dstCanvas = document.createElement('canvas')
  dstCanvas.width = w
  dstCanvas.height = h
  const dCtx = dstCanvas.getContext('2d')
  if (!dCtx) return ''
  dCtx.drawImage(srcCanvas, 0, 0, w, h)
  return dstCanvas.toDataURL('image/png')
}

function updateTextBitmap() {
  textBitmap.value = rasterizeTextToBitmap(textSource)
  if (sourceType.value === 'text') {
    sourcePreviewDataUrl.value = bitmapToThumbnailUrl(textBitmap.value)
  }
}

function triggerImagePicker() {
  imageFileInputRef.value?.click()
}

function revokeActiveImageUrl() {
  if (activeSourceObjectUrl) {
    URL.revokeObjectURL(activeSourceObjectUrl)
    activeSourceObjectUrl = null
  }
}

function loadImageFromBlob(blob: Blob, displayName: string) {
  revokeActiveImageUrl()
  const url = URL.createObjectURL(blob)
  activeSourceObjectUrl = url
  const img = new Image()
  img.onload = () => {
    const bmp = rasterizeMediaToBitmap(img, 960)
    if (!bmp) {
      setStatus('无法解析图片像素数据', 'error')
      return
    }
    imageBitmap.value = bmp
    imageMeta.value = {
      name: displayName,
      width: img.naturalWidth || bmp.width,
      height: img.naturalHeight || bmp.height,
      hasAlpha: bmp.hasAlpha,
    }
    options.excludedColors = []
    sourceType.value = 'image'
    sourcePreviewDataUrl.value = bitmapToThumbnailUrl(bmp)
    setStatus(`已载入图片：${displayName}`, 'success')
    scheduleRegenerate(true)
  }
  img.onerror = () => {
    setStatus('图片加载失败，请确认文件格式有效', 'error')
  }
  img.src = url
}

function onImageFileInputChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) {
    loadImageFromBlob(file, file.name)
  }
  input.value = ''
}

function onDragOver() {
  isDraggingFile.value = true
}

function onDragLeave(event: DragEvent) {
  const current = event.currentTarget as HTMLElement | null
  const related = event.relatedTarget as Node | null
  if (!current || !related || !current.contains(related)) {
    isDraggingFile.value = false
  }
}

function onDropFile(event: DragEvent) {
  isDraggingFile.value = false
  const file = event.dataTransfer?.files?.[0]
  if (!file) return
  if (!file.type.startsWith('image/')) {
    setStatus('请拖入图片文件（PNG / JPG / WebP / SVG）', 'error')
    return
  }
  loadImageFromBlob(file, file.name)
}

async function pasteImageFromClipboard() {
  if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
    setStatus('请直接按 Ctrl+V 粘贴图片，或点击「选择图片」导入', 'info')
    return
  }
  try {
    const items = await navigator.clipboard.read()
    for (const item of items) {
      const imageType = item.types.find((t) => t.startsWith('image/'))
      if (imageType) {
        const blob = await item.getType(imageType)
        loadImageFromBlob(blob, '剪贴板图片')
        return
      }
    }
    setStatus('剪贴板中未发现图片内容', 'error')
  } catch {
    setStatus('读取剪贴板图片失败，可尝试直接按 Ctrl+V 或手动选择图片', 'error')
  }
}

function handleWindowPaste(event: ClipboardEvent) {
  if (!props.visible) return
  const items = event.clipboardData?.items
  if (!items) return
  for (let i = 0; i < items.length; i += 1) {
    if (items[i].type.startsWith('image/')) {
      const blob = items[i].getAsFile()
      if (blob) {
        event.preventDefault()
        loadImageFromBlob(blob, '剪贴板图片')
        return
      }
    }
  }
}

function captureCurrentVideoFrame() {
  const video = document.querySelector('.player .media-element') as HTMLVideoElement | null
  if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) {
    setStatus('当前工程未加载有效视频画面', 'error')
    return
  }
  try {
    const bmp = rasterizeMediaToBitmap(video, 960)
    if (!bmp) {
      setStatus('截取当前视频帧失败', 'error')
      return
    }
    imageBitmap.value = bmp
    imageMeta.value = {
      name: `视频帧 @ ${Math.round(store.currentTime)}ms`,
      width: video.videoWidth,
      height: video.videoHeight,
      hasAlpha: false,
    }
    options.excludedColors = []
    sourceType.value = 'image'
    sourcePreviewDataUrl.value = bitmapToThumbnailUrl(bmp)
    setStatus(`已截取当前视频帧 (${video.videoWidth}×${video.videoHeight})`, 'success')
    scheduleRegenerate(true)
  } catch {
    setStatus('截取视频帧受浏览器跨域策略限制，可手动截图后 Ctrl+V 粘贴', 'error')
  }
}

// ── Progressive M7 Primitive Fitting Loop ──

function stopPrimitiveLoop() {
  if (primitiveRafId !== null) {
    cancelAnimationFrame(primitiveRafId)
    primitiveRafId = null
  }
  primitiveRunning.value = false
}

function tickPrimitiveFitting() {
  primitiveRafId = null
  const session = primitiveSession.value
  if (!session || !props.visible || !isPrimitiveColorMode.value) {
    primitiveRunning.value = false
    return
  }

  const target = primitiveTargetActive.value
  const frameBudgetMs = 14
  const start = performance.now()
  let progressed = false

  while (session.getCount() < target && performance.now() - start < frameBudgetMs) {
    const added = session.stepOne(target)
    if (!added) {
      primitiveTargetActive.value = session.getCount()
      break
    }
    progressed = true
  }

  if (progressed || !primitiveSnapshot.value) {
    primitiveSnapshot.value = session.getSnapshot(primitiveTargetActive.value)
    drawPreview()
  }

  if (session.getCount() < primitiveTargetActive.value) {
    primitiveRafId = requestAnimationFrame(tickPrimitiveFitting)
  } else {
    primitiveRunning.value = false
  }
}

function startPrimitiveFitting(newSeed = false) {
  stopPrimitiveLoop()
  const rawBmp = activeBitmap.value
  if (!rawBmp) {
    primitiveSession.value = null
    primitiveSnapshot.value = null
    drawPreview()
    return
  }

  if (newSeed) {
    primitiveSeed.value = (primitiveSeed.value + 997) % 100000
  }

  const processed = preprocessSourceBitmap(rawBmp, options)
  const target = Math.max(10, Math.min(1500, Math.round(primitiveConfig.targetCount || 140)))
  primitiveTargetActive.value = target
  const minOp = Math.min(primitiveConfig.minOpacity, primitiveConfig.maxOpacity)
  const maxOp = Math.max(primitiveConfig.minOpacity, primitiveConfig.maxOpacity)

  const session = new M7PrimitiveSession(processed, {
    targetCount: target,
    shapePreset: primitiveConfig.shapePreset,
    quality: primitiveConfig.quality,
    allowTransparency: primitiveConfig.allowTransparency,
    minOpacity: minOp,
    maxOpacity: maxOp,
    useBackdrop: primitiveConfig.useBackdrop,
    canvasFillRatio: primitiveConfig.canvasFillRatio,
    centerOnCanvas: options.centerOnCanvas,
    originX: options.originX,
    originY: options.originY,
    screenWidth: options.screenWidth,
    screenHeight: options.screenHeight,
    startTime: options.startTime,
    duration: options.duration,
    baseLayer: options.baseLayer,
    stroke: options.outputStroke,
    alphaCutoff: options.alphaCutoff,
    allowNegativeValues: options.allowNegativeValues,
    seed: primitiveSeed.value,
  })

  primitiveSession.value = session
  primitiveSnapshot.value = session.getSnapshot(target)
  primitiveRunning.value = true
  drawPreview()
  primitiveRafId = requestAnimationFrame(tickPrimitiveFitting)
}

function pausePrimitiveFitting() {
  stopPrimitiveLoop()
}

function resumePrimitiveFitting() {
  if (!primitiveSession.value || primitiveRunning.value) return
  if (primitiveSession.value.getCount() >= primitiveTargetActive.value) return
  primitiveRunning.value = true
  primitiveRafId = requestAnimationFrame(tickPrimitiveFitting)
}

function refinePrimitiveMore(delta: number) {
  if (!primitiveSession.value || primitiveRunning.value) return
  const nextTarget = Math.min(1500, primitiveSession.value.getCount() + delta)
  primitiveTargetActive.value = nextTarget
  isRefiningPrimitive = true
  primitiveConfig.targetCount = nextTarget
  void nextTick(() => {
    isRefiningPrimitive = false
  })
  primitiveRunning.value = true
  primitiveRafId = requestAnimationFrame(tickPrimitiveFitting)
}

function restartPrimitiveFitting(newSeed = false) {
  startPrimitiveFitting(newSeed)
}

function drawPreview() {
  const canvas = previewCanvasRef.value
  if (!canvas || !props.visible || previewTab.value !== 'canvas') return

  const danmakus = activeDanmakus.value
  let bounds: { x: number; y: number; width: number; height: number } | undefined

  if (isPrimitiveColorMode.value) {
    bounds = primitiveSnapshot.value?.artBounds
  } else if (isQuadtreeColorMode.value) {
    bounds = quadtreeResult.value?.artBounds
  } else if (result.value && danmakus.length > 0) {
    let ox = options.centerOnCanvas
      ? (options.screenWidth - result.value.stats.artWidthPx) / 2
      : options.originX
    let oy = options.centerOnCanvas
      ? (options.screenHeight - result.value.stats.artHeightPx) / 2
      : options.originY
    if (!options.allowNegativeValues) {
      ox = Math.max(0, ox)
      oy = Math.max(0, oy)
    }
    bounds = {
      x: ox,
      y: oy,
      width: Math.max(1, result.value.stats.artWidthPx),
      height: Math.max(1, result.value.stats.artHeightPx),
    }
  }

  renderDanmakusPreviewToCanvas(canvas, danmakus, {
    screenWidth: options.screenWidth,
    screenHeight: options.screenHeight,
    viewMode: previewViewMode.value,
    background: previewBackground.value,
    artBounds: bounds,
  })
}

function runGenerateNow() {
  options.screenWidth = store.screenWidth
  options.screenHeight = store.screenHeight
  options.allowNegativeValues = store.allowNegativeValues

  const bmp = activeBitmap.value
  if (!bmp) {
    stopPrimitiveLoop()
    result.value = null
    primitiveSession.value = null
    primitiveSnapshot.value = null
    quadtreeResult.value = null
    drawPreview()
    return
  }

  if (isPrimitiveColorMode.value) {
    startPrimitiveFitting(false)
    return
  }

  stopPrimitiveLoop()

  if (isQuadtreeColorMode.value) {
    try {
      const processed = preprocessSourceBitmap(bmp, options)
      quadtreeResult.value = generateQuadtreeColorArt(processed, {
        targetCount: quadtreeConfig.targetCount,
        minTileSize: quadtreeConfig.minTileSize,
        canvasFillRatio: quadtreeConfig.canvasFillRatio,
        centerOnCanvas: options.centerOnCanvas,
        originX: options.originX,
        originY: options.originY,
        screenWidth: options.screenWidth,
        screenHeight: options.screenHeight,
        startTime: options.startTime,
        duration: options.duration,
        baseLayer: options.baseLayer,
        opacity: options.outputOpacity,
        stroke: options.outputStroke,
        alphaCutoff: options.alphaCutoff,
        allowNegativeValues: options.allowNegativeValues,
      })
      drawPreview()
    } catch (error) {
      setStatus(error instanceof Error ? error.message : '生成失败', 'error')
    }
    return
  }

  try {
    // Reactive auto-fit font size when enabled
    if (autoFitSize.value) {
      const processed = preprocessSourceBitmap(bmp, options)
      const idealSize = computeAutoFitFontSize(processed, options, 0.84)
      if (options.outputSize !== idealSize) {
        isSyncingAutoFit = true
        options.outputSize = idealSize
        isSyncingAutoFit = false
      }
    }
    result.value = generateCharArtFromBitmap(bmp, options)
    drawPreview()
  } catch (error) {
    setStatus(error instanceof Error ? error.message : '生成失败', 'error')
  }
}

function scheduleRegenerate(immediate = false) {
  if (regenerateTimer) {
    clearTimeout(regenerateTimer)
    regenerateTimer = null
  }
  if (immediate) {
    runGenerateNow()
    return
  }
  regenerateTimer = setTimeout(() => {
    regenerateTimer = null
    runGenerateNow()
  }, isPrimitiveColorMode.value ? 120 : 28)
}

async function copyPlainText() {
  const txt = activePlainText.value
  if (!txt) return
  try {
    await store._writeToClipboard(txt)
    setStatus('已复制纯文本到剪贴板', 'success')
  } catch {
    setStatus('复制文本失败', 'error')
  }
}

async function copyDanmakuJson() {
  const list = activeDanmakus.value
  if (list.length === 0) return
  try {
    await store._writeToClipboard(JSON.stringify(list, null, 2))
    setStatus(`已复制 ${list.length} 条弹幕 JSON 到剪贴板`, 'success')
  } catch {
    setStatus('复制 JSON 失败', 'error')
  }
}

async function handleInsertToProject() {
  const drafts = activeDanmakus.value
  if (drafts.length === 0) return
  try {
    if (autoAvoidLayer.value) {
      const created = store.insertDanmakus(drafts, '生成字符画', true, options.startTime)
      notice.log(`字符画生成完成：插入 ${created.length} 条弹幕（共 ${activeStats.value.totalChars} 字）`, 'success')
      setStatus(`已插入 ${created.length} 条弹幕到工程`, 'success')
    } else {
      const response = await store.applyFieldUpdate('@danmaku.create', { danmakus: drafts })
      if (!response.ok) {
        throw new Error(response.message || '插入弹幕失败')
      }
      notice.log(`字符画生成完成：插入 ${response.createdIds.length} 条弹幕（共 ${activeStats.value.totalChars} 字）`, 'success')
      setStatus(`已按指定层级插入 ${response.createdIds.length} 条弹幕`, 'success')
    }
    if (closeAfterInsert.value) {
      closePanel()
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : '插入失败'
    setStatus(msg, 'error')
    notice.alert(msg, 'warn')
  }
}

watch(
  () => props.visible,
  async (visible) => {
    if (!visible) {
      stopPrimitiveLoop()
      return
    }
    options.screenWidth = store.screenWidth
    options.screenHeight = store.screenHeight
    options.startTime = Math.max(0, Math.round(store.currentTime))
    options.duration = store.getDefaultDanmakuDuration()
    options.allowNegativeValues = store.allowNegativeValues

    // Automatically load system local fonts on modal open
    void loadLocalFonts(true)

    if (sourceType.value === 'text' && !textBitmap.value) {
      updateTextBitmap()
    }
    await nextTick()
    attachPreviewObserver()
    runGenerateNow()
  },
  { immediate: true }
)

watch(
  textSource,
  () => {
    if (!props.visible) return
    updateTextBitmap()
    if (sourceType.value === 'text') {
      scheduleRegenerate()
    }
  },
  { deep: true }
)

watch(sourceType, (next) => {
  if (next === 'text') {
    updateTextBitmap()
  } else {
    sourcePreviewDataUrl.value = bitmapToThumbnailUrl(imageBitmap.value)
  }
  scheduleRegenerate(true)
})

watch(
  options,
  () => {
    if (!props.visible || isSyncingAutoFit) return
    scheduleRegenerate()
  },
  { deep: true }
)

watch(
  primitiveConfig,
  () => {
    if (!props.visible || !isPrimitiveColorMode.value || isRefiningPrimitive) return
    scheduleRegenerate()
  },
  { deep: true }
)

watch(
  quadtreeConfig,
  () => {
    if (!props.visible || !isQuadtreeColorMode.value) return
    scheduleRegenerate()
  },
  { deep: true }
)

watch(autoFitSize, (enabled) => {
  if (enabled && props.visible && !isMultiScaleColorMode.value) {
    scheduleRegenerate(true)
  }
})

watch([previewTab, previewViewMode, previewBackground], async () => {
  if (!props.visible || previewTab.value !== 'canvas') return
  await nextTick()
  drawPreview()
})

function attachPreviewObserver() {
  previewResizeObserver?.disconnect()
  previewResizeObserver = null
  const canvas = previewCanvasRef.value
  if (!canvas || typeof ResizeObserver === 'undefined') return
  previewResizeObserver = new ResizeObserver(() => {
    drawPreview()
  })
  previewResizeObserver.observe(canvas)
}

onMounted(() => {
  window.addEventListener('paste', handleWindowPaste)
})

onBeforeUnmount(() => {
  window.removeEventListener('paste', handleWindowPaste)
  stopPrimitiveLoop()
  if (regenerateTimer) {
    clearTimeout(regenerateTimer)
    regenerateTimer = null
  }
  previewResizeObserver?.disconnect()
  previewResizeObserver = null
  revokeActiveImageUrl()
})
</script>

<style scoped>
.char-art-overlay {
  position: fixed;
  inset: 0;
  z-index: 9996;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.58);
  backdrop-filter: blur(4px);
}

.char-art-modal {
  width: min(1340px, calc(100vw - 36px));
  height: min(880px, calc(100vh - 36px));
  display: flex;
  flex-direction: column;
  background: #1e1e1e;
  border: 1px solid #353538;
  border-radius: 10px;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.52);
  overflow: hidden;
  color: #e4e4e4;
}

.char-art-modal.is-dragging {
  border-color: #4ec9b0;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 18px;
  border-bottom: 1px solid #323235;
  background: linear-gradient(180deg, #252527 0%, #1f1f21 100%);
  flex-shrink: 0;
}

.header-title-wrap h2 {
  margin: 0;
  font-size: 16px;
  color: #f3f3f3;
}

.header-title-wrap p {
  margin: 4px 0 0;
  font-size: 11px;
  color: #9aa0a6;
}

.mode-tabs {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.mode-tab {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 6px 12px;
  border: 1px solid #3a3a3d;
  border-radius: 5px;
  background: #252528;
  color: #c6c6c6;
  cursor: pointer;
  transition: all 0.16s ease;
}

.mode-tab:hover {
  border-color: #5a5a60;
  color: #fff;
}

.mode-tab.active {
  background: #214e36;
  border-color: #4caf50;
  color: #fff;
}

.mode-tab-title {
  font-size: 13px;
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
}

.icon-btn:hover {
  background: #38383c;
  color: #fff;
}

.modal-body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 422px;
}

.stage-column {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: #171719;
  border-right: 1px solid #303033;
}

.stage-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 14px;
  border-bottom: 1px solid #2b2b2e;
  background: #1d1d20;
}

.stage-toolbar-right {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.stage-viewport {
  flex: 1;
  min-height: 0;
  position: relative;
  display: flex;
  flex-direction: column;
}

.canvas-stage {
  flex: 1;
  min-height: 0;
  position: relative;
  width: 100%;
  height: 100%;
}

.preview-canvas {
  display: block;
  width: 100%;
  height: 100%;
}

.source-pip {
  position: absolute;
  top: 12px;
  left: 12px;
  max-width: 168px;
  max-height: 120px;
  padding: 4px;
  border-radius: 4px;
  border: 1px solid rgba(255, 255, 255, 0.24);
  background: rgba(16, 16, 18, 0.88);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.45);
  pointer-events: none;
}

.source-pip img {
  display: block;
  max-width: 160px;
  max-height: 112px;
  object-fit: contain;
}

.stage-empty {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 24px;
  text-align: center;
  background: rgba(18, 18, 20, 0.72);
}

.empty-title {
  margin: 0;
  font-size: 15px;
  color: #e4e4e4;
}

.empty-hint {
  margin: 0;
  font-size: 12px;
  color: #9b9b9f;
}

.empty-actions {
  display: flex;
  gap: 8px;
  margin-top: 6px;
}

.drop-overlay {
  position: absolute;
  inset: 10px;
  border: 2px dashed #4ec9b0;
  border-radius: 8px;
  background: rgba(20, 44, 40, 0.76);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  font-weight: 600;
  color: #b7f5e8;
  pointer-events: none;
}

.inspector-stage {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  user-select: text;
}

.inspector-section-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: #9ed9ce;
  margin-bottom: 8px;
}

.limit-tag {
  font-size: 11px;
  color: #9aa0a6;
}

.art-text-pre {
  margin: 0;
  padding: 12px;
  max-height: 260px;
  overflow: auto;
  background: #101113;
  border: 1px solid #2e2e32;
  border-radius: 4px;
  font-size: 12px;
  line-height: 1;
  white-space: pre;
}

.entity-cards {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.entity-card {
  border: 1px solid #2f2f34;
  border-radius: 5px;
  background: #1f1f23;
  overflow: hidden;
}

.entity-card-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 6px 10px;
  background: #25252a;
  font-size: 11px;
  color: #c5c5c9;
}

.entity-index {
  font-weight: 700;
  color: #4ec9b0;
}

.entity-color-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: Consolas, monospace;
}

.color-dot {
  width: 10px;
  height: 10px;
  border-radius: 2px;
  border: 1px solid rgba(255, 255, 255, 0.3);
}

.entity-meta {
  color: #9a9aa0;
  font-family: Consolas, monospace;
}

.entity-len {
  margin-left: auto;
  padding: 1px 6px;
  border-radius: 3px;
  background: #22372c;
  color: #8ee5a4;
  font-family: Consolas, monospace;
}

.entity-len.warn {
  background: #462525;
  color: #ffb3b3;
}

.entity-text-pre {
  margin: 0;
  padding: 8px 10px;
  max-height: 120px;
  overflow: auto;
  font-size: 11px;
  line-height: 1;
  white-space: pre;
  background: #131316;
}

.inspector-empty,
.entity-more-hint {
  font-size: 12px;
  color: #8f8f95;
  text-align: center;
  padding: 10px;
}

.primitive-bar {
  padding: 8px 14px;
  border-top: 1px solid #2c2d31;
  background: #1b1d20;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.primitive-progress-info {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.primitive-progress-text {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  color: #cfd4dc;
}

.sim-val {
  color: #5ef2d6;
}

.primitive-bar-actions {
  display: flex;
  gap: 6px;
}

.progress-track {
  width: 100%;
  height: 5px;
  border-radius: 3px;
  background: #2b2d32;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  background: linear-gradient(90deg, #2e8b57 0%, #4ec9b0 100%);
  transition: width 0.08s linear;
}

.palette-bar {
  padding: 8px 14px;
  border-top: 1px solid #2b2b2e;
  background: #1b1b1e;
}

.palette-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  color: #a6a6ad;
  margin-bottom: 6px;
}

.palette-swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-height: 76px;
  overflow-y: auto;
  padding-bottom: 2px;
}

.swatch-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 7px;
  border: 1px solid #3a3a40;
  border-radius: 4px;
  background: #252529;
  color: #ddd;
  font-size: 11px;
  cursor: pointer;
  flex-shrink: 0;
}

.swatch-pill:hover {
  border-color: #666;
}

.swatch-pill.excluded {
  opacity: 0.42;
  text-decoration: line-through;
  border-style: dashed;
}

.swatch-box {
  width: 12px;
  height: 12px;
  border-radius: 2px;
  border: 1px solid rgba(255, 255, 255, 0.32);
}

.swatch-hex {
  font-family: Consolas, monospace;
}

.swatch-pct {
  color: #93939a;
  font-size: 10px;
}

.warning-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 14px;
  border-top: 1px solid #594420;
  background: #2c2416;
  color: #f3ce85;
  font-size: 12px;
}

.stage-footer {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 14px;
  border-top: 1px solid #2e2e32;
  background: #1e1e21;
}

.stats-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.stat-pill {
  padding: 3px 8px;
  border-radius: 4px;
  background: #26262a;
  border: 1px solid #343439;
  font-size: 11px;
  color: #bdbdc3;
}

.stat-pill strong {
  color: #f0f0f0;
  font-weight: 600;
}

.stat-pill.highlight {
  border-color: #2f5b53;
  background: #1c2e2b;
  color: #98e1d2;
}

.stat-pill.highlight strong {
  color: #5ef2d6;
}

.stat-pill.danger {
  border-color: #6c3333;
  background: #301c1c;
  color: #ffb2b2;
}

.footer-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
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

/* 右侧控制列 */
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
  border: 1px solid #303034;
  border-radius: 6px;
  background: #242427;
  overflow: hidden;
}

.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid #2f2f34;
  background: #28282c;
}

.card-header h3 {
  margin: 0;
  font-size: 13px;
  color: #4ec9b0;
}

.card-body {
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.engine-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.engine-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 7px 9px;
  border: 1px solid #3a3a40;
  border-radius: 5px;
  background: #2a2a2f;
  color: #cccccc;
  text-align: left;
  cursor: pointer;
  transition: all 0.14s ease;
}

.engine-btn:hover {
  border-color: #5a5a64;
  color: #fff;
}

.engine-btn.active {
  border-color: #4caf50;
  background: #204933;
  color: #fff;
}

.engine-btn strong {
  font-size: 12px;
  line-height: 1.25;
}

.engine-btn span {
  font-size: 10px;
  opacity: 0.78;
  line-height: 1.25;
}

.hint-box {
  padding: 7px 9px;
  border-radius: 4px;
  border: 1px solid #2f4b46;
  background: #1b2826;
  color: #9cdbd0;
  font-size: 11px;
  line-height: 1.45;
}

.field-stack {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: #c8c8ce;
}

.field-stack.justify-end {
  justify-content: flex-end;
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

.field-row.align-center {
  align-items: center;
}

.text-area,
.text-input,
.num-input,
.select-input {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid #3e3e44;
  border-radius: 4px;
  background: #313136;
  color: #ececec;
  font-size: 12px;
  padding: 6px 8px;
}

.text-area {
  resize: vertical;
  min-height: 50px;
  font-family: inherit;
}

.text-input.mono {
  font-family: Consolas, 'Courier New', monospace;
}

.num-input.small {
  width: 72px;
  padding: 4px 6px;
}

.text-area:focus,
.text-input:focus,
.num-input:focus,
.select-input:focus {
  outline: none;
  border-color: #4ec9b0;
}

.slider-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: #c8c8ce;
}

.slider-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.val-tag {
  font-family: Consolas, monospace;
  font-size: 11px;
  color: #9ed9ce;
}

.font-load-tag {
  font-size: 10px;
  color: #8f9aa3;
}

input[type='range'] {
  width: 100%;
  accent-color: #4caf50;
  cursor: pointer;
}

.segmented {
  display: inline-flex;
  border: 1px solid #3c3c42;
  border-radius: 4px;
  overflow: hidden;
  background: #202024;
}

.segmented.full {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  width: 100%;
}

.seg-btn {
  padding: 5px 10px;
  border: none;
  background: transparent;
  color: #b8b8be;
  font-size: 12px;
  cursor: pointer;
  transition: background 0.14s, color 0.14s;
}

.segmented.compact .seg-btn {
  padding: 3px 8px;
  font-size: 11px;
}

.seg-btn:hover {
  color: #fff;
}

.seg-btn.active {
  background: #27683b;
  color: #fff;
}

.inline-check {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: #d0d0d5;
  cursor: pointer;
}

.inline-check.compact-check {
  font-size: 11px;
  color: #9ed9ce;
}

.inline-check input[type='checkbox'] {
  accent-color: #4caf50;
  cursor: pointer;
}

.inline-checks-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.inline-checks-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 14px;
}

.inline-num {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  font-size: 12px;
  color: #c8c8ce;
}

.limit-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.quick-pills {
  display: flex;
  gap: 4px;
}

.image-source-bar {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.image-meta-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: #a8b0b8;
  padding: 5px 8px;
  border-radius: 4px;
  background: #1d1d21;
}

.image-meta-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.image-meta-dim {
  flex-shrink: 0;
  font-family: Consolas, monospace;
}

.hint-line {
  font-size: 11px;
  color: #8f939a;
}

.color-pair {
  display: flex;
  align-items: center;
  gap: 6px;
}

.color-input {
  width: 34px;
  height: 28px;
  padding: 2px;
  border: 1px solid #3e3e44;
  border-radius: 4px;
  background: #313136;
  cursor: pointer;
  flex-shrink: 0;
}

.compact-hex {
  min-width: 0;
}

.xy-row {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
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
  color: #4ec9b0;
  font-size: 11px;
  padding: 0;
  cursor: pointer;
}

.link-btn:hover {
  text-decoration: underline;
}

.sub-details {
  border: 1px solid #323238;
  border-radius: 4px;
  background: #1f1f22;
}

.sub-details summary {
  padding: 6px 8px;
  font-size: 11px;
  color: #a8b0b8;
  cursor: pointer;
}

.sub-details-body {
  padding: 8px;
  border-top: 1px solid #2e2e33;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.btn-primary,
.btn-secondary,
.mini-btn {
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
  transition: all 0.15s ease;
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
  background: #2b2b30;
  color: #d4d4da;
  font-size: 11px;
  white-space: nowrap;
}

.mini-btn:hover:not(:disabled) {
  background: #393940;
  color: #fff;
}

.mini-btn.active,
.mini-btn.accent {
  border-color: #3f9c88;
  background: #1f453e;
  color: #b7f5e8;
}

button:disabled {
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
    border-bottom: 1px solid #303033;
  }
}
</style>
