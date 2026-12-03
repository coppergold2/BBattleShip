import { useState, useEffect, useRef } from 'react';
import './App.css'
import Game from './components/Game'
import Home from './components/Home'
import Login from './components/Login'
import api from './services/api';
import { createSocket } from './services/socket';
import { IS_DEV, publicUrl } from './config';
import { isNil } from './utils/isNil';

const App = () => {
  const socket = useRef();
  const heartbeatInterval = useRef(null);
  const homeDialogRef = useRef(null);
  const cancelHomeRef = useRef(null);
  const serverRequestedSocketDisconnect = useRef(false);
  const reconnectRoomCode = useRef(null);
  const [isLoading, setIsLoading] = useState(false);
  const [singlePlayer, setSinglePlayer] = useState(false);
  const [multiPlayer, setMultiPlayer] = useState(false);
  const [numOnline, setNumOnline] = useState(0);
  const [info, setInfo] = useState("Select Your Mode");
  const [turn, setTurn] = useState(null);
  const [start, setStart] = useState(false);
  const [obCellClass, setObCellClass] = useState(
    Array.from({ length: 100 }, () => ({
      shipName: null,
      hit: false,
      miss: false,
      destroy: false
    }))
  );

  const [pbCellClass, setPbCellClass] = useState(
    Array.from({ length: 100 }, () => ({
      shipName: null,
      ohit: false,
      omiss: false
    }))
  );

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
  useEffect(() => {
    if (!IS_DEV) return;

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
  }, []);
  useEffect(() => {
    const dialog = homeDialogRef.current;
    if (homeConfirmation === null || dialog === null) return;

    dialog.showModal();
    cancelHomeRef.current?.focus();

    const handleDialogCancel = (event) => {
      event.preventDefault();
      setHomeConfirmation(null);
      if (homeConfirmation === 'abandonStart') {
        setPendingGameStart(null);
      }
    };

    dialog.addEventListener('cancel', handleDialogCancel);
    return () => {
      dialog.removeEventListener('cancel', handleDialogCancel);
      if (dialog.open) dialog.close();
    };
  }, [homeConfirmation]);

  useEffect(() => {
    isLoadingRef.current = isLoading
  }, [isLoading])
  const [homeStats, setHomeStats] = useState({ id: "", userName: "", lastTenGames: [], allGameStats: { wins: 0, losses: 0, winRate: 0 } });
  const [register, setRegister] = useState(false);
  const [authError, setAuthError] = useState("");
  const [form, setForm] = useState({
    username: "",
    email: "",
    password: ""
  })
  const resetForm = () => {
    setForm({
      username: "",
      email: "",
      password: ""
    });
    setAuthError("");
  };
  const ships = {
    'carrier': 5, //length of ship 
    'battleship': 4,
    'cruiser': 3,
    'submarine': 3,
    'destroyer': 2
  };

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
    setObCellClass(Array.from({ length: 100 }, () => (
      {
        shipName: null,
        hit: false,
        miss: false,
        destroy: false
      })));
    setPbCellClass(
      Array.from({ length: 100 }, () => (
        {
          shipName: null,
          ohit: false,
          omiss: false
        })))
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
    if (!preserveReconnect) {
      setReconnectAvailable(false);
      setReconnectInAnotherTab(false);
      setReconnectMinimized(false);
      setReconnectFinished(false);
      reconnectRoomCode.current = null;
    }
    setPendingGameStart(null);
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
    console.log("login false here 3")
    setHomeStats({ id: "", userName: "", lastTenGames: [], allGameStats: { wins: 0, losses: 0, winRate: 0 } });

    document.title = "BattleShip";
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
      console.log("disconnected previous socket in connect socket");
    }
    socket.current = createSocket();
    console.log("connectSocket function global scope is runned")
    socket.current.on("connect", () => {
      console.log("✅ Socket connected:", socket.current.id);
      console.log("🔁 Was session recovered?", socket.current.recovered);
      if (!socket.current.recovered) {
        socket.current.emit("restoreLogin");
      }

      clearInterval(heartbeatInterval.current);
      heartbeatInterval.current = setInterval(() => {
        if (socket.current?.connected) {
          socket.current.emit("heartbeat");
        }
      }, 30000);

    });

    socket.current.on("connect_error", (err) => {
      if (err.message === "Authentication error: No cookies" ||
        err.message === "Authentication error: Token cookie missing" ||
        err.message === "Authentication error: Invalid token") {
        setConnectionStatus('disconnected');
        alert(err.message + ". Please login again");
        logoutTasks();
        setIsLoading(false);
      } else {
        setConnectionStatus('reconnecting');
      }
    });

    socket.current.on('disconnect', (reason, details) => { // might need to prepare for reconnection
      console.log('Disconnected in client side because:', reason, "and the socketId is", socket.current.id);
      console.log('Client Disconnect details', details)

      clearInterval(heartbeatInterval.current);
      heartbeatInterval.current = null;
      setReconnectAvailable(false);
      setReconnectInAnotherTab(false);
      setReconnectFinished(false);

      if (reason === "io client disconnect") {
        setConnectionStatus('disconnected');
        return;
      }

      if (reason === "io server disconnect") {
        if (serverRequestedSocketDisconnect.current) {
          serverRequestedSocketDisconnect.current = false;
          setConnectionStatus('reconnecting');
          setIsLoading(false);
          setTimeout(() => socket.current?.connect(), 0);
          return;
        }
        setConnectionStatus('disconnected');
        setIsLoggedIn(false);
        document.title = "BattleShip";
        reset();
        setHomeStats({ id: "", userName: "", lastTenGames: [], allGameStats: { wins: 0, losses: 0, winRate: 0 } });
        setIsLoading(false);
        return;
      }

      setConnectionStatus('reconnecting');
      setIsLoading(false);
    });

    socket.current.on("gameTakenOver", () => {
      serverRequestedSocketDisconnect.current = true;
      reset();
      setInfo("This game was moved or abandoned in another tab. Reconnecting your account...");
    });

    socket.current.on("reconnectAvailable", (availability = {}) => {
      const activeElsewhere = Boolean(availability && availability.activeElsewhere);
      const roomCode = availability?.roomCode || null;
      if (roomCode && reconnectRoomCode.current !== roomCode) {
        setReconnectMinimized(false);
      }
      reconnectRoomCode.current = roomCode;
      setConnectionStatus('connected');
      setReconnectAvailable(true);
      setReconnectInAnotherTab(activeElsewhere);
      setReconnectFinished(Boolean(availability?.finished));
    });

    socket.current.on("reconnectClaimed", ({ roomCode, finished } = {}) => {
      if (roomCode) {
        if (reconnectRoomCode.current !== roomCode) {
          setReconnectMinimized(false);
        }
        reconnectRoomCode.current = roomCode;
      }
      setConnectionStatus('connected');
      setReconnectAvailable(true);
      setReconnectInAnotherTab(true);
      setReconnectFinished(Boolean(finished));
    });

    socket.current.on("reconnectUnavailable", (msg) => {
      reconnectRoomCode.current = null;
      setConnectionStatus('connected');
      setReconnectAvailable(false);
      setReconnectInAnotherTab(false);
      setReconnectFinished(false);
      setReconnectMinimized(false);
      setInfo(msg);
    });

    socket.current.on("reconnectDismissed", ({ roomCode } = {}) => {
      if (roomCode && reconnectRoomCode.current !== roomCode) {
        return;
      }
      reconnectRoomCode.current = null;
      setReconnectAvailable(false);
      setReconnectInAnotherTab(false);
      setReconnectMinimized(false);
      setReconnectFinished(false);
    });

    socket.current.on("gameStartConfirmationRequired", (details) => {
      setPendingGameStart(details);
      setHomeConfirmation('abandonStart');
    });

    socket.current.on("opponentDisconnected", () => {
      setOpponentDisconnected(true);
    });
    socket.current.on("opponentReconnected", () => {
      setOpponentDisconnected(false);
    });
    socket.current.on("claimWinUnavailable", (reason) => {
      setIsLoading(false);
      if (reason === 'opponentConnected') {
        setOpponentDisconnected(false);
        setInfo("Your opponent has reconnected. Leaving now will count as a loss.");
        setHomeConfirmation('active');
      } else {
        setInfo("The match changed before the win could be claimed. Please check the game status.");
      }
    });

    socket.current.on("startGameError", (message) => {
      setHomeConfirmation(null);
      setPendingGameStart(null);
      setIsLoading(false);
      setInfo(message);
    });

    socket.current.on("restoreLogin", (userId, userName, games, allGameStats, msg) => {
      reset(true)
      setIsLoggedIn(true);
      setConnectionStatus('connected');
      setHomeStats({
        id: userId,
        userName: userName,
        lastTenGames: games,
        allGameStats: allGameStats
      });
      document.title = `BattleShip - ${userName}`
      setInfo(msg)
      console.log("restoreLogin is runned")
      setIsLoading(false)
    })
    const restoreGameView = ({
      player,
      isSinglePlayer,
      messages,
      opponentHits,
      opponentMisses,
      allMissLocations,
      destroyedShips,
      turns,
      finished = false,
      unhitShips = null,
      resultMessage = null
    }) => {
      reset()
      setIsLoggedIn(true);
      setConnectionStatus('connected');
      setHomeStats((prevHomeStats) => ({
        ...prevHomeStats,
        id: player.id,
        userName: player.userName,
      }));
      document.title = `BattleShip - ${player.userName}`
      if (isSinglePlayer) {
        setSinglePlayer(true);
      }
      else {
        setMultiPlayer(true);
      }
      setPbCellClass(() => {
        const newCellClass = Array.from({ length: 100 }, () => ({
          shipName: null,
          ohit: false,
          omiss: false
        }));

        Object.entries(player.shipLoc).forEach(([ship, locations]) => {
          locations.forEach((location) => {
            newCellClass[location].shipName = ship;
          });
        });

        for (let index = 0; index < player.board.length; index++) {
          if (player.board[index] === 2 || player.board[index] === 4) {
            newCellClass[index].ohit = true;
          }
          else if (player.board[index] === 3) {
            newCellClass[index].omiss = true;
          }
        }
        return newCellClass;
      });

      setObCellClass(() => {
        const newCellClass = Array.from({ length: 100 }, () => (
          {
            shipName: null,
            hit: false,
            miss: false,
            destroy: false
          }))
        for (let pos of player.allHitLocations) {
          newCellClass[pos].hit = true;
        }
        for (let pos of allMissLocations) {
          newCellClass[pos].miss = true;
        }
        for (let ship in destroyedShips) {
          if (Object.hasOwn(destroyedShips, ship)) {
            for (let pos of destroyedShips[ship]) {
              newCellClass[pos].shipName = ship
            }
          }
        }
        if (unhitShips) {
          for (const [ship, locations] of Object.entries(unhitShips)) {
            locations.forEach((location) => {
              newCellClass[location].unHitShip = ship;
            });
          }
        }
        return newCellClass;

      })

      setPlacedShips(['carrier', 'battleship', 'cruiser', 'submarine', 'destroyer'])
      setStart(true)
      setMessages(messages)
      setStats({
        numHits: player.numHits,
        numMisses: player.numMisses,
        onumHits: opponentHits,
        onumMisses: opponentMisses
      })
      if (finished) {
        setGameFinished(true);
        setInfo(resultMessage);
      } else if (turns) {
        setInfo("Reconnected to the game. Check chat for messages — it's your turn to go.")
      } else {
        setInfo("Reconnected to the game. Check chat for messages — it's your opponent's turn right now.")
      }
      setTurn(finished ? false : turns)
      setIsLoading(false)
    };

    socket.current.on("restoreGame", (
      player,
      isSinglePlayer,
      messages,
      opponentHits,
      opponentMisses,
      allMissLocations,
      destroyedShips,
      turns
    ) => restoreGameView({
      player,
      isSinglePlayer,
      messages,
      opponentHits,
      opponentMisses,
      allMissLocations,
      destroyedShips,
      turns
    }));

    socket.current.on("restoreFinishedGame", ({
      player,
      isSinglePlayer,
      messages,
      opponentHits,
      opponentMisses,
      allMissLocations,
      destroyedShips,
      unhitShips,
      resultMessage
    }) => restoreGameView({
      player,
      isSinglePlayer,
      messages,
      opponentHits,
      opponentMisses,
      allMissLocations,
      destroyedShips,
      finished: true,
      unhitShips,
      resultMessage
    }));

    socket.current.on("restoreWaitingRoom", ({ player, isSinglePlayer, messages, opponentConnected, opponentUserName }) => {
      reset();
      setIsLoggedIn(true);
      setConnectionStatus('connected');
      setHomeStats((prevHomeStats) => ({
        ...prevHomeStats,
        id: player.id,
        userName: player.userName,
      }));
      document.title = `BattleShip - ${player.userName}`;
      setSinglePlayer(isSinglePlayer);
      setMultiPlayer(!isSinglePlayer);
      setPbCellClass(() => {
        const newCellClass = Array.from({ length: 100 }, () => ({
          shipName: null,
          ohit: false,
          omiss: false,
        }));
        Object.entries(player.shipLoc).forEach(([ship, locations]) => {
          locations.forEach((location) => {
            newCellClass[location].shipName = ship;
          });
        });
        return newCellClass;
      });
      setPlacedShips(Object.keys(player.shipLoc).filter((ship) => player.shipLoc[ship].length > 0));
      setActiveShip(player.activeShip);
      setIsFlipped(player.isFlipped);
      setMessages(messages);
      setInfo(
        isSinglePlayer
          ? "Your ship placement was restored."
          : opponentConnected
            ? `Your game room with ${opponentUserName} was restored.`
            : "Your game room was restored. Waiting for another player."
      );
      setIsLoading(false);
    });

    socket.current.on('logout', () => { // one of the other tabs logouts, so this tab logs out
      alert("you have been logged out")
      logoutTasks()
      setIsLoading(false);
    })
    socket.current.on('singleplayer', () => {
      setHomeConfirmation(null);
      setPendingGameStart(null);
      setSinglePlayer(true);
      setInfo("Please Place your ships")
      // setPbCellClass(
      //   Array.from({ length: 100 }, () => (
      //     {
      //       shipName: null,
      //       ohit: false,
      //       omiss: false
      //     })))
    })
    socket.current.on("oquit", (msg, games, allGameStats, unhitShips) => {
      if (!isNil(msg)) {
        setInfo(msg);
      }
      revealUnhitOpponentShips(unhitShips);
      if (!isNil(games)) {
        setGameFinished(true);
        setTurn(false);
        setHomeStats((prevHomeStats) => ({
          ...prevHomeStats,
          lastTenGames: games,
          allGameStats: allGameStats
        }));
      }
      //socket.current.emit("oquit");
    })

    socket.current.on("home", (games, allGameStats) => {
      if (!isNil(games)) {
        setHomeStats((prevHomeStats) => ({
          ...prevHomeStats,
          lastTenGames: games,
          allGameStats: allGameStats
        }));
      }
      reset();
      setIsLoading(false);
    })
    // socket.current.on("updateMultiplayerCount", (connectedMPClients) => {
    //   console.log("updateMultiplayerCount: ", connectedMPClients);
    // })
    socket.current.on("message", (newMessage) => {
      setMessages(prevMessages => [...prevMessages, newMessage]);
    });
    socket.current.on('randomresult', (shipLoc) => {
      setPbCellClass((oldClass) => {
        const newCellClass = oldClass.map((cell) => ({
          ...cell,
          shipName: null, // Set shipName to null for each element
        }));

        // Update ship locations from shipLoc
        Object.entries(shipLoc).forEach(([ship, locations]) => {
          locations.forEach((location) => {
            newCellClass[location].shipName = ship;
          });
        });

        return newCellClass;
      });
      setPlacedShips(['carrier', 'battleship', 'cruiser', 'submarine', 'destroyer'])
      setInfo("Start the game if you are ready")
    })
    socket.current.on("flip", (flip) => {
      setIsFlipped(flip);
    })
    socket.current.on("selectShip", (shipName) => {
      setActiveShip(shipName);
    })
    socket.current.on("shipPlacement", (shipLocs, shipName) => {
      setPbCellClass((oldClass) => {
        const newCellClass = [...oldClass];
        shipLocs.forEach((loc) => {
          newCellClass[loc].shipName = shipName
        }
        )
        return newCellClass
      })

      setPlacedShips((prevPlacedShips) => [...prevPlacedShips, shipName]);
      setActiveShip(null);
      setShipLocHover(null);
      setShipPlacementValid(null);
    })

    socket.current.on("shipReplacement", (shipLocs, shipName, index) => {
      setPbCellClass((oldClass) => {
        const newCellClass = [...oldClass];
        for (const loc of shipLocs) {
          newCellClass[loc].shipName = null;
        }
        return newCellClass;
      });
      console.log(index);
      setShipLocHover(new Set([index]))
      setShipPlacementValid(null);
      setPlacedShips((prevPlacedShips) => prevPlacedShips.filter(ship => ship !== shipName));
    })
    socket.current.on("shipPlacementRejected", (message) => {
      setShipPlacementError(message);
    })
    socket.current.on('start', () => {
      console.log("start event detected")
      setObCellClass(
        Array.from({ length: 100 }, () => (
          {
            shipName: null,
            hit: false,
            miss: false,
            destroy: false
          }))
      )
      setStart(true)
      setInfo("You started the game, it's your turn to attack")
    })
    socket.current.on("restartGame", () => {
      setObCellClass(Array.from({ length: 100 }, () => ({
        shipName: null,
        hit: false,
        miss: false,
        destroy: false
      })));
      setPbCellClass((oldCells) => oldCells.map((cell) => ({
        ...cell,
        ohit: false,
        omiss: false,
        possHitLocation: false
      })));
      setStats({ numHits: 0, numMisses: 0, onumHits: 0, onumMisses: 0 });
      setMessages([]);
      setInput('');
      setActiveShip(null);
      setShipLocHover(null);
      setShipPlacementValid(null);
      setShipPlacementError('');
      setTurn(null);
      setStart(false);
      setGameFinished(false);
      setHomeConfirmation(null);
      setInfo("Your ships are ready. Start the new game when you're ready.");
    });
    socket.current.on('ostart', () => {
      socket.current.emit("ostart");
      setObCellClass(
        Array.from({ length: 100 }, () => (
          {
            shipName: null,
            hit: false,
            miss: false,
            destroy: false
          }))
      )
      setStart(true)
      setTurn(false)
    })
    // socket.current.on("full", (msg) => {
    //   setGameFull(true)
    //   setInfo(msg)
    // })
    socket.current.on("removeOpponent", () => {
      socket.current.emit("removeOpponent");
    })
    socket.current.on("multiplayer", () => {
      setHomeConfirmation(null);
      setPendingGameStart(null);
      setMultiPlayer(true);
      setInfo("Please Place your ships")
    })
    socket.current.on("not enough ship", (msg) => {
      setInfo(msg)
    })
    socket.current.on('turn', () => {
      setTurn(true)
    })
    socket.current.on('hit', (pos, num) => {
      setObCellClass((oldClass) => {
        // Create a new array by cloning the old state
        const newCellClass = [...oldClass];

        // Set hit to true at the specified position
        newCellClass[pos].hit = true;

        // Return the updated state
        return newCellClass;
      });
      setStats((prevStats) => ({
        ...prevStats,
        numHits: num
      }))
      setInfo("You hit the opponent's ship, please go again")
    })
    socket.current.on('miss', (pos, num) => {
      setObCellClass((oldClass) => {
        // Create a new array by cloning the old state
        const newCellClass = [...oldClass];

        // Set miss to true at the specified position
        newCellClass[pos].miss = true;

        // Return the updated state
        return newCellClass;
      });
      setStats((prevStats) => ({
        ...prevStats,
        numMisses: num
      }))
      setInfo("You did not hit the opponent's ship this time")
      setTurn(false);
    })
    socket.current.on('destroy', (result) => {
      setInfo("You destroyed the " + result[0] + " ship");
      setObCellClass((oldClass) => {
        // Create a new array by cloning the old state
        const newCellClass = [...oldClass];

        result[1].forEach((shipLoc) => {
          newCellClass[shipLoc].shipName = result[0];
        })
        // Set hit to true at the specified position


        // Return the updated state
        return newCellClass;
      });
    })
    socket.current.on("updatePossHitLocation", (possHitLocations) => {
      const receivedSet = new Set(possHitLocations);
      setPbCellClass((oldClass) => {
        const newCellClass = oldClass.map((cell) => ({
          ...cell,
          possHitLocation: false
        }))
        for (let i = 0; i < 100; i++) {
          if (receivedSet.has(i)) {
            newCellClass[i].possHitLocation = true;
          }
        }
        return newCellClass
      })
    })
    socket.current.on("win", (msg, games, allGameStats) => {
      if (!isNil(msg)) {
        setInfo(msg)
        setTurn(false)
        setGameFinished(true);
      }
      setHomeStats((prevHomeStats) => ({
        ...prevHomeStats,
        lastTenGames: games,
        allGameStats: allGameStats
      }));
    })
    socket.current.on('omiss', (pos, num) => {
      setPbCellClass((oldClass) => {
        // Create a new array by cloning the old state
        const newCellClass = [...oldClass];

        // Set miss to true at the specified position
        newCellClass[pos].omiss = true;

        // Return the updated state
        return newCellClass;
      });
      setStats((prevStats) => ({
        ...prevStats,
        onumMisses: num
      }))
      setInfo("Your opponent did not hit your ship this time, it's your turn to attack")
    })
    socket.current.on('ohit', (pos, num) => {
      setPbCellClass((oldClass) => {
        // Create a new array by cloning the old state
        const newCellClass = [...oldClass];

        // Set hit to true at the specified position
        newCellClass[pos].ohit = true;

        // Return the updated state
        return newCellClass;
      });
      setInfo("Your opponent hit your ship")
      setStats((prevStats) => ({
        ...prevStats,
        onumHits: num
      }))

    })

    socket.current.on("owin", (unHitShip, games, allGameStats) => {
      setGameFinished(true);
      setTurn(false);
      setInfo("Your opponent has won, you loss")
      setHomeStats((prevHomeStats) => ({
        ...prevHomeStats,
        lastTenGames: games,
        allGameStats: allGameStats
      }));
      revealUnhitOpponentShips(unHitShip);
    })
    socket.current.on("alert", (msg) => {
      if (msg === "This location is not available to attack") {
        setInfo(msg);
        return;
      }
      alert(msg)
    })
    socket.current.on("info", (msg) => {
      setInfo(msg);
    })
    socket.current.on("homeError", (msg) => {
      setIsLoading(false);
      setInfo(msg);
    })
    socket.current.on("userCountUpdate", (count) => {
      setNumOnline(count);
    });
  };
  useEffect(() => {
    return () => {
      console.log("Component is really unmounting");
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
    const row = Math.floor(location / 10);
    const col = location % 10;
    const shipSize = ships[activeShip];
    const isValidLocation = (loc) => loc >= 0 && loc < 100;
    const isLocationOccupied = (loc) => {
      return !isNil(pbCellClass) && !isNil(pbCellClass[loc]) && !isNil(pbCellClass[loc].shipName);
    };
    let result = new Set();
    if (isFlipped) {
      if (row + shipSize <= 10) {
        for (let i = 0; i < shipSize; i++) {
          const loc = row * 10 + col + i * 10;
          if (!isValidLocation(loc) || isLocationOccupied(loc)) {
            result = null;
            break;
          }
          result.add(loc)
        }
      }
    }
    else {
      if (col + shipSize <= 10) {
        for (let i = 0; i < shipSize; i++) {
          const loc = row * 10 + col + i;

          if (!isValidLocation(loc) || isLocationOccupied(loc)) {
            result = null;
            break;
          }
          result.add(loc)
        }
      }
    }
    if (!isNil(result) && result.size !== 0) {
      setShipPlacementValid(true);
      setShipLocHover(result);
    }
    else {
      setShipPlacementValid(false);
      setShipLocHover(new Set([location]));
    }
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
    if (!isNil(shipLocHover)) {
      const shipLocs = Array.from(shipLocHover).map(Number);
      const firstShipCell = Math.min(...shipLocs);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- re-validates the hover preview after an orientation or placement change
      handleShipHover(firstShipCell)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- must only re-run when orientation or placements change; handleShipHover sets shipLocHover, so depending on it would loop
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
    // eslint-disable-next-line react-hooks/set-state-in-effect -- shows the loading overlay while the mount-time session check runs
    setIsLoading(true);
    console.log("verifyToken useEffect runned");

    api.get('/api/auth/session')
      .then(res => {
        setIsLoggedIn(true);
        setHomeStats(prevHomeStats => ({
          ...prevHomeStats,
          id: res.data.id,
          userName: res.data.userName,
          lastTenGames: res.data.games,
          allGameStats: res.data.allGameStats
        }));
        document.title = `BattleShip - ${res.data.userName}`;
        connectSocket(); // ⬅️ No token needed anymore
      })
      .catch(() => {
        console.log("No active session was restored");
      })
      .finally(() => {
        setIsLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the session check must run once on mount; connectSocket is recreated on every render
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

  const handleNewUserClick = () => {
    if (register === false) {
      setRegister(true)
      resetForm()
    }
  }

  const handleInputChange = (msg) => {
    console.log("msg", msg)
    setInput(msg);
  }

  const handleFormChange = (e) => {
    setAuthError("");
    setForm({
      ...form,
      [e.target.name]: e.target.value
    })
  }
  const handleCellHover = (index) => {
    setHoveredCell(index);
  }
  const handleCellHoverOut = () => {
    setHoveredCell(null);
  }
  const handleLogout = () => {
    setIsLoading(true);

    api.post('/api/auth/logout', { socketId: socket.current?.id || null })
      .then(() => {
        logoutTasks(); // ⬅️ Clean up local state and UI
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
        console.log('Login successful:', response.data);
        setIsLoggedIn(true);
        setHomeStats((prevHomeStats) => ({
          ...prevHomeStats,
          id: response.data.id,
          userName: response.data.userName,
          lastTenGames: response.data.games,
          allGameStats: response.data.allGameStats
        }));
        document.title = `BattleShip - ${response.data.userName}`
        resetForm(); // Reset the form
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
        console.log('Registration successful:', response.data);

        setIsLoggedIn(true);
        setHomeStats(prev => ({
          ...prev,
          id: response.data.id,
          userName: response.data.userName,
          lastTenGames: response.data.games,
          allGameStats: response.data.allGameStats,
        }));
        document.title = `BattleShip - ${response.data.userName}`;
        resetForm();
        handleBackClick();

        // ⬇️ Start socket connection (cookie-based auth now)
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


  const handleBackClick = () => {
    setRegister(false);
    setAuthError("");
    resetForm()
  };

  const isReconnecting = connectionStatus === 'reconnecting';

  return (
    <>
      {(isLoading || isReconnecting) && (
        <div className="loading-overlay" role="status" aria-live="polite">
          <div className="loading-content">
            <img
              src="./spinner.svg"
              alt={isReconnecting ? "" : "Loading..."}
              className="spinner"
            />
            {isReconnecting && (
              <p className="loading-message">Connection lost. Reconnecting...</p>
            )}
          </div>
        </div>
      )}
      {homeConfirmation !== null && (
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- backdrop click is a pointer shortcut; keyboard users dismiss the dialog with Escape (native cancel event)
        <dialog
          ref={homeDialogRef}
          className="home-confirmation-dialog"
          aria-labelledby="home-confirmation-title"
          aria-describedby="home-confirmation-description"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setHomeConfirmation(null);
              if (homeConfirmation === 'abandonStart') {
                setPendingGameStart(null);
              }
            }
          }}
        >
          <div className="home-confirmation-content">
            <div className="home-confirmation-mark" aria-hidden="true">!</div>
            <div>
              <p className="home-confirmation-kicker">
                {homeConfirmation === 'abandonStart'
                  ? 'Previous game'
                  : homeConfirmation === 'active' || homeConfirmation === 'restart'
                  ? 'Active match'
                  : homeConfirmation === 'replay'
                    ? 'Match complete'
                    : 'Game session'}
              </p>
              <h2 id="home-confirmation-title">
                {homeConfirmation === 'abandonStart'
                  ? 'Abandon your previous game?'
                  : homeConfirmation === 'active'
                  ? 'Leave this match?'
                  : homeConfirmation === 'claimWin'
                    ? 'Claim the win and leave?'
                  : homeConfirmation === 'restart'
                    ? 'Restart this game?'
                    : homeConfirmation === 'replay'
                      ? 'Play another round?'
                      : 'Return to Home?'}
              </h2>
              <p id="home-confirmation-description" className="home-confirmation-description">
                {homeConfirmation === 'abandonStart'
                  ? pendingGameStart?.activeElsewhere
                    ? 'Your game is still active in another tab. Starting a new game will end that match, may award your opponent a win, and disconnect the other tab.'
                    : pendingGameStart?.inProgress
                      ? 'You have an unfinished match. Starting a new game will abandon it and record a forfeit or loss.'
                      : 'You have an existing game session. Starting a new game will discard this setup. No match result is recorded until a game starts.'
                  : homeConfirmation === 'active'
                  ? 'Leaving now will count as a loss. Your current board and progress will be discarded.'
                  : homeConfirmation === 'claimWin'
                    ? 'Your opponent is disconnected. Returning Home now will record a win for you.'
                  : homeConfirmation === 'restart'
                    ? 'Your current round will be discarded. Your ship layout will stay in place for the new round.'
                    : homeConfirmation === 'replay'
                      ? 'Your completed result is saved. Ready to start a fresh round?'
                      : 'Leaving will discard this game session'}
              </p>
            </div>
          </div>
          <div className="home-confirmation-actions">
            {homeConfirmation === 'abandonStart' ? (
              <>
                <button
                  ref={cancelHomeRef}
                  className="home-confirmation-stay"
                  onClick={() => {
                    setHomeConfirmation(null);
                    setPendingGameStart(null);
                  }}
                >
                  Keep previous game
                </button>
                <button className="home-confirmation-leave" onClick={confirmAbandonAndStart}>
                  Abandon &amp; start {pendingGameStart?.mode === 'multiplayer' ? 'two-player' : 'single-player'}
                </button>
              </>
            ) : homeConfirmation === 'replay' ? (
              <>
                <button
                  ref={cancelHomeRef}
                  className="home-confirmation-stay"
                  onClick={() => setHomeConfirmation(null)}
                >
                  Not now
                </button>
                <button className="home-confirmation-leave" onClick={confirmSinglePlayerRestart}>
                  Play again
                </button>
              </>
            ) : homeConfirmation === 'claimWin' ? (
              <>
                <button
                  ref={cancelHomeRef}
                  className="home-confirmation-stay"
                  onClick={() => setHomeConfirmation(null)}
                >
                  Stay in game
                </button>
                <button className="home-confirmation-leave" onClick={confirmClaimWin}>
                  Claim win &amp; return Home
                </button>
              </>
            ) : homeConfirmation === 'restart' ? (
              <>
                <button
                  ref={cancelHomeRef}
                  className="home-confirmation-stay"
                  onClick={() => setHomeConfirmation(null)}
                >
                  Keep playing
                </button>
                <button className="home-confirmation-leave" onClick={confirmSinglePlayerRestart}>
                  Restart game
                </button>
              </>
            ) : (
              <>
                <button
                  ref={cancelHomeRef}
                  className="home-confirmation-stay"
                  onClick={() => setHomeConfirmation(null)}
                >
                  Stay in game
                </button>
                <button className="home-confirmation-leave" onClick={confirmHomeReturn}>
                  Return Home
                </button>
              </>
            )}
          </div>
        </dialog>
      )}
      <div className="top-most-container">
        <h1 className={`title${!isLoggedIn ? '-login' : ''}`} >
          {`BattleShip ${singlePlayer
            ? "Single Player vs Computer"
            : multiPlayer
              ? "Two Player Mode"
              : isLoggedIn
                ? ""
                : register
                  ? "Register"
                  : "Login"
            }`}
        </h1>
        {(singlePlayer || multiPlayer) ?
          (<button className="home-button" onClick={handleHomeClick}>
            Home
          </button>) : (isLoggedIn && !singlePlayer && !multiPlayer) ?
            (<button className="home-button" onClick={handleLogout}>
              Logout
            </button>) : null}
      </div>
      {isLoggedIn && reconnectAvailable && (
        <section
          id="reconnect-banner"
          className={`reconnect-banner${reconnectMinimized ? " reconnect-banner-minimized" : ""}`}
          aria-labelledby={reconnectMinimized ? undefined : "reconnect-banner-title"}
          aria-label={reconnectMinimized ? "Reconnect banner minimized" : undefined}
        >
          <div id="reconnect-banner-content" className="reconnect-banner-content" hidden={reconnectMinimized}>
            <div className="reconnect-banner-copy">
              <p className="reconnect-banner-label">
                {reconnectFinished
                  ? reconnectInAnotherTab ? "Completed game in another tab" : "Completed game"
                  : reconnectInAnotherTab ? "Game active in another tab" : "Game disconnected"}
              </p>
              <h2 id="reconnect-banner-title">
                {reconnectFinished
                  ? reconnectInAnotherTab
                    ? "Your completed game is open in another tab"
                    : "Your completed game is ready to view"
                  : reconnectInAnotherTab ? "Your game is open in another tab" : "Your game is ready to resume"}
              </h2>
              <p id="reconnect-banner-description" className="reconnect-banner-description" role="status">
                {reconnectFinished
                  ? reconnectInAnotherTab
                    ? "View the completed game here. The other tab will be disconnected."
                    : "Reconnect to review the completed game. This option is available for five minutes after disconnection."
                  : reconnectInAnotherTab
                    ? "Reconnect here to move the game to this tab. The other tab will be disconnected."
                    : "Reconnect to continue your current game. This option is available for five minutes after disconnection."}
              </p>
            </div>
            <button
              type="button"
              className="reconnect-button"
              aria-describedby="reconnect-banner-description"
              onClick={handleReconnectGame}
              disabled={connectionStatus !== 'connected'}
            >
              {reconnectFinished
                ? reconnectInAnotherTab ? "View completed game here" : "View completed game"
                : reconnectInAnotherTab ? "Reconnect in this tab" : "Reconnect to game"}
            </button>
          </div>
          {reconnectMinimized && (
            <span className="reconnect-banner-minimized-label">
              {reconnectFinished
                ? reconnectInAnotherTab ? "Completed game in another tab" : "Completed game"
                : reconnectInAnotherTab ? "Game active in another tab" : "Game disconnected"}
            </span>
          )}
          <button
            type="button"
            className="reconnect-banner-toggle"
            aria-expanded={!reconnectMinimized}
            aria-controls="reconnect-banner-content"
            onClick={() => setReconnectMinimized((minimized) => !minimized)}
          >
            {reconnectMinimized ? "Show reconnect options" : "Minimize"}
          </button>
        </section>
      )}
      {isLoggedIn ? (
        <>
          <h2 className="info-container">Info: {info}</h2>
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
          handleNewUserClick={handleNewUserClick}
          handleBackClick={handleBackClick}
          setRegister={setRegister}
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
        MIT Licensed · <a className="footer-source-link" href="https://github.com/coppergold2/BBattleShip" target="_blank" rel="noopener noreferrer">View Source on GitHub</a> · <a className="footer-version-link" href={publicUrl('release-notes.html')} target="_blank" rel="noopener noreferrer" aria-label={`Version ${__APP_VERSION__} release notes (opens in a new tab)`}>Version {__APP_VERSION__}</a>
      </footer>
    </>
  );
};

export default App;