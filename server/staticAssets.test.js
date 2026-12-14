const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');

process.env.CLIENT_ORIGINS = 'http://localhost:3001';
const { app, server, io } = require('./index');

test('serves assets and frontend routes without weakening API boundaries', async (t) => {
    const buildDirectory = path.join(__dirname, '..', 'build');
    const assetsDirectory = path.join(buildDirectory, 'assets');
    const fileName = `cors-test-${randomUUID()}.js`;
    const filePath = path.join(assetsDirectory, fileName);
    const createdDirectory = await fs.mkdir(assetsDirectory, { recursive: true });
    await fs.writeFile(filePath, 'export const value = 1;', { flag: 'wx' });
    t.after(async () => {
        await fs.unlink(filePath);
        if (createdDirectory === buildDirectory) {
            await fs.rmdir(assetsDirectory);
            await fs.rmdir(buildDirectory);
        } else if (createdDirectory === assetsDirectory) {
            await fs.rmdir(assetsDirectory);
        }
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise((resolve) => io.close(resolve)));
    const origin = 'http://untrusted.example';
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const asset = await fetch(`${baseUrl}/assets/${fileName}`, { headers: { Origin: origin } });
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get('content-type'), /javascript/);
    assert.equal(await asset.text(), 'export const value = 1;');
    assert.equal(asset.headers.get('access-control-allow-origin'), null);
    assert.match(asset.headers.get('vary'), /Origin/i);

    const allowedAsset = await fetch(`${baseUrl}/assets/${fileName}`, {
        headers: { Origin: 'http://localhost:3000' }
    });
    assert.equal(allowedAsset.status, 200);
    assert.equal(allowedAsset.headers.get('access-control-allow-origin'), 'http://localhost:3000');

    const api = await fetch(`${baseUrl}/api/auth/session`, { headers: { Origin: origin } });
    assert.equal(api.status, 500);
    assert.equal(api.headers.get('access-control-allow-origin'), null);

    const localOrigin = 'http://localhost:3001';
    const localApi = await fetch(`${baseUrl}/api/auth/session`, { headers: { Origin: localOrigin } });
    assert.equal(localApi.status, 401);
    assert.equal(localApi.headers.get('access-control-allow-origin'), localOrigin);

    const socketPreflight = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`, {
        method: 'OPTIONS',
        headers: { Origin: localOrigin, 'Access-Control-Request-Method': 'GET' }
    });
    assert.equal(socketPreflight.status, 204);
    assert.equal(socketPreflight.headers.get('access-control-allow-origin'), localOrigin);

    const sendFile = t.mock.method(app.response, 'sendFile', function (file) {
        assert.equal(file, path.join(buildDirectory, 'index.html'));
        return this.type('html').send('frontend fallback');
    });

    const root = await fetch(`${baseUrl}/`);
    assert.equal(root.status, 200);
    assert.match(root.headers.get('content-type'), /text\/html/);

    const route = `/${randomUUID()}/nested`;
    const frontend = await fetch(`${baseUrl}${route}`);
    assert.equal(frontend.status, 200);
    assert.equal(await frontend.text(), 'frontend fallback');

    const head = await fetch(`${baseUrl}${route}`, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
    assert.ok(sendFile.mock.callCount() >= 2);

    for (const apiPath of ['/api', '/api/unknown']) {
        const missingApi = await fetch(`${baseUrl}${apiPath}`);
        assert.equal(missingApi.status, 404);
        assert.deepEqual(await missingApi.json(), { message: 'API route not found' });
    }

    const post = await fetch(`${baseUrl}${route}`, { method: 'POST' });
    assert.equal(post.status, 404);
});
