function getOpponentStatus(room, player) {
    const opponent = player.opponent && room.players[player.opponent];
    if (!opponent) return { status: 'waiting', userName: null };
    const status = opponent.connected
        ? 'connected'
        : opponent.reconnectDisabled || opponent.reconnectExpired
            ? 'disconnected'
            : 'temporary';
    return { status, userName: opponent.userName };
}

function notifyOpponentStatus(io, room, player) {
    const opponent = player.opponent && room.players[player.opponent];
    const socket = opponent && opponent.connected && opponent.socketId &&
        io.sockets.sockets.get(opponent.socketId);
    if (socket) socket.emit('opponentStatus', getOpponentStatus(room, opponent));
}

module.exports = { getOpponentStatus, notifyOpponentStatus };
