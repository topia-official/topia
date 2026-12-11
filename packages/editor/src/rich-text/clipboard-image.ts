import { imageMimeType, SVG_MIME_TYPE } from '@topia/core/shared'

function svgDataFile(source: string): File | undefined {
  const data = /^data:image\/svg\+xml((?:;[^,]*)?),([\s\S]+)$/i.exec(source.trim())
  if (!data) return
  const [, parameters, payload] = data
  try {
    const bytes = /(?:^|;)base64$/i.test(parameters)
      ? Uint8Array.from(atob(decodeURIComponent(payload)), character => character.charCodeAt(0))
      : new TextEncoder().encode(decodeURIComponent(payload))
    return new File([bytes], 'Image.svg', { type: SVG_MIME_TYPE })
  } catch {
    return
  }
}

export function embeddedSvgFile(data: DataTransfer): File | undefined {
  for (const flavor of ['text/uri-list', 'text/plain']) {
    const file = svgDataFile(data.getData(flavor))
    if (file) return file
  }
  const html = data.getData('text/html')
  const source = html || data.getData(SVG_MIME_TYPE)
  if (!/<svg[\s>]|data:image\/svg\+xml/i.test(source)) return
  const template = document.createElement('template')
  template.innerHTML = source
  const visuals = template.content.querySelectorAll('img, svg')
  if (visuals.length !== 1 || template.content.querySelector('table')) return
  const visual = visuals[0]
  // Keep mixed text and images on the regular rich clipboard path.
  visual.remove()
  if (template.content.textContent?.trim()) return
  if (visual.localName === 'img') return svgDataFile(visual.getAttribute('src') ?? '')
  if (visual.namespaceURI === 'http://www.w3.org/2000/svg') {
    return new File([new XMLSerializer().serializeToString(visual)], 'Image.svg', { type: SVG_MIME_TYPE })
  }
}

export function firstTransferredImage(data: DataTransfer, plain = false): File | undefined {
  const files = Array.from(data.files ?? [])
  const svg = files.find(file => imageMimeType(file.name, file.type) === SVG_MIME_TYPE)
  return svg ?? (plain ? undefined : embeddedSvgFile(data)) ?? files.find(file => imageMimeType(file.name, file.type))
}
