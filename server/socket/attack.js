function registerAttackHandler({
    socket, userId, getGameRoom, isRoomMember, isRoomExpiring, width,
    handleHitComm, handleMissComm, handleDestroyComm, computerMove
}) {
    socket.on("attack", async (pos) => {
        const gameRoom = getGameRoom();
        if (isRoomMember() && gameRoom.start && gameRoom.status === 'in_progress' && !isRoomExpiring() &&
            !gameRoom.gameEndPromise && !gameRoom.savedGame) {
            if (!Number.isInteger(pos) || pos < 0 || pos >= width * width) {
                socket.emit("alert", "Invalid attack position.");
                return;
            }
            if (gameRoom.turn !== userId) {
                socket.emit("info", "Please wait for your turn.");
                return;
            }
            const attacker = gameRoom.players[userId];
            const opponentId = attacker && attacker.opponent;
            const opponent = opponentId && gameRoom.players[opponentId];
            if (!attacker || attacker.disconnecting ||
                !opponent ||
                opponent.disconnecting) {
                return;
            }
            switch (opponent.board[pos]) {
                case 1: {
                    const roomCode = gameRoom.roomCode;
                    handleHitComm(userId, opponentId, pos, roomCode);
                    try {
                        await handleDestroyComm(userId, opponentId, pos, roomCode);
                    } catch (error) {
                        console.error(`Error processing attack in room ${roomCode}:`, error);
                        socket.emit("alert", "The attack could not be completed.");
                    }
                    break;
                }
                case 2:
                case 3:
                case 4:
                    socket.emit('alert', "This location is not available to attack")
                    break;
                case 0: {
                    handleMissComm(userId, opponentId, pos, gameRoom.roomCode);
                    if (gameRoom.isSinglePlayer) {
                        socket.emit("info", "The AI is thinking ...")
                        const roomCode = gameRoom.roomCode;
                        setTimeout(async () => { await computerMove(userId, opponentId, roomCode) }, 500)
                    }
                    break;
                }
                default:
                    console.error(`Invalid board state in room ${gameRoom.roomCode} at position ${pos}.`);
                    socket.emit("alert", "The attack could not be completed.");
            }
        }
    })
}

module.exports = registerAttackHandler;
