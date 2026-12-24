import { createError, getRequestHeader, getRequestWebStream, type H3Event } from 'h3'
import { z } from 'zod'

const maxImageBytes = 5 * 1024 * 1024
const maxBase64Length = 4 * Math.ceil(maxImageBytes / 3)
const maxBodyBytes = maxBase64Length + 8192
const base64Image = z.object({
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  imageBase64: z.base64().max(maxBase64Length),
})

export async function readReceiptImage(event: H3Event) {
  const contentType = getRequestHeader(event, 'content-type') ?? ''
  const format = contentType.split(';', 1)[0]?.trim().toLowerCase()
  const invalid = () => createError({ statusCode: 400, statusMessage: 'Send a JPEG, PNG, or WebP receipt image.', data: { code: 'RECEIPT_INVALID_IMAGE' } })
  const tooLarge = () => createError({ statusCode: 413, statusMessage: 'Receipt image is too large.', data: { code: 'RECEIPT_IMAGE_TOO_LARGE' } })
  if (format !== 'multipart/form-data' && format !== 'application/json') {
    throw createError({ statusCode: 415, statusMessage: 'Send multipart form data or base64 JSON.', data: { code: 'RECEIPT_UNSUPPORTED_UPLOAD' } })
  }
  if (Number(getRequestHeader(event, 'content-length')) > maxBodyBytes) throw tooLarge()
  const reader = getRequestWebStream(event)?.getReader()
  if (!reader) throw invalid()

  const chunks: Buffer[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxBodyBytes) break
      chunks.push(Buffer.from(value))
    }
  } catch {
    throw invalid()
  } finally {
    reader.releaseLock()
  }
  if (size > maxBodyBytes) throw tooLarge()

  const body = Buffer.concat(chunks, size)
  let image: Buffer
  let mimeType: string
  try {
    if (format === 'multipart/form-data') {
      const form = await new Response(body, { headers: { 'content-type': contentType } }).formData()
      const files = form.getAll('image')
      const file = files[0]
      if (files.length !== 1 || !file || typeof file === 'string') throw invalid()
      if (file.size > maxImageBytes) throw tooLarge()
      image = Buffer.from(await file.arrayBuffer())
      mimeType = file.type
    } else {
      const payload = base64Image.parse(JSON.parse(body.toString('utf8')))
      image = Buffer.from(payload.imageBase64, 'base64')
      mimeType = payload.mimeType
    }
  } catch (error) {
    if (error instanceof Error && 'statusCode' in error && error.statusCode === 413) throw error
    throw invalid()
  }
  if (image.byteLength > maxImageBytes) throw tooLarge()
  const signature = image.subarray(0, 12).toString('hex')
  const valid = (mimeType === 'image/jpeg' && signature.startsWith('ffd8ff'))
    || (mimeType === 'image/png' && signature.startsWith('89504e470d0a1a0a'))
    || (mimeType === 'image/webp' && signature.startsWith('52494646') && signature.endsWith('57454250'))
  if (!valid) throw invalid()
  return { data: image.toString('base64'), mimeType }
}
