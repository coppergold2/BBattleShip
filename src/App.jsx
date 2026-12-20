import React, { useState, useEffect, useRef } from 'react';
import './App.css'
import Game from './components/Game'
import Home from './components/Home'
import HomeConfirmationDialog from './components/HomeConfirmationDialog'
import Login from './components/Login'
import { useAuthForm } from './components/useAuthForm';
import ReconnectBanner from './components/ReconnectBanner'
import { getShipPlacementPreview } from './game/shipPlacementPreview';
import { createEmptyPlayerBoard, createEmptyOpponentBoard } from './game/emptyBoards';
import { registerPlacementHandlers } from './game/registerPlacementHandlers';
import { registerCombatHandlers } from './game/registerCombatHandlers';
import { registerRestoreHandlers } from './game/registerRestoreHandlers';
import { registerReconnectHandlers } from './game/registerReconnectHandlers';
import { registerGameLifecycleHandlers } from './game/registerGameLifecycleHandlers';
import { registerGameExitHandlers } from './game/registerGameExitHandlers';
import { registerAccountSessionHandlers } from './game/registerAccountSessionHandlers';
import { registerGameConfirmationHandlers } from './game/registerGameConfirmationHandlers';
import { registerNotificationHandlers } from './game/registerNotificationHandlers';
import { registerSocketConnectionHandlers } from './game/registerSocketConnectionHandlers';
import { useReconnectTestControls } from './game/useReconnectTestControls';
import api from './services/api';
import { createAuthActions } from './services/authActions';
import { createSocket } from './services/socket';
import packageJson from '../package.json';

