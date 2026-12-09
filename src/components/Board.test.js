/* Board cells have no semantic selectors; tests exercise individual rendered cells. */
/* eslint-disable testing-library/no-container, testing-library/no-node-access */
import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Board from './Board';

const firePointerClick = (element, pointerType) => {
  const event = createEvent.click(element, { detail: 1 });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  fireEvent(element, event);
};

const emptyCells = () => Array.from({ length: 100 }, () => ({
  shipName: null,
  hit: false,
  miss: false,
  destroy: false,
  ohit: false,
  omiss: false,
}));

test('places a ship immediately when clicked with a mouse', () => {
  const handleShipPlacement = jest.fn();
  const { container } = render(
    <Board
      className="player-board"
      turn={null}
      pbCellClass={emptyCells()}
      obCellClass={emptyCells()}
      activeShip="destroyer"
      shipLocHover={new Set([10, 11])}
      shipPlacementValid={true}
      handleShipPlacement={handleShipPlacement}
      handleShipHover={jest.fn()}
      handleShipHoverOut={jest.fn()}
      handleShipReplacement={jest.fn()}
    />
  );

  fireEvent.click(container.querySelectorAll('.player-board .cell')[10]);

  expect(handleShipPlacement).toHaveBeenCalledWith(10);
});

test('requires a second tap on the same cell to place a ship on touch input', () => {
  const handleShipPlacement = jest.fn();
  const { container } = render(
    <Board
      className="player-board"
      turn={null}
      pbCellClass={emptyCells()}
      obCellClass={emptyCells()}
      activeShip="destroyer"
      shipLocHover={new Set([10, 11])}
      shipPlacementValid={true}
      handleShipPlacement={handleShipPlacement}
      handleShipHover={jest.fn()}
      handleShipHoverOut={jest.fn()}
      handleShipReplacement={jest.fn()}
    />
  );
  const targetCell = container.querySelectorAll('.player-board .cell')[10];

  firePointerClick(targetCell, 'touch');
  expect(handleShipPlacement).not.toHaveBeenCalled();
  expect(targetCell).toHaveClass('destroyer', 'hover');
  expect(screen.getByRole('status')).toHaveTextContent('Tap the same cell again to place.');

  firePointerClick(targetCell, 'touch');
  expect(handleShipPlacement).toHaveBeenCalledWith(10);
});

test('does not place a ship from an invalid touch draft', () => {
  const handleShipPlacement = jest.fn();
  const { container } = render(
    <Board
      className="player-board"
      turn={null}
      pbCellClass={emptyCells()}
      obCellClass={emptyCells()}
      activeShip="destroyer"
      shipLocHover={new Set([10])}
      shipPlacementValid={false}
      handleShipPlacement={handleShipPlacement}
      handleShipHover={jest.fn()}
      handleShipHoverOut={jest.fn()}
      handleShipReplacement={jest.fn()}
    />
  );
  const invalidCell = container.querySelectorAll('.player-board .cell')[10];

  expect(invalidCell).toHaveClass('invalid-placement');
  expect(invalidCell).toHaveStyle({ cursor: 'not-allowed' });
  expect(invalidCell).toHaveAttribute('title', 'Cannot place ship here');
  expect(screen.getByRole('status')).toHaveTextContent('This ship cannot be placed here.');

  firePointerClick(invalidCell, 'touch');
  firePointerClick(invalidCell, 'touch');
  expect(handleShipPlacement).not.toHaveBeenCalled();
});

