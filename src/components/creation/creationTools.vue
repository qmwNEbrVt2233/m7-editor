<template>
  <div
    v-if="visible"
    class="creation-tools-overlay no-select"
    @mousedown.self="closePanel"
  >
    <div class="creation-tools-shell">
      <section class="creation-tools-modal" role="dialog" aria-modal="true" aria-label="高级创建工具">
        <header class="modal-header">
          <div>
            <h2>高级创建工具</h2>
            <p>Ctrl + ; 开关面板，按下 h 以获取帮助</p>
          </div>
          <button class="icon-btn" type="button" @click="closePanel">关闭</button>
        </header>

        <div class="modal-content">
          <section class="panel-block preview-block" :class="{ 'preview-expanded': previewExpanded }">
            <div class="block-header preview-block-header">
              <div>
                <h3>预备弹幕数据与实时预览</h3>
                <p>支持直接编辑 JSON 或写入规则后即时查看渲染动画</p>
              </div>
              <div class="preview-header-right">
                <div class="toggle-group compact-toggle" role="tablist" aria-label="预览区域布局">
                  <button
                    type="button"
                    class="toggle-btn"
                    :class="{ active: previewPaneLayout === 'split' }"
                    @click="previewPaneLayout = 'split'"
                  >
                    双栏
                  </button>
                  <button
                    type="button"
                    class="toggle-btn"
                    :class="{ active: previewPaneLayout === 'visual' }"
                    @click="previewPaneLayout = 'visual'"
                  >
                    仅画面
                  </button>
                  <button
                    type="button"
                    class="toggle-btn"
                    :class="{ active: previewPaneLayout === 'json' }"
                    @click="previewPaneLayout = 'json'"
                  >
                    仅 JSON
                  </button>
                </div>
                <div class="preview-summary" :class="{ error: previewSummary.hasError }">
                  {{ previewSummary.message }}
                </div>
              </div>
            </div>

            <div class="preview-workspace" :class="`layout-${previewPaneLayout}`">
              <div v-if="previewPaneLayout !== 'json'" class="preview-visual-pane">
                <CreationPreviewCanvas
                  ref="previewCanvasRef"
                  :drafts="parsedPreviewDrafts"
                  :screen-width="store.screenWidth"
                  :screen-height="store.screenHeight"
                  :existing-danmakus="store.danmakus"
                  :expanded="previewExpanded"
                  :active="visible"
                  @toggle-expand="previewExpanded = !previewExpanded"
                />
              </div>

              <div v-if="previewPaneLayout !== 'visual'" class="preview-json-pane">
                <textarea
                  v-model="previewText"
                  class="preview-editor have-scrollbar"
                  data-special-char-target="高级创建工具 · 预备 JSON"
                  spellcheck="false"
                  placeholder="在此编辑待创建的弹幕 JSON"
                />
              </div>
            </div>

            <div class="preview-actions">
              <button class="btn-primary" type="button" @click="handleCreate">
                创建
              </button>
              <button class="btn-secondary" type="button" @click="formatPreview">
                格式化 JSON
              </button>
              <button class="btn-secondary" type="button" @click="resetPreviewToTemplate(true)">
                重置模板
              </button>
              <span class="status-text" :class="previewStatusTone">
                {{ previewStatus }}
              </span>
            </div>
          </section>

          <section class="panel-block tool-block">
            <div class="block-header tool-header">
              <div>
                <h3>工具面板</h3>
                <span class="status-text info">{{ toolStatus }}</span>
              </div>
              
              <div class="tool-header-actions">
                <label class="inline-field expression-toggle">
                  <input
                    v-model="expressionEnabled"
                    type="checkbox"
                  />
                  <span>表达式</span>
                </label>

                <label class="inline-field">
                  <span>数量</span>
                  <input
                    v-model="quantityInput"
                    type="number"
                    min="1"
                    max="10000"
                    step="1"
                    class="small-input"
                    @change="onQuantityChange"
                  />
                </label>

                <div class="toggle-group">
                  <button
                    class="toggle-btn"
                    :class="{ active: writeMode === 'replace' }"
                    type="button"
                    @click="writeMode = 'replace'"
                  >
                    替换
                  </button>
                  <button
                    class="toggle-btn"
                    :class="{ active: writeMode === 'append' }"
                    type="button"
                    @click="writeMode = 'append'"
                  >
                    添加
                  </button>
                </div>

                <button class="btn-secondary" type="button" @click="handleToolReset">
                  重置
                </button>

                <button class="btn-primary" type="button" :disabled="isToolWriting" @click="handleToolWrite">
                  {{ isToolWriting ? '写入中...' : '写入' }}
                </button>
              </div>
            </div>

            <div class="tool-grid have-scrollbar">
              <section
                v-for="section in toolSections"
                :key="section.title"
                class="tool-section"
              >
                <h4>{{ section.title }}</h4>

                <article
                  v-for="field in section.fields"
                  :key="field.path"
                  class="field-card"
                >
                  <div class="field-card-header">
                    <div>
                      <div class="field-title">{{ field.label }}</div>
                      <div class="field-path">{{ field.path }}</div>
                    </div>

                    <div
                      v-if="field.kind === 'numeric' || field.kind === 'color'"
                      class="mode-switch"
                    >
                      <button
                        class="mode-btn"
                        :class="{ active: getFieldMode(field.path) === 'cycle' }"
                        type="button"
                        @click="setFieldMode(field.path, 'cycle')"
                      >
                        循环
                      </button>
                      <button
                        class="mode-btn"
                        :class="{ active: getFieldMode(field.path) === 'range' }"
                        type="button"
                        @click="setFieldMode(field.path, 'range')"
                      >
                        范围
                      </button>
                      <button
                        class="mode-btn"
                        :class="{ active: getFieldMode(field.path) === 'relative' }"
                        type="button"
                        @click="setFieldMode(field.path, 'relative')"
                      >
                        相对
                      </button>
                    </div>
                    <div
                      v-else
                      class="mode-switch"
                    >
                      <button
                        class="mode-btn"
                        :class="{ active: getFieldMode(field.path) === 'assign' }"
                        type="button"
                        @click="setFieldMode(field.path, 'assign')"
                      >
                        赋值
                      </button>
                      <button
                        class="mode-btn"
                        :class="{ active: getFieldMode(field.path) === 'cycle' }"
                        type="button"
                        @click="setFieldMode(field.path, 'cycle')"
                      >
                        循环
                      </button>
                    </div>
                  </div>

                  <div v-if="field.kind === 'numeric'" class="field-card-body">
                    <label v-if="numericRules[field.path].mode === 'cycle'" class="stack-field">
                      <span>循环列表</span>
                      <textarea
                        v-model="numericRules[field.path].cycleList"
                        rows="4"
                        placeholder="使用 ; + 换行 分隔，最后一个值也可用 ; 结尾"
                      />
                    </label>

                    <div v-else class="input-grid two-column">
                      <label class="stack-field">
                        <span>起始</span>
                        <input
                          v-model="numericRules[field.path].start"
                          type="text"
                          :placeholder="field.startPlaceholder"
                        />
                      </label>

                      <label class="stack-field">
                        <span>{{ numericRules[field.path].mode === 'range' ? '结束' : '每次偏移值' }}</span>
                        <input
                          v-model="numericRules[field.path][numericRules[field.path].mode === 'range' ? 'end' : 'step']"
                          type="text"
                          :placeholder="numericRules[field.path].mode === 'range' ? field.endPlaceholder : field.stepPlaceholder"
                        />
                      </label>
                    </div>

                    <template v-if="expressionEnabled && numericRules[field.path].mode === 'range'">
                      <div class="input-grid expression-grid">
                        <label class="stack-field">
                          <span>表达式预设</span>
                          <select
                            class="menu-select"
                            :value="numericRules[field.path].expressionPreset"
                            @change="onExpressionPresetChange(field.path, $event)"
                          >
                            <option
                              v-for="preset in rangeExpressionPresets"
                              :key="preset.key"
                              :value="preset.key"
                            >
                              {{ preset.label }}
                            </option>
                            <option value="custom">自定义</option>
                          </select>
                        </label>

                        <label class="stack-field expression-field">
                          <span>表达式</span>
                          <input
                            v-model="numericRules[field.path].expression"
                            type="text"
                            placeholder="S + (E - S) * t"
                            @input="handleExpressionInput(field.path)"
                          />
                        </label>
                      </div>
                    </template>
                  </div>

                  <div v-else-if="field.kind === 'color'" class="field-card-body">
                    <!-- 实时颜色序列预览条 -->
                    <div class="color-preview-wrap">
                      <div
                        v-if="colorPreview.error"
                        class="color-preview-msg error"
                      >
                        ⚠ {{ colorPreview.error }}
                      </div>
                      <div
                        v-else-if="colorPreview.hasFieldDependency"
                        class="color-preview-msg info"
                      >
                        含字段引用（{{ colorPreview.slotCount }} 项规则，点击「写入」时按实际字段求值）
                      </div>
                      <div
                        v-else-if="colorPreview.colors.length > 0"
                        class="color-swatch-strip"
                        :title="`预览 ${colorPreview.colors.length} 个采样色（共生成 ${previewQuantityValue} 条）`"
                      >
                        <span
                          v-for="(hex, idx) in colorPreview.colors"
                          :key="`cs-${idx}`"
                          class="color-swatch-cell"
                          :style="{ backgroundColor: hex }"
                          :title="`#${idx + 1}: ${hex}`"
                        />
                      </div>
                      <div v-else class="color-preview-msg muted">
                        {{ colorRule.mode === 'cycle' ? '输入颜色或点选下方调色板/快捷语法即可实时预览' : '暂无颜色预览' }}
                      </div>
                    </div>

                    <template v-if="colorRule.mode === 'cycle'">
                      <!-- 快捷取色插入与列表操作 -->
                      <div class="color-cycle-toolbar">
                        <div class="color-quick-add">
                          <input
                            v-model="quickCycleColor"
                            type="color"
                            class="color-picker compact-picker"
                            title="选择颜色"
                          />
                          <button
                            type="button"
                            class="color-chip-btn accent"
                            @click="appendColorToCycleList(quickCycleColor.toUpperCase())"
                          >
                            + 插入色值
                          </button>
                        </div>
                        <div class="color-toolbar-right">
                          <button
                            type="button"
                            class="color-chip-btn"
                            title="反转颜色循环列表顺序"
                            @click="reverseColorCycleList"
                          >
                            ⇄ 反转
                          </button>
                          <button
                            type="button"
                            class="color-chip-btn"
                            :class="{ active: showColorSyntaxHelp }"
                            @click="showColorSyntaxHelp = !showColorSyntaxHelp"
                          >
                            语法速查
                          </button>
                          <button
                            type="button"
                            class="color-chip-btn"
                            :disabled="!colorRule.cycleList.trim()"
                            @click="colorRule.cycleList = ''"
                          >
                            清空
                          </button>
                        </div>
                      </div>

                      <!-- 常用单色快捷点选 -->
                      <div class="quick-swatch-dots">
                        <button
                          v-for="sw in QUICK_COLOR_SWATCHES"
                          :key="sw"
                          type="button"
                          class="swatch-dot"
                          :style="{ backgroundColor: sw }"
                          :title="`点击追加 ${sw}`"
                          @click="appendColorToCycleList(sw)"
                        />
                      </div>

                      <!-- 预设调色板与快捷语法芯片 -->
                      <div class="color-snippet-row">
                        <span class="snippet-label">色板:</span>
                        <button
                          v-for="pal in QUICK_PALETTE_CHIPS"
                          :key="pal.key"
                          type="button"
                          class="color-chip-btn"
                          :title="`填充 palette(${pal.key}, n)`"
                          @click="setColorCycleSnippet(`palette(${pal.key}, n)`)"
                        >
                          {{ pal.label }}
                        </button>
                      </div>

                      <div class="color-snippet-row">
                        <span class="snippet-label">语法:</span>
                        <button
                          v-for="snip in COLOR_SYNTAX_SNIPPETS"
                          :key="snip.label"
                          type="button"
                          class="color-chip-btn"
                          :title="snip.title"
                          @click="appendColorToCycleList(snip.code)"
                        >
                          {{ snip.label }}
                        </button>
                      </div>

                      <div v-if="showColorSyntaxHelp" class="color-syntax-help">
                        <div><code>#FF4D6D; #38BDF8</code> 或换行分隔，支持 <code>// 注释</code> 与常用色名（如 <code>red</code>、<code>cyan</code>）</div>
                        <div><code>#FF4D6D * 3</code> — 重复该色 3 次（亦支持 <code>x 3</code>）</div>
                        <div><code>#FF4D6D -&gt; #FFD166 -&gt; #06D6A0 : 12 lab</code> — 多色渐变展开（省略 <code>:数量</code> 或写 <code>:n</code> 自动适配生成数量；支持 <code>lab/rgb/hsl/hsl-long</code>）</div>
                        <div><code>#FF4D6D &lt;-&gt; #38BDF8 : n</code> — 往返镜像渐变；<code>pingpong(...)</code> / <code>reverse(...)</code></div>
                        <div><code>hsl(t * 360, 85, 60)</code> / <code>hsv(...)</code> / <code>rgb(...)</code> / <code>lab(...)</code> — 表达式动态色（支持 <code>i, n, t, sin, seededRandom</code> 与字段引用）</div>
                        <div><code>rainbow(n, 85, 60)</code> / <code>palette(cyber, n)</code> / <code>mix(#F00, #0FF, t)</code> / <code>shift(#FF4D6D, i * 25)</code> / <code>rand(#F00 -&gt; #00F)</code> / <code>#FF4D6D + #FFF@0.3</code></div>
                      </div>

                      <label class="stack-field">
                        <span>颜色循环列表（支持换行或 ; 分隔及高级语法）</span>
                        <textarea
                          v-model="colorRule.cycleList"
                          class="color-cycle-textarea"
                          rows="4"
                          placeholder="示例：&#10;#FF4D6D -> #38BDF8 : n&#10;或 hsl(t * 360, 85, 60)&#10;或 #FF4D6D * 3; #FFD166"
                        />
                      </label>
                    </template>

                    <template v-else>
                      <div class="input-grid two-column">
                        <label class="stack-field">
                          <span>起始颜色</span>
                          <div class="color-input-row">
                            <input
                              v-model="colorRule.start"
                              type="color"
                              class="color-picker"
                              @input="syncColorInput('start')"
                            />
                            <input
                              v-model="colorRule.startText"
                              type="text"
                              class="color-hex-input"
                              placeholder="#FFFFFF"
                              @change="normalizeColorInput('start')"
                            />
                          </div>
                        </label>

                        <label class="stack-field">
                          <span>{{ colorRule.mode === 'range' ? '目标颜色' : '叠加颜色' }}</span>
                          <div class="color-input-row">
                            <input
                              v-model="colorRule.target"
                              type="color"
                              class="color-picker"
                              @input="syncColorInput('target')"
                            />
                            <input
                              v-model="colorRule.targetText"
                              type="text"
                              class="color-hex-input"
                              placeholder="#FFAA00"
                              @change="normalizeColorInput('target')"
                            />
                          </div>
                        </label>
                      </div>

                      <div class="color-range-controls">
                        <div class="color-space-seg">
                          <button
                            type="button"
                            class="color-chip-btn"
                            :class="{ active: (colorRule.colorSpace || 'rgb') === 'rgb' }"
                            title="RGB 线性 Alpha 混合（默认兼容）"
                            @click="colorRule.colorSpace = 'rgb'"
                          >
                            RGB
                          </button>
                          <button
                            type="button"
                            class="color-chip-btn"
                            :class="{ active: colorRule.colorSpace === 'lab' }"
                            title="CIE Lab 感知均匀渐变（更自然平滑）"
                            @click="colorRule.colorSpace = 'lab'"
                          >
                            CIE Lab
                          </button>
                          <button
                            type="button"
                            class="color-chip-btn"
                            :class="{ active: colorRule.colorSpace === 'hsl' }"
                            title="HSL 色相环渐变（彩度更鲜艳）"
                            @click="colorRule.colorSpace = 'hsl'"
                          >
                            HSL
                          </button>
                        </div>

                        <button
                          type="button"
                          class="color-chip-btn"
                          title="交换起始颜色与目标颜色"
                          @click="swapColorEndpoints"
                        >
                          ⇄ 交换
                        </button>
                      </div>

                      <div class="quick-swatch-dots">
                        <button
                          v-for="sw in QUICK_COLOR_SWATCHES"
                          :key="`r-${sw}`"
                          type="button"
                          class="swatch-dot"
                          :style="{ backgroundColor: sw }"
                          :title="`左键设为起始色 ${sw} · 右键设为目标色`"
                          @click="applyQuickRangeColor('start', sw)"
                          @contextmenu.prevent="applyQuickRangeColor('target', sw)"
                        />
                      </div>

                      <label v-if="colorRule.mode === 'relative'" class="stack-field">
                        <span>Alpha 混合每次偏移值（0 ~ 1）</span>
                        <div class="alpha-slider-row">
                          <input
                            :value="Number(colorRule.alpha) || 0"
                            type="range"
                            min="0"
                            max="1"
                            step="0.02"
                            class="alpha-range"
                            @input="colorRule.alpha = ($event.target as HTMLInputElement).value"
                          />
                          <input
                            v-model="colorRule.alpha"
                            type="text"
                            class="alpha-num-input"
                            placeholder="0.1"
                            @change="normalizeColorAlphaInput"
                          />
                        </div>
                      </label>
                    </template>
                  </div>

                  <div v-else-if="field.kind === 'text'" class="field-card-body">
                    <div v-if="directRules.text.mode === 'assign'" class="stack-field">
                      <div class="field-label-row">
                        <span>文本内容</span>
                        <button
                          type="button"
                          class="special-char-inline-btn"
                          :class="{ active: store.showSpecialCharPicker }"
                          title="打开特殊字符面板 (Ctrl + /)"
                          @mousedown.prevent
                          @click="openSpecialCharPickerForCreationText('assign')"
                        >
                          Ω 特殊字符
                        </button>
                      </div>
                      <textarea
                        :ref="(el) => setCreationTextRef('assign', el)"
                        v-model="directRules.text.value"
                        data-special-char-target="高级创建工具 · 文本内容"
                        rows="3"
                        placeholder="输入固定文本，或使用 `${}` 格式"
                      />
                    </div>
                    <div v-else class="stack-field">
                      <div class="field-label-row">
                        <span>文本循环列表</span>
                        <button
                          type="button"
                          class="special-char-inline-btn"
                          :class="{ active: store.showSpecialCharPicker }"
                          title="打开特殊字符面板 (Ctrl + /)"
                          @mousedown.prevent
                          @click="openSpecialCharPickerForCreationText('cycle')"
                        >
                          Ω 特殊字符
                        </button>
                      </div>
                      <textarea
                        :ref="(el) => setCreationTextRef('cycle', el)"
                        v-model="directRules.text.cycleList"
                        data-special-char-target="高级创建工具 · 文本循环列表"
                        rows="5"
                        placeholder="使用 ; + 换行 分隔，支持 `${}` 格式"
                      />
                    </div>
                  </div>

                  <div v-else-if="field.kind === 'font'" class="field-card-body">
                    <div v-if="directRules.font.mode === 'assign'" class="stack-field">
                      <span>字体名称</span>
                      <div ref="fontPickerRef" class="font-picker">
                        <button
                          type="button"
                          class="font-trigger"
                          :class="{ 'font-trigger-open': isFontDropdownOpen }"
                          :aria-expanded="isFontDropdownOpen"
                          @click="toggleFontDropdown"
                        >
                          <span class="font-trigger-label">{{ selectedFontLabel }}</span>
                          <span class="font-trigger-arrow">
                            <svg v-if="!isFontDropdownOpen" viewBox="0 0 272.59 177.2" aria-hidden="true">
                              <path d="M134.46,133.04L31.8,17.79s-9.12-2.85-13.67,1.44c-4.55,4.29-1.81,14.49-1.81,14.49l104.44,119.59s8.6,8.39,13.13,8.39c4.53,0,12.14-9.14,12.14-9.14l110.56-122.42s2.31-9.77-3.09-13.5c-4.85-3.34-13.88,1.7-13.88,1.7l-105.17,114.7Z" />
                            </svg>
                            <svg v-else viewBox="0 0 272.59 177.2" aria-hidden="true">
                              <path d="M134.46,44.15L31.8,159.41s-9.12,2.85-13.67-1.44c-4.55-4.29-1.81-14.49-1.81-14.49L120.76,23.89s8.6-8.39,13.13-8.39c4.53,0,12.14,9.14,12.14,9.14l110.56,122.42s2.31,9.77-3.09,13.5c-4.85,3.34-13.88,1.7-13.88,1.7l-105.17-114.7Z" />
                            </svg>
                          </span>
                        </button>

                        <div v-show="isFontDropdownOpen" class="font-dropdown">
                          <input
                            v-model="fontSearchQuery"
                            type="text"
                            class="font-search-input"
                            placeholder="搜索字体..."
                            aria-label="搜索字体"
                            @click.stop
                          />

                          <div v-if="filteredBuiltInFontOptions.length > 0" class="font-section">
                            <div class="font-section-title">常用字体</div>
                            <button
                              v-for="option in filteredBuiltInFontOptions"
                              :key="option.value"
                              type="button"
                              class="font-option"
                              :class="{ 'font-option-selected': isSelectedFont(option.value) }"
                              :style="{ 'font-family': option.value}"
                              @click="selectFontOption(option.value)"
                            >
                              {{ option.label }}
                            </button>
                          </div>

                          <div class="font-section">
                            <div class="font-section-title">本地字体</div>
                            <div v-if="isLoadingLocalFonts" class="font-status">正在读取本地字体...</div>
                            <div v-else-if="!localFontsSupported" class="font-status">当前环境不支持本地字体访问</div>
                            <div v-else-if="localFontsPermissionDenied" class="font-status">未授予本地字体访问权限</div>
                            <div v-else-if="filteredLocalFontOptions.length === 0" class="font-status">
                              {{ fontSearchQuery.trim() ? '未找到匹配的本地字体' : '未发现可用的本地字体' }}
                            </div>
                            <div
                              v-else
                              ref="localFontListRef"
                              class="font-virtual-list have-scrollbar"
                              @scroll="onLocalFontListScroll"
                            >
                              <div class="font-virtual-spacer" :style="{ height: `${localFontListTotalHeight}px` }">
                                <div
                                  class="font-virtual-content"
                                  :style="{ transform: `translateY(${localFontListOffset}px)` }"
                                >
                                  <button
                                    v-for="option in visibleLocalFontOptions"
                                    :key="option.value"
                                    type="button"
                                    class="font-option"
                                    :class="{ 'font-option-selected': isSelectedFont(option.value) }"
                                    :style="{ 'font-family': option.value}"
                                    @click="selectFontOption(option.value)"
                                  >
                                    {{ option.label }}
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                    <label v-else class="stack-field">
                      <span>字体循环列表</span>
                      <textarea
                        v-model="directRules.font.cycleList"
                        rows="4"
                        placeholder="使用 ; + 换行 分隔"
                      />
                    </label>
                  </div>

                  <div v-else-if="field.kind === 'stroke'" class="field-card-body">
                    <label v-if="directRules.stroke.mode === 'assign'" class="checkbox-field">
                      <input v-model="directRules.stroke.value" type="checkbox" />
                      <span>启用描边</span>
                    </label>
                    <label v-else class="stack-field">
                      <span>描边循环列表</span>
                      <textarea
                        v-model="directRules.stroke.cycleList"
                        rows="4"
                        placeholder="支持 true / false / 1 / 0，使用 ; + 换行 分隔"
                      />
                    </label>
                  </div>

                  <div v-else-if="field.kind === 'easing'" class="field-card-body">
                    <label v-if="directRules.easing.mode === 'assign'" class="stack-field">
                      <span>缓动类型</span>
                      <select v-model="directRules.easing.value">
                        <option value="speedup">speedup</option>
                        <option value="speeddown">speeddown</option>
                      </select>
                    </label>
                    <label v-else class="stack-field">
                      <span>缓动循环列表</span>
                      <textarea
                        v-model="directRules.easing.cycleList"
                        rows="4"
                        placeholder="支持 speedup / speeddown，使用 ; + 换行 分隔"
                      />
                    </label>
                  </div>
                </article>
              </section>
            </div>
          </section>
        </div>
      </section>

      <PresetManager
        :active-preset-name="activePresetName"
        :is-dirty="isActivePresetDirty"
        :get-panel-state="buildPanelState"
        @apply-preset="handleApplyPreset"
        @revert-preset="handleRevertPreset"
        @active-preset-change="handleActivePresetChange"
        @sync-active-state="handleSyncActiveState"
        @status="handlePresetStatus"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { useEditorStore, parsePastedDanmakusText } from '@/store/editor'
import { useHelpStore } from '@/store/help'
import type {
  ColorFieldPath,
  DanmakuDraft,
  DirectRuleMode,
  DirectFieldPath,
  NumericFieldPath,
  RuleMode,
  ToolWriteRequest,
  WriteMode
} from '@/utils/creation/danmakuGenerator'
import {
  RANGE_EXPRESSION_PRESETS as RANGE_EXPRESSION_PRESETS_VALUE,
  createDefaultColorRule,
  createDefaultDirectRules,
  createDefaultNumericRules,
  normalizeGeneratedDraft,
  parsePreviewDanmakus,
  previewColorRuleSeries,
  writeGeneratedDanmakusToPreview
} from '@/utils/creation/danmakuGenerator'
import { normalizeColor } from '@/utils/common/validation'
import CreationPreviewCanvas from './CreationPreviewCanvas.vue'
import PresetManager from './PresetManager.vue'
import { isTauriRuntime } from '@/platform/tauriBackend'
import {
  areCreationPanelStatesEqual,
  sanitizeCreationPanelState,
  type CreationToolPanelState,
  type CreationToolPresetRecord
} from '@/utils/creation/toolPresets'
import { useNoticeStore } from '@/store/notice.ts'
import { registerSpecialCharTarget } from '@/utils/specialChars/specialCharTarget'

type FieldPath = NumericFieldPath | ColorFieldPath | DirectFieldPath
type ColorInputTarget = 'start' | 'target'
type FieldMode = RuleMode | DirectRuleMode
type FontOption = {
  value: string
  label: string
}

type LocalFontData = {
  family: string
}

type QueryLocalFontsFn = () => Promise<LocalFontData[]>

const LOCAL_FONT_ITEM_HEIGHT = 32
const LOCAL_FONT_LIST_HEIGHT = 224
const LOCAL_FONT_OVERSCAN = 6
const MAX_CREATION_QUANTITY = 10000

type NumericFieldConfig = {
  path: NumericFieldPath
  label: string
  kind: 'numeric'
  startPlaceholder: string
  endPlaceholder: string
  stepPlaceholder: string
}

type ColorFieldConfig = {
  path: ColorFieldPath
  label: string
  kind: 'color'
}

type DirectFieldConfig = {
  path: DirectFieldPath
  label: string
  kind: 'text' | 'font' | 'stroke' | 'easing'
}

type ToolFieldConfig = NumericFieldConfig | ColorFieldConfig | DirectFieldConfig

type ToolSection = {
  title: string
  fields: ToolFieldConfig[]
}

const props = defineProps<{
  visible: boolean
}>()

const emit = defineEmits<{
  (e: 'update:visible', value: boolean): void
  (e: 'tool-write', value: ToolWriteRequest): void
  (e: 'created', value: { count: number; ids: string[] }): void
}>()

const store = useEditorStore()
const notice = useNoticeStore()
const help = useHelpStore()

function toFullHexColor(value: string): string {
  const normalized = normalizeColor(value)
  if (!normalized) return '#FFFFFF'
  const shortMatch = normalized.match(/^#([0-9A-F]{3})$/)
  if (shortMatch) {
    const [r, g, b] = shortMatch[1]
    return `#${r}${r}${g}${g}${b}${b}`
  }
  return normalized
}

const previewText = ref('')
const debouncedPreviewText = ref('')
let previewSummaryTimer: ReturnType<typeof setTimeout> | null = null
const previewPaneLayout = ref<'split' | 'visual' | 'json'>('split')
const previewExpanded = ref(false)
const previewCanvasRef = ref<InstanceType<typeof CreationPreviewCanvas> | null>(null)
const quickCycleColor = ref('#FF4D6D')
const showColorSyntaxHelp = ref(false)

const QUICK_COLOR_SWATCHES = [
  '#FFFFFF',
  '#FF4D6D',
  '#FF9F1C',
  '#FFD166',
  '#4CAF50',
  '#06D6A0',
  '#38BDF8',
  '#7C5CFF',
  '#F15BB5',
  '#000000',
] as const

const QUICK_PALETTE_CHIPS = [
  { key: 'rainbow', label: '彩虹' },
  { key: 'cyber', label: '赛博' },
  { key: 'sunset', label: '日落' },
  { key: 'aurora', label: '极光' },
  { key: 'sakura', label: '樱花' },
  { key: 'ocean', label: '海洋' },
  { key: 'fire', label: '火焰' },
] as const

const COLOR_SYNTAX_SNIPPETS = [
  { label: '渐变 ->', code: '#FF4D6D -> #38BDF8 : n', title: '插入自动适配数量的双色 Lab 渐变' },
  { label: '往返 <->', code: '#FF4D6D <-> #38BDF8 : n', title: '插入往返镜像渐变' },
  { label: '重复 *3', code: '#FF4D6D * 3', title: '插入颜色重复语法' },
  { label: 'hsl(...)', code: 'hsl(t * 360, 85, 60)', title: '插入按进度 t 变化的 HSL 色相环表达式' },
  { label: 'rainbow', code: 'rainbow(n, 85, 60)', title: '插入全彩虹序列' },
  { label: 'shift', code: 'shift(#FF4D6D, i * 24)', title: '插入基于基准色的色相递进偏移' },
  { label: 'mix', code: 'mix(#FF4D6D, #38BDF8, t, lab)', title: '插入动态双色混合表达式' },
  { label: '随机', code: 'rand(#FF4D6D -> #38BDF8)', title: '插入渐变区间内随机采样' },
] as const

const previewStatus = ref('预览框中的 JSON 可直接编辑并实时查看画面')
const previewStatusTone = ref<'info' | 'success' | 'error'>('info')
const toolStatus = ref('')
const isToolWriting = ref(false)
const quantityInput = ref('10')
const expressionEnabled = ref(false)
const writeMode = ref<WriteMode>('replace')
const autoOperationMode = ref<'default' | 'auto'>('default')
const rangeExpressionPresets = RANGE_EXPRESSION_PRESETS_VALUE
const activePresetName = ref<string | null>(null)

const numericRules = ref(createDefaultNumericRules(store.currentTime))
const colorRule = ref(createDefaultColorRule())
const directRules = ref(createDefaultDirectRules())

const activePreset = computed(() => {
  if (!activePresetName.value) return null
  return store.creationToolPresets.find((item) => item.name === activePresetName.value) ?? null
})

const isActivePresetDirty = computed(() => {
  if (!activePreset.value) return false
  return !areCreationPanelStatesEqual(buildPanelState(), activePreset.value.state)
})
const builtInFontOptions: FontOption[] = [
  { value: 'SimHei', label: '黑体' },
  { value: 'Microsoft YaHei', label: '微软雅黑' },
  { value: 'SimSun', label: '宋体' },
  { value: 'NSimSun', label: '新宋体' },
  { value: 'FangSong', label: '仿宋' }
]
const fontPickerRef = ref<HTMLElement[]>([])
const localFontListRef = ref<HTMLElement | null>(null)
const localFontOptions = ref<FontOption[]>([])
const localFontKeySet = ref<Set<string>>(new Set())
const localFontsLoaded = ref(false)
const localFontsSupported = ref(true)
const localFontsPermissionDenied = ref(false)
const isLoadingLocalFonts = ref(false)
const isFontDropdownOpen = ref(false)
const localFontListScrollTop = ref(0)
const fontSearchQuery = ref('')

const toolSections: ToolSection[] = [
  {
    title: '基础信息',
    fields: [
      createNumericField('layer', '所属层', '0', '10', '+1'),
      createNumericField('startTime', '开始时间', '0', '0', '+100')
    ]
  },
  {
    title: '起点坐标',
    fields: [
      createNumericField('transform.start.x', '起点 X', '0', '0', '+10'),
      createNumericField('transform.start.y', '起点 Y', '0', '0', '+10')
    ]
  },
  {
    title: '终点坐标',
    fields: [
      createNumericField('transform.end.x', '终点 X', '0', '0', '+10'),
      createNumericField('transform.end.y', '终点 Y', '0', '0', '+10')
    ]
  },
  {
    title: '内容',
    fields: [
      { path: 'content.text', label: '文本', kind: 'text' },
      { path: 'content.font', label: '字体', kind: 'font' },
      createNumericField('content.size', '字号', '60', '60', '+2'),
      { path: 'content.color', label: '颜色', kind: 'color' },
      { path: 'content.stroke', label: '描边', kind: 'stroke' }
    ]
  },
  {
    title: '旋转与透明度',
    fields: [
      createNumericField('transform.zRotate', 'Z 轴旋转', '0', '360', '+15'),
      createNumericField('transform.yRotate', 'Y 轴旋转', '0', '360', '+15'),
      createNumericField('opacity.from', '起始透明度', '1', '1', '-0.1'),
      createNumericField('opacity.to', '结束透明度', '1', '1', '-0.1')
    ]
  },
  {
    title: '动画',
    fields: [
      createNumericField('animation.duration', '生存时间', '1000', '1000', '+100'),
      createNumericField('animation.moveDuration', '运动时间', '500', '500', '+100'),
      createNumericField('animation.delay', '延迟', '0', '0', '+50'),
      { path: 'animation.easing', label: '缓动', kind: 'easing' }
    ]
  }
]

function syncPreviewSummaryNow(nextText = previewText.value) {
  if (previewSummaryTimer) {
    clearTimeout(previewSummaryTimer)
    previewSummaryTimer = null
  }
  debouncedPreviewText.value = nextText
}

watch(previewText, (nextText) => {
  if (nextText === debouncedPreviewText.value) {
    return
  }
  if (previewSummaryTimer) {
    clearTimeout(previewSummaryTimer)
  }
  previewSummaryTimer = setTimeout(() => {
    debouncedPreviewText.value = nextText
    previewSummaryTimer = null
  }, 150)
})

const parsedPreviewResult = computed<{ drafts: DanmakuDraft[]; error: string | null }>(() => {
  try {
    return {
      drafts: parsePreviewDanmakus(debouncedPreviewText.value),
      error: null
    }
  } catch (error) {
    return {
      drafts: [],
      error: error instanceof Error ? error.message : '预览 JSON 解析失败'
    }
  }
})

const parsedPreviewDrafts = computed<DanmakuDraft[]>(() => parsedPreviewResult.value.drafts)

const previewQuantityValue = computed(() => {
  const parsed = Number(quantityInput.value)
  return Number.isFinite(parsed) && parsed >= 1 ? Math.min(MAX_CREATION_QUANTITY, Math.round(parsed)) : 10
})

const colorPreview = computed(() =>
  previewColorRuleSeries(colorRule.value, previewQuantityValue.value, {
    width: store.screenWidth,
    height: store.screenHeight
  })
)

const previewSummary = computed(() => {
  if (parsedPreviewResult.value.error) {
    return {
      hasError: true,
      message: parsedPreviewResult.value.error
    }
  }
  const drafts = parsedPreviewResult.value.drafts
  if (drafts.length === 0) {
    return {
      hasError: true,
      message: '预览框中没有可创建的弹幕数据'
    }
  }
  const invalidDurationCount = drafts.filter((draft) => {
    const duration = Number(draft.animation?.duration)
    return !Number.isFinite(duration) || duration <= 0
  }).length
  if (invalidDurationCount > 0) {
    return {
      hasError: true,
      message: `已解析 ${drafts.length} 条，其中 ${invalidDurationCount} 条生存时间无效（须 > 0）`
    }
  }
  return {
    hasError: false,
    message: `当前可解析 ${drafts.length} 条弹幕`
  }
})

watch(
  () => props.visible,
  (visible) => {
    if (visible) {
      void store.loadCreationToolPresets().catch((error) => {
        toolStatus.value = error instanceof Error ? error.message : '加载预设失败'
      })
      if (!previewText.value.trim()) {
        void resetPreviewToTemplate()
      } else {
        syncPreviewSummaryNow()
      }
    } else {
      closeFontDropdown()
    }
  },
  { immediate: true }
)

onMounted(() => {
  document.addEventListener('keydown', handleCreationToolsShortcut)
  document.addEventListener('pointerdown', onFontDropdownPointerDown)
  document.addEventListener('keydown', onFontDropdownKeydown, { capture: true })
})

onBeforeUnmount(() => {
  if (previewSummaryTimer) {
    clearTimeout(previewSummaryTimer)
    previewSummaryTimer = null
  }
  document.removeEventListener('keydown', handleCreationToolsShortcut)
  document.removeEventListener('pointerdown', onFontDropdownPointerDown)
  document.removeEventListener('keydown', onFontDropdownKeydown, { capture: true })
})

function isTextEditingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }

  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable
  )
}

