const assert = require('node:assert/strict');
const { test } = require('node:test');
const createComputerAI = require('./computerAI');
const { Player, Computer } = require('./gameSession');

function setup(t) {
    const player = new Player('player', 'Player', 'socket');
    const computer = new Computer('computer');
    const room = {
        start: true,
        status: 'in_progress',
        turn: 'computer',
        players: { player, computer }
    };
    const emit = t.mock.fn();
    const handleMissComm = t.mock.fn();
    const handleHitComm = t.mock.fn();
    const handleDestroyComm = t.mock.fn();
    const log = t.mock.method(console, 'error', () => {});
    const gameRooms = { ROOM: room };
    const to = t.mock.fn(() => ({ emit }));
    const { computerMove } = createComputerAI({
        gameRooms,
        io: { to },
        handleMissComm,
        handleHitComm,
        handleDestroyComm
    });
    return { player, computer, computerMove, gameRooms, to, emit, log, handleMissComm, handleHitComm, handleDestroyComm };
}

test('reports invalid AI directions and targets without making a move', async (t) => {
    const { player, computer, computerMove, emit, log, handleMissComm, handleHitComm, handleDestroyComm } = setup(t);
    computer.hitLocs = [44];
    computer.possHitDirections = [34, -1, 54, -1];
    player.board[34] = 3;

    for (const [direction, target] of [
        [null, 34], ['0', 34], [4, 34], [1, -1], [0, 34]
    ]) {
        computer.curHitDirection = direction;
        const candidates = new Set(computer.possHitLocations);
        await computerMove('player', 'computer', 'ROOM');
        assert.deepEqual(computer.possHitLocations, candidates, `unexpected change for target ${target}`);
    }

    assert.equal(log.mock.callCount(), 5);
    assert.equal(emit.mock.callCount(), 5);
    for (const call of emit.mock.calls) {
        assert.deepEqual(call.arguments, ['alert', 'The AI could not continue. Please start a new game.']);
    }
    assert.equal(handleMissComm.mock.callCount(), 0);
    assert.equal(handleHitComm.mock.callCount(), 0);
    assert.equal(handleDestroyComm.mock.callCount(), 0);
});

test('reports an empty AI search set without making a move', async (t) => {
    const { computer, computerMove, emit, log, handleMissComm, handleHitComm } = setup(t);
    computer.maxPossHitLocations.clear();

    await computerMove('player', 'computer', 'ROOM');

    assert.equal(log.mock.callCount(), 1);
    assert.deepEqual(emit.mock.calls[0].arguments, ['alert', 'The AI could not continue. Please start a new game.']);
    assert.equal(handleMissComm.mock.callCount(), 0);
    assert.equal(handleHitComm.mock.callCount(), 0);
});

test('stops processing if the AI direction becomes invalid during a hit or miss', async (t) => {
    const { player, computer, computerMove, emit, log, handleMissComm, handleHitComm, handleDestroyComm } = setup(t);
    computer.hitLocs = [44];
    computer.firstTimeHitNewShip = false;
    handleMissComm.mock.mockImplementation(() => { computer.curHitDirection = 4; });
    handleHitComm.mock.mockImplementation(() => { computer.curHitDirection = 4; });

    for (const cell of [0, 1]) {
        computer.curHitDirection = 0;
        computer.possHitDirections = [34, -1, 54, -1];
        computer.possHitLocations.add(34);
        computer.maxPossHitLocations.add(34);
        player.board[34] = cell;
        await computerMove('player', 'computer', 'ROOM');
    }

    assert.equal(log.mock.callCount(), 2);
    assert.deepEqual(emit.mock.calls.map((call) => call.arguments), [
        ['alert', 'The AI could not continue. Please start a new game.'],
        ['alert', 'The AI could not continue. Please start a new game.']
    ]);
    assert.equal(handleMissComm.mock.callCount(), 1);
    assert.equal(handleHitComm.mock.callCount(), 1);
    assert.equal(handleDestroyComm.mock.callCount(), 0);
});

test('reports an AI move failure to the current player without giving away the turn', async (t) => {
    const { player, computer, computerMove, gameRooms, to, emit, log, handleDestroyComm } = setup(t);
    computer.hitLocs = [44];
    computer.curHitDirection = 0;
    computer.possHitDirections = [34, -1, 54, -1];
    player.board[34] = 1;
    const error = new Error('database unavailable');
    handleDestroyComm.mock.mockImplementation(async () => {
        player.socketId = 'new-socket';
        throw error;
    });

    await assert.doesNotReject(computerMove('player', 'computer', 'ROOM'));

    assert.deepEqual(log.mock.calls[0].arguments, ['Computer move failed in room ROOM:', error]);
    assert.deepEqual(to.mock.calls.at(-1).arguments, ['new-socket']);
    assert.deepEqual(emit.mock.calls.at(-1).arguments, [
        'alert', 'The AI could not continue. Please start a new game.'
    ]);
    assert.equal(gameRooms.ROOM.turn, 'computer');
});

test('handles failures in a scheduled follow-up AI move', async (t) => {
    const { player, computer, computerMove, emit, log, handleDestroyComm } = setup(t);
    const timers = [];
    t.mock.method(global, 'setTimeout', (callback) => { timers.push(callback); });
    computer.hitLocs = [44];
    computer.curHitDirection = 0;
    computer.possHitDirections = [34, -1, 54, -1];
    player.board[34] = 1;
    player.board[24] = 1;
    const error = new Error('database unavailable');
    let attempts = 0;
    handleDestroyComm.mock.mockImplementation(async () => {
        attempts += 1;
        if (attempts === 2) throw error;
    });

    await computerMove('player', 'computer', 'ROOM');
    assert.equal(timers.length, 1);
    await assert.doesNotReject(timers[0]());

    assert.deepEqual(log.mock.calls[0].arguments, ['Computer move failed in room ROOM:', error]);
    assert.deepEqual(emit.mock.calls.at(-1).arguments, [
        'alert', 'The AI could not continue. Please start a new game.'
    ]);
});

test('does not send an AI failure to a replacement room', async (t) => {
    const { player, computer, computerMove, gameRooms, emit, log, handleDestroyComm } = setup(t);
    computer.hitLocs = [44];
    computer.curHitDirection = 0;
    computer.possHitDirections = [34, -1, 54, -1];
    player.board[34] = 1;
    const error = new Error('database unavailable');
    handleDestroyComm.mock.mockImplementation(async () => {
        gameRooms.ROOM = { players: { player: { socketId: 'unrelated-socket' } } };
        throw error;
    });

    await assert.doesNotReject(computerMove('player', 'computer', 'ROOM'));

    assert.deepEqual(log.mock.calls[0].arguments, ['Computer move failed in room ROOM:', error]);
    assert.equal(emit.mock.callCount(), 0);
});

test('does not send an AI failure to a restarted game in the same room', async (t) => {
    const { player, computer, computerMove, gameRooms, emit, log, handleDestroyComm } = setup(t);
    computer.hitLocs = [44];
    computer.curHitDirection = 0;
    computer.possHitDirections = [34, -1, 54, -1];
    player.board[34] = 1;
    const error = new Error('database unavailable');
    handleDestroyComm.mock.mockImplementation(async () => {
        gameRooms.ROOM.players.computer = new Computer('computer');
        throw error;
    });

    await assert.doesNotReject(computerMove('player', 'computer', 'ROOM'));

    assert.deepEqual(log.mock.calls[0].arguments, ['Computer move failed in room ROOM:', error]);
    assert.equal(emit.mock.callCount(), 0);
});
