const shipLengths = {
  carrier: 5,
  battleship: 4,
  cruiser: 3,
  submarine: 3,
  destroyer: 2,
};

export const getShipPlacementPreview = ({ location, shipName, isFlipped, playerBoard }) => {
  const row = Math.floor(location / 10);
  const col = location % 10;
  const shipSize = shipLengths[shipName];
  const canFitOnBoard = isFlipped ? row + shipSize <= 10 : col + shipSize <= 10;
  const cells = new Set();

  if (canFitOnBoard) {
    for (let index = 0; index < shipSize; index++) {
      const cell = isFlipped
        ? row * 10 + col + index * 10
        : row * 10 + col + index;
      if (cell < 0 || cell >= 100 || playerBoard?.[cell]?.shipName != null) {
        break;
      }
      cells.add(cell);
    }
  }

  if (cells.size === shipSize) {
    return { isValid: true, cells };
  }
  return { isValid: false, cells: new Set([location]) };
};