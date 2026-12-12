export const registerGameLifecycleHandlers = (socket, {
  setHomeConfirmation,
  setPendingGameStart,
  setSinglePlayer,
  setMultiPlayer,
  setInfo,
  setObCellClass,
  setStart,
  setPbCellClass,
  setStats,
  setMessages,
  setInput,
  setActiveShip,
  setShipLocHover,
  setShipPlacementValid,
  setShipPlacementError,
  setTurn,
  setGameFinished,
}) => {
  socket.on('singleplayer', () => {
    setHomeConfirmation(null);
    setPendingGameStart(null);
    setSinglePlayer(true);
    setInfo("Please Place your ships");
  });

  socket.on('start', () => {
    setObCellClass(Array.from({ length: 100 }, () => ({
      shipName: null,
      hit: false,
      miss: false,
      destroy: false
    })));
    setStart(true);
    setInfo("You started the game, it's your turn to attack");
  });

  socket.on("restartGame", () => {
    setObCellClass(Array.from({ length: 100 }, () => ({
      shipName: null,
      hit: false,
      miss: false,
      destroy: false
    })));
    setPbCellClass((oldCells) => oldCells.map((cell) => ({
      ...cell,
      ohit: false,
      omiss: false,
      possHitLocation: false
    })));
    setStats({ numHits: 0, numMisses: 0, onumHits: 0, onumMisses: 0 });
    setMessages([]);
    setInput('');
    setActiveShip(null);
    setShipLocHover(null);
    setShipPlacementValid(null);
    setShipPlacementError('');
    setTurn(null);
    setStart(false);
    setGameFinished(false);
    setHomeConfirmation(null);
    setInfo("Your ships are ready. Start the new game when you're ready.");
  });

  socket.on('ostart', () => {
    socket.emit("ostart");
    setObCellClass(Array.from({ length: 100 }, () => ({
      shipName: null,
      hit: false,
      miss: false,
      destroy: false
    })));
    setStart(true);
    setTurn(false);
  });

  socket.on("removeOpponent", () => {
    socket.emit("removeOpponent");
  });

  socket.on("multiplayer", () => {
    setHomeConfirmation(null);
    setPendingGameStart(null);
    setMultiPlayer(true);
    setInfo("Please Place your ships");
  });

  socket.on("not enough ship", (msg) => {
    setInfo(msg);
  });
};
