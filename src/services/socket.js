import { io } from 'socket.io-client';
import { SOCKET_URL } from '../config';

export const createSocket = () => io(SOCKET_URL, {
  withCredentials: true,
});
