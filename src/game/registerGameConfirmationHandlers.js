export const registerGameConfirmationHandlers = (socket, {
  setHomeConfirmation,
  setPendingGameStart,
  setOpponentDisconnected,
  setOpponentStatus,
  setIsLoading,
  setInfo,
}) => {
  socket.on("gameStartConfirmationRequired", (details) => {
    setPendingGameStart(details);
    setHomeConfirmation('abandonStart');
  });

  socket.on("opponentDisconnected", () => {
    setOpponentDisconnected(true);
  });

  socket.on("opponentReconnected", () => {
    setOpponentDisconnected(false);
  });

  socket.on("opponentStatus", (status) => {
    setOpponentStatus(status);
    setOpponentDisconnected(status.status === 'temporary');
    if (status.status !== 'temporary') {
      setHomeConfirmation((confirmation) => confirmation === 'claimWin' ? 'active' : confirmation);
    }
  });

  socket.on("claimWinUnavailable", (reason) => {
    setIsLoading(false);
    if (reason === 'opponentConnected') {
      setOpponentDisconnected(false);
      setInfo("Your opponent has reconnected. Leaving now will count as a loss.");
      setHomeConfirmation('active');
    } else {
      setInfo("The match changed before the win could be claimed. Please check the game status.");
    }
  });

  socket.on("startGameError", (message) => {
    setHomeConfirmation(null);
    setPendingGameStart(null);
    setIsLoading(false);
    setInfo(message);
  });
};
