const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const cookie = require('cookie');
const { rateLimit } = require('express-rate-limit');
const User = require('../models/User');
const { EMAIL_COLLATION, MIN_PASSWORD_LENGTH, MAX_PASSWORD_BYTES, isValidNewPassword } = require('../services/authPolicy');
const { SESSION_DURATION_MS, createGuest, getActiveGuest, revokeGuest } = require('../services/guestSessions');

function createAuthRouter({ findLast10GamesForUser, calculateWinRate, notifyLogout }) {
    const router = express.Router();

    const activeGuestFromRequest = (req) => {
        const { token } = cookie.parseCookie(req.headers.cookie || '');
        if (!token) return null;
        try {
            const payload = jwt.verify(token, process.env.JWT_SECRET);
            return payload.type === 'guest' ? getActiveGuest(payload.userId) : null;
        } catch {
            return null;
        }
    };

    const authRateLimit = (limit) => rateLimit({
        windowMs: 15 * 60 * 1000,
        limit,
        standardHeaders: true,
        legacyHeaders: false,
        message: { message: 'Too many authentication attempts. Please try again later.' }
    });

    router.post('/guest', authRateLimit(5), (req, res) => {
        const { token } = cookie.parseCookie(req.headers.cookie || '');
        if (token) {
            try {
                const payload = jwt.verify(token, process.env.JWT_SECRET);
                if (payload.type !== 'guest' || getActiveGuest(payload.userId)) {
                    return res.status(409).json({ message: 'End your current session before playing as a guest.' });
                }
            } catch {
                // An invalid or expired cookie does not represent an active session.
            }
        }
        let guest;
        try {
            guest = createGuest();
            const guestToken = jwt.sign(
                { userId: guest._id, userName: guest.userName, type: 'guest' },
                process.env.JWT_SECRET,
                { expiresIn: SESSION_DURATION_MS / 1000 }
            );
            res.cookie('token', guestToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: 'Lax',
                maxAge: SESSION_DURATION_MS
            });
            res.status(201).json({
                id: guest._id, userName: guest.userName, isGuest: true,
                games: [], allGameStats: { wins: 0, losses: 0, winRate: 0 }
            });
        } catch (error) {
            if (guest) revokeGuest(guest._id);
            console.error('Guest session error:', error);
            res.status(503).json({ message: 'Could not start a guest session. Please try again later.' });
        }
    });

    router.post('/login', authRateLimit(10), async (req, res) => {
        try {
            if (activeGuestFromRequest(req)) {
                return res.status(409).json({ message: 'End your guest session before signing in.' });
            }
            const { email, password } = req.body || {};
            if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
                return res.status(400).json({ message: 'Email and password are required' });
            }

            // Find user by email
            const user = await User.findOne({ email: email.trim() }).collation(EMAIL_COLLATION);
            if (!user) {
                return res.status(401).json({ message: 'Invalid email or password' });
            }

            // Check if already logged in
            //   if (user.isLoggedIn) {
            //     return res.status(403).json({ message: 'User is already logged in elsewhere' });
            //   }

            // Check password
            const isMatch = await bcrypt.compare(password, user.password);
            if (!isMatch) {
                return res.status(401).json({ message: 'Invalid email or password' });
            }

            // Create and sign a JWT
            const token = jwt.sign(
                {
                    userId: user._id,
                    userName: user.userName
                },
                process.env.JWT_SECRET,
                { expiresIn: '1h' }
            );
            // Update user's isLoggedIn status and lastSeen
            user.isLoggedIn = true;
            user.lastSeen = new Date();
            await user.save();
            const games = await findLast10GamesForUser(user._id);
            const allGameStats = await calculateWinRate(user._id);
            res.cookie('token', token, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: 'Lax',
                maxAge: 3600000
            });
            res.json({
                message: 'Login successful',
                id: user._id,
                userName: user.userName,
                games: games,
                allGameStats: allGameStats,
            });
        } catch (error) {
            console.error('Login error:', error);
            res.status(500).json({ message: 'Server error during login' });
        }
    });

    router.get('/session', async (req, res) => {
        try {
            const { token } = cookie.parseCookie(req.headers.cookie || '');
            if (!token) return res.status(401).json({ message: 'Authentication required' });

            let payload;
            try {
                payload = jwt.verify(token, process.env.JWT_SECRET);
            } catch {
                return res.status(401).json({ message: 'Invalid or expired session' });
            }

            if (payload.type === 'guest') {
                const guest = getActiveGuest(payload.userId);
                if (!guest) return res.status(401).json({ message: 'Invalid or expired session' });
                return res.json({
                    id: guest._id, userName: guest.userName, isGuest: true,
                    games: [], allGameStats: { wins: 0, losses: 0, winRate: 0 }
                });
            }
            const curUser = await User.findById(payload.userId);
            if (!curUser) {
                res.clearCookie('token', {
                    httpOnly: true,
                    secure: process.env.NODE_ENV === 'production',
                    sameSite: 'Lax',
                });
                return res.status(401).json({ message: 'Invalid or expired session' });
            }

            curUser.lastSeen = new Date();
            curUser.isLoggedIn = true;
            await curUser.save();

            const games = await findLast10GamesForUser(curUser._id);
            const allGameStats = await calculateWinRate(curUser._id);
            const newToken = jwt.sign(
                { userId: curUser._id, userName: curUser.userName },
                process.env.JWT_SECRET,
                { expiresIn: '1h' }
            );

            res.cookie('token', newToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: 'Lax',
                maxAge: 3600000
            });

            res.json({
                id: curUser._id,
                userName: curUser.userName,
                games,
                allGameStats
            });
        } catch (error) {
            console.error('verifyToken error:', error);
            res.status(500).json({ message: 'Server error while verifying session' });
        }
    });

    router.post('/register', authRateLimit(5), async (req, res) => {
        try {
            if (activeGuestFromRequest(req)) {
                return res.status(409).json({ message: 'End your guest session before creating an account.' });
            }
            const { userName, email, password } = req.body || {};
            if (
                typeof userName !== 'string' || !userName.trim() ||
                typeof email !== 'string' || !email.trim() ||
                typeof password !== 'string' || !password
            ) {
                return res.status(400).json({ message: 'Username, email, and password are required' });
            }
            if (!isValidNewPassword(password)) {
                return res.status(400).json({
                    message: `Password must be non-blank, at least ${MIN_PASSWORD_LENGTH} characters and at most ${MAX_PASSWORD_BYTES} UTF-8 bytes.`
                });
            }

            const normalizedEmail = email.trim();
            const normalizedUserName = userName.trim();
            const existingUser = await User.findOne({ email: normalizedEmail }).collation(EMAIL_COLLATION);
            if (existingUser) {
                return res.status(409).json({ message: 'Email already used' });
            }

            const salt = await bcrypt.genSalt(10);
            const hashedPassword = await bcrypt.hash(password, salt);

            const newUser = new User({
                userName: normalizedUserName,
                email: normalizedEmail,
                password: hashedPassword,
                isLoggedIn: true,
                lastSeen: new Date()
            });

            await newUser.save();

            const token = jwt.sign(
                {
                    userId: newUser._id,
                    userName: newUser.userName
                },
                process.env.JWT_SECRET,
                { expiresIn: '1h' }
            );

            const games = await findLast10GamesForUser(newUser._id);
            const allGameStats = await calculateWinRate(newUser._id);
            res.cookie('token', token, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: 'Lax',
                maxAge: 3600000
            });
            res.status(201).json({
                message: 'User registered successfully',
                id: newUser._id,
                userName: newUser.userName,
                games,
                allGameStats
            });
        } catch (error) {
            if (error.code === 11000) {
                return res.status(409).json({ message: 'Username or email is already in use' });
            }
            console.error('Registration error:', error);
            res.status(500).json({ message: 'Server error during registration' });
        }
    });


    router.post('/logout', async (req, res) => {
        try {
            const { token } = cookie.parseCookie(req.headers.cookie || '');
            if (!token) return res.status(401).json({ message: 'Authentication required' });

            let decoded;
            try {
                decoded = jwt.verify(token, process.env.JWT_SECRET);
            } catch {
                return res.status(401).json({ message: 'Invalid or expired session' });
            }
            const userId = decoded.userId;

            if (decoded.type === 'guest') {
                if (!getActiveGuest(userId)) return res.status(401).json({ message: 'Invalid or expired session' });
                revokeGuest(userId);
                notifyLogout(userId, req.body && req.body.socketId);
                res.clearCookie('token', {
                    httpOnly: true,
                    secure: process.env.NODE_ENV === 'production',
                    sameSite: 'Lax'
                });
                return res.json({ message: 'Guest session ended' });
            }
            const user = await User.findById(userId);
            if (!user) {
                return res.status(404).json({ message: 'User not found' });
            }

            user.isLoggedIn = false;
            user.lastSeen = new Date();
            await user.save();

            notifyLogout(userId, req.body && req.body.socketId);

            // Clear cookie (expires immediately)
            res.clearCookie('token', {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: 'Lax',
            });

            res.json({ message: 'Logout successful' });
        } catch (error) {
            console.error('Logout error:', error);
            res.status(500).json({ message: 'Server error during logout' });
        }
    });

    return router;
}

module.exports = createAuthRouter;
