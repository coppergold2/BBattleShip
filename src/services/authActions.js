import api from './api';

export const createAuthActions = ({
  socket,
  setIsLoading,
  setAuthError,
  setIsLoggedIn,
  setHomeStats,
  resetForm,
  handleBackClick,
  connectSocket,
  logoutTasks,
}) => {
  const handleLogout = () => {
    setIsLoading(true);

    api.post('/api/auth/logout', { socketId: socket.current?.id || null })
      .then(() => {
        logoutTasks();
      })
      .catch(error => {
        alert('Logout error: ' + (error.response ? error.response.data.message : error.message));
      })
      .finally(() => {
        setIsLoading(false);
      });
  };

  const handleLogin = (email, password) => {
    setIsLoading(true);
    setAuthError("");
    api.post('/api/auth/login', { email, password })
      .then(response => {
        setIsLoggedIn(true);
        setHomeStats((prevHomeStats) => ({
          ...prevHomeStats,
          id: response.data.id,
          userName: response.data.userName,
          isGuest: false,
          lastTenGames: response.data.games,
          allGameStats: response.data.allGameStats
        }));
        document.title = `BattleShip - ${response.data.userName}`;
        resetForm();
        connectSocket();
      })
      .catch(error => {
        if (error.response) {
          setAuthError(error.response.data.message || 'Login failed. Please try again.');
        } else if (error.request) {
          setAuthError('No response received from the server. Please try again.');
        } else {
          setAuthError(error.message || 'Login failed. Please try again.');
        }
      })
      .finally(() => {
        setIsLoading(false);
      });
  };

  const handleRegister = (username, email, password) => {
    setIsLoading(true);
    setAuthError("");

    api.post('/api/auth/register', { userName: username, email, password })
      .then(response => {
        setIsLoggedIn(true);
        setHomeStats(prev => ({
          ...prev,
          id: response.data.id,
          userName: response.data.userName,
          isGuest: false,
          lastTenGames: response.data.games,
          allGameStats: response.data.allGameStats,
        }));
        document.title = `BattleShip - ${response.data.userName}`;
        resetForm();
        handleBackClick();
        connectSocket();
      })
      .catch(error => {
        if (error.response) {
          setAuthError(error.response.data.message || 'Registration failed. Please try again.');
        } else if (error.request) {
          setAuthError('No response received from the server. Please try again.');
        } else {
          setAuthError(error.message || 'Registration failed. Please try again.');
        }
      })
      .finally(() => {
        setIsLoading(false);
      });
  };

  const handleGuest = () => {
    setIsLoading(true);
    setAuthError("");
    api.post('/api/auth/guest')
      .then(response => {
        setIsLoggedIn(true);
        setHomeStats({
          id: response.data.id,
          userName: response.data.userName,
          isGuest: true,
          lastTenGames: response.data.games,
          allGameStats: response.data.allGameStats,
        });
        document.title = `BattleShip - ${response.data.userName}`;
        connectSocket();
      })
      .catch(error => {
        setAuthError(error.response?.data?.message || 'Could not start a guest session. Please try again.');
      })
      .finally(() => setIsLoading(false));
  };

  return { handleLogout, handleLogin, handleRegister, handleGuest };
};
