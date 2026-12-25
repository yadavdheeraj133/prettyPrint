const {parentPort, workerData} = require('worker_threads')
const fs = require('fs')
const {PDFDocument} = require('pdf-lib')

const pageCounts = async () => {
    try {

        const getFilePath = workerData.filePath
        const data = await fs.promises.readFile(getFilePath);
        const pdf = await PDFDocument.load(data)
        const countPage = pdf.getPageCount()
        parentPort.postMessage(countPage)
        
    } catch (err) {
        parentPort.postMessage({error : err.message})
    }
}

pageCounts()