async function handlePasteOverwrite(overwriteType: 'start' | 'end') {
  const label = overwriteType === 'start' ? '起始值' : '结束值'
  const confirmed = await notice.confirm(`确定要从剪贴板读取弹幕数据并覆盖当前面板的${label}吗？`)
  if (!confirmed) {
    return
  }

  try {
    const clipboardText = await store._readFromClipboard()
    const danmakus = parsePastedDanmakusText(clipboardText)

    if (danmakus.length !== 1) {
      notice.alert('仅支持一组弹幕数据，请确保剪贴板中只包含一条弹幕对象', 'warn', '警告')
      return
    }

    const item = danmakus[0]
    const mapping: Record<NumericFieldPath, number> = {
      layer: item.layer,
      startTime: item.startTime,
      'content.size': item.content?.size,
      'transform.start.x': item.transform?.start?.x,
      'transform.start.y': item.transform?.start?.y,
      'transform.end.x': item.transform?.end?.x,
      'transform.end.y': item.transform?.end?.y,
      'transform.zRotate': item.transform?.zRotate,
      'transform.yRotate': item.transform?.yRotate,
      'opacity.from': item.opacity?.from,
      'opacity.to': item.opacity?.to,
      'animation.duration': item.animation?.duration,
      'animation.moveDuration': item.animation?.moveDuration,
      'animation.delay': item.animation?.delay
    }

    const rawColor = item.content?.color
    const normalizedColor = normalizeColor(String(rawColor ?? ''))
    if (!normalizedColor) {
      throw new Error('剪贴板弹幕数据缺少或无效的 content.color 字段')
    }
    const fullHexColor = toFullHexColor(normalizedColor)

    for (const path of Object.keys(numericRules.value) as NumericFieldPath[]) {
      const value = mapping[path]
      if (typeof value !== 'number' || Number.isNaN(value) || !Number.isFinite(value)) {
        throw new Error(`剪贴板弹幕数据缺少或无效的字段: ${path}`)
      }

      if (overwriteType === 'start') {
        numericRules.value[path].start = String(value)
      } else {
        numericRules.value[path].end = String(value)
      }
    }

    if (overwriteType === 'start') {
      colorRule.value.start = fullHexColor
      colorRule.value.startText = fullHexColor
    } else {
      colorRule.value.target = fullHexColor
      colorRule.value.targetText = fullHexColor
    }

    toolStatus.value = `已根据剪贴板弹幕覆盖${label}`
  } catch (error) {
    const message = error instanceof Error ? error.message : '从剪贴板读取弹幕数据失败'
    toolStatus.value = message
    previewStatus.value = message
    previewStatusTone.value = 'error'
  }
}

