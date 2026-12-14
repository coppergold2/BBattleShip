import { createEmptyPlayerBoard, createEmptyOpponentBoard } from './emptyBoards';

export const createPlacementBoard = (shipLoc) => {
  const cells = createEmptyPlayerBoard();

  Object.entries(shipLoc).forEach(([ship, locations]) => {
    locations.forEach((location) => {
      cells[location].shipName = ship;
    });
  });
  return cells;
};

export const createRestoredPlayerBoard = (player) => {
  const cells = createPlacementBoard(player.shipLoc);
  for (let index = 0; index < player.board.length; index++) {
    if (player.board[index] === 2 || player.board[index] === 4) {
      cells[index].ohit = true;
    } else if (player.board[index] === 3) {
      cells[index].omiss = true;
    }
  }
  return cells;
};

export const createRestoredOpponentBoard = (player, allMissLocations, destroyedShips, unhitShips) => {
  const cells = createEmptyOpponentBoard();

  for (let pos of player.allHitLocations) {
    cells[pos].hit = true;
  }
  for (let pos of allMissLocations) {
    cells[pos].miss = true;
  }
  for (let ship in destroyedShips) {
    if (destroyedShips.hasOwnProperty(ship)) {
      for (let pos of destroyedShips[ship]) {
        cells[pos].shipName = ship;
      }
    }
  }
  if (unhitShips) {
    for (const [ship, locations] of Object.entries(unhitShips)) {
      locations.forEach((location) => {
        cells[location].unHitShip = ship;
      });
    }
  }
  return cells;
};
