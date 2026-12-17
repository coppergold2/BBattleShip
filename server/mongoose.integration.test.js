const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');
const User = require('./models/User');
const { EMAIL_COLLATION } = require('./services/authPolicy');
const { Player } = require('./services/gameSession');
const handleGameEndDB = require('./services/gameResult');
const { server, io } = require('./index');

test('accounts and multiplayer history work with MongoDB', {
    skip: !process.env.TEST_MONGODB_URI && 'Set TEST_MONGODB_URI to run MongoDB integration tests'
}, async (t) => {
    const dbName = `bbattleship_integration_test_${randomUUID().replace(/-/g, '')}`;
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'integration-test-secret';
    await mongoose.connect(process.env.TEST_MONGODB_URI, { dbName, serverSelectionTimeoutMS: 5000 });
    t.after(async () => {
        try {
            if (server.listening) {
                await new Promise((resolve, reject) => io.close((error) => error ? reject(error) : resolve()));
            }
        } finally {
            try {
                assert.equal(mongoose.connection.name, dbName);
                await mongoose.connection.dropDatabase();
            } finally {
                await mongoose.disconnect();
                if (previousSecret === undefined) delete process.env.JWT_SECRET;
                else process.env.JWT_SECRET = previousSecret;
            }
        }
    });

    await User.collection.createIndex({ email: 1 }, { unique: true, collation: EMAIL_COLLATION });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const baseUrl = `http://127.0.0.1:${server.address().port}/api/auth`;
    const post = (route, body) => fetch(`${baseUrl}/${route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    const password = 'a long test password';
    const register = async (userName, email) => {
        const response = await post('register', { userName, email, password });
        assert.equal(response.status, 201);
        return response.json();
    };
    const winner = await register('Winner', 'winner@example.test');
    const loser = await register('Loser', 'loser@example.test');
    const duplicate = await post('register', { userName: 'Duplicate', email: 'WINNER@example.test', password });
    assert.equal(duplicate.status, 409);

    const rooms = {
        ROOM: {
            gameStartTime: new Date(),
            players: {
                [winner.id]: new Player(winner.id, winner.userName, 'winner-socket'),
                [loser.id]: new Player(loser.id, loser.userName, 'loser-socket')
            }
        }
    };
    const savedGame = await handleGameEndDB(rooms, winner.id, loser.id, 'Complete', 'ROOM');
    for (const [account, email, expectedStats] of [
        [winner, 'WINNER@example.test', { wins: 1, losses: 0, winRate: 100 }],
        [loser, 'loser@example.test', { wins: 0, losses: 1, winRate: 0 }]
    ]) {
        const response = await post('login', { email, password });
        assert.equal(response.status, 200);
        const result = await response.json();
        assert.equal(result.id, account.id);
        assert.deepEqual(result.allGameStats, expectedStats);
        assert.equal(result.games.length, 1);
        assert.equal(result.games[0]._id, String(savedGame._id));
        assert.equal(result.games[0].winner.user.userName, 'Winner');
        assert.equal(result.games[0].loser.user.userName, 'Loser');
    }

    const guestId = 'guest:integration';
    const guestRoom = {
        GUEST: {
            gameStartTime: new Date(),
            players: {
                [winner.id]: new Player(winner.id, winner.userName, 'winner-socket'),
                [guestId]: new Player(guestId, 'Guest', 'guest-socket')
            }
        }
    };
    await handleGameEndDB(guestRoom, guestId, winner.id, 'Complete', 'GUEST');
    const response = await post('login', { email: 'winner@example.test', password });
    const result = await response.json();
    assert.deepEqual(result.allGameStats, { wins: 1, losses: 1, winRate: 50 });
    const guestGame = result.games.find((game) => game.winner.isGuest);
    assert.equal(guestGame.winner.user, null);
    assert.equal(guestGame.winner.isComputer, false);
    assert.equal(guestGame.loser.user.userName, 'Winner');
});
