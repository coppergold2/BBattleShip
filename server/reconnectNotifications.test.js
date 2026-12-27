const assert = require('node:assert/strict');
const { test, mock } = require('node:test');
const { once } = require('node:events');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { io: connect } = require('socket.io-client');
const User = require('./models/User');
const Game = require('./models/Game');
const { isValidShipPlacement } = require('./services/battleshipRules');
const { server, io } = require('./index');

function nextEvent(socket, event, predicate = () => true) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            socket.off(event, handler);
            reject(new Error(`Timed out waiting for ${event}`));
        }, 3000);
        const handler = (...args) => {
            if (!predicate(...args)) return;
            clearTimeout(timer);
            socket.off(event, handler);
            resolve(args);
        };
        socket.on(event, handler);
    });
}

test('reconnect notifications follow game lifecycle changes', async (t) => {
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'test-secret';
    const users = new Map();
    mock.method(User, 'findById', async (id) => users.get(String(id)));
    let updateGameHistory = async (id) => users.get(String(id));
    mock.method(User, 'findByIdAndUpdate', async (...args) => updateGameHistory(...args));
    mock.method(User, 'updateOne', async () => ({}));
    let saveGame = async (game) => game;
    mock.method(Game.prototype, 'save', async function () { return saveGame(this); });
    mock.method(Game, 'find', () => ({
        sort() { return this; },
        populate() { return this; },
        then(resolve, reject) { return Promise.resolve([]).then(resolve, reject); }
    }));
    mock.method(Game, 'aggregate', async () => []);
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
    const makeUser = () => {
        const user = {
            _id: new mongoose.Types.ObjectId().toString(),
            userName: 'Player',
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
            extraHeaders: { Cookie: `theme=dark; token=${token}` },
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
    const startMatch = async (socket, playerFleet = null) => {
        const placement = nextEvent(socket, 'randomresult');
        if (playerFleet) {
            socket.emit('command', JSON.stringify(playerFleet));
        } else {
            socket.emit('random');
        }
        await placement;
        const started = nextEvent(socket, 'start');
        const values = [0, 0, 0, 0.1, 0, 0.2, 0, 0.3, 0, 0.4];
        const random = mock.method(Math, 'random', () => {
            assert.ok(values.length > 0, 'unexpected random call during AI placement');
            return values.shift();
        });
        try {
            socket.emit('start');
            await started;
        } finally {
            random.mock.restore();
        }
    };
    const finishSinglePlayer = async (owner, observer) => {
        const finished = nextEvent(observer, 'reconnectAvailable');
        for (const position of [0, 1, 2, 3, 4, 10, 11, 12, 13, 20, 21, 22, 30, 31, 32, 40, 41]) {
            owner.emit('attack', position);
        }
        const [availability] = await finished;
        assert.equal(availability.finished, true);
    };
    const fleet = {
        destroyer: [0, 1],
        submarine: [10, 11, 12],
        cruiser: [20, 21, 22],
        battleship: [30, 31, 32, 33],
        carrier: [40, 41, 42, 43, 44]
    };
    const placeFleet = async (socket) => {
        const placement = nextEvent(socket, 'randomresult');
        socket.emit('command', JSON.stringify(fleet));
        await placement;
    };
    const makeGuest = async () => {
        const response = await fetch(`${url}/api/auth/guest`, { method: 'POST' });
        assert.equal(response.status, 201);
        const guest = await response.json();
        return { ...guest, cookie: response.headers.get('set-cookie').split(';')[0] };
    };
    const connectGuest = async (subtest, guest, count = 1) => {
        const sockets = Array.from({ length: count }, () => connect(url, {
            extraHeaders: { Cookie: guest.cookie }, forceNew: true, reconnection: false
        }));
        subtest.after(() => sockets.forEach((socket) => socket.disconnect()));
        await Promise.all(sockets.map((socket) => nextEvent(socket, 'connect')));
        return sockets;
    };

    await t.test('preserves the private fleet message position and timestamp across repeated restores', async (subtest) => {
        const [owner, secondTab, thirdTab, observer] = await connectTabs(subtest, makeUser(), 4);
        await startGame(owner, 'singleplayer');
        const beforeEvent = nextEvent(owner, 'message', (message) => message.text === 'Before starting');
        owner.emit('message', 'Before starting');
        const [before] = await beforeEvent;
        const fleetEvent = nextEvent(owner, 'message', (message) => message.text.includes('Your ship locations'));
        await startMatch(owner, fleet);
        const [originalFleet] = await fleetEvent;
        const afterEvent = nextEvent(owner, 'message', (message) => message.text === 'After starting');
        owner.emit('message', 'After starting');
        const [after] = await afterEvent;

        const available = nextEvent(secondTab, 'reconnectAvailable', (event) => !event.activeElsewhere);
        owner.io.engine.close();
        await available;
        const automaticRestore = nextEvent(owner, 'restoreGame');
        owner.connect();
        const automaticMessages = (await automaticRestore)[2];
        assert.equal(owner.recovered, true);
        assert.deepEqual(automaticMessages.slice(0, 3), [before, originalFleet, after]);
        assert.equal(automaticMessages.filter((message) => message.text.includes('Your ship locations')).length, 1);

        const received = [];
        secondTab.on('message', (message) => received.push(message));
        const firstRestore = nextEvent(secondTab, 'restoreGame');
        secondTab.emit('reconnectGame');
        const firstMessages = (await firstRestore)[2];
        assert.deepEqual(firstMessages.slice(0, 3), [before, originalFleet, after]);
        assert.equal(firstMessages.filter((message) => message.text.includes('Your ship locations')).length, 1);
        const barrier = nextEvent(secondTab, 'message', (message) => message.text === 'Restore barrier');
        secondTab.emit('message', 'Restore barrier');
        await barrier;
        assert.deepEqual(received.map((message) => message.text), ['Restore barrier']);

        const secondRestore = nextEvent(thirdTab, 'restoreGame');
        thirdTab.emit('reconnectGame');
        const secondMessages = (await secondRestore)[2];
        assert.deepEqual(secondMessages.slice(0, 3), [before, originalFleet, after]);
        assert.equal(secondMessages.filter((message) => message.text.includes('Your ship locations')).length, 1);

        await finishSinglePlayer(thirdTab, observer);
        const finishedRestore = nextEvent(observer, 'restoreFinishedGame');
        observer.emit('reconnectGame');
        const [finished] = await finishedRestore;
        assert.deepEqual(finished.messages.slice(0, 3), [before, originalFleet, after]);
        assert.equal(finished.messages.filter((message) => message.text.includes('Your ship locations')).length, 1);
        const home = nextEvent(observer, 'home');
        observer.emit('home');
        await home;
    });

    await t.test('restores each multiplayer fleet privately in its original chat position', async (subtest) => {
        const [first, firstTab, firstFinishedTab] = await connectTabs(subtest, makeUser(), 3);
        const [second, secondTab, secondFinishedTab] = await connectTabs(subtest, makeUser(), 3);
        const secondFleet = { ...fleet, destroyer: [50, 51] };
        await startGame(first, 'multiplayer');
        await startGame(second, 'multiplayer');
        const beforeEvent = nextEvent(first, 'message', (message) => message.text === 'Before match');
        first.emit('message', 'Before match');
        const [before] = await beforeEvent;
        await placeFleet(first);
        const secondPlacement = nextEvent(second, 'randomresult');
        second.emit('command', JSON.stringify(secondFleet));
        await secondPlacement;

        const firstFleetEvent = nextEvent(first, 'message', (message) => message.text.includes('Your ship locations'));
        const opponentStart = nextEvent(second, 'ostart');
        first.emit('start');
        const [firstFleet] = await firstFleetEvent;
        await opponentStart;
        const secondFleetEvent = nextEvent(second, 'message', (message) => message.text.includes('Your ship locations'));
        second.emit('ostart');
        const [secondFleetMessage] = await secondFleetEvent;
        const afterEvent = nextEvent(first, 'message', (message) => message.text === 'After match starts');
        first.emit('message', 'After match starts');
        const [after] = await afterEvent;

        for (const [tab, ownFleet, otherFleet] of [
            [firstTab, firstFleet, secondFleetMessage],
            [secondTab, secondFleetMessage, firstFleet]
        ]) {
            const restore = nextEvent(tab, 'restoreGame');
            tab.emit('reconnectGame');
            const messages = (await restore)[2];
            assert.deepEqual(messages.slice(0, 3), [before, ownFleet, after]);
            assert.equal(messages.filter((message) => message.text.includes('Your ship locations')).length, 1);
            assert.ok(!messages.some((message) => message.text === otherFleet.text));
        }

        const won = nextEvent(firstTab, 'win');
        for (const position of Object.values(secondFleet).flat()) firstTab.emit('attack', position);
        await won;
        for (const [tab, ownFleet, otherFleet] of [
            [firstFinishedTab, firstFleet, secondFleetMessage],
            [secondFinishedTab, secondFleetMessage, firstFleet]
        ]) {
            const restore = nextEvent(tab, 'restoreFinishedGame');
            tab.emit('reconnectGame');
            const [finished] = await restore;
            assert.deepEqual(finished.messages.slice(0, 3), [before, ownFleet, after]);
            assert.equal(finished.messages.filter((message) => message.text.includes('Your ship locations')).length, 1);
            assert.ok(!finished.messages.some((message) => message.text === otherFleet.text));
            const home = nextEvent(tab, 'home');
            tab.emit('home');
            await home;
        }
    });

    await t.test('automatic recovery records single-player disconnects and reconnects', async (subtest) => {
        const user = makeUser();
        const [owner, other] = await connectTabs(subtest, user, 2);
        await startGame(owner, 'singleplayer');

        const available = nextEvent(other, 'reconnectAvailable');
        owner.io.engine.close();
        await available;
        const restored = nextEvent(owner, 'restoreWaitingRoom');
        owner.connect();
        const [waiting] = await restored;
        assert.equal(owner.recovered, true);
        assert.deepEqual(waiting.messages.map((message) => message.text), [
            'Player Player disconnected', 'Player Player reconnected'
        ]);
        await startMatch(owner);

        const availableAgain = nextEvent(other, 'reconnectAvailable');
        owner.io.engine.close();
        await availableAgain;
        const restoredGame = nextEvent(other, 'restoreGame');
        other.emit('reconnectGame');
        const [, , messages] = await restoredGame;
        assert.deepEqual(messages.filter((message) => !message.text.includes('Your ship locations')).map((message) => message.text), [
            'Player Player disconnected', 'Player Player reconnected',
            'Player Player disconnected', 'Player Player reconnected'
        ]);
        const home = nextEvent(other, 'home');
        other.emit('home');
        await home;
    });

    for (const stage of ['waiting', 'in progress', 'finished']) {
        await t.test(`recovered tab offers a game started elsewhere while ${stage}`, async (subtest) => {
            const user = makeUser();
            const [owner, returningTab] = await connectTabs(subtest, user, 2);
            const serverSocket = io.sockets.sockets.get(returningTab.id);
            const disconnected = once(serverSocket, 'disconnect');
            returningTab.io.engine.close();
            await disconnected;

            await startGame(owner, 'singleplayer');
            if (stage !== 'waiting') await startMatch(owner);
            if (stage === 'finished') {
                const won = nextEvent(owner, 'win');
                for (const position of [0, 1, 2, 3, 4, 10, 11, 12, 13, 20, 21, 22, 30, 31, 32, 40, 41]) {
                    owner.emit('attack', position);
                }
                await won;
            }

            const login = nextEvent(returningTab, 'restoreLogin');
            const available = nextEvent(returningTab, 'reconnectAvailable');
            returningTab.connect();
            assert.equal((await login)[4], 'Reconnected');
            assert.equal(returningTab.recovered, true);
            assert.deepEqual((await available)[0], {
                activeElsewhere: true,
                roomCode: user.currGameRoom,
                finished: stage === 'finished'
            });
            assert.equal(owner.connected, true);

            const restored = nextEvent(returningTab, stage === 'waiting'
                ? 'restoreWaitingRoom' : stage === 'finished' ? 'restoreFinishedGame' : 'restoreGame');
            returningTab.emit('reconnectGame');
            await restored;
            const home = nextEvent(returningTab, 'home');
            returningTab.emit('home');
            await home;
        });
    }

    for (const disconnectedNewGame of [false, true]) {
        await t.test(`recovered tab finds a ${disconnectedNewGame ? 'disconnected' : 'claimed'} new game instead of its old room`, async (subtest) => {
            const user = makeUser();
            const [owner, otherTab] = await connectTabs(subtest, user, 2);
            const [opponent] = await connectTabs(subtest, makeUser());
            await startGame(owner, 'multiplayer');
            await startGame(opponent, 'multiplayer');
            const oldRoomCode = user.currGameRoom;
            const available = nextEvent(otherTab, 'reconnectAvailable', (event) => !event.activeElsewhere);
            owner.io.engine.close();
            await available;
            const restored = nextEvent(otherTab, 'restoreWaitingRoom');
            otherTab.emit('reconnectGame');
            await restored;
            const home = nextEvent(otherTab, 'home');
            otherTab.emit('home');
            await home;
            await startGame(otherTab, 'singleplayer');
            assert.notEqual(user.currGameRoom, oldRoomCode);

            if (disconnectedNewGame) {
                const disconnected = once(io.sockets.sockets.get(otherTab.id), 'disconnect');
                otherTab.io.engine.close();
                await disconnected;
                const newGame = nextEvent(owner, 'restoreWaitingRoom');
                owner.connect();
                assert.equal((await newGame)[0].player.id, user._id);
                assert.equal(io.sockets.sockets.get(owner.id).rooms.has(oldRoomCode), false);
            } else {
                const login = nextEvent(owner, 'restoreLogin');
                const newGame = nextEvent(owner, 'reconnectAvailable', (event) => event.roomCode === user.currGameRoom);
                owner.connect();
                assert.equal((await login)[4], 'Reconnected');
                assert.deepEqual((await newGame)[0], {
                    activeElsewhere: true, roomCode: user.currGameRoom, finished: false
                });
            }
            assert.equal(owner.recovered, true);

            const newOwner = disconnectedNewGame ? owner : otherTab;
            const otherHome = nextEvent(newOwner, 'home');
            newOwner.emit('home');
            await otherHome;
            const opponentHome = nextEvent(opponent, 'home');
            opponent.emit('home');
            await opponentHome;
        });
    }

    await t.test('recovered login without a game does not offer a reconnect', async (subtest) => {
        const [socket] = await connectTabs(subtest, makeUser());
        const disconnected = once(io.sockets.sockets.get(socket.id), 'disconnect');
        socket.io.engine.close();
        await disconnected;
        const availability = subtest.mock.fn();
        socket.on('reconnectAvailable', availability);
        const login = nextEvent(socket, 'restoreLogin');
        socket.connect();
        assert.equal((await login)[4], 'Reconnected');
        assert.equal(socket.recovered, true);
        const checked = nextEvent(socket, 'restoreLogin');
        socket.emit('restoreLogin');
        await checked;
        assert.equal(availability.mock.callCount(), 0);
    });

    await t.test('restores both disconnected multiplayer players and their connection history', async (subtest) => {
        const firstUser = makeUser();
        firstUser.userName = 'First';
        const secondUser = makeUser();
        secondUser.userName = 'Second';
        const [first, firstTab] = await connectTabs(subtest, firstUser, 2);
        const [second, secondTab] = await connectTabs(subtest, secondUser, 2);
        await startGame(first, 'multiplayer');
        const firstConnected = nextEvent(first, 'opponentStatus', (value) => value.status === 'connected');
        await startGame(second, 'multiplayer');
        assert.deepEqual((await firstConnected)[0], { status: 'connected', userName: 'Second' });
        await placeFleet(first);
        await placeFleet(second);
        const started = nextEvent(first, 'start');
        first.emit('start');
        await started;

        const firstAvailable = nextEvent(firstTab, 'reconnectAvailable');
        const firstDisconnected = nextEvent(second, 'opponentStatus', (value) => value.status === 'temporary');
        first.io.engine.close();
        await Promise.all([firstAvailable, firstDisconnected]);
        const secondAvailable = nextEvent(secondTab, 'reconnectAvailable');
        second.io.engine.close();
        await secondAvailable;

        const firstRestore = nextEvent(firstTab, 'restoreGame');
        const firstStatus = nextEvent(firstTab, 'opponentStatus');
        firstTab.emit('reconnectGame');
        const [, , messages] = await firstRestore;
        assert.deepEqual(messages.filter((message) => !message.text.includes('Your ship locations')).map((message) => message.text), [
            'Player First disconnected', 'Player Second disconnected', 'Player First reconnected'
        ]);
        assert.deepEqual((await firstStatus)[0], { status: 'temporary', userName: 'Second' });

        const secondRestore = nextEvent(secondTab, 'restoreGame');
        const secondStatus = nextEvent(secondTab, 'opponentStatus');
        const opponentBack = nextEvent(firstTab, 'opponentStatus', (value) => value.status === 'connected');
        const reconnectMessage = nextEvent(firstTab, 'message', (message) => message.text === 'Player Second reconnected');
        const reconnectInfo = nextEvent(firstTab, 'info', (message) => message === 'Your opponent Second reconnected');
        secondTab.emit('reconnectGame');
        await Promise.all([secondRestore, opponentBack, reconnectMessage, reconnectInfo]);
        assert.deepEqual((await secondStatus)[0], { status: 'connected', userName: 'First' });
        for (const socket of [firstTab, secondTab]) {
            const home = nextEvent(socket, 'home');
            socket.emit('home');
            await home;
        }
    });

    await t.test('reports disconnect and reconnect in a completed multiplayer game', async (subtest) => {
        const firstUser = makeUser();
        firstUser.userName = 'First';
        const [first, firstTab] = await connectTabs(subtest, firstUser, 2);
        const [second] = await connectTabs(subtest, makeUser());
        await startGame(first, 'multiplayer');
        await startGame(second, 'multiplayer');
        await placeFleet(first);
        await placeFleet(second);
        const started = nextEvent(first, 'start');
        first.emit('start');
        await started;
        const completed = nextEvent(first, 'win');
        for (const position of Object.values(fleet).flat()) first.emit('attack', position);
        await completed;

        const available = nextEvent(firstTab, 'reconnectAvailable', (event) => !event.activeElsewhere);
        const status = nextEvent(second, 'opponentStatus', (value) => value.status === 'temporary');
        const disconnected = nextEvent(second, 'message', (message) => message.text === 'Player First disconnected');
        first.io.engine.close();
        await Promise.all([available, status, disconnected]);
        const restored = nextEvent(firstTab, 'restoreFinishedGame');
        const back = nextEvent(second, 'message', (message) => message.text === 'Player First reconnected');
        const connected = nextEvent(second, 'opponentStatus', (value) => value.status === 'connected');
        firstTab.emit('reconnectGame');
        const [result] = await restored;
        await Promise.all([back, connected]);
        assert.ok(result.messages.some((message) => message.text === 'Player First reconnected'));
        const departed = nextEvent(second, 'opponentStatus', (value) => value.status === 'disconnected');
        const leftInfo = nextEvent(second, 'info', (message) => message === 'Your opponent First left');
        const leftChat = nextEvent(second, 'message', (message) => message.text === 'Player First left the game.');
        firstTab.disconnect();
        await Promise.all([departed, leftInfo, leftChat]);
        const home = nextEvent(second, 'home');
        second.emit('home');
        await home;
    });

    await t.test('guest sessions restore single-player results and revoke their socket credentials', async (subtest) => {
        const guest = await makeGuest();
        assert.equal(guest.isGuest, true);
        const session = await fetch(`${url}/api/auth/session`, { headers: { Cookie: guest.cookie } });
        assert.equal((await session.json()).id, guest.id);
        const conflict = await fetch(`${url}/api/auth/guest`, {
            method: 'POST', headers: { Cookie: guest.cookie }
        });
        assert.equal(conflict.status, 409);
        const loginConflict = await fetch(`${url}/api/auth/login`, {
            method: 'POST', headers: { Cookie: guest.cookie, 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: 'account@example.test', password: 'password' })
        });
        assert.equal(loginConflict.status, 409);
        const [owner, other] = await connectGuest(subtest, guest, 2);
        const additional = await connectGuest(subtest, guest, 2);
        const overLimit = connect(url, {
            extraHeaders: { Cookie: guest.cookie }, forceNew: true, reconnection: false
        });
        subtest.after(() => overLimit.disconnect());
        assert.equal((await nextEvent(overLimit, 'connect_error'))[0].message, 'Guest connection limit reached');
        additional.forEach((socket) => socket.disconnect());
        await startGame(owner, 'singleplayer');
        const unexpectedRestart = subtest.mock.fn();
        owner.on('restartGame', unexpectedRestart);
        const waitingBarrier = nextEvent(owner, 'message', (message) => message.text === 'waiting barrier');
        owner.emit('restartSinglePlayer');
        owner.emit('message', 'waiting barrier');
        await waitingBarrier;
        assert.equal(unexpectedRestart.mock.callCount(), 0);
        owner.off('restartGame', unexpectedRestart);
        await startMatch(owner);
        const savesBeforeRestart = Game.prototype.save.mock.callCount();
        const restarted = nextEvent(owner, 'restartGame');
        owner.emit('restartSinglePlayer');
        await restarted;
        assert.equal(Game.prototype.save.mock.callCount(), savesBeforeRestart);
        await startMatch(owner);
        const chatLimit = nextEvent(owner, 'alert', (message) => message.includes('Too many messages'));
        for (let i = 0; i < 11; i++) owner.emit('message', 'hello');
        await chatLimit;
        await finishSinglePlayer(owner, other);
        const restored = nextEvent(other, 'restoreFinishedGame');
        other.emit('reconnectGame');
        assert.match((await restored)[0].resultMessage, /won/);
        const home = nextEvent(other, 'home');
        other.emit('home');
        await home;

        const response = await fetch(`${url}/api/auth/logout`, {
            method: 'POST',
            headers: { Cookie: guest.cookie, 'Content-Type': 'application/json' },
            body: JSON.stringify({ socketId: other.id })
        });
        assert.equal(response.status, 200);
        const revoked = await fetch(`${url}/api/auth/session`, { headers: { Cookie: guest.cookie } });
        assert.equal(revoked.status, 401);
        const rejected = connect(url, {
            extraHeaders: { Cookie: guest.cookie }, forceNew: true, reconnection: false
        });
        subtest.after(() => rejected.disconnect());
        assert.match((await nextEvent(rejected, 'connect_error'))[0].message, /Invalid token/);
    });

    await t.test('guest players can complete and restore a multiplayer game', async (subtest) => {
        const first = await makeGuest();
        const second = await makeGuest();
        const [initial, winner, observer] = await connectGuest(subtest, first, 3);
        const [loser] = await connectGuest(subtest, second);
        await startGame(initial, 'multiplayer');
        await startGame(loser, 'multiplayer');
        await placeFleet(initial);
        await placeFleet(loser);
        const available = nextEvent(winner, 'reconnectAvailable', (event) => !event.activeElsewhere);
        initial.io.engine.close();
        await available;
        const waiting = nextEvent(winner, 'restoreWaitingRoom');
        winner.emit('reconnectGame');
        assert.equal((await waiting)[0].player.id, first.id);
        const started = nextEvent(winner, 'start');
        winner.emit('start');
        await started;
        const finished = nextEvent(observer, 'reconnectAvailable', (event) => event.finished);
        for (const position of Object.values(fleet).flat()) winner.emit('attack', position);
        await finished;
        const restored = nextEvent(observer, 'restoreFinishedGame');
        observer.emit('reconnectGame');
        assert.match((await restored)[0].resultMessage, /won/);
        for (const socket of [observer, loser]) {
            const home = nextEvent(socket, 'home');
            socket.emit('home');
            await home;
        }
    });

    await t.test('an account can play a guest and record the result', async (subtest) => {
        const account = makeUser();
        const guest = await makeGuest();
        const limited = await fetch(`${url}/api/auth/guest`, { method: 'POST' });
        assert.equal(limited.status, 429);
        const [accountSocket] = await connectTabs(subtest, account);
        const [guestSocket] = await connectGuest(subtest, guest);
        let saved;
        saveGame = async (game) => { saved = game; return game; };
        try {
            await startGame(guestSocket, 'multiplayer');
            await startGame(accountSocket, 'multiplayer');
            await placeFleet(guestSocket);
            await placeFleet(accountSocket);
            const started = nextEvent(guestSocket, 'start');
            guestSocket.emit('start');
            await started;
            const quit = nextEvent(guestSocket, 'oquit');
            const accountHome = nextEvent(accountSocket, 'home');
            accountSocket.emit('home');
            await Promise.all([quit, accountHome]);
            assert.equal(saved.winner.isGuest, true);
            assert.equal(saved.winner.user, null);
            assert.equal(String(saved.loser.user), account._id);
            const guestHome = nextEvent(guestSocket, 'home');
            guestSocket.emit('home');
            await guestHome;
            const eventLimit = nextEvent(guestSocket, 'alert', (message) => message.includes('Too many requests'));
            const disconnected = nextEvent(guestSocket, 'disconnect');
            for (let i = 0; i < 201; i++) guestSocket.emit('heartbeat');
            await Promise.all([eventLimit, disconnected]);
        } finally {
            saveGame = async (game) => game;
        }
    });

    await t.test('rejects socket connections without a valid token cookie', async (subtest) => {
        for (const [cookieHeader, expectedError] of [
            [undefined, 'Authentication error: No cookies'],
            ['theme=dark', 'Authentication error: Token cookie missing'],
            ['theme=dark; token=invalid', 'Authentication error: Invalid token']
        ]) {
            const socket = connect(url, {
                extraHeaders: cookieHeader ? { Cookie: cookieHeader } : {},
                forceNew: true,
                reconnection: false
            });
            subtest.after(() => socket.disconnect());
            const [error] = await nextEvent(socket, 'connect_error');
            assert.equal(error.message, expectedError);
        }
    });

    await t.test('logout notifies other tabs and updates the online user count', async (subtest) => {
        const user = makeUser();
        const [current, other] = await connectTabs(subtest, user, 2);
        const otherLogout = nextEvent(other, 'logout');
        const currentCount = nextEvent(current, 'userCountUpdate', (count) => count === 0);
        const currentLogout = subtest.mock.fn();
        current.on('logout', currentLogout);
        const token = jwt.sign({ userId: user._id, userName: user.userName }, process.env.JWT_SECRET);
        const response = await fetch(`${url}/api/auth/logout`, {
            method: 'POST',
            headers: { Cookie: `token=${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ socketId: current.id })
        });
        assert.equal(response.status, 200);
        await Promise.all([otherLogout, currentCount]);
        assert.equal(currentLogout.mock.callCount(), 0);
        assert.equal(user.isLoggedIn, false);
    });

    await t.test('does not log ship locations when ships are placed', async (subtest) => {
        const user = makeUser();
        const [socket] = await connectTabs(subtest, user);
        await startGame(socket, 'singleplayer');
        const log = subtest.mock.method(console, 'log', () => {});

        const selected = nextEvent(socket, 'selectShip');
        socket.emit('selectShip', 'destroyer');
        await selected;
        const placed = nextEvent(socket, 'shipPlacement');
        socket.emit('shipPlacement', 0);
        assert.deepEqual((await placed)[0], [0, 1]);
        const random = nextEvent(socket, 'randomresult');
        socket.emit('random');
        await random;
        assert.equal(log.mock.callCount(), 0);

        const home = nextEvent(socket, 'home');
        socket.emit('home');
        await home;
    });

    await t.test('rejects room events before joining and invalid ship names', async (subtest) => {
        const user = makeUser();
        const [socket] = await connectTabs(subtest, user);
        for (const event of ['message', 'ostart']) {
            const alert = nextEvent(socket, 'alert');
            socket.emit(event, 'hello');
            assert.match((await alert)[0], /Join a game/);
        }

        await startGame(socket, 'singleplayer');
        for (const event of ['selectShip', 'shipReplacement']) {
            for (const name of ['unknown', '__proto__', null]) {
                const alert = nextEvent(socket, 'alert');
                socket.emit(event, name, 0);
                assert.equal((await alert)[0], 'Invalid ship name.');
            }
        }
        const selected = nextEvent(socket, 'selectShip');
        socket.emit('selectShip', 'destroyer');
        assert.equal((await selected)[0], 'destroyer');
        const home = nextEvent(socket, 'home');
        socket.emit('home');
        await home;
    });

    await t.test('logs failed heartbeats and continues processing later requests', async (subtest) => {
        const user = makeUser();
        const [socket] = await connectTabs(subtest, user);
        const failure = new Error('test heartbeat failure');
        const log = subtest.mock.method(console, 'error', () => {});
        const callsBefore = User.updateOne.mock.callCount();
        User.updateOne.mock.mockImplementationOnce(async () => { throw failure; });

        socket.emit('heartbeat');
        await startGame(socket, 'singleplayer');

        assert.equal(log.mock.callCount(), 1);
        assert.equal(log.mock.calls[0].arguments[1], failure);
        socket.emit('heartbeat');
        const home = nextEvent(socket, 'home');
        socket.emit('home');
        await home;
        const heartbeatCalls = User.updateOne.mock.calls.slice(callsBefore);
        assert.equal(heartbeatCalls.length, 2);
        assert.deepEqual(heartbeatCalls[1].arguments[0], { _id: user._id });
        assert.ok(heartbeatCalls[1].arguments[1].$set.lastSeen instanceof Date);
    });

    await t.test('restores login without a game and rejects a reconnect request', async (subtest) => {
        const user = makeUser();
        const [socket] = await connectTabs(subtest, user);
        const login = nextEvent(socket, 'restoreLogin');
        socket.emit('restoreLogin');
        const [userId, userName, , , message] = await login;
        assert.equal(userId, user._id);
        assert.equal(userName, user.userName);
        assert.equal(message, 'Select Your Mode');
        const unavailable = nextEvent(socket, 'reconnectUnavailable');
        socket.emit('reconnectGame');
        assert.equal((await unavailable)[0], 'This game is no longer available to reconnect.');
    });

    await t.test('reports login restore database failures and allows retry', async (subtest) => {
        const user = makeUser();
        const [socket] = await connectTabs(subtest, user);
        const failure = new Error('test login restore failure');
        const log = subtest.mock.method(console, 'error', () => {});
        User.findById.mock.mockImplementationOnce(async () => { throw failure; });

        const failed = nextEvent(socket, 'restoreLoginError');
        socket.emit('restoreLogin');
        assert.match((await failed)[0], /Could not restore your account status/);
        assert.equal(log.mock.calls[0].arguments[1], failure);

        const restored = nextEvent(socket, 'restoreLogin');
        socket.emit('restoreLogin');
        assert.equal((await restored)[0], user._id);
    });

    await t.test('reports reconnect database failures and allows retry', async (subtest) => {
        const user = makeUser();
        const [socket] = await connectTabs(subtest, user);
        await startGame(socket, 'singleplayer');
        const failure = new Error('test reconnect failure');
        const log = subtest.mock.method(console, 'error', () => {});
        User.findById.mock.mockImplementationOnce(async () => { throw failure; });

        const failed = nextEvent(socket, 'reconnectError');
        socket.emit('reconnectGame');
        assert.match((await failed)[0], /Could not reconnect to your game/);
        assert.equal(log.mock.calls[0].arguments[1], failure);

        const restored = nextEvent(socket, 'restoreWaitingRoom');
        socket.emit('reconnectGame');
        assert.equal((await restored)[0].player.id, user._id);
    });

    await t.test('restores login with a disconnected game without claiming it', async (subtest) => {
        const user = makeUser();
        const [owner, otherTab, thirdTab] = await connectTabs(subtest, user, 3);
        await startGame(owner, 'singleplayer');
        const disconnected = nextEvent(otherTab, 'reconnectAvailable');
        owner.io.engine.close();
        await disconnected;

        const login = nextEvent(otherTab, 'restoreLogin');
        const available = nextEvent(otherTab, 'reconnectAvailable');
        otherTab.emit('restoreLogin');
        assert.equal((await login)[0], user._id);
        assert.deepEqual((await available)[0], {
            activeElsewhere: false,
            roomCode: user.currGameRoom,
            finished: false
        });

        const takenOver = subtest.mock.fn();
        otherTab.on('gameTakenOver', takenOver);
        const claimed = nextEvent(otherTab, 'reconnectClaimed');
        const restored = nextEvent(thirdTab, 'restoreWaitingRoom');
        thirdTab.emit('reconnectGame');
        assert.equal((await restored)[0].player.id, user._id);
        await claimed;
        assert.equal(takenOver.mock.callCount(), 0);
        const home = nextEvent(thirdTab, 'home');
        thirdTab.emit('home');
        await home;
    });

    await t.test('preserves placement validation and ship orientation across tab takeover', async (subtest) => {
        const user = makeUser();
        const [owner, otherTab] = await connectTabs(subtest, user, 2);
        await startGame(owner, 'singleplayer');

        const selected = nextEvent(owner, 'selectShip');
        owner.emit('selectShip', 'carrier');
        assert.equal((await selected)[0], 'carrier');
        const outOfBounds = nextEvent(owner, 'shipPlacementRejected');
        owner.emit('shipPlacement', 8);
        assert.equal((await outOfBounds)[0], 'This ship cannot be placed here.');
        const flipped = nextEvent(owner, 'flip');
        owner.emit('flip');
        assert.equal((await flipped)[0], true);
        const carrier = nextEvent(owner, 'shipPlacement');
        owner.emit('shipPlacement', 0);
        assert.deepEqual((await carrier).slice(0, 2), [[0, 10, 20, 30, 40], 'carrier']);

        const selectDestroyer = nextEvent(owner, 'selectShip');
        owner.emit('selectShip', 'destroyer');
        await selectDestroyer;
        const overlap = nextEvent(owner, 'shipPlacementRejected');
        owner.emit('shipPlacement', 0);
        await overlap;
        const destroyer = nextEvent(owner, 'shipPlacement');
        owner.emit('shipPlacement', 1);
        assert.deepEqual((await destroyer).slice(0, 2), [[1, 11], 'destroyer']);

        const replacementFlip = nextEvent(owner, 'flip');
        const replacementSelection = nextEvent(owner, 'selectShip');
        const replacement = nextEvent(owner, 'shipReplacement');
        owner.emit('shipReplacement', 'carrier', 20);
        assert.equal((await replacementFlip)[0], true);
        assert.equal((await replacementSelection)[0], 'carrier');
        assert.deepEqual((await replacement).slice(0, 3), [[0, 10, 20, 30, 40], 'carrier', 20]);

        const restored = nextEvent(otherTab, 'restoreWaitingRoom');
        otherTab.emit('reconnectGame');
        const [waiting] = await restored;
        assert.equal(waiting.player.activeShip, 'carrier');
        assert.equal(waiting.player.isFlipped, true);
        assert.deepEqual(waiting.player.shipLoc.destroyer, [1, 11]);
        const newPlacement = nextEvent(otherTab, 'shipPlacement');
        otherTab.emit('shipPlacement', 2);
        assert.deepEqual((await newPlacement).slice(0, 2), [[2, 12, 22, 32, 42], 'carrier']);

        const home = nextEvent(otherTab, 'home');
        otherTab.emit('home');
        await home;
    });

    await t.test('validates fleet commands and random placement', async (subtest) => {
        const user = makeUser();
        const [socket] = await connectTabs(subtest, user);
        await startGame(socket, 'singleplayer');

        const invalidJson = nextEvent(socket, 'error');
        socket.emit('command', '{');
        assert.equal((await invalidJson)[0], 'Invalid JSON format');
        const invalidFleet = nextEvent(socket, 'alert');
        socket.emit('command', JSON.stringify({ destroyer: [0, 1] }));
        assert.equal((await invalidFleet)[0], 'Invalid command format');
        const placement = nextEvent(socket, 'randomresult');
        socket.emit('command', JSON.stringify(fleet));
        assert.deepEqual((await placement)[0], fleet);
        const random = nextEvent(socket, 'randomresult');
        socket.emit('random');
        assert.equal(isValidShipPlacement((await random)[0]), true);

        const home = nextEvent(socket, 'home');
        socket.emit('home');
        await home;
    });

    await t.test('ignores extra fleet fields and preserves placement after invalid commands', async (subtest) => {
        const user = makeUser();
        const [owner, otherTab] = await connectTabs(subtest, user, 2);
        await startGame(owner, 'singleplayer');

        for (const extra of [
            { extra: [99] },
            { hasOwnProperty: 'not a function' },
            { extra: [99], hasOwnProperty: 'not a function' }
        ]) {
            const placement = nextEvent(owner, 'randomresult');
            owner.emit('command', JSON.stringify({ ...fleet, ...extra }));
            assert.deepEqual((await placement)[0], fleet);
        }

        const invalid = nextEvent(owner, 'alert');
        owner.emit('command', JSON.stringify({ ...fleet, destroyer: [0, 0] }));
        assert.equal((await invalid)[0], 'Invalid command format');

        const restored = nextEvent(otherTab, 'restoreWaitingRoom');
        otherTab.emit('reconnectGame');
        const [{ player }] = await restored;
        const expectedBoard = Array(100).fill(0);
        Object.values(fleet).flat().forEach((position) => { expectedBoard[position] = 1; });
        assert.deepEqual(player.shipLoc, fleet);
        assert.deepEqual(player.board, expectedBoard);
        assert.equal(player.numPlaceShip, 5);

        const home = nextEvent(otherTab, 'home');
        otherTab.emit('home');
        await home;
    });

    await t.test('does not change ship placement after a game starts', async (subtest) => {
        const user = makeUser();
        const [owner, otherTab] = await connectTabs(subtest, user, 2);
        await startGame(owner, 'singleplayer');
        await startMatch(owner, fleet);
        const unexpectedPlacement = subtest.mock.fn();
        for (const event of ['selectShip', 'flip', 'randomresult', 'shipReplacement']) {
            owner.on(event, unexpectedPlacement);
        }
        const barrier = nextEvent(owner, 'message', (message) => message.text === 'placement barrier');
        owner.emit('selectShip', 'carrier');
        owner.emit('flip');
        owner.emit('random');
        owner.emit('shipReplacement', 'carrier', 0);
        owner.emit('command', JSON.stringify({ ...fleet, destroyer: [50, 51] }));
        owner.emit('message', 'placement barrier');
        await barrier;
        assert.equal(unexpectedPlacement.mock.callCount(), 0);

        const restored = nextEvent(otherTab, 'restoreGame');
        otherTab.emit('reconnectGame');
        const [player] = await restored;
        assert.deepEqual(player.shipLoc, fleet);
        assert.equal(player.activeShip, null);
        const home = nextEvent(otherTab, 'home');
        otherTab.emit('home');
        await home;
    });

    await t.test('validates chat and treats an admin username as a player', async (subtest) => {
        const user = makeUser();
        user.userName = 'admin';
        const [socket] = await connectTabs(subtest, user);
        await startGame(socket, 'singleplayer');

        for (const invalid of ['', '   ', null, {}, 'x'.repeat(1001)]) {
            const alert = nextEvent(socket, 'alert');
            socket.emit('message', invalid);
            assert.match((await alert)[0], /Message must be non-empty text/);
        }
        const received = nextEvent(socket, 'message');
        socket.emit('message', 'x'.repeat(1000));
        const [message] = await received;
        assert.equal(message.type, 'player');
        assert.equal(message.sender, 'admin');
        assert.equal(message.text, 'x'.repeat(1000));
        assert.equal(message.category, undefined);
        const home = nextEvent(socket, 'home');
        socket.emit('home');
        await home;
    });

    await t.test('room codes use only allowed characters', async (subtest) => {
        const user = makeUser();
        const [socket] = await connectTabs(subtest, user);
        const random = mock.method(Math, 'random', () => 9 / 33);
        try {
            await startGame(socket, 'singleplayer');
        } finally {
            random.mock.restore();
        }
        assert.match(user.currGameRoom, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
        const home = nextEvent(socket, 'home');
        socket.emit('home');
        await home;
    });

    await t.test('creating a room retries a code collision without replacing the existing room', async (subtest) => {
        const firstUser = makeUser();
        const secondUser = makeUser();
        const [first] = await connectTabs(subtest, firstUser);
        const [second] = await connectTabs(subtest, secondUser);
        const values = [...Array(12).fill(0), ...Array(6).fill(0.1)];
        const random = subtest.mock.method(Math, 'random', () => {
            assert.ok(values.length > 0, 'unexpected random call during room creation');
            return values.shift();
        });
        try {
            await startGame(first, 'singleplayer');
            await startGame(second, 'singleplayer');
        } finally {
            random.mock.restore();
        }
        assert.equal(values.length, 0);
        assert.notEqual(firstUser.currGameRoom, secondUser.currGameRoom);
        for (const socket of [first, second]) {
            const home = nextEvent(socket, 'home');
            socket.emit('home');
            await home;
        }
        assert.equal(firstUser.currGameRoom, null);
        assert.equal(secondUser.currGameRoom, null);
    });

    await t.test('validates game requests and serializes simultaneous requests across tabs', async (subtest) => {
        const user = makeUser();
        const [first, second] = await connectTabs(subtest, user, 2);
        const invalid = nextEvent(first, 'startGameError');
        first.emit('requestGameStart', 'invalid');
        assert.equal((await invalid)[0], 'Please choose a valid game mode.');
        const stale = nextEvent(first, 'startGameError');
        first.emit('abandonGameAndStart', { mode: 'singleplayer', roomCode: 'STALE' });
        assert.equal((await stale)[0], 'Your previous game has already changed. Please try again.');

        let releaseSave;
        let saveStarted;
        const saving = new Promise((resolve) => { saveStarted = resolve; });
        const saveGate = new Promise((resolve) => { releaseSave = resolve; });
        user.save = async function () {
            saveStarted();
            await saveGate;
            return this;
        };
        try {
            const started = nextEvent(first, 'singleplayer');
            first.emit('requestGameStart', 'singleplayer');
            await saving;
            const busy = nextEvent(second, 'startGameError');
            second.emit('requestGameStart', 'multiplayer');
            assert.equal((await busy)[0], 'A game request is already being processed. Please wait.');
            releaseSave();
            await started;
            const confirmation = nextEvent(second, 'gameStartConfirmationRequired');
            second.emit('requestGameStart', 'multiplayer');
            const [details] = await confirmation;
            assert.equal(details.roomCode, user.currGameRoom);
            assert.equal(details.activeElsewhere, true);
            assert.equal(details.inProgress, false);
            const home = nextEvent(first, 'home');
            first.emit('home');
            await home;
        } finally {
            releaseSave();
        }
    });

    await t.test('releases the game-request lock after a database error', async (subtest) => {
        const user = makeUser();
        const [socket] = await connectTabs(subtest, user);
        user.currGameRoom = 'MISSING';
        user.save = async () => { throw new Error('test save failure'); };
        subtest.mock.method(console, 'error', () => {});

        const failed = nextEvent(socket, 'startGameError');
        socket.emit('requestGameStart', 'singleplayer');
        assert.equal((await failed)[0], 'The game could not be started. Please try again.');
        user.save = async function () { return this; };
        await startGame(socket, 'singleplayer');
        const home = nextEvent(socket, 'home');
        socket.emit('home');
        await home;
    });

    await t.test('starts multiplayer only when both fleets are ready', async (subtest) => {
        const firstUser = makeUser();
        const secondUser = makeUser();
        const [first] = await connectTabs(subtest, firstUser);
        const [second] = await connectTabs(subtest, secondUser);
        await startGame(first, 'multiplayer');
        const missingShips = nextEvent(first, 'not enough ship');
        first.emit('start');
        assert.match((await missingShips)[0], /place all your ship/i);
        await placeFleet(first);
        const waiting = nextEvent(first, 'info');
        first.emit('start');
        assert.equal((await waiting)[0], 'Waiting for a player to join');

        await startGame(second, 'multiplayer');
        const notReady = nextEvent(first, 'info');
        first.emit('start');
        assert.equal((await notReady)[0], 'Your opponent is not ready yet, please wait');
        await placeFleet(second);
        const started = nextEvent(first, 'start');
        const firstTurn = nextEvent(first, 'turn');
        const opponentStart = nextEvent(second, 'ostart');
        first.emit('start');
        await Promise.all([started, firstTurn, opponentStart]);
        const shipMessage = nextEvent(second, 'message', (message) => message.type === 'system' &&
            message.text.includes('Your ship locations are shown below'));
        second.emit('ostart');
        assert.ok((await shipMessage)[0].text.includes(JSON.stringify(fleet)));

        const unexpectedRestart = subtest.mock.fn();
        first.on('restartGame', unexpectedRestart);
        const barrier = nextEvent(first, 'message', (message) => message.text === 'restart barrier');
        first.emit('restartSinglePlayer');
        first.emit('message', 'restart barrier');
        await barrier;
        assert.equal(unexpectedRestart.mock.callCount(), 0);
        const hit = nextEvent(first, 'hit');
        first.emit('attack', 0);
        assert.deepEqual((await hit).slice(0, 2), [0, 1]);

        for (const socket of [first, second]) {
            const home = nextEvent(socket, 'home');
            socket.emit('home');
            await home;
        }
    });

    await t.test('rejects win claims when the game is waiting or the opponent is connected', async (subtest) => {
        const [first] = await connectTabs(subtest, makeUser());
        const [second] = await connectTabs(subtest, makeUser());
        await startGame(first, 'multiplayer');
        const noOpponentClaim = nextEvent(first, 'claimWinUnavailable');
        first.emit('claimWin');
        assert.equal((await noOpponentClaim)[0], 'gameStateChanged');
        await startGame(second, 'multiplayer');

        const waitingClaim = nextEvent(first, 'claimWinUnavailable');
        first.emit('claimWin');
        assert.equal((await waitingClaim)[0], 'opponentConnected');

        await placeFleet(first);
        await placeFleet(second);
        const started = nextEvent(first, 'start');
        first.emit('start');
        await started;
        const connectedClaim = nextEvent(first, 'claimWinUnavailable');
        first.emit('claimWin');
        assert.equal((await connectedClaim)[0], 'opponentConnected');

        const hit = nextEvent(first, 'hit');
        first.emit('attack', 0);
        assert.deepEqual((await hit).slice(0, 2), [0, 1]);
        for (const socket of [first, second]) {
            const home = nextEvent(socket, 'home');
            socket.emit('home');
            await home;
        }
    });

    await t.test('records a win claim after an opponent disconnects', async (subtest) => {
        const winner = makeUser();
        const loser = makeUser();
        const [winnerTab] = await connectTabs(subtest, winner);
        const [loserTab, loserOtherTab] = await connectTabs(subtest, loser, 2);
        await startGame(winnerTab, 'multiplayer');
        await startGame(loserTab, 'multiplayer');
        await placeFleet(winnerTab);
        await placeFleet(loserTab);
        const started = nextEvent(winnerTab, 'start');
        winnerTab.emit('start');
        await started;

        let savedGame;
        saveGame = async (game) => { savedGame = game; return game; };
        try {
            const disconnected = nextEvent(winnerTab, 'opponentDisconnected');
            loserTab.io.engine.close();
            await disconnected;
            const home = nextEvent(winnerTab, 'home');
            winnerTab.emit('claimWin');
            await home;
            assert.equal(String(savedGame.winner.user), winner._id);
            assert.equal(String(savedGame.loser.user), loser._id);
            assert.equal(savedGame.isCompleted, false);

            const restored = nextEvent(loserOtherTab, 'restoreFinishedGame');
            loserOtherTab.emit('reconnectGame');
            assert.match((await restored)[0].resultMessage, /lost/);
            const loserHome = nextEvent(loserOtherTab, 'home');
            loserOtherTab.emit('home');
            await loserHome;
        } finally {
            saveGame = async (game) => game;
        }
    });

    await t.test('validates attacks and enforces multiplayer turns while retaining turns on hits', async (subtest) => {
        const firstUser = makeUser();
        const secondUser = makeUser();
        const [first] = await connectTabs(subtest, firstUser);
        const [second] = await connectTabs(subtest, secondUser);
        await startGame(first, 'multiplayer');
        await startGame(second, 'multiplayer');
        await placeFleet(first);
        await placeFleet(second);
        const started = nextEvent(first, 'start');
        const opponentStarted = nextEvent(second, 'info');
        first.emit('start');
        await started;
        await opponentStarted;

        const outOfTurn = nextEvent(second, 'info');
        second.emit('attack', 99);
        assert.equal((await outOfTurn)[0], 'Please wait for your turn.');
        for (const pos of ['0', -1, 100, 1.5, null, {}, [0]]) {
            const alert = nextEvent(first, 'alert');
            first.emit('attack', pos);
            assert.equal((await alert)[0], 'Invalid attack position.');
        }
        const firstHit = nextEvent(first, 'hit');
        first.emit('attack', 0);
        assert.deepEqual((await firstHit).slice(0, 2), [0, 1]);
        const repeatedHit = nextEvent(first, 'alert');
        first.emit('attack', 0);
        assert.equal((await repeatedHit)[0], 'This location is not available to attack');
        const secondHit = nextEvent(first, 'hit');
        const destroyed = nextEvent(first, 'destroy');
        const hitMessage = nextEvent(first, 'message', (message) => message.text === 'hit at row 1 column 2.');
        const opponentHitMessage = nextEvent(second, 'message', (message) => message.text === 'hit at row 1 column 2.');
        const sunkMessage = nextEvent(first, 'message', (message) => message.text === 'sunk the destroyer ship.');
        first.emit('attack', 1);
        assert.deepEqual((await secondHit).slice(0, 2), [1, 2]);
        assert.equal((await destroyed)[0][0], 'destroyer');
        assert.equal((await hitMessage)[0].sender, 'Player');
        assert.equal((await hitMessage)[0].category, 'combat');
        assert.equal((await hitMessage)[0].isComputer, false);
        assert.deepEqual((await opponentHitMessage)[0], (await hitMessage)[0]);
        assert.equal((await sunkMessage)[0].category, 'combat');
        assert.equal((await sunkMessage)[0].isComputer, false);
        const miss = nextEvent(first, 'miss');
        const missMessage = nextEvent(first, 'message', (message) => message.text === 'missed at row 10 column 10.');
        first.emit('attack', 99);
        assert.deepEqual((await miss).slice(0, 2), [99, 1]);
        assert.equal((await missMessage)[0].category, 'combat');
        assert.equal((await missMessage)[0].isComputer, false);
        const rejected = nextEvent(first, 'info');
        first.emit('attack', 98);
        assert.equal((await rejected)[0], 'Please wait for your turn.');
        const opponentMiss = nextEvent(second, 'miss');
        second.emit('attack', 99);
        assert.deepEqual((await opponentMiss).slice(0, 2), [99, 1]);
        for (const pos of [0, 99]) {
            const unavailable = nextEvent(first, 'alert');
            first.emit('attack', pos);
            assert.equal((await unavailable)[0], 'This location is not available to attack');
        }
        const nextMiss = nextEvent(first, 'miss');
        first.emit('attack', 98);
        assert.deepEqual((await nextMiss).slice(0, 2), [98, 2]);

        const home = nextEvent(first, 'home');
        first.emit('home');
        await home;
        const secondHome = nextEvent(second, 'home');
        second.emit('home');
        await secondHome;
    });

    await t.test('AI turns cannot overlap and targeting state is isolated between games', async (subtest) => {
        const firstUser = makeUser();
        const secondUser = makeUser();
        const [first] = await connectTabs(subtest, firstUser);
        const [second] = await connectTabs(subtest, secondUser);
        const targetFleet = {
            carrier: [34, 44, 54, 64, 74],
            battleship: [0, 1, 2, 3],
            cruiser: [10, 11, 12],
            submarine: [20, 21, 22],
            destroyer: [90, 91]
        };
        await startGame(first, 'singleplayer');
        await startGame(second, 'singleplayer');
        await startMatch(first, targetFleet);
        await startMatch(second, targetFleet);

        const random = mock.method(Math, 'random', () => 0);
        try {
            const thinking = nextEvent(first, 'info');
            const firstHit = nextEvent(first, 'ohit');
            first.emit('attack', 99);
            assert.equal((await thinking)[0], 'The AI is thinking ...');
            const rejected = nextEvent(first, 'info');
            first.emit('attack', 98);
            assert.equal((await rejected)[0], 'Please wait for your turn.');
            assert.equal((await firstHit)[0], 44);

            const secondFirstHit = nextEvent(second, 'ohit');
            const firstSecondHit = nextEvent(first, 'ohit');
            const firstMiss = nextEvent(first, 'omiss');
            const firstTurn = nextEvent(first, 'turn');
            second.emit('attack', 99);
            assert.equal((await firstSecondHit)[0], 34);
            assert.equal((await secondFirstHit)[0], 44);
            assert.equal((await firstMiss)[0], 24);
            await firstTurn;

            const nextHit = nextEvent(first, 'ohit');
            first.emit('attack', 98);
            assert.equal((await nextHit)[0], 54);
        } finally {
            random.mock.restore();
            for (const socket of [first, second]) {
                const home = nextEvent(socket, 'home');
                socket.emit('home');
                await home;
            }
        }
    });

    await t.test('AI continues targeting a damaged ship and reports when it sinks', async (subtest) => {
        const user = makeUser();
        user.userName = 'AI';
        const [owner, otherTab] = await connectTabs(subtest, user, 2);
        let activeSocket = owner;
        const playerFleet = {
            carrier: [34, 44, 54, 64, 74],
            battleship: [0, 1, 2, 3],
            cruiser: [10, 11, 12],
            submarine: [20, 21, 22],
            destroyer: [90, 91]
        };
        await startGame(owner, 'singleplayer');
        await startMatch(owner, playerFleet);
        const random = mock.method(Math, 'random', () => 0);
        try {
            const playerHit = nextEvent(owner, 'hit');
            owner.emit('attack', 0);
            await playerHit;
            const firstTurn = nextEvent(owner, 'turn');
            owner.emit('attack', 99);
            await firstTurn;

            const restored = nextEvent(otherTab, 'restoreGame');
            const takenOver = nextEvent(owner, 'gameTakenOver');
            otherTab.emit('reconnectGame');
            const [, , messages] = await restored;
            activeSocket = otherTab;
            await takenOver;
            const combatMessages = messages.filter((message) => message.category === 'combat');
            assert.ok(combatMessages.some((message) => message.sender === 'AI' && message.isComputer === false));
            for (const prefix of ['hit at', 'missed at']) {
                assert.ok(combatMessages.some((message) =>
                    message.sender === 'AI' && message.isComputer === true && message.text.startsWith(prefix)
                ));
            }

            const sunk = nextEvent(otherTab, 'message', (message) => message.text === 'sunk the carrier ship.');
            otherTab.emit('attack', 98);
            const [message] = await sunk;
            assert.equal(message.sender, 'AI');
            assert.equal(message.category, 'combat');
            assert.equal(message.isComputer, true);
        } finally {
            random.mock.restore();
            const home = nextEvent(activeSocket, 'home');
            activeSocket.emit('home');
            await home;
        }
    });

    await t.test('restores a multiplayer board and turn after taking over from another tab', async (subtest) => {
        const user = makeUser();
        const [owner, otherTab] = await connectTabs(subtest, user, 2);
        const [opponent] = await connectTabs(subtest, makeUser());
        await startGame(owner, 'multiplayer');
        await startGame(opponent, 'multiplayer');
        await placeFleet(owner);
        await placeFleet(opponent);
        const started = nextEvent(owner, 'start');
        owner.emit('start');
        await started;

        const destroyed = nextEvent(owner, 'destroy');
        owner.emit('attack', 0);
        owner.emit('attack', 1);
        assert.equal((await destroyed)[0][0], 'destroyer');
        const miss = nextEvent(owner, 'miss');
        owner.emit('attack', 99);
        await miss;
        const turn = nextEvent(owner, 'turn');
        opponent.emit('attack', 99);
        await turn;

        const login = nextEvent(otherTab, 'restoreLogin');
        const available = nextEvent(otherTab, 'reconnectAvailable');
        otherTab.emit('restoreLogin');
        assert.equal((await login)[0], user._id);
        assert.deepEqual((await available)[0], {
            activeElsewhere: true,
            roomCode: user.currGameRoom,
            finished: false
        });

        const takenOver = nextEvent(owner, 'gameTakenOver');
        const restored = nextEvent(otherTab, 'restoreGame');
        otherTab.emit('reconnectGame');
        const [player, isSinglePlayer, messages, opponentHits, opponentMisses, misses, destroyedShips, isTurn] = await restored;
        await takenOver;
        assert.equal(isSinglePlayer, false);
        assert.equal(player.numHits, 2);
        assert.deepEqual(player.allHitLocations, [0, 1]);
        assert.equal(opponentHits, 0);
        assert.equal(opponentMisses, 1);
        assert.deepEqual(misses, [99]);
        assert.deepEqual(destroyedShips, { destroyer: [0, 1] });
        assert.equal(isTurn, true);
        assert.ok(!messages.some((message) => message.text === 'Player Player reconnected'));
        for (const text of ['hit at row 1 column 1.', 'sunk the destroyer ship.', 'missed at row 10 column 10.']) {
            assert.equal(messages.find((message) => message.text === text).category, 'combat');
        }
        const nextHit = nextEvent(otherTab, 'hit');
        otherTab.emit('attack', 10);
        assert.deepEqual((await nextHit).slice(0, 2), [10, 3]);

        for (const socket of [otherTab, opponent]) {
            const home = nextEvent(socket, 'home');
            socket.emit('home');
            await home;
        }
    });

    await t.test('delivers an AI turn to the socket that takes over during a move', async (subtest) => {
        const user = makeUser();
        const [owner, otherTab] = await connectTabs(subtest, user, 2);
        const playerFleet = {
            carrier: [0, 1, 2, 3, 4],
            battleship: [10, 11, 12, 13],
            cruiser: [20, 21, 22],
            submarine: [30, 31, 32],
            destroyer: [40, 41]
        };
        await startGame(owner, 'singleplayer');
        await startMatch(owner, playerFleet);
        const random = mock.method(Math, 'random', () => 0);
        try {
            const miss = nextEvent(owner, 'miss');
            owner.emit('attack', 99);
            await miss;
            const restored = nextEvent(otherTab, 'restoreGame');
            const turn = nextEvent(otherTab, 'turn');
            otherTab.emit('reconnectGame');
            await restored;
            await turn;
            const nextMiss = nextEvent(otherTab, 'miss');
            otherTab.emit('attack', 98);
            assert.deepEqual((await nextMiss).slice(0, 2), [98, 2]);
        } finally {
            random.mock.restore();
            const home = nextEvent(otherTab, 'home');
            otherTab.emit('home');
            await home;
        }
    });

    await t.test('rejects attacks while a winning result is being saved', async (subtest) => {
        const user = makeUser();
        const [owner] = await connectTabs(subtest, user);
        await startGame(owner, 'singleplayer');
        await startMatch(owner);
        let releaseSave;
        let saveStarted;
        const saving = new Promise((resolve) => { saveStarted = resolve; });
        const release = new Promise((resolve) => { releaseSave = resolve; });
        saveGame = async (game) => {
            saveStarted();
            await release;
            return game;
        };
        try {
            for (const pos of [0, 1, 2, 3, 4, 10, 11, 12, 13, 20, 21, 22, 30, 31, 32, 40, 41]) {
                owner.emit('attack', pos);
            }
            await saving;
            let extraMiss = false;
            owner.on('miss', () => { extraMiss = true; });
            const barrier = nextEvent(owner, 'message', (message) => message.sender === 'Player' && message.text === 'after winning');
            owner.emit('attack', 99);
            owner.emit('message', 'after winning');
            await barrier;
            assert.equal(extraMiss, false);
            const restartBlocked = nextEvent(owner, 'info', (message) => message.includes('result is being saved'));
            owner.emit('restartSinglePlayer');
            await restartBlocked;
            const win = nextEvent(owner, 'win');
            releaseSave();
            await win;
        } finally {
            releaseSave();
            saveGame = async (game) => game;
            const home = nextEvent(owner, 'home');
            owner.emit('home');
            await home;
        }
    });

    await t.test('reports a failure to save a winning attack', async (subtest) => {
        const user = makeUser();
        const [owner] = await connectTabs(subtest, user);
        await startGame(owner, 'singleplayer');
        await startMatch(owner);
        saveGame = async () => { throw new Error('test game save failure'); };
        subtest.mock.method(console, 'error', () => {});
        try {
            const failure = nextEvent(owner, 'alert');
            for (const pos of [0, 1, 2, 3, 4, 10, 11, 12, 13, 20, 21, 22, 30, 31, 32, 40, 41]) {
                owner.emit('attack', pos);
            }
            assert.equal((await failure)[0], 'The attack could not be completed.');
        } finally {
            saveGame = async (game) => game;
            const home = nextEvent(owner, 'home');
            owner.emit('home');
            await home;
        }
    });

    await t.test('retries a failed game-history update without saving another game', async (subtest) => {
        const user = makeUser();
        const [owner] = await connectTabs(subtest, user);
        await startGame(owner, 'singleplayer');
        await startMatch(owner);
        let saves = 0;
        let updates = 0;
        saveGame = async (game) => {
            saves++;
            return game;
        };
        updateGameHistory = async (id) => {
            updates++;
            if (updates === 1) throw new Error('test history update failure');
            return users.get(String(id));
        };
        subtest.mock.method(console, 'error', () => {});
        try {
            const failed = nextEvent(owner, 'homeError');
            owner.emit('home');
            assert.equal((await failed)[0], 'Could not return Home. Please try again.');
            const home = nextEvent(owner, 'home');
            owner.emit('home');
            await home;
            assert.equal(saves, 1);
            assert.equal(updates, 2);
        } finally {
            saveGame = async (game) => game;
            updateGameHistory = async (id) => users.get(String(id));
        }
    });

    for (const mode of ['singleplayer', 'multiplayer']) {
        await t.test(`starting ${mode} notifies the other tabs`, async (subtest) => {
            const user = makeUser();
            const userId = user._id;
            const sockets = await connectTabs(subtest, user, 3);
            const [tabA, tabB, tabC] = sockets;

            const firstClaim = nextEvent(tabC, 'reconnectClaimed');
            const firstGame = nextEvent(tabA, 'singleplayer');
            tabA.emit('requestGameStart', 'singleplayer');
            await firstGame;
            const [firstRoom] = await firstClaim;
            assert.equal(firstRoom.roomCode, user.currGameRoom);

            const placement = nextEvent(tabA, 'randomresult');
            tabA.emit('random');
            await placement;
            const started = nextEvent(tabA, 'start');
            tabA.emit('start');
            await started;

            const confirmation = nextEvent(tabB, 'gameStartConfirmationRequired');
            tabB.emit('requestGameStart', mode);
            const [details] = await confirmation;
            assert.equal(details.roomCode, firstRoom.roomCode);

            const newClaim = nextEvent(tabC, 'reconnectClaimed');
            const newGame = nextEvent(tabB, mode);
            let ownerNotified = false;
            tabB.on('reconnectClaimed', () => { ownerNotified = true; });
            tabB.emit('abandonGameAndStart', { mode, roomCode: details.roomCode });
            const [newRoom] = await newClaim;
            await newGame;
            assert.equal(newRoom.roomCode, user.currGameRoom);
            assert.equal(newRoom.finished, false);
            assert.equal(ownerNotified, false);

            const restored = nextEvent(tabC, 'restoreWaitingRoom');
            tabC.emit('reconnectGame');
            const [restoredRoom] = await restored;
            assert.equal(restoredRoom.isSinglePlayer, mode === 'singleplayer');
            assert.equal(restoredRoom.player.id, userId);
        });
    }

    await t.test('starting a new game forfeits the existing multiplayer match', async (subtest) => {
        const quitter = makeUser();
        const winner = makeUser();
        const [quitterTab] = await connectTabs(subtest, quitter);
        const [winnerTab, winnerOtherTab] = await connectTabs(subtest, winner, 2);
        await startGame(quitterTab, 'multiplayer');
        await startGame(winnerTab, 'multiplayer');
        await placeFleet(quitterTab);
        await placeFleet(winnerTab);
        const started = nextEvent(quitterTab, 'start');
        quitterTab.emit('start');
        await started;

        const confirmation = nextEvent(quitterTab, 'gameStartConfirmationRequired');
        quitterTab.emit('requestGameStart', 'singleplayer');
        const [details] = await confirmation;
        assert.equal(details.inProgress, true);
        let savedGame;
        saveGame = async (game) => { savedGame = game; return game; };
        try {
            const quit = nextEvent(winnerTab, 'oquit');
            const finished = nextEvent(winnerOtherTab, 'reconnectAvailable');
            const newGame = nextEvent(quitterTab, 'singleplayer');
            quitterTab.emit('abandonGameAndStart', { mode: 'singleplayer', roomCode: details.roomCode });
            await Promise.all([quit, newGame]);
            assert.equal((await finished)[0].finished, true);
            assert.equal(String(savedGame.winner.user), winner._id);
            assert.equal(String(savedGame.loser.user), quitter._id);
            assert.equal(savedGame.isCompleted, false);
            assert.notEqual(quitter.currGameRoom, details.roomCode);

            const restored = nextEvent(winnerOtherTab, 'restoreFinishedGame');
            winnerOtherTab.emit('reconnectGame');
            assert.match((await restored)[0].resultMessage, /won/);
            for (const socket of [quitterTab, winnerOtherTab]) {
                const home = nextEvent(socket, 'home');
                socket.emit('home');
                await home;
            }
        } finally {
            saveGame = async (game) => game;
        }
    });

    await t.test('leaving an empty multiplayer room removes it from matchmaking and dismisses other tabs', async (subtest) => {
        const user = makeUser();
        const [owner, otherTab] = await connectTabs(subtest, user, 2);
        const claimed = nextEvent(otherTab, 'reconnectClaimed');
        await startGame(owner, 'multiplayer');
        const [oldRoom] = await claimed;

        const dismissed = nextEvent(otherTab, 'reconnectDismissed');
        const home = nextEvent(owner, 'home');
        owner.emit('home');
        assert.deepEqual((await dismissed)[0], { roomCode: oldRoom.roomCode });
        await home;

        const nextUser = makeUser();
        const [nextPlayer] = await connectTabs(subtest, nextUser);
        await startGame(nextPlayer, 'multiplayer');
        assert.notEqual(nextUser.currGameRoom, oldRoom.roomCode);

        const thirdUser = makeUser();
        const [thirdPlayer] = await connectTabs(subtest, thirdUser);
        await startGame(thirdPlayer, 'multiplayer');
        assert.equal(thirdUser.currGameRoom, nextUser.currGameRoom);
        const thirdHome = nextEvent(thirdPlayer, 'home');
        thirdPlayer.emit('home');
        await thirdHome;
        const nextHome = nextEvent(nextPlayer, 'home');
        nextPlayer.emit('home');
        await nextHome;
    });

    await t.test('removes a deliberately disconnected player from a shared waiting room', async (subtest) => {
        const user = makeUser();
        const [owner, otherTab] = await connectTabs(subtest, user, 2);
        const [opponent] = await connectTabs(subtest, makeUser());
        await startGame(owner, 'multiplayer');
        const roomCode = user.currGameRoom;
        await startGame(opponent, 'multiplayer');

        let notifySaved;
        const saved = new Promise((resolve) => { notifySaved = resolve; });
        user.save = async () => { notifySaved(); return user; };
        const dismissed = nextEvent(otherTab, 'reconnectDismissed');
        const opponentNotice = nextEvent(opponent, 'info', (message) => message.includes('has left'));
        owner.disconnect();
        assert.deepEqual((await dismissed)[0], { roomCode });
        await Promise.all([opponentNotice, saved]);
        assert.equal(user.currGameRoom, null);
        const unavailable = nextEvent(otherTab, 'reconnectUnavailable');
        otherTab.emit('reconnectGame');
        await unavailable;

        const replacement = makeUser();
        const [replacementTab] = await connectTabs(subtest, replacement);
        await startGame(replacementTab, 'multiplayer');
        assert.equal(replacement.currGameRoom, roomCode);
        for (const socket of [replacementTab, opponent]) {
            const home = nextEvent(socket, 'home');
            socket.emit('home');
            await home;
        }
    });

    await t.test('restores a multiplayer waiting room after an unexpected disconnect', async (subtest) => {
        const firstUser = makeUser();
        const [first, otherTab] = await connectTabs(subtest, firstUser, 2);
        const [second] = await connectTabs(subtest, makeUser());
        await startGame(first, 'multiplayer');
        await startGame(second, 'multiplayer');
        await placeFleet(first);
        await placeFleet(second);

        const available = nextEvent(otherTab, 'reconnectAvailable');
        const opponentNotice = nextEvent(second, 'info', (message) => message === 'Your opponent disconnected while the room was waiting.');
        const status = nextEvent(second, 'opponentStatus', (value) => value.status === 'temporary');
        const chat = nextEvent(second, 'message', (message) => message.text === 'Player Player disconnected');
        first.io.engine.close();
        assert.deepEqual((await available)[0], {
            activeElsewhere: false,
            roomCode: firstUser.currGameRoom,
            finished: false
        });
        await Promise.all([opponentNotice, status, chat]);
        const cannotStart = nextEvent(second, 'info', (message) => message.includes('Please wait for them to reconnect'));
        second.emit('start');
        await cannotStart;

        const restored = nextEvent(otherTab, 'restoreWaitingRoom');
        const opponentReconnected = nextEvent(second, 'opponentReconnected');
        const reconnectChat = nextEvent(second, 'message', (message) => message.text === 'Player Player reconnected');
        const reconnectInfo = nextEvent(second, 'info', (message) => message === 'Your opponent Player reconnected');
        otherTab.emit('reconnectGame');
        const [waiting] = await restored;
        assert.equal(waiting.player.numPlaceShip, 5);
        assert.equal(waiting.opponentConnected, true);
        await Promise.all([opponentReconnected, reconnectChat, reconnectInfo]);
        assert.deepEqual(waiting.messages.map((message) => message.text), [
            'Player Player disconnected', 'Player Player reconnected'
        ]);

        for (const socket of [otherTab, second]) {
            const home = nextEvent(socket, 'home');
            socket.emit('home');
            await home;
        }
    });

    await t.test('leaving a shared waiting room preserves the other player and matchmaking', async (subtest) => {
        const firstUser = makeUser();
        const secondUser = makeUser();
        const [first, firstOtherTab] = await connectTabs(subtest, firstUser, 2);
        const [second, secondOtherTab] = await connectTabs(subtest, secondUser, 2);
        const firstClaim = nextEvent(firstOtherTab, 'reconnectClaimed');
        await startGame(first, 'multiplayer');
        const [room] = await firstClaim;
        const secondClaim = nextEvent(secondOtherTab, 'reconnectClaimed');
        await startGame(second, 'multiplayer');
        assert.equal((await secondClaim)[0].roomCode, room.roomCode);

        const dismissed = nextEvent(firstOtherTab, 'reconnectDismissed');
        const home = nextEvent(first, 'home');
        const leftInfo = nextEvent(second, 'info');
        const leftStatus = nextEvent(second, 'opponentStatus', (value) => value.status === 'disconnected');
        first.emit('home');
        assert.equal((await dismissed)[0].roomCode, room.roomCode);
        assert.equal((await leftInfo)[0], `Your opponent ${firstUser.userName} left`);
        assert.deepEqual((await leftStatus)[0], { status: 'disconnected', userName: firstUser.userName });
        await home;

        const restored = nextEvent(secondOtherTab, 'restoreWaitingRoom');
        secondOtherTab.emit('reconnectGame');
        const [waiting] = await restored;
        assert.equal(waiting.player.id, secondUser._id);
        assert.equal(waiting.opponentConnected, false);

        const replacement = makeUser();
        const [replacementTab] = await connectTabs(subtest, replacement);
        await startGame(replacementTab, 'multiplayer');
        assert.equal(replacement.currGameRoom, room.roomCode);
        const replacementHome = nextEvent(replacementTab, 'home');
        replacementTab.emit('home');
        await replacementHome;
        const secondHome = nextEvent(secondOtherTab, 'home');
        secondOtherTab.emit('home');
        await secondHome;
    });

    for (const state of ['waiting', 'in progress', 'finished']) {
        await t.test(`leaving a single-player game (${state}) dismisses other tabs`, async (subtest) => {
            const user = makeUser();
            const [owner, otherTab] = await connectTabs(subtest, user, 2);
            const claimed = nextEvent(otherTab, 'reconnectClaimed');
            await startGame(owner, 'singleplayer');
            const [room] = await claimed;
            if (state !== 'waiting') {
                await startMatch(owner);
            }
            if (state === 'finished') {
                await finishSinglePlayer(owner, otherTab);
            }

            const dismissed = nextEvent(otherTab, 'reconnectDismissed');
            const home = nextEvent(owner, 'home');
            owner.emit('home');
            assert.deepEqual((await dismissed)[0], { roomCode: room.roomCode });
            await home;
            const unavailable = nextEvent(otherTab, 'reconnectUnavailable');
            otherTab.emit('reconnectGame');
            await unavailable;
        });
    }

    await t.test('restores a finished single-player game after an unexpected disconnect', async (subtest) => {
        const user = makeUser();
        const [owner, otherTab] = await connectTabs(subtest, user, 2);
        await startGame(owner, 'singleplayer');
        await startMatch(owner);
        await finishSinglePlayer(owner, otherTab);

        const available = nextEvent(otherTab, 'reconnectAvailable');
        owner.io.engine.close();
        assert.deepEqual((await available)[0], {
            activeElsewhere: false,
            roomCode: user.currGameRoom,
            finished: true
        });
        const restored = nextEvent(otherTab, 'restoreFinishedGame');
        otherTab.emit('reconnectGame');
        assert.match((await restored)[0].resultMessage, /won/);
        const home = nextEvent(otherTab, 'home');
        otherTab.emit('home');
        await home;
    });

    await t.test('restarting an active single-player game saves one loss before resetting', async (subtest) => {
        const user = makeUser();
        const [owner, otherTab] = await connectTabs(subtest, user, 2);
        await startGame(owner, 'singleplayer');
        await startMatch(owner, fleet);
        const hit = nextEvent(owner, 'hit');
        owner.emit('attack', 0);
        await hit;
        let releaseSave;
        let saveStarted;
        const saving = new Promise((resolve) => { saveStarted = resolve; });
        const release = new Promise((resolve) => { releaseSave = resolve; });
        const saved = [];
        const updates = [];
        saveGame = async (game) => {
            saved.push(game);
            saveStarted();
            await release;
            return game;
        };
        updateGameHistory = async (...args) => { updates.push(args); return user; };
        try {
            const restarted = nextEvent(owner, 'restartGame');
            owner.emit('restartSinglePlayer');
            await saving;
            owner.emit('restartSinglePlayer');
            const homeBlocked = nextEvent(owner, 'info', (message) => message.includes('closing'));
            owner.emit('home');
            await homeBlocked;
            const unavailable = nextEvent(otherTab, 'reconnectUnavailable');
            otherTab.emit('reconnectGame');
            await unavailable;
            releaseSave();
            await restarted;
            assert.equal(saved.length, 1);
            assert.equal(saved[0].winner.isComputer, true);
            assert.equal(String(saved[0].loser.user), user._id);
            assert.equal(saved[0].loser.numHits, 1);
            assert.equal(saved[0].isCompleted, false);
            assert.equal(updates.length, 1);
            assert.equal(String(updates[0][1].$addToSet.games), String(saved[0]._id));
            const restored = nextEvent(otherTab, 'restoreWaitingRoom');
            otherTab.emit('reconnectGame');
            const [waiting] = await restored;
            assert.deepEqual(waiting.player.shipLoc, fleet);
            assert.equal(waiting.player.numHits, 0);
            const home = nextEvent(otherTab, 'home');
            otherTab.emit('home');
            await home;
            assert.equal(saved.length, 1);
        } finally {
            releaseSave();
            saveGame = async (game) => game;
            updateGameHistory = async (id) => users.get(String(id));
        }
    });

    await t.test('retries a restart after a history update fails without duplicating the loss', async (subtest) => {
        const user = makeUser();
        const [owner] = await connectTabs(subtest, user);
        await startGame(owner, 'singleplayer');
        await startMatch(owner);
        let saves = 0;
        let updates = 0;
        saveGame = async (game) => { saves++; return game; };
        updateGameHistory = async () => {
            updates++;
            if (updates === 1) throw new Error('test history failure');
            return user;
        };
        subtest.mock.method(console, 'error', () => {});
        try {
            const failed = nextEvent(owner, 'info', (message) => message.includes('Could not save your loss'));
            owner.emit('restartSinglePlayer');
            await failed;
            const unexpectedHit = subtest.mock.fn();
            owner.on('hit', unexpectedHit);
            const barrier = nextEvent(owner, 'message', (message) => message.text === 'retry barrier');
            owner.emit('attack', 0);
            owner.emit('message', 'retry barrier');
            await barrier;
            assert.equal(unexpectedHit.mock.callCount(), 0);
            const restarted = nextEvent(owner, 'restartGame');
            owner.emit('restartSinglePlayer');
            await restarted;
            assert.equal(saves, 1);
            assert.equal(updates, 2);
            const home = nextEvent(owner, 'home');
            owner.emit('home');
            await home;
        } finally {
            saveGame = async (game) => game;
            updateGameHistory = async (id) => users.get(String(id));
        }
    });

    await t.test('restores the new setup if the player disconnects while a restart is saving', async (subtest) => {
        const user = makeUser();
        const [owner, otherTab] = await connectTabs(subtest, user, 2);
        await startGame(owner, 'singleplayer');
        await startMatch(owner, fleet);
        let releaseSave;
        let saveStarted;
        const saving = new Promise((resolve) => { saveStarted = resolve; });
        const release = new Promise((resolve) => { releaseSave = resolve; });
        let saves = 0;
        saveGame = async (game) => {
            saves++;
            saveStarted();
            await release;
            return game;
        };
        try {
            owner.emit('restartSinglePlayer');
            await saving;
            const available = nextEvent(otherTab, 'reconnectAvailable');
            owner.io.engine.close();
            await available;
            const unavailable = nextEvent(otherTab, 'reconnectUnavailable');
            otherTab.emit('reconnectGame');
            await unavailable;
            const historyUpdated = new Promise((resolve) => {
                updateGameHistory = async () => { resolve(); return user; };
            });
            releaseSave();
            await historyUpdated;
            const restored = nextEvent(otherTab, 'restoreWaitingRoom');
            otherTab.emit('reconnectGame');
            const [waiting] = await restored;
            assert.deepEqual(waiting.player.shipLoc, fleet);
            assert.equal(saves, 1);
            const home = nextEvent(otherTab, 'home');
            otherTab.emit('home');
            await home;
        } finally {
            releaseSave();
            saveGame = async (game) => game;
            updateGameHistory = async (id) => users.get(String(id));
        }
    });

    await t.test('resumes a pending computer turn if saving the restart fails', async (subtest) => {
        const user = makeUser();
        const [owner] = await connectTabs(subtest, user);
        await startGame(owner, 'singleplayer');
        await startMatch(owner);
        let releaseSave;
        let saveStarted;
        const saving = new Promise((resolve) => { saveStarted = resolve; });
        const release = new Promise((resolve) => { releaseSave = resolve; });
        saveGame = async () => {
            saveStarted();
            await release;
            throw new Error('test save failure');
        };
        subtest.mock.method(console, 'error', () => {});
        try {
            const miss = nextEvent(owner, 'miss');
            owner.emit('attack', 99);
            await miss;
            owner.emit('restartSinglePlayer');
            await saving;
            await new Promise((resolve) => setTimeout(resolve, 700));
            const computerMove = Promise.race([nextEvent(owner, 'ohit'), nextEvent(owner, 'omiss')]);
            const failed = nextEvent(owner, 'info', (message) => message.includes('Could not save your loss'));
            releaseSave();
            await failed;
            await computerMove;
        } finally {
            releaseSave();
            saveGame = async (game) => game;
            const home = nextEvent(owner, 'home');
            owner.emit('home');
            await home;
        }
    });

    await t.test('completed-game replay does not save an additional result', async (subtest) => {
        const user = makeUser();
        const [owner, otherTab] = await connectTabs(subtest, user, 2);
        let saves = 0;
        saveGame = async (game) => { saves++; return game; };
        try {
            await startGame(owner, 'singleplayer');
            await startMatch(owner);
            await finishSinglePlayer(owner, otherTab);
            assert.equal(saves, 1);
            const replayed = nextEvent(owner, 'restartGame');
            owner.emit('restartSinglePlayer');
            await replayed;
            assert.equal(saves, 1);
            const home = nextEvent(owner, 'home');
            owner.emit('home');
            await home;
        } finally {
            saveGame = async (game) => game;
        }
    });

    for (const { finished, changeFleet } of [
        { finished: true, changeFleet: true },
        { finished: false, changeFleet: false }
    ]) {
        await t.test(`single-player ${finished ? 'replay' : 'restart'} announces only the fleet used in the new game`, async (subtest) => {
            const user = makeUser();
            const [owner, otherTab] = await connectTabs(subtest, user, 2);
            await startGame(owner, 'singleplayer');
            const originalMessage = nextEvent(owner, 'message', (message) => message.text.includes('Your ship locations'));
            await startMatch(owner, fleet);
            assert.ok((await originalMessage)[0].text.includes(JSON.stringify(fleet)));
            if (finished) await finishSinglePlayer(owner, otherTab);

            const messages = [];
            owner.on('message', (message) => messages.push(message));
            const restarted = nextEvent(owner, 'restartGame');
            owner.emit('restartSinglePlayer');
            await restarted;

            const nextFleet = changeFleet
                ? { ...fleet, destroyer: [50, 51] }
                : fleet;
            let gameStarted = false;
            owner.once('start', () => { gameStarted = true; });
            const nextMessage = nextEvent(owner, 'message', (message) =>
                gameStarted && message.text.includes('Your ship locations'));
            await startMatch(owner, nextFleet);
            const [nextFleetMessage] = await nextMessage;
            const restored = nextEvent(otherTab, 'restoreGame');
            otherTab.emit('reconnectGame');
            const restoredMessages = (await restored)[2];
            assert.deepEqual(restoredMessages.filter((message) => message.text.includes('Your ship locations')), [
                nextFleetMessage
            ]);
            const home = nextEvent(otherTab, 'home');
            otherTab.emit('home');
            await home;

            const shipMessages = messages.filter((message) => message.text.includes('Your ship locations'));
            assert.equal(shipMessages.length, 1);
            assert.ok(shipMessages[0].text.includes(JSON.stringify(nextFleet)));
        });
    }

    await t.test('replaying a finished single-player game updates other tabs and restores placement', async (subtest) => {
        const user = makeUser();
        const [owner, otherTab] = await connectTabs(subtest, user, 2);
        const claimed = nextEvent(otherTab, 'reconnectClaimed');
        await startGame(owner, 'singleplayer');
        const [room] = await claimed;
        await startMatch(owner);
        await finishSinglePlayer(owner, otherTab);

        const updated = nextEvent(otherTab, 'reconnectClaimed');
        const restarted = nextEvent(owner, 'restartGame');
        owner.emit('restartSinglePlayer');
        assert.deepEqual((await updated)[0], { roomCode: room.roomCode, finished: false });
        await restarted;

        const restored = nextEvent(otherTab, 'restoreWaitingRoom');
        otherTab.emit('reconnectGame');
        const [waiting] = await restored;
        assert.equal(waiting.isSinglePlayer, true);
        assert.equal(waiting.player.id, user._id);
        assert.equal(waiting.player.numHits, 0);
        assert.equal(waiting.player.numMisses, 0);
        assert.equal(waiting.player.numDestroyShip, 0);
        assert.deepEqual(waiting.player.allHitLocations, []);
        const shipCells = Object.values(waiting.player.shipLoc).flat();
        assert.equal(shipCells.length, 17);
        assert.deepEqual(
            waiting.player.board.map((cell, index) => cell === 1 ? index : null).filter((index) => index !== null),
            [...shipCells].sort((a, b) => a - b)
        );
        const started = nextEvent(otherTab, 'start');
        otherTab.emit('start');
        await started;
        const home = nextEvent(otherTab, 'home');
        otherTab.emit('home');
        await home;
    });

    await t.test('restores the revealed opponent ships for a winner after a quit', async (subtest) => {
        const winner = makeUser();
        const loser = makeUser();
        const [winnerTab, otherTab] = await connectTabs(subtest, winner, 2);
        const [loserTab] = await connectTabs(subtest, loser);
        await startGame(winnerTab, 'multiplayer');
        await startGame(loserTab, 'multiplayer');

        await placeFleet(winnerTab);
        await placeFleet(loserTab);
        const started = nextEvent(winnerTab, 'start');
        winnerTab.emit('start');
        await started;
        const hit = nextEvent(winnerTab, 'hit');
        winnerTab.emit('attack', 0);
        await hit;

        const quit = nextEvent(winnerTab, 'oquit');
        const finished = nextEvent(otherTab, 'reconnectAvailable');
        const loserHome = nextEvent(loserTab, 'home');
        loserTab.emit('home');
        const [, , , revealed] = await quit;
        assert.deepEqual(revealed.destroyer, [0, 1]);
        assert.deepEqual((await finished)[0], {
            activeElsewhere: true,
            roomCode: winner.currGameRoom,
            finished: true
        });
        await loserHome;

        const disconnected = nextEvent(otherTab, 'reconnectAvailable');
        winnerTab.io.engine.close();
        assert.equal((await disconnected)[0].activeElsewhere, false);
        const restored = nextEvent(otherTab, 'restoreFinishedGame');
        otherTab.emit('reconnectGame');
        const [result] = await restored;
        assert.match(result.resultMessage, /won/);
        assert.deepEqual(result.unhitShips, revealed);
        const winnerHome = nextEvent(otherTab, 'home');
        otherTab.emit('home');
        await winnerHome;
    });

    await t.test('restores both results and boards after a completed multiplayer match', async (subtest) => {
        const winner = makeUser();
        const loser = makeUser();
        const [winnerTab, winnerOtherTab] = await connectTabs(subtest, winner, 2);
        const [loserTab, loserOtherTab] = await connectTabs(subtest, loser, 2);
        await startGame(winnerTab, 'multiplayer');
        await startGame(loserTab, 'multiplayer');
        await placeFleet(winnerTab);
        await placeFleet(loserTab);

        const started = nextEvent(winnerTab, 'start');
        winnerTab.emit('start');
        await started;
        const winnerHit = nextEvent(winnerTab, 'hit');
        winnerTab.emit('attack', 0);
        await winnerHit;
        const winnerMiss = nextEvent(winnerTab, 'miss');
        winnerTab.emit('attack', 99);
        await winnerMiss;
        const loserHit = nextEvent(loserTab, 'hit');
        loserTab.emit('attack', 10);
        await loserHit;
        const loserMiss = nextEvent(loserTab, 'miss');
        loserTab.emit('attack', 99);
        await loserMiss;
        const loserResultEvent = nextEvent(loserTab, 'owin');
        const winnerAvailable = nextEvent(winnerOtherTab, 'reconnectAvailable');
        const loserAvailable = nextEvent(loserOtherTab, 'reconnectAvailable');
        for (const position of Object.values(fleet).flat().filter((position) => position !== 0)) {
            winnerTab.emit('attack', position);
        }
        assert.deepEqual((await loserResultEvent)[0], fleet);
        assert.equal((await winnerAvailable)[0].finished, true);
        assert.equal((await loserAvailable)[0].finished, true);

        const winnerRestore = nextEvent(winnerOtherTab, 'restoreFinishedGame');
        winnerOtherTab.emit('reconnectGame');
        const [winnerResult] = await winnerRestore;
        assert.match(winnerResult.resultMessage, /won/);
        assert.equal(winnerResult.unhitShips, null);
        assert.deepEqual(winnerResult.destroyedShips, fleet);

        const loserRestore = nextEvent(loserOtherTab, 'restoreFinishedGame');
        loserOtherTab.emit('reconnectGame');
        const [loserResult] = await loserRestore;
        assert.match(loserResult.resultMessage, /lost/);
        assert.deepEqual(loserResult.unhitShips, fleet);

        for (const socket of [winnerOtherTab, loserOtherTab]) {
            const home = nextEvent(socket, 'home');
            socket.emit('home');
            await home;
        }
    });
});
