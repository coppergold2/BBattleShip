const path = require('path');
const cors = require('cors');
const express = require('express');
const helmet = require('helmet');
const { createOriginCheck } = require('./services/origins');
const { createAuthRouter } = require('./routes/auth');

const DEFAULT_BUILD_DIRECTORY = path.resolve(__dirname, '..', 'build');

// `io` is passed in because the logout route has to sign out the user's other sockets.
function createApp({ config, io, buildDirectory = DEFAULT_BUILD_DIRECTORY }) {
    const app = express();

    app.use(cors({
        origin: createOriginCheck(config.allowedOrigins, 'CORS'),
        credentials: true
    }));
    app.use(helmet());
    app.use(express.json({ limit: '16kb' }));

    app.use('/api/auth', createAuthRouter({ io }));

    // Serve static files from React
    app.use(express.static(buildDirectory));

    app.use('/api', (req, res) => {
        res.status(404).json({ message: 'API route not found' });
    });

    // Serve React app for any route not handled by API
    app.get('*', (req, res) => {
        res.sendFile(path.join(buildDirectory, 'index.html'));
    });

    return app;
}

module.exports = { createApp };