function swapStartEndValues() {
  for (const path of Object.keys(numericRules.value) as NumericFieldPath[]) {
    const rule = numericRules.value[path]
    const temp = rule.start
    rule.start = rule.end
    rule.end = temp
  }

  const tempColor = colorRule.value.start
  const tempColorText = colorRule.value.startText
  colorRule.value.start = colorRule.value.target
  colorRule.value.startText = colorRule.value.targetText
  colorRule.value.target = tempColor
  colorRule.value.targetText = tempColorText

  toolStatus.value = '已交换所有字段的起始值与结束值'
}

function toggleAutoOperationMode() {
  autoOperationMode.value = autoOperationMode.value === 'default' ? 'auto' : 'default'
}

async function handleClearPresets() {
  if (store.creationToolPresets.length === 0) {
    toolStatus.value = '当前没有可清空的预设'
    return
  }

  const confirmText = isTauriRuntime()
    ? '确定要清空所有规则预设吗？本地预设文件将被移入系统回收站'
    : '确定要清空创建工具预设吗？这将丢失所有未导出的预设'
  const confirmed = await notice.confirm(confirmText)
  if (!confirmed) {
    return
  }

  try {
    await store.clearCreationToolPresets()
    activePresetName.value = null
    toolStatus.value = '已清空高级创建工具预设'
    notice.log('已清空高级创建工具预设', 'success')
  } catch (error) {
    const message = error instanceof Error ? error.message : '清空预设失败'
    toolStatus.value = message
    notice.alert(message, 'error', '清空预设失败', error)
  }
}

