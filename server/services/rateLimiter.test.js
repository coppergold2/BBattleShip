const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createRateLimiter } = require('./rateLimiter');

test('allows up to the limit within the window and then refuses', () => {
    let current = 1000;
    const limiter = createRateLimiter({ limit: 3, windowMs: 10_000, now: () => current });

    assert.equal(limiter.tryConsume(), true);
    assert.equal(limiter.tryConsume(), true);
    assert.equal(limiter.tryConsume(), true);
    assert.equal(limiter.tryConsume(), false);
});

test('allows new events once older ones leave the window', () => {
    let current = 0;
    const limiter = createRateLimiter({ limit: 2, windowMs: 1000, now: () => current });

    assert.equal(limiter.tryConsume(), true);
    current = 400;
    assert.equal(limiter.tryConsume(), true);
    current = 900;
    assert.equal(limiter.tryConsume(), false);
    current = 1000;
    assert.equal(limiter.tryConsume(), true);
    assert.equal(limiter.tryConsume(), false);
});

test('does not count refused attempts against the window', () => {
    let current = 0;
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000, now: () => current });

    assert.equal(limiter.tryConsume(), true);
    current = 500;
    assert.equal(limiter.tryConsume(), false);
    current = 1000;
    assert.equal(limiter.tryConsume(), true);
});
