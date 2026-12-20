const { findPlayer, setPlayerRoom, isGuestId, getActiveGuest, allowGuestAction } = require('../services/guestSessions');
const { createGameSession, Player } = require('../services/gameSession');
const { getOpponentStatus, notifyOpponentStatus } = require('../services/playerConnectionStatus');

// Search for a room waiting for a second player
function findOpenRoom(gameRooms) {
    for (const roomCode in gameRooms) {
        const gameRoom = gameRooms[roomCode];
        const [player] = Object.values(gameRoom.players);
        if (!gameRoom.isSinglePlayer && Object.keys(gameRoom.players).length === 1 && gameRoom.status === 'waiting' && player.connected) {
            return { roomCode, gameId: gameRoom.gameId };
        }
    }
    return null;
}

function registerGameRequestHandlers({
    socket, userId, io, gameRooms, gameStartOperations, getGameRoom, setGameRoom,
    abandonExistingGame, notifyOtherSocketsGameClaimed
}) {
    const startRequestedGame = async (mode, confirmedRoomCode = null) => {
        if (mode !== 'singleplayer' && mode !== 'multiplayer') {
            socket.emit("startGameError", "Please choose a valid game mode.");
            return;
        }
        if (isGuestId(userId) && !allowGuestAction(userId, 'start', 10, 60000)) {
            socket.emit("startGameError", "Too many game requests. Please try again later.");
            return;
        }
        if (gameStartOperations.has(userId)) {
            socket.emit("startGameError", "A game request is already being processed. Please wait.");
            return;
        }

        gameStartOperations.add(userId);
        try {
            const user = await findPlayer(userId);
            if (!user) {
                socket.emit("logout");
                return;
            }

            const currentRoom = user.currGameRoom && gameRooms[user.currGameRoom];
            const currentPlayer = currentRoom && currentRoom.players[userId];
            if (currentPlayer) {
                if (currentPlayer.disconnecting) {
                    socket.emit("startGameError", "Your previous game is still closing. Please try again in a moment.");
                    return;
                }
                if (confirmedRoomCode !== currentRoom.roomCode) {
                    const ownerSocket = currentPlayer.connected && currentPlayer.socketId
                        ? io.sockets.sockets.get(currentPlayer.socketId)
                        : null;
                    socket.emit("gameStartConfirmationRequired", {
                        mode,
                        roomCode: currentRoom.roomCode,
                        activeElsewhere: Boolean(ownerSocket && ownerSocket.id !== socket.id),
                        inProgress: currentRoom.start && currentRoom.status === 'in_progress'
                    });
                    return;
                }
                const abandoned = await abandonExistingGame(user, currentRoom, currentPlayer);
                if (!abandoned) {
                    socket.emit("startGameError", "Your previous game is still closing. Please try again in a moment.");
                    return;
                }
            } else if (confirmedRoomCode) {
                socket.emit("startGameError", "Your previous game has already changed. Please try again.");
                return;
            } else if (user.currGameRoom) {
                await setPlayerRoom(user, null);
            }

            if (isGuestId(userId) && (!getActiveGuest(userId) || !socket.connected)) {
                return;
            }
            if (mode === 'singleplayer') {
                const { roomCode } = createGameSession(gameRooms, {
                    isSinglePlayer: true,
                    playerId: userId,
                    socketId: socket.id,
                    userName: user.userName
                });
                setGameRoom(gameRooms[roomCode]);
                socket.data.roomCode = roomCode;
                socket.join(roomCode);
                await setPlayerRoom(user, roomCode);
                notifyOtherSocketsGameClaimed(roomCode);
                socket.emit("singleplayer");
                return;
            }

            let { roomCode } = findOpenRoom(gameRooms) || {};
            if (!roomCode) {
                ({ roomCode } = createGameSession(gameRooms, {
                    isSinglePlayer: false,
                    playerId: userId,
                    socketId: socket.id,
                    userName: user.userName
                }));
                setGameRoom(gameRooms[roomCode]);
            } else {
                setGameRoom(gameRooms[roomCode]);
                const gameRoom = getGameRoom();
                gameRoom.players[userId] = new Player(userId, user.userName, socket.id);
                for (const playerId in gameRoom.players) {
                    if (Object.prototype.hasOwnProperty.call(gameRoom.players, playerId) &&
                        playerId !== userId) {
                        gameRoom.players[userId].opponent = playerId;
                        gameRoom.players[playerId].opponent = userId;
                        io.to(gameRoom.players[playerId].socketId).emit("info", `Player ${user.userName} has joined`);
                    }
                }
            }
            await setPlayerRoom(user, roomCode);
            socket.data.roomCode = roomCode;
            socket.join(roomCode);
            notifyOtherSocketsGameClaimed(roomCode);
            socket.emit("multiplayer");
            const gameRoom = getGameRoom();
            const player = gameRoom.players[userId];
            socket.emit("opponentStatus", getOpponentStatus(gameRoom, player));
            notifyOpponentStatus(io, gameRoom, player);
            if (Object.keys(gameRoom.players).length === 2) {
                const opponentId = gameRoom.players[userId].opponent;
                socket.emit("info", `You have joined a game room with player ${gameRoom.players[opponentId].userName}`);
            }
        } catch (error) {
            console.error(`Error starting ${mode} game for user ${userId}:`, error);
            socket.emit("startGameError", "The game could not be started. Please try again.");
        } finally {
            gameStartOperations.delete(userId);
        }
    };

    socket.on("requestGameStart", (mode) => {
        startRequestedGame(mode);
    });
    socket.on("abandonGameAndStart", (request = {}) => {
        const { mode, roomCode } = request || {};
        startRequestedGame(mode, roomCode);
    });
}

module.exports = registerGameRequestHandlers;
