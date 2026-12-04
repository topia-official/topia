import { isWorkspaceAssetUrl } from '@topia/core/shared'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ChevronLeft, ChevronRight, Download, ExternalLink, FileText, X } from 'lucide-react'
import { useUiText } from '@topia/core/ui-language'
import type { PdfDisplayMode } from '@topia/core/shared'
import { AnnotationMode, getDocument, PDFDataRangeTransport, PDFWorker, type PDFDocumentLoadingTask,
  type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist'
import PdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker&inline'

interface PdfFileProps {
  source?: string
  title: string
  onOpen?: () => void
  onDownload?: () => void
  actions?: ReactNode
}

const buttonClass = 'flex h-7 w-7 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-hover)] disabled:opacity-35'

function useNearViewport(ref: RefObject<HTMLElement | null>) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisible(true)
        observer.disconnect()
      }
    }, { rootMargin: '360px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return visible
}

function usePdfDocument(source: string | undefined, enabled: boolean) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!source || !enabled) {
      setPdf(undefined)
      return
    }
    const request = new AbortController()
    const { signal } = request
    let port: Worker | undefined
    let worker: PDFWorker | undefined
    let loading: PDFDocumentLoadingTask | undefined
    const dispose = () => {
      if (signal.aborted) return
      request.abort()
      void Promise.resolve(loading?.destroy()).catch(() => {}).finally(() => {
        worker?.destroy()
        port?.terminate()
      })
    }
    const fail = () => {
      if (signal.aborted) return
      setFailed(true)
      dispose()
    }
    void (async () => {
      let transport: PDFDataRangeTransport | undefined
      if (isWorkspaceAssetUrl(source)) {
        const response = await fetch(source, { method: 'HEAD', signal })
        const length = Number(response.headers.get('Content-Length'))
        if (!response.ok || !Number.isSafeInteger(length) || length < 1) throw new Error('PDF attachment unavailable')
        signal.throwIfAborted()
        transport = new PDFDataRangeTransport(length, null, true)
        const localRange = transport
        localRange.requestDataRange = (begin, end) => {
          void fetch(source, { headers: { Range: `bytes=${begin}-${end - 1}` }, signal }).then(async part => {
            if (part.status !== 206) throw new Error('PDF range unavailable')
            const bytes = new Uint8Array(await part.arrayBuffer())
            if (bytes.length !== end - begin) throw new Error('Incomplete PDF range')
            if (!signal.aborted) localRange.onDataRange(begin, bytes)
          }).catch(fail)
        }
      }
      port = new PdfWorker()
      worker = PDFWorker.create({ port })
      loading = getDocument({
        ...(transport ? { range: transport } : { url: source }),
        worker, disableStream: true, disableAutoFetch: true, useWasm: false
      })
      const document = await loading.promise
      if (!signal.aborted) setPdf(document)
    })().catch(fail)
    return dispose
  }, [source, enabled])
  return { pdf, failed }
}

export default function PdfBlock({ display, ...file }: PdfFileProps & { display: PdfDisplayMode }) {
  return display === 'card' ? <PdfCard {...file} /> : <PdfViewer {...file} />
}

