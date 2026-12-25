const fs = require('fs')
const path = require('path')


const removeFile = async(filePath) => {
    await fs.promises.unlink(filePath);
}



const deleteOrderFile = async(fileName) => {
if (!fileName) return;

const filePath = path.join(__dirname,"..","uploads",path.basename(fileName));

try {
    await removeFile(filePath)
} catch (err) {
    if (err.code !== 'ENOENT') {
        throw err
    }
}
}

module.exports = {removeFile, deleteOrderFile}