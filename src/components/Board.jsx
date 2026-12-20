import React, { useEffect, useId, useRef, useState } from 'react';

const Board = ({
  className, turn, obCellClass, pbCellClass, activeShip, shipLocHover,
  shipPlacementValid, shipPlacementError, hoveredCell, stats,
  handleCellClick, handleShipPlacement, handleShipReplacement,
  handleShipHover, handleShipHoverOut, handleCellHover, handleCellHoverOut
}) => {
  const [draftPlacementCell, setDraftPlacementCell] = useState(null);
  const [draftAttackCell, setDraftAttackCell] = useState(null);
  const [unavailableAttackHintCell, setUnavailableAttackHintCell] = useState(null);
  const [focusedCell, setFocusedCell] = useState(0);
  const instructionsId = useId();
  const cellRefs = useRef([]);
  const lastPointerTouchRef = useRef(false);
  useEffect(() => {
    setDraftPlacementCell(null);
  }, [activeShip, turn]);

  useEffect(() => {
    setDraftAttackCell(null);
    setUnavailableAttackHintCell(null);
    if (className === 'opponent-board' && lastPointerTouchRef.current && handleCellHoverOut) {
      handleCellHoverOut();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn]);

  const isTouchInput = (event) => {
    const nativeEvent = event.nativeEvent;
    if (nativeEvent.pointerType) {
      return nativeEvent.pointerType === 'touch';
    }
    if (nativeEvent.detail === 0 || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  };

  const selectPlacementCell = (index) => {
    handleShipHover(index);
    setDraftPlacementCell(index);
  };

  const isUnavailableAttackCell = (index) => {
    const cell = obCellClass && obCellClass[index];
    return cell != null && (cell.hit || cell.miss);
  };

  const handlePlacementCellClick = (index, event) => {
    if (!isTouchInput(event)) {
      if (shipPlacementValid !== false) {
        handleShipPlacement(index);
      }
      setDraftPlacementCell(null);
      return;
    }

    if (draftPlacementCell === index) {
      if (shipPlacementValid === true) {
        handleShipPlacement(index);
        setDraftPlacementCell(null);
      }
    } else {
      selectPlacementCell(index);
    }
  };

  const handleAttackCellClick = (index, event) => {
    const isTouch = isTouchInput(event);
    if (isUnavailableAttackCell(index)) {
      setDraftAttackCell(null);
      setUnavailableAttackHintCell(isTouch ? index : null);
      handleCellHover(index);
      return;
    }

    setUnavailableAttackHintCell(null);
    if (!isTouch || draftAttackCell === index) {
      handleCellClick(index);
      setDraftAttackCell(null);
      handleCellHoverOut();
    } else {
      setDraftAttackCell(index);
      handleCellHover(index);
    }
  };

  const getCellsClassName = () => {
    const classNameArr = new Array(100).fill("");
    if (className === "player-board" && pbCellClass !== null) {
      pbCellClass.forEach((element, index) => {
        if (element.shipName !== null) {
          classNameArr[index] = "cell " + element.shipName;
          if (turn == null) {
            classNameArr[index] += " grab";
          }
        } else {
          classNameArr[index] = "cell";
        }
        if (element.ohit === true) {
          classNameArr[index] += " boom";
        } else if (element.omiss === true) {
          classNameArr[index] += " miss";
        }
        if (turn != null && element.ohit === false && element.omiss === false && element.possHitLocation === true) {
          classNameArr[index] += " possHit"
        }
      });
    } else if (className === "opponent-board" && pbCellClass !== null) {
      obCellClass.forEach((element, index) => {
        if (element.shipName !== null) {
          classNameArr[index] = "cell " + element.shipName;
        } else {
          classNameArr[index] = "cell";
          if (element.unHitShip != null) {
            classNameArr[index] += " " + element.unHitShip + " loser"
          }
        }
        if (element.hit === true) {
          classNameArr[index] += " boom";
        } else if (element.miss === true) {
          classNameArr[index] += " miss";
        }
        if (element.shipName === null && element.hit === false && element.miss === false && turn === true) {
          classNameArr[index] += " grab";
        }
      });
    }
    return classNameArr;
  };

  const renderColumnHeaders = () => {
    let headers = [];
    headers.push(<div key="corner" className="corner" role="columnheader" aria-label="Row"></div>);
    for (let i = 1; i <= 10; i++) {
      headers.push(<div key={`col-${i}`} className="column-header" role="columnheader">{i}</div>);
    }
    return <div className="board-row" role="row">{headers}</div>;
  };

  const handleCellKeyDown = (event, index) => {
    let next = index;
    switch (event.key) {
      case 'ArrowLeft': next = index % 10 > 0 ? index - 1 : index; break;
      case 'ArrowRight': next = index % 10 < 9 ? index + 1 : index; break;
      case 'ArrowUp': next = index >= 10 ? index - 10 : index; break;
      case 'ArrowDown': next = index < 90 ? index + 10 : index; break;
      case 'Home': next = event.ctrlKey ? 0 : Math.floor(index / 10) * 10; break;
      case 'End': next = event.ctrlKey ? 99 : Math.floor(index / 10) * 10 + 9; break;
      default: return;
    }
    event.preventDefault();
    cellRefs.current[next].focus();
  };

  const getCellLabel = (index) => {
    const cell = className === 'player-board' ? pbCellClass[index] : obCellClass[index];
    const coordinate = `Row ${Math.floor(index / 10) + 1}, column ${index % 10 + 1}`;
    if (className === 'player-board') {
      const contents = cell.shipName ? `${cell.shipName} ship` : 'empty';
      const result = cell.ohit ? ', hit' : cell.omiss ? ', miss' : '';
      const action = turn == null ? (cell.shipName ? ', select ship to reposition' :
        activeShip ? `, place ${activeShip}` : ', select a ship first') : '';
      return `${coordinate}, ${contents}${result}${action}`;
    }
    const result = cell.hit ? (cell.shipName ? `hit, ${cell.shipName} sunk` :
      cell.unHitShip ? `hit, ${cell.unHitShip} revealed` : 'hit') :
      cell.miss ? 'miss' : cell.unHitShip ? `${cell.unHitShip} revealed` : 'not attacked';
    const action = turn === true && !cell.hit && !cell.miss ? ', attack' : '';
    return `${coordinate}, ${result}${action}`;
  };

  const renderRows = () => {
    let rows = [];
    const cellClassNames = getCellsClassName();
    for (let i = 0; i < 10; i++) {
      const cells = [<div key="header" className="row-header" role="rowheader">{i + 1}</div>];
      for (let j = 0; j < 10; j++) {
        const index = i * 10 + j;
        const isDraftPlacement = draftPlacementCell === index;
        const isDraftAttack = draftAttackCell === index;
        const isUnavailableAttack = className === 'opponent-board' && isUnavailableAttackCell(index);
        const isUnavailableAttackHint = isUnavailableAttack && turn === true &&
          (unavailableAttackHintCell === index || hoveredCell === index);
        const isHoveredAttackableCell = className === 'opponent-board' && turn === true &&
          hoveredCell === index && !isUnavailableAttack;
        const isPlacementCell = turn == null && activeShip != null &&
          className === 'player-board' && shipLocHover != null && shipLocHover.has(index);
        const isInvalidPlacementCell = isPlacementCell && shipPlacementValid === false;
        const canAct = className === 'player-board'
          ? turn == null && (pbCellClass[index].shipName != null ||
            (activeShip != null && !isInvalidPlacementCell))
          : turn === true && !isUnavailableAttack;
        cells.push(
          <button
            key={index}
            ref={(element) => { cellRefs.current[index] = element; }}
            type="button"
            role="gridcell"
            tabIndex={focusedCell === index ? 0 : -1}
            aria-label={getCellLabel(index)}
            aria-disabled={!canAct}
            className={`${cellClassNames[index]} ${isPlacementCell && shipPlacementValid === true ? activeShip + ' hover' : ''} ${isInvalidPlacementCell ? 'invalid-placement' : ''} ${isHoveredAttackableCell ? 'hittable' : ''} ${isDraftAttack ? 'attack-draft' : ''} ${isUnavailableAttackHint ? 'unavailable-target' : ''}`}
            onKeyDown={(event) => handleCellKeyDown(event, index)}
            onFocus={() => {
              setFocusedCell(index);
              if (lastPointerTouchRef.current && !cellRefs.current[index].matches(':focus-visible')) return;
              if (className === 'player-board' && turn == null && activeShip != null &&
                  pbCellClass[index].shipName == null && handleShipHover) {
                handleShipHover(index);
              } else if (className === 'opponent-board' && handleCellHover) {
                handleCellHover(index);
              }
            }}
            onBlur={() => {
              if (className === 'player-board' && turn == null && handleShipHoverOut) {
                handleShipHoverOut();
              } else if (className === 'opponent-board' && handleCellHoverOut) {
                handleCellHoverOut();
              }
            }}
            onClick={
              turn && className === 'opponent-board' ? (event) => handleAttackCellClick(index, event) :
                turn == null && activeShip != null && className === 'player-board' && pbCellClass[index].shipName == null ? (event) => handlePlacementCellClick(index, event) :
                  turn == null && className === 'player-board' && pbCellClass[index].shipName != null ? () => { handleShipReplacement(pbCellClass[index].shipName, index); } : null
            }
            onPointerEnter={(event) => {
              lastPointerTouchRef.current = event.pointerType === 'touch';
            }}
            onPointerDown={(event) => {
              lastPointerTouchRef.current = event.pointerType === 'touch';
            }}
            onMouseEnter={() => {
              if (className === 'opponent-board') {
                // Touch taps emulate mouseenter; treating that as hover would pre-highlight the cell without a draft.
                if (lastPointerTouchRef.current) return;
                setUnavailableAttackHintCell(null);
                handleCellHover(index);
              } else if (turn == null && activeShip != null && className === 'player-board' && pbCellClass[index].shipName == null) {
                handleShipHover(index)
              }
            }}
            onMouseLeave={() => {
              if (className === 'opponent-board') {
                handleCellHoverOut();
              } else if (turn == null && activeShip != null && className === 'player-board' && draftPlacementCell === null) {
                handleShipHoverOut();
              }
            }}
            style={{
              cursor: (isInvalidPlacementCell && !isDraftPlacement) || isUnavailableAttackHint ? 'not-allowed' :
                (activeShip && className === 'player-board' && turn == null) ? 'pointer' : undefined
            }}
            title={isInvalidPlacementCell && !isDraftPlacement ? 'Cannot place ship here' : undefined}
          />
        );
      }
      rows.push(<div key={`row-${i}`} className="board-row" role="row">{cells}</div>);
    }
    return rows;
  };

  return (
    <div>
      <p id={instructionsId} className="board-instructions">
        Use arrow keys to navigate cells, Home or End to move to the start or end of a row,
        and Enter or Space to select a cell.
      </p>
      <div className={`${turn === null ? 'board-before' : 'board-after'} ${className}`}
        role="grid"
        aria-label={className === 'player-board' ? 'Your board' : 'Opponent board'}
        aria-describedby={instructionsId}>
        {renderColumnHeaders()}
        {renderRows()}
      </div>
      {className === 'player-board' && turn == null && (
        <div className="placement-feedback" role="status" aria-live="polite">
          {shipPlacementError || (shipPlacementValid === false ? 'This ship cannot be placed here.' :
            draftPlacementCell != null ? 'Ship preview selected. Tap the same cell again to place.' : '')}
        </div>
      )}
      {className === 'opponent-board' && turn === true &&
        unavailableAttackHintCell != null && (
        <div className="placement-feedback unavailable-attack-feedback" role="status" aria-live="polite">
          This location is not available to attack.
        </div>
      )}
      {turn != null && (
        <div className="stats-container">
          <div>
            Number of Hits: {className === 'player-board' ? stats.onumHits : stats.numHits}
          </div>
          <div>
            Number of Misses: {className === 'player-board' ? stats.onumMisses : stats.numMisses}
          </div>
          <div>
            Total Moves: {className === 'player-board' ? stats.onumMisses + stats.onumHits : stats.numHits + stats.numMisses}
          </div>
        </div>
      )}
    </div>
  );
};

export default Board;