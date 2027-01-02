import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { compressIdList, expandIdList } from '../utils/common/idRange.ts'
import { exportM7ToBas } from '../core/danmaku/basExporter.ts'
import type { DanmakuItem } from '../core/danmaku/danmaku.ts'

type JsonRpcResponse = {
  id?: number
  result?: any
  error?: { code: number; message: string }
}

const child = spawn(process.execPath, [
  '--experimental-strip-types',
  fileURLToPath(new URL('./server.ts', import.meta.url))
], { stdio: ['pipe', 'pipe', 'inherit'] })

let output = ''
let nextId = 0
const pending = new Map<number, { resolve: (response: JsonRpcResponse) => void; reject: (error: Error) => void }>()

child.stdout.setEncoding('utf8')
child.stdout.on('data', (chunk: string) => {
  output += chunk
  let newline = output.indexOf('\n')
  while (newline !== -1) {
    const line = output.slice(0, newline)
    output = output.slice(newline + 1)
    newline = output.indexOf('\n')
    if (!line.trim()) continue
    let response: JsonRpcResponse
    try {
      response = JSON.parse(line) as JsonRpcResponse
    } catch {
      for (const request of pending.values()) request.reject(new Error('MCP 服务在 stdout 输出了非 JSON 内容'))
      pending.clear()
      continue
    }
    if (typeof response.id === 'number') {
      const request = pending.get(response.id)
      if (request) {
        pending.delete(response.id)
        request.resolve(response)
      }
    }
  }
})

child.on('error', (error) => {
  for (const request of pending.values()) request.reject(error)
  pending.clear()
})
child.on('exit', (code) => {
  for (const request of pending.values()) request.reject(new Error(`MCP 服务提前退出（${code ?? 'unknown'}）`))
  pending.clear()
})

function request(method: string, params?: Record<string, unknown>): Promise<JsonRpcResponse> {
  const id = ++nextId
  let timeout: ReturnType<typeof setTimeout> | undefined
  const response = new Promise<JsonRpcResponse>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    timeout = setTimeout(() => {
      pending.delete(id)
      reject(new Error(`等待 MCP ${method} 响应超时`))
    }, 5000)
  })
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }) + '\n')
  return response.finally(() => {
    if (timeout) clearTimeout(timeout)
  })
}

function makeBasTestDanmaku(
  id: string,
  overrides: {
    layer?: number
    startTime?: number
    duration?: number
    moveDuration?: number
    delay?: number
    easing?: 'speedup' | 'speeddown'
    text?: string
    font?: string
    size?: number
    color?: string
    stroke?: boolean
    startX?: number
    startY?: number
    endX?: number
    endY?: number
    zRotate?: number
    yRotate?: number
    opacityFrom?: number
    opacityTo?: number
  } = {}
): DanmakuItem {
  const startX = overrides.startX ?? 100
  const startY = overrides.startY ?? 100
  return {
    id,
    layer: overrides.layer ?? 0,
    startTime: overrides.startTime ?? 0,
    content: {
      text: overrides.text ?? `text_${id}`,
      font: overrides.font ?? 'Microsoft YaHei',
      size: overrides.size ?? 24,
      color: overrides.color ?? '#ffffff',
      stroke: overrides.stroke ?? false,
    },
    transform: {
      start: { x: startX, y: startY },
      end: { x: overrides.endX ?? startX, y: overrides.endY ?? startY },
      zRotate: overrides.zRotate ?? 0,
      yRotate: overrides.yRotate ?? 0,
    },
    opacity: {
      from: overrides.opacityFrom ?? 1,
      to: overrides.opacityTo ?? 1,
    },
    animation: {
      duration: overrides.duration ?? 1000,
      moveDuration: overrides.moveDuration ?? 0,
      delay: overrides.delay ?? 0,
      easing: overrides.easing ?? 'speedup',
    },
  }
}

function parseBasDurationMs(token: string): number {
  if (token.endsWith('ms')) return Number(token.slice(0, -2))
  if (token.endsWith('s')) return Math.round(Number(token.slice(0, -1)) * 1000)
  throw new Error(`无法解析 BAS 时长字面量: ${token}`)
}