function PdfViewer({ source, title, onOpen, onDownload, actions, onClose }: PdfFileProps & { onClose?: () => void }) {
  const t = useUiText()
  const viewport = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = useState(0)
  const [page, setPage] = useState(1)
  const [renderedPage, setRenderedPage] = useState(0)
  const [renderFailed, setRenderFailed] = useState(false)
  const visible = useNearViewport(viewport)
  const { pdf, failed: loadFailed } = usePdfDocument(source, visible)
  const failed = !source || loadFailed || renderFailed
  const label = title || 'PDF'

  useEffect(() => {
    const element = viewport.current
    if (!element) return
    const resize = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)))
    resize.observe(element)
    return () => resize.disconnect()
  }, [])

  useEffect(() => {
    const target = canvas.current
    if (!pdf || !target || !width || failed) return
    let active = true
    let render: RenderTask | undefined
    void pdf.getPage(page).then(documentPage => {
      if (!active) return
      const base = documentPage.getViewport({ scale: 1 })
      const scale = Math.min(2, devicePixelRatio || 1)
      const fit = Math.min(Math.min(width, 960) / base.width, 4096 / (base.height * scale))
      const view = documentPage.getViewport({ scale: fit * scale })
      target.width = Math.floor(view.width)
      target.height = Math.floor(view.height)
      target.style.width = `${view.width / scale}px`
      render = documentPage.render({ canvas: target, viewport: view, annotationMode: AnnotationMode.DISABLE })
      return render.promise.then(() => { if (active) setRenderedPage(page) })
    }).catch(() => { if (active) setRenderFailed(true) })
    return () => { active = false; render?.cancel() }
  }, [failed, page, pdf, width])

  return (
    <figure className={onClose ? 'overflow-hidden' : 'my-2 overflow-hidden rounded-lg border border-[var(--border-subtle)]'} aria-label={label} data-pdf-preview="">
      <figcaption className="flex items-center gap-2 bg-[var(--bg-callout)] px-2 py-1 text-xs">
        <span className="min-w-0 flex-1 truncate" title={label} data-page-find-text="">{label}</span>
        {pdf && !failed && <>
          <button type="button" className={buttonClass} aria-label="PDF 上一页" disabled={page === 1}
            onClick={() => { setPage(value => Math.max(1, value - 1)); viewport.current?.scrollTo(0, 0) }}><ChevronLeft size={15} /></button>
          <span aria-live="polite" className="tabular-nums">{page} / {pdf.numPages}</span>
          <button type="button" className={buttonClass} aria-label="PDF 下一页" disabled={page === pdf.numPages}
            onClick={() => { setPage(value => Math.min(pdf.numPages, value + 1)); viewport.current?.scrollTo(0, 0) }}><ChevronRight size={15} /></button>
        </>}
        {onOpen && <button type="button" className={buttonClass} aria-label="在外部打开 PDF" onClick={onOpen}><ExternalLink size={14} /></button>}
        {onDownload && <button type="button" className={buttonClass} aria-label="下载附件" title="下载原文件" onClick={onDownload}><Download size={15} aria-hidden /></button>}
        {actions}
        {onClose && <button type="button" autoFocus className={buttonClass} aria-label={t('关闭 PDF 阅读器', 'Close PDF reader')}
          onClick={onClose}><X size={17} aria-hidden /></button>}
      </figcaption>
      <div ref={viewport} className={`topia-scroller relative min-h-24 overflow-auto bg-[var(--bg-callout)] ${onClose ? 'max-h-[76vh]' : 'max-h-[60vh]'}`}>
        {failed ? <div className="ln-media-fallback">{onOpen
          ? t('无法预览此 PDF，请在外部打开。', 'This PDF could not be previewed. Open it in an external viewer.')
          : t('无法预览此 PDF。', 'This PDF could not be previewed.')}</div> : (
          <canvas ref={canvas} data-rendered-page={renderedPage} role="img" aria-label={`${label}，第 ${page} 页`}
            className="mx-auto block max-w-full bg-white" />
        )}
        {!failed && page !== renderedPage &&
          <div className="absolute inset-0 grid place-items-center bg-[var(--bg-callout)] text-xs text-[var(--text-muted)]" role="status">正在加载 PDF…</div>}
      </div>
    </figure>
  )
}

