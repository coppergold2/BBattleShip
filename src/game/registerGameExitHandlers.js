export const registerGameExitHandlers = (socket, {
  setInfo,
  revealUnhitOpponentShips,
  setGameFinished,
  setTurn,
  setHomeStats,
  reset,
  setIsLoading,
}) => {
  socket.on("oquit", (msg, games, allGameStats, unhitShips) => {
    if (msg != null) {
      setInfo(msg);
    }
    revealUnhitOpponentShips(unhitShips);
    if (games != null) {
      setGameFinished(true);
      setTurn(false);
      setHomeStats((prevHomeStats) => ({
        ...prevHomeStats,
        lastTenGames: games,
        allGameStats: allGameStats
      }));
    }
  });

  socket.on("home", (games, allGameStats) => {
    if (games != null) {
      setHomeStats((prevHomeStats) => ({
        ...prevHomeStats,
        lastTenGames: games,
        allGameStats: allGameStats
      }));
    }
    reset();
    setIsLoading(false);
  });
};