const App = () => {
  const socket = useRef();
  const heartbeatInterval = useRef(null);
  const serverRequestedSocketDisconnect = useRef(false);
  const reconnectRoomCode = useRef(null);
  const [isLoading, setIsLoading] = useState(false);
  const [singlePlayer, setSinglePlayer] = useState(false);
  const [multiPlayer, setMultiPlayer] = useState(false);
  const [numOnline, setNumOnline] = useState(0);
  const [info, setInfo] = useState("Select Your Mode");
  const [turn, setTurn] = useState(null);
  const [start, setStart] = useState(false);
  const [obCellClass, setObCellClass] = useState(createEmptyOpponentBoard);
  const [pbCellClass, setPbCellClass] = useState(createEmptyPlayerBoard);

  //const [multiPlayerGameFull, setGameFull] = useState(false);
  const [chatEnable, setChatEnable] = useState(true);
  const [placedShips, setPlacedShips] = useState([]);
  const [activeShip, setActiveShip] = useState(null); //ship when being dragged
  const [isFlipped, setIsFlipped] = useState(false);
  const [shipLocHover, setShipLocHover] = useState(null);
  const [shipPlacementValid, setShipPlacementValid] = useState(null);
  const [shipPlacementError, setShipPlacementError] = useState('');
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [hoveredCell, setHoveredCell] = useState(null);
  const [stats, setStats] = useState({
    numHits: 0,
    numMisses: 0,
    onumHits: 0,
    onumMisses: 0,
  });
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState('disconnected');
  const [reconnectAvailable, setReconnectAvailable] = useState(false);
  const [reconnectInAnotherTab, setReconnectInAnotherTab] = useState(false);
  const [reconnectMinimized, setReconnectMinimized] = useState(false);
  const [reconnectFinished, setReconnectFinished] = useState(false);
  const [pendingGameStart, setPendingGameStart] = useState(null);
  const isLoadingRef = useRef(isLoading);
  const [gameFinished, setGameFinished] = useState(false);
  const [homeConfirmation, setHomeConfirmation] = useState(null);
  const [opponentDisconnected, setOpponentDisconnected] = useState(false);
  const [opponentStatus, setOpponentStatus] = useState({ status: 'waiting', userName: null });
  useReconnectTestControls(socket);
  useEffect(() => {
    isLoadingRef.current = isLoading
  }, [isLoading])
  const [homeStats, setHomeStats] = useState({ id: "", userName: "", lastTenGames: [], allGameStats: { wins: 0, losses: 0, winRate: 0 } });
  const {
    register,
    authError,
    setAuthError,
    form,
    resetForm,
    handleNewUserClick,
    handleBackClick,
    handleFormChange,
  } = useAuthForm();
  const revealUnhitOpponentShips = (unhitShips) => {
    if (!unhitShips) return;

    setObCellClass((oldClass) => {
      const newCellClass = oldClass.map((cell) => ({ ...cell }));
      for (const [shipName, locations] of Object.entries(unhitShips)) {
        locations.forEach((location) => {
          newCellClass[location].unHitShip = shipName;
        });
      }
      return newCellClass;
    });
  };

  const reset = (preserveReconnect = false) => { // Not in here: isLoading, numOnline, isLoggedIn, homeStats, form
    setSinglePlayer(false);
    setMultiPlayer(false);
    setInfo("Select Your Mode");
    setTurn(null);
    setStart(false);
    setGameFinished(false);
    setObCellClass(createEmptyOpponentBoard());
    setPbCellClass(createEmptyPlayerBoard());
    //setGameFull(false);
    setPlacedShips([]);
    setActiveShip(null);
    setIsFlipped(false);
    setShipLocHover(null);
    setShipPlacementValid(null);
    setShipPlacementError('');
    setMessages([]);
    setInput('');
    setHoveredCell(null);
    setStats({
      numHits: 0,
      numMisses: 0,
      onumHits: 0,
      onumMisses: 0,
    });
    setChatEnable(true);
    setHomeConfirmation(null);
    setOpponentDisconnected(false);
    setOpponentStatus({ status: 'waiting', userName: null });
    if (!preserveReconnect) {
      setReconnectAvailable(false);
      setReconnectInAnotherTab(false);
      setReconnectMinimized(false);
      setReconnectFinished(false);
      reconnectRoomCode.current = null;
    }
    setPendingGameStart(null);
  }

  // Call this after login:
  const connectSocket = () => {
    clearInterval(heartbeatInterval.current);
    heartbeatInterval.current = null;
    setConnectionStatus('connecting');
    if (socket.current) {
      socket.current.off();
      socket.current.disconnect();
      socket.current = null;
    }
    socket.current = createSocket();
    registerSocketConnectionHandlers(socket.current, socket, {
      heartbeatInterval,
      serverRequestedSocketDisconnect,
      setConnectionStatus,
      setReconnectAvailable,
      setReconnectInAnotherTab,
      setReconnectFinished,
      setIsLoading,
      setIsLoggedIn,
      setHomeStats,
      setInfo,
      reset,
      logoutTasks,
    });

    registerReconnectHandlers(socket.current, {
      reconnectRoomCode,
      setConnectionStatus,
      setReconnectAvailable,
      setReconnectInAnotherTab,
      setReconnectFinished,
      setReconnectMinimized,
      setInfo,
    });

    registerGameConfirmationHandlers(socket.current, {
      setHomeConfirmation,
      setPendingGameStart,
      setOpponentDisconnected,
      setOpponentStatus,
      setIsLoading,
      setInfo,
    });

    registerAccountSessionHandlers(socket.current, {
      reset,
      setIsLoggedIn,
      setConnectionStatus,
      setHomeStats,
      setInfo,
      setIsLoading,
      logoutTasks,
    });
    registerRestoreHandlers(socket.current, {
      reset,
      setIsLoggedIn,
      setConnectionStatus,
      setHomeStats,
      setSinglePlayer,
      setMultiPlayer,
      setPbCellClass,
      setObCellClass,
      setPlacedShips,
      setStart,
      setMessages,
      setStats,
      setGameFinished,
      setInfo,
      setTurn,
      setIsLoading,
      setActiveShip,
      setIsFlipped,
    });

    registerGameExitHandlers(socket.current, {
      setInfo,
      revealUnhitOpponentShips,
      setGameFinished,
      setTurn,
      setHomeStats,
      reset,
      setIsLoading,
    });
    socket.current.on("message", (newMessage) => {
      setMessages(prevMessages => [...prevMessages, newMessage]);
    });
    registerPlacementHandlers(socket.current, {
      setPbCellClass,
      setPlacedShips,
      setInfo,
      setIsFlipped,
      setActiveShip,
      setShipLocHover,
      setShipPlacementValid,
      setShipPlacementError,
    });
    // socket.current.on("full", (msg) => {
    //   setGameFull(true)
    //   setInfo(msg)
    // })
    registerGameLifecycleHandlers(socket.current, {
      setHomeConfirmation,
      setPendingGameStart,
      setSinglePlayer,
      setMultiPlayer,
      setInfo,
      setObCellClass,
      setStart,
      setPbCellClass,
      setStats,
      setMessages,
      setInput,
      setActiveShip,
      setShipLocHover,
      setShipPlacementValid,
      setShipPlacementError,
      setTurn,
      setGameFinished,
    });
    registerCombatHandlers(socket.current, {
      setObCellClass,
      setPbCellClass,
      setStats,
      setInfo,
      setTurn,
      setGameFinished,
      setHomeStats,
      revealUnhitOpponentShips,
    });
    registerNotificationHandlers(socket.current, {
      setInfo,
      setIsLoading,
      setNumOnline,
    });
  };
  useEffect(() => {
    return () => {
      clearInterval(heartbeatInterval.current);
      heartbeatInterval.current = null;
      if (socket.current) {
        socket.current.disconnect();
        socket.current = null;
      }
    };
  }, []);


  const handleSinglePlayerClick = () => {
    socket.current.emit("requestGameStart", "singleplayer")
    // setSinglePlayer(true);
    // setInfo("Please Place your ships")
    // setPbCellClass(
    //   Array.from({ length: 100 }, () => (
    //     {
    //       shipName: null,
    //       ohit: false,
    //       omiss: false
    //     })))
  }
  const handleMultiPlayerClick = () => {
    socket.current.emit("requestGameStart", "multiplayer")
  }
  const confirmAbandonAndStart = () => {
    if (!pendingGameStart || !socket.current?.connected) {
      setHomeConfirmation(null);
      setPendingGameStart(null);
      setInfo("Reconnect to the server before starting a new game.");
      return;
    }

    socket.current.emit("abandonGameAndStart", {
      mode: pendingGameStart.mode,
      roomCode: pendingGameStart.roomCode
    });
    setReconnectAvailable(false);
    setReconnectInAnotherTab(false);
    setReconnectFinished(false);
    setHomeConfirmation(null);
    setInfo("Closing the previous game and starting a new one...");
  };
  const handleReconnectGame = () => {
    if (!socket.current?.connected) return;
    setReconnectAvailable(false);
    setConnectionStatus('reconnecting');
    setInfo("Reconnecting to your game...");
    socket.current.emit("reconnectGame");
  }

  const handleStartClick = () => {
    socket.current.emit("start")
  }
  const handleHomeClick = () => {
    const isInGameMode = singlePlayer || multiPlayer;

    if (isInGameMode) {
      setHomeConfirmation(
        start && !gameFinished
          ? multiPlayer && opponentDisconnected
            ? 'claimWin'
            : 'active'
          : 'session'
      );
      return;
    }

    setIsLoading(true);
    socket.current.emit("home");
  };
  const confirmHomeReturn = () => {
    setHomeConfirmation(null);
    setIsLoading(true);
    socket.current.emit("home");
  };
  const confirmClaimWin = () => {
    setHomeConfirmation(null);
    setIsLoading(true);
    socket.current.emit("claimWin");
  };
  const confirmSinglePlayerRestart = () => {
    setHomeConfirmation(null);
    socket.current.emit("restartSinglePlayer");
  };
  const handleRestartClick = () => {
    setHomeConfirmation(gameFinished ? 'replay' : 'restart');
  };
  const handleRandomPlacement = () => {
    socket.current.emit("random")
    setActiveShip(null);
  }
  const handleShipPlacement = (cell) => {
    setShipPlacementError('');
    socket.current.emit("shipPlacement", cell)
  }
  const handleShipReplacement = (shipName, index) => {
    socket.current.emit("shipReplacement", shipName, index)
  }

  const handleShipHover = (location) => {
    setShipPlacementError('');
    const preview = getShipPlacementPreview({
      location,
      shipName: activeShip,
      isFlipped,
      playerBoard: pbCellClass,
    });
    setShipPlacementValid(preview.isValid);
    setShipLocHover(preview.cells);
  }
  const handleFlipBoat = () => {
    socket.current.emit("flip")
  };
  const handleRightClick = (e) => {
    e.preventDefault();
    if (activeShip) {
      handleFlipBoat();
    }
  };

  useEffect(() => {
    if (shipLocHover != null) {
      const shipLocs = Array.from(shipLocHover).map(Number);
      const firstShipCell = Math.min(...shipLocs);
      handleShipHover(firstShipCell)
    }
    // Recalculate the current preview only when orientation or placed ships change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFlipped, placedShips])

  useEffect(() => {
    if (activeShip) {
      document.addEventListener('contextmenu', handleRightClick);
    }
    return () => {
      document.removeEventListener('contextmenu', handleRightClick);
    };
  })

  // useEffect(() => {
  //   document.title = isLoggedIn
  //     ? `BattleShip - ${homeStats.userName}`
  //     : "BattleShip";
  // }, [isLoggedIn]);

  useEffect(() => {
    setIsLoading(true);

    api.get('/api/auth/session')
      .then(res => {
        setIsLoggedIn(true);
        setHomeStats(prevHomeStats => ({
          ...prevHomeStats,
          id: res.data.id,
          userName: res.data.userName,
          isGuest: Boolean(res.data.isGuest),
          lastTenGames: res.data.games,
          allGameStats: res.data.allGameStats
        }));
        document.title = `BattleShip - ${res.data.userName}`;
        connectSocket(); // ⬅️ No token needed anymore
      })
      .catch(error => {
        if (error?.response?.status !== 401) {
          console.error('Failed to restore session:', error?.message || 'Unknown error');
        }
      })
      .finally(() => {
        setIsLoading(false);
      });
    // Restore the session once on mount; reconnect handlers are registered by connectSocket.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCellClick = (id) => {
    socket.current.emit("attack", id);
  }

  const handleShipOptionClick = (shipName) => {
    socket.current.emit("selectShip", shipName);
  }
  const handleShipHoverOut = () => {
    setShipLocHover(null);
    setShipPlacementValid(null);
    setShipPlacementError('');
  }

  // const sendMessage = (type) => {
  //   if (input.trim()) {
  //     const message = input.trim();
  //     socket.current.emit(type, message);
  //     setInput('');
  //     if (type == "new") {
  //       setRegister(false);
  //     }
  //     if (type == "login") {

  //     }
  //   }
  // }

  const sendMessage = (type) => {
    if (input.trim()) {
      if (!(type === 'message' && chatEnable === false)) {
        const message = input.trim();
        socket.current.emit(type, message);
        setInput('');
      }
    }
  }

  // const sendForm = (type) => {
  //   if (type == "login") {
  //     if (form.email.trim() && form.password.trim()){
  //     socket.current("login", form)
  //     }

  //   }

  // }

  const handleInputChange = (msg) => {
    setInput(msg);
  }

  const handleCellHover = (index) => {
    setHoveredCell(index);
  }
  const handleCellHoverOut = () => {
    setHoveredCell(null);
  }
  const logoutTasks = () => {
    setConnectionStatus('disconnected');
    // 1. Clear heartbeat interval (if you're storing it somewhere)
    clearInterval(heartbeatInterval.current);
    heartbeatInterval.current = null;

    // 2. Disconnect socket if exists
    if (socket.current) {
      socket.current.disconnect();
      socket.current = null;
    }

    // 3. Clear token and state
    reset();
    setIsLoggedIn(false);
    setNumOnline(0);
    setHomeStats({ id: "", userName: "", lastTenGames: [], allGameStats: { wins: 0, losses: 0, winRate: 0 } });

    document.title = "BattleShip";
  }
  const { handleLogout, handleLogin, handleRegister, handleGuest } = createAuthActions({
    socket,
    setIsLoading,
    setAuthError,
    setIsLoggedIn,
    setHomeStats,
    resetForm,
    handleBackClick,
    connectSocket,
    logoutTasks,
  });

  const isReconnecting = connectionStatus === 'reconnecting';

  return (
    <>
      {(isLoading || isReconnecting) && (
        <div className="loading-overlay" role="status" aria-live="polite">
          <div className="loading-content">
            <img
              src={`${import.meta.env.BASE_URL}spinner.svg`}
              alt={isReconnecting ? "" : "Loading..."}
              className="spinner"
            />
            {isReconnecting && (
              <p className="loading-message">Connection lost. Reconnecting...</p>
            )}
          </div>
        </div>
      )}
      <HomeConfirmationDialog
        homeConfirmation={homeConfirmation}
        isGuest={homeStats.isGuest}
        setHomeConfirmation={setHomeConfirmation}
        pendingGameStart={pendingGameStart}
        setPendingGameStart={setPendingGameStart}
        confirmAbandonAndStart={confirmAbandonAndStart}
        confirmSinglePlayerRestart={confirmSinglePlayerRestart}
        confirmClaimWin={confirmClaimWin}
        confirmHomeReturn={confirmHomeReturn}
      />
      <div className="top-most-container">
        <h1 className={`title${!isLoggedIn ? '-login' : ''}`} >
          {!isLoggedIn
            ? "Play Battleship Online"
            : `BattleShip ${singlePlayer
              ? "Single Player vs Computer"
            : multiPlayer
              ? "Two Player Mode"
              : ""
            }`}
        </h1>
        {(singlePlayer || multiPlayer) ?
          (<button className="home-button" onClick={handleHomeClick}>
            Home
          </button>) : (isLoggedIn && !singlePlayer && !multiPlayer) ?
            (<button className={`home-button${homeStats.isGuest ? ' guest-session-button' : ''}`} onClick={handleLogout}>
              {homeStats.isGuest ? 'End guest session' : 'Logout'}
            </button>) : null}
      </div>
      {isLoggedIn && reconnectAvailable && (
        <ReconnectBanner
          reconnectMinimized={reconnectMinimized}
          reconnectFinished={reconnectFinished}
          reconnectInAnotherTab={reconnectInAnotherTab}
          connectionStatus={connectionStatus}
          onReconnect={handleReconnectGame}
          onToggle={() => setReconnectMinimized((minimized) => !minimized)}
        />
      )}
      {isLoggedIn ? (
        <>
          <h2 className="info-container" aria-live="polite" aria-atomic="true">Info: {info}</h2>
          {multiPlayer && (
            <section className="connection-indicators" aria-label="Player connection status" aria-live="polite">
              <span>You: {connectionStatus === 'connected' ? 'Connected' : connectionStatus === 'disconnected' ? 'Disconnected' : 'Reconnecting'}</span>
              <span>
                {opponentStatus.userName ? `Opponent (${opponentStatus.userName})` : 'Opponent'}: {
                  connectionStatus !== 'connected' ? 'Unknown' :
                    opponentStatus.status === 'connected' ? 'Connected' :
                      opponentStatus.status === 'temporary' ? 'Temporarily disconnected' :
                        opponentStatus.status === 'disconnected' ? 'Disconnected' : 'Waiting for player'
                }
              </span>
            </section>
          )}
          {(!singlePlayer && !multiPlayer) ?
            <Home handleLogout={handleLogout} handleSinglePlayerClick={handleSinglePlayerClick} handleMultiPlayerClick={handleMultiPlayerClick} homeStats={homeStats} /> :
            (singlePlayer && !multiPlayer) || (!singlePlayer && multiPlayer) ?
              <Game
                userName={homeStats.userName}
                multiPlayer={multiPlayer}
                start={start}
                gameFinished={gameFinished}
                turn={turn}
                pbCellClass={pbCellClass}
                obCellClass={obCellClass}
                placedShips={placedShips}
                activeShip={activeShip}
                shipLocHover={shipLocHover}
                shipPlacementValid={shipPlacementValid}
                shipPlacementError={shipPlacementError}
                messages={messages}
                input={input}
                isFlipped={isFlipped}
                hoveredCell={hoveredCell}
                stats={stats}
                handleRandomPlacement={handleRandomPlacement}
                handleShipOptionClick={handleShipOptionClick}
                handleCellClick={handleCellClick}
                handleShipPlacement={handleShipPlacement}
                handleShipReplacement={handleShipReplacement}
                handleShipHoverOut={handleShipHoverOut}
                handleShipHover={handleShipHover}
                handleFlipBoat={handleFlipBoat}
                sendMessage={sendMessage}
                handleInputChange={handleInputChange}
                handleCellHover={handleCellHover}
                handleCellHoverOut={handleCellHoverOut}
                handleHomeClick={handleHomeClick}
                handleStartClick={handleStartClick}
                handleRestartClick={handleRestartClick}
              /> :
              <p className='full'>Sorry, the game room is currently full. Please try again later.</p>
          }
        </>
      ) :
        (<Login
          handleFormChange={handleFormChange}
          // sendMessage={sendMessage}
          handleLogin={handleLogin}
          handleRegister={handleRegister}
          handleGuest={handleGuest}
          handleNewUserClick={handleNewUserClick}
          handleBackClick={handleBackClick}
          form={form}
          register={register}
          authError={authError}
        />)
      } {isLoggedIn ? (
        <div className="user-count">
          👥 <span>{numOnline}</span> users online
        </div>
      ) : null}
      <hr style={{ marginTop: "5rem", borderColor: "#ccc" }} />
      <footer className="footer">
        MIT Licensed · <a href="https://github.com/coppergold2/BBattleShip" style={{ color: "#dfff00" }} target="_blank" rel="noopener noreferrer">View Source on GitHub</a> · <a className="footer-version-link" href={`${import.meta.env.BASE_URL}release-notes.html`} target="_blank" rel="noopener noreferrer" aria-label={`Version ${packageJson.version} release notes (opens in a new tab)`}>Version {packageJson.version}</a>
      </footer>
    </>
  );
};

export default App;