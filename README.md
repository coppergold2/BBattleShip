Built with React, Vite, Node.js, Express, Socket.IO and MongoDB.
MongoDB 4.4 or newer is required by the database driver; use a MongoDB release that is still supported.
1. Run `npm install` to install required packages.
2. Start MongoDB.
3. Run `npm start` to start the Vite frontend on port 3000 and the backend together.

To run only the backend (for example, when the frontend is hosted separately), use `npm run start:server`. The backend serves the production frontend from the root `build/` directory when that directory is present.
To test the built frontend locally at `http://localhost:3001`, add `CLIENT_ORIGINS=http://localhost:3001` to your local `.env` file and restart the backend. If `CLIENT_ORIGINS` is already set, append the origin to its comma-separated list instead. This setting is for local testing; configure deployed origins separately.
4.  Aimed to store and manage all the game state in the server side and the AI should be good, if not AGI

Create a `.env` file with the following local-development values. Keep secrets server-side and configure origins/URLs for deployment:
MONGO_URI=mongodb://localhost:27017/battleship

JWT_SECRET=generate your own JWT secret key

CLIENT_ORIGIN=http://localhost:3000

VITE_API_URL=http://localhost:3001

For local development, Vite proxies API and Socket.IO requests to `http://localhost:3001`; the `VITE_API_URL` value can therefore be omitted. For a separately hosted frontend, set `VITE_API_URL` and optionally `VITE_SOCKET_URL` to the backend's public origin and configure `CLIENT_ORIGIN` (or comma-separated `CLIENT_ORIGINS`) on the backend to the frontend origin(s). Existing `REACT_APP_API_URL` and `REACT_APP_SOCKET_URL` settings remain supported as fallbacks. These frontend variables are public build-time URLs and must not contain secrets.

Login and registration compare email addresses case-insensitively. On startup the server creates a unique case-insensitive email index; if existing accounts differ only by email case, startup fails instead of selecting an arbitrary account. Before deployment, back up the database and identify conflicts in `mongosh` with:

```js
db.users.aggregate([
  { $group: { _id: "$email", count: { $sum: 1 }, ids: { $push: "$_id" } } },
  { $match: { count: { $gt: 1 } } }
], { collation: { locale: "en", strength: 2 } })
```

Resolve each conflict manually, preserving the correct account and associated game history, before starting the updated server. Do not automatically merge accounts.

