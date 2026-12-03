function createRateLimiter({ limit, windowMs, now = Date.now }) {
    let timestamps = [];

    return {
        tryConsume() {
            const current = now();
            timestamps = timestamps.filter((timestamp) => current - timestamp < windowMs);
            if (timestamps.length >= limit) {
                return false;
            }

            timestamps.push(current);
            return true;
        }
    };
}

module.exports = { createRateLimiter };
