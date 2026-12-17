export const registerReconnectHandlers = (socket, {
  reconnectRoomCode,
  setConnectionStatus,
  setReconnectAvailable,
  setReconnectInAnotherTab,
  setReconnectFinished,
  setReconnectMinimized,
  setInfo,
}) => {
  socket.on("reconnectAvailable", (availability = {}) => {
    const activeElsewhere = Boolean(availability && availability.activeElsewhere);
    const roomCode = availability?.roomCode || null;
    if (roomCode && reconnectRoomCode.current !== roomCode) {
      setReconnectMinimized(false);
    }
    reconnectRoomCode.current = roomCode;
    setConnectionStatus('connected');
    setReconnectAvailable(true);
    setReconnectInAnotherTab(activeElsewhere);
    setReconnectFinished(Boolean(availability?.finished));
  });

  socket.on("reconnectClaimed", ({ roomCode, finished } = {}) => {
    if (roomCode) {
      if (reconnectRoomCode.current !== roomCode) {
        setReconnectMinimized(false);
      }
      reconnectRoomCode.current = roomCode;
    }
    setConnectionStatus('connected');
    setReconnectAvailable(true);
    setReconnectInAnotherTab(true);
    setReconnectFinished(Boolean(finished));
  });

  socket.on("reconnectUnavailable", (msg) => {
    reconnectRoomCode.current = null;
    setConnectionStatus('connected');
    setReconnectAvailable(false);
    setReconnectInAnotherTab(false);
    setReconnectFinished(false);
    setReconnectMinimized(false);
    setInfo(msg);
  });

  socket.on("reconnectError", (message) => {
    setConnectionStatus('connected');
    setReconnectAvailable(true);
    setInfo(message);
  });

  socket.on("reconnectDismissed", ({ roomCode } = {}) => {
    if (roomCode && reconnectRoomCode.current !== roomCode) {
      return;
    }
    reconnectRoomCode.current = null;
    setReconnectAvailable(false);
    setReconnectInAnotherTab(false);
    setReconnectMinimized(false);
    setReconnectFinished(false);
  });
};
