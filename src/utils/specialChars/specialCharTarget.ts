import { ref } from 'vue'

export type EditableTextElement = HTMLInputElement | HTMLTextAreaElement

export interface SpecialCharTargetSnapshot {
  element: EditableTextElement
  label: string
  selectionStart: number
  selectionEnd: number
}

export const SPECIAL_CHAR_INSERTED_EVENT = 'm7-special-char-inserted'

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'date',
  'datetime-local',
  'file',
  'hidden',
  'image',
  'month',
  'number',
  'radio',
  'range',
  'reset',
  'submit',
  'time',
  'week',
])

const lastTarget = ref<SpecialCharTargetSnapshot | null>(null)
let trackingCount = 0

function isElementVisible(el: HTMLElement): boolean {
  if (!el.isConnected) return false
  const style = window.getComputedStyle(el)
  if (style.display === 'none' || style.visibility === 'hidden') return false
  const rect = el.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0
}

export function isEligibleSpecialCharTarget(node: EventTarget | null): node is EditableTextElement {
  if (!(node instanceof HTMLTextAreaElement) && !(node instanceof HTMLInputElement)) {
    return false
  }
  if (node.disabled || node.readOnly) {
    return false
  }
  if (node.closest('[data-special-char-picker="true"]')) {
    return false
  }
  if (node instanceof HTMLInputElement) {
    const type = (node.type || 'text').toLowerCase()
    if (NON_TEXT_INPUT_TYPES.has(type)) {
      return false
    }
  }
  return true
}

export function resolveTargetLabel(el: EditableTextElement): string {
  const explicit = el.dataset.specialCharTarget?.trim()
  if (explicit) return explicit

  const ariaLabel = el.getAttribute('aria-label')?.trim()
  if (ariaLabel) return ariaLabel

  if (el.id) {
    const boundLabel = document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent?.trim()
    if (boundLabel) return boundLabel
  }

  const parentLabel = el.closest('label')
  if (parentLabel) {
    const spanText = parentLabel.querySelector('span')?.textContent?.trim()
    if (spanText) return spanText
  }

  const formGroupLabel = el.closest('.form-group')?.querySelector('label')?.textContent?.trim()
  if (formGroupLabel) return formGroupLabel

  const placeholder = el.placeholder?.trim()
  if (placeholder) {
    return placeholder.length > 22 ? `${placeholder.slice(0, 22)}…` : placeholder
  }

  return el instanceof HTMLTextAreaElement ? '文本输入框' : '输入框'
}

function captureSelection(el: EditableTextElement): { start: number; end: number } {
  try {
    const len = el.value.length
    const start = typeof el.selectionStart === 'number' ? el.selectionStart : len
    const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : start
    return {
      start: Math.max(0, Math.min(len, start)),
      end: Math.max(0, Math.min(len, end)),
    }
  } catch {
    const len = el.value.length
    return { start: len, end: len }
  }
}

export function registerSpecialCharTarget(el: EditableTextElement, labelOverride?: string) {
  if (!isEligibleSpecialCharTarget(el)) return
  const { start, end } = captureSelection(el)
  lastTarget.value = {
    element: el,
    label: labelOverride?.trim() || resolveTargetLabel(el),
    selectionStart: start,
    selectionEnd: end,
  }
}

export function refreshActiveSpecialCharTarget() {
  const active = document.activeElement
  if (isEligibleSpecialCharTarget(active) && isElementVisible(active)) {
    registerSpecialCharTarget(active)
    return
  }

  if (lastTarget.value && !isElementVisible(lastTarget.value.element)) {
    lastTarget.value = null
  }
}

export function getActiveSpecialCharTarget(): SpecialCharTargetSnapshot | null {
  const active = document.activeElement
  if (isEligibleSpecialCharTarget(active) && isElementVisible(active)) {
    const { start, end } = captureSelection(active)
    const snapshot: SpecialCharTargetSnapshot = {
      element: active,
      label: resolveTargetLabel(active),
      selectionStart: start,
      selectionEnd: end,
    }
    lastTarget.value = snapshot
    return snapshot
  }

  if (lastTarget.value && isElementVisible(lastTarget.value.element)) {
    return lastTarget.value
  }

  // 回退：如果编辑面板文本输入框当前可见，则优先将其作为默认目标
  const fallback = document.querySelector<HTMLTextAreaElement>('textarea[data-special-char-default="true"]')
  if (fallback && isEligibleSpecialCharTarget(fallback) && isElementVisible(fallback)) {
    const { start, end } = captureSelection(fallback)
    return {
      element: fallback,
      label: resolveTargetLabel(fallback),
      selectionStart: start,
      selectionEnd: end,
    }
  }

  return null
}

export function useSpecialCharTargetRef() {
  return lastTarget
}

