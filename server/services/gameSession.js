const { randomUUID } = require('node:crypto');

function generateRoomCode(length = 6) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I/O/1/0
    let code = '';
    for (let i = 0; i < length; i++) {
        code += chars[Math.floor(Math.random() * chars.length)];
    }
    return code;
}

function createGameSession(gameRooms, { isSinglePlayer = false, playerId, socketId, userName }) {
    let roomCode;
    do {
        roomCode = generateRoomCode();
    } while (gameRooms[roomCode]); // avoid collision

    const gameId = randomUUID();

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
        this.firstTimeHitNewShip = false;
        this.possHitDirections = [-1, -1, -1, -1] // north, west, south, east
        this.curHitDirection = null; // contain the direction of hit 0,1,2,3 representing north, west, south, east
        this.opponentShipRemain = { 'destroyer': 1, 'submarine': 1, 'cruiser': 1, 'battleship': 1, 'carrier': 1, 'minSizeShip': 2, 'maxSizeShip': 5 }
        this.userName = "AI"
    }
}

module.exports = { createGameSession, Player, Computer };
