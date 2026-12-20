const assert = require('node:assert/strict');
const { test } = require('node:test');
const { getRemainingShipLocations } = require('./shipReveal');

test('returns all locations of remaining ships while omitting sunk and unplaced ships', () => {
    assert.deepEqual(
        getRemainingShipLocations([1, 2, 8, 10, 11], {
            carrier: [1, 2, 3, 4, 5],
            destroyer: [8, 9],
            submarine: [20, 21, 22],
            cruiser: [10, 11],
            battleship: []
        }),
        {
            carrier: [1, 2, 3, 4, 5],
            destroyer: [8, 9],
            submarine: [20, 21, 22]
        }
    );
});
