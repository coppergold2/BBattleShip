const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Player } = require('./gameSession');
const createReconnectExpiryScheduler = require('./reconnectExpiry');

function setup(t, abandonExistingGame) {
    let now = 1000;
    t.mock.method(Date, 'now', () => now);
    t.mock.method(global, 'setTimeout', (callback, delay) => ({ callback, delay }));
    t.mock.method(global, 'clearTimeout', () => {});
    const first = new Player('first', 'First', 'first-owner');
    first.connected = false;
    first.disconnectedAt = 1000;
    first.opponent = 'second';
    const second = new Player('second', 'Second', 'second-owner');
    second.opponent = 'first';
    const room = {
        roomCode: 'ROOM',
        players: { first, second },
        start: true,
        status: 'in_progress',
        isSinglePlayer: false
    };
    const gameRooms = { ROOM: room };
    const reconnectExpiryTimers = new Map();
    const clearReconnectExpiryTimer = (roomCode) => {
        const timer = reconnectExpiryTimers.get(roomCode);
        if (timer) {
            clearTimeout(timer);
            reconnectExpiryTimers.delete(roomCode);
        }
    };
    const cleanup = t.mock.fn(async () => {});
    const reschedule = t.mock.fn();
    const schedule = createReconnectExpiryScheduler({
        gameRooms, reconnectExpiryTimers, reconnectGracePeriodMs: 5000,
        clearReconnectExpiryTimer,
        scheduleFinishedRoomExpiry: t.mock.fn(),
        abandonExistingGame,
        deleteGameRoom: t.mock.fn(),
        cleanupFinishedRoomIfUnused: cleanup,
        rescheduleRoomReconnectExpiry: reschedule
    });
    return {
        first, room, gameRooms, reconnectExpiryTimers, schedule, cleanup, reschedule,
        setNow: (value) => { now = value; }
    };
}

test('expires the disconnected player only after the grace period', async (t) => {
    const abandon = t.mock.fn(async () => true);
    const state = setup(t, abandon);
    state.schedule(state.room);
    const timer = state.reconnectExpiryTimers.get('ROOM');
    assert.equal(timer.delay, 5000);
    state.setNow(6000);
    await timer.callback();
    assert.deepEqual(abandon.mock.calls[0].arguments, [
        null, state.room, state.first, 'first', 1000, true
    ]);
    assert.equal(state.room.reconnectExpiryInProgress, false);
    assert.equal(state.cleanup.mock.callCount(), 1);
    assert.equal(state.reschedule.mock.callCount(), 1);
});

test('a cancelled timer cannot expire a reconnected player', async (t) => {
    const abandon = t.mock.fn(async () => true);
    const state = setup(t, abandon);
    state.schedule(state.room);
    const timer = state.reconnectExpiryTimers.get('ROOM');
    state.first.connected = true;
    state.schedule(state.room);
    state.setNow(6000);
    await timer.callback();
    assert.equal(abandon.mock.callCount(), 0);
    assert.equal(state.reconnectExpiryTimers.has('ROOM'), false);
});

test('a timer cannot expire a replacement room with the same code', async (t) => {
    const abandon = t.mock.fn(async () => true);
    const state = setup(t, abandon);
    state.schedule(state.room);
    const timer = state.reconnectExpiryTimers.get('ROOM');
    const replacement = { roomCode: 'ROOM' };
    state.gameRooms.ROOM = replacement;
    state.setNow(6000);
    await timer.callback();
    assert.equal(abandon.mock.callCount(), 0);
    assert.equal(state.gameRooms.ROOM, replacement);
});

test('a failed expiry logs the error and retries without losing the disconnect time', async (t) => {
    const error = new Error('test expiry failure');
    const abandon = t.mock.fn(async () => { throw error; });
    const log = t.mock.method(console, 'error', () => {});
    const state = setup(t, abandon);
    state.schedule(state.room);
    const timer = state.reconnectExpiryTimers.get('ROOM');
    state.setNow(6000);
    await timer.callback();

    assert.deepEqual(log.mock.calls[0].arguments, [
        'Error expiring disconnected game in room ROOM:', error
    ]);
    assert.equal(state.room.reconnectExpiryInProgress, false);
    assert.equal(state.first.disconnectedAt, 1000);
    assert.equal(state.reconnectExpiryTimers.get('ROOM').delay, 15000);
});
