import { useEffect } from 'react';

export const useReconnectTestControls = (socket) => {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'development') return;

    const disconnectForReconnectTest = () => {
      const currentSocket = socket.current;
      if (!currentSocket || !currentSocket.connected) {
        throw new Error('Reconnect test requires an active socket connection.');
      }

      currentSocket.io.reconnection(false);
      currentSocket.io.engine.close();
      console.info('Reconnect test: disconnected; automatic retries are paused.');
    };

    const reconnectForTest = () => {
      const currentSocket = socket.current;
      if (!currentSocket) {
        throw new Error('Reconnect test socket is not initialized.');
      }
      if (currentSocket.connected) {
        throw new Error('Reconnect test socket is already connected.');
      }

      currentSocket.io.reconnection(true);
      currentSocket.connect();
      console.info('Reconnect test: reconnecting; automatic retries are enabled.');
    };

    window.__battleShipReconnectTest = {
      disconnect: disconnectForReconnectTest,
      reconnect: reconnectForTest,
    };

    return () => {
      delete window.__battleShipReconnectTest;
    };
  }, [socket]);
};
