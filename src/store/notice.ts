import { defineStore } from 'pinia'
import { saveBlobWithFallback } from '@/store/editor'
import { formatDateTime, formatDuration } from '@/utils/common/time'
import { appendLogToFile, isTauriRuntime } from '@/platform/tauriBackend'

export type NoticeType = 'info' | 'success' | 'warn' | 'error' | undefined

export interface LogEntry {
  id: number
  timestamp: string
  type: NoticeType
  message: string
  AdditionalInfo: any
}

const MAX_LOG_ENTRIES = 2000
let confirmResolve: ((value: boolean) => void) | null = null
let lastLogId = 0

function createUniqueLogId(): number {
  lastLogId = Math.max(Date.now(), lastLogId + 1)
  return lastLogId
}

function serializeAdditionalInfo(value: unknown) {
  if (value == null) {
    return ''
  }

  if (typeof value === 'string') {
    return value
  }

  if (
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    return String(value)
  }

  if (value instanceof Error) {
    return value.stack || `${value.name}: ${value.message}`
  }

  try {
    return safeStringify(value) || ''
  } catch {
    return String(value)
  }
}

function safeStringify(value: unknown) {
  const seen = new WeakSet<object>()

  return JSON.stringify(
    value,
    (_key, currentValue) => {
      if (typeof currentValue === 'bigint') {
        return `${currentValue}n`
      }

      if (currentValue instanceof Error) {
        return {
          name: currentValue.name,
          message: currentValue.message,
          stack: currentValue.stack
        }
      }

      if (currentValue && typeof currentValue === 'object') {
        if (seen.has(currentValue)) {
          return '[Circular]'
        }
        seen.add(currentValue)
      }

      return currentValue
    },
    2
  )
}

function buildLogMarkdown(logList: LogEntry[]): string {
  const logs = [...<LogEntry[]>(logList)]
  const createdAt = formatDateTime(Date.now())

  const timestamps = logs
    .map((item) => item.id)
    .filter((value): value is number => Number.isFinite(value))

  let firstTimestamp: number | null = null
  let lastTimestamp: number | null = null
  for (const ts of timestamps) {
    if (firstTimestamp === null || ts < firstTimestamp) firstTimestamp = ts
    if (lastTimestamp === null || ts > lastTimestamp) lastTimestamp = ts
  }
  const timeSpan = firstTimestamp !== null && lastTimestamp !== null
    ? formatDuration(lastTimestamp - firstTimestamp)
    : '0秒'

  const lines: string[] = [
    '# 日志信息',
    '## 日志文件头',
    `- 文件生成时间：${createdAt}`,
    `- 日志数量：${logs.length}`,
    `- 起始时间：${firstTimestamp !== null ? formatDateTime(firstTimestamp) : '无'}`,
    `- 结束时间：${lastTimestamp !== null ? formatDateTime(lastTimestamp) : '无'}`,
    `- 时间跨度：${timeSpan}`,
    ''
  ]

  logs.forEach((item) => {
    const type = item.type ?? 'log'
    const extraInfo = serializeAdditionalInfo(item.AdditionalInfo)

    lines.push(`### 时间：${item.timestamp} id：${item.id}`)
    lines.push(`[${type}] ${item.message}`)

    if (extraInfo.trim()) {
      lines.push('')
      lines.push('```text')
      lines.push(extraInfo)
      lines.push('```')
    }

    lines.push('')
  })

  return lines.join('\n').trimEnd() + '\n'
}

export const useNoticeStore = defineStore('notice', {
  state: () => {
    return {
      isVisible: false,
      type: 'info',
      title: '',
      popMessage: '',
      logMessage: '',
      isConfirm: false,
      lastLogTime: Date.now(),
      logList: <LogEntry[]>([])
    }
  },

  actions: {
    addLog(msg: string, noticeType?: NoticeType, AdditionalInfo?: any) {
      const now = Date.now()
      const entry: LogEntry = {
        id: createUniqueLogId(),
        timestamp: new Date(now).toLocaleTimeString(),
        type: noticeType,
        message: msg,
        AdditionalInfo
      }

      this.logList.push(entry)
      if (this.logList.length > MAX_LOG_ENTRIES) {
        this.logList.splice(0, this.logList.length - MAX_LOG_ENTRIES)
      }

      this.lastLogTime = now

      if (isTauriRuntime()) {
        const hasExtra = entry.AdditionalInfo !== undefined && entry.AdditionalInfo !== null
        const extraText = hasExtra ? serializeAdditionalInfo(entry.AdditionalInfo) : ''
        const line = `[${entry.timestamp}] [${entry.type ?? 'log'}] ${entry.message}${extraText ? '\n' + extraText + '\n' : ''}`
        void appendLogToFile(line).catch((error) => {
          console.warn('[日志] 写入后端日志失败', error)
        })
      }
    },

    log(msg: string, noticeType?: NoticeType, AdditionalInfo?: any) {
      this.logMessage = msg
      this.addLog(msg, noticeType, AdditionalInfo)
    },

    alert(msg: string, alertType: NoticeType = 'info', alertTitle = '提示', AdditionalInfo?: any) {
      if (confirmResolve) {
        const pendingResolve = confirmResolve
        confirmResolve = null
        pendingResolve(false)
      }
      this.isConfirm = false
      this.type = alertType
      this.title = alertTitle
      this.popMessage = msg
      this.isVisible = true
      
      this.addLog(msg, alertType, AdditionalInfo)
    },

    confirm(msg: string, alertTitle = '请确认'): Promise<boolean> {
      if (confirmResolve) {
        const pendingResolve = confirmResolve
        confirmResolve = null
        pendingResolve(false)
      }
      this.isConfirm = true
      this.type = 'warn'
      this.title = alertTitle
      this.popMessage = msg
      this.isVisible = true

      this.addLog(msg, 'warn')

      return new Promise((resolve) => {
        confirmResolve = resolve
      })
    },

    // --- 弹窗按钮点击事件 ---
    handleAction(result: boolean) {
      this.isVisible = false
      this.addLog(`用户点击了: ${result ? '确定' : '取消'}`, 'info')
      if (confirmResolve) {
        const resolve = confirmResolve
        confirmResolve = null
        resolve(result)
      }
    },

    async exportLogs() {
      const markdown = buildLogMarkdown(this.logList)
      const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
      const safeTimestamp = formatDateTime(Date.now()).replace(/:/g, '-')

      await saveBlobWithFallback(blob, `notice-logs_${safeTimestamp}.md`, {
        description: 'Markdown 日志文件',
        accept: {
          'text/markdown': ['.md']
        }
      })
    }
  }
})