function toggleWriteMode() {
  writeMode.value = writeMode.value === 'replace' ? 'append' : 'replace'
  toolStatus.value = `已切换写入模式：${writeMode.value === 'replace' ? '替换' : '添加'}`
}

function toggleExpressionEnabled() {
  expressionEnabled.value = !expressionEnabled.value
  toolStatus.value = `表达式 ${expressionEnabled.value ? '已启用' : '已关闭'}`
}

async function handleCreationToolsShortcut(event: KeyboardEvent) {
  if (!props.visible || notice.isVisible || help.isVisible) {
    return
  }

  if (event.repeat || event.isComposing || event.keyCode === 229) {
    return
  }

  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
    return
  }

  if (
    event.target instanceof HTMLElement &&
    (event.target.closest('.preset-json-overlay') || event.target.closest('[data-special-char-picker="true"]'))
  ) {
    return
  }

  if (isTextEditingTarget(event.target)) {
    return
  }

  if (event.code === 'Space') {
    event.preventDefault()
    previewCanvasRef.value?.togglePlay()
    return
  }

  switch (event.key) {
    case '0':
      event.preventDefault()
      await handleCreate()
      break
    case '1':
      event.preventDefault()
      await handleToolWrite()
      break
    case '2':
      event.preventDefault()
      await handlePasteOverwrite('start')
      break
    case '3':
      event.preventDefault()
      await handlePasteOverwrite('end')
      break
    case '4':
      event.preventDefault()
      swapStartEndValues()
      break
    case '5':
      event.preventDefault()
      toggleAutoOperationMode()
      break
    case '6':
      event.preventDefault()
      await handleClearPresets()
      break
    case '7':
      event.preventDefault()
      toggleWriteMode()
      break
    case '8':
      event.preventDefault()
      toggleExpressionEnabled()
      break
    case '9':
      event.preventDefault()
      await handleToolReset()
      break
  }
}

