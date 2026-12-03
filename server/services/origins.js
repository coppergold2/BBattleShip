const logger = require('../logger');

function normalizeOrigin(value) {
    if (typeof value !== 'string') {
        return null;
    }
    try {
        return new URL(value.trim()).origin;
    } catch {
        return null;
    }
}

// A missing Origin header (same-origin and non-browser requests) is always allowed.
function isAllowedOrigin(allowedOrigins, origin) {
    if (!origin) {
        return true;
    }
    const normalizedOrigin = normalizeOrigin(origin);
    return normalizedOrigin !== null && allowedOrigins.has(normalizedOrigin);
}

// Builds the `origin` callback shared by the Express and Socket.IO CORS options.
function createOriginCheck(allowedOrigins, label = 'CORS') {
    return (origin, callback) => {
        if (isAllowedOrigin(allowedOrigins, origin)) {
            callback(null, true);
        } else {
            logger.warn(`Blocked ${label} origin: ${origin}`);
            callback(new Error('Not allowed by CORS'));
        }
    };
}

module.exports = { normalizeOrigin, isAllowedOrigin, createOriginCheck };
