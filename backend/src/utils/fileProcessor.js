const { execFile } = require('node:child_process');


const imageToPdf = async (imagePath, outputPdfPath) => {
    try {
        await new Promise((resolve, reject) => {
            execFile('magick', [imagePath, outputPdfPath], (error, stdout, stderr) => {
                if (error) {
                    reject(error)
                    return
                }
                resolve()
            })
        })

        return outputPdfPath;

    } catch (err) {
        throw new Error(`Image to PDF conversion failed: ${err.message}`)
    }
};


const compressPdf = async (inputPdfPath, outputPdfPath) => {
    try {

        await new Promise((resolve, reject) => {
            execFile('gs', [
                '-sDEVICE=pdfwrite',
                '-dCompatibilityLevel=1.4',
                '-dPDFSETTINGS=/ebook',
                '-dNOPAUSE',
                '-dBATCH',
                '-dQUIET',
                `-sOutputFile=${outputPdfPath}`,
                inputPdfPath
            ], (error, stdout, stderr) => {
                if (error) {
                    reject(error)
                    return
                }
                resolve()
            })
        })

        return outputPdfPath;

    } catch (err) {
        throw new Error(`compress of pdf is falied:${err.message}`)
    }

}


module.exports = { imageToPdf, compressPdf }