const builtInFontKeys = new Set(builtInFontOptions.map(option => normalizeFontKey(option.value)))
const normalizedFontSearch = computed(() => normalizeFontKey(fontSearchQuery.value))

const filteredBuiltInFontOptions = computed(() => {
  const query = normalizedFontSearch.value
  if (!query) return builtInFontOptions
  return builtInFontOptions.filter(
    option => normalizeFontKey(option.label).includes(query) || normalizeFontKey(option.value).includes(query)
  )
})

const filteredLocalFontOptions = computed(() => {
  const query = normalizedFontSearch.value
  if (!query) return localFontOptions.value
  return localFontOptions.value.filter(option => normalizeFontKey(option.label).includes(query))
})

const currentFontOption = computed<FontOption | null>(() => {
  const currentFontValue = directRules.value.font.value.trim()
  if (!currentFontValue) {
    return null
  }

  const currentFontKey = normalizeFontKey(currentFontValue)
  if (builtInFontKeys.has(currentFontKey) || localFontKeySet.value.has(currentFontKey)) {
    return null
  }

  return {
    value: currentFontValue,
    label: `${currentFontValue} (当前)`
  }
})

const selectedFontLabel = computed(() => {
  const currentFontValue = directRules.value.font.value.trim()
  if (!currentFontValue) {
    return '请选择字体'
  }

  const builtInMatch = builtInFontOptions.find(option => option.value === currentFontValue)
  return builtInMatch?.label || currentFontOption.value?.label || currentFontValue
})

const localFontListStartIndex = computed(() => {
  const startIndex = Math.floor(localFontListScrollTop.value / LOCAL_FONT_ITEM_HEIGHT) - LOCAL_FONT_OVERSCAN
  return Math.max(0, startIndex)
})

const localFontListEndIndex = computed(() => {
  const visibleCount = Math.ceil(LOCAL_FONT_LIST_HEIGHT / LOCAL_FONT_ITEM_HEIGHT) + LOCAL_FONT_OVERSCAN * 2
  return Math.min(filteredLocalFontOptions.value.length, localFontListStartIndex.value + visibleCount)
})

const localFontListOffset = computed(() => localFontListStartIndex.value * LOCAL_FONT_ITEM_HEIGHT)
const localFontListTotalHeight = computed(() => filteredLocalFontOptions.value.length * LOCAL_FONT_ITEM_HEIGHT)
const visibleLocalFontOptions = computed(() => {
  return filteredLocalFontOptions.value.slice(localFontListStartIndex.value, localFontListEndIndex.value)
})

function normalizeFontKey(value: string): string {
  return value.trim().toLocaleLowerCase()
}

function isSelectedFont(value: string): boolean {
  return normalizeFontKey(directRules.value.font.value) === normalizeFontKey(value)
}

function buildLocalFontOptions(fonts: LocalFontData[]): { options: FontOption[]; keys: Set<string> } {
  const uniqueFamilies = new Map<string, string>()

  for (const fontData of fonts) {
    const family = fontData.family?.trim()
    if (!family) {
      continue
    }

    const familyKey = normalizeFontKey(family)
    if (builtInFontKeys.has(familyKey) || uniqueFamilies.has(familyKey)) {
      continue
    }

    uniqueFamilies.set(familyKey, family)
  }

  const sortedFamilies = Array.from(uniqueFamilies.values()).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
  return {
    options: sortedFamilies.map(family => ({ value: family, label: family })),
    keys: new Set(uniqueFamilies.keys())
  }
}

function getQueryLocalFonts(): QueryLocalFontsFn | null {
  const globalScope = globalThis as typeof globalThis & { queryLocalFonts?: QueryLocalFontsFn }
  return typeof globalScope.queryLocalFonts === 'function'
    ? globalScope.queryLocalFonts.bind(globalScope)
    : null
}

async function loadLocalFonts() {
  if (
    localFontsLoaded.value ||
    !localFontsSupported.value ||
    localFontsPermissionDenied.value ||
    isLoadingLocalFonts.value
  ) {
    return
  }

  const queryLocalFonts = getQueryLocalFonts()
  if (!queryLocalFonts) {
    localFontsSupported.value = false
    return
  }

  isLoadingLocalFonts.value = true

  try {
    const fonts = await queryLocalFonts()
    const { options, keys } = buildLocalFontOptions(fonts)
    localFontOptions.value = options
    localFontKeySet.value = keys
    localFontsLoaded.value = true
  } catch (error) {
    if (error instanceof DOMException) {
      if (error.name === 'NotAllowedError') {
        localFontsPermissionDenied.value = true
        return
      }

      if (error.name === 'SecurityError') {
        localFontsSupported.value = false
        return
      }
    }

    notice.alert('读取本地字体失败:', 'error', '功能不可用', error)
  } finally {
    isLoadingLocalFonts.value = false
  }
}

async function openFontDropdown() {
  if (isFontDropdownOpen.value) {
    return
  }

  isFontDropdownOpen.value = true
  localFontListScrollTop.value = 0
  await loadLocalFonts()
  await nextTick()
  if (isFontDropdownOpen.value) {
    scrollSelectedFontIntoView()
  }
}

function closeFontDropdown() {
  isFontDropdownOpen.value = false
  fontSearchQuery.value = ''
}

function toggleFontDropdown() {
  if (isFontDropdownOpen.value) {
    closeFontDropdown()
    return
  }

  void openFontDropdown()
}

function selectFontOption(value: string) {
  directRules.value.font.value = value
  closeFontDropdown()
}

