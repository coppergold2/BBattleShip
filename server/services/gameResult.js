const User = require('../models/User');
const Game = require('../models/Game');
const { Player, Computer } = require('./gameSession');

const handleGameEndDB = async (gameRooms, hitter, receiver, gameEndType, roomCode) => {
    const gameRoom = gameRooms[roomCode];
    if (!gameRoom) {
        throw new Error(`Cannot end game in missing room ${roomCode}`);
    }
    if (gameRoom.gameEndPromise) {
        return gameRoom.gameEndPromise;
    }

    const gameEndPromise = (async () => {
        try {
            const gameStartTime = gameRoom.gameStartTime;
            const gameEndTime = new Date();
            const gameDuration = (gameEndTime - gameStartTime) / 1000;
            const winnerPlayer = {
                user: gameRoom.players[hitter] instanceof Player ? hitter : null,
                isComputer: gameRoom.players[hitter] instanceof Computer,
                numHits: gameRoom.players[hitter].numHits,
                numMisses: gameRoom.players[hitter].numMisses
            };
            const loserPlayer = {
                user: gameRoom.players[receiver] instanceof Player ? receiver : null,
                isComputer: gameRoom.players[receiver] instanceof Computer,
                numHits: gameRoom.players[receiver].numHits,
                numMisses: gameRoom.players[receiver].numMisses
            };

            let savedGame = gameRoom.savedGame;
            if (!savedGame) {
                const newGame = new Game({
                    winner: winnerPlayer,
                    loser: loserPlayer,
                    duration: gameDuration,
                    isCompleted: gameEndType === "Complete",
                    createdAt: Date.now()
                });
                savedGame = await newGame.save();
                gameRoom.savedGame = savedGame;
            }

            const updatePromises = [];
            if (gameRoom.players[hitter] instanceof Player) {
                updatePromises.push(
                    User.findByIdAndUpdate(
                        hitter,
                        { $addToSet: { games: savedGame._id } },
                        { returnDocument: 'after' }
                    )
                );
            }
            if (gameRoom.players[receiver] instanceof Player) {
                updatePromises.push(
                    User.findByIdAndUpdate(
                        receiver,
                        { $addToSet: { games: savedGame._id } },
                        { returnDocument: 'after' }
                    )
                );
            }

            await Promise.all(updatePromises);
            return savedGame;
        } catch (error) {
            console.error('Error ending game:', error);
            throw error;
        }
    })();

    gameRoom.gameEndPromise = gameEndPromise;
    try {
        return await gameEndPromise;
    } catch (error) {
        if (gameRoom.gameEndPromise === gameEndPromise) {
            gameRoom.gameEndPromise = null;
        }
        throw error;
    }
}

module.exports = handleGameEndDB;
