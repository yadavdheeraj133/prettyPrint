const multer = require('multer')
const path = require('path')
const fs = require('fs')

const QR_DIR = path.join(__dirname, '..', 'uploads', 'shop-qr')

const allowedTypes = ['image/jpeg', 'image/png', 'image/webp']

const checkQrFile = (req, file, cb) => {
  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true)
    return
  }

  const err = new Error('Only JPG, PNG and WEBP QR images allowed')
  err.status = 400
  cb(err)
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    try {
      fs.mkdirSync(QR_DIR, { recursive: true })
      cb(null, QR_DIR)
    } catch (err) {
      cb(err)
    }
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase()
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`
    cb(null, `${unique}${ext}`)
  },
})

const qrUpload = multer({
  storage,
  fileFilter: checkQrFile,
  limits: { fileSize: 2 * 1024 * 1024 },
})

module.exports = { qrUpload }
