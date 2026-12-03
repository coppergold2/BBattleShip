const env = import.meta.env;

// VITE_* names win; the CRA-era REACT_APP_* names stay supported (see envPrefix in vite.config.mjs).
export const API_URL = env.VITE_API_URL || env.REACT_APP_API_URL || '';

// An undefined URL makes socket.io-client connect to the page's own origin.
export const SOCKET_URL = env.VITE_SOCKET_URL || env.REACT_APP_SOCKET_URL || API_URL || undefined;

export const IS_DEV = env.DEV;

// BASE_URL ends with "/" by default; strip it so joining with a rooted path never yields "//".
export const publicUrl = (path) => `${env.BASE_URL.replace(/\/$/, '')}/${path.replace(/^\//, '')}`;
