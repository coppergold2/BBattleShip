const assert = require('node:assert/strict');
const { test, mock } = require('node:test');
const User = require('./models/User');
const { fleet, nextEvent, expectNoEvent, startTestServer } = require('./test-support/socketHarness');
const { CHAT_MESSAGE_MAX_LENGTH } = require('./services/chatMessages');

test('socket handlers reject malformed input without taking the server down', async (t) => {
    const harness = await startTestServer(t);
    const { makeUser, connectTabs, startGame, startMultiplayerMatch, startMatch } = harness;

    await t.test('ignores room-only events sent outside a game', async (subtest) => {
        const [player] = await connectTabs(subtest, makeUser('Loner'));
        for (const event of ['message', 'ostart', 'attack', 'selectShip', 'shipReplacement', 'start', 'flip']) {
            player.emit(event, 'hello');
        }
        player.emit('message', { not: 'a string' });

        // The server is still alive and serving this connection.
        await startGame(player, 'singleplayer');
    });

    await t.test('rejects unknown ship names instead of crashing', async (subtest) => {
        const [player] = await connectTabs(subtest, makeUser('Captain'));
        await startGame(player, 'singleplayer');

        for (const shipName of ['not-a-ship', '__proto__', 'constructor', 7, null]) {
            const alert = nextEvent(player, 'alert');
            player.emit('selectShip', shipName);
            assert.equal((await alert)[0], 'Unknown ship selected.');
        }
        const alert = nextEvent(player, 'alert');
        player.emit('shipReplacement', 'not-a-ship', 3);
        assert.equal((await alert)[0], 'Unknown ship selected.');

        const selected = nextEvent(player, 'selectShip');
        player.emit('selectShip', 'carrier');
        assert.equal((await selected)[0], 'carrier');
    });

    await t.test('only accepts integer board positions for attacks', async (subtest) => {
        const { first, second } = await startMultiplayerMatch(subtest);
        const noHit = expectNoEvent(second, 'hit');
        const noMiss = expectNoEvent(second, 'miss');
        const noOpponentHit = expectNoEvent(first, 'ohit');
        for (const position of ['0', '1', [0], 0.5, -1, 100, null, {}, true]) {
            second.emit('attack', position);
        }
        assert.equal(await noHit, true);
        assert.equal(await noMiss, true);
        assert.equal(await noOpponentHit, true);

        const hit = nextEvent(second, 'hit');
        second.emit('attack', 0);
        assert.equal((await hit)[0], 0);
    });

    await t.test('ignores attacks made outside the player turn', async (subtest) => {
        const { first, second } = await startMultiplayerMatch(subtest);
        const noMiss = expectNoEvent(first, 'miss');
        const noOpponentMiss = expectNoEvent(second, 'omiss');
        first.emit('attack', 99);
        assert.equal(await noMiss, true);
        assert.equal(await noOpponentMiss, true);

        const missed = nextEvent(second, 'miss');
        const passedTurn = nextEvent(first, 'turn');
        second.emit('attack', 99);
        await missed;
        await passedTurn;

        const answered = nextEvent(first, 'miss');
        first.emit('attack', 99);
        assert.equal((await answered)[0], 99);
    });

    await t.test('cannot win by attacking with numeric strings', async (subtest) => {
        const { first, second } = await startMultiplayerMatch(subtest);
        const noDestroy = expectNoEvent(second, 'destroy');
        const noWin = expectNoEvent(second, 'win');
        for (const position of Object.values(fleet).flat()) {
            second.emit('attack', String(position));
        }
        assert.equal(await noDestroy, true);
        assert.equal(await noWin, true);
        assert.equal(await expectNoEvent(first, 'owin', 50), true);
    });

    await t.test('keeps only known ships from a placement command', async (subtest) => {
        const [player] = await connectTabs(subtest, makeUser('Planner'));
        await startGame(player, 'singleplayer');

        const placed = nextEvent(player, 'randomresult');
        player.emit('command', JSON.stringify({ ...fleet, hasOwnProperty: 'x', extra: [1, 2] }));
        assert.deepEqual((await placed)[0], fleet);

        const alert = nextEvent(player, 'alert');
        player.emit('command', JSON.stringify({ ...fleet, padding: 'x'.repeat(3000) }));
        assert.equal((await alert)[0], 'Invalid command format');
    });

    await t.test('keeps serving after a handler fails because the database is unavailable', async (subtest) => {
        const [player] = await connectTabs(subtest, makeUser('Unlucky'));
        const failure = mock.method(User, 'findById', async () => {
            throw new Error('database unavailable');
        });
        player.emit('restoreLogin');
        player.emit('requestGameStart', 'singleplayer');
        const error = nextEvent(player, 'startGameError');
        assert.match((await error)[0], /could not be started/);
        failure.mock.restore();

        await startGame(player, 'singleplayer');
        await startMatch(player);
    });

    await t.test('writes the heartbeat timestamp at most once per interval', async (subtest) => {
        const user = makeUser('Steady');
        const [player] = await connectTabs(subtest, user);
        const writesBefore = User.updateOne.mock.callCount();
        for (let beat = 0; beat < 5; beat++) {
            player.emit('heartbeat');
        }
        await new Promise((resolve) => setTimeout(resolve, 200));

        assert.equal(User.updateOne.mock.callCount() - writesBefore, 1);
    });

    await t.test('limits chat message length and sending rate', async (subtest) => {
        const { first, second } = await startMultiplayerMatch(subtest, ['Talker', 'Listener']);
        const heard = [];
        first.on('message', (message) => heard.push(message.Listener));

        const tooLong = nextEvent(second, 'info');
        second.emit('message', 'x'.repeat(CHAT_MESSAGE_MAX_LENGTH + 1));
        assert.match((await tooLong)[0], /at most 500 characters/);
        second.emit('message', '   ');
        second.emit('message', 42);

        for (let index = 0; index < 10; index++) {
            second.emit('message', `hello ${index}`);
        }
        const limited = nextEvent(second, 'info');
        second.emit('message', 'one too many');
        assert.match((await limited)[0], /too quickly/);
        await new Promise((resolve) => setTimeout(resolve, 100));

        assert.deepEqual(heard.filter(Boolean), Array.from({ length: 10 }, (_, index) => `hello ${index}`));
    });
});
