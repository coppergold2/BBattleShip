Built with React and Node JS, Express, socket.io and Mongo DB
Pre. need to install mongoDB
1. Run `npm install` to install required packages.
2. Start MongoDB.
3. Run `npm start` to start the React frontend and backend together.

To run only the backend (for example, when the frontend is hosted separately), use `npm run start:server`. The backend serves the production frontend from the root `build/` directory when that directory is present.
4.  Aimed to store and manage all the game state in the server side and the AI should be good, if not AGI

Create a `.env` file with the following local-development values. Keep secrets server-side and configure origins/URLs for deployment:
MONGO_URI=mongodb://localhost:27017/battleship

JWT_SECRET=generate your own JWT secret key

CLIENT_ORIGIN=http://localhost:3000

REACT_APP_API_URL=http://localhost:3001

For local development, the React development server proxies API and Socket.IO requests to `http://localhost:3001`; the `REACT_APP_API_URL` value can therefore be omitted. For a separately hosted frontend, set `REACT_APP_API_URL` and `REACT_APP_SOCKET_URL` to the backend's public origin and configure `CLIENT_ORIGIN` (or comma-separated `CLIENT_ORIGINS`) on the backend to the frontend origin(s). These `REACT_APP_*` variables are public build-time URLs and must not contain secrets.

Linux user run this to start mongoDB
sudo service mongod start

Example command format for placing saving ship position: {"destroyer":[7,8],"submarine":[30,40,50],"cruiser":[69,79,89],"battleship":[1,2,3,4],"carrier":[90,91,92,93,94]}

The game is hosted on https://bbattleship.onrender.com/

Multiple tabs can be logged in using the same account, but only one game can be played at a time per account. It is not possible to play two games simultaneously using the same account.

The website is primarily designed for desktop screens but is also optimized for mobile and smaller screens. After an unexpected disconnect, a waiting room or in-progress game can be restored for up to five minutes. A completed game can also be reopened during that same window to review its final board and result; reconnecting does not change the saved outcome. Intentionally returning Home or quitting does not make that player's game reconnectable. Socket.IO can automatically recover the same connection. If another tab still owns the game, a new tab can explicitly take it over; the previous socket is disconnected and the new tab becomes the sole owner. Otherwise, the app offers a reconnect button when the server confirms the game is available. If a disconnected player does not return within five minutes during an in-progress match, the server ends the match as a forfeit (or expires that player's unstarted waiting-room session); a completed match is never forfeited again. The reconnect option is cleared when it expires. Other signed-in tabs are notified when ownership changes; starting a new game in one tab updates the reconnect banner in the other tabs to point to the new game. The reconnect banner can be minimized and restored. Starting a different game while a previous session exists requires confirmation; abandoning an in-progress match can record a forfeit or loss. Game state is held in server memory, so a game cannot be restored after the server process restarts.

## Project layout

- `src/` contains the Create React App entry point, app-level styles, tests, and API/socket clients.
- `src/components/` contains reusable game and account UI components.
- `server/index.js` is the Express and Socket.IO backend entry point.
- `server/models/` contains the Mongoose models; `server/services/` contains backend helpers.
- `public/` contains static frontend files; `docs/` contains project notes and reference screenshots.

The app version shown in the footer comes from the root `package.json` and links to the release history. Use semantic versioning for releases and update the version with `npm version patch`, `npm version minor`, or `npm version major`; npm keeps `package-lock.json` in sync. Add player-facing notes for each release to the top of `public/release-notes.html` without removing previous entries. The published history starts with version 0.4.0.

Use npm as the package manager; `package-lock.json` is the canonical dependency lockfile.
Run frontend tests with `npm test` and backend service tests with `npm run test:server`.
Frontend tests use Jest and React Testing Library; backend tests use Node's built-in `node:test`, including Socket.IO integration tests with mocked database access.
Before opening a pull request, run both suites and `npm run build`. The GitHub Actions workflow runs these checks on pushes and pull requests.
