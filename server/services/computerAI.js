const { ships, checkAdjacentCells } = require('./battleshipRules');

function createComputerAI({ gameRooms, io, handleMissComm, handleHitComm, handleDestroyComm }) {
    const reportInvalidTarget = (gameRoom, player, roomCode) => {
        console.error(`Cannot make computer move: invalid targeting state in room ${roomCode}.`);
        io.to(gameRoom.players[player].socketId).emit("alert", "The AI could not continue. Please start a new game.");
    };

    function getRandomIndexWithOneValue(computer, roomCode) {
        const gameRoom = gameRooms[roomCode]
        if (gameRoom == null) {
            return;
        }
        let nextHitLocations = checkMostValueableHit(gameRoom.players[computer].maxPossHitLocations, gameRoom.players[computer].maxPossHitLocations, gameRoom.players[computer].opponentShipRemain['maxSizeShip'], gameRoom.players[computer].numMisses, gameRoom.players[computer].opponentShipRemain['minSizeShip'])
        nextHitLocations = checkMinAllDirection(nextHitLocations, gameRoom.players[computer].maxPossHitLocations, gameRoom.players[computer].opponentShipRemain['maxSizeShip'])
        const randomIndex = Math.floor(Math.random() * nextHitLocations.length);

        return nextHitLocations[randomIndex];
    }

    const handleAIMiss = (computer, player, roomCode) => {
        const gameRoom = gameRooms[roomCode]
        if (gameRoom == null) {
            return;
        }
        if (gameRoom.players[computer].possHitDirections.some(element => element !== -1)) {  // if the next hit positions has already been calculated aka if this is followed by a previous hit
            gameRoom.players[computer].possHitDirections[gameRoom.players[computer].curHitDirection] = -1;
            if (gameRoom.players[computer].firstTimeHitNewShip === false) {
                switch (gameRoom.players[computer].curHitDirection) {
                    case 0:
                        if (gameRoom.players[computer].possHitDirections[2] !== -1) {
                            gameRoom.players[computer].curHitDirection = 2;
                        }
                        break;
                    case 1:
                        if (gameRoom.players[computer].possHitDirections[3] !== -1) {
                            gameRoom.players[computer].curHitDirection = 3;
                        }
                        break;
                    case 2:
                        if (gameRoom.players[computer].possHitDirections[0] !== -1) {
                            gameRoom.players[computer].curHitDirection = 0;
                        }
                        break;
                    case 3:
                        if (gameRoom.players[computer].possHitDirections[1] !== -1) {
                            gameRoom.players[computer].curHitDirection = 1;
                        }
                        break;
                    default:
                        reportInvalidTarget(gameRoom, player, roomCode);
                        return false;
                }
            }
            if (gameRoom.players[computer].possHitDirections[gameRoom.players[computer].curHitDirection] === -1 || gameRoom.players[computer].firstTimeHitNewShip === true) {
                gameRoom.players[computer].curHitDirection = pickDirection(gameRoom.players[computer].possHitDirections)
            }
        }
        else {
            checkPossHitLocs(computer, roomCode)
            io.to(gameRoom.players[player].socketId).emit("updatePossHitLocation", [...gameRoom.players[computer].maxPossHitLocations]);
        }
    }

    const handleAIHit = (computer, player, loc, roomCode) => {
        const gameRoom = gameRooms[roomCode]
        if (gameRoom == null) {
            return;
        }
        if (!gameRoom.players[computer].possHitDirections.some(element => element !== -1)) {   // if it contains all -1
            gameRoom.players[computer].possHitDirections = checkAdjacentCells(loc, gameRoom.players[computer].possHitLocations, gameRoom.players[computer].opponentShipRemain.minSizeShip, true, gameRoom.players[computer].hitLocs);
            gameRoom.players[computer].curHitDirection = pickDirection(gameRoom.players[computer].possHitDirections);
            gameRoom.players[computer].firstTimeHitNewShip = true;
        }
        else if (gameRoom.players[computer].curHitDirection != null) {   // if some of the possHitDirections is not -1 and curHitDirection is not null ?
            gameRoom.players[computer].firstTimeHitNewShip = false;
            const cols = 10;
            switch (gameRoom.players[computer].curHitDirection) {
                case 0:
                    if (loc - cols >= 0 && gameRoom.players[computer].possHitLocations.has(loc - cols)) {
                        gameRoom.players[computer].possHitDirections[0] = loc - cols
                    }
                    else {
                        gameRoom.players[computer].possHitDirections[0] = -1;
                        if (gameRoom.players[computer].possHitDirections[2] !== -1) {
                            gameRoom.players[computer].curHitDirection = 2;
                        }
                    }
                    break;
                case 1:
                    if (loc % cols !== 0 && gameRoom.players[computer].possHitLocations.has(loc - 1)) {
                        gameRoom.players[computer].possHitDirections[1] = loc - 1
                    }
                    else {
                        gameRoom.players[computer].possHitDirections[1] = -1;
                        if (gameRoom.players[computer].possHitDirections[3] !== -1) {
                            gameRoom.players[computer].curHitDirection = 3
                        }
                    }
                    break;
                case 2:
                    if (loc + cols < 100 && gameRoom.players[computer].possHitLocations.has(loc + cols)) {
                        gameRoom.players[computer].possHitDirections[2] = loc + cols
                    }
                    else {
                        gameRoom.players[computer].possHitDirections[2] = -1;
                        if (gameRoom.players[computer].possHitDirections[0] !== -1) {
                            gameRoom.players[computer].curHitDirection = 0;
                        }
                    }
                    break;
                case 3:
                    if ((loc + 1) % cols !== 0 && gameRoom.players[computer].possHitLocations.has(loc + 1)) {
                        gameRoom.players[computer].possHitDirections[3] = loc + 1
                    }
                    else {
                        gameRoom.players[computer].possHitDirections[3] = -1;
                        if (gameRoom.players[computer].possHitDirections[1] !== -1) {
                            gameRoom.players[computer].curHitDirection = 1;
                        }
                    }
                    break;
                default:
                    reportInvalidTarget(gameRoom, player, roomCode);
                    return false;
            }
            if (gameRoom.players[computer].possHitDirections[gameRoom.players[computer].curHitDirection] === -1) {
                gameRoom.players[computer].curHitDirection = pickDirection(gameRoom.players[computer].possHitDirections)
            }
        }
    }

    const handleAIDestroy = (computer, destroyShip, roomCode) => {
        const gameRoom = gameRooms[roomCode];
        if (gameRoom == null) {
            return;
        }
        removeDestroyShipLoc(computer, destroyShip[1], roomCode);
        gameRoom.players[computer].curHitDirection = null;
        gameRoom.players[computer].possHitDirections = [-1, -1, -1, -1]
        // need to update the minSizeShip
        gameRoom.players[computer].opponentShipRemain[destroyShip[0]] = 0;
        let minSize = 5;
        let maxSize = 2;
        for (const shipName in ships) {
            if (gameRoom.players[computer].opponentShipRemain[shipName] === 1) {
                if (ships[shipName] < minSize) {
                    minSize = ships[shipName]
                }
                if (ships[shipName] > maxSize) {
                    maxSize = ships[shipName];
                }
            }
        }
        gameRoom.players[computer].opponentShipRemain['minSizeShip'] = minSize;
        gameRoom.players[computer].opponentShipRemain['maxSizeShip'] = maxSize;

        if (gameRoom.players[computer].hitLocs.length !== 0) {
            gameRoom.players[computer].possHitDirections = checkAdjacentCells(gameRoom.players[computer].hitLocs[0], gameRoom.players[computer].possHitLocations, gameRoom.players[computer].opponentShipRemain.minSizeShip, true, gameRoom.players[computer].hitLocs);
            gameRoom.players[computer].curHitDirection = pickDirection(gameRoom.players[computer].possHitDirections);
            gameRoom.players[computer].firstTimeHitNewShip = true;
        }
        else {
            gameRoom.players[computer].maxPossHitLocations = "reset"
            checkPossHitLocs(computer, roomCode)
        }
    }
    const checkMinAllDirection = (nextHitLocations, possHitLocations, minSizeShip) => {
        const countDirctionLocation = { 0: [], 1: [], 2: [], 3: [], 4: [] }
        let temp = 1
        let count = 0
        for (let loc of nextHitLocations) {
            while (temp <= minSizeShip) {   // check west
                if (temp === minSizeShip) {
                    count++;
                    temp = 1;
                    break;
                }
                else {
                    if ((loc - temp + 1) % 10 !== 0 && possHitLocations.has(loc - temp)) {
                        temp += 1;
                    }
                    else {
                        temp = 1
                        break;
                    }
                }
            }
            while (temp <= minSizeShip) { // check east
                if (temp === minSizeShip) {
                    count++;
                    temp = 1;
                    break;
                }
                else {
                    if ((loc + temp) % 10 !== 0 && possHitLocations.has(loc + temp)) {
                        temp += 1;
                    }
                    else {
                        temp = 1;
                        break;
                    }
                }
            }
            while (temp <= minSizeShip) { // check north
                if (temp === minSizeShip) {
                    count++;
                    temp = 1;
                    break;
                }
                else {
                    if (((loc - (temp * 10)) >= 0 && possHitLocations.has(loc - (temp * 10)))) {
                        temp += 1;
                    }
                    else {
                        temp = 1;
                        break;
                    }
                }
            }

            while (temp <= minSizeShip) { // check south
                if (temp === minSizeShip) {
                    count++;
                    temp = 1;
                    break;
                }
                else {
                    if (((loc + (temp * 10)) < 100) && possHitLocations.has(loc + (temp * 10))) {
                        temp += 1;
                    }
                    else {
                        temp = 1;
                        break
                    }
                }
            }
            countDirctionLocation[count].push(loc);
            temp = 1;
            count = 0;
        }

        let pickNum = pickNumber(countDirctionLocation);
        return countDirctionLocation[pickNum];
    }

    const checkMostValueableHit = (nextHitLocations, possHitLocations, maxSizeShip, totalMisses, minSizeShip) => {
        let mostEliminate = 0;
        let mostELocations = new Set();
        let tempPossHitLocations = new Set(possHitLocations);
        for (let pos of nextHitLocations) {
            tempPossHitLocations.delete(pos);
            for (let loc of tempPossHitLocations) {
                const result = checkAdjacentCells(loc, tempPossHitLocations, maxSizeShip, false, []);
                if (result === false) {
                    tempPossHitLocations.delete(loc);
                }
            }
            let diffSize = possHitLocations.size - tempPossHitLocations.size;
            if (diffSize >= mostEliminate) {
                if (diffSize === mostEliminate) {
                    mostELocations.add(pos)
                }
                else {
                    mostEliminate = diffSize;
                    mostELocations = new Set([pos])
                }
            }
            tempPossHitLocations = new Set(possHitLocations)
        }
        if ((maxSizeShip === 2 && mostEliminate > 2) || minSizeShip > 2 || totalMisses >= 30) {
            return [...mostELocations]
        }
        return nextHitLocations;
    }

    function pickNumber(countDirectionLocation) {

        let probabilities = [
            { number: 4, probability: 60 },
            { number: 3, probability: 30 },
            { number: 2, probability: 7 },
            { number: 1, probability: 2 },
            { number: 0, probability: 1 }
        ];

        // Filter out numbers with empty arrays
        probabilities = probabilities.filter(item => countDirectionLocation[item.number].length > 0);

        // Calculate the sum of the remaining probabilities
        const totalProbability = probabilities.reduce((sum, item) => sum + item.probability, 0);

        // Normalize the probabilities to sum to 100%
        probabilities.forEach(item => {
            item.probability = (item.probability / totalProbability) * 100;
        });

        // Create the weighted array based on the adjusted probabilities
        const weightedArray = probabilities.flatMap(item => Array(Math.round(item.probability)).fill(item.number));
        const randomIndex = Math.floor(Math.random() * weightedArray.length);

        return weightedArray[randomIndex];
    }

    const pickDirection = (possHitDirections) => {
        const numDirRemain = possHitDirections.filter(element => element !== -1).length;
        return numDirRemain === 1 ? possHitDirections.findIndex(element => element !== -1) : randomIndexNonMinusOne(possHitDirections);
    }

    function randomIndexNonMinusOne(arr) {
        // Filter out elements that are -1
        const nonMinusOneElements = arr.filter(element => element !== -1);

        // Check if there are any non-minus-one elements
        if (!nonMinusOneElements.length) {
            return "There are no elements other than -1 in the array.";
        }

        // Generate a random index within the bounds of the filtered array
        const randomIndex = Math.floor(Math.random() * nonMinusOneElements.length);

        // Return the original index corresponding to the random non-minus-one element
        return arr.indexOf(nonMinusOneElements[randomIndex]);
    }
    const checkPossHitLocs = (computer, roomCode) => {
        const gameRoom = gameRooms[roomCode]
        if (gameRoom == null) {
            return;
        }
        for (let loc of gameRoom.players[computer].possHitLocations) {
            const result = checkAdjacentCells(loc, gameRoom.players[computer].possHitLocations, gameRoom.players[computer].opponentShipRemain['minSizeShip'], false, gameRoom.players[computer].hitLocs)
            if (result === false) {
                gameRoom.players[computer].possHitLocations.delete(loc);
            }
        }
        if (gameRoom.players[computer].maxPossHitLocations === "reset") {
            gameRoom.players[computer].maxPossHitLocations = new Set(gameRoom.players[computer].possHitLocations);
        }
        else {
            for (let loc of gameRoom.players[computer].maxPossHitLocations) {
                const result = checkAdjacentCells(loc, gameRoom.players[computer].maxPossHitLocations, gameRoom.players[computer].opponentShipRemain['maxSizeShip'], false, gameRoom.players[computer].hitLocs)
                if (result === false) {
                    gameRoom.players[computer].maxPossHitLocations.delete(loc);
                }
            }
        }
    }

    const performComputerMove = async (curPlayer, opponent, roomCode) => {
        const gameRoom = gameRooms[roomCode]
        if (gameRoom && gameRoom.restartInProgress) {
            gameRoom.restartComputerMovePending = true;
            return;
        }
        if (gameRoom == null || !gameRoom.start || gameRoom.status !== 'in_progress' ||
            gameRoom.turn !== opponent || gameRoom.gameEndPromise || gameRoom.savedGame) {
            return;
        }
        if (gameRoom.players[curPlayer] != null && gameRoom.players[opponent] != null) {
            let pos;
            if (gameRoom.players[opponent].hitLocs.length === 0) {
                if (gameRoom.players[opponent].maxPossHitLocations.size === 0) {
                    reportInvalidTarget(gameRoom, curPlayer, roomCode);
                    return;
                }
                pos = getRandomIndexWithOneValue(opponent, roomCode)
            }
            else {
                const direction = gameRoom.players[opponent].curHitDirection;
                if (!Number.isInteger(direction) || direction < 0 || direction > 3) {
                    reportInvalidTarget(gameRoom, curPlayer, roomCode);
                    return;
                }
                pos = gameRoom.players[opponent].possHitDirections[direction]
            }
            if (!Number.isInteger(pos) || pos < 0 || pos >= 100 ||
                !gameRoom.players[opponent].possHitLocations.has(pos) ||
                (gameRoom.players[curPlayer].board[pos] !== 0 && gameRoom.players[curPlayer].board[pos] !== 1)) {
                reportInvalidTarget(gameRoom, curPlayer, roomCode);
                return;
            }
            gameRoom.players[opponent].possHitLocations.delete(pos);
            gameRoom.players[opponent].maxPossHitLocations.delete(pos);

            if (gameRoom.players[curPlayer].board[pos] === 0) {  // miss
                handleMissComm(opponent, curPlayer, pos, roomCode);
                if (handleAIMiss(opponent, curPlayer, roomCode) === false) {
                    return;
                }
                io.to(gameRoom.players[curPlayer].socketId).emit("turn")
            }
            else if (gameRoom.players[curPlayer].board[pos] === 1) { // hit
                handleHitComm(opponent, curPlayer, pos, roomCode);
                if (handleAIHit(opponent, curPlayer, pos, roomCode) === false) {
                    return;
                }
                await handleDestroyComm(opponent, curPlayer, pos, roomCode);
                if (gameRoom.players[opponent].numDestroyShip < 5) {
                    io.to(gameRoom.players[curPlayer].socketId).emit("info", "The AI is thinking ...")
                    setTimeout(async () => {
                        await computerMove(curPlayer, opponent, roomCode);
                    }, 500);
                }
            }
        }
        else {
            console.error(`Cannot make computer move: missing player in room ${roomCode}.`);
        }
    }

    const computerMove = async (curPlayer, opponent, roomCode) => {
        const gameRoom = gameRooms[roomCode];
        const computer = gameRoom && gameRoom.players[opponent];
        try {
            await performComputerMove(curPlayer, opponent, roomCode);
        } catch (error) {
            console.error(`Computer move failed in room ${roomCode}:`, error);
            if (gameRoom && gameRooms[roomCode] === gameRoom && gameRoom.start &&
                gameRoom.status === 'in_progress' && computer &&
                gameRoom.players[opponent] === computer && gameRoom.players[curPlayer]) {
                io.to(gameRoom.players[curPlayer].socketId).emit(
                    "alert", "The AI could not continue. Please start a new game."
                );
            }
        }
    };

    const removeDestroyShipLoc = (computer, destroyShip, roomCode) => {
        const gameRoom = gameRooms[roomCode];
        if (gameRoom == null) {
            return;
        }
        for (let i = gameRoom.players[computer].hitLocs.length - 1; i >= 0; i--) {
            if (destroyShip.includes(gameRoom.players[computer].hitLocs[i])) {
                gameRoom.players[computer].hitLocs.splice(i, 1);
            }
        }
    }

    return { computerMove, handleAIDestroy };
}

module.exports = createComputerAI;
