import { STATUS_CODES } from "node:http";
import type { ErrorRequestHandler } from "express";
import logger from "../utils/logger";

type HttpError = Error & { status?: number; statusCode?: number; expose?: boolean };

/**
 * Last-resort error handler, registered after all routes in index.js.
 *
 * Express 5 forwards both thrown errors and rejected promises from route
 * handlers here, so handlers no longer need their own try/catch just to
 * turn an unexpected failure into a 500.
 *
 * Client errors raised by middleware (e.g. malformed JSON → 400, body too
 * large → 413) keep their status. Server errors are logged and answered with
 * a generic message — never the stack trace or the raw error text.
 */
const errorHandler: ErrorRequestHandler = (err: HttpError, req, res, next) => {
    // Response already partially sent: let Express close the connection.
    if (res.headersSent) {
        return next(err);
    }

    const rawStatus = err?.status ?? err?.statusCode;
    const status =
        typeof rawStatus === "number" && rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;

    if (status >= 500) {
        logger.error(`Unhandled error on ${req.method} ${req.originalUrl}:`, err);
    }

    const message =
        status < 500 && err?.expose && err.message
            ? err.message
            : (STATUS_CODES[status] ?? "Internal Server Error");

    res.status(status).json({ success: false, message });
};

export default errorHandler;
