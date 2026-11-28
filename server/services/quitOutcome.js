function getQuitOutcome({ userId, opponentId, isMultiplayer, opponentConnected }) {
    if (isMultiplayer && !opponentConnected) {
        return { winnerId: userId, loserId: opponentId };
    }

    return { winnerId: opponentId, loserId: userId };
}

module.exports = { getQuitOutcome };
