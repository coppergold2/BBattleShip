/* The message styling and time elements are verified as rendered DOM structure. */
/* eslint-disable testing-library/no-container, testing-library/no-node-access */
import { fireEvent, render, screen } from '@testing-library/react';
import Chat from './Chat';

const messages = [
  { type: 'player', sender: 'Player', text: 'Ready to play?', sentAt: '2026-11-27T03:08:09.000Z' },
  { type: 'player', sender: 'admin', text: 'Good luck!', sentAt: '2026-11-27T03:09:10.000Z' },
  { type: 'system', text: 'Player Opponent reconnected', sentAt: '2026-11-27T03:10:11.000Z' },
];

test('labels player, opponent, and admin messages distinctly and shows 24-hour timestamps', () => {
  const { container } = render(
    <Chat
      messages={messages}
      input=""
      multiPlayer
      userName="Player"
      sendMessage={vi.fn()}
      handleInputChange={vi.fn()}
    />
  );

  expect(container.querySelector('.chat-message-player')).toHaveTextContent('Player (Player): Ready to play?');
  expect(container.querySelector('.chat-message-opponent')).toHaveTextContent('Player (admin): Good luck!');
  expect(container.querySelector('.chat-message-admin')).toHaveTextContent('System: Player Opponent reconnected');
  expect(container.querySelectorAll('time')).toHaveLength(3);
  expect(container.querySelector('time')).toHaveTextContent(/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/);
  expect(container.querySelector('time')).not.toHaveTextContent(/AM|PM/i);
});

test('distinguishes combat updates from typed messages, including identical text', () => {
  render(
    <Chat
      messages={[
        { type: 'player', sender: 'Player', text: 'hit at row 1 column 2.' },
        { type: 'player', sender: 'Player', category: 'combat', text: 'hit at row 1 column 2.' },
        { type: 'player', sender: 'Opponent', category: 'combat', text: 'missed at row 2 column 3.' },
        { type: 'player', sender: 'AI', category: 'combat', isComputer: true, text: 'sunk the destroyer ship.' },
        { type: 'system', text: 'Game started.' },
      ]}
      input=""
      multiPlayer
      userName="Player"
      sendMessage={vi.fn()}
      handleInputChange={vi.fn()}
    />
  );

  const [typed, hit] = screen.getAllByText('hit at row 1 column 2.');
  expect(typed.parentElement).toHaveClass('chat-message-player');
  expect(typed.parentElement).not.toHaveClass('chat-message-combat');
  expect(typed.parentElement).toHaveTextContent('Player (Player):');
  expect(hit.parentElement).toHaveClass('chat-message-player', 'chat-message-combat');
  expect(hit.parentElement).toHaveTextContent('Player (Player) - Move:');
  expect(screen.getByText('missed at row 2 column 3.').parentElement)
    .toHaveClass('chat-message-opponent', 'chat-message-combat');
  expect(screen.getByText('sunk the destroyer ship.').parentElement)
    .toHaveTextContent('Computer (AI) - Move:');
  expect(screen.getByText('Game started.').parentElement).not.toHaveClass('chat-message-combat');
});

test('distinguishes a human named AI from the computer in single-player moves', () => {
  render(
    <Chat
      messages={[
        { type: 'player', sender: 'AI', category: 'combat', isComputer: false, text: 'hit at row 1 column 1.' },
        { type: 'player', sender: 'AI', category: 'combat', isComputer: true, text: 'missed at row 2 column 2.' },
      ]}
      input=""
      multiPlayer={false}
      userName="AI"
      sendMessage={vi.fn()}
      handleInputChange={vi.fn()}
    />
  );

  const playerMove = screen.getByText('hit at row 1 column 1.').parentElement;
  const computerMove = screen.getByText('missed at row 2 column 2.').parentElement;
  expect(playerMove).toHaveTextContent('Player (AI) - Move:');
  expect(playerMove).toHaveClass('chat-message-player');
  expect(computerMove).toHaveTextContent('Computer (AI) - Move:');
  expect(computerMove).toHaveClass('chat-message-opponent');
});

test('sends a message on Enter and from the Send button', () => {
  const sendMessage = vi.fn();
  const handleInputChange = vi.fn();
  render(
    <Chat
      messages={[]}
      input="Hello"
      multiPlayer
      userName="Player"
      sendMessage={sendMessage}
      handleInputChange={handleInputChange}
    />
  );

  fireEvent.change(screen.getByPlaceholderText('Type here'), { target: { value: 'Hello there' } });
  fireEvent.keyDown(screen.getByPlaceholderText('Type here'), { key: 'Enter' });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));

  expect(handleInputChange).toHaveBeenCalledWith('Hello there');
  expect(sendMessage).toHaveBeenCalledTimes(2);
  expect(sendMessage).toHaveBeenNthCalledWith(1, 'message');
});

test('hides the message composer outside multiplayer games', () => {
  render(
    <Chat
      messages={[]}
      input=""
      multiPlayer={false}
      userName="Player"
      sendMessage={vi.fn()}
      handleInputChange={vi.fn()}
    />
  );

  expect(screen.queryByPlaceholderText('Type here')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument();
});

test('limits the composer to the server message length', () => {
  render(<Chat messages={[]} input="" multiPlayer userName="Player" sendMessage={vi.fn()} handleInputChange={vi.fn()} />);
  expect(screen.getByPlaceholderText('Type here')).toHaveAttribute('maxLength', '1000');
});
