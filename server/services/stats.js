const mongoose = require('mongoose');
const User = require('../models/User');
const Game = require('../models/Game');
const logger = require('../logger');

async function findLast10GamesForUser(userId) {
    try {
        // Ensure the userId is a valid ObjectId
        if (!mongoose.Types.ObjectId.isValid(userId)) {
            throw new Error('Invalid user ID');
        }
        const user = await User.findById(userId);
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
        logger.error('Error finding games for user:', error);
        throw error;
    }
}

async function calculateWinRate(userId) {
    try {
        // Ensure the userId is a valid ObjectId
        if (!mongoose.Types.ObjectId.isValid(userId)) {
            throw new Error('Invalid user ID');
        }

        const user = await User.findById(userId);
        const games = await Game.find({ _id: { $in: user.games } });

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
        logger.error('Error calculating win rate:', error);
        throw error;
    }
}

module.exports = { findLast10GamesForUser, calculateWinRate };
