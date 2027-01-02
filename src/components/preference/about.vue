<template>
  <div v-if="help.isVisible" class="help-modal-mask" @click.self="help.hide()">
    <div class="help-modal-container" role="dialog" aria-modal="true" aria-label="使用文档">
      <!-- 关闭按钮 -->
      <button type="button" class="help-close-btn" @click="help.hide()" title="关闭" aria-label="关闭">✕</button>

      <!-- 左侧导航 -->
      <div class="help-sidebar no-select">
        <div class="help-sidebar-title">使用文档</div>
        <div class="help-sidebar-search">
          <div class="help-search-wrap">
            <input
              v-model="sectionSearch"
              type="text"
              class="help-search-input"
              placeholder="搜索标题或文章内容..."
              aria-label="搜索文档标题或文章内容"
            />
            <button
              v-if="sectionSearch"
              type="button"
              class="help-search-clear"
              title="清除搜索"
              aria-label="清除搜索"
              @click="sectionSearch = ''"
            >
              ×
            </button>
          </div>
        </div>
        <div class="help-sidebar-option help-scrollbar">
          <div v-if="filteredDocSections.length === 0" class="help-nav-empty">
            未找到匹配章节
          </div>
          <template v-for="section in filteredDocSections" :key="section.id">
            <!-- 有子节点的分类 -->
            <template v-if="section.children">
              <div
                class="help-nav-category"
                :class="{ active: help.activeSection === section.id }"
                @click="help.handleSectionClick(section.id)"
              >
                {{ section.title }}
              </div>
              <template v-for="child in section.children" :key="child.id">
                <template v-if="child.children">
                  <div
                    class="help-nav-subcategory"
                    :class="{ active: help.activeSection === child.id }"
                    @click="help.handleSectionClick(child.id)"
                  >
                    {{ child.title }}
                  </div>
                  <div
                    v-for="sub in child.children"
                    :key="sub.id"
                    class="help-nav-item"
                    :class="{ active: help.activeSection === sub.id }"
                    @click="help.handleSectionClick(sub.id)"
                  >
                    {{ sub.title }}
                  </div>
                </template>
                <div
                  v-else
                  class="help-nav-item"
                  :class="{ active: help.activeSection === child.id }"
                  @click="help.handleSectionClick(child.id)"
                >
                  {{ child.title }}
                </div>
              </template>
            </template>
            <!-- 无子节点的顶级项 -->
            <div
              v-else
              class="help-nav-category"
              :class="{ active: help.activeSection === section.id }"
              @click="help.handleSectionClick(section.id)"
            >
              {{ section.title }}
            </div>
          </template>
        </div>
      </div>

      <!-- 右侧内容 -->
      <div class="help-content-wrapper">
        <div class="help-content-header no-select">{{ currentTitle }}</div>
        <div ref="helpContentRef" class="help-content help-scrollbar" v-html="currentBody"></div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useHelpStore, docSections, filterVisibleDocSections, type DocSection } from '@/store/help'
import { useEditorStore } from '@/store/editor'
import { isTauriRuntime } from '@/platform/tauriBackend'

const help = useHelpStore()
const store = useEditorStore()
const nativeRuntime = isTauriRuntime()
const sectionSearch = ref('')
const helpContentRef = ref<HTMLElement | null>(null)
const visibleDocSections = computed(() => filterVisibleDocSections(docSections))

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, '&')
}

