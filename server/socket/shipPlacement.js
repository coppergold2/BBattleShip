const { ships, getShipPlacement, isShipVertical, isValidShipPlacement } = require('../services/battleshipRules');

function registerShipPlacementHandlers({ socket, userId, getGameRoom, isRoomExpiring, isRoomWaiting, randomBoatPlacement }) {
    socket.on("random", () => {
        if (!isRoomExpiring() && isRoomWaiting()) {
            const gameRoom = getGameRoom();
            randomBoatPlacement(socket.data.roomCode, userId);
            gameRoom.players[userId].numPlaceShip = 5;
            socket.emit("randomresult", gameRoom.players[userId].shipLoc);
        }
    })
    socket.on("flip", () => {
        if (isRoomExpiring() || !isRoomWaiting()) return;
        const gameRoom = getGameRoom();
        gameRoom.players[userId].isFlipped = !gameRoom.players[userId].isFlipped;
        socket.emit("flip", gameRoom.players[userId].isFlipped)
    })
    socket.on("selectShip", (shipName) => {
        if (isRoomExpiring() || !isRoomWaiting()) return;
        const gameRoom = getGameRoom();
        if (typeof shipName !== 'string' || !Object.prototype.hasOwnProperty.call(ships, shipName)) {
            socket.emit("alert", "Invalid ship name.");
            return;
        }
        if (gameRoom.players[userId].shipLoc[shipName].length === 0) {
            if (gameRoom.players[userId].activeShip === shipName) {
                gameRoom.players[userId].activeShip = null;
            }
            else {
                gameRoom.players[userId].activeShip = shipName;
            }
            socket.emit("selectShip", gameRoom.players[userId].activeShip)
        }
        else {
            socket.emit("alert", "This ship is already placed, your game is potentially modified illegally, consider refreshing the page");
        }
    })
    socket.on("shipPlacement", (location) => {
        if (isRoomExpiring() || !isRoomWaiting()) return;
        const gameRoom = getGameRoom();
        if (gameRoom.players[userId].activeShip == null || gameRoom.players[userId].shipLoc[gameRoom.players[userId].activeShip].length !== 0) {
            socket.emit("alert", "This ship is already placed on the board or the ship has not been selected, and your game is potentially modified illegally, consider refreshing the page")
        }
        else {
            const shipSize = ships[gameRoom.players[userId].activeShip];
            const isLocationOccupied = (loc) => gameRoom.players[userId].board[loc] === 1;
            const result = getShipPlacement(
                location,
                gameRoom.players[userId].isFlipped,
                shipSize
            );
            if (result && result.every((cell) => !isLocationOccupied(cell))) {
                result.forEach((element) => {
                    gameRoom.players[userId].board[element] = 1
                })
                gameRoom.players[userId].shipLoc[gameRoom.players[userId].activeShip] = result;
                gameRoom.players[userId].numPlaceShip++;
                socket.emit("shipPlacement", result, gameRoom.players[userId].activeShip);
                gameRoom.players[userId].activeShip = null;
            }
            else {
                socket.emit("shipPlacementRejected", "This ship cannot be placed here.")
            }
        }
    })
    socket.on("shipReplacement", (shipName, index) => {
        if (isRoomExpiring() || !isRoomWaiting()) return;
        const gameRoom = getGameRoom();
        if (typeof shipName !== 'string' || !Object.prototype.hasOwnProperty.call(ships, shipName)) {
            socket.emit("alert", "Invalid ship name.");
            return;
        }
        if (gameRoom.players[userId].shipLoc[shipName].length === 0) {
            socket.emit("alert", "There is an issue with ship replacement, your game is potentially modified illegally, consider refreshing the page")
            socket.emit("selectShip", null);
        }
        else {
            const shipLocations = gameRoom.players[userId].shipLoc[shipName];
            gameRoom.players[userId].isFlipped = isShipVertical(shipLocations);
            socket.emit("flip", gameRoom.players[userId].isFlipped);
            shipLocations.forEach((element) => {
                gameRoom.players[userId].board[element] = 0;
            })
            gameRoom.players[userId].activeShip = shipName;
            socket.emit("selectShip", gameRoom.players[userId].activeShip)
            socket.emit("shipReplacement", shipLocations, shipName, index);
            gameRoom.players[userId].shipLoc[shipName] = [];
            gameRoom.players[userId].numPlaceShip--;
        }
    })

    socket.on('command', (commandString) => {
        try {
            if (isRoomExpiring() || !isRoomWaiting()) return;
            const gameRoom = getGameRoom();

            const command = JSON.parse(commandString);
            if (isValidShipPlacement(command)) {
                gameRoom.players[userId].shipLoc = command;
                gameRoom.players[userId].board = Array(100).fill(0);
                for (const ship in command) {
                    if (command.hasOwnProperty(ship)) {
                        command[ship].forEach((position) => {
                            gameRoom.players[userId].board[position] = 1;
                        });
                    }
                }
                gameRoom.players[userId].numPlaceShip = 5;
                socket.emit("randomresult", gameRoom.players[userId].shipLoc);
            } else {
                socket.emit('alert', 'Invalid command format');
            }
        } catch (e) {
            socket.emit('error', 'Invalid JSON format');
        }
    })
}

module.exports = registerShipPlacementHandlers;
