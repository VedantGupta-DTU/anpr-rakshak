import winston from "winston";
import env from "../configs/env.config.js";

/**
 * Centralized logger configuration using Winston.
 * Provides structured JSON logging in production and readable logs in development.
 * All log entries include:
 *   - timestamp (ISO 8601)
 *   - log level
 *   - service name
 *   - correlation ID (added via request logger)
 */

const { combine, timestamp, errors, printf, colorize, json } = winston.format;

// Custom format for development (pretty, colored)
const devFormat = printf(({ level, message, timestamp, service, correlationId, stack, ...metadata }) => {
    let log = `${timestamp} [${level}] [${service}]`;
    if (correlationId) log += ` [${correlationId}]`;
    log += ` ${message}`;
    if (Object.keys(metadata).length > 0) {
        log += `\n  └─ ${JSON.stringify(metadata, null, 2)}`;
    }
    if (stack) log += `\n  └─ Stack: ${stack}`;
    return log;
});

// Production format: structured JSON
const prodFormat = json({
    spaceNesting: 2,
});

const logger = winston.createLogger({
    level: env.nodeEnv === "development" ? "debug" : "info",
    format: combine(
        timestamp({ format: "YYYY-MM-DD HH:mm:ss.SSS" }),
        errors({ stack: true }),
        env.nodeEnv === "development" ? devFormat : prodFormat
    ),
    defaultMeta: { service: "dtu-rakshak-backend" },
    transports: [
        // Console transport for all environments
        new winston.transports.Console({
            format: env.nodeEnv === "development"
                ? combine(colorize(), devFormat)
                : prodFormat,
        }),
    ],
});

// Add request correlation ID to metadata
logger.addCorrelationId = (req, res, next) => {
    const correlationId = req.headers["x-correlation-id"] ||
        Math.random().toString(36).substring(2, 15) +
        Math.random().toString(36).substring(2, 15);

    req.correlationId = correlationId;
    res.setHeader("X-Correlation-ID", correlationId);

    // Create a child logger for this request
    req.logger = logger.child({ correlationId });

    next();
};

// Convenience methods for common patterns
logger.logAction = (req, action, details = {}) => {
    const log = req?.logger || logger;
    log.info(action, {
        method: req?.method,
        url: req?.url,
        userId: req?.user?.id,
        userRole: req?.user?.role,
        ...details,
    });
};

logger.logError = (error, req = null, context = {}) => {
    const log = req?.logger || logger;
    log.error(error.message || "Unknown error", {
        method: req?.method,
        url: req?.url,
        userId: req?.user?.id,
        userRole: req?.user?.role,
        ...context,
        stack: error.stack,
    });
};

export default logger;