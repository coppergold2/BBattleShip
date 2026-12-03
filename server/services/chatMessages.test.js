const test = require('node:test');
const assert = require('node:assert/strict');
const {
    CHAT_MESSAGE_MAX_LENGTH,
    timestampMessage,
    validateChatText,
    createShipLocationMessage
} = require('./chatMessages');
const { isValidShipPlacement } = require('./battleshipRules');

test('trims valid chat text and keeps its content intact', () => {
    assert.deepEqual(validateChatText('  hello there  '), { ok: true, text: 'hello there' });
    const longest = 'x'.repeat(CHAT_MESSAGE_MAX_LENGTH);
    assert.deepEqual(validateChatText(longest), { ok: true, text: longest });
});

test('rejects non-string, blank, and over-long chat text with a reason', () => {
    assert.deepEqual(validateChatText({ text: 'hi' }), { ok: false, reason: 'invalid' });
    assert.deepEqual(validateChatText(undefined), { ok: false, reason: 'invalid' });
    assert.deepEqual(validateChatText('   '), { ok: false, reason: 'empty' });
    assert.deepEqual(
        validateChatText('x'.repeat(CHAT_MESSAGE_MAX_LENGTH + 1)),
        { ok: false, reason: 'too_long' }
    );
});

test('adds an ISO timestamp without changing the message sender or content', () => {
    const message = { Player: 'Ready to play?' };
    const sentAt = new Date('2026-11-27T03:08:09.000Z');

    assert.deepEqual(timestampMessage(message, sentAt), {
        Player: 'Ready to play?',
        sentAt: '2026-11-27T03:08:09.000Z'
    });
    assert.deepEqual(message, { Player: 'Ready to play?' });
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
        message.admin,
        `Your ship locations are shown below. Copy the JSON to reuse this fleet: ${json}`
    );

    const reusableJson = message.admin.match(/\{.*\}$/)[0];
    const parsedShipLocations = JSON.parse(reusableJson);
    assert.deepEqual(parsedShipLocations, shipLocations);
    assert.equal(isValidShipPlacement(parsedShipLocations), true);
});
