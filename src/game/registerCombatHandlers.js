export const registerCombatHandlers = (socket, {
  setObCellClass,
  setPbCellClass,
  setStats,
  setInfo,
  setTurn,
  setGameFinished,
  setHomeStats,
  revealUnhitOpponentShips,
}) => {
  socket.on('turn', () => {
    setTurn(true);
  });
  socket.on('hit', (pos, num) => {
    setObCellClass((oldClass) => {
      const newCellClass = [...oldClass];
      newCellClass[pos] = { ...newCellClass[pos], hit: true };
      return newCellClass;
    });
    setStats((prevStats) => ({
      ...prevStats,
      numHits: num
    }));
    setInfo("You hit the opponent's ship, please go again");
  });
  socket.on('miss', (pos, num) => {
    setObCellClass((oldClass) => {
      const newCellClass = [...oldClass];
      newCellClass[pos] = { ...newCellClass[pos], miss: true };
      return newCellClass;
    });
    setStats((prevStats) => ({
      ...prevStats,
      numMisses: num
    }));
    setInfo("You did not hit the opponent's ship this time");
    setTurn(false);
  });
  socket.on('destroy', (result) => {
    setInfo("You destroyed the " + result[0] + " ship");
    setObCellClass((oldClass) => {
      const newCellClass = [...oldClass];
      result[1].forEach((shipLoc) => {
        newCellClass[shipLoc] = { ...newCellClass[shipLoc], shipName: result[0] };
      });
      return newCellClass;
    });
  });
  socket.on("updatePossHitLocation", (possHitLocations) => {
    const receivedSet = new Set(possHitLocations);
    setPbCellClass((oldClass) => {
      const newCellClass = oldClass.map((cell) => ({
        ...cell,
        possHitLocation: false
      }));
      for (let i = 0; i < 100; i++) {
        if (receivedSet.has(i)) {
          newCellClass[i].possHitLocation = true;
        }
      }
      return newCellClass;
    });
  });
  socket.on("win", (msg, games, allGameStats) => {
    if (msg != null) {
      setInfo(msg);
      setTurn(false);
      setGameFinished(true);
    }
    setHomeStats((prevHomeStats) => ({
      ...prevHomeStats,
      lastTenGames: games,
      allGameStats: allGameStats
    }));
  });
  socket.on('omiss', (pos, num) => {
    setPbCellClass((oldClass) => {
      const newCellClass = [...oldClass];
      newCellClass[pos] = { ...newCellClass[pos], omiss: true };
      return newCellClass;
    });
    setStats((prevStats) => ({
      ...prevStats,
      onumMisses: num
    }));
    setInfo("Your opponent did not hit your ship this time, it's your turn to attack");
  });
  socket.on('ohit', (pos, num) => {
    setPbCellClass((oldClass) => {
      const newCellClass = [...oldClass];
      newCellClass[pos] = { ...newCellClass[pos], ohit: true };
      return newCellClass;
    });
    setInfo("Your opponent hit your ship");
    setStats((prevStats) => ({
      ...prevStats,
      onumHits: num
    }));
  });
  socket.on("owin", (unHitShip, games, allGameStats) => {
    setGameFinished(true);
    setTurn(false);
    setInfo("Your opponent has won, you loss");
    setHomeStats((prevHomeStats) => ({
      ...prevHomeStats,
      lastTenGames: games,
      allGameStats: allGameStats
    }));
    revealUnhitOpponentShips(unHitShip);
  });
};
