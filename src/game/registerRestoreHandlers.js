import { createPlacementBoard, createRestoredPlayerBoard, createRestoredOpponentBoard } from './restoreBoards';

export const registerRestoreHandlers = (socket, {
  reset,
  setIsLoggedIn,
  setConnectionStatus,
  setHomeStats,
  setSinglePlayer,
  setMultiPlayer,
  setPbCellClass,
  setObCellClass,
  setPlacedShips,
  setStart,
  setMessages,
  setStats,
  setGameFinished,
  setInfo,
  setTurn,
  setIsLoading,
  setActiveShip,
  setIsFlipped,
}) => {
  const restoreGameView = ({
    player,
    isSinglePlayer,
    messages,
    opponentHits,
    opponentMisses,
    allMissLocations,
    destroyedShips,
    turns,
    finished = false,
    unhitShips = null,
    resultMessage = null
  }) => {
    reset();
    setIsLoggedIn(true);
    setConnectionStatus('connected');
    setHomeStats((prevHomeStats) => ({
      ...prevHomeStats,
      id: player.id,
      userName: player.userName,
    }));
    document.title = `BattleShip - ${player.userName}`;
    if (isSinglePlayer) {
      setSinglePlayer(true);
    } else {
      setMultiPlayer(true);
    }
    setPbCellClass(() => createRestoredPlayerBoard(player));
    setObCellClass(() => createRestoredOpponentBoard(player, allMissLocations, destroyedShips, unhitShips));

    setPlacedShips(['carrier', 'battleship', 'cruiser', 'submarine', 'destroyer']);
    setStart(true);
    setMessages(messages);
    setStats({
      numHits: player.numHits,
      numMisses: player.numMisses,
      onumHits: opponentHits,
      onumMisses: opponentMisses
    });
    if (finished) {
      setGameFinished(true);
      setInfo(`Reconnected to the game. ${resultMessage}`);
    } else if (turns) {
      setInfo("Reconnected to the game. Check chat for messages — it's your turn to go.");
    } else {
      setInfo("Reconnected to the game. Check chat for messages — it's your opponent's turn right now.");
    }
    setTurn(finished ? false : turns);
    setIsLoading(false);
  };

  socket.on("restoreGame", (
    player,
    isSinglePlayer,
    messages,
    opponentHits,
    opponentMisses,
    allMissLocations,
    destroyedShips,
    turns
  ) => restoreGameView({
    player,
    isSinglePlayer,
    messages,
    opponentHits,
    opponentMisses,
    allMissLocations,
    destroyedShips,
    turns
  }));

  socket.on("restoreFinishedGame", ({
    player,
    isSinglePlayer,
    messages,
    opponentHits,
    opponentMisses,
    allMissLocations,
    destroyedShips,
    unhitShips,
    resultMessage
  }) => restoreGameView({
    player,
    isSinglePlayer,
    messages,
    opponentHits,
    opponentMisses,
    allMissLocations,
    destroyedShips,
    finished: true,
    unhitShips,
    resultMessage
  }));

  socket.on("restoreWaitingRoom", ({ player, isSinglePlayer, messages, opponentConnected, opponentUserName }) => {
    reset();
    setIsLoggedIn(true);
    setConnectionStatus('connected');
    setHomeStats((prevHomeStats) => ({
      ...prevHomeStats,
      id: player.id,
      userName: player.userName,
    }));
    document.title = `BattleShip - ${player.userName}`;
    setSinglePlayer(isSinglePlayer);
    setMultiPlayer(!isSinglePlayer);
    setPbCellClass(() => createPlacementBoard(player.shipLoc));
    setPlacedShips(Object.keys(player.shipLoc).filter((ship) => player.shipLoc[ship].length > 0));
    setActiveShip(player.activeShip);
    setIsFlipped(player.isFlipped);
    setMessages(messages);
    setInfo(
      isSinglePlayer
        ? "Reconnected. Your ship placement was restored."
        : opponentConnected
          ? `Reconnected. Your game room with ${opponentUserName} was restored.`
          : opponentUserName
            ? `Reconnected. Your game room was restored. ${opponentUserName} is temporarily disconnected.`
          : "Reconnected. Your game room was restored. Waiting for another player."
    );
    setIsLoading(false);
  });
};
