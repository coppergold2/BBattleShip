const test = require('node:test');
const assert = require('node:assert/strict');
const { timestampMessage, createPlayerMessage, createShipLocationMessage, createRestoredGameMessages } = require('./chatMessages');
const { isValidShipPlacement } = require('./battleshipRules');

test('adds an ISO timestamp without changing the message sender or content', () => {
    const message = createPlayerMessage('Player', 'Ready to play?');
    const sentAt = new Date('2026-11-27T03:08:09.000Z');

    assert.deepEqual(timestampMessage(message, sentAt), {
        type: 'player',
        sender: 'Player',
        text: 'Ready to play?',
        sentAt: '2026-11-27T03:08:09.000Z'
    });
    assert.deepEqual(message, { type: 'player', sender: 'Player', text: 'Ready to play?' });
});

test('adds a helpful instruction while preserving reusable ship-placement JSON', () => {
    const shipLocations = {
        destroyer: [7, 8],
        submarine: [30, 40, 50],
        cruiser: [69, 79, 89],
        battleship: [1, 2, 3, 4],
        carrier: [90, 91, 92, 93, 94]
    };
    const message = createShipLocationMessage(shipLocations);
    const json = JSON.stringify(shipLocations);

    assert.equal(
        message.text,
        `Your ship locations are shown below. Copy the JSON to reuse this fleet: ${json}`
    );

    assert.equal(message.type, 'system');
    const reusableJson = message.text.match(/\{.*\}$/)[0];
    const parsedShipLocations = JSON.parse(reusableJson);
    assert.deepEqual(parsedShipLocations, shipLocations);
    assert.equal(isValidShipPlacement(parsedShipLocations), true);
});

test('restores a private fleet after retained pre-game chat, or before chat trimmed past that point', () => {
    const before = createPlayerMessage('Player', 'Before');
    const after = createPlayerMessage('Player', 'After');
    const room = {
        messages: [before, after],
        gameStartPreviousMessage: before,
        gameStartTime: new Date('2026-11-27T03:08:09.000Z')
    };
    const player = { shipLoc: { destroyer: [0, 1] } };
    const restored = createRestoredGameMessages(room, player);
    assert.equal(restored[0], before);
    assert.equal(restored[2], after);
    assert.equal(restored[1].sentAt, room.gameStartTime.toISOString());
    assert.match(restored[1].text, /"destroyer":\[0,1\]/);
    assert.deepEqual(room.messages, [before, after]);

    room.messages = [after];
    assert.deepEqual(createRestoredGameMessages(room, player).slice(1), [after]);
});
