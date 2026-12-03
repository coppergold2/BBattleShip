const CHAT_MESSAGE_MAX_LENGTH = 500;

const timestampMessage = (message, sentAt = new Date()) => ({
    ...message,
    sentAt: sentAt.toISOString()
});

const validateChatText = (value, maxLength = CHAT_MESSAGE_MAX_LENGTH) => {
    if (typeof value !== 'string') {
        return { ok: false, reason: 'invalid' };
    }

    const text = value.trim();
    if (text.length === 0) {
        return { ok: false, reason: 'empty' };
    }
    if (text.length > maxLength) {
        return { ok: false, reason: 'too_long' };
    }

    return { ok: true, text };
};

const createShipLocationMessage = (shipLocations) => {
    return {
        admin: `Your ship locations are shown below. Copy the JSON to reuse this fleet: ${JSON.stringify(shipLocations)}`
    };
};

module.exports = {
    CHAT_MESSAGE_MAX_LENGTH,
    timestampMessage,
    validateChatText,
    createShipLocationMessage
};
