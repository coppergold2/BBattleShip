const path = require('path');
const projectRoot = path.resolve(__dirname, '..');
require('dotenv').config({ path: path.join(projectRoot, '.env') });
const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const mongoose = require('mongoose');
const User = require('./models/User');
const Game = require('./models/Game');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const cookie = require('cookie');
const {
    getReconnectExpiryAt,
    selectExpiredPlayer
} = require('./services/reconnectExpiryPolicy');
const {
    isFinishedPlayerReconnectable,
    getExpiredFinishedPlayers,
    getReconnectableFinishedPlayers
} = require('./services/finishedReconnectPolicy');
const { getQuitOutcome } = require('./services/quitOutcome');
const { getUnhitShipLocations } = require('./services/shipReveal');
const { timestampMessage, createShipLocationMessage, validateChatText, CHAT_MESSAGE_MAX_LENGTH } = require('./services/chatMessages');
const { generateRoomCode } = require('./services/roomCodes');
const { createRateLimiter } = require('./services/rateLimiter');
const {
    ships,
    isShipName,
    isValidCell,
    getShipPlacement,
    isShipVertical,
    isValidShipPlacement,
    checkAdjacentCells
} = require('./services/battleshipRules');
const app = express();
const server = http.createServer(app);
const helmet = require("helmet");


const normalizeOrigin = (value) => {
    try {
        return new URL(value.trim()).origin;
    } catch {
        return null;
    }
};

const allowedOrigins = new Set([
    'http://localhost:3000',
    'https://bbattleship.onrender.com',
    process.env.CLIENT_ORIGIN,
    ...(process.env.CLIENT_ORIGINS || '').split(','),
].map(normalizeOrigin).filter(Boolean));

const isAllowedOrigin = (origin) => {
    if (!origin) return true;
    const normalizedOrigin = normalizeOrigin(origin);
    return normalizedOrigin !== null && allowedOrigins.has(normalizedOrigin);
};

// Use cors middleware for Express
const cors = require("cors");

