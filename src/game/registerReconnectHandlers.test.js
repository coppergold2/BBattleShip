import { registerReconnectHandlers } from './registerReconnectHandlers';

test('reports reconnect failures and keeps the retry option available', () => {
  const socket = { on: vi.fn() };
  const reconnectRoomCode = { current: 'ROOM42' };
  const setConnectionStatus = vi.fn();
  const setReconnectAvailable = vi.fn();
  const setInfo = vi.fn();
  registerReconnectHandlers(socket, {
    reconnectRoomCode,
    setConnectionStatus,
    setReconnectAvailable,
    setReconnectInAnotherTab: vi.fn(),
    setReconnectFinished: vi.fn(),
    setReconnectMinimized: vi.fn(),
    setInfo,
  });
  const reconnectErrorHandler = socket.on.mock.calls
    .find(([event]) => event === 'reconnectError')[1];

  reconnectErrorHandler('Could not reconnect to your game.');

  expect(setConnectionStatus).toHaveBeenCalledWith('connected');
  expect(setReconnectAvailable).toHaveBeenCalledWith(true);
  expect(setInfo).toHaveBeenCalledWith('Could not reconnect to your game.');
  expect(reconnectRoomCode.current).toBe('ROOM42');
});
