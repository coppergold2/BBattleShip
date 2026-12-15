const assert = require('node:assert/strict');
const { test } = require('node:test');
const registerAttackHandler = require('./attack');

test('reports invalid board cells without processing an attack', async (t) => {
    let attack;
    const socket = {
        on: (event, handler) => { if (event === 'attack') attack = handler; },
        emit: t.mock.fn()
    };
    const room = {
        roomCode: 'ROOM',
        start: true,
        status: 'in_progress',
        turn: 'player',
        players: {
            player: { opponent: 'opponent' },
            opponent: { board: [5] }
        }
    };
    const handleHitComm = t.mock.fn();
    const handleMissComm = t.mock.fn();
    const handleDestroyComm = t.mock.fn();
    const computerMove = t.mock.fn();
    const log = t.mock.method(console, 'error', () => {});

    registerAttackHandler({
        socket,
        userId: 'player',
        getGameRoom: () => room,
        isRoomMember: () => true,
        isRoomExpiring: () => false,
        width: 10,
        handleHitComm,
        handleMissComm,
        handleDestroyComm,
        computerMove
    });

    for (const pos of [0, 1]) {
        await attack(pos);
        assert.deepEqual(log.mock.calls[pos].arguments, [
            `Invalid board state in room ROOM at position ${pos}.`
        ]);
        assert.deepEqual(socket.emit.mock.calls[pos].arguments, [
            'alert', 'The attack could not be completed.'
        ]);
    }
    assert.equal(handleHitComm.mock.callCount(), 0);
    assert.equal(handleMissComm.mock.callCount(), 0);
    assert.equal(handleDestroyComm.mock.callCount(), 0);
    assert.equal(computerMove.mock.callCount(), 0);
    assert.deepEqual(room.players.opponent.board, [5]);
    assert.equal(room.turn, 'player');
});