function runBasExporterUnitTests() {
  // 1. 严格非重叠一致性：哪怕仅重叠 1ms 也绝不合并或截断
  {
    const overlapping = [
      makeBasTestDanmaku('1', { text: 'A', startTime: 0, duration: 1001 }),
      makeBasTestDanmaku('2', { text: 'A', startTime: 1000, duration: 1000 }),
    ]
    const res = exportM7ToBas(overlapping, { coordinateMode: 'pixel', includeComments: false })
    assert.equal(res.stats.basObjectCount, 2, '重叠 1ms 的弹幕不应合并')
    assert.equal(res.stats.maxConcurrentCount, 2)
  }

  // 2. 动态 M7 zIndex 分配：合并链后续段必须按全局 M7 层级动态覆盖中间插入弹幕
  {
    const items = [
      makeBasTestDanmaku('a1', { text: 'A', startTime: 0, duration: 1000, layer: 0, startX: 10, endX: 10 }),
      makeBasTestDanmaku('b', { text: 'B', startTime: 500, duration: 2000, layer: 0, startX: 10, endX: 10 }),
      makeBasTestDanmaku('a2', { text: 'A', startTime: 1000, duration: 1000, layer: 0, startX: 10, endX: 10 }),
    ]
    const res = exportM7ToBas(items, { coordinateMode: 'pixel', includeComments: false })
    assert.equal(res.stats.basObjectCount, 2)
    assert.equal(res.stats.maxConcurrentCount, 2)
    // dm_1 (a1 -> a2) 初始 zIndex=1，1s 后动态切到 zIndex=3（高于 dm_2 的 zIndex=2）
    assert.match(res.basScript, /def text dm_1 \{[\s\S]*?zIndex = 1[\s\S]*?\}/)
    assert.match(res.basScript, /def text dm_2 \{[\s\S]*?zIndex = 2[\s\S]*?\}/)
    assert.match(res.basScript, /set dm_1 \{\} 1s\nthen set dm_1 \{ zIndex = 3 \} 1s, "steps\(1,start\)"/)
  }

  // 3. 极端对象复用逼近最大同屏数：不同文本/字号/颜色/位置/层级非重叠弹幕合并为单对象单链
  {
    const seq = Array.from({ length: 6 }, (_, i) =>
      makeBasTestDanmaku(String(i + 1), {
        text: `第${i + 1}句`,
        size: 20 + i * 4,
        color: i % 2 === 0 ? '#ffffff' : '#ff3366',
        startTime: i * 1000,
        duration: 1000,
        startX: 50 + i * 20,
        endX: 150 + i * 20,
        moveDuration: i === 2 ? 500 : 0,
        delay: i === 2 ? 200 : 0,
        zRotate: i * 15,
      })
    )
    const res = exportM7ToBas(seq, { coordinateMode: 'pixel', includeComments: false })
    assert.equal(res.stats.basObjectCount, 1, '非重叠同字体描边弹幕应合并为 1 个 BAS 对象')
    assert.equal(res.stats.maxConcurrentCount, 1)
    assert.equal(res.stats.mergedChainCount, 1)
    // 含文本/字号瞬变时必须省略 def.duration 且仅生成唯一一条顶层 then 链
    assert.ok(!/def text dm_1 \{[\s\S]*?duration =/.test(res.basScript), '单链瞬变对象不应输出 def.duration')
    const topLevelSets = res.basScript.split('\n\n').filter((block) => block.startsWith('set '))
    assert.equal(topLevelSets.length, 1, '单链瞬变对象仅允许存在一条顶层 set/then 链')
    const stepDurations = Array.from(topLevelSets[0].matchAll(/\} (\d+(?:\.\d+)?(?:ms|s))/g)).map((m) =>
      parseBasDurationMs(m[1])
    )
    const totalStepMs = stepDurations.reduce((a, b) => a + b, 0)
    assert.equal(totalStepMs, 6000, '单链总时长必须精确等于链终时刻')
    assert.ok(res.basScript.includes('content = "第6句"'))
    assert.ok(res.basScript.includes('zIndex = 6'))
    assert.ok(res.basScript.includes('color = 0xff3366'))
  }

  // 4. 多并发密集场景：总对象数压缩至精确最大同屏数（3）
  {
    const items: DanmakuItem[] = []
    for (let i = 0; i < 12; i += 1) {
      const slot = i % 3
      const round = Math.floor(i / 3)
      items.push(
        makeBasTestDanmaku(`p_${i}`, {
          text: `字_${i}`,
          startTime: round * 1000 + slot * 100,
          duration: 900,
          layer: slot,
        })
      )
    }
    const res = exportM7ToBas(items, { coordinateMode: 'pixel', includeComments: false })
    assert.equal(res.stats.maxConcurrentCount, 3)
    assert.equal(res.stats.basObjectCount, 3, '12 条同屏峰值 3 的弹幕应精确压缩为 3 个 BAS 对象')
  }

  // 5. BAS v2 不可变属性隔离（font / stroke）与并发移动+渐变 / <12px->=12px 安全防护
  {
    const diffImmutable = [
      makeBasTestDanmaku('f1', { font: 'Microsoft YaHei', stroke: false, startTime: 0, duration: 1000 }),
      makeBasTestDanmaku('f2', { font: 'SimHei', stroke: false, startTime: 1000, duration: 1000 }),
      makeBasTestDanmaku('f3', { font: 'Microsoft YaHei', stroke: true, startTime: 2000, duration: 1000 }),
    ]
    assert.equal(exportM7ToBas(diffImmutable, { includeComments: false }).stats.basObjectCount, 3)

    // 并发二次位移 + 线性透明渐变对象不可跨文本合并，但可同文本/同字号正交通道复用（含动态颜色与 zIndex）
    const parallelAndText = [
      makeBasTestDanmaku('m1', {
        text: 'Same',
        size: 24,
        color: '#ffffff',
        startTime: 0,
        duration: 1000,
        startX: 0,
        endX: 200,
        moveDuration: 1000,
        opacityFrom: 0,
        opacityTo: 1,
      }),
      makeBasTestDanmaku('m2', {
        text: 'Diff',
        size: 24,
        startTime: 1000,
        duration: 1000,
      }),
      makeBasTestDanmaku('m3', {
        text: 'Same',
        size: 24,
        color: '#00ff00',
        startTime: 1000,
        duration: 1000,
        startX: 200,
        endX: 400,
        moveDuration: 1000,
        opacityFrom: 1,
        opacityTo: 0,
      }),
    ]
    const resParallel = exportM7ToBas(parallelAndText, { coordinateMode: 'pixel', includeComments: false })
    assert.equal(resParallel.stats.basObjectCount, 2, 'm1 与 m3 应合并为正交通道对象，m2 保持独立')
    assert.match(resParallel.basScript, /set dm_1 \{\} 1s\nthen set dm_1 \{ color = 0x00ff00 \} 1s, "steps\(1,start\)"/)
    assert.match(resParallel.basScript, /set dm_1 \{\} 1s\nthen set dm_1 \{ zIndex = 3 \} 1s, "steps\(1,start\)"/)

    // 小字号 <12px 后不得切回 >=12px
    const smallToLarge = [
      makeBasTestDanmaku('s1', { text: 'S', size: 10, startTime: 0, duration: 1000 }),
      makeBasTestDanmaku('s2', { text: 'L', size: 24, startTime: 1000, duration: 1000 }),
    ]
    assert.equal(exportM7ToBas(smallToLarge, { includeComments: false }).stats.basObjectCount, 2)
  }

  // 6. Mode-9 XML 导出：真实换行替换为字面 \n，且场景按静默间隔正常拆分
  {
    const xmlItems = [
      makeBasTestDanmaku('x1', { text: '第一行\n第二行', startTime: 0, duration: 1000 }),
      makeBasTestDanmaku('x2', { text: '后续<测试>&', startTime: 1200, duration: 1000 }),
      makeBasTestDanmaku('x3', { text: '第二场景', startTime: 8000, duration: 1000 }),
    ]
    const xmlRes = exportM7ToBas(xmlItems, {
      format: 'xml',
      splitScenes: true,
      sceneGapThresholdMs: 3000,
      includeComments: true,
      sendTimeBaseSec: 1700000000,
    })
    assert.equal(xmlRes.stats.sceneCount, 2, '静默间隔 >= 3000ms 应拆分为 2 个场景')
    assert.equal(xmlRes.stats.basObjectCount, 2, '两个场景各合并为 1 个 BAS 对象')
    const dMatches = Array.from(xmlRes.output.matchAll(/<d p="[^"]+">([\s\S]*?)<\/d>/g))
    assert.equal(dMatches.length, 2)
    for (const m of dMatches) {
      assert.ok(!/[\r\n]/.test(m[1]), 'XML <d> 内部不应包含真实换行符')
      assert.ok(m[1].includes('\\n'), 'XML <d> 内部应将真实换行替换为字面 \\n')
    }
    assert.ok(dMatches[0][1].includes('&lt;测试&gt;&amp;'), 'XML 特殊字符应正常转义')
    // 纯 BAS 脚本仍保留正常真实换行
    assert.ok(xmlRes.basScript.includes('\n'))
    // def 必须全部位于 set 之前，缓动字符串禁止空格
    for (const scene of xmlRes.scenes) {
      const lastDef = scene.script.lastIndexOf('def text ')
      const firstSet = scene.script.indexOf('\nset ')
      if (lastDef !== -1 && firstSet !== -1) {
        assert.ok(lastDef < firstSet, '所有 def 语句必须位于所有 set 语句之前')
      }
      assert.ok(!/cubic-bezier\([^)]*\s[^)]*\)/.test(scene.script), 'cubic-bezier 不得含空格')
      assert.ok(!/steps\([^)]*\s[^)]*\)/.test(scene.script), 'steps 不得含空格')
    }
  }
}

