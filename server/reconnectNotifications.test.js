const assert = require('node:assert/strict');
const { test, mock } = require('node:test');
const { once } = require('node:events');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { io: connect } = require('socket.io-client');
const User = require('./models/User');
const Game = require('./models/Game');
const { server, io } = require('./index');

function nextEvent(socket, event) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            socket.off(event, handler);
            reject(new Error(`Timed out waiting for ${event}`));
        }, 3000);
        const handler = (...args) => {
            clearTimeout(timer);
            resolve(args);
        };
        socket.once(event, handler);
    });
}

test('reconnect notifications follow game lifecycle changes', async (t) => {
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
    const finishSinglePlayer = async (owner, observer) => {
        const finished = nextEvent(observer, 'reconnectAvailable');
        for (let position = 0; position < 100; position++) {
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
        first.emit('home');
        assert.equal((await dismissed)[0].roomCode, room.roomCode);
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
        assert.deepEqual(revealed.destroyer, [1]);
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
        const winnerAvailable = nextEvent(winnerOtherTab, 'reconnectAvailable');
        const loserAvailable = nextEvent(loserOtherTab, 'reconnectAvailable');
        for (const position of Object.values(fleet).flat()) {
            winnerTab.emit('attack', position);
        }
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
