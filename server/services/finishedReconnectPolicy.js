function isFinishedPlayerReconnectable(player, now, gracePeriodMs) {
    if (!player || player.reconnectDisabled || player.reconnectExpired) {
        return false;
    }

    if (player.connected) {
        return true;
    }

    return Number.isFinite(player.disconnectedAt) &&
        now >= player.disconnectedAt &&
        now - player.disconnectedAt <= gracePeriodMs;
}

function getExpiredFinishedPlayers(players, now, gracePeriodMs) {
    return players.filter(([, player]) =>
        player &&
        !player.connected &&
        !player.reconnectDisabled &&
        !player.reconnectExpired &&
        Number.isFinite(player.disconnectedAt) &&
        now - player.disconnectedAt >= gracePeriodMs
    );
}

function getReconnectableFinishedPlayers(room, now, gracePeriodMs) {
    if (!room || room.reconnectDisabled || room.start ||
        room.status !== 'finished' || !room.savedGame) {
        return [];
    }

    return Object.entries(room.players).filter(([, player]) =>
        player &&
        !player.reconnectDisabled &&
        !player.reconnectExpired &&
        player.opponent &&
        room.players[player.opponent] &&
        isFinishedPlayerReconnectable(player, now, gracePeriodMs)
    );
}

module.exports = {
    isFinishedPlayerReconnectable,
    getExpiredFinishedPlayers,
    getReconnectableFinishedPlayers
};
