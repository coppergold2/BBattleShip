import axios from 'axios';
import { io } from 'socket.io-client';

vi.mock('axios', () => ({ default: { create: vi.fn(() => ({})) } }));
vi.mock('socket.io-client', () => ({ io: vi.fn() }));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv('VITE_API_URL', '');
  vi.stubEnv('VITE_SOCKET_URL', '');
  vi.stubEnv('REACT_APP_API_URL', '');
  vi.stubEnv('REACT_APP_SOCKET_URL', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

test('uses same-origin requests when no frontend URLs are configured', async () => {
  await import('./api');
  const { createSocket } = await import('./socket');
  createSocket();

  expect(axios.create).toHaveBeenCalledWith({ baseURL: '', withCredentials: true });
  expect(io).toHaveBeenCalledWith('', { withCredentials: true });
});

test('preserves legacy frontend URLs and allows Vite socket configuration', async () => {
  vi.stubEnv('REACT_APP_API_URL', 'https://legacy.example');
  vi.stubEnv('VITE_SOCKET_URL', 'https://socket.example');
  await import('./api');
  const { createSocket } = await import('./socket');
  createSocket();

  expect(axios.create).toHaveBeenCalledWith({ baseURL: 'https://legacy.example', withCredentials: true });
  expect(io).toHaveBeenCalledWith('https://socket.example', { withCredentials: true });
});

test('prefers Vite API URL while preserving an explicit legacy socket URL', async () => {
  vi.stubEnv('VITE_API_URL', 'https://api.example');
  vi.stubEnv('REACT_APP_API_URL', 'https://legacy-api.example');
  vi.stubEnv('REACT_APP_SOCKET_URL', 'https://legacy-socket.example');
  await import('./api');
  const { createSocket } = await import('./socket');
  createSocket();

  expect(axios.create).toHaveBeenCalledWith({ baseURL: 'https://api.example', withCredentials: true });
  expect(io).toHaveBeenCalledWith('https://legacy-socket.example', { withCredentials: true });
});
