const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
    SESSION_DURATION_MS, createGuest, getActiveGuest, revokeGuest, allowGuestAction,
    findPlayer, setPlayerRoom, clearPlayerRoom, pruneGuests
} = require('./guestSessions');

test('expires guest credentials while retaining a room until its cleanup completes', async (t) => {
    let now = 100000;
    t.mock.method(Date, 'now', () => now);
    const guest = createGuest();
    await setPlayerRoom(guest, 'ROOM');
    assert.equal(getActiveGuest(guest._id), guest);
    now += SESSION_DURATION_MS;
    assert.equal(getActiveGuest(guest._id), null);
    pruneGuests();
    assert.equal(await findPlayer(guest._id), guest);
    await clearPlayerRoom(guest._id, 'OTHER');
    assert.equal(guest.currGameRoom, 'ROOM');
    await clearPlayerRoom(guest._id, 'ROOM');
    pruneGuests();
    assert.equal(await findPlayer(guest._id), null);
});

test('limits actions across a guest session and rejects revoked sessions', () => {
    const guest = createGuest();
    assert.equal(allowGuestAction(guest._id, 'chat', 2, 10000), true);
    assert.equal(allowGuestAction(guest._id, 'chat', 2, 10000), true);
    assert.equal(allowGuestAction(guest._id, 'chat', 2, 10000), false);
    revokeGuest(guest._id);
    assert.equal(getActiveGuest(guest._id), null);
    assert.equal(allowGuestAction(guest._id, 'chat', 2, 10000), false);
    pruneGuests();
});