const corsOptions = {
  origin: (origin, callback) => {
        if (isAllowedOrigin(origin)) {
      callback(null, true);
    } else {
            console.warn(`Blocked CORS origin: ${origin}`);
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true
};

app.use(cors(corsOptions));

app.use(helmet());

const RECONNECT_GRACE_PERIOD_MS = 5 * 60 * 1000;
const parsedAiMoveDelay = Number.parseInt(process.env.AI_MOVE_DELAY_MS, 10);
const AI_MOVE_DELAY_MS = Number.isFinite(parsedAiMoveDelay) && parsedAiMoveDelay >= 0
    ? parsedAiMoveDelay
    : 500;
const HEARTBEAT_WRITE_INTERVAL_MS = 15 * 1000;
const COMMAND_MAX_LENGTH = 2000;
const CHAT_RATE_LIMIT = { limit: 10, windowMs: 10 * 1000 };

const io = socketIo(server, {
  cors: {
    origin: (origin, callback) => {
            if (isAllowedOrigin(origin)) {
        callback(null, true);
      } else {
                console.warn(`Blocked Socket.IO CORS origin: ${origin}`);
        callback(new Error('Not allowed by CORS'));
      }
    },
    methods: ['GET', 'POST'],
    credentials: true
  },
  connectionStateRecovery: {
    maxDisconnectionDuration: RECONNECT_GRACE_PERIOD_MS,
    skipMiddlewares: false
  }
});

// Server setup
const width = 10;
//let gameStartTime;
const userSockets = new Map();
const gameStartOperations = new Set();
app.use(express.json({ limit: '16kb' }));

// MongoDB connection URI
const uri = process.env.MONGO_URI;
const PORT = process.env.PORT || 3001;
const backgroundIntervals = [];

const addMessage = (gameRoom, message) => {
    const timestampedMessage = timestampMessage(message);
    gameRoom.messages.push(timestampedMessage);
    return timestampedMessage;
};

// Mongoose connection options
const mongooseOptions = {
  serverSelectionTimeoutMS: 30000, // 30 seconds
  socketTimeoutMS: 45000,          // 45 seconds
};

async function logoutAllPlayers() {
    console.log('Updating isLoggedIn status for all players to log off...');
    await User.updateMany({ isLoggedIn: true }, { $set: { isLoggedIn: false } });
    io.emit("userCountUpdate", 0)
    io.emit("logout");
    console.log('All players have been logged out.');
}

function createGameSession({ isSinglePlayer = false, playerId, socketId, userName }) {
    let roomCode;
    do {
        roomCode = generateRoomCode();
    } while (gameRooms[roomCode]); // avoid collision

    const gameId = crypto.randomUUID();

    gameRooms[roomCode] = {
        gameId,
        roomCode,
        players: {
            [playerId]: new Player(playerId, userName, socketId),
        },
        isSinglePlayer,
        status: 'waiting',
        start: false,
        turn: playerId,
        messages: [

        ],
        createdAt: Date.now(),
    };

    return { roomCode, gameId };
}

class Player {
    constructor(id, userName, socketId) {
        this.id = id;
        this.userName = userName;
        this.socketId = socketId
        this.board = Array(100).fill(0); // Initialize empty board (0 - nothing, 1 - ship, 2 - hit, 3 - miss, 4 - destroy)
        this.isFlipped = false;
        this.numPlaceShip = 0;
        this.shipLoc = { 'destroyer': [], 'submarine': [], 'cruiser': [], 'battleship': [], 'carrier': [] }
        this.numDestroyShip = 0;
        this.numHits = 0;
        this.numMisses = 0;
        //this.start = false;
        //this.messages = [];
        this.allHitLocations = [];
        this.activeShip = null;
        //this.mode = "";
        this.opponent = null;
        //this.gameStartTime = null;
        this.connected = true;
        this.disconnectedAt = null;
        this.disconnecting = false;

    }
    displayGrid() {
        let board = this.board;
        if (board.length !== 100) {
            console.error("Invalid board size. Expected an array of length 100.");
            return;
        }
        console.log("player displayGrid", this.id)
        const grid = [];

        for (let i = 0; i < 100; i += 10) {
            const row = board.slice(i, i + 10);
            grid.push(row);
        }

        console.log("Grid:");
        for (const row of grid) {
            console.log(row.join(" "));
        }
    }
    reset() {
        this.board = Array(100).fill(0); // Initialize empty board
        this.isFlipped = false;
        this.numPlaceShip = 0;
        this.shipLoc = { 'destroyer': [], 'submarine': [], 'cruiser': [], 'battleship': [], 'carrier': [] }
        this.numDestroyShip = 0;
        this.numHits = 0;
        this.numMisses = 0;
        this.start = false;
        this.messages = [];
        this.allHitLocations = [];
        this.activeShip = null;
        this.opponent = null;
        this.gameStartTime = null;
    }
}

class Computer {
    constructor(id) {
        this.id = id;
        this.board = Array(100).fill(0);
        this.shipLoc = { 'destroyer': [], 'submarine': [], 'cruiser': [], 'battleship': [], 'carrier': [] }
        this.numDestroyShip = 0;
        this.numHits = 0;
        this.numMisses = 0;
        this.possHitLocations = new Set(Array.from({ length: 100 }, (_, i) => i)); // changing the datastructre from array to set.
        this.maxPossHitLocations = new Set(Array.from({ length: 100 }, (_, i) => i));
        this.hitLocs = [];
        this.possHitDirections = [-1, -1, -1, -1] // north, west, south, east
        this.curHitDirection = null; // contain the direction of hit 0,1,2,3 representing north, west, south, east
        this.firstTimeHitNewShip = false;
        this.opponentShipRemain = { 'destroyer': 1, 'submarine': 1, 'cruiser': 1, 'battleship': 1, 'carrier': 1, 'minSizeShip': 2, 'maxSizeShip': 5 }
        this.userName = "AI"
    }
    displayGrid() {
        let board = this.board;
        if (board.length !== 100) {
            console.error("Invalid board size. Expected an array of length 100.");
            return;
        }
        console.log("computer displayGrid", this.id)
        const grid = [];

        for (let i = 0; i < 100; i += 10) {
            const row = board.slice(i, i + 10);
            grid.push(row);
        }

        console.log("Grid:");
        for (const row of grid) {
            console.log(row.join(" "));
        }
    }
    displayPossHitGrid() {
        const board = this.possHitLocations;
        console.log(this.id);
        const grid = [];
        for (let i = 0; i < 100; i += 10) {
            const row = [];
            for (let j = i; j < i + 10; j++) {
                // Check if the index (j) is present in the set using the has method
                if (board.has(j)) {
                    row.push(1);
                } else {
                    row.push(0);
                }
            }
            grid.push(row);
        }

        console.log("possHitLocations:");
        for (const row of grid) {
            console.log(row.join(" "));
        }
    }
}


const gameRooms = {}; // roomCode => game session
const reconnectExpiryTimers = new Map();
const clearReconnectExpiryTimer = (roomCode) => {
    const timer = reconnectExpiryTimers.get(roomCode);
    if (timer) {
        clearTimeout(timer);
        reconnectExpiryTimers.delete(roomCode);
    }
};
const deleteGameRoom = (roomCode) => {
    clearReconnectExpiryTimer(roomCode);
    delete gameRooms[roomCode];
};
const notifyReconnectDismissed = (userIds, roomCode) => {
    const userIdSet = new Set(userIds.map(String));
    for (const candidate of io.sockets.sockets.values()) {
        if (userIdSet.has(String(candidate.userId))) {
            candidate.emit("reconnectDismissed", { roomCode });
        }
    }
};
const notifyFinishedGameAvailable = (gameRoom) => {
    const now = Date.now();
    const reconnectablePlayers = getReconnectableFinishedPlayers(
        gameRoom,
        now,
        RECONNECT_GRACE_PERIOD_MS
    );
    for (const [userId, player] of reconnectablePlayers) {
        if (!(player instanceof Player)) {
            continue;
        }

        const ownerSocket = player.connected && player.socketId
            ? io.sockets.sockets.get(player.socketId)
            : null;
        const isReconnectable = !player.connected &&
            isFinishedPlayerReconnectable(player, now, RECONNECT_GRACE_PERIOD_MS);
        if (!ownerSocket && !isReconnectable) {
            notifyReconnectDismissed([userId], gameRoom.roomCode);
            continue;
        }

        for (const candidate of io.sockets.sockets.values()) {
            if (String(candidate.userId) !== String(userId) ||
                (ownerSocket && candidate.id === ownerSocket.id)) {
                continue;
            }
            candidate.emit("reconnectAvailable", {
                activeElsewhere: Boolean(ownerSocket),
                roomCode: gameRoom.roomCode,
                finished: true
            });
        }
    }
};
const scheduleFinishedRoomExpiry = (gameRoom) => {
    clearReconnectExpiryTimer(gameRoom.roomCode);
    if (gameRooms[gameRoom.roomCode] !== gameRoom ||
        gameRoom.start ||
        gameRoom.status !== 'finished' ||
        gameRoom.reconnectDisabled) {
        return;
    }

    const disconnectedPlayers = Object.entries(gameRoom.players).filter(([, player]) =>
        player instanceof Player &&
        !player.connected &&
        !player.reconnectDisabled &&
        !player.reconnectExpired &&
        Number.isFinite(player.disconnectedAt)
    );
    if (disconnectedPlayers.length === 0) {
        return;
    }

    const expiryAt = Math.min(...disconnectedPlayers.map(([, player]) =>
        player.disconnectedAt + RECONNECT_GRACE_PERIOD_MS
    ));
    const timer = setTimeout(async () => {
        if (reconnectExpiryTimers.get(gameRoom.roomCode) !== timer) {
            return;
        }
        reconnectExpiryTimers.delete(gameRoom.roomCode);
        if (gameRooms[gameRoom.roomCode] !== gameRoom ||
            gameRoom.start ||
            gameRoom.status !== 'finished' ||
            gameRoom.reconnectDisabled) {
            return;
        }

        const expiredPlayers = getExpiredFinishedPlayers(
            Object.entries(gameRoom.players),
            Date.now(),
            RECONNECT_GRACE_PERIOD_MS
        );
        for (const [userId, player] of expiredPlayers) {
            player.reconnectExpired = true;
            try {
                await User.updateOne(
                    { _id: userId, currGameRoom: gameRoom.roomCode },
                    { $set: { currGameRoom: null } }
                );
            } catch (error) {
                console.error(`Error clearing expired finished-game session for ${userId}:`, error);
            }
            notifyReconnectDismissed([userId], gameRoom.roomCode);
        }

        const humanPlayers = Object.values(gameRoom.players).filter((player) =>
            player instanceof Player
        );
        const hasConnectedPlayer = humanPlayers.some((player) => player.connected);
        const hasReconnectableDisconnectedPlayer = humanPlayers.some((player) =>
            !player.connected &&
            isFinishedPlayerReconnectable(player, Date.now(), RECONNECT_GRACE_PERIOD_MS)
        );
        if (!hasConnectedPlayer && !hasReconnectableDisconnectedPlayer) {
            for (const [userId] of Object.entries(gameRoom.players)) {
                if (gameRoom.players[userId] instanceof Player) {
                    try {
                        await User.updateOne(
                            { _id: userId, currGameRoom: gameRoom.roomCode },
                            { $set: { currGameRoom: null } }
                        );
                    } catch (error) {
                        console.error(`Error clearing finished-game session for ${userId}:`, error);
                    }
                }
            }
            deleteGameRoom(gameRoom.roomCode);
            return;
        }

        scheduleFinishedRoomExpiry(gameRoom);
    }, Math.max(0, expiryAt - Date.now()));
    reconnectExpiryTimers.set(gameRoom.roomCode, timer);
    timer.unref(); // a pending expiry must not keep the process alive on its own
};
const cleanupFinishedRoomIfUnused = async (gameRoom) => {
    if (gameRoom.start || gameRoom.status !== 'finished' ||
        gameRooms[gameRoom.roomCode] !== gameRoom) {
        return false;
    }

    const now = Date.now();
    const hasReconnectablePlayer = Object.values(gameRoom.players).some((player) =>
        player instanceof Player &&
        (player.connected ||
            (!gameRoom.reconnectDisabled &&
                isFinishedPlayerReconnectable(player, now, RECONNECT_GRACE_PERIOD_MS)))
    );
    if (hasReconnectablePlayer) {
        return false;
    }

    clearReconnectExpiryTimer(gameRoom.roomCode);
    for (const [userId, player] of Object.entries(gameRoom.players)) {
        if (player instanceof Player) {
            try {
                await User.updateOne(
                    { _id: userId, currGameRoom: gameRoom.roomCode },
                    { $set: { currGameRoom: null } }
                );
            } catch (error) {
                console.error(`Error clearing unused finished-game session for ${userId}:`, error);
            }
        }
    }
    deleteGameRoom(gameRoom.roomCode);
    return true;
};
const hitMessage = (col, row, userName) => {
    return { [userName]: `hit at row ${row} column ${col}.` }
}

const destroyMessage = (shipName, userName) => {
    return { [userName]: `sunk the ${shipName} ship.` }
}

const missMessage = (col, row, userName) => {
    return { [userName]: `missed at row ${row} column ${col}.` }
}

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

const handleAIMiss = (computer, socket, roomCode) => {
    const gameRoom = gameRooms[roomCode]
    if (gameRoom == null) {
        return;
    }
    if (gameRoom.players[computer].possHitDirections.some(element => element !== -1)) {  // if the next hit positions has already been calculated aka if this is followed by a previous hit
        gameRoom.players[computer].possHitDirections[gameRoom.players[computer].curHitDirection] = -1;
        if (!gameRoom.players[computer].firstTimeHitNewShip) {
            switch (gameRoom.players[computer].curHitDirection) {
                case 0:
                    if (gameRoom.players[computer].possHitDirections[2] != -1) {
                        gameRoom.players[computer].curHitDirection = 2;
                    }
                    break;
                case 1:
                    if (gameRoom.players[computer].possHitDirections[3] != -1) {
                        gameRoom.players[computer].curHitDirection = 3;
                    }
                    break;
                case 2:
                    if (gameRoom.players[computer].possHitDirections[0] != -1) {
                        gameRoom.players[computer].curHitDirection = 0;
                    }
                    break;
                case 3:
                    if (gameRoom.players[computer].possHitDirections[1] != -1) {
                        gameRoom.players[computer].curHitDirection = 1;
                    }
                    break;
            }
        }
        if (gameRoom.players[computer].possHitDirections[gameRoom.players[computer].curHitDirection] == -1 || gameRoom.players[computer].firstTimeHitNewShip) {
            gameRoom.players[computer].curHitDirection = pickDirection(gameRoom.players[computer].possHitDirections)
        }
    }
    else {
        checkPossHitLocs(computer, roomCode)
        socket.emit("updatePossHitLocation", [...gameRoom.players[computer].maxPossHitLocations]);
    }
}

const handleAIHit = (computer, loc, roomCode) => {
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
                    if (gameRoom.players[computer].possHitDirections[2] != -1) {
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
                    if (gameRoom.players[computer].possHitDirections[3] != -1) {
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
                    if (gameRoom.players[computer].possHitDirections[0] != -1) {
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
                    if (gameRoom.players[computer].possHitDirections[1] != -1) {
                        gameRoom.players[computer].curHitDirection = 1;
                    }
                }
                break;
        }
        if (gameRoom.players[computer].possHitDirections[gameRoom.players[computer].curHitDirection] == -1) {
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
        if (gameRoom.players[computer].opponentShipRemain[shipName] == 1) {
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
    console.log('minSizeShip:', gameRoom.players[computer].opponentShipRemain['minSizeShip'])
    console.log('maxSizeShip:', gameRoom.players[computer].opponentShipRemain['maxSizeShip'])

    if (gameRoom.players[computer].hitLocs.length != 0) {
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
    console.log("minSizeShip", minSizeShip)
    const countDirctionLocation = { 0: [], 1: [], 2: [], 3: [], 4: [] }
    let temp = 1
    let count = 0
    for (let loc of nextHitLocations) {
        while (temp <= minSizeShip) {   // check west
            if (temp == minSizeShip) {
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
            if (temp == minSizeShip) {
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
            if (temp == minSizeShip) {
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
            if (temp == minSizeShip) {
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
    console.log("checkMinAllDirection Result", pickNum);
    return countDirctionLocation[pickNum];
}

function getBiggestKeyWithElements(obj) {
    // Initialize the biggest key variable to null
    let biggestKey = null;

    // Iterate through the keys in the object
    for (let key in obj) {
        // Convert the key to a number
        let numKey = Number(key);

        // Check if the array associated with the key has at least one element
        if (obj[key].length > 0) {
            // Update the biggest key if it is null or if the current key is larger
            if (biggestKey === null || numKey > biggestKey) {
                biggestKey = numKey;
            }
        }
    }
    return obj[biggestKey];
}

const checkMostValueableHit = (nextHitLocations, possHitLocations, maxSizeShip, totalMisses, minSizeShip) => {
    let mostEliminate = 0;
    let mostELocations = new Set();
    let tempPossHitLocations = new Set(possHitLocations);
    for (let pos of nextHitLocations) {
        tempPossHitLocations.delete(pos);
        for (let loc of tempPossHitLocations) {
            const result = checkAdjacentCells(loc, tempPossHitLocations, maxSizeShip, false, []);
            if (result == false) {
                tempPossHitLocations.delete(loc);
            }
        }
        let diffSize = possHitLocations.size - tempPossHitLocations.size;
        if (diffSize >= mostEliminate) {
            if (diffSize == mostEliminate) {
                mostELocations.add(pos)
            }
            else {
                mostEliminate = diffSize;
                mostELocations = new Set([pos])
            }
        }
        tempPossHitLocations = new Set(possHitLocations)
    }
    console.log("mostEliminate", mostEliminate);
    if ((maxSizeShip == 2 && mostEliminate > 2) || minSizeShip > 2 || totalMisses >= 30) {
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
    console.log("numDirRemain", numDirRemain);
    return numDirRemain == 1 ? possHitDirections.findIndex(element => element !== -1) : randomIndexNonMinusOne(possHitDirections);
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
    console.log("got to here before bugging")
    for (let loc of gameRoom.players[computer].possHitLocations) {
        const result = checkAdjacentCells(loc, gameRoom.players[computer].possHitLocations, gameRoom.players[computer].opponentShipRemain['minSizeShip'], false, gameRoom.players[computer].hitLocs)
        if (result == false) {
            gameRoom.players[computer].possHitLocations.delete(loc);
        }
    }
    if (gameRoom.players[computer].maxPossHitLocations == "reset") {
        gameRoom.players[computer].maxPossHitLocations = new Set(gameRoom.players[computer].possHitLocations);
    }
    else {
        for (let loc of gameRoom.players[computer].maxPossHitLocations) {
            const result = checkAdjacentCells(loc, gameRoom.players[computer].maxPossHitLocations, gameRoom.players[computer].opponentShipRemain['maxSizeShip'], false, gameRoom.players[computer].hitLocs)
            if (result == false) {
                gameRoom.players[computer].maxPossHitLocations.delete(loc);
            }
        }
    }
}

const computerMove = async (curPlayer, socket, opponent, roomCode) => {
    const gameRoom = gameRooms[roomCode]
    if (gameRoom == null || !gameRoom.start || gameRoom.status !== 'in_progress') {
        return;
    }
    if (gameRoom.players[curPlayer] != null && gameRoom.players[opponent] != null) {
        let pos;
        if (gameRoom.players[opponent].hitLocs.length == 0) {

            pos = getRandomIndexWithOneValue(opponent, roomCode)
        }
        else if (gameRoom.players[opponent].curHitDirection != null) { // what if hitLocs is not null and curHitDirection is null.   
            pos = gameRoom.players[opponent].possHitDirections[gameRoom.players[opponent].curHitDirection]
        }
        gameRoom.players[opponent].possHitLocations.delete(pos);
        gameRoom.players[opponent].maxPossHitLocations.delete(pos);

        console.log("computer move", pos)
        if (gameRoom.players[curPlayer].board[pos] === 0) {  // miss
            handleMissComm(opponent, curPlayer, pos, roomCode);
            handleAIMiss(opponent, socket, roomCode)
            socket.emit("turn")
        }
        else if (gameRoom.players[curPlayer].board[pos] === 1) { // hit
            handleHitComm(opponent, curPlayer, pos, roomCode);
            handleAIHit(opponent, pos, roomCode)
            await handleDestroyComm(opponent, curPlayer, pos, roomCode);
            if (gameRoom.players[opponent].numDestroyShip < 5) {
                socket.emit("info", "The AI is thinking ...")
                scheduleComputerMove(curPlayer, socket, opponent, roomCode);
            }
        }
        else {
            // No usable cell was picked; hand the turn back so the game cannot stall.
            console.error(`Computer picked an unusable cell (${pos}) in room ${roomCode}`);
            gameRoom.turn = curPlayer;
            socket.emit("info", "The computer could not pick a move. It's your turn.");
            socket.emit("turn");
        }
    }
    else {
        console.log("here2")
    }
}

const scheduleComputerMove = (curPlayer, socket, opponent, roomCode) => {
    setTimeout(async () => {
        try {
            await computerMove(curPlayer, socket, opponent, roomCode);
        } catch (error) {
            console.error(`Computer move failed in room ${roomCode}:`, error);
            const gameRoom = gameRooms[roomCode];
            if (gameRoom && gameRoom.start && gameRoom.status === 'in_progress') {
                gameRoom.turn = curPlayer;
                socket.emit("info", "The computer could not finish its move. It's your turn.");
                socket.emit("turn");
            }
        }
    }, AI_MOVE_DELAY_MS);
};

const randomBoatPlacement = (roomCode, user) => {
    const gameRoom = gameRooms[roomCode];
    if (gameRoom == null || gameRoom.players[user] == null) {
        return;
    }
    gameRoom.players[user].board = Array(100).fill(0);
    function addShipPiece(allBoardBlocks, shipLength) {
        let randomBoolean = Math.random() < 0.5
        let isHorizontal = randomBoolean
        let startIndex = Math.floor(Math.random() * width * width)
        const shipBlocks = getShipPlacement(startIndex, !isHorizontal, shipLength);
        const notTaken = shipBlocks && shipBlocks.every((shipBlock) => allBoardBlocks[shipBlock] !== 1);
        if (shipBlocks && notTaken) {
            return shipBlocks
        } else {
            return addShipPiece(allBoardBlocks, shipLength)
        }
    }
    for (let ship in ships) {
        const result = addShipPiece(gameRoom.players[user].board, ships[ship])
        gameRoom.players[user].shipLoc[ship] = result;
        result.forEach((pos) => { gameRoom.players[user].board[pos] = 1 })
    }
    console.log("gameRoom.players[user].shipLoc: ", gameRoom.players[user].shipLoc)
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
        if (gameRoom.players[opponent].board[index] != 2) {
            shipDestoryed = false;
        }
    })
    if (shipDestoryed == true) {
        shipPosition.forEach((index) => {
            gameRoom.players[opponent].board[index] = 4
        })
        return [shipName, shipPosition];
    }
    else {
        return "normal";
    }
}

// const checkForMPOpponent = ((curPlayer) => { // there can only be two online player
//     for (let id in players) {
//         if (players[id].mode == "multiplayer" && id != curPlayer) {
//             console.log("id:", id);
//             console.log("curPlayer:", curPlayer)
//             return id;
//         }
//     }
//     return null;
// })

// Search for a room waiting for a second player
function findOpenRoom() {
    for (const roomCode in gameRooms) {
        const gameRoom = gameRooms[roomCode];
        const [player] = Object.values(gameRoom.players);
        if (!gameRoom.isSinglePlayer && Object.keys(gameRoom.players).length === 1 && gameRoom.status === 'waiting' && player.connected) {
            return { roomCode, gameId: gameRoom.gameId };
        }
    }
    return null;
}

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
    const message = addMessage(gameRoom, missMessage(row, col, gameRoom.players[misser].userName));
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
    const message = addMessage(gameRoom, hitMessage(row, col, gameRoom.players[hitter].userName));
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
    if (result != "normal") {
        gameRoom.players[hitter].numDestroyShip++;
        const message = addMessage(gameRoom, destroyMessage(result[0], gameRoom.players[hitter].userName));
        io.to(gameRoom.roomCode).emit("message", message)
        if (gameRoom.players[hitter] instanceof Player) {
            io.to(gameRoom.players[hitter].socketId).emit("destroy", result);
        }
        if (gameRoom.players[hitter].numDestroyShip == 5) {
            await handleGameEndDB(hitter, receiver, 'Complete', roomCode)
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
                    getUnhitShipLocations(gameRoom.players[receiver].allHitLocations, gameRoom.players[hitter].shipLoc),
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

const handleGameEndDB = async (hitter, receiver, gameEndType, roomCode) => {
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
            console.log("loserPlayer", loserPlayer);

            let savedGame = gameRoom.savedGame;
            if (!savedGame) {
                const newGame = new Game({
                    winner: winnerPlayer,
                    loser: loserPlayer,
                    duration: gameDuration,
                    isCompleted: gameEndType == "Complete",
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
                        { new: true }
                    )
                );
            }
            if (gameRoom.players[receiver] instanceof Player) {
                updatePromises.push(
                    User.findByIdAndUpdate(
                        receiver,
                        { $addToSet: { games: savedGame._id } },
                        { new: true }
                    )
                );
            }

            await Promise.all(updatePromises);
            console.log('Game ended and saved successfully');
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
async function findLast10GamesForUser(userId) {
    try {
        // Ensure the userId is a valid ObjectId
        if (!mongoose.Types.ObjectId.isValid(userId)) {
            throw new Error('Invalid user ID');
        }
        const user = await User.findById(userId)
        const last10Games = user.games.slice(-10);

        const games = await Game.find({ _id: { $in: last10Games } }).sort({ createdAt: -1 })
            .populate({
                path: 'winner.user',
                select: 'userName'
            })
            .populate({
                path: 'loser.user',
                select: 'userName'
            });
        return games;
    } catch (error) {
        console.error('Error finding games for user:', error);
        throw error;
    }
}

async function calculateWinRate(userId) {
    try {
        // Ensure the userId is a valid ObjectId
        if (!mongoose.Types.ObjectId.isValid(userId)) {
            throw new Error('Invalid user ID');
        }

        const user = await User.findById(userId)
        const games = await Game.find({ _id: { $in: user.games } })

        // Calculate the total number of games, wins, and losses
        const totalGames = games.length;
        const wins = games.filter(game => game.winner.user && game.winner.user.toString() === userId.toString()).length;
        const losses = games.filter(game => game.loser.user && game.loser.user.toString() === userId.toString()).length;
        // Calculate win rate
        const winRate = totalGames > 0 ? (wins / totalGames) * 100 : 0;

        return {
            wins,
            losses,
            winRate: Math.round(winRate)
        };
    } catch (error) {
        console.error('Error calculating win rate:', error);
        throw error;
    }
}

app.post('/api/auth/login', async (req, res) => {
    try {
        const { email, password } = req.body || {};
        if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
            return res.status(400).json({ message: 'Email and password are required' });
        }

        // Find user by email
        const user = await User.findOne({ email: email.trim() });
        if (!user) {
            return res.status(401).json({ message: 'Invalid email or password' });
        }

        // Check if already logged in
        //   if (user.isLoggedIn) {
        //     return res.status(403).json({ message: 'User is already logged in elsewhere' });
        //   }

        // Check password
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(401).json({ message: 'Invalid email or password' });
        }

        // Create and sign a JWT
        const token = jwt.sign(
            {
                userId: user._id,
                userName: user.userName
            },
            process.env.JWT_SECRET,
            { expiresIn: '1h' }
        );
        // Update user's isLoggedIn status and lastSeen
        user.isLoggedIn = true;
        user.lastSeen = new Date();
        await user.save();
        const games = await findLast10GamesForUser(user._id);
        const allGameStats = await calculateWinRate(user._id);
        res.cookie('token', token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'Lax',
            maxAge: 3600000
        });
        res.json({
            message: 'Login successful',
            id: user._id,
            userName: user.userName,
            games: games,
            allGameStats: allGameStats,
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ message: 'Server error during login' });
    }
});

app.get('/api/auth/session', async (req, res) => {
    try {
        const { token } = cookie.parse(req.headers.cookie || '');
        if (!token) return res.status(401).json({ message: 'Authentication required' });

        let payload;
        try {
            payload = jwt.verify(token, process.env.JWT_SECRET);
        } catch {
            return res.status(401).json({ message: 'Invalid or expired session' });
        }

        const curUser = await User.findById(payload.userId);
        if (!curUser) {
            res.clearCookie('token', {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: 'Lax',
            });
            return res.status(401).json({ message: 'Invalid or expired session' });
        }

        curUser.lastSeen = new Date();
        curUser.isLoggedIn = true;
        await curUser.save();

        const games = await findLast10GamesForUser(curUser._id);
        const allGameStats = await calculateWinRate(curUser._id);
        const newToken = jwt.sign(
            { userId: curUser._id, userName: curUser.userName },
            process.env.JWT_SECRET,
            { expiresIn: '1h' }
        );

        res.cookie('token', newToken, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'Lax',
            maxAge: 3600000
        });

        res.json({
            id: curUser._id,
            userName: curUser.userName,
            games,
            allGameStats
        });
    } catch (error) {
        console.error('verifyToken error:', error);
        res.status(500).json({ message: 'Server error while verifying session' });
    }
});

app.post('/api/auth/register', async (req, res) => {
    try {
        const { userName, email, password } = req.body || {};
        if (
            typeof userName !== 'string' || !userName.trim() ||
            typeof email !== 'string' || !email.trim() ||
            typeof password !== 'string' || !password
        ) {
            return res.status(400).json({ message: 'Username, email, and password are required' });
        }

        const normalizedEmail = email.trim();
        const normalizedUserName = userName.trim();
        const existingUser = await User.findOne({ email: normalizedEmail });
        if (existingUser) {
            return res.status(409).json({ message: 'Email already used' });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const newUser = new User({
            userName: normalizedUserName,
            email: normalizedEmail,
            password: hashedPassword,
            isLoggedIn: true,
            lastSeen: new Date()
        });

        await newUser.save();

        const token = jwt.sign(
            {
                userId: newUser._id,
                userName: newUser.userName
            },
            process.env.JWT_SECRET,
            { expiresIn: '1h' }
        );

        const games = await findLast10GamesForUser(newUser._id);
        const allGameStats = await calculateWinRate(newUser._id);
        res.cookie('token', token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'Lax',
            maxAge: 3600000
        });
        res.status(201).json({
            message: 'User registered successfully',
            id: newUser._id,
            userName: newUser.userName,
            games,
            allGameStats
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ message: 'Username or email is already in use' });
        }
        console.error('Registration error:', error);
        res.status(500).json({ message: 'Server error during registration' });
    }
});


app.post('/api/auth/logout', async (req, res) => {
    try {
        const { token } = cookie.parse(req.headers.cookie || '');
        if (!token) return res.status(401).json({ message: 'Authentication required' });

        let decoded;
        try {
            decoded = jwt.verify(token, process.env.JWT_SECRET);
        } catch {
            return res.status(401).json({ message: 'Invalid or expired session' });
        }
        const userId = decoded.userId;

        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        user.isLoggedIn = false;
        user.lastSeen = new Date();
        await user.save();

        // Invalidate session on all sockets
        const sockets = userSockets.get(userId);
        if (sockets) {
            for (const socketId of sockets) {
                if (socketId !== (req.body && req.body.socketId)) {
                    io.to(socketId).emit("logout");
                }
            }
        }

        userSockets.delete(userId);

        io.emit("userCountUpdate", userSockets.size);

        // Clear cookie (expires immediately)
        res.clearCookie('token', {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'Lax',
        });

        res.json({ message: 'Logout successful' });
    } catch (error) {
        console.error('Logout error:', error);
        res.status(500).json({ message: 'Server error during logout' });
    }
});

io.use((socket, next) => {
    const cookies = socket.request.headers.cookie;
    if (!cookies) {
        console.log("No cookies found in socket handshake");
        return next(new Error("Authentication error: No cookies"));
    }

    const parsedCookies = cookie.parse(cookies);
    const token = parsedCookies.token;

    if (!token) {
        console.log("No token cookie found");
        return next(new Error("Authentication error: Token cookie missing"));
    }

    try {
        const payload = jwt.verify(token, process.env.JWT_SECRET);
        socket.userId = payload.userId;
        socket.userName = payload.userName;
        next();
    } catch (err) {
        console.log("JWT error in socket:", err.message);
        return next(new Error("Authentication error: Invalid token"));
    }
});


io.on('connection', async (socket) => {
    let gameRoom;
    const userId = socket.userId; // from middleware
    const chatLimiter = createRateLimiter(CHAT_RATE_LIMIT);
    let lastHeartbeatWriteAt = 0;
    // Errors in an event handler must never take the whole server (and every game) down.
    const on = (event, listener) => {
        socket.on(event, async (...args) => {
            try {
                await listener(...args);
            } catch (error) {
                console.error(`Socket event "${event}" failed for user ${userId}:`, error);
            }
        });
    };
    const isRoomExpiring = () => Boolean(gameRoom && gameRoom.reconnectExpiryInProgress);
    const isRoomWaiting = () => Boolean(
        gameRoom && !gameRoom.start && gameRoom.status === 'waiting'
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
        const user = await User.findById(userId);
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

    const restoreCurrentRoom = async ({ claim = true, allowTakeover = false } = {}) => {
        const user = await User.findById(userId);
        if (!user) {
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
        if (player.disconnecting || currentRoom.reconnectExpiryInProgress) {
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
                Date.now() - player.disconnectedAt > RECONNECT_GRACE_PERIOD_MS) {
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
                RECONNECT_GRACE_PERIOD_MS
            ))) {
            return { restored: false };
        }

        if (!claim) {
            return { restored: false, available: true, roomCode, finished: Boolean(isFinished) };
        }

        gameRoom = currentRoom;
        socket.data.roomCode = roomCode;
        socket.join(roomCode);
        const previousSocketId = player.socketId;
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

        if (isWaiting) {
            const opponentConnected = Boolean(opponent && opponent.connected);
            const reconnectMessage = addMessage(currentRoom, { admin: `Player ${player.userName} reconnected` });
            if (opponentConnected && opponent.socketId) {
                io.to(opponent.socketId).emit("message", reconnectMessage);
                io.to(opponent.socketId).emit("info", `Your opponent ${player.userName} reconnected`);
                io.to(opponent.socketId).emit("opponentReconnected");
            }
            socket.emit("restoreWaitingRoom", {
                player,
                isSinglePlayer: currentRoom.isSinglePlayer,
                messages: currentRoom.messages,
                opponentConnected,
                opponentUserName: opponent ? opponent.userName : null
            });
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
            const won = currentRoom.savedGame.winner.user &&
                currentRoom.savedGame.winner.user.toString() === userId.toString();
            socket.emit("restoreFinishedGame", {
                player,
                isSinglePlayer: currentRoom.isSinglePlayer,
                messages: currentRoom.messages,
                opponentHits: opponent.numHits,
                opponentMisses: opponent.numMisses,
                allMissLocations,
                destroyedShips,
                unhitShips: !won || !currentRoom.savedGame.isCompleted
                    ? getUnhitShipLocations(player.allHitLocations, opponent.shipLoc)
                    : null,
                resultMessage: won
                    ? "Your game is complete. You won!"
                    : "Your game is complete. You lost."
            });
            socket.emit("message", timestampMessage(createShipLocationMessage(player.shipLoc)));
            return { restored: true };
        }
        const turn = currentRoom.turn === userId;
        const reconnectMessage = addMessage(currentRoom, { admin: `Player ${player.userName} reconnected` });
        if (!currentRoom.isSinglePlayer && opponent.connected && opponent.socketId) {
            io.to(opponent.socketId).emit("message", reconnectMessage);
            io.to(opponent.socketId).emit("info", `Your opponent ${player.userName} reconnected`);
            io.to(opponent.socketId).emit("opponentReconnected");
        }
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
        socket.emit("message", timestampMessage(createShipLocationMessage(player.shipLoc)));
        if (currentRoom.isSinglePlayer) {
            socket.emit("updatePossHitLocation", [...opponent.maxPossHitLocations]);
        }
        console.log("gameRoom.turn in reconnect", currentRoom.turn);
        return { restored: true };
    };

    if (socket.recovered) {
        console.log("🔄 Session recovered", socket.id);
        console.log("socket room", socket.rooms, "socket data", socket.data)
        try {
            const restoreResult = await restoreCurrentRoom();
            if (!restoreResult.restored) {
                if (socket.data.roomCode) {
                    socket.leave(socket.data.roomCode);
                }
                await emitLoginRestore("Reconnected");
            }
        } catch (error) {
            console.error(`Could not restore recovered session for user ${userId}:`, error);
        }
    } else {
        console.log("🆕 New connection", socket.id);
    }

    if (userSockets.has(userId)) {
        userSockets.get(userId).add(socket.id);
        socket.emit("userCountUpdate", userSockets.size);
    } else {
        userSockets.set(userId, new Set([socket.id]));
        io.emit("userCountUpdate", userSockets.size)
    }

    console.log("userSockets after adding in socket connection event: ", userSockets)

    on('heartbeat', async () => {
        const now = Date.now();
        if (!userId || now - lastHeartbeatWriteAt < HEARTBEAT_WRITE_INTERVAL_MS) {
            return;
        }
        lastHeartbeatWriteAt = now;
        await User.updateOne({ _id: userId }, { $set: { lastSeen: new Date() } });
    });
    on("restoreLogin", async () => {
        console.log("Restoring user session for socket", socket.id);
        const restoreResult = await restoreCurrentRoom({ claim: false });
        if (restoreResult.pendingSocketId) {
            const isStillOwnedByOtherTab = () => {
                const currentRoom = gameRooms[restoreResult.roomCode];
                const player = currentRoom && currentRoom.players[userId];
                const isWaiting = currentRoom && !currentRoom.start && currentRoom.status === 'waiting';
                const isInProgress = currentRoom && currentRoom.start &&
                    currentRoom.status === 'in_progress' && player && player.opponent &&
                    currentRoom.players[player.opponent];
                const isFinished = currentRoom && !currentRoom.start &&
                    currentRoom.status === 'finished' && currentRoom.savedGame &&
                    !currentRoom.reconnectDisabled &&
                    player && player.opponent && currentRoom.players[player.opponent];
                return Boolean(player && !player.disconnecting && player.connected &&
                    !player.reconnectDisabled && !player.reconnectExpired &&
                    player.socketId === restoreResult.pendingSocketId &&
                    io.sockets.sockets.has(restoreResult.pendingSocketId) &&
                    (isWaiting || isInProgress || isFinished));
            };
            await emitLoginRestore(
                "Select Your Mode",
                isStillOwnedByOtherTab
            );
            if (isStillOwnedByOtherTab()) {
                const ownedRoom = gameRooms[restoreResult.roomCode];
                socket.emit("reconnectAvailable", {
                    activeElsewhere: true,
                    roomCode: restoreResult.roomCode,
                    finished: Boolean(ownedRoom && ownedRoom.status === 'finished')
                });
            }
            return;
        }

        if (restoreResult.available) {
            const isStillAvailable = () => {
                const currentRoom = gameRooms[restoreResult.roomCode];
                const player = currentRoom && currentRoom.players[userId];
                const opponent = player && player.opponent && currentRoom.players[player.opponent];
                const isWaiting = currentRoom && !currentRoom.start && currentRoom.status === 'waiting';
                const isInProgress = currentRoom && currentRoom.start &&
                    currentRoom.status === 'in_progress' && opponent;
                const isFinished = currentRoom && !currentRoom.start &&
                    currentRoom.status === 'finished' && currentRoom.savedGame && opponent &&
                    !currentRoom.reconnectDisabled &&
                    isFinishedPlayerReconnectable(
                        player,
                        Date.now(),
                        RECONNECT_GRACE_PERIOD_MS
                    );
                return Boolean(player && !player.connected &&
                    player.disconnectedAt != null &&
                    Date.now() - player.disconnectedAt <= RECONNECT_GRACE_PERIOD_MS &&
                    !player.reconnectDisabled &&
                    !player.reconnectExpired &&
                    (isWaiting || isInProgress || isFinished));
            };
            await emitLoginRestore("Select Your Mode", isStillAvailable);
            if (isStillAvailable()) {
                socket.emit("reconnectAvailable", {
                    activeElsewhere: false,
                    roomCode: restoreResult.roomCode,
                    finished: Boolean(restoreResult.finished)
                });
            }
            return;
        }
        if (!restoreResult.restored) {
            await emitLoginRestore("Select Your Mode");
        }
    })
    on("reconnectGame", async () => {
        const restoreResult = await restoreCurrentRoom({ allowTakeover: true });
        if (!restoreResult.restored) {
            const message = restoreResult.pendingSocketId
                ? "This game is still active in another tab."
                : "This game is no longer available to reconnect.";
            socket.emit("reconnectUnavailable", message);
        }
    })
    const abandonExistingGame = async (
        user,
        currentRoom,
        player,
        targetUserId = userId,
        expectedDisconnectedAt = null,
        isReconnectExpiry = false
    ) => {
        if (player.disconnecting ||
            (currentRoom.reconnectExpiryInProgress && !isReconnectExpiry) ||
            (expectedDisconnectedAt != null && (player.connected ||
                player.disconnectedAt !== expectedDisconnectedAt ||
                Date.now() - expectedDisconnectedAt < RECONNECT_GRACE_PERIOD_MS))) {
            return false;
        }
        player.disconnecting = true;
        clearReconnectExpiryTimer(currentRoom.roomCode);

        const previousSocket = player.socketId
            ? io.sockets.sockets.get(player.socketId)
            : null;
        const opponentId = player.opponent;
        const opponent = opponentId && currentRoom.players[opponentId];
        if (currentRoom.status === 'finished') {
            notifyReconnectDismissed([targetUserId], currentRoom.roomCode);
        } else if (!(currentRoom.start && opponent)) {
            const opponentSocketIsConnected = opponent && opponent.connected &&
                opponent.socketId && io.sockets.sockets.has(opponent.socketId);
            const userIds = opponent && !opponentSocketIsConnected
                ? Object.keys(currentRoom.players)
                : [targetUserId];
            notifyReconnectDismissed(userIds, currentRoom.roomCode);
        }

        if (previousSocket && previousSocket.id !== socket.id) {
            previousSocket.emit("gameTakenOver");
            previousSocket.disconnect(true);
        } else if (previousSocket === socket) {
            socket.leave(currentRoom.roomCode);
            socket.data.roomCode = null;
            gameRoom = null;
        }

        try {
            const currentUser = user || await User.findById(targetUserId);
            if (!currentUser) {
                throw new Error(`Cannot abandon game for missing user ${targetUserId}`);
            }

            if (expectedDisconnectedAt != null) {
                const isStillExpired = gameRooms[currentRoom.roomCode] === currentRoom &&
                    currentRoom.players[targetUserId] === player &&
                    !player.connected &&
                    player.disconnectedAt === expectedDisconnectedAt &&
                    Date.now() - expectedDisconnectedAt >= RECONNECT_GRACE_PERIOD_MS &&
                    ((!currentRoom.start && currentRoom.status === 'waiting') ||
                        (currentRoom.start && currentRoom.status === 'in_progress'));
                if (!isStillExpired) {
                    if (gameRooms[currentRoom.roomCode] === currentRoom &&
                        currentRoom.players[targetUserId] === player) {
                        player.disconnecting = false;
                    }
                    return false;
                }
            }

            if (currentRoom.start && opponent) {
                await handleGameEndDB(opponentId, targetUserId, "Quit", currentRoom.roomCode);
                currentRoom.start = false;
                currentRoom.status = 'finished';
                currentRoom.firstDisconnect = null;

                if (!currentRoom.isSinglePlayer) {
                    const message = addMessage(currentRoom, {
                        admin: `Player ${player.userName} quit the game.`
                    });
                    if (opponent.socketId && io.sockets.sockets.has(opponent.socketId)) {
                        io.to(opponent.socketId).emit("oquit",
                            `Your opponent ${player.userName} has quit, you have won!`,
                            await findLast10GamesForUser(opponentId),
                            await calculateWinRate(opponentId),
                            getUnhitShipLocations(opponent.allHitLocations, player.shipLoc));
                        io.to(opponent.socketId).emit("message", message);
                    }
                    player.connected = false;
                    player.disconnectedAt = null;
                    player.disconnecting = false;
                    player.reconnectDisabled = true;
                    player.socketId = null;
                    notifyReconnectDismissed([targetUserId], currentRoom.roomCode);
                    notifyFinishedGameAvailable(currentRoom);
                    scheduleFinishedRoomExpiry(currentRoom);
                } else {
                    clearReconnectExpiryTimer(currentRoom.roomCode);
                    deleteGameRoom(currentRoom.roomCode);
                }
            } else if (!currentRoom.start && currentRoom.status === 'finished' &&
                !currentRoom.isSinglePlayer && opponent) {
                if (opponent.socketId && io.sockets.sockets.has(opponent.socketId)) {
                    io.to(opponent.socketId).emit("info", `Your opponent ${player.userName} left`);
                }
                player.connected = false;
                player.disconnectedAt = null;
                player.disconnecting = false;
                player.reconnectDisabled = true;
                player.socketId = null;
                notifyFinishedGameAvailable(currentRoom);
                scheduleFinishedRoomExpiry(currentRoom);
            } else if (!currentRoom.isSinglePlayer && opponent) {
                if (opponent.socketId && io.sockets.sockets.has(opponent.socketId)) {
                    const message = addMessage(currentRoom, {
                        admin: `Player ${player.userName} left the game room.`
                    });
                    io.to(opponent.socketId).emit("info", `Your opponent ${player.userName} left`);
                    io.to(opponent.socketId).emit("message", message);
                    opponent.opponent = null;
                    delete currentRoom.players[targetUserId];
                } else {
                    deleteGameRoom(currentRoom.roomCode);
                }
            } else {
                deleteGameRoom(currentRoom.roomCode);
            }

            currentUser.currGameRoom = null;
            await currentUser.save();
            await cleanupFinishedRoomIfUnused(currentRoom);
            rescheduleRoomReconnectExpiry(currentRoom);
            return true;
        } catch (error) {
            if (gameRooms[currentRoom.roomCode] === currentRoom &&
                currentRoom.players[targetUserId] === player) {
                player.disconnecting = false;
                player.connected = false;
                player.disconnectedAt = expectedDisconnectedAt ?? Date.now();
                if (!isReconnectExpiry) {
                    scheduleReconnectExpiry(currentRoom, 15000);
                }
            }
            throw error;
        }
    };

    scheduleReconnectExpiry = (currentRoom, retryDelayMs = 0) => {
        clearReconnectExpiryTimer(currentRoom.roomCode);
        if (!currentRoom.start && currentRoom.status === 'finished') {
            scheduleFinishedRoomExpiry(currentRoom);
            return;
        }
        if (currentRoom.reconnectExpiryInProgress ||
            gameRooms[currentRoom.roomCode] !== currentRoom ||
            !((currentRoom.start && currentRoom.status === 'in_progress') ||
                (!currentRoom.start && currentRoom.status === 'waiting'))) {
            return;
        }

        const humanPlayers = Object.entries(currentRoom.players)
            .filter(([, player]) => player instanceof Player);
        const disconnectedPlayers = humanPlayers
            .filter(([, player]) => !player.connected && !player.disconnecting &&
                player.disconnectedAt != null);
        if (disconnectedPlayers.length === 0) {
            return;
        }

        const expiryAt = getReconnectExpiryAt(disconnectedPlayers, RECONNECT_GRACE_PERIOD_MS);
        const delay = Math.max(retryDelayMs, expiryAt - Date.now());
        const timer = setTimeout(async () => {
            if (reconnectExpiryTimers.get(currentRoom.roomCode) !== timer) {
                return;
            }
            reconnectExpiryTimers.delete(currentRoom.roomCode);
            if (gameRooms[currentRoom.roomCode] !== currentRoom ||
                currentRoom.reconnectExpiryInProgress) {
                return;
            }

            const currentHumanPlayers = Object.entries(currentRoom.players)
                .filter(([, player]) => player instanceof Player);
            const currentDisconnectedPlayers = currentHumanPlayers
                .filter(([, player]) => !player.connected && !player.disconnecting &&
                    player.disconnectedAt != null);
            if (currentDisconnectedPlayers.length === 0) {
                return;
            }

            const currentlyAllDisconnected =
                currentDisconnectedPlayers.length === currentHumanPlayers.length;
            const currentExpiryAt = getReconnectExpiryAt(
                currentDisconnectedPlayers,
                RECONNECT_GRACE_PERIOD_MS
            );
            if (currentExpiryAt > Date.now()) {
                scheduleReconnectExpiry(currentRoom, currentExpiryAt - Date.now());
                return;
            }

            const expiredEntry = selectExpiredPlayer({
                disconnectedPlayers: currentDisconnectedPlayers,
                allPlayersDisconnected: currentlyAllDisconnected,
                isSinglePlayer: currentRoom.isSinglePlayer,
                firstDisconnect: currentRoom.firstDisconnect,
                now: Date.now(),
                gracePeriodMs: RECONNECT_GRACE_PERIOD_MS
            });
            if (!expiredEntry) {
                scheduleReconnectExpiry(currentRoom, 15000);
                return;
            }

            const [expiredUserId, expiredPlayer] = expiredEntry;
            const disconnectedAt = expiredPlayer.disconnectedAt;
            currentRoom.reconnectExpiryInProgress = true;
            try {
                const abandoned = await abandonExistingGame(
                    null,
                    currentRoom,
                    expiredPlayer,
                    expiredUserId,
                    disconnectedAt,
                    true
                );
                if (!abandoned && gameRooms[currentRoom.roomCode] === currentRoom) {
                    currentRoom.reconnectExpiryInProgress = false;
                    scheduleReconnectExpiry(currentRoom, 15000);
                    return;
                }

                if (currentlyAllDisconnected &&
                    gameRooms[currentRoom.roomCode] === currentRoom &&
                    currentRoom.status !== 'finished') {
                    deleteGameRoom(currentRoom.roomCode);
                }
                currentRoom.reconnectExpiryInProgress = false;
                await cleanupFinishedRoomIfUnused(currentRoom);
                rescheduleRoomReconnectExpiry(currentRoom);
            } catch (error) {
                console.error(`Error expiring disconnected game in room ${currentRoom.roomCode}:`, error);
                if (gameRooms[currentRoom.roomCode] === currentRoom) {
                    currentRoom.reconnectExpiryInProgress = false;
                    if (currentRoom.players[expiredUserId] === expiredPlayer) {
                        expiredPlayer.disconnecting = false;
                        expiredPlayer.connected = false;
                        expiredPlayer.disconnectedAt = disconnectedAt;
                        scheduleReconnectExpiry(currentRoom, 15000);
                    }
                }
            }
        }, delay);
        reconnectExpiryTimers.set(currentRoom.roomCode, timer);
        timer.unref(); // a pending expiry must not keep the process alive on its own
    };

    const startRequestedGame = async (mode, confirmedRoomCode = null) => {
        if (mode !== 'singleplayer' && mode !== 'multiplayer') {
            socket.emit("startGameError", "Please choose a valid game mode.");
            return;
        }
        if (gameStartOperations.has(userId)) {
            socket.emit("startGameError", "A game request is already being processed. Please wait.");
            return;
        }

        gameStartOperations.add(userId);
        try {
            const user = await User.findById(userId);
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
                user.currGameRoom = null;
                await user.save();
            }

            if (mode === 'singleplayer') {
                const { roomCode } = createGameSession({
                    isSinglePlayer: true,
                    playerId: userId,
                    socketId: socket.id,
                    userName: user.userName
                });
                user.currGameRoom = roomCode;
                gameRoom = gameRooms[roomCode];
                socket.data.roomCode = roomCode;
                socket.join(roomCode);
                await user.save();
                notifyOtherSocketsGameClaimed(roomCode);
                socket.emit("singleplayer");
                return;
            }

            let { roomCode } = findOpenRoom() || {};
            if (!roomCode) {
                ({ roomCode } = createGameSession({
                    isSinglePlayer: false,
                    playerId: userId,
                    socketId: socket.id,
                    userName: user.userName
                }));
                gameRoom = gameRooms[roomCode];
            } else {
                gameRoom = gameRooms[roomCode];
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
            user.currGameRoom = roomCode;
            await user.save();
            socket.data.roomCode = roomCode;
            socket.join(roomCode);
            notifyOtherSocketsGameClaimed(roomCode);
            socket.emit("multiplayer");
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

    on("requestGameStart", (mode) => startRequestedGame(mode));
    on("abandonGameAndStart", (request = {}) => {
        const { mode, roomCode } = request || {};
        return startRequestedGame(mode, roomCode);
    });
    on("random", () => {
        if (!isRoomExpiring() && isRoomWaiting()) {
            randomBoatPlacement(socket.data.roomCode, userId);
            gameRoom.players[userId].numPlaceShip = 5;
            socket.emit("randomresult", gameRoom.players[userId].shipLoc);
        }
    })
    on("flip", () => {
        if (isRoomExpiring() || !isRoomWaiting()) return;
        gameRoom.players[userId].isFlipped = !gameRoom.players[userId].isFlipped;
        socket.emit("flip", gameRoom.players[userId].isFlipped)
    })
    on("selectShip", (shipName) => {
        if (isRoomExpiring() || !isRoomWaiting()) return;
        if (!isShipName(shipName)) {
            socket.emit("alert", "Unknown ship selected.");
            return;
        }
        if (gameRoom.players[userId].shipLoc[shipName].length == 0) {
            if (gameRoom.players[userId].activeShip == shipName) {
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
    on("shipPlacement", (location) => {
        if (isRoomExpiring() || !isRoomWaiting()) return;
        if (gameRoom.players[userId].activeShip == null || gameRoom.players[userId].shipLoc[gameRoom.players[userId].activeShip].length != 0) {
            socket.emit("alert", "This ship is already placed on the board or the ship has not been selected, and your game is potentially modified illegally, consider refreshing the page")
        }
        else {
            const shipSize = ships[gameRoom.players[userId].activeShip];
            const isLocationOccupied = (loc) => gameRoom.players[userId].board[loc] == 1;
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
                console.log(gameRoom.players[userId].shipLoc)
                socket.emit("shipPlacement", result, gameRoom.players[userId].activeShip);
                gameRoom.players[userId].activeShip = null;
            }
            else {
                socket.emit("shipPlacementRejected", "This ship cannot be placed here.")
            }
        }
    })
    on("shipReplacement", (shipName, index) => {
        if (isRoomExpiring() || !isRoomWaiting()) return;
        if (!isShipName(shipName) || !isValidCell(index)) {
            socket.emit("alert", "Unknown ship selected.");
            return;
        }
        if (gameRoom.players[userId].shipLoc[shipName].length == 0) {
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
    on("start", () => {
        if (isRoomExpiring() || !isRoomWaiting()) return;
        if (gameRoom.isSinglePlayer == true && gameRoom.start == false) {
            if (gameRoom.players[userId].numPlaceShip == 5) {
                const opponent = generateRandomString(10);
                gameRoom.players[opponent] = new Computer(opponent);
                gameRoom.players[userId].opponent = opponent;
                gameRoom.turn = userId;
                randomBoatPlacement(gameRoom.roomCode, opponent);
                gameRoom.start = true;
                gameRoom.status = 'in_progress';
                socket.emit("start");
                socket.emit("turn");
                socket.emit("message", timestampMessage(createShipLocationMessage(gameRoom.players[userId].shipLoc)));
                gameRoom.gameStartTime = new Date();
            } else {
                socket.emit("not enough ship", "Please place all your ship before starting");
            }
        }
        else if (gameRoom.isSinglePlayer == false && gameRoom.start == false && gameRoom.status == 'waiting') {
            const opponent = gameRoom.players[userId].opponent;
            // console.log("userId:", userId)
            // opponent = checkForMPOpponent(userId);
            if (gameRoom.players[userId].numPlaceShip != 5) {
                socket.emit("not enough ship", "Please place all your ship before starting")
            }
            else if (opponent == null) {
                socket.emit("info", "Waiting for a player to join");
            }
            else if (opponent != null && gameRoom.players[opponent].numPlaceShip != 5) {
                socket.emit("info", "Your opponent is not ready yet, please wait");
            }
            else if (opponent != null && gameRoom.players[opponent].numPlaceShip == 5) {
                // console.log("players array", players)
                gameRoom.start = true;
                gameRoom.status = 'in_progress'
                gameRoom.gameStartTime = new Date();
                socket.emit("start");
                socket.emit("message", timestampMessage(createShipLocationMessage(gameRoom.players[userId].shipLoc)));
                io.to(gameRoom.players[opponent].socketId).emit("ostart");
                io.to(gameRoom.players[opponent].socketId).emit("info", "Game has started, it's your opponent's turn")
                socket.emit("turn");
                gameRoom.turn = userId;
            }

        }
        // gameRoom.players[userId].displayGrid()
        //gameStartTime = new Date();
    })
    on("restartSinglePlayer", () => {
        if (!gameRoom || isRoomExpiring() || !gameRoom.isSinglePlayer || !gameRoom.players[userId]) {
            return;
        }

        const player = gameRoom.players[userId];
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
        gameRoom.gameEndPromise = null;
        gameRoom.savedGame = null;

        notifyOtherSocketsGameClaimed(gameRoom.roomCode);
        socket.emit("restartGame");
        socket.emit("message", timestampMessage(createShipLocationMessage(player.shipLoc)));
    });
    on("ostart", () => {
        if (isRoomExpiring()) return;
        const player = gameRoom && gameRoom.players[userId];
        if (!player) return;
        socket.emit("message", timestampMessage(createShipLocationMessage(player.shipLoc)))
    })
    on("attack", async (pos) => {
        if (!isValidCell(pos)) return;
        if (gameRoom && gameRoom.start && gameRoom.status === 'in_progress' && !isRoomExpiring()) {
            const attacker = gameRoom.players[userId];
            const opponentId = attacker && attacker.opponent;
            const opponent = opponentId && gameRoom.players[opponentId];
            if (!attacker || attacker.disconnecting ||
                !opponent ||
                opponent.disconnecting) {
                return;
            }
            // The server owns turn order: ignore attacks outside the player's turn or while the AI is moving.
            if (gameRoom.turn !== userId) {
                return;
            }
            switch (opponent.board[pos]) {
                case 1: {
                    handleHitComm(userId, opponentId, pos, gameRoom.roomCode);
                    await handleDestroyComm(userId, opponentId, pos, gameRoom.roomCode);
                    break;
                }
                case 2:
                case 3:
                case 4:
                    socket.emit('alert', "This location is not available to attack")
                    break;
                case 0: {
                    handleMissComm(userId, opponentId, pos, gameRoom.roomCode);
                    if (gameRoom.isSinglePlayer) {
                        socket.emit("info", "The AI is thinking ...")
                        scheduleComputerMove(userId, socket, opponentId, gameRoom.roomCode);
                    }
                    break;
                }
            }
        }
    })
    on('command', (commandString) => {
        if (isRoomExpiring() || !isRoomWaiting()) return;
        if (typeof commandString !== 'string' || commandString.length > COMMAND_MAX_LENGTH) {
            socket.emit('alert', 'Invalid command format');
            return;
        }

        let command;
        try {
            command = JSON.parse(commandString);
        } catch {
            socket.emit('error', 'Invalid JSON format');
            return;
        }

        if (!isValidShipPlacement(command)) {
            socket.emit('alert', 'Invalid command format');
            return;
        }

        // Keep only the known ships so unexpected keys never reach the game state.
        const player = gameRoom.players[userId];
        const placement = {};
        for (const shipName of Object.keys(ships)) {
            placement[shipName] = [...command[shipName]];
        }
        player.shipLoc = placement;
        player.board = Array(100).fill(0);
        Object.values(placement).forEach((positions) => {
            positions.forEach((position) => {
                player.board[position] = 1;
            });
        });
        player.numPlaceShip = 5;
        socket.emit("randomresult", player.shipLoc);
    })
    on('message', (message) => {
        if (!gameRoom || isRoomExpiring()) return;
        const player = gameRoom.players[userId];
        if (!player) return;

        const validation = validateChatText(message);
        if (!validation.ok) {
            if (validation.reason === 'too_long') {
                socket.emit("info", `Messages can be at most ${CHAT_MESSAGE_MAX_LENGTH} characters.`);
            }
            return;
        }
        if (!chatLimiter.tryConsume()) {
            socket.emit("info", "You are sending messages too quickly. Please wait a moment.");
            return;
        }

        const chatMessage = addMessage(gameRoom, { [player.userName]: validation.text });
        io.to(gameRoom.roomCode).emit("message", chatMessage)
    });
    const handleDisconnect = async (reason, details) => {  // now it is using oquit of the opponent on the server side to subtract connected clients
        console.log(socket.id, "Disconnected in server side because", reason, "details", details);
        console.log("in socket.on disconnect: socket.rooms", socket.rooms, "socket.data.roomCode", socket.data.roomCode)
        const forceDisconnect = reason == "server namespace disconnect" ||
            reason == "client namespace disconnect" ||
            reason == "server shutting down";

        const ownsGameRoomSocket = userId != null && gameRoom != null &&
            gameRooms[gameRoom.roomCode] === gameRoom &&
            gameRoom.players[userId] != null &&
            !gameRoom.players[userId].disconnecting &&
            gameRoom.players[userId].socketId === socket.id;
        if (ownsGameRoomSocket) {
            const opponent = gameRoom.players[userId].opponent;
            if (forceDisconnect && !gameRoom.start) {
                gameRoom.players[userId].disconnecting = true;
                const userIds = gameRoom.status === 'finished'
                    ? [userId]
                    : !gameRoom.isSinglePlayer && gameRoom.players[opponent] &&
                    gameRoom.players[opponent].connected
                    ? [userId]
                    : Object.keys(gameRoom.players);
                notifyReconnectDismissed(userIds, gameRoom.roomCode);
            }
            if (gameRoom.isSinglePlayer && gameRoom.start == false) {
                if (forceDisconnect) {
                    const user = await User.findById(userId)
                    user.currGameRoom = null;
                    await user.save();
                    deleteGameRoom(gameRoom.roomCode);
                } else {
                    gameRoom.players[userId].connected = false;
                    gameRoom.players[userId].disconnectedAt = Date.now();
                }
            }
            else if (gameRoom.isSinglePlayer && gameRoom.start == true) {
                if (gameRoom.players[userId].connected == true) {
                    gameRoom.players[userId].connected = false;
                    gameRoom.players[userId].disconnectedAt = Date.now();
                    addMessage(gameRoom, { "admin": `Player ${gameRoom.players[userId].userName} disconnected` });
                }
            }
            else if (gameRoom.isSinglePlayer == false && gameRoom.start == false) {
                if (forceDisconnect) {
                    if (gameRoom.status === 'finished') {
                        const player = gameRoom.players[userId];
                        player.connected = false;
                        player.disconnectedAt = null;
                        player.disconnecting = false;
                        player.reconnectDisabled = true;
                        player.socketId = null;
                        notifyFinishedGameAvailable(gameRoom);
                        scheduleFinishedRoomExpiry(gameRoom);
                        await cleanupFinishedRoomIfUnused(gameRoom);
                    } else if (opponent && gameRoom.players[opponent] && gameRoom.players[opponent].connected == true) {
                        gameRoom.players[opponent].opponent = null;
                        const message = `Your opponent ${gameRoom.players[userId].userName} has left`
                        io.to(gameRoom.players[opponent].socketId).emit("info", message)
                        const chatMessage = addMessage(gameRoom, { "admin": `Player ${gameRoom.players[userId].userName} has left` });
                        io.to(gameRoom.players[opponent].socketId).emit("message", chatMessage)
                        delete gameRoom.players[userId]
                    } else {
                        deleteGameRoom(gameRoom.roomCode);
                    }
                    const user = await User.findById(userId)
                    user.currGameRoom = null;
                    await user.save();
                }
                else {
                    gameRoom.players[userId].connected = false;
                    gameRoom.players[userId].disconnectedAt = Date.now();
                    if (opponent && gameRoom.players[opponent].connected &&
                        gameRoom.players[opponent].socketId) {
                        const message = addMessage(gameRoom, { admin: `Player ${gameRoom.players[userId].userName} disconnected` });
                        io.to(gameRoom.players[opponent].socketId).emit("info", "Your opponent disconnected while the room was waiting.");
                        io.to(gameRoom.players[opponent].socketId).emit("message", message);
                    }
                }
            }
            else if (gameRoom.isSinglePlayer == false && gameRoom.start == true) {
                if (gameRoom.players[userId].connected == true) {
                    gameRoom.players[userId].connected = false;
                    gameRoom.players[userId].disconnectedAt = Date.now();
                    const chatMessage = addMessage(gameRoom, { "admin": `Player ${gameRoom.players[userId].userName} disconnected` });
                    if (gameRoom.players[opponent].connected == true) {
                        const message = `Your opponent, ${gameRoom.players[userId].userName}, has been disconnected. You can wait up to five minutes for them to return, or you can quit now and claim the win.`;
                        io.to(gameRoom.players[opponent].socketId).emit("info", message)
                        io.to(gameRoom.players[opponent].socketId).emit("opponentDisconnected");
                        io.to(gameRoom.players[opponent].socketId).emit("message", chatMessage)
                    }
                    else {
                        gameRoom.firstDisconnect = opponent;
                    }
                }
            }
        }
        const remainingRoom = gameRoom && gameRooms[gameRoom.roomCode];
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
            scheduleReconnectExpiry(gameRoom);
            if (Date.now() - disconnectedPlayer.disconnectedAt <= RECONNECT_GRACE_PERIOD_MS) {
                for (const candidate of io.sockets.sockets.values()) {
                    if (candidate.userId === userId && candidate.id !== socket.id) {
                        candidate.emit("reconnectAvailable", {
                            activeElsewhere: false,
                            roomCode: gameRoom.roomCode,
                            finished: Boolean(isFinished)
                        });
                    }
                }
            }
        }
    };

    const removeUserSocket = () => {
        const sockets = userSockets.get(userId);
        if (sockets) {
            sockets.delete(socket.id);
            if (sockets.size === 0) {
                userSockets.delete(userId); // Optional: cleanup if no sockets remain
                console.log(`User ${userId} has no more active sockets.`);
                io.emit("userCountUpdate", userSockets.size)
            }
            console.log("userSockets after deleting in disconnect event", userSockets)
        }
    };

    on('disconnect', async (reason, details) => {
        try {
            await handleDisconnect(reason, details);
        } finally {
            removeUserSocket();
        }
    })

    const handleHome = async (claimDisconnectedOpponentWin = false) => {
        if (isRoomExpiring()) {
            if (claimDisconnectedOpponentWin) {
                socket.emit("claimWinUnavailable", "gameClosing");
            } else {
                socket.emit("info", "This game is closing. Please wait.");
            }
            return;
        }
        let leavingRoom = null;
        let leavingPlayer = null;
        try {
            if (claimDisconnectedOpponentWin) {
                const opponentId = gameRoom && gameRoom.players[userId] && gameRoom.players[userId].opponent;
                const opponentPlayer = opponentId && gameRoom.players[opponentId];
                const opponentSocketIsConnected = Boolean(opponentPlayer && opponentPlayer.connected &&
                    opponentPlayer.socketId && io.sockets.sockets.has(opponentPlayer.socketId));
                if (!gameRoom || !gameRoom.start || gameRoom.isSinglePlayer || !opponentPlayer ||
                    opponentSocketIsConnected) {
                    socket.emit(
                        "claimWinUnavailable",
                        opponentSocketIsConnected ? "opponentConnected" : "gameStateChanged"
                    );
                    return;
                }
            }

            const roomCode = gameRoom.roomCode;
            leavingRoom = gameRoom;
            leavingPlayer = gameRoom.players[userId];
            const opponentId = leavingPlayer.opponent;
            const opponentPlayer = opponentId && gameRoom.players[opponentId];
            const wasInProgress = gameRoom.start;
            const wasFinished = gameRoom.status === 'finished';
            leavingPlayer.disconnecting = true;
            socket.data.roomCode = null;
            socket.leave(roomCode);

            if (wasInProgress) {
                const opponentSocketIsConnected = Boolean(opponentPlayer &&
                    opponentPlayer.connected &&
                    opponentPlayer.socketId &&
                    io.sockets.sockets.has(opponentPlayer.socketId));
                const outcome = getQuitOutcome({
                    userId,
                    opponentId,
                    isMultiplayer: !gameRoom.isSinglePlayer,
                    opponentConnected: opponentSocketIsConnected
                });
                await handleGameEndDB(outcome.winnerId, outcome.loserId, "Quit", roomCode);
                gameRoom.start = false;
                gameRoom.status = 'finished';
                gameRoom.firstDisconnect = null;
                if (!gameRoom.isSinglePlayer && opponentPlayer && opponentSocketIsConnected) {
                    io.to(opponentPlayer.socketId).emit(
                        "oquit",
                        `Your opponent ${leavingPlayer.userName} has quit, you have won!`,
                        await findLast10GamesForUser(opponentId),
                        await calculateWinRate(opponentId),
                        getUnhitShipLocations(opponentPlayer.allHitLocations, leavingPlayer.shipLoc)
                    );
                }
                if (gameRoom.isSinglePlayer) {
                    notifyReconnectDismissed([userId], roomCode);
                    deleteGameRoom(roomCode);
                }
            } else if (!wasFinished && !gameRoom.isSinglePlayer && opponentPlayer) {
                const opponentSocketIsConnected = Boolean(opponentPlayer.connected &&
                    opponentPlayer.socketId &&
                    io.sockets.sockets.has(opponentPlayer.socketId));
                notifyReconnectDismissed(
                    opponentSocketIsConnected ? [userId] : Object.keys(gameRoom.players),
                    roomCode
                );
                if (opponentSocketIsConnected) {
                    io.to(opponentPlayer.socketId).emit(
                        "info",
                        `Your opponent ${opponentPlayer.userName} left`
                    );
                    const message = addMessage(gameRoom, {
                        admin: `Player ${leavingPlayer.userName} left the game room.`
                    });
                    io.to(opponentPlayer.socketId).emit("message", message);
                } else {
                    deleteGameRoom(roomCode);
                }
                opponentPlayer.opponent = null;
                delete gameRoom.players[userId];
            } else if (!wasFinished || gameRoom.isSinglePlayer) {
                notifyReconnectDismissed([userId], roomCode);
                deleteGameRoom(roomCode);
            }

            if (gameRoom.status === 'finished' && !gameRoom.isSinglePlayer &&
                gameRooms[roomCode] === gameRoom) {
                if (wasFinished && opponentPlayer && opponentPlayer.connected &&
                    opponentPlayer.socketId && io.sockets.sockets.has(opponentPlayer.socketId)) {
                    io.to(opponentPlayer.socketId).emit("info", `Your opponent ${opponentPlayer.userName} left`);
                    const message = addMessage(gameRoom, {
                        admin: `Player ${leavingPlayer.userName} left the game.`
                    });
                    io.to(opponentPlayer.socketId).emit("message", message);
                }
                leavingPlayer.connected = false;
                leavingPlayer.disconnectedAt = null;
                leavingPlayer.disconnecting = false;
                leavingPlayer.reconnectDisabled = true;
                leavingPlayer.socketId = null;
                notifyReconnectDismissed([userId], roomCode);
                notifyFinishedGameAvailable(gameRoom);
                scheduleFinishedRoomExpiry(gameRoom);
                await cleanupFinishedRoomIfUnused(gameRoom);
            }

            let games, allGameStats;
            games = await findLast10GamesForUser(userId);
            allGameStats = await calculateWinRate(userId);
            socket.emit("home", games, allGameStats);
            const user = await User.findById(userId)
            user.currGameRoom = null;
            await user.save();
            gameRoom = null;
        } catch (err) {
            console.error(`error handling game end DB: ${err}`);
            if (leavingRoom && leavingPlayer &&
                gameRooms[leavingRoom.roomCode] === leavingRoom &&
                leavingRoom.players[userId] === leavingPlayer &&
                !leavingPlayer.reconnectDisabled) {
                leavingPlayer.disconnecting = false;
                leavingPlayer.connected = true;
                socket.data.roomCode = leavingRoom.roomCode;
                socket.join(leavingRoom.roomCode);
            }
            socket.emit("homeError", "Could not return Home. Please try again.");
        }
    };

    on("home", () => handleHome());
    on("claimWin", () => handleHome(true));

    //     socket.on("oquit", () => {
    //         // let tempMessage = gameRoom.players[userId].messages
    //         // gameRoom.players[userId].reset();
    //         // gameRoom.players[userId].messages = tempMessage
    //         gameRoom.start = false;
    //         //connectedMPClients--;
    //     })
});

function startBackgroundTasks() {
    backgroundIntervals.push(setInterval(async () => {
        const timeout = 600 * 1000;
        const inactiveSince = new Date(Date.now() - timeout);

        try {
            await User.updateMany(
                { lastSeen: { $lt: inactiveSince }, isLoggedIn: true },
                { $set: { isLoggedIn: false } }
            );
        } catch (err) {
            console.error('Error logging out inactive users:', err);
        }
    }, 500000));

}

// Serve static files from React
const buildDirectory = path.join(projectRoot, 'build');
app.use(express.static(buildDirectory));

app.use('/api', (req, res) => {
    res.status(404).json({ message: 'API route not found' });
});

// Serve React app for any route not handled by API
app.get('*', (req, res) => {
    res.sendFile(path.join(buildDirectory, 'index.html'));
});

async function startServer() {
    if (!uri) throw new Error('MONGO_URI must be configured');
    if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET must be configured');

    await mongoose.connect(uri, mongooseOptions);
    console.log('MongoDB connected');
    await logoutAllPlayers();
    startBackgroundTasks();
    server.listen(PORT, () => {
        console.log(`Server is listening on port ${PORT}`);
    });
}

let isShuttingDown = false;
async function shutdown(signal) {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`Shutting down server after ${signal}...`);
    backgroundIntervals.forEach(clearInterval);
    for (const timer of reconnectExpiryTimers.values()) {
        clearTimeout(timer);
    }
    reconnectExpiryTimers.clear();

    try {
        await logoutAllPlayers();
    } catch (error) {
        console.error('Error logging out players during shutdown:', error);
        process.exitCode = 1;
    }

    await new Promise((resolve) => io.close(resolve));
    try {
        await mongoose.disconnect();
    } catch (error) {
        console.error('Error disconnecting MongoDB during shutdown:', error);
        process.exitCode = 1;
    }
}

if (require.main === module) {
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));

    // After an unexpected error the process state is unknown: log it, shut down cleanly, and
    // let the process manager restart the server (force exit if shutdown hangs).
    const handleFatalError = (kind) => (error) => {
        console.error(`Fatal ${kind}:`, error);
        process.exitCode = 1;
        setTimeout(() => process.exit(1), 10000).unref();
        shutdown(kind);
    };
    process.on('uncaughtException', handleFatalError('uncaughtException'));
    process.on('unhandledRejection', handleFatalError('unhandledRejection'));

    startServer().catch(async (error) => {
        console.error('Server startup failed:', error);
        try {
            await mongoose.disconnect();
        } catch (disconnectError) {
            console.error('Error disconnecting MongoDB after startup failure:', disconnectError);
        }
        process.exitCode = 1;
    });
}

module.exports = { server, io };
