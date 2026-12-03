const { normalizeOrigin } = require('./services/origins');

const DEFAULT_PORT = 3001;
const DEFAULT_AI_MOVE_DELAY_MS = 500;
const DEFAULT_ALLOWED_ORIGINS = ['http://localhost:3000', 'https://bbattleship.onrender.com'];

const RECONNECT_GRACE_PERIOD_MS = 5 * 60 * 1000;
const HEARTBEAT_WRITE_INTERVAL_MS = 15 * 1000;
const COMMAND_MAX_LENGTH = 2000;
const CHAT_RATE_LIMIT = Object.freeze({ limit: 10, windowMs: 10 * 1000 });

// Invalid ports parse to NaN so loading the config never throws; assertStartupConfig reports them.
function parsePort(value) {
    if (value === undefined || value === '') {
        return DEFAULT_PORT;
    }
    const port = Number(value);
    return Number.isInteger(port) && port >= 0 && port <= 65535 ? port : NaN;
}

function parseAiMoveDelay(value) {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_AI_MOVE_DELAY_MS;
}

function parseAllowedOrigins(env) {
    return new Set([
        ...DEFAULT_ALLOWED_ORIGINS,
        env.CLIENT_ORIGIN,
        ...(env.CLIENT_ORIGINS || '').split(',')
    ].map(normalizeOrigin).filter(Boolean));
}

// JWT_SECRET is deliberately not captured here: authTokens reads it whenever a token is signed or verified.
function loadConfig(env = process.env) {
    return Object.freeze({
        port: parsePort(env.PORT),
        mongoUri: env.MONGO_URI,
        mongooseOptions: Object.freeze({
            serverSelectionTimeoutMS: 30000,
            socketTimeoutMS: 45000
        }),
        allowedOrigins: parseAllowedOrigins(env),
        reconnectGracePeriodMs: RECONNECT_GRACE_PERIOD_MS,
        aiMoveDelayMs: parseAiMoveDelay(env.AI_MOVE_DELAY_MS),
        heartbeatWriteIntervalMs: HEARTBEAT_WRITE_INTERVAL_MS,
        commandMaxLength: COMMAND_MAX_LENGTH,
        chatRateLimit: CHAT_RATE_LIMIT
    });
}

// Only the real server needs a database and signing secret; tests import the app without them.
function assertStartupConfig(config, env = process.env) {
    if (!config.mongoUri) throw new Error('MONGO_URI must be configured');
    if (!env.JWT_SECRET) throw new Error('JWT_SECRET must be configured');
    if (!Number.isInteger(config.port)) throw new Error('PORT must be an integer between 0 and 65535');
}

module.exports = {
    DEFAULT_PORT,
    DEFAULT_AI_MOVE_DELAY_MS,
    loadConfig,
    assertStartupConfig
};
