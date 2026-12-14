import React from 'react';
import Board from './Board';
import ShipOptions from './ShipOption';
import '../App.css'
import Buttons from './Buttons'
import Chat from './Chat'
import Command from './Command'
const Game = ({
  userName,
  multiPlayer,
  start,
  gameFinished,
  turn,
  activeShip,
  pbCellClass,
  obCellClass,
  isFlipped,
  placedShips,
  shipLocHover,
  shipPlacementValid,
  shipPlacementError,
  messages,
  input,
  hoveredCell,
  stats,
  handleRandomPlacement,
  handleCellClick,
  handleShipPlacement,
  handleFlipBoat,
  handleShipHoverOut,
  handleShipReplacement,
  handleShipOptionClick,
  handleShipHover,
  sendMessage,
  handleInputChange,
  handleCellHover,
  handleCellHoverOut,
  handleStartClick,
  handleRestartClick
}) => {
  const allShipsPlaced = placedShips.length === 5;

  return (
    <>
      <div className= "game-container">
        <div className={start === false ? 'boards_before' : 'boards'}>
          <Board className="player-board"
            turn={turn}
            pbCellClass={pbCellClass}
            activeShip={activeShip}
            isFlipped={isFlipped}
            shipLocHover={shipLocHover}
            shipPlacementValid={shipPlacementValid}
            shipPlacementError={shipPlacementError}
            handleShipPlacement={handleShipPlacement}
            handleShipReplacement={handleShipReplacement}
            handleShipHoverOut={handleShipHoverOut}
            handleShipHover={handleShipHover}
            stats = {stats} />
          {start && <Board className="opponent-board" handleCellClick={handleCellClick} turn={turn} obCellClass={obCellClass} hoveredCell={hoveredCell} handleCellHover={handleCellHover} handleCellHoverOut={handleCellHoverOut} stats = {stats}/>}
        </div>
        {start === false && <Command handleInputChange = {handleInputChange} input = {input} sendMessage = {sendMessage}/>}
        {start && <Chat messages={messages} input={input} sendMessage={sendMessage} handleInputChange={handleInputChange} multiPlayer={multiPlayer} userName = {userName} />}
      </div>
      {!multiPlayer && start && (
        <div className="single-player-actions">
          <button className="single-player-restart" onClick={handleRestartClick}>
            {gameFinished ? 'Play again' : 'Restart game'}
          </button>
        </div>
      )}
      {start === false &&
        (<><ShipOptions isFlipped={isFlipped} activeShip={activeShip} placedShips={placedShips} handleShipOptionClick={handleShipOptionClick} />
          <Buttons
            start={start}
            isFlipped={isFlipped}
            allShipsPlaced={allShipsPlaced}
            activeShip={activeShip}
            handleRandomPlacement={handleRandomPlacement}
            handleFlipBoat={handleFlipBoat}
            handleStartClick={handleStartClick}
          /></>)}
    </>
  );
};

export default Game;