import { StatusCodes } from "http-status-codes";
import ApiError from "../utils/ApiError.js";
import logger from "../utils/logger.js";

/**
 * Global error-handling middleware.
 * Catches ApiError instances and unexpected errors, returning a consistent JSON shape.
 * Logs all errors with full context for debugging.
 */
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, _req, res, _next) => {
    let error = err;

    // Wrap non-ApiError exceptions into ApiError
    if (!(error instanceof ApiError)) {
        const statusCode = error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR;
        const message = error.message || "Internal Server Error";
        error = new ApiError(statusCode, message, error?.errors || [], err.stack);
    }

    // Log error with full context
    logger.logError(error, _req, {
        endpoint: _req?.path,
        method: _req?.method,
        userAgent: _req?.get("User-Agent"),
        ip: _req?.ip,
    });

    const response = {
        statusCode: error.statusCode,
        message: error.message,
        success: false,
        ...(process.env.NODE_ENV === "development" && { stack: error.stack }),
        ...(error.errors?.length && { errors: error.errors }),
    };

    return res.status(error.statusCode).json(response);
};

export default errorHandler;
