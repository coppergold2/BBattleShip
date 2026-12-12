import { registerAccountSessionHandlers } from './registerAccountSessionHandlers';

afterEach(() => {
  jest.restoreAllMocks();
});

test('logs out locally and stops loading when another session logs out', () => {
  const socket = { on: jest.fn() };
  const logoutTasks = jest.fn();
  const setIsLoading = jest.fn();
  const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});
  registerAccountSessionHandlers(socket, {
    reset: jest.fn(),
    setIsLoggedIn: jest.fn(),
    setConnectionStatus: jest.fn(),
    setHomeStats: jest.fn(),
    setInfo: jest.fn(),
    setIsLoading,
    logoutTasks,
  });
  const logoutHandler = socket.on.mock.calls
    .find(([event]) => event === 'logout')[1];

  logoutHandler();

  expect(alertSpy).toHaveBeenCalledWith('you have been logged out');
  expect(logoutTasks).toHaveBeenCalledTimes(1);
  expect(setIsLoading).toHaveBeenCalledWith(false);
});
