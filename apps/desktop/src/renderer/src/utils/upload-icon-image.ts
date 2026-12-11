import { imageMimeType } from '@topia/core/shared'

export async function uploadIconImage(file: File) {
  const mimeType = imageMimeType(file.name, file.type)
  if (!mimeType || file.size > 8 * 1024 * 1024) {
    throw new Error('请选择 8 MB 以内的图片。')
  }
  const url = URL.createObjectURL(file.slice(0, file.size, mimeType))
  try {
    const preview = new Image()
    preview.src = url
    await preview.decode().catch(() => { throw new Error('无法打开这张图片。') })
  } finally {
    URL.revokeObjectURL(url)
  }
  const asset = await window.topia.uploadAsset({
    filename: file.name, mimeType, bytes: Array.from(new Uint8Array(await file.arrayBuffer()))
  })
  return `topia-asset://${asset.id}`
}
