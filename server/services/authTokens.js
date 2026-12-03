const cookie = require('cookie');
const jwt = require('jsonwebtoken');

const TOKEN_COOKIE_NAME = 'token';
const TOKEN_LIFETIME = '1h';
const TOKEN_COOKIE_MAX_AGE_MS = 3600000;

// Environment values are read on every call so secrets and NODE_ENV are never captured at import time.
const getJwtSecret = (env = process.env) => env.JWT_SECRET;

const getClearCookieOptions = (env = process.env) => ({
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'Lax'
});

const getSessionCookieOptions = (env = process.env) => ({
    ...getClearCookieOptions(env),
    maxAge: TOKEN_COOKIE_MAX_AGE_MS
});

const signSessionToken = (user, env = process.env) => jwt.sign(
    { userId: user._id, userName: user.userName },
    getJwtSecret(env),
    { expiresIn: TOKEN_LIFETIME }
);

// Throws when the token is malformed, expired, or signed with another secret.
const verifySessionToken = (token, env = process.env) => jwt.verify(token, getJwtSecret(env));

const readSessionToken = (cookieHeader) => cookie.parse(cookieHeader || '')[TOKEN_COOKIE_NAME];

const setSessionCookie = (res, token, env = process.env) => {
    res.cookie(TOKEN_COOKIE_NAME, token, getSessionCookieOptions(env));
};

const clearSessionCookie = (res, env = process.env) => {
    res.clearCookie(TOKEN_COOKIE_NAME, getClearCookieOptions(env));
};

module.exports = {
    TOKEN_COOKIE_NAME,
    getSessionCookieOptions,
    getClearCookieOptions,
    signSessionToken,
    verifySessionToken,
    readSessionToken,
    setSessionCookie,
    clearSessionCookie
};
