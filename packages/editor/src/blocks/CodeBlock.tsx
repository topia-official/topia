import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Copy } from 'lucide-react'
import { codeLanguage, codeLanguages, highlightCode, loadCodeLanguage } from './code-languages.js'

interface Props {
  language: string
  value: string
  readOnly?: boolean
  onEdit: (value: string) => void
  onLanguage: (value: string) => void
  onError: (error: unknown) => void
}

export function CodeBlock({ language, value, readOnly, onEdit, onLanguage, onError }: Props) {
  const body = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mounted = useRef(false)
  const [copied, setCopied] = useState(false)
  const [composing, setComposing] = useState(false)
  const [loaded, setLoaded] = useState<ReturnType<typeof codeLanguage>>()
  const languageKey = codeLanguage(language)
  const html = useMemo(() => !composing && languageKey && loaded === languageKey ? highlightCode(languageKey, value) : undefined,
    [composing, languageKey, loaded, value])

  useEffect(() => {
    let current = true
    if (languageKey) void loadCodeLanguage(languageKey).then(ready => { if (ready && current) setLoaded(languageKey) })
    return () => { current = false }
  }, [languageKey])

  function syncScroll() {
    const textarea = field.current
    const frame = body.current
    if (!textarea || !frame) return
    frame.style.setProperty('--ln-code-scroll-x', -textarea.scrollLeft + 'px')
    frame.style.setProperty('--ln-code-scroll-y', -textarea.scrollTop + 'px')
    frame.style.setProperty('--ln-code-gutter', (textarea.offsetWidth - textarea.clientWidth) + 'px')
  }

  useLayoutEffect(() => {
    const observer = new ResizeObserver(syncScroll)
    if (field.current) observer.observe(field.current)
    syncScroll()
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(syncScroll, [value, html])
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (copiedTimer.current) clearTimeout(copiedTimer.current)
    }
  }, [])

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      if (!mounted.current) return
      setCopied(true)
      if (copiedTimer.current) clearTimeout(copiedTimer.current)
      copiedTimer.current = setTimeout(() => setCopied(false), 1400)
    } catch (cause) {
      onError(cause)
    }
  }

  const trailingLine = !value || /[\r\n]$/.test(value) ? '\u200b' : ''
  return <div className="ln-code-block" data-code-block="" data-empty={!value || undefined}>
    <div className="ln-code-header" data-page-find-ignore="">
      <label className="ln-code-language">
        <select aria-label="代码语言" value={languageKey ?? language} disabled={readOnly} onChange={event => onLanguage(event.target.value)}>
          {!languageKey && <option value={language}>{language}</option>}
          {codeLanguages.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select>
        {!readOnly && <ChevronDown size={12} aria-hidden />}
      </label>
      {value && <button type="button" className="ln-code-copy" aria-label={copied ? '已复制代码' : '复制代码'}
        title={copied ? '已复制' : '复制代码'} onClick={() => void copy()}>
        {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
        <span>{copied ? '已复制' : '复制'}</span>
      </button>}
    </div>
    <div ref={body} className="ln-code-body" data-highlighted={html !== undefined || undefined}>
      <pre className="ln-code-preview" aria-hidden="true" data-page-find-ignore="">
        {html !== undefined
          ? <code dangerouslySetInnerHTML={{ __html: html + trailingLine }} />
          : <code>{value + trailingLine}</code>}
      </pre>
      <textarea ref={field} className="selectable-text" data-code-editor="" data-page-find-field="" aria-label="代码内容" spellCheck={false}
        autoCapitalize="off" autoCorrect="off" rows={2} value={value} readOnly={readOnly} placeholder="输入代码…"
        onScroll={syncScroll} onChange={event => onEdit(event.target.value)}
        onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)} />
    </div>
  </div>
}