function syncTargetSelectionFromEvent(event: Event) {
  const target = event.target
  if (isEligibleSpecialCharTarget(target) && isElementVisible(target)) {
    registerSpecialCharTarget(target)
  }
}

function onDocumentSelectionChange() {
  const active = document.activeElement
  if (isEligibleSpecialCharTarget(active) && isElementVisible(active)) {
    registerSpecialCharTarget(active)
  }
}

export function startSpecialCharTargetTracking(): () => void {
  trackingCount += 1
  if (trackingCount === 1) {
    document.addEventListener('focusin', syncTargetSelectionFromEvent, true)
    document.addEventListener('keyup', syncTargetSelectionFromEvent, true)
    document.addEventListener('mouseup', syncTargetSelectionFromEvent, true)
    document.addEventListener('input', syncTargetSelectionFromEvent, true)
    document.addEventListener('selectionchange', onDocumentSelectionChange)
  }

  return () => {
    trackingCount = Math.max(0, trackingCount - 1)
    if (trackingCount === 0) {
      document.removeEventListener('focusin', syncTargetSelectionFromEvent, true)
      document.removeEventListener('keyup', syncTargetSelectionFromEvent, true)
      document.removeEventListener('mouseup', syncTargetSelectionFromEvent, true)
      document.removeEventListener('input', syncTargetSelectionFromEvent, true)
      document.removeEventListener('selectionchange', onDocumentSelectionChange)
    }
  }
}

export interface InsertTextResult {
  inserted: boolean
  targetLabel: string
  insertedText: string
}

/**
 * 将文本精确插入指定输入框的光标/选区位置，并保持 Vue v-model 与原生撤销栈同步
 */
export function insertTextIntoElement(
  el: EditableTextElement,
  text: string,
  options?: { selectionStart?: number; selectionEnd?: number; focus?: boolean }
): boolean {
  if (!isEligibleSpecialCharTarget(el) || !isElementVisible(el)) {
    return false
  }

  const wasFocused = document.activeElement === el
  const len = el.value.length
  const fallbackSel = captureSelection(el)
  const start = Math.max(0, Math.min(len, options?.selectionStart ?? fallbackSel.start))
  const end = Math.max(start, Math.min(len, options?.selectionEnd ?? fallbackSel.end))

  let toInsert = text
  if (el.maxLength > 0) {
    const remaining = el.maxLength - (len - (end - start))
    if (remaining <= 0) {
      return false
    }
    toInsert = toInsert.slice(0, remaining)
  }

  if (options?.focus !== false && !wasFocused) {
    el.focus({ preventScroll: true })
  }

  try {
    el.setSelectionRange(start, end)
  } catch {
    // 某些特殊 input 类型不支持 setSelectionRange
  }

  const beforeValue = el.value
  let insertedByExecCommand = false
  if (document.activeElement === el && typeof document.execCommand === 'function') {
    try {
      insertedByExecCommand = document.execCommand('insertText', false, toInsert)
    } catch {
      insertedByExecCommand = false
    }
  }

  const replacedIdentical = beforeValue.slice(start, end) === toInsert
  if (!insertedByExecCommand || (!replacedIdentical && el.value === beforeValue)) {
    const nextValue = beforeValue.slice(0, start) + toInsert + beforeValue.slice(end)
    const proto = el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype
    const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
    if (nativeSetter) {
      nativeSetter.call(el, nextValue)
    } else {
      el.value = nextValue
    }

    const nextCaret = start + toInsert.length
    try {
      el.setSelectionRange(nextCaret, nextCaret)
    } catch {
      // ignore
    }

    el.dispatchEvent(
      typeof InputEvent === 'function'
        ? new InputEvent('input', {
            bubbles: true,
            cancelable: false,
            inputType: 'insertText',
            data: toInsert,
          })
        : new Event('input', { bubbles: true })
    )
  }

  const afterSel = captureSelection(el)
  lastTarget.value = {
    element: el,
    label: resolveTargetLabel(el),
    selectionStart: afterSel.start,
    selectionEnd: afterSel.end,
  }

  el.dispatchEvent(
    new CustomEvent(SPECIAL_CHAR_INSERTED_EVENT, {
      bubbles: true,
      detail: { text: toInsert, value: el.value },
    })
  )

  return true
}

export function insertTextIntoActiveTarget(text: string): InsertTextResult {
  const snapshot = getActiveSpecialCharTarget()
  if (!snapshot) {
    return { inserted: false, targetLabel: '', insertedText: text }
  }

  const inserted = insertTextIntoElement(snapshot.element, text, {
    selectionStart: snapshot.selectionStart,
    selectionEnd: snapshot.selectionEnd,
    focus: true,
  })

  return {
    inserted,
    targetLabel: snapshot.label,
    insertedText: text,
  }
}
