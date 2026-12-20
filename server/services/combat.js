const { Player, Computer } = require('./gameSession');
const { ships } = require('./battleshipRules');
const { createCombatMessage } = require('./chatMessages');
const { getRemainingShipLocations } = require('./shipReveal');
const { findLast10GamesForUser, calculateWinRate } = require('./gameStats');
const handleGameEndDB = require('./gameResult');

function createCombatHandlers({ gameRooms, io, addMessage, handleAIDestroy, notifyFinishedGameAvailable, scheduleFinishedRoomExpiry }) {
    const hitMessage = (col, row, player) => {
        return createCombatMessage(player.userName, `hit at row ${row} column ${col}.`, player instanceof Computer);
    }

    const destroyMessage = (shipName, player) => {
        return createCombatMessage(player.userName, `sunk the ${shipName} ship.`, player instanceof Computer);
    }

    const missMessage = (col, row, player) => {
        return createCombatMessage(player.userName, `missed at row ${row} column ${col}.`, player instanceof Computer);
    }

    const checkShip = (opponent, pos, roomCode) => {
        const gameRoom = gameRooms[roomCode]
        if (gameRoom == null || gameRoom.players[opponent] == null) {
            return;
        }
        let shipPosition = [];
        let shipName = "";
        for (let ship in ships) {
            if (gameRoom.players[opponent].shipLoc[ship].includes(pos)) { shipPosition = gameRoom.players[opponent].shipLoc[ship]; shipName = ship; break; }
        }
        let shipDestoryed = true;
        shipPosition.forEach((index) => {
            if (gameRoom.players[opponent].board[index] !== 2) {
                shipDestoryed = false;
            }
        })
        if (shipDestoryed === true) {
            shipPosition.forEach((index) => {
                gameRoom.players[opponent].board[index] = 4
            })
            return [shipName, shipPosition];
        }
        else {
            return "normal";
        }
    }

    const getRowAndColumn = (index) => {
        const numRows = 10; // Number of rows
        const numCols = 10; // Number of columns

        if (index < 0 || index >= numRows * numCols) {
            throw new Error('Index out of bounds');
        }

        const col = Math.floor(index / numCols) + 1; // Row starting from 1
        const row = (index % numCols) + 1; // Column starting from 1

        return { row, col };
    }
    const handleMissComm = ((misser, receiver, pos, roomCode) => {
        const gameRoom = gameRooms[roomCode];
        if (gameRoom == null) {
            return;
        }
        const { row, col } = getRowAndColumn(pos);
        gameRoom.players[misser].numMisses++;
        gameRoom.players[receiver].board[pos] = 3;
        const message = addMessage(gameRoom, missMessage(row, col, gameRoom.players[misser]));
        io.to(gameRoom.roomCode).emit("message", message)
        if (gameRoom.players[misser] instanceof Computer) {
            io.to(gameRoom.players[receiver].socketId).emit("omiss", pos, gameRoom.players[misser].numMisses)  // gameRoom.players[receiver].socketId
            // io.to.emit("turn")
        }
        else if (gameRoom.players[misser] instanceof Player) {
            io.to(gameRoom.players[misser].socketId).emit('miss', pos, gameRoom.players[misser].numMisses);
            if (gameRoom.players[receiver] instanceof Player) {
                io.to(gameRoom.players[receiver].socketId).emit("omiss", pos, gameRoom.players[misser].numMisses);
                io.to(gameRoom.players[receiver].socketId).emit("turn");
            }
        }
        gameRoom.turn = receiver;
    })

    const handleHitComm = ((hitter, receiver, pos, roomCode) => {
        const gameRoom = gameRooms[roomCode];
        if (gameRoom == null) {
            return;
        }
        gameRoom.players[receiver].board[pos] = 2;
        gameRoom.players[hitter].numHits++;
        const { row, col } = getRowAndColumn(pos);
        const message = addMessage(gameRoom, hitMessage(row, col, gameRoom.players[hitter]));
        io.to(gameRoom.roomCode).emit("message", message)
        if (gameRoom.players[receiver] instanceof Player) {
            io.to(gameRoom.players[receiver].socketId).emit("ohit", pos, gameRoom.players[hitter].numHits)
        }
        if (gameRoom.players[hitter] instanceof Computer) {
            gameRoom.players[hitter].hitLocs.push(pos)
        }
        if (gameRoom.players[hitter] instanceof Player) {
            gameRoom.players[hitter].allHitLocations.push(pos);
            io.to(gameRoom.players[hitter].socketId).emit('hit', pos, gameRoom.players[hitter].numHits); //gameRoom.players[hitter].socketId
        }
    })

    const handleDestroyComm = async (hitter, receiver, pos, roomCode) => {
        const gameRoom = gameRooms[roomCode];
        if (gameRoom == null) {
            return;
        }
        const result = checkShip(receiver, pos, roomCode);
        if (result !== "normal") {
            gameRoom.players[hitter].numDestroyShip++;
            const message = addMessage(gameRoom, destroyMessage(result[0], gameRoom.players[hitter]));
            io.to(gameRoom.roomCode).emit("message", message)
            if (gameRoom.players[hitter] instanceof Player) {
                io.to(gameRoom.players[hitter].socketId).emit("destroy", result);
            }
            if (gameRoom.players[hitter].numDestroyShip === 5) {
                await handleGameEndDB(gameRooms, hitter, receiver, 'Complete', roomCode)
                if (gameRoom.players[hitter] instanceof Player) {
                    const games = await findLast10GamesForUser(hitter);
                    const allGameStats = await calculateWinRate(hitter)
                    io.to(gameRoom.players[hitter].socketId).emit("win", "You win !", games, allGameStats);

                    //gameRoom.players[hitter].mode = "";
                }
                if (gameRoom.players[receiver] instanceof Player) {
                    const games = await findLast10GamesForUser(receiver)
                    const allGameStats = await calculateWinRate(receiver)
                    io.to(gameRoom.players[receiver].socketId).emit(
                        "owin",
                        getRemainingShipLocations(gameRoom.players[receiver].allHitLocations, gameRoom.players[hitter].shipLoc),
                        games,
                        allGameStats
                    );
                    //gameRoom.players[hitter].mode = "";
                }
                // if (gameRoom.players[hitter] instanceof Player && gameRoom.players[receiver] instanceof Player) {
                //     connectedMPClients -= 2; // did this so that other players can play multiplayer since only two at a time
                //     // need to reset hitter and receiver or should I do it when they press home ? 
                // }
                gameRoom.start = false;
                gameRoom.status = 'finished';
                notifyFinishedGameAvailable(gameRoom);
                scheduleFinishedRoomExpiry(gameRoom);
            }
            else if (gameRoom.players[hitter] instanceof Computer) {
                handleAIDestroy(hitter, result, roomCode)
            }
        }

    }

    return { handleMissComm, handleHitComm, handleDestroyComm };
}

module.exports = createCombatHandlers;