function onLocalFontListScroll(event: Event) {
  localFontListScrollTop.value = (event.target as HTMLElement).scrollTop
}

function scrollSelectedFontIntoView() {
  const currentFontKey = normalizeFontKey(directRules.value.font.value)
  const targetIndex = filteredLocalFontOptions.value.findIndex(option => normalizeFontKey(option.value) === currentFontKey)
  const listElement = localFontListRef.value

  if (targetIndex < 0 || !listElement) {
    return
  }

  const targetTop = targetIndex * LOCAL_FONT_ITEM_HEIGHT
  const targetBottom = targetTop + LOCAL_FONT_ITEM_HEIGHT
  const viewportTop = listElement.scrollTop
  const viewportBottom = viewportTop + LOCAL_FONT_LIST_HEIGHT

  if (targetTop < viewportTop) {
    listElement.scrollTop = targetTop
  } else if (targetBottom > viewportBottom) {
    listElement.scrollTop = targetBottom - LOCAL_FONT_LIST_HEIGHT
  }

  localFontListScrollTop.value = listElement.scrollTop
}

watch(fontSearchQuery, () => {
  localFontListScrollTop.value = 0
  if (localFontListRef.value) {
    localFontListRef.value.scrollTop = 0
  }
})

function onFontDropdownPointerDown(event: PointerEvent) {
  if (!isFontDropdownOpen.value) {
    return
  }

  const targetNode = event.target as Node | null
  if (targetNode && fontPickerRef.value.some(picker => picker.contains(targetNode))) {
    return
  }

  closeFontDropdown()
}

function onFontDropdownKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && isFontDropdownOpen.value) {
    event.preventDefault()
    event.stopPropagation()
    closeFontDropdown()
  }
}

function createNumericField(
  path: NumericFieldPath,
  label: string,
  startPlaceholder: string,
  endPlaceholder: string,
  stepPlaceholder: string
): NumericFieldConfig {
  return {
    path,
    label,
    kind: 'numeric',
    startPlaceholder,
    endPlaceholder,
    stepPlaceholder
  }
}

function closePanel() {
  emit('update:visible', false)
}

function buildTemplateDraft(): DanmakuDraft[] {
  return [
    {
      layer: 0,
      startTime: Math.round(store.currentTime),
      content: {
        text: '欢迎使用高级创建工具',
        font: 'Microsoft YaHei',
        size: 60,
        color: '#FFFFFF',
        stroke: false
      },
      transform: {
        start: { x: 130, y: 180 },
        end: { x: 800, y: 180 },
        zRotate: 0,
        yRotate: 0
      },
      opacity: {
        from: 1,
        to: 1
      },
      animation: {
        duration: 1600,
        moveDuration: 800,
        delay: 0,
        easing: 'speedup'
      }
    }
  ]
}

async function resetPreviewToTemplate(resetByUser?: boolean) {
  if (resetByUser) {
    const confirmed = await notice.confirm('确定要重置模板吗？这将丢失现有进度')
    if (confirmed) {
      previewText.value = JSON.stringify(buildTemplateDraft(), null, 2)
      syncPreviewSummaryNow()
      previewStatus.value = '已重置为单条弹幕模板'
      previewStatusTone.value = 'info'
    }
  } else {
    previewText.value = JSON.stringify(buildTemplateDraft(), null, 2)
    syncPreviewSummaryNow()
    previewStatusTone.value = 'info'
  }
}

function formatPreview() {
  try {
    const drafts = parsePreviewDanmakus(previewText.value)
    previewText.value = JSON.stringify(drafts, null, 2)
    syncPreviewSummaryNow()
    previewStatus.value = 'JSON 已格式化'
    previewStatusTone.value = 'success'
  } catch (error) {
    previewStatus.value = error instanceof Error ? error.message : 'JSON 格式化失败'
    previewStatusTone.value = 'error'
  }
}

function getFieldMode(path: FieldPath): FieldMode {
  if (path === 'content.color') {
    return colorRule.value.mode
  }

  if (path === 'content.text') return directRules.value.text.mode
  if (path === 'content.font') return directRules.value.font.mode
  if (path === 'content.stroke') return directRules.value.stroke.mode
  if (path === 'animation.easing') return directRules.value.easing.mode

  return numericRules.value[path as NumericFieldPath]?.mode ?? 'range'
}

function setFieldMode(path: FieldPath, mode: FieldMode) {
  if (path === 'content.color') {
    colorRule.value.mode = mode as RuleMode
    return
  }

  if (path === 'content.text') {
    directRules.value.text.mode = mode as DirectRuleMode
    return
  }

  if (path === 'content.font') {
    directRules.value.font.mode = mode as DirectRuleMode
    return
  }

  if (path === 'content.stroke') {
    directRules.value.stroke.mode = mode as DirectRuleMode
    return
  }

  if (path === 'animation.easing') {
    directRules.value.easing.mode = mode as DirectRuleMode
    return
  }

  const rule = numericRules.value[path as NumericFieldPath]
  if (rule) {
    rule.mode = mode as RuleMode
  }
}

function syncColorInput(target: ColorInputTarget) {
  if (target === 'start') {
    colorRule.value.startText = colorRule.value.start.toUpperCase()
    return
  }

  colorRule.value.targetText = colorRule.value.target.toUpperCase()
}

function normalizeColorInput(target: ColorInputTarget) {
  const rawValue = target === 'start' ? colorRule.value.startText : colorRule.value.targetText
  const normalized = normalizeColor(rawValue)
  if (!normalized) {
    if (target === 'start') {
      colorRule.value.startText = colorRule.value.start.toUpperCase()
    } else {
      colorRule.value.targetText = colorRule.value.target.toUpperCase()
    }
    toolStatus.value = `颜色字段 ${target === 'start' ? '起始' : '目标'} 输入无效，已保留原值`
    return
  }

  const fullHex = toFullHexColor(normalized)
  if (target === 'start') {
    colorRule.value.start = fullHex
    colorRule.value.startText = fullHex
    return
  }

  colorRule.value.target = fullHex
  colorRule.value.targetText = fullHex
}

function normalizeColorAlphaInput() {
  const trimmed = colorRule.value.alpha.trim()
  if (!trimmed) {
    colorRule.value.alpha = '0'
    return
  }
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
    toolStatus.value = 'Alpha 偏移值必须在 0 到 1 之间，已重置为 0.1'
    colorRule.value.alpha = '0.1'
    return
  }
  colorRule.value.alpha = String(parsed)
}

function swapColorEndpoints() {
  const s = colorRule.value.start
  const st = colorRule.value.startText
  colorRule.value.start = colorRule.value.target
  colorRule.value.startText = colorRule.value.targetText
  colorRule.value.target = s
  colorRule.value.targetText = st
}

function applyQuickRangeColor(target: ColorInputTarget, hex: string) {
  const fullHex = toFullHexColor(hex)
  if (target === 'start') {
    colorRule.value.start = fullHex
    colorRule.value.startText = fullHex
  } else {
    colorRule.value.target = fullHex
    colorRule.value.targetText = fullHex
  }
}

function appendColorToCycleList(snippet: string) {
  const current = colorRule.value.cycleList.trim()
  if (!current) {
    colorRule.value.cycleList = snippet
    return
  }
  const needsSep = !/[;\n]\s*$/.test(current)
  colorRule.value.cycleList = `${current}${needsSep ? ';\n' : '\n'}${snippet}`
}

function setColorCycleSnippet(snippet: string) {
  colorRule.value.cycleList = snippet
}

