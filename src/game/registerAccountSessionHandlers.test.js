import { registerAccountSessionHandlers } from './registerAccountSessionHandlers';

afterEach(() => {
  vi.restoreAllMocks();
});

test('logs out locally and stops loading when another session logs out', () => {
  const socket = { on: vi.fn() };
  const logoutTasks = vi.fn();
  const setIsLoading = vi.fn();
  const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
  registerAccountSessionHandlers(socket, {
    reset: vi.fn(),
    setIsLoggedIn: vi.fn(),
    setConnectionStatus: vi.fn(),
    setHomeStats: vi.fn(),
    setInfo: vi.fn(),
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
