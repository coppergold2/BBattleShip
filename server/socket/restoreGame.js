const { findPlayer } = require('../services/guestSessions');
const { isFinishedPlayerReconnectable } = require('../services/finishedReconnectPolicy');
const { ships } = require('../services/battleshipRules');
const { getRemainingShipLocations } = require('../services/shipReveal');
const { timestampMessage, createSystemMessage, createShipLocationMessage } = require('../services/chatMessages');
const { getOpponentStatus, notifyOpponentStatus } = require('../services/playerConnectionStatus');

function createRestoreCurrentRoom({
    socket, userId, io, gameRooms, setGameRoom, reconnectGracePeriodMs,
    rescheduleRoomReconnectExpiry, notifyOtherSocketsGameClaimed, addMessage
}) {
    return async ({ claim = true, allowTakeover = false } = {}) => {
        const user = await findPlayer(userId);
        if (!user || !socket.connected) {
            return { restored: false };
        }

        const recoveredRoomCode = socket.data.roomCode && gameRooms[socket.data.roomCode]
            ? socket.data.roomCode
            : null;
        const roomCode = recoveredRoomCode || user.currGameRoom;
        const currentRoom = roomCode && gameRooms[roomCode];
        const player = currentRoom && currentRoom.players[userId];
        if (!player || currentRoom.reconnectDisabled ||
            player.reconnectDisabled || player.reconnectExpired) {
            return { restored: false };
        }
        if (player.disconnecting || currentRoom.reconnectExpiryInProgress || currentRoom.restartInProgress) {
            return { restored: false };
        }

        const previousSocket = player.socketId
            ? io.sockets.sockets.get(player.socketId)
            : null;
        const previousSocketIsConnected = player.connected &&
            previousSocket &&
            previousSocket.id !== socket.id;
        if (previousSocketIsConnected && !allowTakeover) {
            return {
                restored: false,
                pendingSocketId: player.socketId,
                roomCode
            };
        }

        if (!previousSocketIsConnected) {
            if (!socket.recovered && (player.connected || player.disconnectedAt == null)) {
                player.connected = false;
                player.disconnectedAt = Date.now();
            }
            if (player.disconnectedAt != null &&
                Date.now() - player.disconnectedAt > reconnectGracePeriodMs) {
                return { restored: false };
            }
        }

        const isInProgress = currentRoom.start && currentRoom.status === 'in_progress';
        const isWaiting = !currentRoom.start && currentRoom.status === 'waiting';
        const opponent = player.opponent && currentRoom.players[player.opponent];
        const isFinished = !currentRoom.start &&
            currentRoom.status === 'finished' &&
            currentRoom.savedGame &&
            opponent &&
            !currentRoom.reconnectDisabled;
        if ((!isInProgress && !isWaiting && !isFinished) ||
            ((isInProgress || isFinished) && !opponent) ||
            (isFinished && !isFinishedPlayerReconnectable(
                player,
                Date.now(),
                reconnectGracePeriodMs
            ))) {
            return { restored: false };
        }

        if (!claim) {
            return { restored: false, available: true, roomCode, finished: Boolean(isFinished) };
        }

        setGameRoom(currentRoom);
        socket.data.roomCode = roomCode;
        socket.join(roomCode);
        const previousSocketId = player.socketId;
        const wasDisconnected = !player.connected;
        player.socketId = socket.id;
        player.connected = true;
        player.disconnectedAt = null;
        currentRoom.firstDisconnect = null;
        rescheduleRoomReconnectExpiry(currentRoom);
        if (previousSocketIsConnected && previousSocketId !== socket.id) {
            previousSocket.emit("gameTakenOver");
            previousSocket.disconnect(true);
        }
        notifyOtherSocketsGameClaimed(roomCode);

        const reconnectMessage = wasDisconnected
            ? addMessage(currentRoom, createSystemMessage(`Player ${player.userName} reconnected`))
            : null;
        if (!currentRoom.isSinglePlayer && opponent && opponent.connected && opponent.socketId) {
            if (reconnectMessage) {
                io.to(opponent.socketId).emit("message", reconnectMessage);
                io.to(opponent.socketId).emit("info", `Your opponent ${player.userName} reconnected`);
                io.to(opponent.socketId).emit("opponentReconnected");
            }
            notifyOpponentStatus(io, currentRoom, player);
        }

        if (isWaiting) {
            const opponentConnected = Boolean(opponent && opponent.connected);
            socket.emit("restoreWaitingRoom", {
                player,
                isSinglePlayer: currentRoom.isSinglePlayer,
                messages: currentRoom.messages,
                opponentConnected,
                opponentUserName: opponent ? opponent.userName : null
            });
            if (!currentRoom.isSinglePlayer) socket.emit("opponentStatus", getOpponentStatus(currentRoom, player));
            return { restored: true };
        }

        const allMissLocations = [];
        const destroyedShips = {};
        for (let index = 0; index < opponent.board.length; index++) {
            if (opponent.board[index] === 3) {
                allMissLocations.push(index);
            }
        }
        for (const ship in ships) {
            const shipPosition = opponent.shipLoc[ship];
            if (shipPosition.length > 0 && opponent.board[shipPosition[0]] === 4) {
                destroyedShips[ship] = shipPosition;
            }
        }
        if (isFinished) {
            const winnerId = currentRoom.resultWinnerId || currentRoom.savedGame.winner.user;
            const won = winnerId && winnerId.toString() === userId.toString();
            socket.emit("restoreFinishedGame", {
                player,
                isSinglePlayer: currentRoom.isSinglePlayer,
                messages: currentRoom.messages,
                opponentHits: opponent.numHits,
                opponentMisses: opponent.numMisses,
                allMissLocations,
                destroyedShips,
                unhitShips: !won || !currentRoom.savedGame.isCompleted
                    ? getRemainingShipLocations(player.allHitLocations, opponent.shipLoc)
                    : null,
                resultMessage: won
                    ? "Your game is complete. You won!"
                    : "Your game is complete. You lost."
            });
            if (!currentRoom.isSinglePlayer) socket.emit("opponentStatus", getOpponentStatus(currentRoom, player));
            socket.emit("message", timestampMessage(createShipLocationMessage(player.shipLoc)));
            return { restored: true };
        }
        const turn = currentRoom.turn === userId;
        socket.emit(
            "restoreGame",
            player,
            currentRoom.isSinglePlayer,
            currentRoom.messages,
            opponent.numHits,
            opponent.numMisses,
            allMissLocations,
            destroyedShips,
            turn
        );
        if (!currentRoom.isSinglePlayer) socket.emit("opponentStatus", getOpponentStatus(currentRoom, player));
        socket.emit("message", timestampMessage(createShipLocationMessage(player.shipLoc)));
        if (currentRoom.isSinglePlayer) {
            socket.emit("updatePossHitLocation", [...opponent.maxPossHitLocations]);
        }
        return { restored: true };
    };
}

module.exports = createRestoreCurrentRoom;
