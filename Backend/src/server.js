import app from "./app.js";
import env from "./configs/env.config.js";
import prisma from "./models/prisma.js";
import logger from "./utils/logger.js";
import "./workers/scan.worker.js"; // Initialize BullMQ background worker
import path from "path";

const startServer = async () => {
    try {
        // Verify database connectivity
        await prisma.$connect();
        logger.info("Database connected successfully");

        app.listen(env.port, '0.0.0.0', () => {
            logger.info(`Server running on port ${env.port}`, { env: env.nodeEnv });
        });
    } catch (error) {
        logger.error("Failed to start server", {
            error: error.message,
            stack: error.stack,
        });
        process.exit(1);
    }
};

// Graceful shutdown
const gracefulShutdown = async (signal) => {
    logger.info(`${signal} received. Shutting down gracefully...`);
    await prisma.$disconnect();
    process.exit(0);
};

process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));

startServer();
