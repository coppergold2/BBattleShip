const { randomInt } = require('node:crypto');

// Excludes I, O, 0 and 1 so codes stay unambiguous when read aloud or typed.
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(length = 6, random = randomInt) {
    let code = '';
    for (let index = 0; index < length; index++) {
        code += ROOM_CODE_ALPHABET[random(ROOM_CODE_ALPHABET.length)];
    }
    return code;
}

module.exports = { ROOM_CODE_ALPHABET, generateRoomCode };