function reverseColorCycleList() {
  const raw = colorRule.value.cycleList.trim()
  if (!raw) return
  const items = raw
    .split(/[;\r\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (items.length <= 1) return
  colorRule.value.cycleList = items.reverse().join(';\n')
}

function onQuantityChange() {
  const parsed = Number(quantityInput.value)
  if (!Number.isFinite(parsed) || parsed < 1) {
    quantityInput.value = '1'
    toolStatus.value = '生成数量最小为 1，已自动修正'
    return
  }
  if (parsed > MAX_CREATION_QUANTITY) {
    quantityInput.value = String(MAX_CREATION_QUANTITY)
    toolStatus.value = `生成数量上限为 ${MAX_CREATION_QUANTITY}，已自动修正`
    return
  }
  quantityInput.value = String(Math.round(parsed))
}

function buildToolWriteRequest(): ToolWriteRequest {
  return {
    quantity: normalizeQuantity(),
    expressionEnabled: expressionEnabled.value,
    writeMode: writeMode.value,
    previewText: previewText.value,
    numericRules: cloneValue(numericRules.value),
    colorRule: cloneValue(colorRule.value),
    directRules: cloneValue(directRules.value)
  }
}

function buildPanelState(): CreationToolPanelState {
  return {
    quantityInput: quantityInput.value,
    expressionEnabled: expressionEnabled.value,
    writeMode: writeMode.value,
    numericRules: cloneValue(numericRules.value),
    colorRule: cloneValue(colorRule.value),
    directRules: cloneValue(directRules.value)
  }
}

function applyPanelState(state: CreationToolPanelState) {
  const sanitized = sanitizeCreationPanelState(state, store.currentTime)
  quantityInput.value = sanitized.quantityInput
  expressionEnabled.value = sanitized.expressionEnabled
  writeMode.value = sanitized.writeMode
  numericRules.value = cloneValue(sanitized.numericRules)
  colorRule.value = cloneValue(sanitized.colorRule)
  directRules.value = cloneValue(sanitized.directRules)
}

function validateStrictQuantity(): number {
  const trimmed = String(quantityInput.value).trim()
  if (!trimmed) {
    throw new Error('生成数量不能为空')
  }
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > MAX_CREATION_QUANTITY) {
    throw new Error(`生成数量必须是 1 到 ${MAX_CREATION_QUANTITY} 之间的数字`)
  }
  const normalized = Math.round(parsed)
  quantityInput.value = String(normalized)
  return normalized
}

async function handleToolWrite() {
  if (isToolWriting.value) {
    return
  }

  isToolWriting.value = true
  try {
    validateStrictQuantity()
    const request = buildToolWriteRequest()
    const result = await writeGeneratedDanmakusToPreview(request)

    previewText.value = result.previewText
    syncPreviewSummaryNow()
    toolStatus.value = `已生成 ${result.generatedDanmakus.length} 条弹幕，并${request.writeMode === 'append' ? '追加到' : '写入'}预览框`
    previewStatus.value = `预览框已更新，共 ${result.nextDanmakus.length} 条弹幕`
    previewStatusTone.value = 'success'
    emit('tool-write', request)
  } catch (error) {
    const message = error instanceof Error ? error.message : '工具面板写入失败'
    toolStatus.value = message
    previewStatus.value = message
    previewStatusTone.value = 'error'
  } finally {
    isToolWriting.value = false
  }
}

async function handleToolReset() {
  const confirmed = await notice.confirm('确定要重置工具栏吗？这将丢失未保存的设置')
  if (confirmed) {
    expressionEnabled.value = false
    numericRules.value = createDefaultNumericRules(store.currentTime)
    colorRule.value = createDefaultColorRule()
    directRules.value = createDefaultDirectRules()
    toolStatus.value = '工具栏已重置至默认值'
  }
}

function handleApplyPreset(preset: CreationToolPresetRecord) {
  applyPanelState(preset.state)
  activePresetName.value = preset.name
  toolStatus.value = `已应用预设：${preset.name}`
}

function handleRevertPreset(preset: CreationToolPresetRecord) {
  applyPanelState(preset.state)
  activePresetName.value = preset.name
  toolStatus.value = `已还原预设：${preset.name}`
}

function handleActivePresetChange(name: string | null) {
  activePresetName.value = name
}

function handleSyncActiveState(state: CreationToolPanelState) {
  applyPanelState(state)
}

function handlePresetStatus(message: string) {
  if (message) {
    toolStatus.value = message
  }
}

function setExpressionPreset(path: NumericFieldPath, presetKey: string) {
  const rule = numericRules.value[path]
  if (!rule) {
    return
  }

  if (presetKey === 'custom') {
    rule.expressionPreset = 'custom'
    return
  }

  const preset = rangeExpressionPresets.find((item) => item.key === presetKey)
  if (!preset) {
    return
  }

  rule.expressionPreset = preset.key
  rule.expression = preset.expression
}

function onExpressionPresetChange(path: NumericFieldPath, event: Event) {
  const target = event.target as HTMLSelectElement | null
  if (!target) {
    return
  }

  setExpressionPreset(path, target.value)
}

function handleExpressionInput(path: NumericFieldPath) {
  const rule = numericRules.value[path]
  if (!rule) {
    return
  }

  const matchedPreset = rangeExpressionPresets.find((preset) => preset.expression === rule.expression.trim())
  rule.expressionPreset = matchedPreset?.key || 'custom'
}

async function handleCreate() {
  try {
    const drafts = parsePreviewDanmakus(previewText.value)
    if (drafts.length === 0) {
      throw new Error('预览框中没有可创建的弹幕数据')
    }

    const normalizedDrafts = drafts.map((draft, index) => {
      const normalized = normalizeGeneratedDraft(draft, store.allowNegativeValues)
      if (normalized.animation.duration <= 0) {
        throw new Error(`第 ${index + 1} 条弹幕的生存时间 (animation.duration) 必须大于 0`)
      }
      if (normalized.startTime < 0 || normalized.layer < 0) {
        throw new Error(`第 ${index + 1} 条弹幕的开始时间和层级不能为负数`)
      }
      return normalized
    })
    const response = await store.applyFieldUpdate('@danmaku.create', {
      danmakus: normalizedDrafts
    })
    if (!response.ok) throw new Error(response.message || '创建失败')

    previewStatus.value = `已创建 ${response.createdIds.length} 条弹幕`
    previewStatusTone.value = 'success'
    emit('created', {
      count: response.createdIds.length,
      ids: response.createdIds
    })
    if (autoOperationMode.value === 'auto') {
      store.showCreationTools = false
    }
  } catch (error) {
    previewStatus.value = error instanceof Error ? error.message : '创建失败'
    previewStatusTone.value = 'error'
  }
}

function normalizeQuantity(): number {
  const parsed = Number(quantityInput.value)
  const normalized = Number.isFinite(parsed)
    ? Math.min(MAX_CREATION_QUANTITY, Math.max(1, Math.round(parsed)))
    : 10
  quantityInput.value = String(normalized)
  return normalized
}

function cloneValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

let textAssignTextareaEl: HTMLTextAreaElement | null = null
let textCycleTextareaEl: HTMLTextAreaElement | null = null

function setCreationTextRef(mode: 'assign' | 'cycle', el: unknown) {
  const textarea = el instanceof HTMLTextAreaElement ? el : null
  if (mode === 'assign') {
    textAssignTextareaEl = textarea
  } else {
    textCycleTextareaEl = textarea
  }
}

function openSpecialCharPickerForCreationText(mode: 'assign' | 'cycle') {
  const el = mode === 'assign' ? textAssignTextareaEl : textCycleTextareaEl
  const label = mode === 'assign' ? '高级创建工具 · 文本内容' : '高级创建工具 · 文本循环列表'
  if (el) {
    registerSpecialCharTarget(el, label)
  }
  store.showSpecialCharPicker = !store.showSpecialCharPicker
}

defineExpose({
  buildToolWriteRequest,
  resetPreviewToTemplate
})
</script>

<style scoped>
.creation-tools-overlay {
  position: fixed;
  inset: 0;
  z-index: 9996;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.55);
  backdrop-filter: blur(4px);
}

.creation-tools-shell {
  display: flex;
  align-items: stretch;
  justify-content: center;
  width: 100%;
  max-width: calc(100vw - 40px);
  max-height: calc(100vh - 40px);
}

.creation-tools-modal {
  width: 88%;
  height: 98%;
  max-width: min(1420px, calc(100vw - 280px));
  max-height: calc(100vh - 36px);
  display: flex;
  flex-direction: column;
  background: #1e1e1e;
  border: 1px solid #333;
  border-radius: 10px;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.45);
  overflow: hidden;
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  padding: 18px 20px;
  border-bottom: 1px solid #333;
  background: linear-gradient(180deg, #252526 0%, #1f1f20 100%);
}

.modal-header h2 {
  margin: 0;
  font-size: 18px;
  color: #f2f2f2;
}

.modal-header p {
  margin: 6px 0 0;
  font-size: 12px;
  color: #9aa0a6;
}

.modal-content {
  flex: 1;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  gap: 0;
  min-height: 0;
}

.panel-block {
  min-height: 0;
  padding: 18px 20px;
}

.preview-block {
  border-bottom: 1px solid #333;
  background: #1b1b1c;
  padding: 12px 18px;
}

.preview-block-header {
  margin-bottom: 10px;
  align-items: center;
}

.preview-header-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.compact-toggle .toggle-btn {
  min-width: 48px;
  height: 24px;
  font-size: 11.5px;
  padding: 0 8px;
}

.preview-workspace {
  display: grid;
  gap: 10px;
  height: 205px;
  min-height: 150px;
  transition: height 0.16s ease;
}

.preview-block.preview-expanded .preview-workspace {
  height: 360px;
}

.preview-workspace.layout-split {
  grid-template-columns: minmax(280px, 1.15fr) minmax(240px, 1fr);
}

.preview-workspace.layout-visual,
.preview-workspace.layout-json {
  grid-template-columns: 1fr;
}

.preview-visual-pane,
.preview-json-pane {
  min-width: 0;
  min-height: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
}

.tool-block {
  display: flex;
  flex-direction: column;
  gap: 12px;
  background: #1e1e1e;
}

.block-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  margin-bottom: 12px;
}

.block-header h3 {
  margin: 0;
  font-size: 14px;
  color: #4ec9b0;
}

.block-header p {
  margin: 4px 0 0;
  font-size: 12px;
  color: #909090;
}

.preview-summary {
  padding: 8px 10px;
  border: 1px solid #33413f;
  border-radius: 3px;
  background: #212b2a;
  color: #a6ddd2;
  font-size: 12px;
  white-space: nowrap;
}

.preview-summary.error {
  border-color: #6a3a3a;
  background: #2b1f1f;
  color: #ffb3b3;
}

.preview-editor {
  width: 100%;
  height: 100%;
  min-height: 110px;
  padding: 10px 12px;
  border: 1px solid #3e3e42;
  border-radius: 4px;
  background: #252526;
  color: #e0e0e0;
  font-size: 12.5px;
  line-height: 1.5;
  resize: none;
  box-sizing: border-box;
  font-family: 'Consolas', 'Courier New', monospace;
}

.preview-editor:focus,
.stack-field input:focus,
.stack-field textarea:focus,
.stack-field select:focus,
.small-input:focus {
  outline: none;
  border-color: #4ec9b0;
  background: #303033;
}

.preview-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 12px;
}

.tool-header {
  margin-bottom: 0;
}

.tool-header-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.tool-status-row {
  min-height: 20px;
}

.tool-grid {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  padding-right: 4px;
}

.tool-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.tool-section h4 {
  margin: 0;
  font-size: 12px;
  color: #d7ba7d;
  letter-spacing: 0.04em;
}

.field-card {
  border: 1px solid #333;
  border-radius: 6px;
  background: #252526;
  padding: 12px;
}

.field-card-header {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  align-items: flex-start;
  margin-bottom: 10px;
}

.field-title {
  font-size: 13px;
  color: #e7e7e7;
  font-weight: 600;
}