New passwords must be non-blank, at least 15 Unicode characters and no more than 72 UTF-8 bytes (bcrypt's input limit); existing passwords remain valid. Login and registration are limited per client IPv4 address or IPv6 /56 subnet to 10 and 5 attempts respectively per 15 minutes. Limits are held in process memory and reset on restart; multi-instance deployments need a shared rate-limit store and an edge-level limit.

### Reverse proxy configuration

Without `TRUST_PROXY`, the app uses the connecting address, so clients behind a reverse proxy may share a rate limit. `TRUST_PROXY` accepts either an integer hop count (for example `1`, or `0` to disable proxy trust) or trusted proxy IP addresses/subnets in [Express's trust-proxy format](https://expressjs.com/en/guide/behind-proxies/), such as `loopback`. It does not accept `true`.

On Render, a hop count of `1` may be appropriate if all requests reach the service through exactly one trusted proxy that supplies the correct client address in `X-Forwarded-For`. Verify this for your deployment before using it: requests that reach the app by a shorter path, including private-network connections from other services, must not allow an untrusted client to supply a spoofed forwarded address. Extra proxies or different paths can also cause the wrong address to be selected. If these conditions cannot be guaranteed, use verified trusted proxy addresses/subnets instead, or leave proxy trust disabled until the infrastructure is secured.

To configure a verified setting on Render, open the backend web service's **Environment** page, add `TRUST_PROXY`, and choose **Save and deploy**. Test in staging: confirm that separate networks have separate login limits, and that adding or changing a client-supplied `X-Forwarded-For` value does not bypass a limit. Testing alone does not establish that all network paths are safe. Deploying restarts the server and interrupts games held in memory.

Chat messages are limited to 1,000 UTF-16 code units. System notifications are explicitly tagged by the server, independently of player usernames.

Linux user run this to start mongoDB
sudo service mongod start

Example command format for placing saving ship position: {"destroyer":[7,8],"submarine":[30,40,50],"cruiser":[69,79,89],"battleship":[1,2,3,4],"carrier":[90,91,92,93,94]}

The game is hosted on https://bbattleship.onrender.com/

Multiple tabs can be logged in using the same account, but only one game can be played at a time per account. It is not possible to play two games simultaneously using the same account.

The website is primarily designed for desktop screens but is also optimized for mobile and smaller screens. After an unexpected disconnect, a waiting room or in-progress game can be restored for up to five minutes. A completed game can also be reopened during that same window to review its final board and result; reconnecting does not change the saved outcome. Intentionally returning Home or quitting does not make that player's game reconnectable. Socket.IO can automatically recover the same connection. If another tab still owns the game, a new tab can explicitly take it over; the previous socket is disconnected and the new tab becomes the sole owner. Otherwise, the app offers a reconnect button when the server confirms the game is available. If a disconnected player does not return within five minutes during an in-progress match, the server ends the match as a forfeit (or expires that player's unstarted waiting-room session); a completed match is never forfeited again. The reconnect option is cleared when it expires. Other signed-in tabs are notified when ownership changes; starting a new game in one tab updates the reconnect banner in the other tabs to point to the new game. The reconnect banner can be minimized and restored. Starting a different game while a previous session exists requires confirmation; abandoning an in-progress match can record a forfeit or loss. Game state is held in server memory, so a game cannot be restored after the server process restarts.

For keyboard play, use Tab to reach a ship option or board. On a board, use the arrow keys to move between cells, Home or End to move to the start or end of a row, and Enter or Space to select a cell. Use the Flip button to change ship orientation.

For local reconnect testing in development, use `window.__battleShipReconnectTest.disconnect()` in the browser console to pause retries and disconnect, then use `window.__battleShipReconnectTest.reconnect()` to reconnect. These controls are not available in production.

## Project layout

- `src/` contains the React entry point, app-level styles, tests, and API/socket clients.
- `src/components/` contains reusable game and account UI components.
- `src/game/` contains frontend game-state helpers and socket handlers, including account-session, connection lifecycle, board restoration, ship placement, game lifecycle and exit, confirmations, and notifications.
- `src/services/` contains the API and socket clients and authentication actions.
- `server/index.js` is the Express and Socket.IO backend entry point.
- `server/socket/` contains the Socket.IO connection coordinator and event handlers.
- `server/routes/` contains HTTP routes; `server/models/` contains the Mongoose models; `server/services/` contains game-session, room-lifecycle, AI, combat, result persistence, statistics, and other backend helpers.
- `public/` contains static frontend files; `docs/` contains project notes and reference screenshots.

The app version shown in the footer comes from the root `package.json` and links to the release history. Use semantic versioning for releases and update the version with `npm version patch`, `npm version minor`, or `npm version major`; npm keeps `package-lock.json` in sync. Add player-facing notes for each release to the top of `public/release-notes.html` without removing previous entries. The published history starts with version 0.4.0.

Use npm as the package manager; `package-lock.json` is the canonical dependency lockfile. The application requires Node.js 22.12 or later within the supported 22, 24, and 26+ release lines. For development, including installing dev dependencies and running lint, tests, or builds, use Node.js 24 or 26. Node.js 22.12 emits an experimental warning when loading the cookie package; use a current supported Node.js patch release. With npm 10 on Node.js 22.12, `npm ci --omit=dev` may warn about the newer Node requirements of omitted development dependencies; enabling npm's `engine-strict` can make this install fail. CI runs all checks on Node.js 22, 24, and 26, and runs backend tests with production dependencies on Node.js 22.12.
Run frontend tests with `npm test` and backend service tests with `npm run test:server`.
Frontend tests use Vitest and React Testing Library (`npm run test:watch` runs them in watch mode); backend tests use Node's built-in `node:test`, including Socket.IO integration tests with mocked database access.
The database integration tests run against MongoDB when `TEST_MONGODB_URI` is set; each creates and removes a uniquely named test database. Without this variable, these tests are skipped. CI runs them with a MongoDB service.
Run `npm run lint` to check frontend and backend code. Both gates fail on warnings.
Before opening a pull request, run lint, both suites and `npm run build`. The GitHub Actions workflow runs these checks on pushes and pull requests, with CI build warnings treated as failures.
