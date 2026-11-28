const assert = require('node:assert/strict');
const { test } = require('node:test');
const { getQuitOutcome } = require('./quitOutcome');

test('awards the win to the player leaving when their multiplayer opponent is disconnected', () => {
    assert.deepEqual(getQuitOutcome({
        userId: 'player',
        opponentId: 'opponent',
        isMultiplayer: true,
        opponentConnected: false
    }), {
        winnerId: 'player',
        loserId: 'opponent'
    });
});

test('awards the win to the opponent when a connected multiplayer opponent is left', () => {
    assert.deepEqual(getQuitOutcome({
        userId: 'player',
        opponentId: 'opponent',
        isMultiplayer: true,
        opponentConnected: true
    }), {
        winnerId: 'opponent',
        loserId: 'player'
    });
});

test('preserves the single-player quit outcome', () => {
    assert.deepEqual(getQuitOutcome({
        userId: 'player',
        opponentId: 'computer',
        isMultiplayer: false,
        opponentConnected: false
    }), {
        winnerId: 'computer',
        loserId: 'player'
    });
});
