const mongoose = require('mongoose');
const User = require('../models/User');
const Game = require('../models/Game');
const { isGuestId } = require('./guestSessions');

async function findLast10GamesForUser(userId) {
    if (isGuestId(userId)) return [];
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
    if (isGuestId(userId)) return { wins: 0, losses: 0, winRate: 0 };
    try {
        // Ensure the userId is a valid ObjectId
        if (!mongoose.Types.ObjectId.isValid(userId)) {
            throw new Error('Invalid user ID');
        }

        const user = await User.findById(userId);
        const [totals] = await Game.aggregate([
            { $match: { _id: { $in: user.games } } },
            {
                $group: {
                    _id: null,
                    totalGames: { $sum: 1 },
                    wins: { $sum: { $cond: [{ $eq: [{ $toString: '$winner.user' }, userId.toString()] }, 1, 0] } },
                    losses: { $sum: { $cond: [{ $eq: [{ $toString: '$loser.user' }, userId.toString()] }, 1, 0] } }
                }
            }
        ]);
        const { totalGames, wins, losses } = totals || { totalGames: 0, wins: 0, losses: 0 };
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

module.exports = { findLast10GamesForUser, calculateWinRate };
