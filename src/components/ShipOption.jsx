import React from 'react';

function ShipOptions({ isFlipped, activeShip, placedShips, handleShipOptionClick }) {
  const allShipsPlaced = ['carrier', 'battleship', 'cruiser', 'submarine', 'destroyer']
    .every((shipName) => placedShips.includes(shipName));

  if (allShipsPlaced) {
    return null;
  }

  return (
    <div className={`ship-options ${isFlipped ? 'flipped' : ''}`} role="group" aria-label="Select a ship">
      {Object.entries({ carrier: 5, battleship: 4, cruiser: 3, submarine: 3, destroyer: 2 })
        .filter(([shipName]) => !placedShips.includes(shipName))
        .map(([shipName, length]) => (
          <button
            key={shipName}
            type="button"
            className={`ship-option ${shipName} ${activeShip === shipName ? 'selected' : ''} ${isFlipped ? 'flipped' : ''}`}
            data-length={length}
            aria-label={`${shipName}, ${length} cells`}
            aria-pressed={activeShip === shipName}
            onClick={() => handleShipOptionClick(shipName)}
          />
        ))}
    </div>
  );
};

export default ShipOptions;
