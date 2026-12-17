const path = require('path');
const projectRoot = path.resolve(__dirname, '..');
require('dotenv').config({ path: path.join(projectRoot, '.env') });
const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const mongoose = require('mongoose');
const User = require('./models/User');
const jwt = require('jsonwebtoken');
const cookie = require('cookie');
const createRoomLifecycle = require('./services/roomLifecycle');
const createCombatHandlers = require('./services/combat');
const createComputerAI = require('./services/computerAI');
const createConnectionHandler = require('./socket/connection');
const { timestampMessage } = require('./services/chatMessages');
const { EMAIL_COLLATION } = require('./services/authPolicy');
const { findLast10GamesForUser, calculateWinRate } = require('./services/gameStats');
const { isGuestId, getActiveGuest, pruneGuests } = require('./services/guestSessions');
const createAuthRouter = require('./routes/auth');
const {
    ships,
    getShipPlacement
} = require('./services/battleshipRules');
const app = express();
if (process.env.TRUST_PROXY) {
    const trustProxy = process.env.TRUST_PROXY.trim();
    if (/^\d+$/.test(trustProxy)) {
        const hops = Number(trustProxy);
        if (!Number.isSafeInteger(hops)) {
            throw new Error('TRUST_PROXY hop count must be a safe integer');
        }
        app.set('trust proxy', hops);
    } else {
        app.set('trust proxy', trustProxy);
    }
}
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

app.use(helmet());

const buildDirectory = path.join(projectRoot, 'build');
// Vite modules send Origin even for same-origin requests; public assets need no API CORS rejection.
app.use('/assets', (req, res, next) => {
    res.vary('Origin');
    next();
}, cors({
    ...corsOptions,
    origin: (origin, callback) => callback(null, isAllowedOrigin(origin))
}), express.static(path.join(buildDirectory, 'assets')));
app.use(cors(corsOptions));

const RECONNECT_GRACE_PERIOD_MS = 5 * 60 * 1000;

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
    if (Object.keys(gameRoom.players).some(isGuestId) && gameRoom.messages.length > 500) {
        gameRoom.messages.splice(0, gameRoom.messages.length - 500);
    }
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

const players = {};
const gameRooms = {}; // roomCode => game session
const reconnectExpiryTimers = new Map();
const {
    clearReconnectExpiryTimer,
    deleteGameRoom,
    notifyReconnectDismissed,
    notifyFinishedGameAvailable,
    scheduleFinishedRoomExpiry,
    cleanupFinishedRoomIfUnused
} = createRoomLifecycle({
    gameRooms,
    reconnectExpiryTimers,
    io,
    reconnectGracePeriodMs: RECONNECT_GRACE_PERIOD_MS
});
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
}

const { handleMissComm, handleHitComm, handleDestroyComm } = createCombatHandlers({
    gameRooms,
    io,
    addMessage,
    handleAIDestroy: (...args) => handleAIDestroy(...args),
    notifyFinishedGameAvailable,
    scheduleFinishedRoomExpiry
});
const { computerMove, handleAIDestroy } = createComputerAI({
    gameRooms, io, handleMissComm, handleHitComm, handleDestroyComm
});
app.use('/api/auth', createAuthRouter({
    findLast10GamesForUser,
    calculateWinRate,
    notifyLogout: (userId, currentSocketId) => {
        const sockets = userSockets.get(userId);
        if (sockets) {
            for (const socketId of sockets) {
                if (socketId !== currentSocketId) {
                    io.to(socketId).emit("logout");
                }
                if (isGuestId(userId)) {
                    const guestSocket = io.sockets.sockets.get(socketId);
                    if (guestSocket) guestSocket.disconnect(true);
                }
            }
        }

        userSockets.delete(userId);
        delete players[userId];
        io.emit("userCountUpdate", userSockets.size);
    }
}));

io.use((socket, next) => {
    const cookies = socket.request.headers.cookie;
    if (!cookies) {
        return next(new Error("Authentication error: No cookies"));
    }

    const parsedCookies = cookie.parseCookie(cookies);
    const token = parsedCookies.token;

    if (!token) {
        return next(new Error("Authentication error: Token cookie missing"));
    }

    try {
        const payload = jwt.verify(token, process.env.JWT_SECRET);
        if (payload.type === 'guest' || isGuestId(payload.userId)) {
            const guest = payload.type === 'guest' && getActiveGuest(payload.userId);
            if (!guest) return next(new Error("Authentication error: Invalid token"));
            const socketCount = [...io.sockets.sockets.values()].filter((candidate) =>
                candidate.userId === guest._id).length;
            if (socketCount >= 4) return next(new Error("Guest connection limit reached"));
            socket.guestExpiresAt = guest.expiresAt;
            socket.userId = guest._id;
            socket.userName = guest.userName;
            return next();
        }
        socket.userId = payload.userId;
        socket.userName = payload.userName;
        next();
    } catch {
        return next(new Error("Authentication error: Invalid token"));
    }
});


io.on('connection', createConnectionHandler({
    io,
    gameRooms,
    userSockets,
    gameStartOperations,
    reconnectExpiryTimers,
    reconnectGracePeriodMs: RECONNECT_GRACE_PERIOD_MS,
    clearReconnectExpiryTimer,
    deleteGameRoom,
    notifyReconnectDismissed,
    notifyFinishedGameAvailable,
    scheduleFinishedRoomExpiry,
    cleanupFinishedRoomIfUnused,
    addMessage,
    randomBoatPlacement,
    width,
    handleHitComm,
    handleMissComm,
    handleDestroyComm,
    computerMove
}));

function startBackgroundTasks() {
    backgroundIntervals.push(setInterval(pruneGuests, 60000));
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
app.use(express.static(buildDirectory));

app.use('/api', (req, res) => {
    res.status(404).json({ message: 'API route not found' });
});

// Serve React app for any route not handled by API
app.get('/{*splat}', (req, res) => {
    res.sendFile(path.join(buildDirectory, 'index.html'));
});

async function startServer() {
    if (!uri) throw new Error('MONGO_URI must be configured');
    if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET must be configured');

    await mongoose.connect(uri, mongooseOptions);
    console.log('MongoDB connected');
    try {
        await User.collection.createIndex(
            { email: 1 },
            { name: 'email_case_insensitive_unique', unique: true, collation: EMAIL_COLLATION }
        );
    } catch (error) {
        if (error.code === 11000) {
            throw new Error('Cannot start: existing accounts have case-insensitive duplicate emails. Resolve the conflicts before starting the server.', { cause: error });
        }
        throw error;
    }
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

module.exports = { app, server, io };
