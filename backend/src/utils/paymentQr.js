const fs = require('fs')
const path = require('path')

const QR_DIR = path.join(__dirname, '..', 'uploads', 'shop-qr')

const QR_TYPES = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
}

const qrFilePath = (fileName) => path.join(QR_DIR, path.basename(fileName))

const buildUpiLink = ({ upiId, shopName, amount, orderId }) => {
  if (typeof upiId !== 'string' || !upiId.trim()) return null
  const numericAmount = Number(amount)
  if (!Number.isFinite(numericAmount)) return null

  const params = [
    ['pa', upiId.trim()],
    ['pn', String(shopName || '').trim()],
    ['am', numericAmount.toFixed(2)],
    ['cu', 'INR'],
    ['tn', `PrettyPrint order ${orderId}`],
  ]

  return `upi://pay?${params
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&')}`
}

const deleteQrFile = async (fileName) => {
  if (!fileName) return
  try {
    await fs.promises.unlink(qrFilePath(fileName))
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
  }
}

const streamQrFile = (fileName, res, next) => {
  const fullPath = qrFilePath(fileName)
  if (!fs.existsSync(fullPath)) {
    res.status(404).json({
      success: false,
      message: 'QR image not found',
    })
    return
  }

  const contentType = QR_TYPES[path.extname(fileName).toLowerCase()]
  if (!contentType) {
    res.status(500).json({
      success: false,
      message: 'QR image type is not supported',
    })
    return
  }

  res.setHeader('Content-Type', contentType)
  res.setHeader('Content-Disposition', 'inline')
  res.setHeader('Cache-Control', 'private, no-store')

  const stream = fs.createReadStream(fullPath)
  stream.on('error', (err) => {
    if (!res.headersSent) next(err)
    else res.destroy(err)
  })
  stream.pipe(res)
}

module.exports = { QR_DIR, qrFilePath, buildUpiLink, deleteQrFile, streamQrFile }
