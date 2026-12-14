const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const { server, io } = require('./index');

test('serves public module assets without weakening API CORS', async (t) => {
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
});
