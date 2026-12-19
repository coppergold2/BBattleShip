const User = require('../models/User');
const Game = require('../models/Game');
const { Player, Computer } = require('./gameSession');
const { isGuestId } = require('./guestSessions');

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
                user: gameRoom.players[hitter] instanceof Player && !isGuestId(hitter) ? hitter : null,
                isComputer: gameRoom.players[hitter] instanceof Computer,
                isGuest: isGuestId(hitter),
                numHits: gameRoom.players[hitter].numHits,
                numMisses: gameRoom.players[hitter].numMisses
            };
            const loserPlayer = {
                user: gameRoom.players[receiver] instanceof Player && !isGuestId(receiver) ? receiver : null,
                isComputer: gameRoom.players[receiver] instanceof Computer,
                isGuest: isGuestId(receiver),
                numHits: gameRoom.players[receiver].numHits,
                numMisses: gameRoom.players[receiver].numMisses
            };

            let savedGame = gameRoom.savedGame;
            if (!savedGame) {
                const result = {
                    winner: winnerPlayer,
                    loser: loserPlayer,
                    duration: gameDuration,
                    isCompleted: gameEndType === "Complete",
                    createdAt: Date.now()
                };
                const hasAccount = [hitter, receiver].some((id) =>
                    gameRoom.players[id] instanceof Player && !isGuestId(id));
                savedGame = hasAccount ? await new Game(result).save() : result;
                gameRoom.savedGame = savedGame;
                gameRoom.resultWinnerId = hitter;
            }

            const updatePromises = [];
            if (gameRoom.players[hitter] instanceof Player && !isGuestId(hitter)) {
                updatePromises.push(
                    User.findByIdAndUpdate(
                        hitter,
                        { $addToSet: { games: savedGame._id } },
                        { returnDocument: 'after' }
                    )
                );
            }
            if (gameRoom.players[receiver] instanceof Player && !isGuestId(receiver)) {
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
