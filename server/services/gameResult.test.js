const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const User = require('../models/User');
const Game = require('../models/Game');
const { Player, Computer } = require('./gameSession');
const handleGameEndDB = require('./gameResult');

test('concurrent game completions share one save and update the human history once', async (t) => {
    const userId = new mongoose.Types.ObjectId().toString();
    const human = new Player(userId, 'Player', 'socket');
    const computer = new Computer('computer');
    human.numHits = 17;
    human.numMisses = 4;
    computer.numHits = 3;
    computer.numMisses = 5;
    const room = {
        gameStartTime: new Date(),
        players: { [userId]: human, computer }
    };
    const rooms = { ROOM: room };
    let releaseSave;
    const saveGate = new Promise((resolve) => { releaseSave = resolve; });
    const save = t.mock.method(Game.prototype, 'save', async function () {
        await saveGate;
        return this;
    });
    const update = t.mock.method(User, 'findByIdAndUpdate', async () => ({}));

    const first = handleGameEndDB(rooms, userId, 'computer', 'Complete', 'ROOM');
    const second = handleGameEndDB(rooms, userId, 'computer', 'Complete', 'ROOM');
    assert.equal(save.mock.callCount(), 1);
    releaseSave();
    const [saved, repeated] = await Promise.all([first, second]);

    assert.equal(repeated, saved);
    assert.equal(room.savedGame, saved);
    assert.equal(String(saved.winner.user), userId);
    assert.equal(saved.winner.isComputer, false);
    assert.equal(saved.winner.numHits, 17);
    assert.equal(saved.winner.numMisses, 4);
    assert.equal(saved.loser.user, null);
    assert.equal(saved.loser.isComputer, true);
    assert.equal(saved.loser.numHits, 3);
    assert.equal(saved.loser.numMisses, 5);
    assert.equal(saved.isCompleted, true);
    assert.equal(update.mock.callCount(), 1);
    assert.deepEqual(update.mock.calls[0].arguments, [
        userId, { $addToSet: { games: saved._id } }, { returnDocument: 'after' }
    ]);
});

test('a multiplayer forfeit saves an incomplete result for both histories', async (t) => {
    const winnerId = new mongoose.Types.ObjectId().toString();
    const loserId = new mongoose.Types.ObjectId().toString();
    const room = {
        gameStartTime: new Date(),
        players: {
            [winnerId]: new Player(winnerId, 'Winner', 'winner-socket'),
            [loserId]: new Player(loserId, 'Loser', 'loser-socket')
        }
    };
    t.mock.method(Game.prototype, 'save', async function () { return this; });
    const update = t.mock.method(User, 'findByIdAndUpdate', async () => ({}));
    const saved = await handleGameEndDB({ ROOM: room }, winnerId, loserId, 'Quit', 'ROOM');

    assert.equal(saved.isCompleted, false);
    assert.equal(String(saved.winner.user), winnerId);
    assert.equal(String(saved.loser.user), loserId);
    assert.equal(update.mock.callCount(), 2);
    assert.deepEqual(update.mock.calls.map((call) => call.arguments), [
        [winnerId, { $addToSet: { games: saved._id } }, { returnDocument: 'after' }],
        [loserId, { $addToSet: { games: saved._id } }, { returnDocument: 'after' }]
    ]);
});

test('records an account result against a guest without creating a guest account', async (t) => {
    const accountId = new mongoose.Types.ObjectId().toString();
    const guestId = 'guest:test';
    const room = {
        gameStartTime: new Date(),
        players: {
            [accountId]: new Player(accountId, 'Account', 'account-socket'),
            [guestId]: new Player(guestId, 'Guest', 'guest-socket')
        }
    };
    const save = t.mock.method(Game.prototype, 'save', async function () { return this; });
    const update = t.mock.method(User, 'findByIdAndUpdate', async () => ({}));
    const saved = await handleGameEndDB({ ROOM: room }, guestId, accountId, 'Complete', 'ROOM');
    assert.equal(save.mock.callCount(), 1);
    assert.equal(saved.winner.user, null);
    assert.equal(saved.winner.isGuest, true);
    assert.equal(saved.winner.isComputer, false);
    assert.equal(String(saved.loser.user), accountId);
    assert.equal(room.resultWinnerId, guestId);
    assert.equal(update.mock.callCount(), 1);
    assert.equal(update.mock.calls[0].arguments[0], accountId);
});

test('keeps guest-only results in memory for reconnect without writing history', async (t) => {
    const guestId = 'guest:test';
    const room = {
        gameStartTime: new Date(),
        players: {
            [guestId]: new Player(guestId, 'Guest', 'socket'),
            computer: new Computer('computer')
        }
    };
    const save = t.mock.method(Game.prototype, 'save', async function () { return this; });
    const update = t.mock.method(User, 'findByIdAndUpdate', async () => ({}));
    const result = await handleGameEndDB({ ROOM: room }, guestId, 'computer', 'Complete', 'ROOM');
    assert.equal(room.savedGame, result);
    assert.equal(room.resultWinnerId, guestId);
    assert.equal(result.winner.isGuest, true);
    assert.equal(save.mock.callCount(), 0);
    assert.equal(update.mock.callCount(), 0);
});
