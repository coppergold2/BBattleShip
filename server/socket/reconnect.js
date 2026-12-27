const { isFinishedPlayerReconnectable } = require('../services/finishedReconnectPolicy');

function registerReconnectHandlers({
    socket, userId, io, gameRooms, restoreCurrentRoom, emitLoginRestore,
    reportLoginRestoreError, reportReconnectError, reconnectGracePeriodMs
}) {
    const handleLoginRestore = async (message = "Select Your Mode", restoreResult = null) => {
        if (!restoreResult) {
            restoreResult = await restoreCurrentRoom({ claim: false });
        }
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
                message,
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
                        reconnectGracePeriodMs
                    );
                return Boolean(player && !player.connected &&
                    player.disconnectedAt != null &&
                    Date.now() - player.disconnectedAt <= reconnectGracePeriodMs &&
                    !player.reconnectDisabled &&
                    !player.reconnectExpired &&
                    (isWaiting || isInProgress || isFinished));
            };
            await emitLoginRestore(message, isStillAvailable);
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
            await emitLoginRestore(message);
        }
    };

    socket.on("restoreLogin", async () => {
        try {
            await handleLoginRestore();
        } catch (error) {
            reportLoginRestoreError(error);
        }
    });

    socket.on("reconnectGame", async () => {
        try {
            const restoreResult = await restoreCurrentRoom({ allowTakeover: true });
            if (!restoreResult.restored) {
                const message = restoreResult.pendingSocketId
                    ? "This game is still active in another tab."
                    : "This game is no longer available to reconnect.";
                socket.emit("reconnectUnavailable", message);
            }
        } catch (error) {
            reportReconnectError(error);
        }
    });

    return handleLoginRestore;
}

module.exports = registerReconnectHandlers;
