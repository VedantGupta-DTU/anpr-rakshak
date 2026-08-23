import { EventEmitter } from "events";
import { verifyToken } from "../utils/token.util.js";
import env from "../configs/env.config.js";

export const alertEmitter = new EventEmitter();

export const sseMiddleware = (req, res) => {
    if (env.nodeEnv !== "development") {
        const token = req.cookies?.access_token || req.query?.token;
        if (!token) {
            return res.status(401).json({ success: false, message: "Unauthorized for SSE stream" });
        }
        try {
            verifyToken(token, env.accessTokenSecret);
        } catch (error) {
            return res.status(401).json({ success: false, message: "Invalid or expired SSE token" });
        }
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    // Notify the client that listening has successfully started
    res.write(`data: ${JSON.stringify({ type: "CONNECTED", message: "SSE Alert Stream Connected" })}\n\n`);

    const onAlert = (alertData) => {
        res.write(`data: ${JSON.stringify(alertData)}\n\n`);
    };

    alertEmitter.on("NEW_ALERT", onAlert);

    // Clean up memory if the dashboard browser tab natively closes
    req.on("close", () => {
        alertEmitter.off("NEW_ALERT", onAlert);
    });
};
