export const registerNotificationHandlers = (socket, {
  setInfo,
  setIsLoading,
  setNumOnline,
}) => {
  socket.on("alert", (msg) => {
    if (msg === "This location is not available to attack") {
      setInfo(msg);
      return;
    }
    alert(msg);
  });

  socket.on("info", (msg) => {
    setInfo(msg);
  });

  socket.on("homeError", (msg) => {
    setIsLoading(false);
    setInfo(msg);
  });

  socket.on("userCountUpdate", (count) => {
    setNumOnline(count);
  });
};
