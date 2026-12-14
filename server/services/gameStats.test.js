const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const mongoose = require('mongoose');
const User = require('../models/User');
const Game = require('../models/Game');
const { calculateWinRate } = require('./gameStats');

test('aggregates referenced game statistics in MongoDB', {
    skip: !process.env.TEST_MONGODB_URI && 'Set TEST_MONGODB_URI to run MongoDB integration tests'
}, async (t) => {
    const dbName = `bbattleship_stats_test_${randomUUID().replace(/-/g, '')}`;
    await mongoose.connect(process.env.TEST_MONGODB_URI, { dbName, serverSelectionTimeoutMS: 5000 });
    t.after(async () => {
        try {
            assert.equal(mongoose.connection.name, dbName);
            await mongoose.connection.dropDatabase();
        } finally {
            await mongoose.disconnect();
        }
    });

    const userId = new mongoose.Types.ObjectId();
    const otherId = new mongoose.Types.ObjectId();
    const gameIds = Array.from({ length: 5 }, () => new mongoose.Types.ObjectId());
    await Game.collection.insertMany([
        { _id: gameIds[0], winner: { user: userId }, loser: { user: null } },
        { _id: gameIds[1], winner: { user: userId }, loser: { user: otherId }, isCompleted: false },
        { _id: gameIds[2], winner: { user: null }, loser: { user: userId } },
        { _id: gameIds[3], winner: { user: otherId }, loser: { user: userId } },
        { _id: gameIds[4], winner: { user: otherId }, loser: { user: null } },
        { _id: new mongoose.Types.ObjectId(), winner: { user: userId }, loser: { user: null } },
    ]);
    await User.collection.insertMany([
        { _id: userId, userName: 'Player', email: 'player@example.test', games: [...gameIds, gameIds[0], new mongoose.Types.ObjectId()] },
        { _id: otherId, userName: 'Other', email: 'other@example.test', games: [] },
    ]);

    assert.deepEqual(await calculateWinRate(userId), { wins: 2, losses: 2, winRate: 40 });
    assert.deepEqual(await calculateWinRate(userId.toString()), { wins: 2, losses: 2, winRate: 40 });
    assert.deepEqual(await calculateWinRate(otherId), { wins: 0, losses: 0, winRate: 0 });

    await User.collection.updateOne({ _id: userId }, { $set: { games: gameIds.slice(0, 3) } });
    assert.deepEqual(await calculateWinRate(userId), { wins: 2, losses: 1, winRate: 67 });
    await User.collection.updateOne({ _id: userId }, { $set: { games: gameIds.slice(0, 2) } });
    assert.deepEqual(await calculateWinRate(userId), { wins: 2, losses: 0, winRate: 100 });
    await User.collection.updateOne({ _id: userId }, { $set: { games: gameIds.slice(2, 4) } });
    assert.deepEqual(await calculateWinRate(userId), { wins: 0, losses: 2, winRate: 0 });
});

test('reports invalid IDs and propagates database errors', async (t) => {
    t.mock.method(console, 'error', () => {});
    await assert.rejects(calculateWinRate('invalid'), /Invalid user ID/);

    const userId = new mongoose.Types.ObjectId();
    const error = new Error('Database unavailable');
    t.mock.method(User, 'findById', async () => ({ games: [] }));
    t.mock.method(Game, 'aggregate', async () => { throw error; });
    await assert.rejects(calculateWinRate(userId), error);
    assert.equal(console.error.mock.callCount(), 2);
});
