const assert = require('node:assert/strict');
const { test } = require('node:test');
const { once } = require('node:events');
const { spawnSync } = require('node:child_process');

process.env.TRUST_PROXY = '1';
const { app, server, io } = require('./index');

test('proxy configuration accepts hop counts and trusted subnets, but rejects unsafe values', () => {
    const readConfiguration = (value) => spawnSync(process.execPath, [
        '-e',
        "process.stdout.write(JSON.stringify(require('./server/index').app.get('trust proxy')))"
    ], {
        cwd: require('node:path').resolve(__dirname, '..'),
        env: { ...process.env, TRUST_PROXY: value },
        encoding: 'utf8'
    });

    for (const [value, expected] of [['', false], ['0', 0], [' 1 ', 1], ['loopback', 'loopback']]) {
        const result = readConfiguration(value);
        assert.equal(result.status, 0, result.stderr);
        assert.deepEqual(JSON.parse(result.stdout), expected);
    }
    for (const value of ['true', '9007199254740992']) {
        const result = readConfiguration(value);
        assert.notEqual(result.status, 0);
    }
});

test('one trusted proxy separates clients and ignores spoofed earlier addresses', async (t) => {
    assert.equal(app.get('trust proxy'), 1);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve) => io.close(resolve)));
    const url = `http://127.0.0.1:${server.address().port}`;
    const attempt = (route, forwardedFor) => fetch(`${url}/api/auth/${route}`, {
        method: 'POST',
        headers: { 'X-Forwarded-For': forwardedFor }
    });

    for (const [route, limit] of [['login', 10], ['register', 5]]) {
        for (let i = 0; i < limit; i++) {
            const response = await attempt(route, `203.0.113.${i + 1}, 198.51.100.1`);
            assert.equal(response.status, 400);
        }
        const otherClient = await attempt(route, '203.0.113.99, 198.51.100.2');
        assert.equal(otherClient.status, 400);
        const spoofed = await attempt(route, '203.0.113.100, 198.51.100.1');
        assert.equal(spoofed.status, 429);
    }
});
