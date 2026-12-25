export const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png']
export const MAX_FILE_BYTES = 10 * 1024 * 1024

export function validateFile(file) {
  if (!file) return 'Choose a file first.'
  if (!ALLOWED_TYPES.includes(file.type)) {
    return 'Only PDF, JPG and PNG files are allowed.'
  }
  if (file.size > MAX_FILE_BYTES) {
    return 'That file is larger than 10 MB.'
  }
  return null
}

/**
 * Counts pages in the browser so the price preview works before upload.
 * Images are always one page. Returns null when a PDF cannot be parsed.
 */
export async function countFilePages(file) {
  if (!file) return null
  if (file.type === 'image/jpeg' || file.type === 'image/png') return 1
  if (file.type !== 'application/pdf') return null
  try {
    const { PDFDocument } = await import('pdf-lib')
    const bytes = await file.arrayBuffer()
    const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true })
    return pdf.getPageCount()
  } catch {
    return null
  }
}
