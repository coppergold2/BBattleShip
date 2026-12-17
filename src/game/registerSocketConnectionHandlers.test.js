import { registerSocketConnectionHandlers } from './registerSocketConnectionHandlers';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('reconnects after a server disconnect triggered by a game takeover', () => {
  vi.useFakeTimers();
  const socket = {
    on: vi.fn(),
    connect: vi.fn(),
  };
  const socketRef = { current: socket };
  const serverRequestedSocketDisconnect = { current: false };
  const setConnectionStatus = vi.fn();
  const setIsLoading = vi.fn();
  const reset = vi.fn();
  const setInfo = vi.fn();
  registerSocketConnectionHandlers(socket, socketRef, {
    heartbeatInterval: { current: null },
    serverRequestedSocketDisconnect,
    setConnectionStatus,
    setReconnectAvailable: vi.fn(),
    setReconnectInAnotherTab: vi.fn(),
    setReconnectFinished: vi.fn(),
    setIsLoading,
    setIsLoggedIn: vi.fn(),
    setHomeStats: vi.fn(),
    setInfo,
    reset,
    logoutTasks: vi.fn(),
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

  vi.advanceTimersByTime(0);
  expect(socket.connect).toHaveBeenCalledTimes(1);
});

test('reports the guest connection limit without showing a reconnecting overlay', () => {
  const socket = { on: vi.fn() };
  const setConnectionStatus = vi.fn();
  const setInfo = vi.fn();
  const setIsLoading = vi.fn();
  registerSocketConnectionHandlers(socket, { current: socket }, {
    heartbeatInterval: { current: null },
    serverRequestedSocketDisconnect: { current: false },
    setConnectionStatus,
    setReconnectAvailable: vi.fn(),
    setReconnectInAnotherTab: vi.fn(),
    setReconnectFinished: vi.fn(),
    setIsLoading,
    setIsLoggedIn: vi.fn(),
    setHomeStats: vi.fn(),
    setInfo,
    reset: vi.fn(),
    logoutTasks: vi.fn(),
  });
  const handler = socket.on.mock.calls.find(([event]) => event === 'connect_error')[1];
  handler(new Error('Guest connection limit reached'));
  expect(setConnectionStatus).toHaveBeenCalledWith('disconnected');
  expect(setInfo).toHaveBeenCalledWith(expect.stringContaining('Close another tab'));
  expect(setIsLoading).toHaveBeenCalledWith(false);
});
