import { Worker } from "bullmq";
import env from "../configs/env.config.js";
import { processScanJob, processOverstayBomb } from "../services/scan.service.js";
import logger from "../utils/logger.js";

// BullMQ Worker MUST use its own dedicated Redis connection — never share the
// app-wide ioredis singleton. Shared connections cause blocking command (BRPOPLPUSH)
// conflicts that silently stop job processing after nodemon restarts.
const redisUrl = new URL(env.redisUrl);

const workerConnection = {
    host: redisUrl.hostname,
    port: parseInt(redisUrl.port) || 6379,
    username: redisUrl.username || "default",
    password: redisUrl.password || undefined,
    maxRetriesPerRequest: null, // Required by BullMQ for blocking commands
};

export const scanWorker = new Worker("ScanQueue", async (job) => {
    try {
        if (job.name === "processScanJob") {
            logger.info(`Processing scan job ${job.id}`, {
                vehicleNo: job.data.vehicleNo,
                jobId: job.id,
                jobName: job.name,
            });
            await processScanJob(job.data);
        } else if (job.name === "checkOverstayBomb") {
            logger.info(`Executing Overstay Bomb ${job.id}`, {
                logId: job.data.logId,
                jobId: job.id,
                jobName: job.name,
            });
            await processOverstayBomb(job.data);
        }
    } catch (error) {
        logger.error(`Error processing job ${job.id}`, {
            jobId: job.id,
            jobName: job.name,
            error: error.message,
            stack: error.stack,
        });
        throw error; // Let BullMQ handle retries
    }
}, {
    connection: workerConnection,
    concurrency: 15,
});

scanWorker.on("completed", (job) => {
    logger.info(`Job ${job.id} completed successfully`, {
        jobId: job.id,
        jobName: job.name,
    });
});

scanWorker.on("failed", (job, err) => {
    logger.error(`Job ${job.id} failed after retries`, {
        jobId: job.id,
        jobName: job.name,
        error: err.message,
        stack: err.stack,
    });
});

logger.info("BullMQ Scan Worker started");
