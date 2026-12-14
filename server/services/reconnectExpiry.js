const { Player } = require('./gameSession');
const { getReconnectExpiryAt, selectExpiredPlayer } = require('./reconnectExpiryPolicy');

function createReconnectExpiryScheduler({
    gameRooms, reconnectExpiryTimers, reconnectGracePeriodMs, clearReconnectExpiryTimer,
    scheduleFinishedRoomExpiry, abandonExistingGame, deleteGameRoom,
    cleanupFinishedRoomIfUnused, rescheduleRoomReconnectExpiry
}) {
    const scheduleReconnectExpiry = (currentRoom, retryDelayMs = 0) => {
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

        const expiryAt = getReconnectExpiryAt(disconnectedPlayers, reconnectGracePeriodMs);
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
                reconnectGracePeriodMs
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
                gracePeriodMs: reconnectGracePeriodMs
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
    };

    return scheduleReconnectExpiry;
}

module.exports = createReconnectExpiryScheduler;
