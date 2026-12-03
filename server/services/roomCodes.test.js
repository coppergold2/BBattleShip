const assert = require('node:assert/strict');
const { test } = require('node:test');
const { ROOM_CODE_ALPHABET, generateRoomCode } = require('./roomCodes');

test('uses an alphabet without whitespace or look-alike characters', () => {
    assert.equal(new Set(ROOM_CODE_ALPHABET).size, ROOM_CODE_ALPHABET.length);
    assert.match(ROOM_CODE_ALPHABET, /^[A-HJ-NP-Z2-9]+$/);
});

test('generates codes made only of alphabet characters', () => {
    for (let attempt = 0; attempt < 500; attempt++) {
        assert.match(generateRoomCode(), /^[A-HJ-NP-Z2-9]{6}$/);
    }
    assert.equal(generateRoomCode(10).length, 10);
});

test('maps each random draw to the matching alphabet character', () => {
    const draws = [0, 1, ROOM_CODE_ALPHABET.length - 1];
    const code = generateRoomCode(3, () => draws.shift());

    assert.equal(code, `A${ROOM_CODE_ALPHABET[1]}${ROOM_CODE_ALPHABET.at(-1)}`);
});
