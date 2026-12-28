/* Board and ship graphics do not expose semantic selectors; these tests verify their rendered classes. */
/* eslint-disable testing-library/no-container, testing-library/no-node-access */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import packageJson from '../package.json';
import api from './services/api';
import { createSocket } from './services/socket';

vi.mock('./services/api', () => ({
  __esModule: true,
  default: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

vi.mock('./services/socket', () => ({
  createSocket: vi.fn(() => ({
    on: vi.fn().mockReturnThis(),
    emit: vi.fn(),
    off: vi.fn(),
    disconnect: vi.fn(),
  })),
}));

beforeEach(() => {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute('open', '');
    };
  }
  if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = function close() {
      this.removeAttribute('open');
    };
  }
  api.get.mockRejectedValue({ response: { status: 401 } });
  api.post.mockReset();
  createSocket.mockReset();
  createSocket.mockImplementation(() => ({
    on: vi.fn().mockReturnThis(),
    emit: vi.fn(),
    off: vi.fn(),
    disconnect: vi.fn(),
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('checks the API session and shows the login form when signed out', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  render(<App />);

  expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: 'Play Battleship Online' })).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
  expect(errorSpy).not.toHaveBeenCalled();
  expect(screen.getByText(`Version ${packageJson.version}`)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'View Source on GitHub' })).toHaveStyle({ color: '#dfff00' });
  const releaseNotes = screen.getByRole('link', {
    name: `Version ${packageJson.version} release notes (opens in a new tab)`,
  });
  expect(releaseNotes).toHaveAttribute('href', `${import.meta.env.BASE_URL}release-notes.html`);
  expect(releaseNotes).toHaveAttribute('target', '_blank');
  expect(releaseNotes).toHaveAttribute('rel', 'noopener noreferrer');
  expect(api.get).toHaveBeenCalledWith('/api/auth/session');
});

test('reports unexpected session restoration errors', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  api.get.mockRejectedValue(new Error('Network error'));
  render(<App />);

  await waitFor(() => expect(errorSpy).toHaveBeenCalledWith('Failed to restore session:', 'Network error'));
  expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
});

test('starts a guest session and preserves its identity during socket restoration', async () => {
  const guest = {
    id: 'guest:123', userName: 'Guest-123', isGuest: true,
    games: [], allGameStats: { wins: 0, losses: 0, winRate: 0 },
  };
  api.post.mockResolvedValue({ data: guest });
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Play as guest' }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/auth/guest'));
  expect(await screen.findByText(/Guest session: history is not saved/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'End guest session' })).toBeInTheDocument();
  const socket = createSocket.mock.results[0].value;
  const restore = socket.on.mock.calls.find(([event]) => event === 'restoreLogin')[1];
  act(() => restore(guest.id, guest.userName, guest.games, guest.allGameStats, 'Select Your Mode'));
  expect(screen.getByText(/Guest session: history is not saved/)).toBeInTheDocument();
});

test('reports guest session creation failures on the login screen', async () => {
  api.post.mockRejectedValue({ response: { data: { message: 'Too many requests' } } });
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Play as guest' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests');
});

test('keyboard placement previews and blocks invalid positions before sending a valid placement', async () => {
  const user = userEvent.setup();
  const socketInstance = {
    on: vi.fn().mockReturnThis(),
    emit: vi.fn(),
    off: vi.fn(),
    disconnect: vi.fn(),
  };
  createSocket.mockReturnValue(socketInstance);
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
  const handlerFor = (event) => socketInstance.on.mock.calls
    .find(([registeredEvent]) => registeredEvent === event)[1];
  act(() => {
    handlerFor('singleplayer')();
    handlerFor('selectShip')('destroyer');
  });
  const firstCell = screen.getByRole('gridcell', { name: 'Row 1, column 1, empty, place destroyer' });
  act(() => firstCell.focus());
  await user.keyboard('{End}');
  expect(screen.getByRole('gridcell', { name: 'Row 1, column 10, empty, place destroyer' }))
    .toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByRole('status')).toHaveTextContent('This ship cannot be placed here.');
  await user.keyboard('{Enter}');
  expect(socketInstance.emit).not.toHaveBeenCalledWith('shipPlacement', 9);
  await user.keyboard('{ArrowLeft}{Enter}');
  expect(socketInstance.emit).toHaveBeenCalledWith('shipPlacement', 8);
});

