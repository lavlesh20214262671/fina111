import http from 'http';
import app from './app.js';
import logger from './utils/logger.js';
import { initializeWebsocket } from './websockets/websocketHandler.js';
import systemState from './models/systemState.js';
import { startControllerLoop } from './services/controllerService.js';

const server = http.createServer(app);
const PORT = process.env.PORT || 8000;

const startServer = async () => {
    try {
        await systemState.init();

        // Initialize WebSocket server after system state is ready
        initializeWebsocket(server);

        // Kick off the controller watcher loop
        startControllerLoop();

        server.listen(PORT, () => {
            logger.info(`Server is running on port ${PORT}`);
        });
    } catch (error) {
        logger.error('Server startup failed:', error);
        process.exit(1);
    }
};

startServer();

// Graceful shutdown
const shutdown = (signal) => {
    logger.info(`${signal} received. Shutting down gracefully...`);
    server.close(() => {
        logger.info('Server closed.');
        process.exit(0);
    });
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
