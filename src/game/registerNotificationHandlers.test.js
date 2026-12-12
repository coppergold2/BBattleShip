import { registerNotificationHandlers } from './registerNotificationHandlers';

const getHandler = (socket, event) => socket.on.mock.calls
  .find(([registeredEvent]) => registeredEvent === event)[1];

afterEach(() => {
  jest.restoreAllMocks();
});

test('shows unavailable attack locations as in-app information, not a browser alert', () => {
  const socket = { on: jest.fn() };
  const setInfo = jest.fn();
  const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});
  registerNotificationHandlers(socket, {
    setInfo,
    setIsLoading: jest.fn(),
    setNumOnline: jest.fn(),
  });

  getHandler(socket, 'alert')('This location is not available to attack');

  expect(setInfo).toHaveBeenCalledWith('This location is not available to attack');
  expect(alertSpy).not.toHaveBeenCalled();

  getHandler(socket, 'alert')('The server sent an alert');
  expect(alertSpy).toHaveBeenCalledWith('The server sent an alert');
});

test('routes info, home errors, and online-count updates to their app state setters', () => {
  const socket = { on: jest.fn() };
  const setInfo = jest.fn();
  const setIsLoading = jest.fn();
  const setNumOnline = jest.fn();
  registerNotificationHandlers(socket, { setInfo, setIsLoading, setNumOnline });

  getHandler(socket, 'info')('Game information');
  getHandler(socket, 'homeError')('Unable to return home');
  getHandler(socket, 'userCountUpdate')(6);

  expect(setInfo).toHaveBeenNthCalledWith(1, 'Game information');
  expect(setIsLoading).toHaveBeenCalledWith(false);
  expect(setInfo).toHaveBeenNthCalledWith(2, 'Unable to return home');
  expect(setNumOnline).toHaveBeenCalledWith(6);
});
