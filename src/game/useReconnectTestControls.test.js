import { renderHook } from '@testing-library/react';
import { useReconnectTestControls } from './useReconnectTestControls';

const originalNodeEnv = process.env.NODE_ENV;

afterEach(() => {
  process.env.NODE_ENV = originalNodeEnv;
  jest.restoreAllMocks();
});

test('exposes reconnect controls in development and removes them on unmount', () => {
  process.env.NODE_ENV = 'development';
  jest.spyOn(console, 'info').mockImplementation(() => {});
  const socket = {
    connected: true,
    io: { reconnection: jest.fn(), engine: { close: jest.fn() } },
    connect: jest.fn(),
  };
  const { unmount } = renderHook(() => useReconnectTestControls({ current: socket }));

  window.__battleShipReconnectTest.disconnect();
  expect(socket.io.reconnection).toHaveBeenCalledWith(false);
  expect(socket.io.engine.close).toHaveBeenCalledTimes(1);

  socket.connected = false;
  window.__battleShipReconnectTest.reconnect();
  expect(socket.io.reconnection).toHaveBeenCalledWith(true);
  expect(socket.connect).toHaveBeenCalledTimes(1);

  unmount();
  expect(window.__battleShipReconnectTest).toBeUndefined();
});

test('does not expose reconnect controls outside development', () => {
  process.env.NODE_ENV = 'production';
  const { unmount } = renderHook(() => useReconnectTestControls({ current: null }));

  expect(window.__battleShipReconnectTest).toBeUndefined();
  unmount();
});

test('rejects reconnect test actions when the socket is in the wrong state', () => {
  process.env.NODE_ENV = 'development';
  const socketRef = { current: null };
  const { unmount } = renderHook(() => useReconnectTestControls(socketRef));

  expect(() => window.__battleShipReconnectTest.disconnect())
    .toThrow('Reconnect test requires an active socket connection.');
  expect(() => window.__battleShipReconnectTest.reconnect())
    .toThrow('Reconnect test socket is not initialized.');

  socketRef.current = { connected: true };
  expect(() => window.__battleShipReconnectTest.reconnect())
    .toThrow('Reconnect test socket is already connected.');

  unmount();
});