.field-path {
  margin-top: 4px;
  font-size: 11px;
  color: #7c7c7c;
  font-family: 'Consolas', 'Courier New', monospace;
  -webkit-user-select: all;
  -moz-user-select: all;
  -ms-user-select: all;
  user-select: all;
}

.field-card-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.input-grid {
  display: grid;
  gap: 10px;
}

.input-grid.two-column {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.input-grid.expression-grid {
  grid-template-columns: 130px minmax(0, 1fr);
  align-items: end;
}

.stack-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.special-char-inline-btn {
  height: 22px;
  padding: 0 7px;
  border: 1px solid #3e3e42;
  border-radius: 3px;
  background: #2c2c2f;
  color: #cfcfcf;
  font-size: 11.5px;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}

.special-char-inline-btn:hover {
  border-color: #6c6c6c;
  background-color: rgba(142, 142, 142, 0.16);
}
.special-char-inline-btn.active {
  border-color: #4ec9b0;
  background-color: rgba(78, 201, 176, 0.16);
}

.stack-field span,
.inline-field span,
.checkbox-field span {
  font-size: 12px;
  color: #cfcfcf;
}

.font-picker {
  position: relative;
}

.font-trigger {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid #3e3e42;
  border-radius: 3px;
  background: #3c3c3c;
  color: #e0e0e0;
  font-size: 13px;
  cursor: pointer;
  transition: border-color 0.2s, background-color 0.2s;
}

.font-trigger:hover,
.font-trigger-open {
  border-color: #4ec9b0;
  background: #444;
}

.font-trigger-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}

.font-trigger-arrow {
  flex-shrink: 0;
  display: flex;
}

.font-trigger-arrow svg {
  width: 10px;
  height: 10px;
  fill: #fff;
  stroke: #d4d4d4;
  stroke-miterlimit: 10;
  stroke-width: 31px;
}

.font-dropdown {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  right: 0;
  z-index: 30;
  padding: 8px;
  border: 1px solid #3e3e42;
  border-radius: 6px;
  background: #252526;
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.35);
}

.font-search-input {
  width: 100%;
  box-sizing: border-box;
  margin-bottom: 8px;
  padding: 6px 8px;
  border: 1px solid #3e3e42;
  border-radius: 3px;
  background: #3c3c3c;
  color: #e0e0e0;
  font-size: 13px;
}

.font-search-input:focus {
  outline: none;
  border-color: #4ec9b0;
  background: #303033;
}

.font-section + .font-section {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid #333;
}

.font-section-title {
  margin-bottom: 6px;
  font-size: 12px;
  color: #888;
}

.font-option {
  height: 32px;
  width: 100%;
  display: flex;
  align-items: center;
  padding: 0 10px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: #e0e0e0;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}

.font-option:hover {
  background: #2d2d30;
}

.font-option-selected {
  background: rgba(78, 201, 176, 0.18);
  color: #7de6d2;
}

.font-status {
  padding: 10px;
  color: #888;
  font-size: 12px;
}

.font-virtual-list {
  max-height: 224px;
  overflow-y: auto;
}

.font-virtual-spacer {
  position: relative;
}

.font-virtual-content {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
}

.stack-field input,
.stack-field textarea,
.stack-field select,
.small-input {
  padding: 8px 10px;
  border: 1px solid #3e3e42;
  border-radius: 3px;
  background: #3c3c3c;
  color: #e0e0e0;
  font-size: 13px;
  box-sizing: border-box;
}

.stack-field textarea {
  resize: vertical;
  min-height: 72px;
  font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
}

.stack-field input[type='text'],
.small-input {
  font-family: 'Consolas', 'Courier New', monospace;
}

.color-input-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.color-hex-input {
  flex: 1;
  min-width: 0;
  width: 0;
}

.color-picker {
  width: 38px;
  min-width: 38px;
  height: 34px;
  padding: 2px;
  border: 1px solid #3e3e42;
  border-radius: 3px;
  background: #3c3c3c;
  cursor: pointer;
}

.color-picker.compact-picker {
  width: 28px;
  min-width: 28px;
  height: 24px;
}

.color-preview-wrap {
  display: flex;
  flex-direction: column;
}

.color-swatch-strip {
  display: flex;
  height: 16px;
  border-radius: 4px;
  overflow: hidden;
  border: 1px solid #3f424a;
  background: #1a1b1f;
}

.color-swatch-cell {
  flex: 1;
  min-width: 2px;
  height: 100%;
}

.color-preview-msg {
  font-size: 11px;
  padding: 4px 7px;
  border-radius: 3px;
  line-height: 1.35;
}

.color-preview-msg.error {
  background: #2d1e1e;
  border: 1px solid #6e3b3b;
  color: #ffb3b3;
}

.color-preview-msg.info {
  background: #1d2a30;
  border: 1px solid #335261;
  color: #9cdcfe;
}

.color-preview-msg.muted {
  background: #202024;
  border: 1px dashed #3a3a42;
  color: #8b919b;
}

.color-cycle-toolbar,
.color-range-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}

.color-quick-add,
.color-toolbar-right,
.color-space-seg {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.color-chip-btn {
  height: 24px;
  padding: 0 7px;
  border: 1px solid #3f4148;
  border-radius: 3px;
  background: #2b2c31;
  color: #d0d3da;
  font-size: 11px;
  cursor: pointer;
  transition: all 0.14s ease;
}

.color-chip-btn:hover:not(:disabled) {
  border-color: #5c606c;
  background: #35373e;
  color: #fff;
}

.color-chip-btn.accent {
  border-color: #2f7d6e;
  background: #1a403a;
  color: #9be8d9;
}

.color-chip-btn.active {
  border-color: #4ec9b0;
  background: #224a45;
  color: #fff;
}

.color-chip-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.quick-swatch-dots {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.swatch-dot {
  width: 17px;
  height: 17px;
  padding: 0;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.32);
  cursor: pointer;
  transition: transform 0.12s ease, border-color 0.12s ease;
}

.swatch-dot:hover {
  transform: scale(1.16);
  border-color: #fff;
}

.color-snippet-row {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.snippet-label {
  font-size: 11px;
  color: #8f96a3;
  margin-right: 2px;
}

.color-syntax-help {
  padding: 7px 9px;
  border-radius: 4px;
  border: 1px solid #33464b;
  background: #1a2226;
  color: #b7d7de;
  font-size: 11px;
  line-height: 1.55;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.color-syntax-help code {
  padding: 0 4px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.08);
  color: #7de6d2;
  font-family: 'Consolas', 'Courier New', monospace;
}

.color-cycle-textarea {
  font-family: 'Consolas', 'Courier New', monospace !important;
  font-size: 12px !important;
  line-height: 1.45;
}

.alpha-slider-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.alpha-range {
  flex: 1;
  accent-color: #4ec9b0;
  cursor: pointer;
}

.alpha-num-input {
  width: 66px;
  flex-shrink: 0;
}

.checkbox-field {
  display: flex;
  align-items: center;
  gap: 8px;
}

.checkbox-field input {
  width: 16px;
  height: 16px;
}

.inline-field {
  display: flex;
  align-items: center;
  gap: 8px;
}

.expression-toggle {
  padding: 0 6px;
  height: 34px;
  border: 1px solid #3e3e42;
  border-radius: 3px;
  background: #2a2a2d;
}

.expression-toggle input {
  width: 16px;
  height: 16px;
}

.expression-field input {
  width: 100%;
}

.small-input {
  width: 88px;
}

.toggle-group,
.mode-switch {
  display: inline-flex;
  gap: 4px;
  padding: 3px;
  border: 1px solid #343436;
  border-radius: 4px;
  background: #202022;
}

.toggle-btn,
.mode-btn,
.btn-primary,
.btn-secondary,
.icon-btn {
  border-radius: 3px;
  cursor: pointer;
  transition: all 0.2s ease;
}

.toggle-btn,
.mode-btn {
  min-width: 54px;
  height: 28px;
  border: 1px solid transparent;
  background: transparent;
  color: #b9b9b9;
  font-size: 12px;
}

.toggle-btn:hover,
.mode-btn:hover {
  background: #333;
  color: #fff;
}

.toggle-btn.active,
.mode-btn.active {
  background: #2f4f63;
  border-color: #4d88ad;
  color: #fff;
}

.btn-primary,
.btn-secondary,
.icon-btn {
  height: 34px;
  padding: 0 14px;
  font-size: 13px;
}

.btn-primary {
  border: 1px solid #0f6d5f;
  background: #117865;
  color: #fff;
}

.btn-primary:hover {
  background: #14917a;
}

.btn-secondary,
.icon-btn {
  border: 1px solid #3e3e42;
  background: #303033;
  color: #e0e0e0;
}

.btn-secondary:hover,
.icon-btn:hover {
  background: #3a3a3f;
}

.status-text {
  font-size: 12px;
  color: #9aa0a6;
}

.status-text.success {
  color: #9cdc87;
}

.status-text.error {
  color: #ff9b9b;
}

.status-text.info {
  color: #9cdcfe;
}

@media (max-width: 1180px) {
  .tool-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 860px) {
  .creation-tools-shell {
    flex-direction: column;
    max-width: calc(100vw - 24px);
    max-height: calc(100vh - 24px);
    overflow-y: auto;
  }

  .creation-tools-modal {
    height: auto;
    min-height: 480px;
    max-height: none;
    max-width: calc(100vw - 24px);
    width: 100%;
  }

  .modal-content {
    grid-template-rows: auto minmax(0, 1fr);
  }

  .preview-workspace.layout-split {
    grid-template-columns: 1fr;
    height: 320px;
  }

  .block-header,
  .tool-header {
    flex-direction: column;
  }

  .preview-summary {
    white-space: normal;
  }

  .tool-grid {
    grid-template-columns: 1fr;
  }

  .input-grid.two-column {
    grid-template-columns: 1fr;
  }

  .input-grid.expression-grid {
    grid-template-columns: 1fr;
  }
}
</style>
