import { act, render, waitFor } from '@testing-library/react';
import App from './App';
import Game from './components/Game';
import api from './services/api';
import { createSocket } from './services/socket';

jest.mock('./components/Game', () => jest.fn(() => null));
jest.mock('./services/api', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn() },
}));
jest.mock('./services/socket', () => ({ createSocket: jest.fn() }));

test('socket board updates preserve previous cell snapshots', async () => {
  const socket = {
    on: jest.fn().mockReturnThis(),
    emit: jest.fn(),
    off: jest.fn(),
    disconnect: jest.fn(),
  };
  createSocket.mockReturnValue(socket);
  api.get.mockResolvedValue({
    data: {
      id: 'user-id',
      userName: 'Player',
      games: [],
      allGameStats: { wins: 0, losses: 0, winRate: 0 },
    },
  });
  render(<App />);
  await waitFor(() => expect(createSocket).toHaveBeenCalled());

  const emitServerEvent = (event, ...args) => {
    const handler = socket.on.mock.calls.find(([name]) => name === event)[1];
    act(() => handler(...args));
  };
  const board = (name) => Game.mock.calls[Game.mock.calls.length - 1][0][name];
  const assertUpdate = (boardName, event, args, indices, expected) => {
    const before = board(boardName);
    const previousCells = indices.map((index) => ({ ...before[index] }));
    emitServerEvent(event, ...args);
    const after = board(boardName);

    expect(after).not.toBe(before);
    indices.forEach((index, i) => {
      expect(before[index]).toEqual(previousCells[i]);
      expect(after[index]).not.toBe(before[index]);
      expect(after[index]).toMatchObject(expected);
    });
  };

  emitServerEvent('singleplayer');
  assertUpdate('pbCellClass', 'shipPlacement', [[0, 1], 'destroyer'], [0, 1], { shipName: 'destroyer' });
  assertUpdate('pbCellClass', 'shipReplacement', [[0, 1], 'destroyer', 0], [0, 1], { shipName: null });
  emitServerEvent('start');
  assertUpdate('obCellClass', 'hit', [5, 1], [5], { hit: true });
  assertUpdate('obCellClass', 'miss', [6, 1], [6], { miss: true });
  assertUpdate('obCellClass', 'destroy', [['destroyer', [5, 7]]], [5, 7], { shipName: 'destroyer' });
  assertUpdate('pbCellClass', 'ohit', [8, 1], [8], { ohit: true });
  assertUpdate('pbCellClass', 'omiss', [9, 1], [9], { omiss: true });
});
