function getRemainingShipLocations(hitLocations, shipLocations) {
    const remainingShips = {};
    for (const [shipName, locations] of Object.entries(shipLocations)) {
        // Include hit cells so the reveal identifies the entire ship; sunk ships are already known.
        if (locations.some((location) => !hitLocations.includes(location))) {
            remainingShips[shipName] = locations;
        }
    }

    return remainingShips;
}

module.exports = { getRemainingShipLocations };
