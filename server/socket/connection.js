const User = require('../models/User');
const { Player } = require('../services/gameSession');
const { findLast10GamesForUser, calculateWinRate } = require('../services/gameStats');
const { MAX_CHAT_LENGTH, createPlayerMessage, isValidChatMessage } = require('../services/chatMessages');
const createReconnectExpiryScheduler = require('../services/reconnectExpiry');
const registerShipPlacementHandlers = require('./shipPlacement');
const registerGameStartHandlers = require('./gameStart');
const registerGameRequestHandlers = require('./gameRequest');
const registerAttackHandler = require('./attack');
const registerGameExitHandlers = require('./gameExit');
const registerDisconnectHandler = require('./disconnect');
const createRestoreCurrentRoom = require('./restoreGame');
const registerReconnectHandlers = require('./reconnect');
const createAbandonExistingGame = require('./abandonGame');
const { findPlayer, isGuestId, getActiveGuest, allowGuestAction } = require('../services/guestSessions');

function createConnectionHandler({
    io, gameRooms, userSockets, gameStartOperations, reconnectExpiryTimers, reconnectGracePeriodMs,
    clearReconnectExpiryTimer, deleteGameRoom, notifyReconnectDismissed,
    notifyFinishedGameAvailable, scheduleFinishedRoomExpiry, cleanupFinishedRoomIfUnused,
    addMessage, randomBoatPlacement, width, handleHitComm, handleMissComm,
    handleDestroyComm, computerMove
}) {
    return async (socket) => {
        let gameRoom;
        const userId = socket.userId;
        if (isGuestId(userId)) {
            const expiryTimer = setTimeout(() => {
                socket.emit('logout');
                socket.disconnect(true);
            }, Math.max(0, socket.guestExpiresAt - Date.now()));
            socket.on('disconnect', () => clearTimeout(expiryTimer));
            socket.use((packet, next) => {
                if (!getActiveGuest(userId)) {
                    socket.emit('logout');
                    socket.disconnect(true);
                    return;
                }
                if (!allowGuestAction(userId, 'events', 200, 10000)) {
                    socket.emit('alert', 'Too many requests. Your guest connection has been closed.');
                    socket.disconnect(true);
                    return;
                }
                next();
            });
        }
        const isRoomMember = () => Boolean(
            gameRoom && gameRooms[gameRoom.roomCode] === gameRoom &&
            gameRoom.players[userId] && !gameRoom.players[userId].disconnecting &&
            gameRoom.players[userId].socketId === socket.id
        );
        const isRoomExpiring = () => Boolean(gameRoom &&
            (gameRoom.reconnectExpiryInProgress || gameRoom.restartInProgress));
        const isRoomWaiting = () => Boolean(
            isRoomMember() && !gameRoom.start && gameRoom.status === 'waiting'
        );

        const notifyOtherSocketsGameClaimed = (roomCode) => {
            for (const candidate of io.sockets.sockets.values()) {
                if (candidate.userId === userId && candidate.id !== socket.id) {
                    candidate.emit("reconnectClaimed", {
                        roomCode,
                        finished: gameRooms[roomCode] && gameRooms[roomCode].status === 'finished'
                    });
                }
            }
        };

        const emitLoginRestore = async (message = "Select Your Mode", shouldEmit = () => true) => {
            const user = await findPlayer(userId);
            if (!user) {
                socket.emit("logout");
                return;
            }
            const games = await findLast10GamesForUser(userId);
            const allGameStats = await calculateWinRate(userId);
            if (shouldEmit()) {
                socket.emit("restoreLogin", userId, user.userName, games, allGameStats, message);
            }
        };

        const reportLoginRestoreError = (error) => {
            console.error(`Error restoring login for user ${userId}:`, error);
            socket.emit("restoreLoginError", "Could not restore your account status. Please refresh and try again.");
        };
        const reportReconnectError = (error) => {
            console.error(`Error reconnecting game for user ${userId}:`, error);
            socket.emit("reconnectError", "Could not reconnect to your game. Please try again.");
        };

        let scheduleReconnectExpiry;
        const rescheduleRoomReconnectExpiry = (currentRoom) => {
            if (!currentRoom || !scheduleReconnectExpiry) {
                return;
            }
            const hasDisconnectedPlayer = Object.values(currentRoom.players).some((player) =>
                player instanceof Player && !player.connected &&
                !player.disconnecting && player.disconnectedAt != null
            );
            if (hasDisconnectedPlayer) {
                scheduleReconnectExpiry(currentRoom);
            } else {
                clearReconnectExpiryTimer(currentRoom.roomCode);
            }
        };

        const restoreCurrentRoom = createRestoreCurrentRoom({
            socket,
            userId,
            io,
            gameRooms,
            setGameRoom: (room) => { gameRoom = room; },
            reconnectGracePeriodMs,
            rescheduleRoomReconnectExpiry,
            notifyOtherSocketsGameClaimed,
            addMessage
        });

        if (userSockets.has(userId)) {
            userSockets.get(userId).add(socket.id);
            socket.emit("userCountUpdate", userSockets.size);
        } else {
            userSockets.set(userId, new Set([socket.id]));
            io.emit("userCountUpdate", userSockets.size)
        }

        socket.on('heartbeat', async () => {
            if (userId && !isGuestId(userId)) {
                try {
                    await User.updateOne({ _id: userId }, { $set: { lastSeen: new Date() } });
                } catch (error) {
                    console.error(`Error updating heartbeat for user ${userId}:`, error);
                }
            }
        });
        const handleLoginRestore = registerReconnectHandlers({
            socket,
            userId,
            io,
            gameRooms,
            restoreCurrentRoom,
            emitLoginRestore,
            reportLoginRestoreError,
            reportReconnectError,
            reconnectGracePeriodMs
        });
        const abandonExistingGame = createAbandonExistingGame({
            socket,
            userId,
            io,
            gameRooms,
            setGameRoom: (room) => { gameRoom = room; },
            reconnectGracePeriodMs,
            clearReconnectExpiryTimer,
            notifyReconnectDismissed,
            deleteGameRoom,
            notifyFinishedGameAvailable,
            scheduleFinishedRoomExpiry,
            cleanupFinishedRoomIfUnused,
            rescheduleRoomReconnectExpiry,
            scheduleReconnectExpiry: (room, delay) => scheduleReconnectExpiry(room, delay),
            addMessage
        });

        scheduleReconnectExpiry = createReconnectExpiryScheduler({
            gameRooms,
            reconnectExpiryTimers,
            reconnectGracePeriodMs,
            clearReconnectExpiryTimer,
            scheduleFinishedRoomExpiry,
            abandonExistingGame,
            deleteGameRoom,
            cleanupFinishedRoomIfUnused,
            rescheduleRoomReconnectExpiry
        });

        registerGameRequestHandlers({
            socket,
            userId,
            io,
            gameRooms,
            gameStartOperations,
            getGameRoom: () => gameRoom,
            setGameRoom: (room) => { gameRoom = room; },
            abandonExistingGame,
            notifyOtherSocketsGameClaimed
        });
        registerShipPlacementHandlers({
            socket,
            userId,
            getGameRoom: () => gameRoom,
            isRoomExpiring,
            isRoomWaiting,
            randomBoatPlacement
        });
        registerGameStartHandlers({
            socket,
            userId,
            getGameRoom: () => gameRoom,
            isRoomMember,
            isRoomExpiring,
            isRoomWaiting,
            randomBoatPlacement,
            notifyOtherSocketsGameClaimed,
            computerMove,
            gameRooms,
            io
        });
        registerAttackHandler({
            socket,
            userId,
            getGameRoom: () => gameRoom,
            isRoomMember,
            isRoomExpiring,
            width,
            handleHitComm,
            handleMissComm,
            handleDestroyComm,
            computerMove
        });
        socket.on('message', (message) => {
            if (isRoomExpiring()) return;
            if (!isRoomMember()) {
                socket.emit("alert", "Join a game before sending messages.");
                return;
            }
            if (isGuestId(userId) && !allowGuestAction(userId, 'chat', 10, 10000)) {
                socket.emit("alert", "Too many messages. Please wait before sending another.");
                return;
            }
            if (!isValidChatMessage(message)) {
                socket.emit("alert", `Message must be non-empty text of at most ${MAX_CHAT_LENGTH} characters.`);
                return;
            }
            const chatMessage = addMessage(gameRoom, createPlayerMessage(gameRoom.players[userId].userName, message));
            io.to(gameRoom.roomCode).emit("message", chatMessage)
        });
        registerDisconnectHandler({
            socket,
            userId,
            io,
            gameRooms,
            userSockets,
            getGameRoom: () => gameRoom,
            reconnectGracePeriodMs,
            addMessage,
            notifyReconnectDismissed,
            deleteGameRoom,
            notifyFinishedGameAvailable,
            scheduleFinishedRoomExpiry,
            cleanupFinishedRoomIfUnused,
            scheduleReconnectExpiry
        });

        registerGameExitHandlers({
            socket,
            userId,
            io,
            gameRooms,
            getGameRoom: () => gameRoom,
            setGameRoom: (room) => { gameRoom = room; },
            isRoomExpiring,
            addMessage,
            notifyReconnectDismissed,
            deleteGameRoom,
            notifyFinishedGameAvailable,
            scheduleFinishedRoomExpiry,
            cleanupFinishedRoomIfUnused
        });
        if (socket.recovered) {
            try {
                const restoreResult = await restoreCurrentRoom();
                if (!restoreResult.restored && socket.connected) {
                    if (socket.data.roomCode) {
                        socket.leave(socket.data.roomCode);
                        socket.data.roomCode = null;
                    }
                    await handleLoginRestore("Reconnected", restoreResult);
                }
            } catch (error) {
                reportLoginRestoreError(error);
            }
        }
    };
}

module.exports = createConnectionHandler;
