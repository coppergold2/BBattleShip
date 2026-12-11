import { getShipPlacementPreview } from './shipPlacementPreview';

const emptyBoard = () => Array.from({ length: 100 }, () => ({ shipName: null }));

test('previews horizontal ship placement without crossing a row', () => {
  const preview = getShipPlacementPreview({
    location: 12,
    shipName: 'cruiser',
    isFlipped: false,
    playerBoard: emptyBoard(),
  });

  expect(preview).toEqual({ isValid: true, cells: new Set([12, 13, 14]) });
});

test('previews vertical placement and rejects positions crossing the board edge', () => {
  const board = emptyBoard();
  const validPreview = getShipPlacementPreview({
    location: 12,
    shipName: 'battleship',
    isFlipped: true,
    playerBoard: board,
  });
  const invalidPreview = getShipPlacementPreview({
    location: 72,
    shipName: 'battleship',
    isFlipped: true,
    playerBoard: board,
  });

  expect(validPreview).toEqual({ isValid: true, cells: new Set([12, 22, 32, 42]) });
  expect(invalidPreview).toEqual({ isValid: false, cells: new Set([72]) });
});

test('rejects placement when any target cell is already occupied', () => {
  const board = emptyBoard();
  board[14].shipName = 'destroyer';

  const preview = getShipPlacementPreview({
    location: 12,
    shipName: 'cruiser',
    isFlipped: false,
    playerBoard: board,
  });

  expect(preview).toEqual({ isValid: false, cells: new Set([12]) });
});

test('rejects placement when the selected ship is unknown', () => {
  const preview = getShipPlacementPreview({
    location: 12,
    shipName: null,
    isFlipped: false,
    playerBoard: emptyBoard(),
  });

  expect(preview).toEqual({ isValid: false, cells: new Set([12]) });
});