async function main() {
  assert.equal(compressIdList([]), '')
  assert.equal(compressIdList(['3', '1', '2', '7', '19']), '1~3,7,19')
  assert.equal(compressIdList(['1', '2']), '1~2')
  assert.equal(compressIdList(['007', '1', '2', "a'b", 'foo']), "1~2,'007','a\\'b','foo'")
  assert.deepEqual(expandIdList('1~3,7,19'), ['1', '2', '3', '7', '19'])
  assert.deepEqual(expandIdList("1~2,'007','a\\'b','foo'"), ['1', '2', '007', "a'b", 'foo'])
  assert.throws(() => expandIdList(''))
  assert.throws(() => expandIdList('1~20000', 10_000))
  console.log('ID 范围压缩与展开单元测试通过。')

  runBasExporterUnitTests()
  console.log('BAS 导出器智能链路合并、动态 zIndex 与 Mode-9 XML 换行转义单元测试通过。')

  try {
    const initialized = await request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'm7-editor-mcp-check', version: '1.0.0' }
    })
    if (initialized.error) throw new Error(initialized.error.message)
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')

    const listed = await request('tools/list')
    if (listed.error) throw new Error(listed.error.message)
    const tools = listed.result?.tools
    if (!Array.isArray(tools) || tools.length === 0) throw new Error('MCP 服务没有注册工具')
    const requiredTools = [
      'get_editor_state', 'measure_text', 'get_frame', 'list_danmakus',
      'apply_field_update', 'apply_field_updates', 'create_generated_danmakus',
      'create_danmakus', 'delete_danmakus',
      'update_editor_settings',
      'save_folder_project', 'backup_folder_project', 'get_file_system_state',
      'check_folder_project_path', 'create_folder_project', 'load_folder_project',
      'import_folder_project', 'edit_folder_project', 'delete_folder_project',
      'import_single_project', 'import_xml_danmakus', 'skip_folder_project',
      'reload_app', 'get_editor_logs', 'list_history_snapshots', 'get_history_snapshot',
      'jump_to_history_snapshot', 'run_preflight_check', 'export_xml', 'export_bas',
      'import_subtitles', 'manage_groups', 'manage_tracks', 'manage_markers', 'manage_bpm',
      'apply_stroke', 'center_danmakus', 'copy_coordinates', 'swap_coordinates',
      'mirror_danmakus', 'calculate_rotation', 'set_movement_length',
      'lock_movement_angle', 'split_danmakus', 'undo_edit', 'redo_edit',
      'export_video', 'get_video_export_status', 'cancel_video_export'
    ]
    const missingTools = requiredTools.filter((name) => !tools.some((tool: { name?: string }) => tool.name === name))
    if (missingTools.length) throw new Error(`MCP 服务缺少工具：${missingTools.join(', ')}`)
    for (const removedTool of ['execute_edit_command', 'update_current_time', 'select_by_command']) {
      if (tools.some((tool: { name?: string }) => tool.name === removedTool)) {
        throw new Error(`MCP 服务仍暴露已移除的 ${removedTool} 工具`)
      }
    }
    console.log(`MCP 握手成功，已发现 ${tools.length} 个工具。`)

    const assertRejected = async (label: string, name: string, args: Record<string, unknown>) => {
      const response = await request('tools/call', { name, arguments: args })
      if (!response.error && response.result?.isError !== true) {
        throw new Error(`${name} 没有拒绝${label}`)
      }
      return response
    }

    await assertRejected('无效镜像方向', 'mirror_danmakus', { select: 'all', axis: 'diagonal' })
    await assertRejected('缺少目标选择', 'mirror_danmakus', { axis: 'horizontal' })
    await assertRejected('select 与 ids 混用', 'mirror_danmakus', { select: 'all', ids: '1~3', axis: 'horizontal' })
    console.log('Zod 参数校验正常，无效镜像方向及缺失/冲突目标选择已在调用编辑器前拒绝。')

    const invalidCreate = await assertRejected('缺失弹幕输入', 'create_danmakus', {})
    const createErrorText = invalidCreate.result?.content?.find((item: { type?: string }) => item.type === 'text')?.text
    if (!String(createErrorText || invalidCreate.error?.message || '').includes('danmaku')) {
      throw new Error('创建工具没有返回可理解的输入错误')
    }
    await assertRejected('同时传入 danmaku 与 jsonPath', 'create_danmakus', {
      danmaku: {},
      jsonPath: 'demo.json'
    })
    await assertRejected('已移除的 relativeToCurrentTime 参数', 'create_danmakus', {
      jsonPath: 'demo.json',
      relativeToCurrentTime: false
    })
    await assertRejected('负 alignToTimeMs', 'create_danmakus', {
      jsonPath: 'demo.json',
      alignToTimeMs: -10
    })
    await assertRejected('无效弹幕颜色', 'create_danmakus', {
      danmaku: {
        layer: 0,
        startTime: 0,
        content: { text: 'a', font: 'Microsoft YaHei', size: 60, color: 'bad-color', stroke: false },
        transform: { start: { x: 0, y: 0 }, end: { x: 0, y: 0 }, zRotate: 0, yRotate: 0 },
        opacity: { from: 1, to: 1 },
        animation: { duration: 1000, moveDuration: 500, delay: 0, easing: 'speedup' }
      }
    })
    console.log('创建参数检查正常，缺失、冲突与畸形弹幕数据已在调用编辑器前拒绝。')

    await assertRejected('负时间', 'get_frame', { timeMs: -1 })
    await assertRejected('缺失时间参数', 'get_frame', {})
    await assertRejected('同时传入 timeMs 与 timesMs', 'get_frame', { timeMs: 0, timesMs: [0, 100] })
    await assertRejected('单帧传入 columns', 'get_frame', { timeMs: 0, columns: 2 })
    await assertRejected('超过 25 帧', 'get_frame', { timesMs: Array.from({ length: 26 }, (_, i) => i * 100) })
    await assertRejected('无效 range 区间', 'get_frame', { range: { startMs: 1000, endMs: 500, count: 4 } })
    await assertRejected('range.count 过小', 'get_frame', { range: { startMs: 0, endMs: 1000, count: 1 } })
    console.log('帧截图与多帧网格拼图参数检查正常。')

    await assertRejected('未知字段规则', 'create_generated_danmakus', {
      quantity: 1,
      rules: { unsupportedField: { mode: 'range', start: 0, end: 1 } }
    })
    await assertRejected('已移除的 relativeToCurrentTime 参数', 'create_generated_danmakus', {
      quantity: 1,
      relativeToCurrentTime: true,
      rules: { startTime: { mode: 'range', start: 0, end: 100 } }
    })
    await assertRejected('负 alignToTimeMs', 'create_generated_danmakus', {
      quantity: 1,
      alignToTimeMs: -1,
      rules: { startTime: { mode: 'range', start: 0, end: 100 } }
    })
    await assertRejected('越界颜色 alpha', 'create_generated_danmakus', {
      quantity: 2,
      rules: { 'content.color': { mode: 'relative', start: '#FFFFFF', target: '#000000', alpha: 1.5 } }
    })
    await assertRejected('无效颜色值', 'create_generated_danmakus', {
      quantity: 1,
      rules: { 'content.color': { mode: 'range', start: 'not-color', target: '#000000' } }
    })
    await assertRejected('inputPath 与 rules 混用', 'create_generated_danmakus', {
      inputPath: 'rules.json',
      quantity: 1,
      rules: { startTime: { mode: 'range', start: 0, end: 100 } }
    })
    await assertRejected('缺少 rules 且无 inputPath', 'create_generated_danmakus', {
      quantity: 1
    })
    await assertRejected('quantity 超过 10000 上限', 'create_generated_danmakus', {
      quantity: 10_001,
      rules: { startTime: { mode: 'range', start: 0, end: 100 } }
    })
    console.log('生成规则参数检查正常，未知字段、无效颜色、越界数量与文件互斥已在调用编辑器前拒绝。')

    await assertRejected('空 steps 数组', 'apply_field_updates', { select: 'all', steps: [] })
    await assertRejected('缺少目标选择', 'apply_field_updates', {
      steps: [[{ field: 'startTime', method: '100' }]]
    })
    await assertRejected('steps 与 inputPath 混用', 'apply_field_updates', {
      select: 'all',
      steps: [[{ field: 'startTime', method: '100' }]],
      inputPath: 'steps.json'
    })
    await assertRejected('缺少 steps 与 inputPath', 'apply_field_updates', { select: 'all' })
    await assertRejected('无效 upset 混合参数', 'apply_field_updates', {
      select: 'all',
      steps: [[{ field: 'transform.start.x', method: { op: 'upset', expr: '$startX' } }]]
    })
    await assertRejected('同一步内重复字段', 'apply_field_updates', {
      select: 'all',
      steps: [[
        { field: 'startTime', method: '100' },
        { field: 'startTime', method: '+50' }
      ]]
    })
    await assertRejected('内部命令字段名', 'apply_field_update', {
      select: 'all',
      field: '@danmaku.delete',
      method: '1'
    })
    await assertRejected('缺少目标选择', 'apply_field_update', {
      field: 'startTime',
      method: '+100'
    })
    console.log('字段更新参数检查正常，非法字段、缺失目标、同一步重复字段、文件互斥与无效 upset 已在调用编辑器前拒绝。')

    await assertRejected('缺少测量内容', 'measure_text', {})
    await assertRejected('text 与 inputPath 混用', 'measure_text', {
      text: 'hello',
      inputPath: 'items.json'
    })
    await assertRejected('inputPath 混用顶层 size 参数', 'measure_text', {
      inputPath: 'items.json',
      size: 40
    })
    await assertRejected('items 混用顶层 size 参数', 'measure_text', {
      items: [{ text: 'hello' }],
      size: 40
    })
    await assertRejected('过小字号 size < 1', 'measure_text', { text: 'hello', size: 0.2 })
    console.log('文字测量参数检查正常，缺少内容、混用参数与过小字号已在调用编辑器前拒绝。')

    await assertRejected('空白 ids 元素', 'list_danmakus', { ids: ['  '] })
    await assertRejected('ids 与 idsPath 混用', 'list_danmakus', { ids: '1~3', idsPath: 'ids.json' })
    await assertRejected('select 与 ids 混用', 'list_danmakus', { select: 'all', ids: '1~3' })
    await assertRejected('已移除的 selectedOnly 参数', 'list_danmakus', { selectedOnly: true })
    await assertRejected('idsOnly 与 outputPath 混用', 'list_danmakus', { idsOnly: true, outputPath: 'out.json' })
    await assertRejected('超限 limit', 'list_danmakus', { limit: 501 })
    await assertRejected('delete 缺少目标', 'delete_danmakus', {})
    await assertRejected('ids 与 inputPath 混用', 'delete_danmakus', { ids: '1~3', inputPath: 'ids.json' })
    await assertRejected('空编辑器设置对象', 'update_editor_settings', {})
    await assertRejected('非法运动角度', 'set_movement_length', { select: 'all', length: 100, angle: 'abc' })
    await assertRejected('非法描边颜色', 'apply_stroke', { select: 'all', width: 2, color: 'red' })
    await assertRejected('时间分割缺少 timeMs', 'split_danmakus', { select: 'all', mode: 'time' })
    await assertRejected('时间分割负 timeMs', 'split_danmakus', { select: 'all', mode: 'time', timeMs: -1 })
    await assertRejected('非时间分割传入 timeMs', 'split_danmakus', { select: 'all', mode: 'line', timeMs: 1000 })
    await assertRejected('缺少目标的 swap', 'swap_coordinates', {})
    await assertRejected('缺少目标的 calculate_rotation', 'calculate_rotation', {})
    await assertRejected('空白 snapshotId', 'get_history_snapshot', { snapshotId: '   ' })
    await assertRejected('无 outputPath 时 snapshot limit 超限', 'get_history_snapshot', { snapshotId: 'snap_1', limit: 501 })
    await assertRejected('jump_to_history_snapshot 缺参', 'jump_to_history_snapshot', {})
    await assertRejected('jump_to_history_snapshot 冲突参', 'jump_to_history_snapshot', { snapshotId: 's1', index: 0 })
    await assertRejected('export_xml 非 .xml 后缀', 'export_xml', { outputPath: 'out.txt' })
    await assertRejected('export_bas 已移除的 seamToleranceMs 参数', 'export_bas', {
      outputPath: 'out.bas',
      seamToleranceMs: 50
    })
    await assertRejected('export_bas 已移除的 positionTolerancePx 参数', 'export_bas', {
      outputPath: 'out.bas',
      positionTolerancePx: 2
    })
    await assertRejected('import_subtitles 缺少来源', 'import_subtitles', {})
    await assertRejected('import_subtitles 同时传 filePath 与 content', 'import_subtitles', { filePath: 'a.srt', content: '1' })
    await assertRejected('manage_groups 空 operations', 'manage_groups', { operations: [] })
    await assertRejected('manage_groups create 缺目标', 'manage_groups', { operations: [{ op: 'create', name: 'g' }] })
    await assertRejected('manage_tracks set 缺 layer', 'manage_tracks', { operations: [{ op: 'set', name: 'BG' }] })
    await assertRejected('manage_tracks set 缺属性', 'manage_tracks', { operations: [{ op: 'set', layer: 0 }] })
    await assertRejected('manage_markers update 缺字段', 'manage_markers', { operations: [{ op: 'update', id: 'm1' }] })
    await assertRejected('manage_bpm 空 operations', 'manage_bpm', { operations: [] })
    await assertRejected('manage_bpm setConfig 缺字段', 'manage_bpm', { operations: [{ op: 'setConfig' }] })
    await assertRejected('manage_bpm update 缺字段', 'manage_bpm', { operations: [{ op: 'update', id: 'bpm_1' }] })
    await assertRejected('manage_bpm replaceSegments 空数组', 'manage_bpm', { operations: [{ op: 'replaceSegments', segments: [] }] })
    await assertRejected('manage_bpm 无效 queryBeats 区间', 'manage_bpm', { queryBeats: { startMs: 2000, endMs: 1000 } })
    await assertRejected('manage_bpm 无 outputPath 时 maxCount 超限', 'manage_bpm', { queryBeats: { startMs: 0, endMs: 10000, maxCount: 2000 } })
    await assertRejected('无 outputPath 时日志 limit 超限', 'get_editor_logs', { limit: 501 })
    await assertRejected('空 get_frame outputPath', 'get_frame', { timeMs: 0, outputPath: '   ' })

    const preflightTool = tools.find((tool: { name?: string }) => tool.name === 'run_preflight_check') as
      | { annotations?: { readOnlyHint?: boolean } }
      | undefined
    if (preflightTool?.annotations?.readOnlyHint !== true) {
      throw new Error('run_preflight_check 没有声明 readOnlyHint=true')
    }
    const copyTool = tools.find((tool: { name?: string }) => tool.name === 'copy_coordinates') as
      | { inputSchema?: { required?: string[] } }
      | undefined
    if (copyTool?.inputSchema?.required?.includes('direction')) {
      throw new Error('copy_coordinates.direction 不应为必填字段')
    }
    console.log('查询、筛选、工具栏、体检、导出、导入与批量管理工具参数校验正常。')

    await assertRejected('同时指定 fromCurrent 和 fromProjectPath', 'create_folder_project', {
      name: 'demo',
      fromCurrent: true,
      fromProjectPath: 'demo.json'
    })
    await assertRejected('缺少待更新字段', 'edit_folder_project', { projectPath: 'demo' })
    await assertRejected('空白工程名称', 'check_folder_project_path', { name: '   ' })
    await assertRejected('未知参数', 'reload_app', { unexpected: true })

    const statusTool = tools.find((tool: { name?: string }) => tool.name === 'get_video_export_status') as
      | { annotations?: { readOnlyHint?: boolean } }
      | undefined
    if (statusTool?.annotations?.readOnlyHint !== true) {
      throw new Error('get_video_export_status 没有声明 readOnlyHint=true')
    }
    for (const [label, name, args] of [
      ['不支持的视频扩展名', 'export_video', { outputPath: 'demo.avi' }],
      ['扩展名与 container 不一致', 'export_video', { outputPath: 'demo.mp4', container: 'webm' }],
      ['WebM 不支持 H.264 编码', 'export_video', { outputPath: 'demo.webm', codec: 'avc' }],
      ['MP4 不支持 ProRes 编码', 'export_video', { outputPath: 'demo.mp4', codec: 'prores' }],
      ['ProRes 与 WebCodecs 冲突', 'export_video', { outputPath: 'demo.mov', codec: 'prores', encoder: 'webcodecs' }],
      ['不支持的编码器选项', 'export_video', { outputPath: 'demo.mp4', encoder: 'invalid' }],
      ['奇数宽度', 'export_video', { outputPath: 'demo.mp4', width: 1921 }],
      ['无效时间范围', 'export_video', { outputPath: 'demo.mp4', startMs: 1000, endMs: 500 }],
      ['不支持的帧率', 'export_video', { outputPath: 'demo.mp4', fps: 50 }],
      ['越界 waitMs', 'get_video_export_status', { waitMs: 70000 }],
      ['空 jobId', 'cancel_video_export', { jobId: '   ' }]
    ] as const) {
      await assertRejected(label, name, args)
    }
    console.log('文件系统、视频导出与重启工具参数检查正常，无效组合与未知参数已在调用编辑器前拒绝。')

    const state = await request('tools/call', { name: 'get_editor_state', arguments: {} })
    if (state.error) throw new Error(state.error.message)
    if (state.result?.isError) {
      const message = state.result.content?.find((item: { type?: string }) => item.type === 'text')?.text || '未知错误'
      if (String(message).includes('编辑器服务离线')) {
        console.log(`MCP 工具调用成功；当前没有检测到运行中的 m7-editor 会话（${message}）。启动 npm run tauri dev 后再运行本检查即可验证桥接。`)
        return
      }
      throw new Error(String(message))
    }
    const stateText = state.result?.content?.find((item: { type?: string }) => item.type === 'text')?.text || ''
    assert.equal(state.result?.structuredContent, undefined, 'MCP 返回不应重复附带 structuredContent')
    assert.ok(!stateText.includes('\n'), 'MCP 返回应使用紧凑单行 JSON')
    const parsedState = JSON.parse(stateText) as { uiSelectedIds?: unknown; currentTime?: unknown; projectSettings?: unknown }
    assert.equal(typeof parsedState.uiSelectedIds, 'string', 'uiSelectedIds 应返回压缩范围字符串')
    assert.equal(parsedState.currentTime, undefined, 'get_editor_state 不应返回播放头 currentTime')
    assert.ok(parsedState.projectSettings && typeof parsedState.projectSettings === 'object', 'get_editor_state 应返回 projectSettings')
    console.log('MCP 工具调用成功，当前编辑器状态：')
    console.log(stateText || '(无文本结果)')
  } finally {
    child.stdin.end()
    if (child.exitCode === null && child.signalCode === null) {
      await Promise.race([
        new Promise<void>((resolve) => child.once('exit', () => resolve())),
        new Promise<void>((resolve) => setTimeout(resolve, 1000))
      ])
      if (child.exitCode === null && child.signalCode === null) child.kill()
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
