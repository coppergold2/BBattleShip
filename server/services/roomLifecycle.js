const User = require('../models/User');
const { Player } = require('./gameSession');
const {
    isFinishedPlayerReconnectable,
    getExpiredFinishedPlayers,
    getReconnectableFinishedPlayers
} = require('./finishedReconnectPolicy');

function createRoomLifecycle({ gameRooms, reconnectExpiryTimers, io, reconnectGracePeriodMs }) {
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
            reconnectGracePeriodMs
        );
        for (const [userId, player] of reconnectablePlayers) {
            if (!(player instanceof Player)) {
                continue;
            }

            const ownerSocket = player.connected && player.socketId
                ? io.sockets.sockets.get(player.socketId)
                : null;
            const isReconnectable = !player.connected &&
                isFinishedPlayerReconnectable(player, now, reconnectGracePeriodMs);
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
            player.disconnectedAt + reconnectGracePeriodMs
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
                reconnectGracePeriodMs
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
                isFinishedPlayerReconnectable(player, Date.now(), reconnectGracePeriodMs)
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
                    isFinishedPlayerReconnectable(player, now, reconnectGracePeriodMs)))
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

    return {
        clearReconnectExpiryTimer,
        deleteGameRoom,
        notifyReconnectDismissed,
        notifyFinishedGameAvailable,
        scheduleFinishedRoomExpiry,
        cleanupFinishedRoomIfUnused
    };
}

module.exports = createRoomLifecycle;
