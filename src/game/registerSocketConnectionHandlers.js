export const registerSocketConnectionHandlers = (socket, socketRef, {
  heartbeatInterval,
  serverRequestedSocketDisconnect,
  setConnectionStatus,
  setReconnectAvailable,
  setReconnectInAnotherTab,
  setReconnectFinished,
  setIsLoading,
  setIsLoggedIn,
  setHomeStats,
  setInfo,
  reset,
  logoutTasks,
}) => {
  socket.on("connect", () => {
    if (!socketRef.current.recovered) {
      socketRef.current.emit("restoreLogin");
    }

    clearInterval(heartbeatInterval.current);
    heartbeatInterval.current = setInterval(() => {
      if (socketRef.current?.connected) {
        socketRef.current.emit("heartbeat");
      }
    }, 30000);
  });

  socket.on("connect_error", (err) => {
    if (err.message === "Guest connection limit reached") {
      setConnectionStatus('disconnected');
      setInfo('Guest connection limit reached. Close another tab and refresh to reconnect.');
      setIsLoading(false);
    } else if (err.message === "Authentication error: No cookies" ||
      err.message === "Authentication error: Token cookie missing" ||
      err.message === "Authentication error: Invalid token") {
      setConnectionStatus('disconnected');
      alert(err.message + ". Please login again");
      logoutTasks();
      setIsLoading(false);
    } else {
      setConnectionStatus('reconnecting');
    }
  });

  socket.on('disconnect', (reason) => {
    clearInterval(heartbeatInterval.current);
    heartbeatInterval.current = null;
    setReconnectAvailable(false);
    setReconnectInAnotherTab(false);
    setReconnectFinished(false);

    if (reason === "io client disconnect") {
      setConnectionStatus('disconnected');
      return;
    }

    if (reason === "io server disconnect") {
      if (serverRequestedSocketDisconnect.current) {
        serverRequestedSocketDisconnect.current = false;
        setConnectionStatus('reconnecting');
        setIsLoading(false);
        setTimeout(() => socketRef.current?.connect(), 0);
        return;
      }
      setConnectionStatus('disconnected');
      setIsLoggedIn(false);
      document.title = "BattleShip";
      reset();
      setHomeStats({ id: "", userName: "", lastTenGames: [], allGameStats: { wins: 0, losses: 0, winRate: 0 } });
      setIsLoading(false);
      return;
    }

    setConnectionStatus('reconnecting');
    setIsLoading(false);
  });

  socket.on("gameTakenOver", () => {
    serverRequestedSocketDisconnect.current = true;
    reset();
    setInfo("This game was moved or abandoned in another tab. Reconnecting your account...");
  });
};
