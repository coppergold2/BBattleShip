const assert = require('node:assert/strict');
const { test } = require('node:test');
const User = require('../models/User');
const { Player } = require('./gameSession');
const createRoomLifecycle = require('./roomLifecycle');

test('finished-room expiry dismisses the expired player but keeps a connected opponent', async (t) => {
    let now = 1000;
    t.mock.method(Date, 'now', () => now);
    const setTimer = t.mock.method(global, 'setTimeout', (callback, delay) => ({ callback, delay }));
    t.mock.method(global, 'clearTimeout', () => {});
    const update = t.mock.method(User, 'updateOne', async () => ({}));
    const first = new Player('first', 'First', 'first-owner');
    first.connected = false;
    first.disconnectedAt = now;
    first.opponent = 'second';
    const second = new Player('second', 'Second', 'second-owner');
    second.opponent = 'first';
    const room = {
        roomCode: 'ROOM',
        players: { first, second },
        start: false,
        status: 'finished',
        savedGame: {}
    };
    const gameRooms = { ROOM: room };
    const reconnectExpiryTimers = new Map();
    const notifyFirst = t.mock.fn();
    const notifySecond = t.mock.fn();
    const sockets = new Map([
        ['first-tab', { id: 'first-tab', userId: 'first', emit: notifyFirst }],
        ['second-owner', { id: 'second-owner', userId: 'second', emit: notifySecond }]
    ]);
    const lifecycle = createRoomLifecycle({
        gameRooms, reconnectExpiryTimers, io: { sockets: { sockets } }, reconnectGracePeriodMs: 5000
    });

    lifecycle.scheduleFinishedRoomExpiry(room);
    const timer = reconnectExpiryTimers.get('ROOM');
    assert.equal(timer.delay, 5000);
    assert.equal(setTimer.mock.callCount(), 1);
    now = 6000;
    await timer.callback();

    assert.equal(first.reconnectExpired, true);
    assert.equal(gameRooms.ROOM, room);
    assert.equal(reconnectExpiryTimers.has('ROOM'), false);
    assert.deepEqual(update.mock.calls[0].arguments, [
        { _id: 'first', currGameRoom: 'ROOM' },
        { $set: { currGameRoom: null } }
    ]);
    assert.equal(update.mock.callCount(), 1);
    assert.deepEqual(notifyFirst.mock.calls[0].arguments, ['reconnectDismissed', { roomCode: 'ROOM' }]);
    assert.deepEqual(notifySecond.mock.calls[0].arguments, [
        'opponentStatus', { status: 'disconnected', userName: 'First' }
    ]);

    second.connected = false;
    assert.equal(await lifecycle.cleanupFinishedRoomIfUnused(room), true);
    assert.equal(gameRooms.ROOM, undefined);
});

test('a cancelled finished-room timer cannot expire a replacement room', async (t) => {
    t.mock.method(Date, 'now', () => 1000);
    t.mock.method(global, 'setTimeout', (callback) => ({ callback }));
    const clearTimer = t.mock.method(global, 'clearTimeout', () => {});
    const update = t.mock.method(User, 'updateOne', async () => ({}));
    const player = new Player('first', 'First', 'first-owner');
    player.connected = false;
    player.disconnectedAt = 1000;
    const room = { roomCode: 'ROOM', players: { first: player }, start: false, status: 'finished' };
    const gameRooms = { ROOM: room };
    const reconnectExpiryTimers = new Map();
    const lifecycle = createRoomLifecycle({
        gameRooms, reconnectExpiryTimers, io: { sockets: { sockets: new Map() } }, reconnectGracePeriodMs: 5000
    });

    lifecycle.scheduleFinishedRoomExpiry(room);
    const timer = reconnectExpiryTimers.get('ROOM');
    lifecycle.deleteGameRoom('ROOM');
    const replacement = { roomCode: 'ROOM' };
    gameRooms.ROOM = replacement;
    await timer.callback();

    assert.equal(clearTimer.mock.callCount(), 1);
    assert.equal(gameRooms.ROOM, replacement);
    assert.equal(player.reconnectExpired, undefined);
    assert.equal(update.mock.callCount(), 0);
});