function stripHtmlToPlainText(html: string): string {
  if (!html) return ''
  const withBreaks = html.replace(/<(?:br\s*\/?|\/(?:p|li|tr|td|th|h[1-6]|div|subtitle))>/gi, ' ')
  const noTags = withBreaks.replace(/<[^>]+>/g, '')
  return decodeHtmlEntities(noTags).replace(/\s+/g, ' ').trim().toLocaleLowerCase()
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function highlightHtmlText(html: string, tokens: string[]): string {
  if (!html || tokens.length === 0) return html
  const uniqueTokens = Array.from(new Set(tokens.filter(Boolean))).sort((a, b) => b.length - a.length)
  if (uniqueTokens.length === 0) return html
  const pattern = new RegExp(`(${uniqueTokens.map(escapeRegExp).join('|')})`, 'gi')
  return html
    .split(/(<[^>]+>|&[a-zA-Z0-9#]+;)/g)
    .map((part) => {
      if (!part || part.startsWith('<') || (part.startsWith('&') && part.endsWith(';'))) {
        return part
      }
      return part.replace(pattern, '<mark class="help-search-mark">$1</mark>')
    })
    .join('')
}

const searchTokens = computed(() =>
  sectionSearch.value
    .trim()
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter(Boolean)
)

const sectionPlainTextIndex = computed<Record<string, string>>(() => {
  const contents = sectionContents.value
  const index: Record<string, string> = {}
  for (const [id, html] of Object.entries(contents)) {
    index[id] = stripHtmlToPlainText(html)
  }
  return index
})

function sectionMatchesTokens(section: DocSection, tokens: string[]): boolean {
  const titleText = section.title.toLocaleLowerCase()
  const bodyText = sectionPlainTextIndex.value[section.id] || ''
  const combined = `${titleText} ${bodyText}`
  return tokens.every((tok) => combined.includes(tok))
}

function filterDocSectionsByQuery(sections: DocSection[], tokens: string[]): DocSection[] {
  if (tokens.length === 0) return sections
  const matched: DocSection[] = []
  for (const section of sections) {
    const selfMatches = sectionMatchesTokens(section, tokens)
    if (section.children) {
      const matchedChildren = filterDocSectionsByQuery(section.children, tokens)
      if (matchedChildren.length > 0) {
        matched.push({ ...section, children: matchedChildren })
      } else if (selfMatches) {
        matched.push(section)
      }
    } else if (selfMatches) {
      matched.push(section)
    }
  }
  return matched
}

const filteredDocSections = computed(() => {
  return filterDocSectionsByQuery(visibleDocSections.value, searchTokens.value)
})

function collectSectionIds(sections: DocSection[], out: Set<string>) {
  for (const section of sections) {
    out.add(section.id)
    if (section.children) collectSectionIds(section.children, out)
  }
}

function findFirstMatchableId(sections: DocSection[]): string | null {
  for (const section of sections) {
    if (sectionContents.value[section.id]) return section.id
    if (section.children) {
      const nested = findFirstMatchableId(section.children)
      if (nested) return nested
    }
  }
  return null
}

const sectionContents = computed<Record<string, string>>(() => ({
  'about': `
    <subtitle>关于</subtitle>
    <img src="/favicon.svg" alt="m7-editor" style="width: 150px; height: 150px;" class="no-select">
    <p>m7-editor是一个面向 M7 / B 站特效弹幕场景的可视化编辑器，由jerryeee开发</p>
    <p><strong>您所在的版本：</strong><kbd>${store.version}</kbd></p>
    <h3>获取帮助</h3>
    <p>按下<code>h</code>随时唤出帮助</p>
    <p>鼠标在左上角图标处悬停以获取快捷键帮助</p>
    <h3>反馈渠道:</h3>
    <ul>
      <li><a href="https://github.com/qmwNEbrVt2233/m7-editor/issues" target="_blank" rel="noopener noreferrer">github issues</a></li>
      <li><a href="https://space.bilibili.com/108382388" target="_blank" rel="noopener noreferrer">bilibili profile</a></li>
      <li>邮箱：1968029490@qq.com</li>
    </ul>
    <p>下载 / 更新 应用请前往：<a href="https://github.com/qmwNEbrVt2233/m7-editor/releases" target="_blank" rel="noopener noreferrer">qmwNEbrVt2233/m7-editor/releases</a></p>
    <p>开源地址：<a href="https://github.com/qmwNEbrVt2233/m7-editor" target="_blank" rel="noopener noreferrer">qmwNEbrVt2233/m7-editor</a></p>
  `,

  'interface-project-manager': nativeRuntime
    ? `
    <subtitle>工程管理</subtitle>
    <img src="./oi2neu10df-92emusioa-2ei1jb.jpg" style="width: 100%;" class="no-select">
    <p style="color: #aaa; font-style: italic;">开启应用时你应该看到这个</p>
    <p>应用会在系统文档中创建一个文件夹，结构如下</p>
    <kbd style="white-space: pre; display: block; width: fit-content; min-width: 140px; max-width: 100%; overflow-x: auto;">└───m7-editor<br>    ├───logs<br>    ├───presets<br>    ├───projects<br>    └───templates</kbd>
    <ul>
      <li>logs用于实时存放日志，每次打开都会创建一个新文件用于记录</li>
      <li>presets为高级创建工具生成规则预设同步目录</li>
      <li>projects是默认的工程创建目录</li>
      <li>templates为模板读取目录</li>
    </ul>

    <h3>编辑工程时（新）</h3>
    <p>使用 ctrl + s 以保存工程</p>
    <p>使用 ctrl + alt + s 在保存的同时备份工程</p>

    <h3>编辑单文件工程时（旧）</h3>
    <p>使用 ctrl + s 手动选择路径保存工程</p>

    <h3>兼容性</h3>
    <p>现版本向下兼容所有版本的工程，可随时转换</p>
  `
    : `
    <subtitle>工程管理（网页版）</subtitle>
    <img src="./oiqywn-eqp-12ugiejb12-0897.png" style="width: 100%;" class="no-select">
    <p>网页版使用浏览器的本地存储（IndexedDB）管理多个工程，可随时新建、切换、重命名或删除工程。</p>
    <ul>
      <li><strong>无文件路径</strong>：网页版不依赖本地目录路径，所有工程以名称进行区分</li>
      <li><strong>不保存媒体文件</strong>：本地工程仅保存弹幕、画布与时间轴配置，不存储视频/音频文件；重新打开工程后可再导入对应媒体</li>
      <li><strong>随时打开</strong>：在编辑器内按下 <code>\`</code> 或点击文件菜单中的「工程管理」即可切换工程</li>
    </ul>

    <h3>保存与导出</h3>
    <ul>
      <li>编辑本地工程时，按下 <code>Ctrl + S</code>（或点击「保存工程」）直接保存到浏览器本地存储</li>
      <li>如需长期备份或迁移到桌面端，可点击文件菜单中的「导出工程」下载 <code>.json</code> 文件</li>
      <li>点击「跳过」可进入单文件模式，沿用旧版单文件导出与本地缓存</li>
    </ul>
  `,

  'interface-create-project': nativeRuntime
    ? `
    <subtitle>新建工程</subtitle>

    <h3 style="margin-top: 0;">基本信息</h3>
    <ul>
      <li><strong>工程名称</strong>：输入工程名称，会自动过滤非法文件名字符（如 <code>&lt; &gt; : " / \\ | ? *</code>）</li>
      <li><strong>创建路径</strong>：选择工程文件夹的父目录，默认为 <code>文档/m7-editor/projects</code></li>
      <li><strong>路径检查</strong>：输入名称和路径后自动检测目标目录是否已存在，存在时显示红色警告且不可创建</li>
    </ul>

    <h3>媒体文件</h3>
    <ul>
      <li><strong>媒体文件路径</strong>：可选，选择视频或音频文件关联到此工程</li>
      <li><strong>复制媒体到工程文件夹中</strong>（默认勾选）：
        <ul>
          <li>勾选时：媒体文件会被复制到工程的 <code>media/</code> 子目录中，工程自包含、便于迁移</li>
          <li>不勾选时：工程仅记录外部文件的引用路径，不复制文件本身</li>
        </ul>
      </li>
    </ul>

    <h3>从已有内容创建</h3>
    <p>提供两种方式将已有数据作为新工程的起点：</p>
    <ul>
      <li><strong>从当前编辑内容创建</strong>（仅非初始化阶段可用）：
        <ul>
          <li>勾选后将当前编辑器中的全部内容导出作为新工程的初始数据</li>
          <li>与"从导入的工程创建"互斥，勾选一个会自动取消另一个</li>
        </ul>
      </li>
      <li><strong>从导入的工程创建</strong>：
        <ul>
          <li>勾选后显示"选择工程文件"按钮，可选取一个 <code>.json</code> 工程文件</li>
          <li>读取该文件的内容作为新工程的初始数据</li>
          <li>适用于从旧工程快速创建新工程、或基于模板工程创建</li>
        </ul>
      </li>
    </ul>

    <h3>描述</h3>
    <ul><li>可选，为工程添加一段文字描述，便于日后识别工程用途</li></ul>

    <h3>文件结构</h3>
    <ul><li>创建工程后会在指定的路径下创建这样一个文件夹</li></ul>
    <kbd style="white-space: pre; display: block; width: 320px">└───PROJECTNAME
    |   project_config.json
    │   PROJECTNAME.json
    │
    ├───backup
    |
    └───media
            PROJECTNAME.* （若选择了复制媒体文件）</kbd>

  <ul><li>文件夹工程配置文件（project_config.json）中的结构：</li></ul>
  <kbd style="display: block; max-width: 320px">{
  version: string,
  name: string,
  createdAt: number,
  lastChangeAt: number,
  lastBackUpAt: number,
  projectFile: string,
  media: {
    name: string,
    useExternalLink: boolean,
    externalPath: string
  },
  description: string
}</kbd>
  `
    : `
    <subtitle>新建工程（网页版）</subtitle>

    <h3 style="margin-top: 0;">基本信息</h3>
    <ul>
      <li><strong>工程名称</strong>：输入工程名称，不能与已有本地工程重名（忽略大小写）</li>
      <li><strong>描述</strong>：可选，为工程添加一段文字描述，便于日后检索与区分</li>
    </ul>

    <h3>从已有内容创建</h3>
    <ul>
      <li><strong>从当前编辑内容创建</strong>（仅非初始化阶段可用）：将当前编辑器中的内容保存为一个新的本地工程（不包含媒体文件）</li>
      <li><strong>从导入的工程创建</strong>：选择一个本地 <code>.json</code> 工程文件，将其内容导入为新的本地工程</li>
    </ul>
  `,

  'interface-edit-project-info': nativeRuntime
    ? `
    <subtitle>编辑现有工程信息</subtitle>
    <p>在工程列表中每个工程项右侧有"编辑"按钮，点击后展开编辑面板，可修改以下内容：</p>

    <h3>重命名工程</h3>
    <ul>
      <li>修改"工程名称"字段即可重命名</li>
      <li>后端会自动同步执行以下操作：
        <ul>
          <li>重命名工程文件夹</li>
          <li>重命名工程 <code>.json</code> 项目文件</li>
          <li>更新工程配置中的文件名记录</li>
          <li>更新应用注册列表</li>
        </ul>
      </li>
      <li>若目标名称已存在则报错，不会覆盖已有工程</li>
    </ul>

    <h3>编辑描述</h3>
    <ul>
      <li>直接在"描述"文本框中修改工程的描述信息</li>
      <li>描述会显示在工程列表的每个工程项中</li>
    </ul>

    <h3>移动工程位置</h3>
    <ul>
      <li>在"移动到新路径"中输入目标父目录，或点击"选择"按钮选取</li>
      <li>留空则不移动</li>
      <li>后端会将整个工程文件夹移动到新位置，并在应用注册列表中更新路径</li>
      <li>若目标路径已存在同名文件夹则报错</li>
      <li>支持与重命名同时进行，先重命名再移动</li>
    </ul>

    <h3>媒体链接方式切换</h3>
    <p>通过下拉菜单可选择两种模式：</p>
    <ul>
      <li><strong>内部复制（默认）</strong>：
        <ul>
          <li>媒体文件存放在工程的 <code>media/</code> 子目录中</li>
          <li>切换到此模式时，若之前是外部链接，会自动将外部文件复制到工程内</li>
          <li>工程自包含，适合迁移和备份</li>
        </ul>
      </li>
      <li><strong>外部链接</strong>：
        <ul>
          <li>仅记录外部文件的路径引用，不复制文件</li>
          <li>切换到此模式时需指定外部媒体文件路径</li>
          <li>若之前是内部复制模式，切换后会自动删除工程内的媒体副本</li>
          <li>适合多个工程共享同一媒体文件的场景</li>
        </ul>
      </li>
    </ul>

    <h3>媒体缺失警告</h3>
    <ul>
      <li>工程列表会自动检测媒体文件是否存在</li>
      <li>若工程配置了媒体但文件不存在（路径失效、文件被移动或删除），工程项会显示 <strong>⚠️ 警告图标 </strong>和提示</li>
      <li>加载此类工程时，会额外弹出警告对话框，提醒用户媒体文件缺失</li>
      <li>可通过重新指定正确的媒体路径来修复</li>
    </ul>

    <h3>自动清理失效工程</h3>
    <ul>
      <li>每次刷新工程列表时，应用会自动检测注册的工程路径是否仍然有效</li>
      <li>若工程目录已被手动删除或 <code>project_config.json</code> 丢失，该注册项会被自动移除</li>
    </ul>
  `
    : `
    <subtitle>编辑现有工程信息（网页版）</subtitle>
    <p>在本地工程列表中点击工程右侧的「编辑」按钮，可修改以下信息：</p>
    <ul>
      <li><strong>重命名工程</strong>：修改工程名称，若与其他本地工程重名则会提示错误</li>
      <li><strong>编辑描述</strong>：更新工程描述信息，方便搜索与识别</li>
    </ul>
    <h3>删除工程</h3>
    <p>点击工程右侧的「删除」按钮会将其从浏览器本地存储永久移除；如仍需保留，请提前导出工程 JSON。</p>
  `,

  'interface-file': `
    <subtitle>顶边栏与文件操作</subtitle>
    <p>顶边栏集中提供高频播放、文件、工具入口与独立设置面板开关（<kbd>Ctrl + ,</kbd>）：</p>
    <ul>
      <li><strong>播放 / 暂停</strong>（<kbd>Space</kbd>）</li>
      <li><strong>导入媒体</strong></li>
      <li><strong>保存工程 / 保存并备份</strong>（<kbd>Ctrl + S</kbd> / <kbd>Ctrl + Alt + S</kbd>）</li>
      <li><strong>导出 XML</strong>：直接打开设置面板的「XML 导出与体检」页签（<kbd>Ctrl + Shift + K</kbd>），配置比例导出 / +50ms 并完成规范体检后一键导出</li>
      <li><strong>导出视频</strong></li>
      <li><strong>更多 ▾</strong>：导入字幕/工程（<kbd>Ctrl + Shift + I</kbd>）、导出 BAS（<kbd>Ctrl + Shift + B</kbd>）、以及单文件模式下的工程/XML 导入与本地缓存操作</li>
      <li><strong>工具 ▾</strong>：汇总全部独立窗口工具——高级创建工具（<kbd>Ctrl + ;</kbd>）、字符字/字符画生成器（<kbd>Ctrl + '</kbd>）、动画烘焙器（<kbd>Ctrl + B</kbd>）、弹幕模板管理器（<kbd>'</kbd>）、特殊字符输入面板（<kbd>Ctrl + /</kbd>）、历史快照面板（<kbd>Ctrl + Shift + H</kbd>）、工程大纲（<kbd>Ctrl + F</kbd>）与工程管理（<kbd>\`</kbd>）</li>
      <li><strong>⚙ 设置</strong>（<kbd>Ctrl + ,</kbd>）：打开独立的分栏设置面板（常规与编辑、播放器与渲染、时间轴与辅助、XML 导出与体检）</li>
      <li><strong>快捷键搜索</strong>：悬停左上角 Logo 呼出快捷键浮层，支持实时关键词搜索与过滤</li>
    </ul>
  `,

  'interface-config': `
    <subtitle>常规与编辑（设置面板）</subtitle>
    <p>点击顶边栏 <code>⚙ 设置</code> 或按 <kbd>Ctrl + ,</kbd> 打开独立设置面板，在「常规与编辑」页签中配置以下参数：</p>
    <table class="help-table">
      <thead><tr><th>功能</th><th>默认值</th></tr></thead>
      <tbody>
        <tr><td>配置播放头移动步长</td><td>16.666667（/60）</td></tr>
        <tr><td>配置新建弹幕的默认生存时间</td><td>1000</td></tr>
        <tr><td>maxLayer 最大层数</td><td>100</td></tr>
        <tr><td>自动保存间隔</td><td>60 秒（支持关闭 / 30s / 60s / 180s）</td></tr>
      </tbody>
    </table>
    <h3>功能详解</h3>
    <p>配置播放头移动步长</p>
    <ul><li>此选项用于定义单独按下左右方向键时播放头移动距离（ms），使用<code>/帧数</code>快速以帧数设置（面板内置 24/30/60/120fps 快捷按钮）</li></ul>
    <p>配置新建弹幕的默认生存时间</p>
    <ul><li>设置使用<code>;</code>创建弹幕时的默认生存时间，可使用<code>*倍率</code>设置相对移动步长的倍率</li></ul>
    <p>maxLayer 最大层数</p>
    <ul><li>设置轨道数量，此选项影响自动分配层级的上限</li></ul>
    <p>自动保存间隔</p>
    <ul><li>仅当工作区存在未保存更改时按设定间隔将恢复快照写入浏览器 IndexedDB（不可用时自动回退至 localStorage）；显式保存或导出工程后自动清除，并在异常退出后重新进入编辑器时弹出非阻塞恢复横幅</li></ul>
    <p>播放头移动步长、新建弹幕生存时间和自动保存间隔等会自动保存为全局设置；应用中保存在应用配置目录的 <code>config.json</code>，网页版保存在浏览器本地存储。预览渲染模式随工程保存在工程的播放器设置中。</p>
  `,

  'interface-player': `
    <subtitle>播放器</subtitle>
    <table class="help-table">
      <thead><tr><th>功能</th><th>默认值</th></tr></thead>
      <tbody>
        <tr><td>Screen Width</td><td>800</td></tr>
        <tr><td>Screen Height</td><td>450</td></tr>
        <tr><td>缩放</td><td>自动分配（百分比）</td></tr>
        <tr><td>预览渲染</td><td>浏览器 DOM</td></tr>
        <tr><td>播放倍速</td><td>1x（支持 0.25x ~ 4x）</td></tr>
      </tbody>
    </table>
    <h3>功能详解</h3>
    <p>播放器宽高：单位像素</p>
    <p>播放器缩放：单位百分比</p>
    <p>预览渲染（随工程保存在播放器设置中，视频导出默认跟随此设置）</p>
    <ul>
      <li><code>浏览器 DOM</code>：默认模式，使用优化后的对象池化原生 DOM 渲染，在小字号字间距、回退字体、描边与 3D 透视上与默认 DOM 离屏视频导出及工具栏测量完全一致</li>
      <li><code>WebGL2</code>：使用 GPU 纹理图集与实例化批处理，超高密度场景预览帧率更高，且与开启 WebGL 时的视频导出一致；当环境不支持 WebGL2 时会自动回退到浏览器 DOM 渲染</li>
    </ul>
    <p>播放倍速</p>
    <ul><li>位于预览画面下方状态栏，可在有或无背景媒体时独立调节实时预览倍速；点击"倍速"按钮可快速恢复 1x</li></ul>
  `,

  'interface-preprocess': `
    <subtitle>预处理</subtitle>
    <p>预处理项按职责分布在设置面板（<kbd>Ctrl + ,</kbd>）的两个页签中：</p>
    <table class="help-table">
      <thead><tr><th>功能</th><th>所在位置</th><th>默认值</th></tr></thead>
      <tbody>
        <tr><td>允许负值</td><td>设置 → 常规与编辑</td><td>不勾选</td></tr>
        <tr><td>对导入 XML 进行 -50ms 处理</td><td>设置 → 常规与编辑</td><td>勾选</td></tr>
        <tr><td>XML 按百分比导出</td><td>设置 → XML 导出与体检</td><td>不勾选</td></tr>
        <tr><td>对导出 XML 进行 +50ms 处理</td><td>设置 → XML 导出与体检</td><td>勾选</td></tr>
      </tbody>
    </table>
    <h3>功能详解</h3>
    <p>允许负值</p>
    <ul><li>勾选后所有因负值导致的钳制都不会发生</li></ul>
    <p>XML 按百分比导出</p>
    <ul><li>勾选后坐标参数在导出时自动根据设置的播放器宽高计算为百分比定位格式，并实时在「XML 导出与体检」页签中校验坐标是否越界</li></ul>
    <p>对导入 XML 进行 -50ms 处理</p>
    <ul><li>勾选后在导入 XML 弹幕文件时将生存时间 -50ms</li></ul>
    <p>对导出 XML 进行 +50ms 处理</p>
    <ul><li>勾选后在导出 XML 弹幕文件时将生存时间 +50ms</li></ul>
  `,

  'interface-assistant': `
    <subtitle>时间轴与辅助（设置面板）</subtitle>
    <p>在设置面板（<kbd>Ctrl + ,</kbd>）的「时间轴与辅助」页签中可统一配置音频可视化、BPM 节拍、A-B 循环与标记管理；动画烘焙器、历史快照与工程大纲直接位于顶边栏快捷按钮区：</p>
    <table class="help-table">
      <thead><tr><th>功能</th><th>默认值</th></tr></thead>
      <tbody>
        <tr><td>使用弹幕颜色渲染弹幕块</td><td>不勾选</td></tr>
        <tr><td>显示频谱图</td><td>不勾选</td></tr>
        <tr><td>频谱图上色选项</td><td>默认彩色</td></tr>
        <tr><td>自定义颜色（在上色选项为自定义时显示）</td><td>#00bbff</td></tr>
        <tr><td>显示音频波形</td><td>不勾选</td></tr>
        <tr><td>音频波形自定义颜色（开启音频波形时显示）</td><td>#64B5F6</td></tr>
        <tr><td>BPM 节拍 / A-B 循环 / 时间轴标记</td><td>默认关闭</td></tr>
      </tbody>
    </table>
    <h3>功能详解</h3>
    <p>使用弹幕颜色渲染弹幕块</p>
    <ul><li>勾选后时间轴中的弹幕块颜色渲染为弹幕实际颜色</li></ul>
    <p>显示频谱图与音频波形</p>
    <ul>
      <li>勾选<strong>显示频谱图</strong>或<strong>显示音频波形</strong>后，在轨道背景中渲染音频频谱/时域波形（二者可共存并分别自定义颜色）</li>
      <li>同页提供完整的 <strong>BPM 节拍网格（含 Tap 测速）</strong>、<strong>A-B 循环播放</strong> 与 <strong>时间轴标记列表</strong> 管理；BPM 或 A-B 循环开启时，顶边栏设置按钮旁会显示快捷状态胶囊</li>
    </ul>
    <p>独立窗口工具统一入口</p>
    <ul><li>顶边栏「工具 ▾」下拉菜单集中收纳高级创建工具、字符字/字符画生成器、动画烘焙器、弹幕模板管理器、特殊字符输入面板、历史快照面板、工程大纲与工程管理</li></ul>
  `,

  'interface-editor': `
    <subtitle>编辑面板</subtitle>
    <p>选中一条或多条弹幕后，可以直接编辑以下属性：</p>
    <ul>
      <li><strong>Layer</strong> - 弹幕所在层级</li>
      <li><strong>开始时间</strong> - 弹幕出现的时间点</li>
      <li><strong>文本内容</strong> - 弹幕显示的文字</li>
      <li><strong>字体</strong> - 弹幕使用的字体</li>
      <li><strong>字号</strong> - 弹幕字体大小</li>
      <li><strong>颜色</strong> - 弹幕颜色</li>
      <li><strong>描边</strong> - 弹幕描边设置</li>
      <li><strong>起点 / 终点坐标</strong> - 弹幕移动路径</li>
      <li><strong>Z 轴 / Y 轴旋转</strong> - 弹幕旋转角度</li>
      <li><strong>起止透明度</strong> - 弹幕淡入淡出效果</li>
      <li><strong>生存时间</strong> - 弹幕显示总时长</li>
      <li><strong>运动时间</strong> - 弹幕移动动画时长</li>
      <li><strong>延迟</strong> - 弹幕出现延迟</li>
      <li><strong>缓动方式</strong> - 动画缓动函数</li>
    </ul>

    <h3>数值表达式支持</h3>
    <p>数值字段支持直接赋值、增量和倍率运算，也支持随机范围，并可批量应用：</p>
    <p><strong>直接赋值：</strong><code>1000</code></p>
    <p><strong>四则运算：</strong><code>+100</code>、<code>-50</code>、<code>*2</code>、<code>/2</code></p>
    <p><strong>随机赋值范围：</strong><code>r+50</code>、<code>r-30</code>、<code>r100</code></p>
    <p><strong>数学表达式：</strong>需要根据每条弹幕当前字段计算时，在表达式前加 <code>$</code>，例如 <code>$startTime + duration / 2</code>。表达式使用 math.js 求值，支持括号、乘方和函数；可用变量包括所有数值字段。批量编辑时会针对每条弹幕分别计算。</p>
    <p><strong>可用变量（可识别名称）：</strong></p>
    <p>layer、startTime、size、startX、startY、endX、endY、zRotate、yRotate、opacityFrom、opacityTo、duration、moveDuration、delay</p>
    <p><strong>可用函数：</strong></p>
    <p>本项目当前版本基于math.js的表达式解析引擎，支持几乎所有标准函数</p>

    <h3>多选时的不同值</h3>
    <p>所选弹幕的文本、字体、描边或缓动方式不同时，编辑面板会显示“不一致”状态；输入或选择新值后，该值会应用到所有选中弹幕。</p>

    <h3>颜色字段</h3>
    <ul>
      <li>普通十六进制颜色：<code>#FFFFFF</code></li>
      <li>不带 # 的颜色：<code>FFFFFF</code></li>
      <li>Alpha 混合格式：<code>目标颜色@ALPHA值 -> 例：FFFFFF@0.5</code></li>
    </ul>
  `,

  'interface-template-manager': `
    <subtitle>模板管理器</subtitle>
    <img src="./zjih13u7128nsjuwio2w.jpg" style="width: 100%;" class="no-select">
    <p>按 <kbd>'</kbd> 打开或关闭模板管理器；打开后按 <kbd>Escape</kbd> 也可关闭</p>

    <h3>管理模板</h3>
    <ul>
      <li><strong>从选中弹幕创建</strong>：先在编辑器中选择弹幕，再创建模板</li>
      <li><strong>编辑模板</strong>：修改名称或 JSON 弹幕数组。内容必须是有效且非空的弹幕数组，保存时会检查格式。</li>
      <li><strong>插入</strong>：将所选模板中的弹幕加入当前工程，自动分配新 ID、将最早的开始时间对齐到播放头并分配轨道；缺少生存时间时使用设置中的默认值。</li>
      <li><strong>删除</strong>：删除当前选中的模板。</li>
      <li><strong>使用选中的模板代替默认创建弹幕</strong>：启用后，使用 <kbd>;</kbd> 新建弹幕会采用选中模板。</li>
    </ul>

    <h3>保存位置</h3>
    <ul>
      <li>桌面应用将模板保存到 <code>文档/m7-editor/templates</code>。</li>
      <li>网页版将模板保存到浏览器本地存储。</li>
      <li>选中的模板和“代替默认创建弹幕”选项会作为全局设置保存。</li>
    </ul>

    <h3>快捷键</h3>
    <p>模板管理器打开且焦点不在输入框时，可使用 <kbd>C</kbd> 从选中弹幕创建、<kbd>R</kbd> 刷新列表、<kbd>Delete</kbd> 删除、<kbd>Enter</kbd> 插入、<kbd>S</kbd> 保存当前模板。</p>
  `,

  'interface-tools-list': `
    <subtitle>一般工具</subtitle>
    <p>选中弹幕后可点击工具栏中的图标快捷操作，所有功能均支持批量操作。</p>

    <h3>拾取定位工具（ 1 ）</h3>
    <ul>
      <li>点击工具图标后可在屏幕中单击任意位置将坐标应用</li>
      <li>点击其他位置视为放弃</li>
      <li>支持选择作用范围</li>
    </ul>

    <h3>垂直（2）/水平（3） 居中工具</h3>
    <ul>
      <li>支持 Z 轴旋转</li>
      <li><strong>不支持 Y 轴翻转</strong>，若有 Y 轴翻转会导致偏移，不建议使用</li>
      <li>支持选择作用范围</li>
      <li>若弹幕坐标经处理后小于 0 则弹窗提醒并钳至 0（勾选"允许负值"则不执行此操作）</li>
    </ul>

    <h3>SEB 模式（ 0 ）</h3>
    <p>拾取定位工具、水平居中工具、垂直居中工具提供三个模式选项：</p>
    <ul>
      <li><strong>S（Start）</strong>：作用于起始坐标</li>
      <li><strong>E（End）</strong>：作用于结束坐标</li>
      <li><strong>B（Both）</strong>：作用于起始与结束坐标（默认）</li>
    </ul>

    <h3>垂直（5）/水平（4） 镜像工具</h3>
    <ul>
      <li>若弹幕坐标经处理后小于 0 则弹窗提醒并钳至 0（勾选"允许负值"则不执行此操作）</li>
    </ul>

    <h3>坐标转换工具</h3>
    <ul>
      <li><strong>将起始坐标应用至结束坐标</strong>（ Ctrl + ArrowDown ）</li>
      <li><strong>将结束坐标应用至起始坐标</strong>（ Ctrl + ArrowUp ）</li>
      <li><strong>互换结束与起始坐标</strong>（ 6 ）</li>
    </ul>

    <h3>Z 轴旋转计算工具（ 7 ）</h3>
    <p>通过起始/结束坐标计算 Z 轴旋转角度，使旋转角度与运动方向一致</p>

    <h3>行分隔工具（ 8 ）</h3>
    <ul>
      <li>将有换行的弹幕拆分为多条弹幕</li>
      <li>自动进行 Layer 避让</li>
      <li>支持 Z 轴旋转，<strong>不支持 Y 轴翻转</strong>，若有 Y 轴翻转会导致偏移，不建议使用</li>
    </ul>

    <h3>字分隔工具（ 9 ）</h3>
    <ul>
      <li>拆分为单个字符</li>
      <li>自动进行 Layer 避让</li>
      <li>支持 Z 轴旋转，<strong>不支持 Y 轴翻转</strong>，若有 Y 轴翻转会导致偏移，不建议使用</li>
    </ul>

    <h3>时间分割工具（ \\ ）</h3>
    <p>以当前播放时间分割选中弹幕。</p>

    <h3>高级工具（ / ）</h3>
    <p>展开高级工具面板</p>
  `,

  'interface-advanced-tools': `
    <subtitle>高级工具</subtitle>

    <h3 style="margin-top: 0;">描边工具</h3>
    <ul>
      <li>在选中弹幕周围 8 个方向生成 8 条弹幕</li>
      <li>可选择描边宽度（单位：像素）</li>
      <li>可设置描边颜色</li>
      <li>自动进行 Layer 避让</li>
      <li>若新建弹幕坐标有小于 0 的则弹窗提醒并钳至 0（勾选"允许负值"则不执行此操作）</li>
    </ul>

    <h3>计算工具</h3>
    <p><strong>目标角度解析：</strong></p>
    <ol>
      <li>留空则使用选中弹幕自身的 ZRotate 参数作为目标角度</li>
      <li>输入<code>+/-数字</code>则以弹幕自身 ZRotate 值 +/- 数值计算相对目标角度</li>
      <li>仅输入数字则直接以输入值作为目标角度</li>
    </ol>
    <p><strong>长度应用工具：</strong>通过起始坐标、输入的长度以及设置的目标角度计算结束坐标，需点击"应用"应用更改。</p>
    <p><strong>锁定角度功能：</strong>勾选后在修改结束坐标 X/Y 时会根据设置的目标角度计算另一个 X/Y 坐标，结果钳至 0~10000，支持批量操作。</p>

    <h3>命令工具</h3>
    <p><strong>可用于计算与筛选的字段（名称）：</strong></p>
    <p>layer、startTime、size、startX、startY、endX、endY、zRotate、yRotate、opacityFrom、opacityTo、duration、moveDuration、delay</p>
    <p><strong>仅筛选时可用的字段（名称）：</strong></p>
    <p>id、text、font、color、stroke、easing</p>

    <p><strong>赋值计算命令：</strong></p>
    <ul>
      <li>格式：<code>被赋值字段名 = 赋值计算式</code>（支持四则运算、其他字段作为变量）</li>
      <li>支持用 <code>;</code> 分隔设置多个赋值规则</li>
      <li>特殊赋值规则 upset：<code>字段名 = upset</code>，在选中弹幕范围内打乱所选字段，此方法单独定义，不可插入计算式</li>
    </ul>

    <p><strong>选择筛选命令：</strong></p>
    <ul>
      <li>命令类型声明 <code>/s</code></li>
      <li>规则列表（或）使用 <code>;</code> 分隔，筛选规则（与）使用 <code>,</code> 分隔；任意单条规则前可加 <code>!</code> 取反（如 <code>!group:"'背景'"</code>、<code>!selecting</code>）</li>
      <li>关键字条件：<code>all</code>（全选）、<code>none</code>（清空选择）、<code>selecting</code>（保持当前选择）</li>
      <li>单个筛选规则格式：<code>筛选字段名:"规则"</code>（双引号内多个条件用 <code>,</code> 表示或）</li>
      <ul>
        <li><code>id</code> 与数值字段（含计算字段 <code>endTime</code> = <code>startTime + duration</code>）统一支持：单个数值/表达式（如 <code>"7"</code>）、闭区间（<code>"1~3"</code> / <code>"1000~5000"</code>）、半开区间（<code>"10~"</code> / <code>"~5000"</code>）</li>
        <li>正则表达式：<code>"&lt;^Hello.*$&gt;"</code></li>
        <li>严格字符串匹配：<code>"'匹配值'"</code>（非数字字符串 ID 或文本精确匹配）</li>
        <li><code>group</code> / <code>groupId</code>：按编组名或 ID 筛选，额外支持 <code>none</code>（未编组）与 <code>any</code>（已编组）</li>
        <li><code>track</code>（或 <code>trackName</code>）：按轨道显示名（自定义名或 <code>L1</code>/<code>L2</code>…）精确或正则筛选</li>
        <li><code>stroke</code> / <code>trackLocked</code> / <code>trackHidden</code> / <code>trackSolo</code> / <code>trackVisible</code> 支持直接写 <code>true</code>/<code>false</code>；<code>easing</code> 支持直接写 <code>speedup</code>/<code>speeddown</code></li>
      </ul>
    </ul>
    <ul><li><strong>例：</strong><kbd>/s id:"1~3,7,19"; startTime:"1000~56000,300",text:"<^sample>",!group:"'背景'"; size:"127"</kbd></li></ul>

    <p><strong>命令增强特性：</strong></p>
    <ul>
      <li><strong>命令历史持久化</strong>：自动记录最近执行的 50 条命令；在命令框首行/末行按 <kbd>↑</kbd> / <kbd>↓</kbd> 快速翻阅，或点击「历史」按钮查看列表</li>
      <li><strong>智能自动补全</strong>：输入字段名、<code>/s</code>、<code>upset</code> 或数学函数时自动弹出补全菜单，按 <kbd>Tab</kbd> 或鼠标点击一键填入</li>
      <li><strong>收藏 / 置顶命令</strong>：点击「★ 收藏」为常用命令命名并固定为快捷标签；点击标签回填、点击 <code>▶</code> 立即执行、右键或点击 <code>×</code> 移除</li>
    </ul>
  `,

  'interface-timeline': `
    <subtitle>时间轴区域</subtitle>
    <ul>
      <li>显示多层轨道（层数可自定，默认 100 层），左侧提供可折叠的轨道管理栏</li>
      <li>可拖动播放头</li>
      <li>可拖动弹幕块位置</li>
      <li>可拉伸弹幕块左右边界以修改时间范围</li>
      <li>支持 <kbd>Ctrl</kbd> 框选与多选</li>
      <li>支持时间轴缩放</li>
      <li>支持播放头与视图快速平移</li>
      <li>支持顶部拖拽调整时间轴区域高度</li>
      <li>支持在拖动弹幕时快捷移动视图</li>
      <li>使用 <kbd>O</kbd> 键调整轨道透明度</li>
      <li>按下 <kbd>P</kbd> 键时隐藏轨道</li>
      <li>支持时间轴标记、BPM 节拍网格与吸附、A-B 循环播放以及音频波形图层（详见子章节）</li>
    </ul>
  `,

  'interface-timeline-rhythm': `
    <subtitle>标记、BPM 节拍、A-B 循环与波形</subtitle>
    <p>为踩点、卡拍和段落精修提供一整套时间轴节奏增强工具，全部状态均自动随工程 JSON 向下兼容持久化保存。</p>

    <h3>时间轴标记（Markers）</h3>
    <ul>
      <li><strong>添加与快速编辑</strong>：按 <kbd>M</kbd> 在当前播放头添加标记；若播放头 50ms 范围内已存在标记，再次按 <kbd>M</kbd> 会直接弹出该标记的快速编辑浮层</li>
      <li><strong>快速跳转</strong>：按 <kbd>,</kbd> 跳转到上一个标记，按 <kbd>.</kbd> 跳转到下一个标记</li>
      <li><strong>标尺交互</strong>：标记会以彩色旗标形式显示在时间轴标尺上，并向下投射柔和的垂直辅助线；点击旗标可跳转播放头并弹出编辑浮层（支持修改标签、精确毫秒时间、预设/自定义颜色及删除），按住水平拖动可直接调整标记时间</li>
      <li><strong>标记管理面板</strong>：在顶边栏「辅助 → 标记」中可集中查看、跳转、编辑或清空全部标记</li>
      <li><strong>自动参与吸附</strong>：拖动或缩放弹幕块以及拖动 A-B 循环手柄时，时间轴会自动将标记点纳入吸附目标</li>
    </ul>

    <h3>BPM 节拍网格、分段变速（Tempo Map）与吸附</h3>
    <ul>
      <li><strong>开关快捷键</strong>：按 <kbd>G</kbd> 键快速显示或隐藏 BPM 节拍网格，在设置面板（<kbd>Ctrl + ,</kbd>）的「时间轴与辅助」中统一配置</li>
      <li><strong>可变 BPM 与分段拍号</strong>：支持任意数量的变速段（按起点时间自动升序排列），每段可独立设定起点时间（首段支持负值偏移以对齐提前起拍，后续段均 ≥ 0）、BPM（20~400，支持小数）、每小节拍数（2~12，如 4/4、3/4、6/8）、拍内细分（1 / 2 / 4 / 8）及可选段名；向下兼容旧工程的单 BPM 配置</li>
      <li><strong>标尺变速旗标与连续小节号</strong>：存在多段或命名段时，时间轴标尺自动渲染青色变速旗标（如 <code>♩160 3/4 副歌</code>）与高亮分界线，单击跳转、双击直达设置；小节号跨变速段自动衔接且自适应防重叠</li>
      <li><strong>Tap Tempo 测速</strong>：在设置面板点击「Tap 测速」按钮跟随音乐节奏连续点击，系统会自动测算并更新<strong>当前播放头所在分段</strong>的 BPM</li>
      <li><strong>自适应密度与跨段吸附</strong>：各变速段按自身 BPM 独立决定可见的细分/拍/小节密度；开启「吸附节拍线」后，拖动或调整弹幕块、标记和 A-B 手柄时会自动跨段吸附到最近的节拍线或变速分界点</li>
    </ul>

    <h3>A-B 循环播放</h3>
    <ul>
      <li><strong>快捷键</strong>：按 <kbd>Shift + I</kbd> 将当前播放头设为循环起点 A，按 <kbd>Shift + O</kbd> 设为终点 B（若 A ≥ B 或 B ≤ A 将自动交换或修正区间），按 <kbd>L</kbd> 开启或关闭 A-B 循环播放</li>
      <li><strong>标尺可视区间</strong>：设置区间后标尺上方会显示 A-B 高亮区域与可拖动的 <code>A</code> / <code>B</code> 左右手柄，双击区间条也可快速切换启用状态</li>
      <li><strong>无缝音画同步</strong>：启用循环并播放至终点 B 时，播放引擎会自动无缝跳回起点 A 并同步音视频预览与弹幕渲染</li>
    </ul>

    <h3>音频波形图层</h3>
    <ul>
      <li>在顶边栏「辅助」菜单勾选<strong>显示音频波形</strong>，即可通过 Web Audio API 解码当前导入媒体的音轨并在轨道后方绘制时域波形</li>
      <li>内置多级最小/最大峰值金字塔缓存，无论缩放到整首歌还是单帧细节均能保持 60fps 流畅渲染，且不会阻塞主线程</li>
      <li>支持自定义波形颜色，并可与音频频谱图安全共存；当媒体无音轨或切换工程时自动安全清理资源</li>
    </ul>

    <h3>快捷键速览</h3>
    <table class="help-table">
      <thead><tr><th>快捷键</th><th>功能</th></tr></thead>
      <tbody>
        <tr><td>M</td><td>在播放头添加标记（50ms 内已有标记则打开快速编辑）</td></tr>
        <tr><td>,</td><td>跳转到上一个标记</td></tr>
        <tr><td>.</td><td>跳转到下一个标记</td></tr>
        <tr><td>G</td><td>开启 / 关闭 BPM 节拍网格</td></tr>
        <tr><td>Shift + I</td><td>将当前播放头设为 A-B 循环起点 A</td></tr>
        <tr><td>Shift + O</td><td>将当前播放头设为 A-B 循环终点 B</td></tr>
        <tr><td>L</td><td>开启 / 关闭 A-B 循环播放</td></tr>
      </tbody>
    </table>
  `,

  'interface-track-workflow': `
    <subtitle>轨道管理、编组与工作流</subtitle>

    <h3 style="margin-top: 0;">轨道头管理（命名 / 颜色 / 隐藏 / 独奏 / 锁定）</h3>
    <p>时间轴左侧提供可折叠的轨道管理栏，与虚拟滚动轨道严格行对齐：</p>
    <ul>
      <li><strong>轨道命名与标记色</strong>：默认显示 <code>L1</code>、<code>L2</code>…，<strong>双击轨道名</strong>可内联重命名；点击左侧小圆点可为轨道分配颜色标记。</li>
      <li><strong>隐藏与独奏</strong>：通过轨道栏的眼睛/耳机图标切换，实时作用于 <strong>WebGL2 与 DOM 预览渲染</strong>。若任意轨道开启「独奏」，则仅渲染开启独奏且未隐藏的轨道；否则渲染全部未隐藏轨道。<em>注意：隐藏/独奏仅影响实时预览，不会过滤 XML 导出。</em></li>
      <li><strong>锁定</strong>：通过轨道栏的锁形图标切换，已锁定轨道在时间轴上以斜纹与虚线边框标识；拖动、缩放、层移、编辑或删除锁定轨道上的弹幕会被拦截并给出清晰提示，单击锁定弹幕仅选中而不会误拖动。</li>
      <li><strong>顶栏一键复位</strong>：轨道栏顶部提供折叠按钮以及「取消全部隐藏」「取消全部独奏」「取消全部锁定」快捷开关。</li>
    </ul>

    <h3>逻辑弹幕编组</h3>
    <ul>
      <li><strong>创建编组</strong>：选中至少 2 条弹幕后按 <kbd>Ctrl + G</kbd> 创建逻辑编组并自动分配区分色；若弹幕原属其他编组会自动迁出并保持结构整洁。</li>
      <li><strong>取消编组</strong>：选中已编组弹幕按 <kbd>Ctrl + Shift + G</kbd> 移出或解散编组。</li>
      <li><strong>时间轴联动选择</strong>：已编组弹幕顶部带有组色标识条；单击任意成员自动选中整组，按住 <kbd>Alt</kbd> 单击可单独选中该条成员。</li>
      <li><strong>派生操作继承</strong>：对已编组弹幕执行<strong>行分隔 / 字分隔 / 时间分割</strong>或<strong>描边工具</strong>时，新生成的派生弹幕会自动加入源弹幕所在的编组。</li>
      <li><strong>自动清理</strong>：删除弹幕时自动从编组中清理已失效 ID，成员不足 2 条的空/单条编组自动解散。</li>
      <li><strong>快捷管理</strong>：可在编辑面板顶部或工程大纲抽屉中直接重命名编组、切换组色、全选整组或解散编组。</li>
    </ul>

    <h3>自动保存与崩溃恢复</h3>
    <ul>
      <li>在设置面板（<kbd>Ctrl + ,</kbd>）的「常规与编辑」中可设定自动保存间隔（默认 <code>60 秒</code>，支持 <code>关闭 / 30s / 60s / 180s</code>），该选项自动持久化到全局设置，并实时显示上次自动保存时间。</li>
      <li>仅当工作区存在未保存更改时，才会将轻量恢复快照写入浏览器 <code>IndexedDB</code>（不可用时自动回退到 <code>localStorage</code>）。</li>
      <li>用户显式保存工程或导出工程 JSON 后，恢复快照会自动清除；若发生意外关闭，下次进入应用时顶部会弹出非阻塞恢复横幅，可选择<strong>恢复上次未保存进度</strong>或<strong>忽略并清除</strong>。</li>
    </ul>
  `,

  'interface-history-outline': `
    <subtitle>历史快照与工程大纲</subtitle>

    <h3 style="margin-top: 0;">可视化历史快照面板（Ctrl + Shift + H）</h3>
    <ul>
      <li>通过顶边栏「工具 → 历史快照面板」或快捷键 <kbd>Ctrl + Shift + H</kbd> 打开，<kbd>Escape</kbd> 关闭。</li>
      <li>按时间顺序列出完整增量快照栈，展示序号、操作描述、相对时间与时钟时间，以及变更摘要徽章（<code>+N 新增</code> / <code>~M 修改</code> / <code>-K 删除</code>）。</li>
      <li>面板内提供<strong>撤销</strong>、<strong>重做</strong>与排序方向切换按钮；<strong>点击任意历史快照即可直接跳转到该状态</strong>，同时保持增量 diff 基准完整，后续继续编辑会自动创建新分支。</li>
    </ul>

    <h3>工程大纲与搜索抽屉（Ctrl + F）</h3>
    <ul>
      <li>通过顶边栏「工具 → 工程大纲」或快捷键 <kbd>Ctrl + F</kbd> 打开，<kbd>Escape</kbd> 关闭。</li>
      <li>采用虚拟滚动表格高速展示全部弹幕的 ID、轨道（含自定义名与锁/隐标记）、编组色点、开始时间、时长、文本、字号、颜色与起止坐标（<code>S → E</code>）。</li>
      <li><strong>即时搜索与筛选</strong>：支持普通文本与正则表达式（<code>.*</code>）检索，支持按轨道、按编组（或未编组）以及「仅可见轨道」组合筛选。</li>
      <li><strong>多列排序与联动定位</strong>：点击表头可按 ID、开始时间、轨道、时长、字号、文本升/降序排列；点击行自动选中弹幕并将播放头跳转至其开始时间（<kbd>Ctrl + 点击</kbd> 切换多选）。</li>
      <li><strong>批量快捷操作</strong>：顶栏提供「定位选中项」「全选筛选结果」「删除筛选结果」按钮，顶部编组条支持一键创建/重命名/变色/解散编组。</li>
    </ul>
  `,

  'interface-creation': `
    <subtitle>高级创建工具</subtitle>
    <img src="./zney812dm21ey890523-18297.jpg" style="width: 100%;" class="no-select">

    <h3>预备弹幕数据与实时预览</h3>
    <ul>
      <li>内置<strong>实时画面预览画布</strong>，直接遵循设置中的<strong>实时预览渲染引擎（WebGL2 / 浏览器 DOM）</strong>，与主播放器渲染保持一致；与 JSON 编辑框支持<code>双栏 / 仅画面 / 仅 JSON</code>切换及放大收起，支持时间轴动画播放（按 <kbd>Space</kbd> 播放/暂停）、<strong>全量静态全览</strong>、<strong>运动轨迹线</strong>以及半透明叠加<strong>工程已有弹幕背景</strong></li>
      <li>提供可直接编辑的 JSON 预览框，手动编辑 JSON 也会实时同步到预览画布</li>
      <li>支持格式化 JSON、重置为单条弹幕模板</li>
      <li>点击"创建"后才会真正写入弹幕列表</li>
      <li>写入时会自动完成字段规范化、新 ID 分配，并记录历史快照</li>
    </ul>

    <h3>工具面板</h3>
    <ul>
      <li>支持设置生成数量</li>
      <li>数量输入框前提供"表达式"复选框，默认关闭</li>
      <li>支持"替换"和"添加"两种写入预览框的方式</li>
      <li>所有数值字段都支持三种生成模式：
        <ul>
          <li><strong>循环</strong>：按输入列表循环取值，支持表达式</li>
          <li><strong>范围</strong>：指定第一条和最后一条弹幕的值，中间值线性均分或由表达式控制插值</li>
          <li><strong>相对</strong>：指定起始值和每次偏移值，后续弹幕递推生成</li>
        </ul>
      </li>
      <li>开启"表达式"且数值字段处于"范围"模式时，会额外显示该字段专属的表达式输入区</li>
      <li>颜色字段提供<strong>实时色带预览条</strong>、常用色块快捷点选与起止色交换；范围/相对模式支持 <code>RGB / CIE Lab / HSL</code> 三种插值空间与 Alpha 滑块；循环列表支持换行或 <code>;</code> 分隔、<code>//</code> 注释、常用色名、重复（<code>#FF4D6D * 3</code>）、多色渐变展开（<code>#FF4D6D -&gt; #38BDF8 : n lab</code>）、往返镜像（<code>&lt;-&gt;</code> / <code>pingpong</code> / <code>reverse</code>）、色板（<code>palette(cyber, n)</code> / <code>rainbow(n)</code>）、动态数学表达式（<code>hsl(t * 360, 85, 60)</code>、<code>hsv</code>、<code>rgb</code>、<code>lab</code>、<code>mix</code>、<code>shift</code>、<code>rand</code>、<code>randcolor</code>，支持字段引用）及透明叠加（<code>#FF4D6D + #FFF@0.3</code>）</li>
      <li>text、font、stroke、easing 支持"赋值"和"循环"两种模式</li>
      <li>字体赋值可从常用字体中选择，也可在支持且获准访问时读取本地字体</li>
      <li>text 文本字段支持 JS 字符串拼接格式：<code>\`当前：\${round(t * 100)}%\`</code> → 输出例：<code>当前：25%</code></li>
      <li>其余字段的循环列表统一使用 <code>;</code> 加换行分隔</li>
      <li>点击"写入"后先生成 JSON 到预览框，确认无误后再点击"创建"</li>
    </ul>
  `,

  'interface-creation-presets': `
    <subtitle>预设管理器</subtitle>
    <p>高级创建工具右侧带有独立的规则预设管理侧边栏，用于保存、编辑、同步、导入和导出整套工具面板配置：</p>
    <ul>
      <li><strong>本地文件同步</strong>：桌面端将每个预设独立保存为 <code>文档/m7-editor/presets/&lt;预设名&gt;.json</code>（支持点击 <code>⟲</code> 从本地刷新，删除时移入系统回收站），网页版保存在浏览器 <code>localStorage</code>。首次启动桌面端时会自动将旧版浏览器缓存预设无损迁移到本地文件夹。</li>
      <li><strong>新建预设 / 另存为</strong>：将当前工具面板配置保存为新预设；激活已有预设并在面板修改参数后，可通过操作栏<strong>保存更改</strong>直接更新该预设，或点击<strong>还原</strong>放弃未保存改动、点击<strong>另存为</strong>创建副本。</li>
      <li><strong>可视化与结构编辑</strong>：点击列表项应用并激活该预设；点击行内<strong>编辑</strong>可打开预设结构 JSON 编辑器直接修改预设名称与完整 <code>state</code> 数据（带实时校验与格式化），也可点击<strong>重命名</strong>或<strong>删除</strong>（按 <code>Delete</code> 删除当前激活预设）。</li>
      <li><strong>导入 / 导出</strong>：支持导入 <code>.prs</code> 预设包或单个 <code>.json</code> 预设文件（同名自动去重），以及将全部预设导出为 <code>.prs</code> 文件。</li>
    </ul>
    <p>预设仅保存工具面板生成规则状态，不会保存预览框里的 JSON。</p>
  `,

  'interface-creation-expressions': `
    <subtitle>表达式规范</subtitle>

    <h3 style="margin-top: 0;">可用变量</h3>
    <ul>
      <li><code>S</code>：起始值</li>
      <li><code>E</code>：结束值</li>
      <li><code>t</code>：归一化进度，范围 0 ~ 1</li>
      <li><code>i</code>：当前索引，从 0 开始</li>
      <li><code>n</code>：生成数量</li>
      <li><code>pi</code>：圆周率</li>
      <li><code>e</code>：自然常数</li>
      <li><code>width</code>：设置的屏幕宽度</li>
      <li><code>height</code>：设置的屏幕高度</li>
      <li><code>rawWidth</code> / <code>rawHeight</code>：当前弹幕未旋转时的实际排版宽高（依赖 <code>content.text</code>、<code>content.size</code>、<code>content.font</code>）</li>
      <li><code>boxWidth</code> / <code>boxHeight</code>：当前弹幕经 <code>transform.zRotate</code> 旋转后的视觉包围盒宽高（依赖 <code>content.text</code>、<code>content.size</code>、<code>content.font</code>、<code>transform.zRotate</code>）</li>
      <li>所有数值字段当前索引的值（如 <code>transform.start.x</code>）</li>
    </ul>
    <p>注意：为避免循环引用，<code>content.text</code> 与 <code>content.size</code>（及其上游依赖）不能引用任何宽高变量；<code>transform.zRotate</code>（及其上游依赖）不能引用 <code>boxWidth</code> / <code>boxHeight</code>，但可以引用 <code>rawWidth</code> / <code>rawHeight</code>。</p>

    <h3>可用运算与函数</h3>
    <ul>
      <li>基础运算：<code>+ - * / ^ () %</code></li>
      <li>常用函数：<code>random sin cos tan abs sqrt min max floor ceil round log exp</code>等等<br>　　　　　本项目当前版本基于math.js的表达式解析引擎，支持几乎所有标准函数</li>
      <li>特殊函数：<code>bezier(x1, y1, x2, y2, t)</code> - 三阶贝塞尔曲线缓动进度</li>
    </ul>

    <h3>内置表达式预设</h3>
    <ul>
      <li>线性均分：<code>S + (E - S) * t</code></li>
      <li>Ease In Out：<code>S + (E - S) * bezier(0.42, 0, 0.58, 1, t)</code></li>
      <li>Ease In：<code>S + (E - S) * bezier(0.42, 0, 1, 1, t)</code></li>
      <li>Ease Out：<code>S + (E - S) * bezier(0, 0, 0.58, 1, t)</code></li>
      <li>二次加速曲线：<code>S + (E - S) * t ^ 2</code></li>
      <li>二次减速曲线：<code>S + (E - S) * (1 - (1 - t) ^ 2)</code></li>
      <li>随机：<code>S + (E - S) * random()</code></li>
      <li>轻微回弹：<code>S + (E - S) * (t + 0.18 * sin(pi * t) * (1 - t))</code></li>
    </ul>
  `,

  'interface-creation-shortcut': `
    <subtitle>快捷键</subtitle>
    <table class="help-table">
      <thead><tr><th>按键</th><th>功能</th></tr></thead>
      <tbody>
        <tr><td>Ctrl + ;</td><td>唤出高级创建工具</td></tr>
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
  `,

  'interface-char-art': `
    <subtitle>字符字 / 字符画生成器</subtitle>
    <p>按下 <code>Ctrl + '</code> 打开。支持直接从<strong>文字</strong>、<strong>本地/剪贴板图片</strong>或<strong>当前视频帧</strong>一键生成贴合 M7 弹幕规范的字符字与彩色字符画。</p>

    <h3>四种转换模式</h3>
    <ul>
      <li><strong>方块字符字（█ + 全/半角空格）</strong>：使用 <code>█</code> 与全/半角空格拼出点阵字符字或剪影。默认启用 <strong>0.5 格半格精细对齐</strong>（动态规划自动寻优），笔画斜边平滑度翻倍。</li>
      <li><strong>斜角字符画（█ + ◣◥◤◢）</strong>：基于 4×4 超采样模板匹配与直边防抖算法，使用 <code>█</code>、<code>◣</code>、<code>◥</code>、<code>◤</code>、<code>◢</code> 还原斜线与曲线轮廓。推荐使用<strong>黑体（SimHei）</strong>，其 <code>█</code> 与 <code>◣◥◤◢</code> 均为等宽 1:1 全格字形。</li>
      <li><strong>经典 ASCII</strong>：内置标准 10 级、高对比、精细 70 级、极简与汉字密度等预设，支持自由编辑字符阶梯与 Bayer / Floyd-Steinberg 抖动。自动按输出字体的实际字符宽高比校正纵横比。</li>
      <li><strong>彩色字符画</strong>：提供四种面向不同风格的 M7 彩色拼图引擎，满足从高精度图片还原到极简像素画的全部场景：
        <ul>
          <li><strong>智能几何拟合（最接近原图）</strong>：充分调用 M7 的自由坐标、多尺度字号（10~127px）、自由旋转（<code>zRotate</code>）与半透明混色叠加能力，使用真实字体渲染的 <code>█</code>、<code>◣</code>、<code>▲</code>、<code>●</code>、<code>━</code> 等原生图元逐条贪心迭代逼近原图；支持实时渐进预览、暂停/继续、<code>+50 条精修</code> 以及透明抠图边界保护。</li>
          <li><strong>多尺度真彩块（Quadtree）</strong>：瞬时按局部色差方差自动四叉树细分，高细节区（五官、轮廓、文字）自动加密至小字号，大面积平滑色块保持大字号纯 <code>█</code>，无限真彩色且无旋转偏移。</li>
          <li><strong>调色板分层（最少实体）</strong>：基于 CIE Lab 感知色空间量化 2~32 色调色板，同色像素合并为极少数跨行弹幕，支持方块 <code>█</code>、<strong>双色互补斜角（◣+◥ / ◤+◢）</strong>与彩色 ASCII；点击下方调色板色块可一键抠除背景色。</li>
          <li><strong>同色矩形合并（零空格/无缝）</strong>：利用 M7 层级覆盖关系将同色区域贪心合并为纯 <code>█</code> 矩形，完全不含空格与列偏移，搭配<strong>微软雅黑（Microsoft YaHei）</strong>可实现无缝等距像素拼图。</li>
        </ul>
      </li>
    </ul>

    <h3>长度与实体优化</h3>
    <ul>
      <li><strong>双半角空格 → 全角空格</strong>：在满足 <code>1 全角空格 = 2 半角空格</code> 的字体下自动将成对半角空格合并为全角空格 <code>　</code>，在比例字体下自动求解最少字符数的空格组合。</li>
      <li><strong>省略行尾空格</strong>：自动裁掉每行末尾全部空白字符，并跳过顶部/底部空行。</li>
      <li><strong>左边界坐标紧缩</strong>：自动将每个实体的 X 坐标右移至其最小公共起点，省去整块左侧公共空格。</li>
      <li><strong>单条字符上限自动分块</strong>：默认按 B 站 M7 规范限制单条 ≤ 255 字符，超长时按最少实体数自动纵向/横向拆分为精确对齐的多条弹幕；若仅用于视频导出也可将上限设为 <code>0</code>（不限）。</li>
    </ul>
  `,

  'interface-animation-baker': `
    <subtitle>动画烘焙器</subtitle>
    <p>按下 <kbd>Ctrl + B</kbd> 或在顶边栏「辅助」菜单点击 <code>动画烘焙器</code> 打开（按 <kbd>Escape</kbd> 关闭，按 <kbd>H</kbd> 打开本帮助）。将 M7 原生不支持的复杂运动、镜头变换、颜色过渡、拖尾与音频律动自动烘焙为标准 M7 弹幕序列；左侧预览窗直接渲染<strong>实际烘焙后的最终 M7 弹幕结果</strong>并遵循工程设置中的<strong>实时预览渲染引擎（WebGL2 / 浏览器 DOM）</strong>（支持切换「完整场景」「原位虚影」「辅助线」），与主播放器最终显示完全一致。每次烘焙均以<strong>单条可撤销快照</strong>原子提交（<kbd>Ctrl + Z</kbd> 一键撤回），并自动遵守工程的 <code>允许负值</code> 与 <code>maxLayer</code> 约束。</p>

    <h3>1. 路径与镜头烘焙（批量编辑 / 新建路径）</h3>
    <ul>
      <li><strong>面向现有弹幕的批量位移与镜头编辑</strong>：默认进入<strong>批量编辑选中弹幕</strong>模式，画出的三次贝塞尔路径可直接作为<strong>坐标偏移量</strong>（以起点 <code>S</code> 为 <code>(0,0)</code> 基准）叠加到所有选中弹幕上，也支持<strong>编队中心跟随</strong>与<strong>覆写路径</strong>，并支持统一选区、各弹幕自身周期或自定义时间段，以及替换原弹幕或生成新副本；同时保留<strong>新建单条路径弹幕</strong>模式。</li>
      <li><strong>2D 镜头 / 震屏预设与曲线预设融合</strong>：内置平移运镜、推近聚焦、拉远全景、重击震屏、手持漂移、环绕运镜 6 种镜头/震屏偏移预设，以及抛物弧线、S 型曲线、圆形轨道、螺旋线、心形轨迹、利萨如曲线 6 种几何路径预设；支持可拖拽变换锚点（Pivot）的缩放（同步缩放字号并钳位至 10~127px）、旋转、切线自动跟随与程序化震屏叠加，以及选中锚点的精确 <code>ΔX / ΔY</code> 偏移量微调。</li>
      <li><strong>平滑分段 &amp; 逐帧跳变定格</strong>：除相邻无缝衔接的 <strong>平滑运动分段</strong> 外，新增 <strong>逐帧跳变定格</strong> 模式（<code>start = end, moveDuration = 0</code>），摆脱 M7 二次缓动畸变，精确还原定格/复杂变速效果，支持按分段数或按 FPS 控制采样密度，并可开启「合并相同静止帧」在停顿段自动减少弹幕数。</li>
      <li><strong>可视化多段贝塞尔速度曲线</strong>：支持自由增删节点（双击曲线 De Casteljau 无损插点、右键删点）、拖拽控制柄（按住 <code>Alt</code> 拖柄可打断对称形成折角）、超出 <code>[0, 1]</code> 实现预备/弹性过冲与往返折返，并内置匀速、缓入、缓出、缓入缓出、急停再加速、弹性回弹、往返折返、阶梯停顿 8 种预设与实时速度包络预览。</li>
    </ul>

    <h3>2. 双层叠色渐变</h3>
    <ul>
      <li><strong>双色叠层模式</strong>：利用 M7 双层同轨透明叠加原理（底层原色 + 顶层目标色 <code>opacity: 0 → targetOpacity</code> 严格位于底层之上），仅需 2 条弹幕即可实现零帧爆炸的丝滑变色。</li>
      <li><strong>多色停靠点模式</strong>：将选中弹幕按停靠点切分为多段无缝接力的双层渐变，保留原有移动、旋转与时间配置，并自动分配相邻清晰层级。</li>
    </ul>

    <h3>3. 运动残影 / 拖尾</h3>
    <ul>
      <li>基于选中弹幕自动生成 1~30 层延迟拖尾，支持线性 / 指数 / 缓出透明度衰减曲线、初始透明度倍率、渐进染色（CIE Lab 混合）与逐层字号递增/递减。</li>
      <li>默认采用<strong>置于主体下方</strong>布局（自动腾出低层级轨道），确保残影位于主体视觉后方。</li>
    </ul>

    <h3>4. 音频律动驱动</h3>
    <ul>
      <li>通过 Web Audio API + 基-2 FFT 解码当前工程已加载的音/视频媒体（未加载媒体时给出明确引导），支持超低音（20–80Hz）、低音（80–250Hz）、中音（250–2000Hz）、高音（2000–8000Hz）与全频段能量提取，以及灵敏度、阈值门限、起音（Attack）/ 释音（Release）平滑与实时包络波形预览。</li>
      <li><strong>调制选中弹幕</strong>：将音频能量实时映射到选中弹幕的 Y 轴弹跳、X 轴抖动、字号脉冲与透明度闪烁，并完整保留源弹幕运动。</li>
      <li><strong>生成音频频谱柱状条</strong>：一键生成 4~48 根垂直或水平 M7 <code>█</code> 频谱柱，自动按对数频段跳动并随能量从底色平滑过渡至峰值色，同时自动合并静止重复帧减少弹幕数。</li>
    </ul>
  `,

  'interface-special-chars': `
    <subtitle>特殊字符输入面板</subtitle>
    <p>按下 <kbd>Ctrl + /</kbd> 可随时打开或关闭非阻塞浮动面板（即使焦点正在输入框内也可用）；也可直接点击编辑面板、高级创建工具、字符画生成器文本框旁的 <code>Ω 特殊字符</code> 按钮。</p>

    <h3>快捷输入与目标插入</h3>
    <ul>
      <li><strong>编辑面板一键条</strong>：编辑面板文本输入框下方内置 <code>█ ◣ ◥ ◤ ◢ ● ★ ━ 全角空格</code> 常用快捷按钮，无需打开面板即可单次点击插入光标位置。</li>
      <li><strong>精准光标插入</strong>：面板自动追踪最近聚焦的文本输入框（编辑面板、高级创建工具、字符画生成器、模板管理器、命令输入框等），点击字符直接插入当前光标/选区位置；点击顶栏目标徽章可随时切换「自动插入」与「仅复制模式」。</li>
      <li><strong>拖动与快捷键</strong>：拖动面板顶栏可自由摆放位置（双击顶栏重置位置），按 <kbd>Escape</kbd> 关闭面板并自动恢复输入框焦点。</li>
    </ul>

    <h3>M7 专项分类与外部字符库</h3>
    <ul>
      <li><strong>精选分类</strong>：内置 M7 常用、方块像素、几何斜角、制表线条、空白对齐（含全角空格 <code>U+3000</code>、盲文空白 <code>U+2800</code>、窄空格与零宽字符可视化标签）、星花装饰、箭头方向、数学科技、序号括号、希腊假名、盲文点阵（256 格）与颜文字。</li>
      <li><strong>完整中文 Emoji 库</strong>：按需加载 <code>emojibase-data</code> 中文 CLDR 数据集，支持按中文分组浏览、中文关键词检索与肤色变体切换。</li>
      <li><strong>Unicode 区块与官方名称</strong>：按需加载 <code>unicode-name</code>（Unicode 18.0.0），支持浏览 36 个常用 Unicode 区块，以及在搜索栏直接输入十六进制码点（如 <code>U+2588</code>、<code>2605</code>）或范围（如 <code>2580..259F</code>）直出字符。</li>
    </ul>

    <h3>字体预览、字宽测量与连发组合</h3>
    <ul>
      <li><strong>目标字体实时预览</strong>：默认跟随当前选中弹幕的字体渲染网格和底部放大预览，并在底部检视栏实时显示 Unicode 码点、UTF-16 字符占用数（对应 M7 的 255 字符上限）与当前字体下的实测相对字宽（<code>em</code>）。</li>
      <li><strong>连发次数与组合栏</strong>：支持设置 <code>×1 ~ ×64</code> 连发一次输入多个相同字符（如连续方块或全角空格），也可开启「组合栏」先拼接完整符号串再一次性插入或复制。</li>
      <li><strong>最近使用与我的收藏</strong>：自动记录最近使用字符；右键任意字符或点击底部 <code>☆</code> 可加入收藏，在「我的收藏」分类中还可保存自定义多字符片段（持久化在本地浏览器存储）。</li>
    </ul>
  `,

  'import-export-json': `
    <subtitle>工程 JSON</subtitle>

    <p>工程文件内部结构：</p>
    <kbd style="display: block; max-width: 500px">{
  meta: {
    version: string,
    createdAt: number
  },
  timeline: {
    currentTime: number,
    scale: number,
    offset: number,
    scrollTop: number,
    showSpectrogram: boolean,
    spectrogramColorScheme: string,
    spectrogramCustomColor: string,
    danmakuColorForBlock: boolean,
    markers?: [
      { id: string, time: number, label: string, color: string }
    ],
    bpm?: {
      enabled: boolean,
      bpm: number,
      offsetMs: number,
      beatsPerBar: number,
      subdivisions: 1 | 2 | 4 | 8,
      snapEnabled: boolean
    },
    loopRange?: {
      enabled: boolean,
      startMs: number,
      endMs: number
    },
    showWaveform?: boolean,
    waveformColor?: string
  },
  media: {
    path: string,
    url: string,
  },
  player: {
    screenWidth: number,
    screenHeight: number,
    screenScale: number,
    maxLayers: number
  },
  preprocess: {
    allowNegativeValues: boolean
  },
  tracks?: {
    [layerIndex: string]: {
      name?: string,
      locked?: boolean,
      hidden?: boolean,
      solo?: boolean,
      color?: string
    }
  },
  groups?: [
    {
      id: string,
      name: string,
      color: string,
      danmakuIds: string[]
    }
  ],
  danmakus: [
    {
      id: string
      layer: number
      startTime: number

      content: {
        text: string
        font: string
        size: number
        color: string
        stroke: boolean
      }

      transform: {
        start: { x: number; y: number }
        end: { x: number; y: number }
        zRotate: number
        yRotate: number
      }

      opacity: {
        from: number
        to: number
      }

      animation: {
        duration: number
        moveDuration: number
        delay: number
        easing: 'speedup' | 'speeddown'
      }
    }
    ...more
  ]
}</kbd>
  `,

  'import-export-xml': `
    <subtitle>XML 弹幕文件</subtitle>
    <p>与 B 站 XML 弹幕格式互通</p>
    <h3>导入时</h3>
    <ul>
      <li>根据 XML 中的 date/sendTime 反推层级顺序</li>
      <li>若坐标位于 0 ≤ value &lt; 1，按当前 screen width/height 视为比例坐标并转成像素</li>
      <li>分配层级，避免时间冲突</li>
    </ul>

    <h3>导出时</h3>
    <ul>
      <li>按 startTime → layer 排序</li>
      <li>同一 startTime 下会使用 fake sendTime 保证层级顺序</li>
      <li>可按当前 screen width/height 将像素坐标导出为比例坐标</li>
      <li>单条 XML 弹幕解析失败时会跳过该条并继续导入其他弹幕</li>
      <li>若颜色值为 0 则修正至 1，保证在 B 站不会显示错误</li>
      <li>若选择按比例并检测到有弹幕坐标超出显示范围，则强制修改为 0.999 并弹窗提示</li>
    </ul>
  `,

  'import-export-bas': `
    <subtitle>BAS 高级弹幕导出（M7 → BAS v2）</subtitle>
    <p>在顶边栏<code>文件 → 导出 BAS</code>，或按下快捷键 <kbd>Ctrl + Shift + B</kbd> 打开转换面板，可将当前选中或全部 M7 弹幕一键桥接为严格遵循 B 站 BAS v2 解析器与渲染器规范的脚本（<code>.bas</code>）或模式 9 XML（<code>.xml</code>）。</p>

    <h3>坐标模式</h3>
    <ul>
      <li><strong>百分比自适应 (%)（推荐）</strong>：按当前工程画布宽高将 <code>x</code>、<code>y</code> 换算为百分比，并将 <code>fontSize</code> 按 BAS 规范换算为<strong>画布宽度</strong>百分比（BAS 中 <code>fontSize %</code> 始终以舞台宽度为基准），确保在任意播放器分辨率下保持等比排版。</li>
      <li><strong>绝对像素 (px)</strong>：直接输出像素坐标与像素字号，适合固定分辨率舞台或手工精调。</li>
    </ul>

    <h3>智能链路合并</h3>
    <ul>
      <li>开启<strong>智能链路合并</strong>后，导出器在<strong>严格零时间重叠、零容差截断</strong>的前提下（优先保证与 M7 画面和层级 100% 一致），按 BAS 不可变样式（字体与描边）复用非重叠弹幕对象，对象总数可压缩逼近最大同屏数。</li>
      <li>合并后的对象会按 M7 全局排序规则（<code>startTime ASC, layer ASC, 原始顺序 ASC</code>）在每段起点通过 <code>steps(1,start)</code> <strong>动态更新 <code>zIndex</code> 与颜色</strong>，不会遗漏后续层级变化。</li>
      <li>仅变换位姿、透明度、颜色与层级时自动采用 4 条正交顶层 <code>then</code> 链（<code>transform</code> / <code>alpha</code> / <code>color</code> / <code>zIndex</code>）；涉及跨段复用不同文本（<code>content</code>）或字号（<code>fontSize</code>）时自动切换为严格单条顶层 <code>then</code> 链（并省略 <code>def.duration</code>），确保 BAS v2 瞬变触发序号精确同步。</li>
    </ul>

    <h3>输出格式与场景拆分</h3>
    <ul>
      <li><strong>纯 BAS 脚本 (.bas)</strong>：支持「相对首条归零（0s 起，面板同步给出建议触发 <code>stime</code>）」或「保留工程绝对时间轴偏移」，可直接复制粘贴到 B 站 BAS 编辑器或保存为文件。</li>
      <li><strong>B 站模式 9 XML (.xml)</strong>：以 <code>&lt;d p="stime,9,25,16777215,sendTime,0,0,0,10"&gt;</code> 封装，自动完成 XML 实体转义并将脚本内的真实换行替换为字面 <code>\\n</code>；可选开启<strong>按场景空隙 / 体积自动拆分</strong>，在长间隔空白处或超出单条体积上限时自动切分为多条独立触发的 BAS 弹幕。</li>
    </ul>

    <h3>M7 ↔ BAS 映射细节与注意事项</h3>
    <ul>
      <li><strong>二次缓动精确等价</strong>：M7 的 <code>speedup</code>（<code>t²</code>）与 <code>speeddown</code>（<code>1-(1-t)²</code>）均映射为无空格的精确三阶贝塞尔曲线（<code>cubic-bezier(0.333333,0,0.666667,0.333333)</code> 与 <code>cubic-bezier(0.333333,0.666667,0.666667,1)</code>），运动超时截断段亦精确重参数化。</li>
      <li><strong>黑色描边自动规避</strong>：由于 BAS 将 <code>strokeColor = 0x000000</code> 判为假值并跳过描边，启用描边时自动输出 <code>strokeWidth = 1</code> 与 <code>strokeColor = 0x000001</code>，关闭描边时显式输出 <code>textShadow = 0</code>。</li>
      <li><strong>3D 旋转与透视</strong>：<code>yRotate</code> 按 <code>-yRotate</code> 映射以匹配 M7 的 <code>rotateY(360 - yRotate)</code>；同时包含 <code>zRotate</code> 与 <code>yRotate</code> 时自动通过矩阵分解转为 BAS 的 <code>rotateX/rotateY/rotateZ</code> 顺序。注意 BAS 舞台采用 55° 水平视场角透视，画布边缘 3D 效果可能与 M7 存在轻微差异。</li>
      <li><strong>严格语法合规</strong>：所有 <code>def</code> 严格位于 <code>set</code> 之前，仅使用 ASCII 标识符与单行 <code>//</code> 注释，每条 <code>set</code> 显式附带时长，禁止嵌套并联与串联块。</li>
    </ul>
  `,

  'import-export-subtitles': `
    <subtitle>字幕 / 工程导入</subtitle>
    <p>在顶边栏「文件」菜单点击 <code>导入字幕/工程</code> 或按下 <kbd>Ctrl + Shift + I</kbd> 打开多格式字幕与外部工程导入器（按 <kbd>Escape</kbd> 关闭）。</p>

    <h3>支持的格式与解析能力</h3>
    <table class="help-table">
      <thead><tr><th>格式</th><th>扩展名</th><th>解析特性</th></tr></thead>
      <tbody>
        <tr><td><strong>SubRip</strong></td><td><code>.srt</code></td><td>解析时间轴区间（支持逗号与小数点毫秒），提取 <code>&lt;font color="..."&gt;</code> 颜色并清理 <code>&lt;i&gt;</code>/<code>&lt;b&gt;</code> 等基础 HTML 标签，保留多行文本</td></tr>
        <tr><td><strong>LRC 歌词</strong></td><td><code>.lrc</code></td><td>支持 <code>[mm:ss.xx]</code> / <code>[mm:ss.xxx]</code>、单行多时间戳（如副歌复用）、增强卡拉 OK 标签 <code>&lt;mm:ss.xx&gt;</code>（可选移除或按词拆分）、自动应用 <code>[offset:]</code> 偏移并跳过元数据标签；可配置末行默认时长与单行最大时长上限</td></tr>
        <tr><td><strong>ASS / SSA</strong></td><td><code>.ass</code> / <code>.ssa</code></td><td>解析 <code>[Script Info]</code>（PlayResX/Y）、<code>[V4+ Styles]</code>（字体/字号/BGR颜色/描边/对齐）与 <code>[Events]</code>；支持 <code>\\pos</code>、<code>\\move(x1,y1,x2,y2[,t1,t2])</code>、<code>\\c</code>/<code>\\1c</code>、<code>\\fs</code>、<code>\\frz</code>、<code>\\fad</code>、<code>\\alpha</code>/<code>\\1a</code> 与 <code>\\N</code> 换行，并自动按当前画布比例缩放坐标与字号</td></tr>
        <tr><td><strong>AviUtl EXO</strong></td><td><code>.exo</code></td><td>自动识别 UTF-8 与日文 Shift-JIS 编码；读取 <code>[exedit]</code> 分辨率与精确帧率（rate/scale），解码文本对象 <code>text=</code> 的 UTF-16LE 十六进制字段，并映射 <code>X</code>/<code>Y</code>/<code>拡大率</code>/<code>透明度</code>/<code>回転</code> 及起止线性关键帧至 M7 起止坐标、旋转与透明度动画</td></tr>
      </tbody>
    </table>

    <h3>输入方式与导入选项</h3>
    <ul>
      <li><strong>文件导入 / 拖拽</strong>：支持点击浏览或直接拖拽文件进弹窗（桌面端与网页版通用），自动嗅探文件编码与格式</li>
      <li><strong>直接粘贴文本</strong>：无需本地文件，直接粘贴字幕原文即可实时解析与预览</li>
      <li><strong>样式与定位</strong>：可配置默认字体、字号（10~127）、颜色、描边、位置模式（底部居中 / 屏幕正中 / 顶部居中 / 保留源坐标）以及是否将多行字幕拆分为独立弹幕</li>
      <li><strong>时间与写入模式</strong>：支持正负毫秒偏移、将最早一条对齐至当前播放头、以及「合并到当前工程」（自动分配 ID 与避让 Layer）或「替换当前工程」；写入均记录单条可撤销历史快照（<kbd>Ctrl + Z</kbd> 一键撤回）</li>
    </ul>
  `,

  'interface-preflight': `
    <subtitle>XML 导出与发送前体检（Bilibili M7 Preflight）</subtitle>
    <p>点击顶边栏 <code>导出 XML</code>、按下 <kbd>Ctrl + Shift + K</kbd>，或在设置面板（<kbd>Ctrl + ,</kbd>）切换至「XML 导出与体检」页签即可打开（按 <kbd>Escape</kbd> 关闭）。页面顶部直接提供 <strong>XML 按百分比导出</strong> 与 <strong>对导出 XML 进行 +50ms 处理</strong> 两个导出设置，修改后下方体检结果实时联动刷新，确认后点击底部 <code>导出 XML</code> 即可输出文件。</p>

    <h3>检测规则</h3>
    <ul>
      <li><strong>错误级</strong>：文本超出 B 站 M7 <code>255</code> 个 UTF-16 字符硬上限、生存时间 ≤ 0ms、字号超出 <code>10~127</code> 规范区间、<strong>坐标包含负值且未开启「允许负值」</strong>、以及<strong>开启「XML 按百分比导出」时坐标超出当前画布</strong>（导出将被强制截断为 <code>0.999</code>；未勾选百分比导出时不报错）</li>
      <li><strong>警告级</strong>：不可见废弹幕（起止透明度均为 0）、空文本/纯空白弹幕、运动时间 + 延迟超过生存时间（位移被截断）、完全重复弹幕、同屏弹幕峰值超过告警阈值</li>
      <li><strong>提示级</strong>：<strong>已开启「允许负值」时的负值坐标</strong>、行尾冗余空格/制表符（浪费 255 字符上限）、静止弹幕运动时长溢出、以及非跨平台本地冷门字体</li>
    </ul>

    <h3>同屏密度热力图与时间轴联动</h3>
    <ul>
      <li>采用精确扫描线算法计算全工程任意时刻的同屏活跃弹幕数，绘制绿 → 琥珀 → 红三段热力曲线与分桶热度带</li>
      <li>支持自定义密度告警阈值（100 / 200 / 300 或自定义值），自动列出全局峰值与 Top 5 峰值尖峰</li>
      <li>点击热力图任意位置或峰值芯片，即可立即将播放头跳转至对应时刻，并可选同步选中当前帧所有活跃弹幕</li>
    </ul>

    <h3>字体兼容性清单与一键安全修复</h3>
    <ul>
      <li><strong>字体盘点</strong>：统计工程中所有字体的使用数量与占比，自动区分「跨平台常见」「单平台常见」「本地冷门」三级，点击即可全选对应字体的弹幕以便批量替换</li>
      <li><strong>一键安全自动修复</strong>：提供 4 项安全批量修复（清理不可见/空文本废弹幕、裁剪行尾空格、去重完全重复弹幕、修正越界字号至 <code>10~127</code>），每项修复均生成单条可撤销历史快照，可随时 <kbd>Ctrl + Z</kbd> 还原</li>
    </ul>
  `,

  'import-export-paste': `
    <subtitle>粘贴弹幕</subtitle>
    <p>当前粘贴功能支持比早期版本更宽松的输入格式：</p>
    <ul>
      <li>直接复制的弹幕数组</li>
      <li>整个 project.json（自动提取 danmakus）</li>
      <li>单条弹幕对象</li>
      <li>从 danmakus 数组中截取的若干对象片段</li>
      <li>带尾逗号的 JSON 片段</li>
    </ul>
    <p>粘贴后会自动执行：</p>
    <ul>
      <li>新 ID 分配</li>
      <li>播放头对齐的时间偏移</li>
      <li>Layer 冲突避让</li>
    </ul>
  `,

  'video-export': `
    <subtitle>视频导出</subtitle>
    <p>在顶边栏点击<code>导出视频</code>打开视频导出面板（支持桌面应用与兼容 WebCodecs / WebGL2 的现代浏览器网页版）。</p>
    <h3>可用功能：</h3>
    <ul>
      <li>开始/结束时间，选择导出范围</li>
      <li>视频宽高，跟随工程画布比例</li>
      <li>帧数，支持 24、30、60、120</li>
      <li>画质，控制压缩程度（低质量 / 高质量 / 极高质量 / 近无损）</li>
      <li>封装格式与编码格式（写入全局配置）：支持 <code>MP4</code>（H.264 / H.265 / VP9 / AV1）、<code>WebM</code>（VP9 / AV1 / VP8）、<code>MKV</code>（全部编码）与 <code>MOV</code>（H.264 / H.265 / Apple ProRes）</li>
      <li>编码器选择（桌面版可用，写入全局配置）：支持 <code>自动</code>（优先 WebCodecs，不支持时自动回退 FFmpeg）、<code>WebCodecs</code>（硬件加速 / 浏览器原生）与 <code>FFmpeg</code>（软件编码，CRF 画质稳定一致，支持 ProRes 等全编码）；网页版固定使用 WebCodecs</li>
      <li>使用 WebGL 渲染（默认跟随当前工程的 <code>previewRenderer</code>，默认关闭即浏览器 DOM 模式）：取消勾选时在桌面版与支持无污染 DOM 离屏渲染的现代浏览器（如 Chrome / Edge 网页版）使用无 WebGL 的浏览器 DOM 离屏图集高速渲染，实现“所见即所得”的字体排版、描边与 3D 透视一致性（桌面端若运行环境不支持则自动回退独立渲染窗口；Safari 等不支持此特性的网页端浏览器自动保持 WebGL 模式）；勾选时切换为 WebGL2 GPU 离屏渲染（同时支持 WebCodecs 与 FFmpeg 管道）</li>
    </ul>
    <h3>流程：</h3>
    <ol>
      <li>设置导出参数、封装/编码格式与编码器，再选定文件输出位置（桌面版或支持文件选择器的浏览器直接选定保存路径；其他浏览器完成后触发对应格式的视频下载）</li>
      <li>点击开始导出，此时复制弹幕快照，继续编辑或切换工程不会影响当前导出（若在桌面版关闭 WebGL 使用独立渲染窗口，macOS 需保持渲染窗口处于直接可见范围内）</li>
      <li>等待完成，可隐藏导出面板，进度会继续显示在右下角</li>
      <li>完成后文件会输出到选中的路径或自动触发下载</li>
    </ol>
  `,

  'suggestions': `
    <subtitle>推荐的基本工作流</subtitle>
    <ol>
      <li>在工程管理中创建一个工程</li>
      <li>在顶边栏配置所需屏幕宽高、最大 Layer 层数、XML 预处理等</li>
      <li>使用提供的任何编辑手段开始弹幕编辑与创建</li>
      <li>使用 <kbd>Ctrl + S</kbd> 保存，使用 <kbd>Ctrl + Alt + S</kbd> 保存时同时备份</li>
      <li>完成后选择你需要的预处理选项并导出 XML</li>
      <li>使用 <a href="https://github.com/qmwNEbrVt2233/DMsender_CLI/releases" target="_blank" rel="noopener noreferrer">DMsender_CLI</a> 或 <a href="https://github.com/MikuFan039/DMSenderAPP/releases" target="_blank" rel="noopener noreferrer">弹幕发射场</a> 或其他 XML 发送工具将弹幕上传至 Bilibili</li>
      <li>打开录屏模式（<kbd>Ctrl + Alt + Space</kbd>）或使用导出视频功能</li>
    </ol>
  `,

  'notes': `
    <subtitle>当前注意事项</subtitle>
    <ul>
      <li>若使用网页版，刷新页面后需重新选择媒体文件</li>
      <li>本地缓存工程依赖浏览器 localStorage，清空缓存数据后会丢失缓存的工程</li>
      <li>XML 导入可能出现问题，请不要高估解析工具</li>
      <li>XML 比例坐标导入导出依赖当前播放器设置中的 screen width/height，<strong>若要使用请提前修改宽高！否则转为像素坐标时会与预期不符！</strong></li>
      <li>预览窗口默认使用浏览器 DOM 实时渲染（随工程保存在播放器设置中，视频导出默认跟随此设置）；在超高密度场景下可在设置面板「播放器与渲染」切换为 <code>WebGL2</code> 以获得更高预览帧率；若遇到字体刚加载完或渲染缓存异常，可按下 <kbd>Shift + Tab</kbd> 手动刷新渲染索引与纹理缓存</li>
      <li>若遇到问题可选择导出日志以排查</li>
    </ul>
  `,

  'license': `
    <subtitle>开源协议</subtitle>
    <kbd style="display: block; max-width: 520px; padding: inherit;">Copyright (c) 2026 qmwNEbrVt2233

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.</kbd>
  `
}))

const currentContent = computed(() => {
  const contents = sectionContents.value
  const visibleSectionIds = new Set<string>()
  const collectSectionIds = (sections: typeof docSections) => {
    for (const section of sections) {
      visibleSectionIds.add(section.id)
      if (section.children) collectSectionIds(section.children)
    }
  }

  collectSectionIds(visibleDocSections.value)

  if (!visibleSectionIds.has(help.activeSection)) {
    return contents['about']
  }

  return contents[help.activeSection] || contents['about']
})

const currentTitle = computed(() => {
  const match = currentContent.value.match(/<subtitle>(.*?)<\/subtitle>/)
  return match ? match[1] : ''
})

const currentBody = computed(() => {
  const rawBody = currentContent.value.replace(/<subtitle>.*?<\/subtitle>/, '')
  return searchTokens.value.length > 0 ? highlightHtmlText(rawBody, searchTokens.value) : rawBody
})

watch(filteredDocSections, (sections) => {
  if (searchTokens.value.length === 0 || sections.length === 0) return
  const matchedIds = new Set<string>()
  collectSectionIds(sections, matchedIds)
  if (!matchedIds.has(help.activeSection)) {
    const firstId = findFirstMatchableId(sections)
    if (firstId) {
      help.handleSectionClick(firstId)
    }
  }
})

watch(
  () => [help.isVisible, help.activeSection],
  async ([visible]) => {
    if (!visible) return
    await nextTick()
    if (helpContentRef.value) {
      helpContentRef.value.scrollTop = 0
    }
  }
)
</script>

<style scoped>
.help-modal-mask {
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background: rgba(0, 0, 0, 0.4);
  backdrop-filter: blur(4px);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 9998;
}

.help-modal-container {
  background: rgb(60, 60, 60);
  border-radius: 10px;
  border: 1px solid #333;
  width: 75%;
  max-width: 1100px;
  height: 80vh;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
  display: flex;
  position: relative;
  overflow: hidden;
}

.help-close-btn {
  position: absolute;
  top: 10px;
  right: 14px;
  background: transparent;
  border: none;
  color: #aaa;
  font-size: 20px;
  cursor: pointer;
  z-index: 10;
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  transition: color 0.15s, background 0.15s;
}

.help-close-btn:hover {
  color: #fff;
  background: rgba(255, 255, 255, 0.1);
}

/* ── 左侧导航 ── */
.help-sidebar {
  width: 220px;
  min-width: 220px;
  background: rgb(58, 58, 58);
  border-right: 1px solid #444;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.help-sidebar-title {
  padding: 12px 14px;
  font-size: 15px;
  font-weight: 600;
  color: #e0e0e0;
  border-bottom: 1px solid #444;
}

.help-sidebar-search {
  padding: 8px 10px;
  border-bottom: 1px solid #444;
}

.help-search-wrap {
  position: relative;
  display: flex;
  align-items: center;
}

.help-search-input {
  width: 100%;
  box-sizing: border-box;
  padding: 6px 24px 6px 8px;
  border: 1px solid #525252;
  border-radius: 4px;
  background: #2f2f32;
  color: #e6e6e6;
  font-size: 12px;
  outline: none;
}

.help-search-input:focus {
  border-color: #64b5f6;
}

.help-search-clear {
  position: absolute;
  right: 4px;
  width: 18px;
  height: 18px;
  padding: 0;
  border: none;
  border-radius: 3px;
  background: transparent;
  color: #a0a0a0;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}

.help-search-clear:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
}

.help-content :deep(.help-search-mark) {
  background: rgba(255, 193, 7, 0.34);
  color: #fff8e1;
  padding: 0 2px;
  border-radius: 2px;
}

.help-sidebar-option {
  overflow-y: auto;
  flex: 1;
  min-height: 0;
}

.help-nav-empty {
  padding: 16px 14px;
  font-size: 12px;
  color: #999;
}

/* 一级分类 */
.help-nav-category {
  padding: 8px 23px;
  cursor: pointer;
  color: #bbb;
  font-size: 14px;
  font-weight: 600;
  transition: background 0.12s, color 0.12s;
  user-select: none;
  border-left: 3px solid transparent;
}

.help-nav-category:hover {
  background: rgba(255, 255, 255, 0.06);
  color: #e0e0e0;
}

.help-nav-category.active {
  background: rgba(150, 150, 150, 0.12);
  color: #ccc;
}

/* 二级分类 */
.help-nav-subcategory {
  padding: 7px 14px 7px 33px;
  cursor: pointer;
  color: #aaa;
  font-size: 12.5px;
  font-weight: 500;
  transition: background 0.12s, color 0.12s;
  user-select: none;
  border-left: 3px solid transparent;
}

.help-nav-subcategory:hover {
  background: rgba(255, 255, 255, 0.05);
  color: #d0d0d0;
}

.help-nav-subcategory.active {
  background: rgba(150, 150, 150, 0.12);
  color: #ddd;
}

/* 叶子节点 */
.help-nav-item {
  padding: 6px 14px 6px 43px;
  cursor: pointer;
  color: #999;
  font-size: 13px;
  transition: background 0.12s, color 0.12s;
  user-select: none;
  border-left: 3px solid transparent;
}

.help-nav-item:hover {
  background: rgba(255, 255, 255, 0.04);
  color: #ccc;
}

.help-nav-item.active {
  background: rgba(150, 150, 150, 0.12);
  color: #ccc;
}

/* ── 右侧内容 ── */
.help-content-wrapper {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.help-content-header {
  flex-shrink: 0;
  padding: 16px 32px 17px;
  font-size: 24px;
  font-weight: 600;
  color: #e8e8e8;
  border-bottom: 1px solid #555;
  background: rgb(60, 60, 60);
}

.help-content {
  flex: 1;
  padding: 18px 32px 28px;
  overflow-y: auto;
  color: #d0d0d0;
  line-height: 1.7;
  font-size: 14px;
}

.help-content :deep(h2) {
  color: #e8e8e8;
  font-size: 20px;
  margin: 0 0 16px;
}

.help-content :deep(h3) {
  color: #ddd;
  font-size: 17px;
  margin: 22px 0 10px;
}

.help-content :deep(p) {
  margin: 0 0 10px;
}

.help-content :deep(ul),
.help-content :deep(ol) {
  margin: 6px 0 14px;
  padding-left: 22px;
}

.help-content :deep(li) {
  margin-bottom: 4px;
}

.help-content :deep(strong) {
  color: #e8e8e8;
}

.help-content :deep(code) {
  background: rgba(255, 255, 255, 0.08);
  padding: 2px 6px;
  border-radius: 3px;
  font-family: 'Consolas', 'Courier New', monospace;
  font-size: 13px;
  white-space: pre-wrap;
}

.help-content :deep(kbd) {
  background: #555;
  border: 1px solid #666;
  border-radius: 3px;
  padding: 1px 5px;
  font-family: 'Consolas', 'Courier New', monospace;
  font-size: 12px;
  color: #ddd;
  box-shadow: 0 1px 0 #444;
  white-space: pre-wrap;
}

.help-content :deep(a) {
  color: #64b5f6;
  text-decoration: none;
}

.help-content :deep(a:hover) {
  text-decoration: underline;
}

/* ── 表格 ── */
.help-content :deep(.help-table) {
  width: 100%;
  border-collapse: collapse;
  margin: 0 0 18px;
  font-size: 13px;
}

.help-content :deep(.help-table th) {
  background: rgba(255, 255, 255, 0.06);
  color: #ccc;
  font-weight: 600;
  padding: 8px 12px;
  text-align: left;
  border-bottom: 2px solid #555;
  border-radius: 4px 4px 0 0;
}

.help-content :deep(.help-table td) {
  padding: 7px 12px;
  border-bottom: 1px solid #4a4a4a;
  color: #bbb;
}

.help-content :deep(.help-table tr:hover td) {
  background: rgba(255, 255, 255, 0.03);
}

.help-scrollbar::-webkit-scrollbar {
  width: 8px;
}

.help-scrollbar::-webkit-scrollbar-track {
  background: transparent;
}

.help-scrollbar::-webkit-scrollbar-thumb {
  background: #676767;
  border-radius: 4px;
}

.help-scrollbar::-webkit-scrollbar-thumb:hover {
  background: #7c7c7c;
}

@media (max-width: 760px) {
  .help-modal-container {
    width: calc(100vw - 20px);
    height: calc(100vh - 20px);
    flex-direction: column;
  }

  .help-sidebar {
    width: 100%;
    min-width: 0;
    max-height: 220px;
    border-right: none;
    border-bottom: 1px solid #444;
  }

  .help-content-header {
    padding: 14px 18px;
    font-size: 20px;
  }

  .help-content {
    padding: 14px 18px 22px;
  }
}
</style>
