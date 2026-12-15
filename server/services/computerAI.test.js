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
    const { computerMove } = createComputerAI({
        gameRooms: { ROOM: room },
        io: { to: () => ({ emit }) },
        handleMissComm,
        handleHitComm,
        handleDestroyComm
    });
    return { player, computer, computerMove, emit, log, handleMissComm, handleHitComm, handleDestroyComm };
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
