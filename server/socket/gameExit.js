const { findPlayer, setPlayerRoom } = require('../services/guestSessions');
const handleGameEndDB = require('../services/gameResult');
const { getQuitOutcome } = require('../services/quitOutcome');
const { getRemainingShipLocations } = require('../services/shipReveal');
const { createSystemMessage } = require('../services/chatMessages');
const { findLast10GamesForUser, calculateWinRate } = require('../services/gameStats');
const { notifyOpponentStatus } = require('../services/playerConnectionStatus');

function registerGameExitHandlers({
    socket, userId, io, gameRooms, getGameRoom, setGameRoom, isRoomExpiring,
    addMessage, notifyReconnectDismissed, deleteGameRoom, notifyFinishedGameAvailable,
    scheduleFinishedRoomExpiry, cleanupFinishedRoomIfUnused
}) {
    // The socket's room can change while database operations are pending.
    const handleHome = async (claimDisconnectedOpponentWin = false) => {
        if (isRoomExpiring()) {
            if (claimDisconnectedOpponentWin) {
                socket.emit("claimWinUnavailable", "gameClosing");
            } else {
                socket.emit("info", "This game is closing. Please wait.");
            }
            return;
        }
        let leavingRoom = null;
        let leavingPlayer = null;
        try {
            if (claimDisconnectedOpponentWin) {
                const opponentId = getGameRoom() && getGameRoom().players[userId] && getGameRoom().players[userId].opponent;
                const opponentPlayer = opponentId && getGameRoom().players[opponentId];
                const opponentSocketIsConnected = Boolean(opponentPlayer && opponentPlayer.connected &&
                    opponentPlayer.socketId && io.sockets.sockets.has(opponentPlayer.socketId));
                if (!getGameRoom() || !getGameRoom().start || getGameRoom().isSinglePlayer || !opponentPlayer ||
                    opponentSocketIsConnected) {
                    socket.emit(
                        "claimWinUnavailable",
                        opponentSocketIsConnected ? "opponentConnected" : "gameStateChanged"
                    );
                    return;
                }
            }

            const roomCode = getGameRoom().roomCode;
            leavingRoom = getGameRoom();
            leavingPlayer = getGameRoom().players[userId];
            const opponentId = leavingPlayer.opponent;
            const opponentPlayer = opponentId && getGameRoom().players[opponentId];
            const wasInProgress = getGameRoom().start;
            const wasFinished = getGameRoom().status === 'finished';
            leavingPlayer.disconnecting = true;
            socket.data.roomCode = null;
            socket.leave(roomCode);

            if (wasInProgress) {
                const opponentSocketIsConnected = Boolean(opponentPlayer &&
                    opponentPlayer.connected &&
                    opponentPlayer.socketId &&
                    io.sockets.sockets.has(opponentPlayer.socketId));
                const outcome = getQuitOutcome({
                    userId,
                    opponentId,
                    isMultiplayer: !getGameRoom().isSinglePlayer,
                    opponentConnected: opponentSocketIsConnected
                });
                await handleGameEndDB(gameRooms, outcome.winnerId, outcome.loserId, "Quit", roomCode);
                getGameRoom().start = false;
                getGameRoom().status = 'finished';
                getGameRoom().firstDisconnect = null;
                if (!getGameRoom().isSinglePlayer && opponentPlayer && opponentSocketIsConnected) {
                    io.to(opponentPlayer.socketId).emit(
                        "oquit",
                        `Your opponent ${leavingPlayer.userName} has quit, you have won!`,
                        await findLast10GamesForUser(opponentId),
                        await calculateWinRate(opponentId),
                        getRemainingShipLocations(opponentPlayer.allHitLocations, leavingPlayer.shipLoc)
                    );
                }
                if (getGameRoom().isSinglePlayer) {
                    notifyReconnectDismissed([userId], roomCode);
                    deleteGameRoom(roomCode);
                }
            } else if (!wasFinished && !getGameRoom().isSinglePlayer && opponentPlayer) {
                const opponentSocketIsConnected = Boolean(opponentPlayer.connected &&
                    opponentPlayer.socketId &&
                    io.sockets.sockets.has(opponentPlayer.socketId));
                notifyReconnectDismissed(
                    opponentSocketIsConnected ? [userId] : Object.keys(getGameRoom().players),
                    roomCode
                );
                if (opponentSocketIsConnected) {
                    io.to(opponentPlayer.socketId).emit(
                        "info",
                        `Your opponent ${leavingPlayer.userName} left`
                    );
                    const message = addMessage(getGameRoom(), createSystemMessage(`Player ${leavingPlayer.userName} left the game room.`));
                    io.to(opponentPlayer.socketId).emit("message", message);
                    io.to(opponentPlayer.socketId).emit("opponentStatus", {
                        status: 'disconnected', userName: leavingPlayer.userName
                    });
                } else {
                    deleteGameRoom(roomCode);
                }
                opponentPlayer.opponent = null;
                delete getGameRoom().players[userId];
            } else if (!wasFinished || getGameRoom().isSinglePlayer) {
                notifyReconnectDismissed([userId], roomCode);
                deleteGameRoom(roomCode);
            }

            if (getGameRoom().status === 'finished' && !getGameRoom().isSinglePlayer &&
                gameRooms[roomCode] === getGameRoom()) {
                if (wasFinished && opponentPlayer && opponentPlayer.connected &&
                    opponentPlayer.socketId && io.sockets.sockets.has(opponentPlayer.socketId)) {
                    io.to(opponentPlayer.socketId).emit("info", `Your opponent ${leavingPlayer.userName} left`);
                    const message = addMessage(getGameRoom(), createSystemMessage(`Player ${leavingPlayer.userName} left the game.`));
                    io.to(opponentPlayer.socketId).emit("message", message);
                }
                leavingPlayer.connected = false;
                leavingPlayer.disconnectedAt = null;
                leavingPlayer.disconnecting = false;
                leavingPlayer.reconnectDisabled = true;
                leavingPlayer.socketId = null;
                notifyOpponentStatus(io, getGameRoom(), leavingPlayer);
                notifyReconnectDismissed([userId], roomCode);
                notifyFinishedGameAvailable(getGameRoom());
                scheduleFinishedRoomExpiry(getGameRoom());
                await cleanupFinishedRoomIfUnused(getGameRoom());
            }

            let games, allGameStats;
            games = await findLast10GamesForUser(userId);
            allGameStats = await calculateWinRate(userId);
            socket.emit("home", games, allGameStats);
            const user = await findPlayer(userId);
            await setPlayerRoom(user, null);
            setGameRoom(null);
        } catch (err) {
            console.error(`error handling game end DB: ${err}`);
            if (leavingRoom && leavingPlayer &&
                gameRooms[leavingRoom.roomCode] === leavingRoom &&
                leavingRoom.players[userId] === leavingPlayer &&
                !leavingPlayer.reconnectDisabled) {
                leavingPlayer.disconnecting = false;
                leavingPlayer.connected = true;
                socket.data.roomCode = leavingRoom.roomCode;
                socket.join(leavingRoom.roomCode);
            }
            socket.emit("homeError", "Could not return Home. Please try again.");
        }
    };

    socket.on("home", () => handleHome());
    socket.on("claimWin", () => handleHome(true));
}

module.exports = registerGameExitHandlers;
