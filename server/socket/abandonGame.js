const { findPlayer, setPlayerRoom } = require('../services/guestSessions');
const handleGameEndDB = require('../services/gameResult');
const { getRemainingShipLocations } = require('../services/shipReveal');
const { createSystemMessage } = require('../services/chatMessages');
const { findLast10GamesForUser, calculateWinRate } = require('../services/gameStats');
const { notifyOpponentStatus } = require('../services/playerConnectionStatus');

function createAbandonExistingGame({
    socket, userId, io, gameRooms, setGameRoom, reconnectGracePeriodMs,
    clearReconnectExpiryTimer, notifyReconnectDismissed, deleteGameRoom,
    notifyFinishedGameAvailable, scheduleFinishedRoomExpiry, cleanupFinishedRoomIfUnused,
    rescheduleRoomReconnectExpiry, scheduleReconnectExpiry, addMessage
}) {
    return async (
        user,
        currentRoom,
        player,
        targetUserId = userId,
        expectedDisconnectedAt = null,
        isReconnectExpiry = false
    ) => {
        if (player.disconnecting || currentRoom.restartInProgress ||
            (currentRoom.reconnectExpiryInProgress && !isReconnectExpiry) ||
            (expectedDisconnectedAt != null && (player.connected ||
                player.disconnectedAt !== expectedDisconnectedAt ||
                Date.now() - expectedDisconnectedAt < reconnectGracePeriodMs))) {
            return false;
        }
        player.disconnecting = true;
        clearReconnectExpiryTimer(currentRoom.roomCode);

        const previousSocket = player.socketId
            ? io.sockets.sockets.get(player.socketId)
            : null;
        const opponentId = player.opponent;
        const opponent = opponentId && currentRoom.players[opponentId];
        if (currentRoom.status === 'finished') {
            notifyReconnectDismissed([targetUserId], currentRoom.roomCode);
        } else if (!(currentRoom.start && opponent)) {
            const opponentSocketIsConnected = opponent && opponent.connected &&
                opponent.socketId && io.sockets.sockets.has(opponent.socketId);
            const userIds = opponent && !opponentSocketIsConnected
                ? Object.keys(currentRoom.players)
                : [targetUserId];
            notifyReconnectDismissed(userIds, currentRoom.roomCode);
        }

        if (previousSocket && previousSocket.id !== socket.id) {
            previousSocket.emit("gameTakenOver");
            previousSocket.disconnect(true);
        } else if (previousSocket === socket) {
            socket.leave(currentRoom.roomCode);
            socket.data.roomCode = null;
            setGameRoom(null);
        }

        try {
            const currentUser = user || await findPlayer(targetUserId);
            if (!currentUser) {
                throw new Error(`Cannot abandon game for missing user ${targetUserId}`);
            }

            if (expectedDisconnectedAt != null) {
                const isStillExpired = gameRooms[currentRoom.roomCode] === currentRoom &&
                    currentRoom.players[targetUserId] === player &&
                    !player.connected &&
                    player.disconnectedAt === expectedDisconnectedAt &&
                    Date.now() - expectedDisconnectedAt >= reconnectGracePeriodMs &&
                    ((!currentRoom.start && currentRoom.status === 'waiting') ||
                        (currentRoom.start && currentRoom.status === 'in_progress'));
                if (!isStillExpired) {
                    if (gameRooms[currentRoom.roomCode] === currentRoom &&
                        currentRoom.players[targetUserId] === player) {
                        player.disconnecting = false;
                    }
                    return false;
                }
            }

            if (currentRoom.start && opponent) {
                await handleGameEndDB(gameRooms, opponentId, targetUserId, "Quit", currentRoom.roomCode);
                currentRoom.start = false;
                currentRoom.status = 'finished';
                currentRoom.firstDisconnect = null;

                if (!currentRoom.isSinglePlayer) {
                    const message = addMessage(currentRoom, createSystemMessage(isReconnectExpiry
                        ? `Player ${player.userName} did not reconnect in time.`
                        : `Player ${player.userName} quit the game.`));
                    if (opponent.socketId && io.sockets.sockets.has(opponent.socketId)) {
                        io.to(opponent.socketId).emit("oquit",
                            isReconnectExpiry
                                ? `Your opponent ${player.userName} did not reconnect in time, you have won!`
                                : `Your opponent ${player.userName} has quit, you have won!`,
                            await findLast10GamesForUser(opponentId),
                            await calculateWinRate(opponentId),
                            getRemainingShipLocations(opponent.allHitLocations, player.shipLoc));
                        io.to(opponent.socketId).emit("message", message);
                    }
                    player.connected = false;
                    player.disconnectedAt = null;
                    player.disconnecting = false;
                    player.reconnectDisabled = true;
                    player.socketId = null;
                    notifyOpponentStatus(io, currentRoom, player);
                    notifyReconnectDismissed([targetUserId], currentRoom.roomCode);
                    notifyFinishedGameAvailable(currentRoom);
                    scheduleFinishedRoomExpiry(currentRoom);
                } else {
                    clearReconnectExpiryTimer(currentRoom.roomCode);
                    deleteGameRoom(currentRoom.roomCode);
                }
            } else if (!currentRoom.start && currentRoom.status === 'finished' &&
                !currentRoom.isSinglePlayer && opponent) {
                if (opponent.socketId && io.sockets.sockets.has(opponent.socketId)) {
                    io.to(opponent.socketId).emit("info", `Your opponent ${player.userName} left`);
                }
                player.connected = false;
                player.disconnectedAt = null;
                player.disconnecting = false;
                player.reconnectDisabled = true;
                player.socketId = null;
                notifyOpponentStatus(io, currentRoom, player);
                notifyFinishedGameAvailable(currentRoom);
                scheduleFinishedRoomExpiry(currentRoom);
            } else if (!currentRoom.isSinglePlayer && opponent) {
                if (opponent.socketId && io.sockets.sockets.has(opponent.socketId)) {
                    const message = addMessage(currentRoom, createSystemMessage(isReconnectExpiry
                        ? `Player ${player.userName} did not reconnect in time.`
                        : `Player ${player.userName} left the game room.`));
                    io.to(opponent.socketId).emit("info", isReconnectExpiry
                        ? `Your opponent ${player.userName} did not reconnect in time.`
                        : `Your opponent ${player.userName} left`);
                    io.to(opponent.socketId).emit("message", message);
                    io.to(opponent.socketId).emit("opponentStatus", {
                        status: 'disconnected', userName: player.userName
                    });
                    opponent.opponent = null;
                    delete currentRoom.players[targetUserId];
                } else {
                    deleteGameRoom(currentRoom.roomCode);
                }
            } else {
                deleteGameRoom(currentRoom.roomCode);
            }

            await setPlayerRoom(currentUser, null);
            await cleanupFinishedRoomIfUnused(currentRoom);
            rescheduleRoomReconnectExpiry(currentRoom);
            return true;
        } catch (error) {
            if (gameRooms[currentRoom.roomCode] === currentRoom &&
                currentRoom.players[targetUserId] === player) {
                player.disconnecting = false;
                player.connected = false;
                player.disconnectedAt = expectedDisconnectedAt ?? Date.now();
                if (!isReconnectExpiry) {
                    scheduleReconnectExpiry(currentRoom, 15000);
                }
            }
            throw error;
        }
    };
}

module.exports = createAbandonExistingGame;
