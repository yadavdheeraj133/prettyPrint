const multer = require('multer')
const path = require('path')

const allowedTypes = ["application/pdf", "image/jpeg", "image/png"]

const checkfile = (req, file, cb) => {
    if (allowedTypes.includes(file.mimetype)) {
        cb(null, true)
    } else {
        const err = new Error("Only PDF, JPG and PNG allowed")
        err.status = 400
        cb(err)
    }
}

const storage = multer.diskStorage(
    {
        destination: function (req, file, cb) {
            cb(null, path.join(__dirname, '..', 'uploads'))
        },

        filename: function (req, file, cb) {
            const ext = path.extname(file.originalname)        
            const unique = Date.now() + "-" + Math.round(Math.random()*1e9)   
            cb(null, unique + ext)
        }
    })

const upload = multer({ storage, fileFilter: checkfile, limits: { fileSize: 10 * 1024 * 1024 } })


module.exports = {upload}
