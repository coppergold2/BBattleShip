// The computer pauses long enough here for a player to try to act during its turn.
process.env.AI_MOVE_DELAY_MS = '300';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { expectNoEvent, recordEvents, startTestServer } = require('./test-support/socketHarness');

test('the computer takes its turn without interruption from the player', async (t) => {
    const { makeUser, connectTabs, startGame, startMatch } = await startTestServer(t);

    await t.test('ignores attacks made while the computer is thinking', async (subtest) => {
        const [player] = await connectTabs(subtest, makeUser('Impatient'));
        await startGame(player, 'singleplayer');
        await startMatch(player);
        const events = recordEvents(player, ['hit', 'miss', 'turn']);
        await events.next(['turn'], 100).catch(() => null);

        let position = 0;
        let outcome;
        do {
            player.emit('attack', position++);
            outcome = (await events.next(['hit', 'miss'])).name;
        } while (outcome === 'hit');

        const noHit = expectNoEvent(player, 'hit', 150);
        const noMiss = expectNoEvent(player, 'miss', 150);
        player.emit('attack', position++);
        assert.deepEqual(await Promise.all([noHit, noMiss]), [true, true]);

        await events.next(['turn'], 8000);
        player.emit('attack', position);
        assert.ok(['hit', 'miss'].includes((await events.next(['hit', 'miss'])).name));
    });
});
