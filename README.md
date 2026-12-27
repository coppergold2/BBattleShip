# BBattleShip

Play Battleship against the computer or challenge another player in real time. BBattleShip is a browser game built with React, Vite, Node.js, Express, Socket.IO, and MongoDB.

[Play BBattleShip](https://bbattleship.onrender.com/) | [Release history](https://bbattleship.onrender.com/release-notes.html)

[![Tests](https://github.com/coppergold2/BBattleShip/actions/workflows/test.yml/badge.svg)](https://github.com/coppergold2/BBattleShip/actions/workflows/test.yml)
[![MIT License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

## Features

- Single-player games against the computer and real-time two-player games
- Play without registering using a temporary guest session
- Ship placement, in-game chat, match history, and statistics
- Colour-coded chat distinguishes player messages from labelled combat moves, including computer moves
- Keyboard-accessible board navigation and ship placement
- Reconnect to an interrupted game for up to five minutes

## Run locally

### Requirements

- Node.js 22.12 or later in the supported 22, 24, or 26+ release lines (Node.js 24 or 26 is recommended for development)
- A running MongoDB instance with a currently supported server release

### Setup

1. Install dependencies:

   ```sh
   npm ci
   ```

2. Create a `.env` file in the project root:

   ```dotenv
   MONGO_URI=mongodb://localhost:27017/battleship
   JWT_SECRET=replace-with-a-long-random-secret
   CLIENT_ORIGIN=http://localhost:3000
   ```

   Keep the JWT secret private and never commit `.env`.

3. Start MongoDB, then start the app:

   ```sh
   npm start
   ```

   The frontend runs at [http://localhost:3000](http://localhost:3000); the backend runs at `http://localhost:3001`.

For a separately hosted frontend, start only the backend with `npm run start:server` and configure the frontend and backend origins as described in [Deployment notes](#deployment-notes). When a production `build/` directory exists, the backend serves it.

## Checks

Run all local quality checks with:

```sh
npm run check
```

This runs linting, backend tests, frontend tests, and a production build. MongoDB integration tests run when `TEST_MONGODB_URI` is set; without it, those tests are skipped. GitHub Actions runs the checks on Node.js 22, 24, and 26 with MongoDB integration tests enabled.

## Gameplay and reconnecting

On a board, use the arrow keys to move between cells, Home or End to move to a row's start or end, and Enter or Space to select a cell. Use the Flip button to change ship orientation.

Restarting an unfinished single-player game forfeits the round and records a loss for registered players. Replaying a completed game does not change its result.

After an unexpected disconnect, a waiting or in-progress game can be restored for up to five minutes. A completed game can also be reopened during that period to review its result. When a game is open in another tab, the reconnect banner lets you move it to the current tab. Game state is held in server memory, so a server restart ends active sessions. Each account can play only one game at a time.

In two-player games, connection indicators show whether each player is connected, temporarily disconnected, or no longer able to reconnect. The opponent's status is unknown while your own connection is interrupted. Connection messages are kept in the game chat when it is available. In both modes, your private fleet message remains at its original place in the chat after reconnecting.

Guest sessions can play either mode and use the same reconnect window. A guest session expires after 24 hours, when ended, or when the server restarts; clearing browser cookies also loses access to it. Guest history and statistics are not saved and cannot be transferred to an account. Registered players' results against guests are saved and identify the opponent as Guest. End the guest session before signing in or registering.

Guest sessions and their limits are held in process memory, like active game rooms. A multi-instance deployment requires shared session and room state, coordinated limits, and appropriate routing; sticky routing alone does not preserve sessions across restarts. Guest creation is limited to five attempts per client IP or IPv6 `/56` per 15 minutes, with a maximum of 5,000 guest sessions per process. Guest connections, game requests, and chat are also limited, and rooms with guests retain at most 500 recent messages.

## Deployment notes

Search metadata, canonical URLs, `public/robots.txt`, and `public/sitemap.xml` point to the public deployment at `https://bbattleship.onrender.com/`. If the primary domain changes, update them together, including the release history canonical URL and social preview image URLs. After deploying, verify the live pages and sitemap, then submit the sitemap in [Google Search Console](https://search.google.com/search-console/) and monitor indexing; discovery and ranking are not guaranteed.

<details>
<summary>Environment variables, proxy trust, and account data</summary>

The backend requires `MONGO_URI` and `JWT_SECRET`. Set `CLIENT_ORIGIN` to allow a separately hosted frontend, or use the comma-separated `CLIENT_ORIGINS` setting for multiple origins. Set `VITE_API_URL` to the backend's public origin for a separately hosted frontend, and optionally set `VITE_SOCKET_URL`; these are public build-time URLs and must not contain secrets. Existing `REACT_APP_API_URL` and `REACT_APP_SOCKET_URL` values are supported as fallbacks. For local development, the Vite proxy handles API and Socket.IO requests, so `VITE_API_URL` is not needed.

New passwords must be non-blank, at least 15 Unicode characters, and no more than 72 UTF-8 bytes. Login and registration attempts are limited per client IP address (IPv4) or IPv6 `/56` subnet to 10 and 5 attempts, respectively, per 15 minutes. These limits are held in process memory and reset on restart; multi-instance deployments need a shared rate-limit store and an edge-level limit.

Leave `TRUST_PROXY` unset unless the deployment's proxy topology is understood. It accepts a hop count or trusted proxy addresses/subnets, not `true`. A hop count is safe only when every request follows the expected number of trusted proxies and they set `X-Forwarded-For` correctly. See [Express's trust proxy guide](https://expressjs.com/en/guide/behind-proxies/) before configuring it.

Login and registration compare email addresses case-insensitively. On startup, the server creates a unique case-insensitive email index; existing accounts that differ only by email case must be resolved before deploying this change. Back up the database, identify conflicts in `mongosh`, and resolve them manually while preserving account history. Do not merge accounts automatically:

```js
db.users.aggregate([
  { $group: { _id: "$email", count: { $sum: 1 }, ids: { $push: "$_id" } } },
  { $match: { count: { $gt: 1 } } }
], { collation: { locale: "en", strength: 2 } })
```

</details>

## Project layout

- `src/` - React app, UI components, frontend services, and tests
- `server/` - Express and Socket.IO backend, models, and game services
- `public/` - static frontend assets and release notes
- `docs/` - project notes and reference screenshots

The version displayed in the app comes from the root `package.json`. Use `npm version patch`, `npm version minor`, or `npm version major` for releases; add player-facing notes to the top of [`public/release-notes.html`](public/release-notes.html) without removing earlier entries.
