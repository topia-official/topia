import { localAttachmentId, type DatabaseAttachmentInput } from '@topia/core/shared'
import type { DatabaseActions, DatabaseAttachmentActions, DatabaseAttachmentDraft } from '@topia/database'

async function encodeAttachments(drafts: DatabaseAttachmentDraft[]): Promise<DatabaseAttachmentInput[]> {
  const inputs: DatabaseAttachmentInput[] = []
  for (const draft of drafts) {
    if ('source' in draft) inputs.push(draft)
    else inputs.push({ file: {
      filename: draft.file.name,
      mimeType: draft.file.type || 'application/octet-stream',
      data: new Uint8Array(await draft.file.arrayBuffer())
    } })
  }
  return inputs
}

export const desktopAttachments: DatabaseAttachmentActions = {
  save: async (rowId, propertyId, expected, drafts) =>
    window.topia.setDatabaseAttachments(rowId, propertyId, expected, await encodeAttachments(drafts)),
  open: source => localAttachmentId(source) ? window.topia.openAsset(source) : window.topia.openExternalLink(source),
  download: source => window.topia.downloadAsset(source)
}

export const submitFormWithAttachments: DatabaseActions['submitDatabaseForm'] = async (viewId, answers, expected, drafts = {}) => {
  const files: Record<string, DatabaseAttachmentInput[]> = Object.create(null)
  for (const [id, values] of Object.entries(drafts)) files[id] = await encodeAttachments(values)
  return window.topia.submitDatabaseForm(viewId, answers, expected, files)
}
