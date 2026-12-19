export const registerAccountSessionHandlers = (socket, {
  reset,
  setIsLoggedIn,
  setConnectionStatus,
  setHomeStats,
  setInfo,
  setIsLoading,
  logoutTasks,
}) => {
  socket.on("restoreLogin", (userId, userName, games, allGameStats, msg) => {
    reset(true);
    setIsLoggedIn(true);
    setConnectionStatus('connected');
    setHomeStats((previous) => ({
      ...previous,
      id: userId,
      userName,
      lastTenGames: games,
      allGameStats,
    }));
    document.title = `BattleShip - ${userName}`;
    setInfo(msg);
    setIsLoading(false);
  });

  socket.on('logout', () => {
    alert("you have been logged out");
    logoutTasks();
    setIsLoading(false);
  });

  socket.on("restoreLoginError", (message) => {
    setConnectionStatus('connected');
    setInfo(message);
    setIsLoading(false);
  });
};