test('shows server placement rejections as non-blocking status feedback', () => {
  render(
    <Board
      className="player-board"
      turn={null}
      pbCellClass={emptyCells()}
      obCellClass={emptyCells()}
      activeShip="battleship"
      shipPlacementError="This ship cannot be placed here."
    />
  );

  expect(screen.getByRole('status')).toHaveTextContent('This ship cannot be placed here.');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('allows selecting an already placed ship for replacement', () => {
  const cells = emptyCells();
  cells[10].shipName = 'destroyer';
  const handleShipReplacement = jest.fn();
  const { container } = render(
    <Board
      className="player-board"
      turn={null}
      pbCellClass={cells}
      obCellClass={emptyCells()}
      activeShip={null}
      handleShipReplacement={handleShipReplacement}
    />
  );

  fireEvent.click(container.querySelectorAll('.player-board .cell')[10]);

  expect(handleShipReplacement).toHaveBeenCalledWith('destroyer', 10);
});

test('attacks immediately when clicked with a mouse and prevents attacks outside the player turn', () => {
  const handleCellClick = jest.fn();
  const { container, rerender } = render(
    <Board
      className="opponent-board"
      turn={true}
      pbCellClass={emptyCells()}
      obCellClass={emptyCells()}
      stats={{ numHits: 1, numMisses: 2, onumHits: 3, onumMisses: 4 }}
      handleCellClick={handleCellClick}
      handleCellHoverOut={jest.fn()}
      handleCellHover={jest.fn()}
    />
  );
  const targetCell = container.querySelectorAll('.opponent-board .cell')[5];

  fireEvent.click(targetCell);
  expect(handleCellClick).toHaveBeenCalledWith(5);

  rerender(
    <Board
      className="opponent-board"
      turn={false}
      pbCellClass={emptyCells()}
      obCellClass={emptyCells()}
      stats={{ numHits: 1, numMisses: 2, onumHits: 3, onumMisses: 4 }}
      handleCellClick={handleCellClick}
      handleCellHoverOut={jest.fn()}
      handleCellHover={jest.fn()}
    />
  );

  fireEvent.click(container.querySelectorAll('.opponent-board .cell')[6]);
  expect(handleCellClick).toHaveBeenCalledTimes(1);
});

test('highlights a hovered opponent cell as an attack target', () => {
  const handleCellHover = jest.fn();
  const boardProps = {
    className: 'opponent-board',
    turn: true,
    pbCellClass: emptyCells(),
    obCellClass: emptyCells(),
    stats: { numHits: 1, numMisses: 2, onumHits: 3, onumMisses: 4 },
    handleCellClick: jest.fn(),
    handleCellHoverOut: jest.fn(),
    handleCellHover,
  };
  const { container, rerender } = render(
    <Board
      {...boardProps}
      hoveredCell={null}
    />
  );
  const targetCell = container.querySelectorAll('.opponent-board .cell')[5];

  fireEvent.mouseEnter(targetCell);
  expect(handleCellHover).toHaveBeenCalledWith(5);

  rerender(<Board {...boardProps} hoveredCell={5} />);

  expect(targetCell).toHaveClass('hittable');
});

test('tracks opponent-cell hover while the AI has the turn', () => {
  const handleCellHover = jest.fn();
  const handleCellHoverOut = jest.fn();
  const opponentCells = emptyCells();
  opponentCells[6].miss = true;
  const boardProps = {
    className: 'opponent-board',
    turn: false,
    pbCellClass: emptyCells(),
    obCellClass: opponentCells,
    stats: { numHits: 1, numMisses: 2, onumHits: 3, onumMisses: 4 },
    handleCellClick: jest.fn(),
    handleCellHoverOut,
    handleCellHover,
  };
  const { container, rerender } = render(
    <Board {...boardProps} hoveredCell={null} />
  );
  const targetCell = container.querySelectorAll('.opponent-board .cell')[5];

  fireEvent.mouseEnter(targetCell);
  expect(handleCellHover).toHaveBeenCalledWith(5);
  expect(targetCell).not.toHaveClass('hittable');

  const missedCell = container.querySelectorAll('.opponent-board .cell')[6];
  fireEvent.mouseEnter(missedCell);
  rerender(<Board {...boardProps} hoveredCell={6} />);
  expect(missedCell).not.toHaveClass('unavailable-target');

  rerender(<Board {...boardProps} turn={true} hoveredCell={5} />);
  expect(targetCell).toHaveClass('hittable');

  rerender(<Board {...boardProps} hoveredCell={5} />);
  fireEvent.mouseLeave(targetCell);
  expect(handleCellHoverOut).toHaveBeenCalled();
});

test('shows unavailable attack feedback on touch, but not on mouse hover', () => {
  const opponentCells = emptyCells();
  opponentCells[5].miss = true;
  const handleCellClick = jest.fn();
  const handleCellHover = jest.fn();
  const boardProps = {
    className: 'opponent-board',
    turn: true,
    pbCellClass: emptyCells(),
    obCellClass: opponentCells,
    stats: { numHits: 1, numMisses: 2, onumHits: 3, onumMisses: 4 },
    handleCellClick,
    handleCellHoverOut: jest.fn(),
    handleCellHover,
  };
  const { container, rerender } = render(
    <Board {...boardProps} hoveredCell={null} />
  );
  const targetCell = container.querySelectorAll('.opponent-board .cell')[5];

  fireEvent.mouseEnter(targetCell);
  expect(handleCellHover).toHaveBeenCalledWith(5);
  rerender(<Board {...boardProps} hoveredCell={5} />);
  expect(targetCell).toHaveClass('unavailable-target');
  expect(targetCell).not.toHaveClass('hittable');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();

  fireEvent.click(targetCell);
  expect(handleCellClick).not.toHaveBeenCalled();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();

  rerender(<Board {...boardProps} hoveredCell={null} />);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();

  firePointerClick(targetCell, 'touch');
  expect(handleCellClick).not.toHaveBeenCalled();
  expect(targetCell).toHaveClass('unavailable-target');
  expect(screen.getByRole('status')).toHaveTextContent('This location is not available to attack.');
});

test('requires a second tap on the same cell to attack on touch input', () => {
  const handleCellClick = jest.fn();
  const { container } = render(
    <Board
      className="opponent-board"
      turn={true}
      pbCellClass={emptyCells()}
      obCellClass={emptyCells()}
      stats={{ numHits: 1, numMisses: 2, onumHits: 3, onumMisses: 4 }}
      handleCellClick={handleCellClick}
      handleCellHoverOut={jest.fn()}
      handleCellHover={jest.fn()}
    />
  );
  const cells = container.querySelectorAll('.opponent-board .cell');

  firePointerClick(cells[5], 'touch');
  expect(handleCellClick).not.toHaveBeenCalled();
  expect(cells[5]).toHaveClass('attack-draft');
  // No status banner: it would shift the board layout on every draft.
  expect(screen.queryByRole('status')).not.toBeInTheDocument();

  firePointerClick(cells[6], 'touch');
  expect(handleCellClick).not.toHaveBeenCalled();
  expect(cells[5]).not.toHaveClass('attack-draft');
  expect(cells[6]).toHaveClass('attack-draft');

  firePointerClick(cells[6], 'touch');
  expect(handleCellClick).toHaveBeenCalledWith(6);
});

test('ignores touch-emulated hover during the AI turn so the first tap after it is not pre-highlighted', () => {
  const handleCellHover = jest.fn();
  const { container } = render(
    <Board
      className="opponent-board"
      turn={false}
      pbCellClass={emptyCells()}
      obCellClass={emptyCells()}
      stats={{ numHits: 1, numMisses: 2, onumHits: 3, onumMisses: 4 }}
      handleCellClick={jest.fn()}
      handleCellHoverOut={jest.fn()}
      handleCellHover={handleCellHover}
    />
  );
  const targetCell = container.querySelectorAll('.opponent-board .cell')[5];

  const pointerEnter = createEvent.pointerOver(targetCell);
  Object.defineProperty(pointerEnter, 'pointerType', { value: 'touch' });
  fireEvent(targetCell, pointerEnter);
  fireEvent.mouseEnter(targetCell);

  expect(handleCellHover).not.toHaveBeenCalled();
});

test('touch focus does not preview an opponent cell before a tap', () => {
  const handleCellHover = jest.fn();
  render(
    <Board className="opponent-board" turn={true} obCellClass={emptyCells()}
      stats={{ numHits: 0, numMisses: 0, onumHits: 0, onumMisses: 0 }}
      handleCellClick={jest.fn()} handleCellHoverOut={jest.fn()} handleCellHover={handleCellHover} />
  );
  const target = screen.getByRole('gridcell', { name: 'Row 1, column 1, not attacked, attack' });
  const pointerDown = createEvent.pointerDown(target);
  Object.defineProperty(pointerDown, 'pointerType', { value: 'touch' });
  fireEvent(target, pointerDown);
  jest.spyOn(target, 'matches').mockReturnValue(false);
  fireEvent.focus(target);
  expect(handleCellHover).not.toHaveBeenCalled();
  firePointerClick(target, 'touch');
  expect(handleCellHover).toHaveBeenCalledWith(0);
  expect(target).toHaveClass('attack-draft');
});

test('navigates and places or repositions ships with the keyboard', async () => {
  const user = userEvent.setup();
  const cells = emptyCells();
  cells[11].shipName = 'destroyer';
  const handleShipHover = jest.fn();
  const handleShipPlacement = jest.fn();
  const handleShipReplacement = jest.fn();
  render(
    <Board className="player-board" turn={null} pbCellClass={cells} activeShip="carrier"
      shipLocHover={new Set([0])} shipPlacementValid={true}
      handleShipHover={handleShipHover} handleShipHoverOut={jest.fn()}
      handleShipPlacement={handleShipPlacement} handleShipReplacement={handleShipReplacement} />
  );

  const grid = screen.getByRole('grid', { name: 'Your board' });
  expect(grid).toHaveAccessibleDescription(/arrow keys/i);
  const first = screen.getByRole('gridcell', { name: /Row 1, column 1, empty, place carrier/i });
  await user.tab();
  expect(first).toHaveFocus();
  expect(handleShipHover).toHaveBeenCalledWith(0);
  await user.keyboard('{Enter}');
  expect(handleShipPlacement).toHaveBeenCalledWith(0);
  await user.keyboard('{ArrowRight}{ArrowDown}');
  const placed = screen.getByRole('gridcell', { name: /Row 2, column 2, destroyer ship/i });
  expect(placed).toHaveFocus();
  await user.keyboard(' ');
  expect(handleShipReplacement).toHaveBeenCalledWith('destroyer', 11);
  await user.keyboard('{End}{ArrowRight}');
  expect(screen.getByRole('gridcell', { name: /Row 2, column 10/i })).toHaveFocus();
  await user.keyboard('{Home}{ArrowLeft}');
  expect(screen.getByRole('gridcell', { name: /Row 2, column 1,/i })).toHaveFocus();
});

test('announces cell results and only attacks available cells on the player turn', async () => {
  const user = userEvent.setup();
  const cells = emptyCells();
  cells[1].hit = true;
  cells[1].shipName = 'destroyer';
  cells[2].miss = true;
  const handleCellClick = jest.fn();
  const props = {
    className: 'opponent-board',
    turn: true,
    obCellClass: cells,
    stats: { numHits: 1, numMisses: 1, onumHits: 0, onumMisses: 0 },
    handleCellClick,
    handleCellHover: jest.fn(),
    handleCellHoverOut: jest.fn(),
  };
  const { rerender } = render(<Board {...props} />);
  await user.tab();
  expect(screen.getByRole('gridcell', { name: 'Row 1, column 1, not attacked, attack' })).toHaveFocus();
  await user.keyboard(' ');
  expect(handleCellClick).toHaveBeenCalledWith(0);
  await user.keyboard('{ArrowRight}');
  const hit = screen.getByRole('gridcell', { name: 'Row 1, column 2, hit, destroyer sunk' });
  expect(hit).toHaveFocus();
  expect(hit).toHaveAttribute('aria-disabled', 'true');
  await user.keyboard('{Enter}{ArrowRight}{Enter}');
  expect(screen.getByRole('gridcell', { name: 'Row 1, column 3, miss' })).toHaveFocus();
  expect(handleCellClick).toHaveBeenCalledTimes(1);
  rerender(<Board {...props} turn={false} />);
  await user.keyboard('{Home}{Enter}');
  expect(screen.getByRole('gridcell', { name: 'Row 1, column 1, not attacked' }))
    .toHaveAttribute('aria-disabled', 'true');
  expect(handleCellClick).toHaveBeenCalledTimes(1);
});