function PdfCard({ source, title, onOpen, onDownload, actions }: PdfFileProps) {
  const t = useUiText()
  const frame = useRef<HTMLElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const [readerOpen, setReaderOpen] = useState(false)
  const local = Boolean(source && isWorkspaceAssetUrl(source))
  const visible = useNearViewport(frame)
  const [thumbnail, setThumbnail] = useState<{ image: string; pages: number }>()
  const [thumbnailFailed, setThumbnailFailed] = useState(false)
  const { pdf, failed } = usePdfDocument(source, local && visible && !thumbnail && !thumbnailFailed)
  const label = title || 'PDF'
  const internalReader = local && !failed && !thumbnailFailed
  const open = source && (internalReader ? () => setReaderOpen(true) : onOpen)

  useEffect(() => {
    if (!pdf || thumbnail || thumbnailFailed) return
    let active = true
    let render: RenderTask | undefined
    void pdf.getPage(1).then(page => {
      if (!active) return
      const base = page.getViewport({ scale: 1 })
      const scale = Math.min(144 / base.width, 192 / base.height)
      const viewport = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.floor(viewport.width))
      canvas.height = Math.max(1, Math.floor(viewport.height))
      render = page.render({ canvas, viewport, annotationMode: AnnotationMode.DISABLE })
      return render.promise.then(() => {
        if (active) setThumbnail({ image: canvas.toDataURL('image/png'), pages: pdf.numPages })
      })
    }).catch(() => { if (active) setThumbnailFailed(true) })
    return () => { active = false; render?.cancel() }
  }, [pdf, thumbnail, thumbnailFailed])

  const pageCount = thumbnail?.pages
  return <figure ref={frame} data-pdf-card="" aria-label={label}
    className="group/pdf-card my-1.5 flex items-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]">
    <button ref={opener} type="button" data-pdf-card-open="" disabled={!open} onClick={open || undefined}
      className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2.5 py-2 text-left enabled:hover:bg-[var(--bg-hover)] focus-visible:outline-offset-[-2px]">
      <span aria-hidden className="grid h-10 w-9 shrink-0 place-items-center rounded bg-[var(--bg-callout)] text-[var(--text-secondary)]">
        {thumbnail ? <img src={thumbnail.image} alt="" draggable={false} data-pdf-thumbnail=""
          className="max-h-10 max-w-9 rounded-[2px] bg-white object-contain shadow-xs" /> : <FileText size={18} data-pdf-card-icon="" />}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span data-page-find-text="" title={label} className="truncate text-[13.5px] leading-snug font-medium">{label}</span>
        <span data-pdf-card-detail="" className="text-[11px] tabular-nums text-[var(--text-secondary)]">
          {pageCount ? t(`PDF · ${pageCount} 页`, `PDF · ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}`) : 'PDF'}
        </span>
      </span>
    </button>
    {(onDownload || actions) && <div className="mr-1.5 flex items-center opacity-0 group-hover/pdf-card:opacity-100 group-focus-within/pdf-card:opacity-100 [@media(hover:none)]:opacity-100">
      {onDownload && <button type="button" className={buttonClass} aria-label={t('下载附件', 'Download attachment')}
        title={t('下载原文件', 'Download original file')} onClick={onDownload}><Download size={15} aria-hidden /></button>}
      {actions}
    </div>}
    {readerOpen && <PdfReader source={source} title={title} onOpen={onOpen} onDownload={onDownload} onDismiss={() => {
      setReaderOpen(false)
      opener.current?.focus({ preventScroll: true })
    }} />}
  </figure>
}

function PdfReader({ onDismiss, ...file }: PdfFileProps & { onDismiss: () => void }) {
  const t = useUiText()
  const dialog = useRef<HTMLDialogElement>(null)
  const backdrop = useRef(false)
  useLayoutEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => { if (element?.open) element.close() }
  }, [])
  const close = () => {
    dialog.current?.close()
    onDismiss()
  }
  return <dialog ref={dialog} data-pdf-reader="" data-editor-menu="pdf-reader"
    aria-label={t('PDF 阅读器', 'PDF reader')} className="topia-dialog w-[min(920px,calc(100vw-32px))]"
    onCancel={event => { event.preventDefault(); close() }}
    onPointerDown={event => { backdrop.current = event.button === 0 && event.target === event.currentTarget }}
    onClick={event => {
      const dismiss = backdrop.current && event.target === event.currentTarget
      backdrop.current = false
      if (dismiss) close()
    }}>
    <PdfViewer {...file} onClose={close} />
  </dialog>
}
