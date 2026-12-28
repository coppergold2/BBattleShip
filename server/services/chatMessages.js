const timestampMessage = (message, sentAt = new Date()) => ({
    ...message,
    sentAt: sentAt.toISOString()
});

const MAX_CHAT_LENGTH = 1000;
const createPlayerMessage = (sender, text) => ({ type: 'player', sender, text });
const createCombatMessage = (sender, text, isComputer) => ({
    ...createPlayerMessage(sender, text), category: 'combat', isComputer
});
const createSystemMessage = (text) => ({ type: 'system', text });
const isValidChatMessage = (message) =>
    typeof message === 'string' && message.trim().length > 0 && message.length <= MAX_CHAT_LENGTH;

const createShipLocationMessage = (shipLocations) => {
    return createSystemMessage(
        `Your ship locations are shown below. Copy the JSON to reuse this fleet: ${JSON.stringify(shipLocations)}`
    );
};

const createRestoredGameMessages = (gameRoom, player) => {
    const messages = [...gameRoom.messages];
    // If older chat was trimmed, the fleet belongs before all retained messages.
    const insertionIndex = messages.indexOf(gameRoom.gameStartPreviousMessage) + 1;
    messages.splice(
        insertionIndex,
        0,
        timestampMessage(createShipLocationMessage(player.shipLoc), gameRoom.gameStartTime)
    );
    return messages;
};

module.exports = {
    MAX_CHAT_LENGTH,
    timestampMessage,
    createPlayerMessage,
    createCombatMessage,
    createSystemMessage,
    isValidChatMessage,
    createShipLocationMessage,
    createRestoredGameMessages
};
