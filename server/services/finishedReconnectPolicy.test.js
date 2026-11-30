const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
    isFinishedPlayerReconnectable,
    getExpiredFinishedPlayers,
    getReconnectableFinishedPlayers
} = require('./finishedReconnectPolicy');

const gracePeriodMs = 5000;

test('allows a finished-game reconnect through the grace-period deadline', () => {
    assert.equal(isFinishedPlayerReconnectable(
        { connected: false, disconnectedAt: 1000 },
        6000,
        gracePeriodMs
    ), true);
});

test('rejects finished-game reconnects after expiry or intentional departure', () => {
    assert.equal(isFinishedPlayerReconnectable(
        { connected: false, disconnectedAt: 1000 },
        6001,
        gracePeriodMs
    ), false);
    assert.equal(isFinishedPlayerReconnectable(
        { connected: false, reconnectDisabled: true },
        2000,
        gracePeriodMs
    ), false);
});

test('selects only disconnected, reconnectable finished-game players for expiry', () => {
    const players = [
        ['expired', { connected: false, disconnectedAt: 1000 }],
        ['connected', { connected: true, disconnectedAt: 1000 }],
        ['left', { connected: false, reconnectDisabled: true, disconnectedAt: 1000 }],
        ['waiting', { connected: false, disconnectedAt: 2000 }]
    ];

    assert.deepEqual(getExpiredFinishedPlayers(players, 6000, gracePeriodMs), [
        players[0]
    ]);
});

test('keeps the non-quitting player reconnectable after an intentional multiplayer quit', () => {
    const quitter = {
        connected: false,
        reconnectDisabled: true,
        opponent: 'winner'
    };
    const winner = {
        connected: false,
        disconnectedAt: 2000,
        opponent: 'quitter'
    };
    const room = {
        start: false,
        status: 'finished',
        savedGame: {},
        players: { quitter, winner }
    };

    assert.deepEqual(
        getReconnectableFinishedPlayers(room, 6000, gracePeriodMs),
        [['winner', winner]]
    );
    assert.deepEqual(
        getReconnectableFinishedPlayers(room, 7001, gracePeriodMs),
        []
    );
});
