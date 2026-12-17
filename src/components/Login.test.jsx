import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'fs';
import path from 'path';
import Login from './Login';

const baseProps = {
  handleFormChange: vi.fn(),
  handleLogin: vi.fn(),
  handleRegister: vi.fn(),
  handleNewUserClick: vi.fn(),
  handleBackClick: vi.fn(),
  form: { username: ' Fleet Captain ', email: ' captain@example.com ', password: 'secret' },
  register: false,
  authError: '',
};

beforeEach(() => {
  vi.clearAllMocks();
});

test('shows the same game introduction as the initial HTML', () => {
  const html = readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
  const page = new DOMParser().parseFromString(html, 'text/html');
  // Compare the unrendered HTML with the visible React content.
  // eslint-disable-next-line testing-library/no-node-access
  const introduction = page.querySelectorAll('#root main > p:not(:has(a))');

  render(<Login {...baseProps} />);

  expect(introduction).toHaveLength(2);
  for (const paragraph of introduction) {
    expect(screen.getByText(paragraph.textContent)).toBeVisible();
  }
  expect(screen.getByRole('heading', { name: 'How to play' })).toBeVisible();
});

test('submits trimmed login email and the entered password', () => {
  render(<Login {...baseProps} />);

  // Submit directly so whitespace normalization is tested independently of browser validation.
  // eslint-disable-next-line testing-library/no-node-access
  fireEvent.submit(screen.getByRole('button', { name: 'Sign in' }).closest('form'));

  expect(baseProps.handleLogin).toHaveBeenCalledWith('captain@example.com', 'secret');
  expect(baseProps.handleRegister).not.toHaveBeenCalled();
});

test('submits normalized registration fields and preserves the password', () => {
  render(<Login {...baseProps} register />);

  // eslint-disable-next-line testing-library/no-node-access
  fireEvent.submit(screen.getByRole('button', { name: 'Create account' }).closest('form'));

  expect(baseProps.handleRegister).toHaveBeenCalledWith(
    'Fleet Captain',
    'captain@example.com',
    'secret'
  );
  expect(baseProps.handleLogin).not.toHaveBeenCalled();
});

test('does not submit when required account fields are blank after trimming', () => {
  render(
    <Login
      {...baseProps}
      register
      form={{ username: '  ', email: '  ', password: 'secret' }}
    />
  );

  // eslint-disable-next-line testing-library/no-node-access
  fireEvent.submit(screen.getByRole('button', { name: 'Create account' }).closest('form'));

  expect(baseProps.handleRegister).not.toHaveBeenCalled();
});

test('announces authentication errors accessibly', () => {
  render(<Login {...baseProps} authError="Invalid email or password" />);

  expect(screen.getByRole('alert')).toHaveTextContent('Invalid email or password');
});
