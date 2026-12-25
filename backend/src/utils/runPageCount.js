const { Worker } = require("worker_threads");
const path = require("path");


const runPageCount = async (filePath) => {
    const extfilepath = path.extname(filePath).toLowerCase();
    if (extfilepath !== ".pdf") {
        return 1;
    }

    return new Promise((resolve, reject) => {

        const worker = new Worker(
            path.join(__dirname, "..", "workers", "pageCount.worker.js"),
            { workerData: { filePath } },
        );

        worker.on("message", (message) => {
            if (typeof message === "number") {
                resolve(message);
            } else {
                reject(new Error(message.error));
            }
        });

        worker.on("error", (err) => {
            reject(err);
        });

        worker.on("exit", (code) => {
            if (code !== 0) {
                reject(new Error(`Worker stopped with code ${code}`));
            }
        });

    });


};

module.exports = { runPageCount };
