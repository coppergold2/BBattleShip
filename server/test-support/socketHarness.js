const { once } = require('node:events');
const { mock } = require('node:test');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { io: connect } = require('socket.io-client');

// The computer normally pauses before each move; tests do not need to wait for it.
if (process.env.AI_MOVE_DELAY_MS === undefined) {
    process.env.AI_MOVE_DELAY_MS = '0';
}

const User = require('../models/User');
const Game = require('../models/Game');
const { server, io } = require('../index');

const fleet = {
    destroyer: [0, 1],
    submarine: [10, 11, 12],
    cruiser: [20, 21, 22],
    battleship: [30, 31, 32, 33],
    carrier: [40, 41, 42, 43, 44]
};

function nextEvent(socket, event, timeoutMs = 3000) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            socket.off(event, handler);
            reject(new Error(`Timed out waiting for ${event}`));
        }, timeoutMs);
        const handler = (...args) => {
            clearTimeout(timer);
            resolve(args);
        };
        socket.once(event, handler);
    });
}

// Resolves with true when the event does not arrive, instead of rejecting.
async function expectNoEvent(socket, event, waitMs = 250) {
    let received = false;
    const handler = () => { received = true; };
    socket.on(event, handler);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    socket.off(event, handler);
    return !received;
}

// Records events from the moment it is created so none can be missed between awaits.
function recordEvents(socket, names) {
    const queue = [];
    const waiters = [];
    for (const name of names) {
        socket.on(name, (...args) => {
            const entry = { name, args };
            const index = waiters.findIndex((waiter) => waiter.names.includes(name));
            if (index === -1) {
                queue.push(entry);
                return;
            }
            const [waiter] = waiters.splice(index, 1);
            clearTimeout(waiter.timer);
            waiter.resolve(entry);
        });
    }

    return {
        next(wanted, timeoutMs = 3000) {
            const queued = queue.findIndex((entry) => wanted.includes(entry.name));
            if (queued !== -1) {
                return Promise.resolve(queue.splice(queued, 1)[0]);
            }
            return new Promise((resolve, reject) => {
                const waiter = {
                    names: wanted,
                    resolve,
                    timer: setTimeout(() => {
                        waiters.splice(waiters.indexOf(waiter), 1);
                        reject(new Error(`Timed out waiting for ${wanted.join(' or ')}`));
                    }, timeoutMs)
                };
                waiters.push(waiter);
            });
        }
    };
}

async function startTestServer(t) {
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'test-secret';
    const users = new Map();
    mock.method(User, 'findById', async (id) => users.get(String(id)));
    mock.method(User, 'findByIdAndUpdate', async (id) => users.get(String(id)));
    mock.method(User, 'updateOne', async () => ({}));
    mock.method(Game.prototype, 'save', async function () { return this; });
    mock.method(Game, 'find', () => ({
        sort() { return this; },
        populate() { return this; },
        then(resolve, reject) { return Promise.resolve([]).then(resolve, reject); }
    }));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(async () => {
        await new Promise((resolve) => io.close(resolve));
        await new Promise((resolve) => setImmediate(resolve));
        mock.restoreAll();
        if (previousSecret === undefined) {
            delete process.env.JWT_SECRET;
        } else {
            process.env.JWT_SECRET = previousSecret;
        }
    });

    const url = `http://127.0.0.1:${server.address().port}`;
    const makeUser = (userName = 'Player') => {
        const user = {
            _id: new mongoose.Types.ObjectId().toString(),
            userName,
            currGameRoom: null,
            games: [],
            async save() { return this; }
        };
        users.set(user._id, user);
        return user;
    };
    const connectTabs = async (subtest, user, count = 1) => {
        const token = jwt.sign({ userId: user._id, userName: user.userName }, process.env.JWT_SECRET);
        const sockets = Array.from({ length: count }, () => connect(url, {
            extraHeaders: { Cookie: `token=${token}` },
            forceNew: true,
            reconnection: false
        }));
        subtest.after(() => sockets.forEach((socket) => socket.disconnect()));
        await Promise.all(sockets.map((socket) => nextEvent(socket, 'connect')));
        return sockets;
    };
    const startGame = async (socket, mode) => {
        const started = nextEvent(socket, mode);
        socket.emit('requestGameStart', mode);
        await started;
    };
    const startMatch = async (socket) => {
        const placement = nextEvent(socket, 'randomresult');
        socket.emit('random');
        await placement;
        const started = nextEvent(socket, 'start');
        socket.emit('start');
        await started;
    };
    const placeFleet = async (socket) => {
        const placement = nextEvent(socket, 'randomresult');
        socket.emit('command', JSON.stringify(fleet));
        await placement;
    };
    // Plays by the rules: after a miss the player waits for the computer to finish its turn.
    const finishSinglePlayer = async (owner, observer) => {
        const finished = nextEvent(observer, 'reconnectAvailable', 30000);
        const events = recordEvents(owner, ['hit', 'miss', 'omiss', 'win', 'owin']);
        let over = false;
        for (let position = 0; position < 100 && !over; position++) {
            owner.emit('attack', position);
            const { name } = await events.next(['hit', 'miss', 'owin']);
            if (name === 'owin') {
                over = true;
            } else if (name === 'hit') {
                over = Boolean(await events.next(['win'], 50).catch(() => null));
            } else {
                over = (await events.next(['omiss', 'owin'])).name === 'owin';
            }
        }
        const [availability] = await finished;
        return availability;
    };
    // Two players in a started multiplayer match with fixed fleets; the second player has the first turn.
    const startMultiplayerMatch = async (subtest, names = ['Alice', 'Bob']) => {
        const [firstUser, secondUser] = names.map((name) => makeUser(name));
        const [first] = await connectTabs(subtest, firstUser);
        const [second] = await connectTabs(subtest, secondUser);
        await startGame(first, 'multiplayer');
        await startGame(second, 'multiplayer');
        await placeFleet(first);
        await placeFleet(second);
        const opponentStarted = nextEvent(first, 'ostart');
        const turn = nextEvent(second, 'turn');
        second.emit('start');
        await opponentStarted;
        await turn;
        return { first, second, firstUser, secondUser };
    };

    return {
        url,
        users,
        makeUser,
        connectTabs,
        startGame,
        startMatch,
        placeFleet,
        finishSinglePlayer,
        startMultiplayerMatch
    };
}

module.exports = { fleet, nextEvent, expectNoEvent, recordEvents, startTestServer };
