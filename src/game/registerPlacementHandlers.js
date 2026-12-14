export const registerPlacementHandlers = (socket, {
  setPbCellClass,
  setPlacedShips,
  setInfo,
  setIsFlipped,
  setActiveShip,
  setShipLocHover,
  setShipPlacementValid,
  setShipPlacementError,
}) => {
  socket.on('randomresult', (shipLoc) => {
    setPbCellClass((oldClass) => {
      const newCellClass = oldClass.map((cell) => ({
        ...cell,
        shipName: null,
      }));

      Object.entries(shipLoc).forEach(([ship, locations]) => {
        locations.forEach((location) => {
          newCellClass[location].shipName = ship;
        });
      });

      return newCellClass;
    });
    setPlacedShips(['carrier', 'battleship', 'cruiser', 'submarine', 'destroyer']);
    setInfo("Start the game if you are ready");
  });
  socket.on("flip", (flip) => {
    setIsFlipped(flip);
  });
  socket.on("selectShip", (shipName) => {
    setActiveShip(shipName);
  });
  socket.on("shipPlacement", (shipLocs, shipName) => {
    setPbCellClass((oldClass) => {
      const newCellClass = [...oldClass];
      shipLocs.forEach((loc) => {
        newCellClass[loc] = { ...newCellClass[loc], shipName };
      });
      return newCellClass;
    });

    setPlacedShips((prevPlacedShips) => [...prevPlacedShips, shipName]);
    setActiveShip(null);
    setShipLocHover(null);
    setShipPlacementValid(null);
  });
  socket.on("shipReplacement", (shipLocs, shipName, index) => {
    setPbCellClass((oldClass) => {
      const newCellClass = [...oldClass];
      for (const loc of shipLocs) {
        newCellClass[loc] = { ...newCellClass[loc], shipName: null };
      }
      return newCellClass;
    });
    setShipLocHover(new Set([index]));
    setShipPlacementValid(null);
    setPlacedShips((prevPlacedShips) => prevPlacedShips.filter(ship => ship !== shipName));
  });
  socket.on("shipPlacementRejected", (message) => {
    setShipPlacementError(message);
  });
};
