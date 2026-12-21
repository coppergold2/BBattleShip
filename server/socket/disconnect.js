const { findPlayer, setPlayerRoom } = require('../services/guestSessions');
const { createSystemMessage } = require('../services/chatMessages');
const { notifyOpponentStatus } = require('../services/playerConnectionStatus');

function registerDisconnectHandler({
    socket, userId, io, gameRooms, userSockets, getGameRoom, reconnectGracePeriodMs,
    addMessage, notifyReconnectDismissed, deleteGameRoom, notifyFinishedGameAvailable,
    scheduleFinishedRoomExpiry, cleanupFinishedRoomIfUnused, scheduleReconnectExpiry
}) {
    // Read the current room even after asynchronous cleanup.
    socket.on('disconnect', async (reason) => {
        const forceDisconnect = reason === "server namespace disconnect" ||
            reason === "client namespace disconnect" ||
            reason === "server shutting down";

        const ownsGameRoomSocket = userId != null && getGameRoom() != null &&
            gameRooms[getGameRoom().roomCode] === getGameRoom() &&
            getGameRoom().players[userId] != null &&
            !getGameRoom().players[userId].disconnecting &&
            getGameRoom().players[userId].socketId === socket.id;
        if (ownsGameRoomSocket) {
            const opponent = getGameRoom().players[userId].opponent;
            if (forceDisconnect && !getGameRoom().start) {
                getGameRoom().players[userId].disconnecting = true;
                const userIds = getGameRoom().status === 'finished'
                    ? [userId]
                    : !getGameRoom().isSinglePlayer && getGameRoom().players[opponent] &&
                    getGameRoom().players[opponent].connected
                    ? [userId]
                    : Object.keys(getGameRoom().players);
                notifyReconnectDismissed(userIds, getGameRoom().roomCode);
            }
            if (getGameRoom().isSinglePlayer && getGameRoom().start === false) {
                if (forceDisconnect) {
                    const user = await findPlayer(userId);
                    await setPlayerRoom(user, null);
                    deleteGameRoom(getGameRoom().roomCode);
                } else {
                    getGameRoom().players[userId].connected = false;
                    getGameRoom().players[userId].disconnectedAt = Date.now();
                    addMessage(getGameRoom(), createSystemMessage(`Player ${getGameRoom().players[userId].userName} disconnected`));
                }
            }
            else if (getGameRoom().isSinglePlayer && getGameRoom().start === true) {
                if (getGameRoom().players[userId].connected === true) {
                    getGameRoom().players[userId].connected = false;
                    getGameRoom().players[userId].disconnectedAt = Date.now();
                    addMessage(getGameRoom(), createSystemMessage(`Player ${getGameRoom().players[userId].userName} disconnected`));
                }
            }
            else if (getGameRoom().isSinglePlayer === false && getGameRoom().start === false) {
                if (forceDisconnect) {
                    if (getGameRoom().status === 'finished') {
                        const player = getGameRoom().players[userId];
                        player.connected = false;
                        player.disconnectedAt = null;
                        player.disconnecting = false;
                        player.reconnectDisabled = true;
                        player.socketId = null;
                        const message = addMessage(getGameRoom(), createSystemMessage(`Player ${player.userName} left the game.`));
                        if (opponent && getGameRoom().players[opponent] && getGameRoom().players[opponent].connected) {
                            io.to(getGameRoom().players[opponent].socketId).emit("info", `Your opponent ${player.userName} left`);
                            io.to(getGameRoom().players[opponent].socketId).emit("message", message);
                        }
                        notifyOpponentStatus(io, getGameRoom(), player);
                        notifyFinishedGameAvailable(getGameRoom());
                        scheduleFinishedRoomExpiry(getGameRoom());
                        await cleanupFinishedRoomIfUnused(getGameRoom());
                    } else if (opponent && getGameRoom().players[opponent] && getGameRoom().players[opponent].connected === true) {
                        getGameRoom().players[opponent].opponent = null;
                        const message = `Your opponent ${getGameRoom().players[userId].userName} has left`
                        io.to(getGameRoom().players[opponent].socketId).emit("info", message)
                        const chatMessage = addMessage(getGameRoom(), createSystemMessage(`Player ${getGameRoom().players[userId].userName} has left`));
                        io.to(getGameRoom().players[opponent].socketId).emit("message", chatMessage)
                        io.to(getGameRoom().players[opponent].socketId).emit("opponentStatus", {
                            status: 'disconnected', userName: getGameRoom().players[userId].userName
                        });
                        delete getGameRoom().players[userId]
                    } else {
                        deleteGameRoom(getGameRoom().roomCode);
                    }
                    const user = await findPlayer(userId);
                    await setPlayerRoom(user, null);
                }
                else {
                    getGameRoom().players[userId].connected = false;
                    getGameRoom().players[userId].disconnectedAt = Date.now();
                    const message = addMessage(getGameRoom(), createSystemMessage(`Player ${getGameRoom().players[userId].userName} disconnected`));
                    if (opponent && getGameRoom().players[opponent] && getGameRoom().players[opponent].connected &&
                        getGameRoom().players[opponent].socketId) {
                        io.to(getGameRoom().players[opponent].socketId).emit("info",
                            getGameRoom().status === 'finished'
                                ? `Your opponent ${getGameRoom().players[userId].userName} disconnected.`
                                : "Your opponent disconnected while the room was waiting.");
                        io.to(getGameRoom().players[opponent].socketId).emit("message", message);
                    }
                    notifyOpponentStatus(io, getGameRoom(), getGameRoom().players[userId]);
                }
            }
            else if (getGameRoom().isSinglePlayer === false && getGameRoom().start === true) {
                if (getGameRoom().players[userId].connected === true) {
                    getGameRoom().players[userId].connected = false;
                    getGameRoom().players[userId].disconnectedAt = Date.now();
                    const chatMessage = addMessage(getGameRoom(), createSystemMessage(`Player ${getGameRoom().players[userId].userName} disconnected`));
                    notifyOpponentStatus(io, getGameRoom(), getGameRoom().players[userId]);
                    if (getGameRoom().players[opponent].connected === true) {
                        const message = `Your opponent, ${getGameRoom().players[userId].userName}, has been disconnected. You can wait up to five minutes for them to return, or you can quit now and claim the win.`;
                        io.to(getGameRoom().players[opponent].socketId).emit("info", message)
                        io.to(getGameRoom().players[opponent].socketId).emit("opponentDisconnected");
                        io.to(getGameRoom().players[opponent].socketId).emit("message", chatMessage)
                    }
                    else {
                        getGameRoom().firstDisconnect = opponent;
                    }
                }
            }
        }
        const remainingRoom = getGameRoom() && gameRooms[getGameRoom().roomCode];
        const disconnectedPlayer = remainingRoom && remainingRoom.players[userId];
        const isWaitingRoom = remainingRoom && !remainingRoom.start && remainingRoom.status === 'waiting';
        const isInProgress = remainingRoom && remainingRoom.start &&
            remainingRoom.status === 'in_progress' && disconnectedPlayer && disconnectedPlayer.opponent;
        const isFinished = remainingRoom && !remainingRoom.start &&
            remainingRoom.status === 'finished' && remainingRoom.savedGame &&
            disconnectedPlayer && disconnectedPlayer.opponent &&
            !remainingRoom.reconnectDisabled &&
            !disconnectedPlayer.reconnectDisabled;
        if (ownsGameRoomSocket && disconnectedPlayer && !disconnectedPlayer.connected &&
            disconnectedPlayer.disconnectedAt != null &&
            (isWaitingRoom || isInProgress || isFinished)) {
            scheduleReconnectExpiry(getGameRoom());
            if (Date.now() - disconnectedPlayer.disconnectedAt <= reconnectGracePeriodMs) {
                for (const candidate of io.sockets.sockets.values()) {
                    if (candidate.userId === userId && candidate.id !== socket.id) {
                        candidate.emit("reconnectAvailable", {
                            activeElsewhere: false,
                            roomCode: getGameRoom().roomCode,
                            finished: Boolean(isFinished)
                        });
                    }
                }
            }
        }
        const sockets = userSockets.get(userId);
        if (sockets) {
            sockets.delete(socket.id);
            if (sockets.size === 0) {
                userSockets.delete(userId);
                io.emit("userCountUpdate", userSockets.size)
            }
        }
    })
}

module.exports = registerDisconnectHandler;
