const { randomUUID, randomBytes } = require('node:crypto');
const User = require('../models/User');

const SESSION_DURATION_MS = 24 * 60 * 60 * 1000;
const MAX_GUEST_SESSIONS = 5000;
const sessions = new Map();

const isGuestId = (id) => typeof id === 'string' && id.startsWith('guest:');

function pruneGuests() {
    for (const [id, guest] of sessions) {
        if ((guest.revoked || guest.expiresAt <= Date.now()) && !guest.currGameRoom) {
            sessions.delete(id);
        }
    }
}

function createGuest() {
    pruneGuests();
    if (sessions.size >= MAX_GUEST_SESSIONS) {
        throw new Error('Guest session capacity reached');
    }
    const guest = {
        _id: `guest:${randomUUID()}`,
        userName: `Guest-${randomBytes(4).toString('hex')}`,
        currGameRoom: null,
        expiresAt: Date.now() + SESSION_DURATION_MS,
        revoked: false,
        rateLimits: new Map()
    };
    sessions.set(guest._id, guest);
    return guest;
}

function getActiveGuest(id) {
    const guest = sessions.get(id);
    return guest && !guest.revoked && guest.expiresAt > Date.now() ? guest : null;
}

function revokeGuest(id) {
    const guest = sessions.get(id);
    if (guest) guest.revoked = true;
}

function allowGuestAction(id, action, limit, windowMs) {
    const guest = getActiveGuest(id);
    if (!guest) return false;
    const now = Date.now();
    let entry = guest.rateLimits.get(action);
    if (!entry || now >= entry.resetAt) {
        entry = { count: 0, resetAt: now + windowMs };
        guest.rateLimits.set(action, entry);
    }
    entry.count++;
    return entry.count <= limit;
}

async function findPlayer(id) {
    return isGuestId(id) ? sessions.get(id) || null : User.findById(id);
}

async function setPlayerRoom(player, roomCode) {
    player.currGameRoom = roomCode;
    if (!isGuestId(String(player._id))) await player.save();
}

async function clearPlayerRoom(id, roomCode) {
    if (isGuestId(id)) {
        const guest = sessions.get(id);
        if (guest && guest.currGameRoom === roomCode) guest.currGameRoom = null;
    } else {
        await User.updateOne({ _id: id, currGameRoom: roomCode }, { $set: { currGameRoom: null } });
    }
}

module.exports = {
    SESSION_DURATION_MS, isGuestId, createGuest, getActiveGuest, revokeGuest,
    allowGuestAction, findPlayer, setPlayerRoom, clearPlayerRoom, pruneGuests
};
