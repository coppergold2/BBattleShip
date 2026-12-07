const timestampMessage = (message, sentAt = new Date()) => ({
    ...message,
    sentAt: sentAt.toISOString()
});

const MAX_CHAT_LENGTH = 1000;
const createPlayerMessage = (sender, text) => ({ type: 'player', sender, text });
const createSystemMessage = (text) => ({ type: 'system', text });
const isValidChatMessage = (message) =>
    typeof message === 'string' && message.trim().length > 0 && message.length <= MAX_CHAT_LENGTH;

const createShipLocationMessage = (shipLocations) => {
    return createSystemMessage(
        `Your ship locations are shown below. Copy the JSON to reuse this fleet: ${JSON.stringify(shipLocations)}`
    );
};

module.exports = {
    MAX_CHAT_LENGTH,
    timestampMessage,
    createPlayerMessage,
    createSystemMessage,
    isValidChatMessage,
    createShipLocationMessage
};
