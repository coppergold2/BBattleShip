const crypto = require('crypto');
const { Computer } = require('../services/gameSession');
const handleGameEndDB = require('../services/gameResult');
const { timestampMessage, createShipLocationMessage } = require('../services/chatMessages');

function recordGameStart(gameRoom) {
    gameRoom.gameStartTime = new Date();
    // Keep each player's private fleet message ordered without adding it to shared chat.
    gameRoom.gameStartPreviousMessage = gameRoom.messages[gameRoom.messages.length - 1] || null;
}

function generateRandomString(length) {
    let array = new Uint8Array(length);
    crypto.randomFillSync(array);
    let result = '';
    for (let i = 0; i < array.length; i++) {
        result += (array[i] % 36).toString(36);
    }
    return result;
}

function registerGameStartHandlers({
    socket, userId, getGameRoom, isRoomMember, isRoomExpiring, isRoomWaiting,
    randomBoatPlacement, notifyOtherSocketsGameClaimed, computerMove, gameRooms, io
}) {
    socket.on("start", () => {
        if (isRoomExpiring() || !isRoomWaiting()) return;
        const gameRoom = getGameRoom();
        if (gameRoom.isSinglePlayer === true && gameRoom.start === false) {
            if (gameRoom.players[userId].numPlaceShip === 5) {
                const opponent = generateRandomString(10);
                gameRoom.players[opponent] = new Computer(opponent);
                gameRoom.players[userId].opponent = opponent;
                gameRoom.turn = userId;
                randomBoatPlacement(gameRoom.roomCode, opponent);
                gameRoom.start = true;
                gameRoom.status = 'in_progress';
                recordGameStart(gameRoom);
                socket.emit("start");
                socket.emit("turn");
                socket.emit("message", timestampMessage(createShipLocationMessage(gameRoom.players[userId].shipLoc), gameRoom.gameStartTime));
            } else {
                socket.emit("not enough ship", "Please place all your ship before starting");
            }
        }
        else if (gameRoom.isSinglePlayer === false && gameRoom.start === false && gameRoom.status === 'waiting') {
            const opponent = gameRoom.players[userId].opponent;
            if (gameRoom.players[userId].numPlaceShip !== 5) {
                socket.emit("not enough ship", "Please place all your ship before starting")
            }
            else if (opponent == null) {
                socket.emit("info", "Waiting for a player to join");
            }
            else if (!gameRoom.players[opponent] || !gameRoom.players[opponent].connected) {
                socket.emit("info", "Your opponent is disconnected. Please wait for them to reconnect.");
            }
            else if (opponent != null && gameRoom.players[opponent].numPlaceShip !== 5) {
                socket.emit("info", "Your opponent is not ready yet, please wait");
            }
            else if (opponent != null && gameRoom.players[opponent].numPlaceShip === 5) {
                gameRoom.start = true;
                gameRoom.status = 'in_progress'
                recordGameStart(gameRoom);
                socket.emit("start");
                socket.emit("message", timestampMessage(createShipLocationMessage(gameRoom.players[userId].shipLoc), gameRoom.gameStartTime));
                io.to(gameRoom.players[opponent].socketId).emit("ostart");
                io.to(gameRoom.players[opponent].socketId).emit("info", "Game has started, it's your opponent's turn")
                socket.emit("turn");
                gameRoom.turn = userId;
            }

        }
    })
    socket.on("restartSinglePlayer", async () => {
        if (!isRoomMember() || isRoomExpiring()) return;
        const gameRoom = getGameRoom();
        if (!gameRoom.isSinglePlayer ||
            !((gameRoom.start && gameRoom.status === 'in_progress') ||
                (!gameRoom.start && gameRoom.status === 'finished'))) return;
        if (gameRoom.start && gameRoom.gameEndPromise) {
            socket.emit("info", "The game result is being saved. Please wait.");
            return;
        }

        const player = gameRoom.players[userId];
        const opponentId = player.opponent;
        if (gameRoom.start) {
            gameRoom.restartInProgress = true;
            try {
                await handleGameEndDB(gameRooms, opponentId, userId, "Quit", gameRoom.roomCode);
            } catch (error) {
                console.error(`Error restarting game in room ${gameRoom.roomCode}:`, error);
                socket.emit("info", "Could not save your loss. Please try restarting again.");
                if (gameRoom.restartComputerMovePending && !gameRoom.savedGame) {
                    setTimeout(() => computerMove(userId, opponentId, gameRoom.roomCode), 500);
                }
                return;
            } finally {
                gameRoom.restartInProgress = false;
                gameRoom.restartComputerMovePending = false;
            }
        }
        for (const playerId of Object.keys(gameRoom.players)) {
            if (playerId !== userId) {
                delete gameRoom.players[playerId];
            }
        }

        player.board = Array(100).fill(0);
        for (const shipPositions of Object.values(player.shipLoc)) {
            shipPositions.forEach((position) => {
                player.board[position] = 1;
            });
        }
        player.numDestroyShip = 0;
        player.numHits = 0;
        player.numMisses = 0;
        player.allHitLocations = [];
        player.activeShip = null;
        player.numPlaceShip = 5;

        player.opponent = null;
        gameRoom.start = false;
        gameRoom.status = 'waiting';
        gameRoom.turn = userId;
        gameRoom.messages = [];
        gameRoom.gameStartTime = null;
        gameRoom.gameStartPreviousMessage = null;
        gameRoom.gameEndPromise = null;
        gameRoom.savedGame = null;
        gameRoom.resultWinnerId = null;

        if (socket.connected) notifyOtherSocketsGameClaimed(gameRoom.roomCode);
        socket.emit("restartGame");
    });
    socket.on("ostart", () => {
        if (isRoomExpiring()) return;
        if (!isRoomMember()) {
            socket.emit("alert", "Join a game before requesting ship locations.");
            return;
        }
        const gameRoom = getGameRoom();
        socket.emit("message", timestampMessage(createShipLocationMessage(gameRoom.players[userId].shipLoc), gameRoom.gameStartTime || undefined))
    })
}

module.exports = registerGameStartHandlers;