test('applies placement, replacement, rejection, flip and random placement updates', async () => {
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
  const socketInstance = createSocket.mock.results[0].value;
  const handlerFor = (event) => socketInstance.on.mock.calls
    .find(([registeredEvent]) => registeredEvent === event)[1];

  act(() => {
    handlerFor('singleplayer')();
    handlerFor('selectShip')('destroyer');
    handlerFor('flip')(true);
    handlerFor('shipPlacementRejected')('Placement rejected');
  });
  expect(screen.getByRole('button', { name: 'Flip to Horizontal' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'destroyer, 2 cells' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('status')).toHaveTextContent('Placement rejected');

  act(() => handlerFor('shipPlacement')([0, 10], 'destroyer'));
  expect(screen.queryByRole('button', { name: 'destroyer, 2 cells' })).not.toBeInTheDocument();
  expect(screen.getByRole('gridcell', { name: 'Row 1, column 1, destroyer ship, select ship to reposition' })).toBeInTheDocument();

  act(() => handlerFor('shipReplacement')([0, 10], 'destroyer', 0));
  expect(screen.getByRole('button', { name: 'destroyer, 2 cells' })).toBeInTheDocument();
  expect(screen.getByRole('gridcell', { name: 'Row 1, column 1, empty, select a ship first' })).toBeInTheDocument();

  act(() => handlerFor('randomresult')({
    carrier: [0, 1, 2, 3, 4],
    battleship: [10, 11, 12, 13],
    cruiser: [20, 21, 22],
    submarine: [30, 31, 32],
    destroyer: [40, 41],
  }));
  expect(screen.queryByRole('group', { name: 'Select a ship' })).not.toBeInTheDocument();
  expect(screen.getByRole('gridcell', { name: 'Row 5, column 1, destroyer ship, select ship to reposition' })).toBeInTheDocument();
  expect(screen.getByText('Info: Start the game if you are ready')).toBeInTheDocument();
});

test('restarts a round while keeping the placed ships', async () => {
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
  const socketInstance = createSocket.mock.results[0].value;
  const handlerFor = (event) => socketInstance.on.mock.calls
    .find(([registeredEvent]) => registeredEvent === event)[1];

  act(() => {
    handlerFor('singleplayer')();
    handlerFor('shipPlacement')([0, 1], 'destroyer');
    handlerFor('start')();
    handlerFor('turn')();
    handlerFor('hit')(20, 1);
    handlerFor('ohit')(0, 1);
  });
  expect(screen.getByRole('grid', { name: 'Opponent board' })).toBeInTheDocument();
  expect(screen.getAllByText('Number of Hits: 1')).toHaveLength(2);

  act(() => handlerFor('restartGame')());

  expect(screen.queryByRole('grid', { name: 'Opponent board' })).not.toBeInTheDocument();
  expect(screen.getByText("Info: Your ships are ready. Start the new game when you're ready.")).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Start Game' })).toBeInTheDocument();
  expect(screen.getByRole('gridcell', { name: 'Row 1, column 1, destroyer ship, select ship to reposition' })).toBeInTheDocument();
  expect(screen.queryByText('Number of Hits: 1')).not.toBeInTheDocument();

  act(() => {
    handlerFor('start')();
    handlerFor('turn')();
  });
  expect(screen.getByRole('gridcell', { name: 'Row 1, column 1, destroyer ship' })).toBeInTheDocument();
  expect(screen.getByRole('gridcell', { name: 'Row 3, column 1, not attacked, attack' })).toBeInTheDocument();
});

test.each([
  [false, 'Restarting will count as a loss.'],
  [true, 'Restarting forfeits this round. Guest results are not saved.'],
])('warns before restarting an active game when isGuest is %s', async (isGuest, message) => {
  api.get.mockResolvedValue({
    data: {
      id: isGuest ? 'guest:123' : 'user-id', userName: 'Player', isGuest,
      games: [], allGameStats: { wins: 0, losses: 0, winRate: 0 },
    },
  });
  render(<App />);
  await waitFor(() => expect(createSocket).toHaveBeenCalled());
  const socket = createSocket.mock.results[0].value;
  const handlerFor = (name) => socket.on.mock.calls.find(([event]) => event === name)[1];
  act(() => {
    handlerFor('singleplayer')();
    handlerFor('start')();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Restart game' }));
  const dialog = screen.getByRole('dialog', { name: 'Restart this game?' });
  expect(dialog).toHaveTextContent(message);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Keep playing' }));
  expect(socket.emit).not.toHaveBeenCalledWith('restartSinglePlayer');
  fireEvent.click(screen.getByRole('button', { name: 'Restart game' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Restart game' }));
  expect(socket.emit).toHaveBeenCalledWith('restartSinglePlayer');
});

test('applies combat updates to both boards, counters and turn', async () => {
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
  const socketInstance = createSocket.mock.results[0].value;
  const handlerFor = (event) => socketInstance.on.mock.calls
    .find(([registeredEvent]) => registeredEvent === event)[1];

  act(() => {
    handlerFor('singleplayer')();
    handlerFor('shipPlacement')([0, 1], 'destroyer');
    handlerFor('start')();
    handlerFor('turn')();
    handlerFor('hit')(20, 1);
    handlerFor('destroy')(['cruiser', [20, 21, 22]]);
    handlerFor('miss')(30, 2);
    handlerFor('ohit')(0, 3);
    handlerFor('omiss')(10, 4);
    handlerFor('updatePossHitLocation')([40]);
  });

  const playerGrid = within(screen.getByRole('grid', { name: 'Your board' }));
  const opponentGrid = within(screen.getByRole('grid', { name: 'Opponent board' }));
  expect(playerGrid.getByRole('gridcell', { name: 'Row 1, column 1, destroyer ship, hit' })).toBeInTheDocument();
  expect(playerGrid.getByRole('gridcell', { name: 'Row 2, column 1, empty, miss' })).toBeInTheDocument();
  expect(opponentGrid.getByRole('gridcell', { name: 'Row 3, column 1, hit, cruiser sunk' })).toBeInTheDocument();
  expect(opponentGrid.getByRole('gridcell', { name: 'Row 4, column 1, miss' })).toBeInTheDocument();
  expect(screen.getByText('Number of Hits: 1')).toBeInTheDocument();
  expect(screen.getByText('Number of Misses: 2')).toBeInTheDocument();
  expect(screen.getByText('Number of Hits: 3')).toBeInTheDocument();
  expect(screen.getByText('Number of Misses: 4')).toBeInTheDocument();
  expect(opponentGrid.getByRole('gridcell', { name: 'Row 5, column 1, not attacked' }))
    .toHaveAttribute('aria-disabled', 'true');
  expect(playerGrid.getByRole('gridcell', { name: 'Row 5, column 1, empty' })).toHaveClass('possHit');

  act(() => {
    handlerFor('updatePossHitLocation')([41]);
    handlerFor('turn')();
  });
  expect(playerGrid.getByRole('gridcell', { name: 'Row 5, column 1, empty' })).not.toHaveClass('possHit');
  expect(playerGrid.getByRole('gridcell', { name: 'Row 5, column 2, empty' })).toHaveClass('possHit');
  expect(opponentGrid.getByRole('gridcell', { name: 'Row 5, column 1, not attacked, attack' }))
    .toHaveAttribute('aria-disabled', 'false');
});

test.each([
  ['win', 'You won!', { wins: 1, losses: 0, winRate: 100 }],
  ['owin', 'Your opponent has won, you loss', { wins: 0, losses: 1, winRate: 0 }],
])('applies the %s result and retains updated statistics', async (event, result, totals) => {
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
  const socketInstance = createSocket.mock.results[0].value;
  const handlerFor = (name) => socketInstance.on.mock.calls
    .find(([registeredEvent]) => registeredEvent === name)[1];

  act(() => {
    handlerFor('singleplayer')();
    handlerFor('start')();
    handlerFor('turn')();
    handlerFor('hit')(10, 1);
  });
  const opponentGrid = within(screen.getByRole('grid', { name: 'Opponent board' }));
  expect(opponentGrid.getByRole('gridcell', { name: 'Row 2, column 1, hit' }))
    .not.toHaveClass('carrier');
  act(() => {
    if (event === 'win') {
      handlerFor(event)(result, [], totals);
    } else {
      handlerFor(event)({ carrier: [10, 11] }, [], totals);
    }
  });

  expect(screen.getByText(`Info: ${result}`)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Play again' })).toBeInTheDocument();
  expect(opponentGrid.getByRole('gridcell', { name: 'Row 1, column 1, not attacked' }))
    .toHaveAttribute('aria-disabled', 'true');
  expect(opponentGrid.queryAllByRole('gridcell', { name: 'Row 2, column 1, hit, carrier revealed' }))
    .toHaveLength(event === 'owin' ? 1 : 0);
  const hitCell = opponentGrid.getByRole('gridcell', {
    name: event === 'owin' ? 'Row 2, column 1, hit, carrier revealed' : 'Row 2, column 1, hit',
  });
  expect(hitCell).toHaveClass('boom');
  expect(hitCell.classList.contains('carrier')).toBe(event === 'owin');
  expect(hitCell.classList.contains('loser')).toBe(event === 'owin');
  expect(opponentGrid.queryAllByRole('gridcell', { name: 'Row 2, column 2, carrier revealed' }))
    .toHaveLength(event === 'owin' ? 1 : 0);
  act(() => handlerFor('home')(null));
  const totalStats = within(screen.getByRole('heading', { name: 'Total Game Stats' }).parentElement);
  expect(totalStats.getByText(`Wins: ${totals.wins}`)).toBeInTheDocument();
  expect(totalStats.getByText(`Losses: ${totals.losses}`)).toBeInTheDocument();
});

test.each([
  [true, 'Guest results are not saved. Ready to start a fresh round?'],
  [false, 'Your completed result is saved. Ready to start a fresh round?'],
])('shows the correct replay message when isGuest is %s', async (isGuest, message) => {
  const allGameStats = { wins: 0, losses: 0, winRate: 0 };
  api.get.mockResolvedValue({
    data: { id: isGuest ? 'guest:123' : 'user-id', userName: 'Player', isGuest, games: [], allGameStats },
  });
  render(<App />);
  await waitFor(() => expect(createSocket).toHaveBeenCalled());
  const socketInstance = createSocket.mock.results[0].value;
  const handlerFor = (name) => socketInstance.on.mock.calls
    .find(([event]) => event === name)[1];
  act(() => {
    handlerFor('singleplayer')();
    handlerFor('start')();
    handlerFor('win')('You win!', [], allGameStats);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Play again' }));
  expect(screen.getByRole('dialog', { name: 'Play another round?' })).toHaveTextContent(message);
});

test('sends login credentials to the auth API and opens a socket after success', async () => {
  const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  api.post.mockResolvedValue({
    data: {
      id: 'user-id',
      userName: 'Player',
      games: [],
      allGameStats: { wins: 0, losses: 0, winRate: 0 },
    },
  });
  render(<App />);

  await screen.findByRole('heading', { name: 'Welcome back' });
  await userEvent.type(screen.getByLabelText('Email address'), 'player@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'secret');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

  await waitFor(() => {
    expect(api.post).toHaveBeenCalledWith('/api/auth/login', {
      email: 'player@example.com',
      password: 'secret',
    });
  });
  expect(createSocket).toHaveBeenCalled();
  const socketInstance = createSocket.mock.results[0].value;
  const singlePlayerHandler = socketInstance.on.mock.calls.find(([event]) => event === 'singleplayer')[1];
  act(() => singlePlayerHandler());
  await userEvent.type(screen.getByPlaceholderText('Enter command'), 'private command');
  expect(logSpy).not.toHaveBeenCalled();
});

test('distinguishes transient socket errors from authentication failures', async () => {
  const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
  const socketInstance = {
    on: vi.fn().mockReturnThis(),
    emit: vi.fn(),
    off: vi.fn(),
    disconnect: vi.fn(),
  };
  createSocket.mockReturnValue(socketInstance);
  api.post.mockResolvedValue({
    data: {
      id: 'user-id',
      userName: 'Player',
      games: [],
      allGameStats: { wins: 0, losses: 0, winRate: 0 },
    },
  });
  render(<App />);

  await screen.findByRole('heading', { name: 'Welcome back' });
  await userEvent.type(screen.getByLabelText('Email address'), 'player@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'secret');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

  await waitFor(() => {
    expect(createSocket).toHaveBeenCalled();
  });

  const connectErrorHandler = socketInstance.on.mock.calls
    .find(([event]) => event === 'connect_error')[1];

  act(() => {
    connectErrorHandler({ message: 'xhr poll error' });
  });

  expect(alertSpy).not.toHaveBeenCalled();
  expect(screen.getByRole('status')).toHaveClass('loading-overlay');
  expect(screen.getByRole('status')).toHaveTextContent('Connection lost. Reconnecting...');

  const alertHandler = socketInstance.on.mock.calls
    .find(([event]) => event === 'alert')[1];
  act(() => {
    alertHandler('This location is not available to attack');
  });

  expect(alertSpy).not.toHaveBeenCalled();
  expect(screen.getByRole('heading', {
    name: 'Info: This location is not available to attack',
  })).toBeInTheDocument();

  act(() => {
    connectErrorHandler({ message: 'Authentication error: Invalid token' });
  });
  expect(alertSpy).toHaveBeenCalledWith('Authentication error: Invalid token. Please login again');
  expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
});

test('requests session reconciliation when the socket connects without recovery', async () => {
  const socketInstance = {
    id: 'socket-id',
    recovered: false,
    connected: true,
    on: vi.fn().mockReturnThis(),
    emit: vi.fn(),
    off: vi.fn(),
    disconnect: vi.fn(),
  };
  createSocket.mockReturnValue(socketInstance);
  api.post.mockResolvedValue({
    data: {
      id: 'user-id',
      userName: 'Player',
      games: [],
      allGameStats: { wins: 0, losses: 0, winRate: 0 },
    },
  });
  render(<App />);

  await screen.findByRole('heading', { name: 'Welcome back' });
  await userEvent.type(screen.getByLabelText('Email address'), 'player@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'secret');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => {
    expect(createSocket).toHaveBeenCalled();
  });

  const connectHandler = socketInstance.on.mock.calls
    .find(([event]) => event === 'connect')[1];
  act(() => {
    connectHandler();
  });

  expect(socketInstance.emit).toHaveBeenCalledWith('restoreLogin');

  act(() => {
    connectHandler();
  });

  expect(socketInstance.emit).toHaveBeenLastCalledWith('restoreLogin');

});

test('offers a reconnect action when a disconnected game is available', async () => {
  const socketInstance = {
    id: 'socket-id',
    recovered: false,
    connected: true,
    on: vi.fn().mockReturnThis(),
    emit: vi.fn(),
    off: vi.fn(),
    disconnect: vi.fn(),
  };
  createSocket.mockReturnValue(socketInstance);
  api.post.mockResolvedValue({
    data: {
      id: 'user-id',
      userName: 'Player',
      games: [],
      allGameStats: { wins: 0, losses: 0, winRate: 0 },
    },
  });
  render(<App />);

  await screen.findByRole('heading', { name: 'Welcome back' });
  await userEvent.type(screen.getByLabelText('Email address'), 'player@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'secret');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => {
    expect(createSocket).toHaveBeenCalled();
  });

  const handlerFor = (event) => socketInstance.on.mock.calls
    .find(([registeredEvent]) => registeredEvent === event)[1];

  act(() => {
    handlerFor('connect')();
  });
  expect(socketInstance.emit).toHaveBeenCalledWith('restoreLogin');

  act(() => {
    handlerFor('restoreLogin')(
      'user-id',
      'Player',
      [],
      { wins: 0, losses: 0, winRate: 0 },
      'Reconnected'
    );
    handlerFor('reconnectAvailable')({ activeElsewhere: true, roomCode: 'active-room' });
  });
  expect(screen.getByRole('heading', { name: 'Info: Reconnected' })).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Your game is open in another tab' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Info: Your game is active in another tab.' })).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent(
    'Reconnect here to move the game to this tab. The other tab will be disconnected.'
  );
  expect(screen.getByRole('button', { name: 'Reconnect in this tab' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Minimize' }));
  expect(screen.getByRole('region', { name: 'Reconnect banner minimized' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Show reconnect options' })).toHaveAttribute('aria-expanded', 'false');
  act(() => {
    handlerFor('reconnectAvailable')({ activeElsewhere: true, roomCode: 'active-room', finished: true });
  });
  expect(screen.getByRole('button', { name: 'Show reconnect options' })).toHaveAttribute('aria-expanded', 'false');
  await userEvent.click(screen.getByRole('button', { name: 'Show reconnect options' }));
  expect(screen.getByRole('region', { name: 'Your completed game is open in another tab' })).toBeInTheDocument();
  act(() => {
    handlerFor('reconnectAvailable')({ activeElsewhere: true, roomCode: 'active-room' });
  });
  expect(screen.getByRole('region', { name: 'Your game is open in another tab' })).toBeInTheDocument();
  act(() => handlerFor('connect_error')(new Error('temporary error')));
  expect(screen.getByRole('button', { name: 'Reconnect in this tab' })).toBeDisabled();
  act(() => {
    handlerFor('reconnectAvailable')({ activeElsewhere: true, roomCode: 'active-room' });
  });
  expect(screen.getByRole('button', { name: 'Reconnect in this tab' })).toBeEnabled();

  act(() => {
    handlerFor('reconnectDismissed')({ roomCode: 'different-room' });
  });
  expect(screen.getByRole('button', { name: 'Reconnect in this tab' })).toBeInTheDocument();

  act(() => {
    handlerFor('reconnectDismissed')({ roomCode: 'active-room' });
  });
  expect(screen.queryByRole('button', { name: 'Reconnect in this tab' })).not.toBeInTheDocument();

  act(() => {
    handlerFor('reconnectAvailable')({ roomCode: 'disconnected-room' });
  });
  expect(screen.getByRole('region', { name: 'Your game is ready to resume' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Info: A disconnected game is available to reconnect.' })).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent(
    'Reconnect to continue your current game. This option is available for five minutes after disconnection.'
  );
  expect(screen.getByRole('button', { name: 'Reconnect to game' })).toBeInTheDocument();

  act(() => {
    handlerFor('reconnectClaimed')({ roomCode: 'disconnected-room' });
  });
  expect(screen.queryByRole('button', { name: 'Reconnect to game' })).not.toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Your game is open in another tab' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Reconnect in this tab' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Info: The game was reconnected in another tab.' })).not.toBeInTheDocument();

  act(() => {
    handlerFor('reconnectDismissed')({ roomCode: 'disconnected-room' });
  });
  expect(screen.queryByRole('button', { name: 'Reconnect in this tab' })).not.toBeInTheDocument();

  act(() => {
    handlerFor('reconnectAvailable')({ roomCode: 'finished-room', finished: true });
  });
  expect(screen.getByRole('heading', { name: 'Your completed game is ready to view' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'View completed game' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'View completed game' }));
  expect(socketInstance.emit).toHaveBeenLastCalledWith('reconnectGame');

  act(() => {
    handlerFor('reconnectClaimed')({ roomCode: 'finished-room', finished: true });
  });
  expect(screen.getByRole('region', { name: 'Your completed game is open in another tab' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'View completed game here' })).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent(
    'View the completed game here. The other tab will be disconnected.'
  );

  act(() => {
    handlerFor('reconnectClaimed')({ roomCode: 'finished-room', finished: false });
  });
  expect(screen.getByRole('region', { name: 'Your game is open in another tab' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Reconnect in this tab' })).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Minimize' }));
  act(() => {
    handlerFor('reconnectClaimed')({ roomCode: 'new-room', finished: false });
    handlerFor('restoreLogin')(
      'user-id',
      'Player',
      [],
      { wins: 0, losses: 0, winRate: 0 },
      'Reconnected'
    );
    handlerFor('reconnectDismissed')({ roomCode: 'finished-room' });
  });
  expect(screen.getByRole('heading', { name: 'Info: Reconnected' })).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Your game is open in another tab' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Minimize' })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByRole('button', { name: 'Reconnect in this tab' })).toBeInTheDocument();

  act(() => {
    handlerFor('reconnectDismissed')({ roomCode: 'new-room' });
  });
  expect(screen.queryByRole('button', { name: 'Reconnect in this tab' })).not.toBeInTheDocument();

  act(() => handlerFor('reconnectAvailable')({ roomCode: 'expired-room' }));
  await userEvent.click(screen.getByRole('button', { name: 'Minimize' }));
  act(() => handlerFor('reconnectUnavailable')('That game is no longer available.'));
  expect(screen.queryByRole('region', { name: 'Reconnect banner minimized' })).not.toBeInTheDocument();
  expect(screen.getByText('Info: That game is no longer available.')).toBeInTheDocument();
  act(() => handlerFor('reconnectAvailable')({ roomCode: 'expired-room' }));
  expect(screen.getByRole('button', { name: 'Minimize' })).toHaveAttribute('aria-expanded', 'true');
  act(() => handlerFor('reconnectDismissed')({ roomCode: 'expired-room' }));

  await userEvent.click(screen.getByRole('button', { name: 'Single Player vs Computer' }));
  expect(socketInstance.emit).toHaveBeenLastCalledWith('requestGameStart', 'singleplayer');

  socketInstance.connected = true;
  const confirmation = {
    mode: 'singleplayer',
    roomCode: 'previous-room',
    activeElsewhere: true,
    inProgress: true,
  };
  act(() => handlerFor('gameStartConfirmationRequired')(confirmation));
  expect(screen.getByRole('dialog')).toHaveTextContent('Your game is still active in another tab.');
  expect(screen.getByRole('button', { name: 'Keep previous game' })).toHaveFocus();
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(socketInstance.emit).not.toHaveBeenCalledWith('abandonGameAndStart', expect.anything());
  act(() => handlerFor('gameStartConfirmationRequired')(confirmation));
  fireEvent.click(screen.getByRole('dialog'));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(socketInstance.emit).not.toHaveBeenCalledWith('abandonGameAndStart', expect.anything());
  act(() => handlerFor('gameStartConfirmationRequired')(confirmation));
  await userEvent.click(screen.getByRole('button', { name: 'Abandon & start single-player' }));
  expect(socketInstance.emit).toHaveBeenLastCalledWith('abandonGameAndStart', {
    mode: 'singleplayer',
    roomCode: 'previous-room',
  });
  act(() => handlerFor('startGameError')('The game could not be started.'));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Info: The game could not be started.' })).toBeInTheDocument();
});

test('resumes single-player ship placement after an unexpected disconnect', async () => {
  const socketInstance = {
    id: 'socket-id',
    recovered: false,
    connected: true,
    on: vi.fn().mockReturnThis(),
    emit: vi.fn(),
    off: vi.fn(),
    disconnect: vi.fn(),
  };
  createSocket.mockReturnValue(socketInstance);
  api.post.mockResolvedValue({
    data: {
      id: 'user-id',
      userName: 'Player',
      games: [],
      allGameStats: { wins: 0, losses: 0, winRate: 0 },
    },
  });
  const { container } = render(<App />);

  await screen.findByRole('heading', { name: 'Welcome back' });
  await userEvent.type(screen.getByLabelText('Email address'), 'player@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'secret');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => {
    expect(createSocket).toHaveBeenCalled();
  });

  const handlerFor = (event) => socketInstance.on.mock.calls
    .find(([registeredEvent]) => registeredEvent === event)[1];

  act(() => {
    handlerFor('singleplayer')();
    socketInstance.connected = false;
    handlerFor('disconnect')('transport close');
  });

  socketInstance.connected = true;
  act(() => {
    handlerFor('connect')();
  });
  expect(socketInstance.emit).toHaveBeenLastCalledWith('restoreLogin');

  act(() => {
    handlerFor('restoreLogin')(
      'user-id',
      'Player',
      [],
      { wins: 0, losses: 0, winRate: 0 },
      'Select Your Mode'
    );
    handlerFor('reconnectAvailable')({ roomCode: 'single-player-room' });
  });
  expect(screen.getByRole('region', { name: 'Your game is ready to resume' })).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Reconnect to game' }));
  expect(socketInstance.emit).toHaveBeenLastCalledWith('reconnectGame');

  act(() => {
    handlerFor('restoreWaitingRoom')({
      player: {
        id: 'user-id',
        userName: 'Player',
        board: Array(100).fill(0),
        shipLoc: {
          carrier: [0, 1, 2, 3, 4],
          battleship: [],
          cruiser: [],
          submarine: [],
          destroyer: [],
        },
        activeShip: 'battleship',
        isFlipped: false,
      },
      isSinglePlayer: true,
      messages: [],
      opponentConnected: false,
      opponentUserName: null,
    });
  });

  expect(screen.getByText('Info: Reconnected. Your ship placement was restored.')).toBeInTheDocument();
  expect(container.querySelectorAll('.player-board .carrier')).toHaveLength(5);
  expect(container.querySelector('.ship-option.carrier')).not.toBeInTheDocument();
  expect(container.querySelector('.ship-option.battleship')).toHaveClass('selected');
  expect(screen.getByRole('button', { name: 'Start Game' })).toBeInTheDocument();
  expect(socketInstance.emit).not.toHaveBeenCalledWith('home');
});

test.each([
  [true, 'Opponent', 'Reconnected. Your game room with Opponent was restored.'],
  [false, 'Opponent', 'Reconnected. Your game room was restored. Opponent is temporarily disconnected.'],
  [false, null, 'Reconnected. Your game room was restored. Waiting for another player.'],
])('restores a multiplayer waiting room (opponent connected: %s, name: %s)', async (opponentConnected, opponentUserName, message) => {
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
  const socketInstance = createSocket.mock.results[0].value;
  const restoreWaitingRoom = socketInstance.on.mock.calls
    .find(([event]) => event === 'restoreWaitingRoom')[1];

  act(() => restoreWaitingRoom({
    player: {
      id: 'user-id',
      userName: 'Player',
      shipLoc: { destroyer: [0, 10], cruiser: [] },
      activeShip: 'cruiser',
      isFlipped: true,
    },
    isSinglePlayer: false,
    messages: [],
    opponentConnected,
    opponentUserName,
  }));
  expect(screen.getByText(`Info: ${message}`)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'BattleShip Two Player Mode' })).toBeInTheDocument();
  expect(screen.getByRole('gridcell', { name: 'Row 1, column 1, destroyer ship, select ship to reposition' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'cruiser, 3 cells' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Flip to Horizontal' })).toBeInTheDocument();
  expect(document.title).toBe('BattleShip - Player');
});

test.each([
  [true, 'Your game is complete. You won!'],
  [false, 'Your game is complete. You lost.'],
])('restores a completed game with its final result (won: %s)', async (won, resultMessage) => {
  const socketInstance = {
    id: 'socket-id',
    recovered: false,
    connected: true,
    on: vi.fn().mockReturnThis(),
    emit: vi.fn(),
    off: vi.fn(),
    disconnect: vi.fn(),
  };
  createSocket.mockReturnValue(socketInstance);
  api.post.mockResolvedValue({
    data: {
      id: 'user-id',
      userName: 'Player',
      games: [],
      allGameStats: { wins: 1, losses: 0, winRate: 100 },
    },
  });
  const { container } = render(<App />);

  await screen.findByRole('heading', { name: 'Welcome back' });
  await userEvent.type(screen.getByLabelText('Email address'), 'player@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'secret');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(createSocket).toHaveBeenCalled());

  const handlerFor = (event) => socketInstance.on.mock.calls
    .find(([registeredEvent]) => registeredEvent === event)[1];
  const playerBoard = Array(100).fill(0);
  playerBoard[0] = 2;
  playerBoard[1] = 4;
  playerBoard[5] = 3;
  const shipLoc = {
    carrier: [0, 1, 2, 3, 4],
    battleship: [],
    cruiser: [],
    submarine: [],
    destroyer: [],
  };
  act(() => {
    handlerFor('restoreFinishedGame')({
      player: {
        id: 'user-id',
        userName: 'Player',
        board: playerBoard,
        shipLoc,
        allHitLocations: [10, 20],
        numHits: 2,
        numMisses: 2,
      },
      isSinglePlayer: false,
      messages: [],
      opponentHits: 3,
      opponentMisses: 4,
      allMissLocations: [30],
      destroyedShips: { destroyer: [20, 21] },
      won,
      unhitShips: won ? null : { carrier: [10, 11, 12, 13, 14] },
      resultMessage,
    });
  });

  expect(screen.getByRole('heading', { name: `Info: Reconnected to the game. ${resultMessage}` })).toBeInTheDocument();
  expect(container.querySelectorAll('.player-board .carrier')).toHaveLength(5);
  expect(container.querySelectorAll('.opponent-board .carrier.loser'))
    .toHaveLength(won ? 0 : 5);
  const playerGrid = within(screen.getByRole('grid', { name: 'Your board' }));
  expect(playerGrid.getByRole('gridcell', { name: 'Row 1, column 1, carrier ship, hit' })).toBeInTheDocument();
  expect(playerGrid.getByRole('gridcell', { name: 'Row 1, column 2, carrier ship, hit' })).toBeInTheDocument();
  expect(playerGrid.getByRole('gridcell', { name: 'Row 1, column 6, empty, miss' })).toBeInTheDocument();
  const opponentGrid = within(screen.getByRole('grid', { name: 'Opponent board' }));
  const hitCell = opponentGrid.getByRole('gridcell', {
    name: won ? 'Row 2, column 1, hit' : 'Row 2, column 1, hit, carrier revealed',
  });
  expect(hitCell).toHaveClass('boom');
  expect(hitCell.classList.contains('carrier')).toBe(!won);
  expect(hitCell.classList.contains('loser')).toBe(!won);
  expect(opponentGrid.getByRole('gridcell', { name: 'Row 3, column 1, hit, destroyer sunk' })).toBeInTheDocument();
  expect(opponentGrid.getByRole('gridcell', { name: 'Row 4, column 1, miss' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Home' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Return to Home?');
  expect(screen.getByRole('dialog')).not.toHaveTextContent('Leave this match?');
});

test('restores board state and turn for an in-progress game', async () => {
  api.get.mockResolvedValue({
    data: {
      id: 'user-id',
      userName: 'Player',
      games: [],
      allGameStats: { wins: 0, losses: 0, winRate: 0 },
    },
  });
  const { container } = render(<App />);
  await waitFor(() => expect(createSocket).toHaveBeenCalled());
  const socketInstance = createSocket.mock.results[0].value;
  const restoreGame = socketInstance.on.mock.calls.find(([event]) => event === 'restoreGame')[1];
  const board = Array(100).fill(0);
  board[0] = 2;

  act(() => restoreGame({
    id: 'user-id',
    userName: 'Player',
    board,
    shipLoc: { carrier: [0, 1, 2, 3, 4] },
    allHitLocations: [20],
    numHits: 1,
    numMisses: 1,
  }, true, [
    { type: 'player', sender: 'Player', text: 'Before starting' },
    { type: 'system', text: 'Your ship locations are shown below.' },
    { type: 'system', text: 'Player reconnected' },
  ], 1, 0, [30], { destroyer: [20, 21] }, true));

  const receiveMessage = socketInstance.on.mock.calls.find(([event]) => event === 'message')[1];
  act(() => receiveMessage({ type: 'player', sender: 'Player', text: 'Next move' }));
  expect(Array.from(container.querySelectorAll('.chat-message-content'), (message) => message.textContent)).toEqual([
    'Before starting',
    'Your ship locations are shown below.',
    'Player reconnected',
    'Next move',
  ]);

  expect(screen.getByText("Info: Reconnected to the game. Check chat for messages — it's your turn to go.")).toBeInTheDocument();
  const playerGrid = within(screen.getByRole('grid', { name: 'Your board' }));
  expect(playerGrid.getByRole('gridcell', { name: 'Row 1, column 1, carrier ship, hit' })).toBeInTheDocument();
  const opponentGrid = within(screen.getByRole('grid', { name: 'Opponent board' }));
  expect(opponentGrid.getByRole('gridcell', { name: 'Row 3, column 1, hit, destroyer sunk' })).toBeInTheDocument();
  expect(opponentGrid.getByRole('gridcell', { name: 'Row 4, column 1, miss' })).toBeInTheDocument();
  expect(opponentGrid.getByRole('gridcell', { name: 'Row 5, column 1, not attacked, attack' })).toBeInTheDocument();
});

test('shows restored opponent status and offers a win claim only while they are disconnected', async () => {
  api.get.mockResolvedValue({
    data: {
      id: 'user-id', userName: 'Player', games: [],
      allGameStats: { wins: 0, losses: 0, winRate: 0 },
    },
  });
  render(<App />);
  await waitFor(() => expect(createSocket).toHaveBeenCalled());
  const socketInstance = createSocket.mock.results[0].value;
  const handlerFor = (event) => socketInstance.on.mock.calls
    .find(([registeredEvent]) => registeredEvent === event)[1];

  act(() => {
    handlerFor('restoreGame')({
      id: 'user-id', userName: 'Player', board: Array(100).fill(0),
      shipLoc: {}, allHitLocations: [], numHits: 0, numMisses: 0,
    }, false, [], 0, 0, [], {}, true);
    handlerFor('opponentStatus')({ status: 'temporary', userName: 'Opponent' });
  });
  expect(screen.getByLabelText('Player connection status')).toHaveTextContent('You: Connected');
  expect(screen.getByLabelText('Player connection status')).toHaveTextContent('Opponent (Opponent): Temporarily disconnected');
  await userEvent.click(screen.getByRole('button', { name: 'Home' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Returning Home now will record a win for you.');

  act(() => handlerFor('opponentStatus')({ status: 'connected', userName: 'Opponent' }));
  expect(screen.getByLabelText('Player connection status')).toHaveTextContent('Opponent (Opponent): Connected');
  expect(screen.getByRole('dialog')).toHaveTextContent('Leave this match?');
  act(() => handlerFor('opponentStatus')({ status: 'disconnected', userName: 'Opponent' }));
  expect(screen.getByLabelText('Player connection status')).toHaveTextContent('Opponent (Opponent): Disconnected');
  act(() => handlerFor('disconnect')('transport close'));
  expect(screen.getByLabelText('Player connection status')).toHaveTextContent('You: Reconnecting');
  expect(screen.getByLabelText('Player connection status')).toHaveTextContent('Opponent (Opponent): Unknown');
});

test('keeps the last online count visible during a transient disconnect', async () => {
  const socketInstance = {
    id: 'socket-id',
    recovered: false,
    on: vi.fn().mockReturnThis(),
    emit: vi.fn(),
    off: vi.fn(),
    disconnect: vi.fn(),
  };
  createSocket.mockReturnValue(socketInstance);
  api.post.mockResolvedValue({
    data: {
      id: 'user-id',
      userName: 'Player',
      games: [],
      allGameStats: { wins: 0, losses: 0, winRate: 0 },
    },
  });
  render(<App />);

  await screen.findByRole('heading', { name: 'Welcome back' });
  await userEvent.type(screen.getByLabelText('Email address'), 'player@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'secret');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => {
    expect(createSocket).toHaveBeenCalled();
  });

  const handlerFor = (event) => socketInstance.on.mock.calls
    .find(([registeredEvent]) => registeredEvent === event)[1];

  act(() => {
    handlerFor('userCountUpdate')(6);
  });
  act(() => {
    handlerFor('disconnect')('transport close');
  });

  expect(screen.getByText(/users online/)).toHaveTextContent('6 users online');
});

test('shows the authentication error returned by the login API', async () => {
  api.post.mockRejectedValue({
    response: { data: { message: 'Invalid email or password' } },
  });
  render(<App />);

  await screen.findByRole('heading', { name: 'Welcome back' });
  await userEvent.type(screen.getByLabelText('Email address'), 'player@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'wrong-password');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
  expect(createSocket).not.toHaveBeenCalled();
});

test('keeps the session after a logout error and signs out on retry', async () => {
  const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
  const socketInstance = {
    id: 'socket-id',
    on: vi.fn().mockReturnThis(),
    emit: vi.fn(),
    off: vi.fn(),
    disconnect: vi.fn(),
  };
  createSocket.mockReturnValue(socketInstance);
  api.get.mockResolvedValue({
    data: {
      id: 'user-id',
      userName: 'Player',
      games: [],
      allGameStats: { wins: 0, losses: 0, winRate: 0 },
    },
  });
  api.post
    .mockRejectedValueOnce({ response: { data: { message: 'Please try again' } } })
    .mockResolvedValueOnce({});
  render(<App />);

  const logoutButton = await screen.findByRole('button', { name: 'Logout' });
  await userEvent.click(logoutButton);
  await waitFor(() => expect(alertSpy).toHaveBeenCalledWith('Logout error: Please try again'));
  expect(screen.getByRole('button', { name: 'Logout' })).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
  expect(socketInstance.disconnect).not.toHaveBeenCalled();

  await userEvent.click(screen.getByRole('button', { name: 'Logout' }));
  expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
  expect(api.post).toHaveBeenCalledWith('/api/auth/logout', { socketId: 'socket-id' });
  expect(socketInstance.disconnect).toHaveBeenCalledTimes(1);
});

test('clears authentication errors and fields when switching form modes', async () => {
  api.post.mockRejectedValue({
    response: { data: { message: 'Invalid email or password' } },
  });
  render(<App />);

  await screen.findByRole('heading', { name: 'Welcome back' });
  await userEvent.type(screen.getByLabelText('Email address'), 'player@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'wrong-password');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');

  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Email address')).toHaveValue('');
  expect(screen.getByLabelText('Password')).toHaveValue('');
  await userEvent.type(screen.getByLabelText('Username'), 'Player');
  await userEvent.type(screen.getByLabelText('Email address'), 'new@example.com');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

  expect(screen.queryByLabelText('Username')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Email address')).toHaveValue('');
  expect(screen.getByLabelText('Password')).toHaveValue('');
});

test('registers a player with trimmed profile fields and connects after success', async () => {
  api.post.mockResolvedValue({
    data: {
      id: 'new-user-id',
      userName: 'Player One',
      games: [],
      allGameStats: { wins: 0, losses: 0, winRate: 0 },
    },
  });
  render(<App />);

  await screen.findByRole('heading', { name: 'Welcome back' });
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await userEvent.type(screen.getByLabelText('Username'), ' Player One ');
  await userEvent.type(screen.getByLabelText('Email address'), 'player@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'secret');
  await userEvent.click(screen.getAllByRole('button', { name: 'Create account' })[0]);

  await waitFor(() => {
    expect(api.post).toHaveBeenCalledWith('/api/auth/register', {
      userName: 'Player One',
      email: 'player@example.com',
      password: 'secret',
    });
  });
  expect(createSocket).toHaveBeenCalled();
});

test('handles an opponent quit and returns home with updated game statistics', async () => {
  const socketInstance = {
    on: vi.fn().mockReturnThis(),
    emit: vi.fn(),
    off: vi.fn(),
    disconnect: vi.fn(),
  };
  createSocket.mockReturnValue(socketInstance);
  api.post.mockResolvedValue({
    data: {
      id: 'user-id',
      userName: 'Player',
      games: [],
      allGameStats: { wins: 0, losses: 0, winRate: 0 },
    },
  });
  const { container } = render(<App />);

  await screen.findByRole('heading', { name: 'Welcome back' });
  await userEvent.type(screen.getByLabelText('Email address'), 'player@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'secret');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => {
    expect(createSocket).toHaveBeenCalled();
  });

  const handlerFor = (event) => socketInstance.on.mock.calls
    .find(([registeredEvent]) => registeredEvent === event)[1];

  act(() => {
    handlerFor('multiplayer')();
    handlerFor('start')();
    handlerFor('hit')(12, 1);
    handlerFor('oquit')(
      'Your opponent has quit, you have won!',
      [],
      { wins: 1, losses: 0, winRate: 100 },
      { carrier: [12, 13, 14], destroyer: [72, 73] }
    );
  });

  expect(container.querySelectorAll('.opponent-board .carrier.loser')).toHaveLength(3);
  expect(container.querySelectorAll('.opponent-board .destroyer.loser')).toHaveLength(2);
  expect(screen.getByRole('gridcell', { name: 'Row 2, column 3, hit, carrier revealed' }))
    .toHaveClass('carrier', 'loser', 'boom');
  expect(screen.getByText('Info: Your opponent has quit, you have won!')).toBeInTheDocument();

  act(() => handlerFor('home')([], { wins: 1, losses: 0, winRate: 100 }));
  expect(screen.queryByRole('grid', { name: 'Your board' })).not.toBeInTheDocument();
  const totalStats = within(screen.getByRole('heading', { name: 'Total Game Stats' }).parentElement);
  expect(totalStats.getByText('Wins: 1')).toBeInTheDocument();
  expect(totalStats.getByText('Losses: 0')).toBeInTheDocument();
});

test('offers a server-validated claim-win confirmation when the opponent disconnects', async () => {
  const socketInstance = {
    on: vi.fn().mockReturnThis(),
    emit: vi.fn(),
    off: vi.fn(),
    disconnect: vi.fn(),
  };
  createSocket.mockReturnValue(socketInstance);
  api.post.mockResolvedValue({
    data: {
      id: 'user-id',
      userName: 'Player',
      games: [],
      allGameStats: { wins: 0, losses: 0, winRate: 0 },
    },
  });
  render(<App />);

  await screen.findByRole('heading', { name: 'Welcome back' });
  await userEvent.type(screen.getByLabelText('Email address'), 'player@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'secret');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => {
    expect(createSocket).toHaveBeenCalled();
  });

  const handlerFor = (event) => socketInstance.on.mock.calls
    .find(([registeredEvent]) => registeredEvent === event)[1];

  act(() => {
    handlerFor('multiplayer')();
    handlerFor('start')();
    handlerFor('opponentDisconnected')();
  });

  await userEvent.click(screen.getByRole('button', { name: 'Home' }));
  expect(screen.getByRole('dialog')).toHaveTextContent(
    'Your opponent is disconnected. Returning Home now will record a win for you.'
  );
  expect(screen.getByRole('button', { name: 'Claim win & return Home' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Stay in game' }));
  expect(socketInstance.emit).not.toHaveBeenCalledWith('claimWin');

  await userEvent.click(screen.getByRole('button', { name: 'Home' }));
  await userEvent.click(screen.getByRole('button', { name: 'Claim win & return Home' }));
  expect(socketInstance.emit).toHaveBeenLastCalledWith('claimWin');

  act(() => {
    handlerFor('claimWinUnavailable')('opponentConnected');
  });
  expect(screen.getByRole('dialog')).toHaveTextContent(
    'Leaving now will count as a loss. Your current board and progress will be discarded.'
  );
  expect(screen.getByRole('button', { name: 'Return Home' })).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Return Home' }));
  expect(socketInstance.emit).toHaveBeenLastCalledWith('home');
});
