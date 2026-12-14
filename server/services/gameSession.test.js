const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createGameSession } = require('./gameSession');

test('new sessions retain distinct UUID v4 game IDs in their rooms', () => {
    const rooms = {};
    const first = createGameSession(rooms, { playerId: 'first', socketId: 'socket-1', userName: 'First' });
    const second = createGameSession(rooms, { playerId: 'second', socketId: 'socket-2', userName: 'Second' });
    const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

    assert.match(first.gameId, uuidV4);
    assert.match(second.gameId, uuidV4);
    assert.notEqual(first.gameId, second.gameId);
    assert.equal(rooms[first.roomCode].gameId, first.gameId);
    assert.equal(rooms[second.roomCode].gameId, second.gameId);
});
