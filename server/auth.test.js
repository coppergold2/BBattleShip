const assert = require('node:assert/strict');
const { test, mock } = require('node:test');
const { once } = require('node:events');
const bcrypt = require('bcrypt');
const mongoose = require('mongoose');
const User = require('./models/User');
const Game = require('./models/Game');
const { EMAIL_COLLATION, isValidNewPassword } = require('./services/authPolicy');
const { findLast10GamesForUser, calculateWinRate } = require('./services/gameStats');
const { server, io } = require('./index');

test('new users receive the current time as their immutable creation date', () => {
    const before = Date.now();
    const user = new User({ userName: 'Player', email: 'player@example.com', password: 'password' });
    const after = Date.now();
    assert.ok(user.createdAt instanceof Date);
    assert.ok(user.createdAt.getTime() >= before && user.createdAt.getTime() <= after);
    assert.equal(User.schema.path('createdAt').options.immutable, true);
});

test('new passwords respect character and bcrypt byte boundaries', () => {
    assert.equal(isValidNewPassword('a'.repeat(14)), false);
    assert.equal(isValidNewPassword(' '.repeat(15)), false);
    assert.equal(isValidNewPassword('a'.repeat(15)), true);
    assert.equal(isValidNewPassword('a'.repeat(72)), true);
    assert.equal(isValidNewPassword('a'.repeat(73)), false);
    assert.equal(isValidNewPassword('😀'.repeat(18)), true);
    assert.equal(isValidNewPassword('😀'.repeat(19)), false);
});

test('game statistics preserve recent history and win-rate results', async (t) => {
    const userId = new mongoose.Types.ObjectId();
    const gameIds = Array.from({ length: 12 }, () => new mongoose.Types.ObjectId());
    const games = [
        { winner: { user: userId }, loser: { user: null } },
        { winner: { user: null }, loser: { user: userId } },
        { winner: { user: userId }, loser: { user: null } }
    ];
    t.mock.method(User, 'findById', async () => ({ games: gameIds }));
    const queries = [];
    t.mock.method(Game, 'find', (query) => {
        const call = { query, populated: [] };
        queries.push(call);
        return {
            sort(order) { call.sort = order; return this; },
            populate(options) { call.populated.push(options); return this; },
            then(resolve, reject) { return Promise.resolve(games).then(resolve, reject); }
        };
    });

    assert.deepEqual(await findLast10GamesForUser(userId), games);
    assert.deepEqual(queries[0].query, { _id: { $in: gameIds.slice(-10) } });
    assert.deepEqual(queries[0].sort, { createdAt: -1 });
    assert.deepEqual(queries[0].populated.map(({ path }) => path), ['winner.user', 'loser.user']);
    t.mock.method(Game, 'aggregate', async (pipeline) => {
        assert.deepEqual(pipeline[0], { $match: { _id: { $in: gameIds } } });
        return [{ totalGames: 3, wins: 2, losses: 1 }];
    });
    assert.deepEqual(await calculateWinRate(userId), { wins: 2, losses: 1, winRate: 67 });
});

test('auth enforces case-insensitive accounts, password policy and rate limits', async (t) => {
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'test-secret';
    const users = [{
        _id: new mongoose.Types.ObjectId(),
        userName: 'Legacy',
        email: 'Legacy@Example.com',
        password: await bcrypt.hash('old', 4),
        games: [],
        async save() { return this; }
    }];
    mock.method(User, 'findOne', ({ email }) => ({
        async collation(collation) {
            assert.deepEqual(collation, EMAIL_COLLATION);
            return users.find((user) => user.email.toLowerCase() === email.toLowerCase()) || null;
        }
    }));
    mock.method(User, 'findById', async (id) => users.find((user) => String(user._id) === String(id)));
    mock.method(User.prototype, 'save', async function () {
        if (this.userName === 'Race') {
            const error = new Error('duplicate key');
            error.code = 11000;
            throw error;
        }
        users.push(this);
        return this;
    });
    mock.method(Game, 'find', () => ({
        sort() { return this; },
        populate() { return this; },
        then(resolve, reject) { return Promise.resolve([]).then(resolve, reject); }
    }));
    mock.method(Game, 'aggregate', async () => []);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(async () => {
        await new Promise((resolve) => io.close(resolve));
        mock.restoreAll();
        if (previousSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = previousSecret;
    });
    const url = `http://127.0.0.1:${server.address().port}`;
    const post = (route, body) => fetch(`${url}/api/auth/${route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });

    let response = await post('login', { email: ' LEGACY@example.COM ', password: 'old' });
    assert.equal(response.status, 200);
    const loginCookie = response.headers.get('set-cookie');
    assert.match(loginCookie, /HttpOnly/i);
    assert.match(loginCookie, /SameSite=Lax/i);
    const tokenCookie = loginCookie.split(';')[0];
    const loginBody = await response.json();
    assert.equal(loginBody.userName, 'Legacy');
    assert.deepEqual(loginBody.allGameStats, { wins: 0, losses: 0, winRate: 0 });

    response = await fetch(`${url}/api/auth/session`);
    assert.equal(response.status, 401);
    response = await fetch(`${url}/api/auth/session`, { headers: { Cookie: 'token=invalid' } });
    assert.equal(response.status, 401);
    response = await fetch(`${url}/api/auth/session`, { headers: { Cookie: `theme=dark; ${tokenCookie}` } });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).id, String(users[0]._id));
    assert.match(response.headers.get('set-cookie'), /HttpOnly/i);

    response = await fetch(`${url}/api/auth/logout`, {
        method: 'POST',
        headers: { Cookie: `theme=dark; ${tokenCookie}` }
    });
    assert.equal(response.status, 200);
    assert.equal(users[0].isLoggedIn, false);
    assert.match(response.headers.get('set-cookie'), /Expires=Thu, 01 Jan 1970/i);
    response = await post('logout');
    assert.equal(response.status, 401);

    for (let i = 0; i < 9; i++) {
        response = await post('login', { email: 'legacy@example.com', password: 'wrong' });
        assert.equal(response.status, 401);
    }
    response = await post('login', { email: 'legacy@example.com', password: 'old' });
    assert.equal(response.status, 429);
    assert.ok(response.headers.get('retry-after'));

    response = await post('register', { userName: 'New', email: 'new@example.com', password: 'short' });
    assert.equal(response.status, 400);
    response = await post('register', { userName: 'New', email: 'new@example.com', password: '😀'.repeat(19) });
    assert.equal(response.status, 400);
    response = await post('register', { userName: 'New', email: 'New@Example.com', password: 'a good long password' });
    assert.equal(response.status, 201);
    response = await post('register', { userName: 'Another', email: 'NEW@example.com', password: 'a good long password' });
    assert.equal(response.status, 409);
    response = await post('register', { userName: 'Race', email: 'race@example.com', password: 'a good long password' });
    assert.equal(response.status, 409);
    response = await post('register', { userName: 'Other', email: 'other@example.com', password: 'a good long password' });
    assert.equal(response.status, 429);
});
