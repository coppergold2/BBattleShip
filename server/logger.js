const LEVELS = Object.freeze({ debug: 10, info: 20, warn: 30, error: 40, silent: 50 });
const DEFAULT_LEVEL = 'info';

function resolveLevel(value) {
    const level = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return Object.hasOwn(LEVELS, level) ? level : DEFAULT_LEVEL;
}

// The level is read on every call so LOG_LEVEL can change without reloading modules.
function createLogger({ getLevel = () => process.env.LOG_LEVEL, sink = console } = {}) {
    const write = (level, method) => (...args) => {
        if (LEVELS[level] >= LEVELS[resolveLevel(getLevel())]) {
            sink[method](...args);
        }
    };

    return {
        debug: write('debug', 'debug'),
        info: write('info', 'log'),
        warn: write('warn', 'warn'),
        error: write('error', 'error')
    };
}

module.exports = { ...createLogger(), createLogger, resolveLevel, LEVELS };
