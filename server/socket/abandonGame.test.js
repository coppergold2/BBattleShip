const assert = require('node:assert/strict');
const { test } = require('node:test');
const User = require('../models/User');
const createAbandonExistingGame = require('./abandonGame');

function setup(t, player) {
    const room = {
        roomCode: 'ROOM',
        players: { player },
        start: false,
        status: 'waiting',
        isSinglePlayer: true
    };
    const gameRooms = { ROOM: room };
    const deleteGameRoom = t.mock.fn();
    const scheduleReconnectExpiry = t.mock.fn();
    const abandon = createAbandonExistingGame({
        socket: { id: 'socket', data: {}, leave: t.mock.fn() },
        userId: 'player',
        io: { sockets: { sockets: new Map() } },
        gameRooms,
        setGameRoom: t.mock.fn(),
        reconnectGracePeriodMs: 5000,
        clearReconnectExpiryTimer: t.mock.fn(),
        notifyReconnectDismissed: t.mock.fn(),
        deleteGameRoom,
        notifyFinishedGameAvailable: t.mock.fn(),
        scheduleFinishedRoomExpiry: t.mock.fn(),
        cleanupFinishedRoomIfUnused: t.mock.fn(async () => {}),
        rescheduleRoomReconnectExpiry: t.mock.fn(),
        scheduleReconnectExpiry,
        addMessage: t.mock.fn()
    });
    return { abandon, room, deleteGameRoom, scheduleReconnectExpiry };
}

test('expiry does not abandon a player who reconnects during the user lookup', async (t) => {
    t.mock.method(Date, 'now', () => 6000);
    const player = { connected: false, disconnectedAt: 1000, disconnecting: false };
    const { abandon, room, deleteGameRoom } = setup(t, player);
    let resolveUser;
    const userLookup = new Promise((resolve) => { resolveUser = resolve; });
    t.mock.method(User, 'findById', () => userLookup);
    const user = { currGameRoom: 'ROOM', save: t.mock.fn() };

    const result = abandon(null, room, player, 'player', 1000, true);
    player.connected = true;
    player.disconnectedAt = null;
    resolveUser(user);
    assert.equal(await result, false);
    assert.equal(player.disconnecting, false);
    assert.equal(user.currGameRoom, 'ROOM');
    assert.equal(user.save.mock.callCount(), 0);
    assert.equal(deleteGameRoom.mock.callCount(), 0);
});

test('a failed abandonment schedules reconnect expiry and propagates the error', async (t) => {
    t.mock.method(Date, 'now', () => 6000);
    const player = { connected: true, disconnecting: false };
    const { abandon, room, scheduleReconnectExpiry } = setup(t, player);
    const error = new Error('user lookup failed');
    t.mock.method(User, 'findById', async () => { throw error; });

    await assert.rejects(abandon(null, room, player), error);
    assert.equal(player.disconnecting, false);
    assert.equal(player.connected, false);
    assert.equal(player.disconnectedAt, 6000);
    assert.deepEqual(scheduleReconnectExpiry.mock.calls[0].arguments, [room, 15000]);
});
