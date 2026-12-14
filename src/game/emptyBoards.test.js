import { createEmptyPlayerBoard, createEmptyOpponentBoard } from './emptyBoards';

test.each([
  ['player', createEmptyPlayerBoard, 'ohit'],
  ['opponent', createEmptyOpponentBoard, 'hit'],
])('creates independent cells and fresh %s boards', (name, createBoard, hitProperty) => {
  const board = createBoard();
  const anotherBoard = createBoard();

  expect(board).toHaveLength(100);
  board[0][hitProperty] = true;
  expect(board[1][hitProperty]).toBe(false);
  expect(anotherBoard[0][hitProperty]).toBe(false);
});
