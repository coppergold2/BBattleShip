import { registerSocketConnectionHandlers } from './registerSocketConnectionHandlers';

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('reconnects after a server disconnect triggered by a game takeover', () => {
  jest.useFakeTimers();
  const socket = {
    on: jest.fn(),
    connect: jest.fn(),
  };
  const socketRef = { current: socket };
  const serverRequestedSocketDisconnect = { current: false };
  const setConnectionStatus = jest.fn();
  const setIsLoading = jest.fn();
  const reset = jest.fn();
  const setInfo = jest.fn();
  registerSocketConnectionHandlers(socket, socketRef, {
    heartbeatInterval: { current: null },
    serverRequestedSocketDisconnect,
    setConnectionStatus,
    setReconnectAvailable: jest.fn(),
    setReconnectInAnotherTab: jest.fn(),
    setReconnectFinished: jest.fn(),
    setIsLoading,
    setIsLoggedIn: jest.fn(),
    setHomeStats: jest.fn(),
    setInfo,
    reset,
    logoutTasks: jest.fn(),
  });
  const handlerFor = (event) => socket.on.mock.calls
    .find(([registeredEvent]) => registeredEvent === event)[1];

  handlerFor('gameTakenOver')();
  expect(serverRequestedSocketDisconnect.current).toBe(true);
  expect(reset).toHaveBeenCalledTimes(1);
  expect(setInfo).toHaveBeenCalledWith(
    'This game was moved or abandoned in another tab. Reconnecting your account...'
  );

  handlerFor('disconnect')('io server disconnect');
  expect(serverRequestedSocketDisconnect.current).toBe(false);
  expect(setConnectionStatus).toHaveBeenCalledWith('reconnecting');
  expect(setIsLoading).toHaveBeenCalledWith(false);

  jest.advanceTimersByTime(0);
  expect(socket.connect).toHaveBeenCalledTimes(1);
});
