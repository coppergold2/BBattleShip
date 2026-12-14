import { io } from 'socket.io-client';

const socketUrl = import.meta.env.VITE_SOCKET_URL || import.meta.env.REACT_APP_SOCKET_URL
  || import.meta.env.VITE_API_URL || import.meta.env.REACT_APP_API_URL;

export const createSocket = () => io(socketUrl, {
  withCredentials: true,
});
