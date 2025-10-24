import express from 'express';
import cors from 'cors';
import path from 'path';
import dotenv from 'dotenv';

// Import routes
import actionsRoutes from './api/actionsRoutes.js';
import issuesRoutes from './api/issuesRoutes.js';
import logsRoutes from './api/logsRoutes.js';
import scansRoutes from './api/scansRoutes.js';
import sessionsRoutes from './api/sessionsRoutes.js';
import statusRoutes from './api/statusRoutes.js';
import simRoutes from './api/simRoutes.js';

// Import middleware & logger
import logger from './utils/logger.js';

dotenv.config();

const backendRoot = process.cwd();
const projectRoot = path.resolve(backendRoot, '..');

const app = express();

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Request logging
app.use((req, res, next) => {
    logger.debug(`${req.method} ${req.path}`);
    next();
});

// API Routes
app.use('/api', actionsRoutes);
app.use('/api', issuesRoutes);
app.use('/api', logsRoutes);
app.use('/api', scansRoutes);
app.use('/api', sessionsRoutes);
app.use('/api', statusRoutes);
app.use('/api', simRoutes);

// Serve static frontend files
const frontendPath = path.join(projectRoot, 'frontend');
app.use(express.static(frontendPath));

// Fallback route for SPA
app.get('*', (req, res) => {
    res.sendFile(path.join(frontendPath, 'index.html'));
});

// Error handling middleware
app.use((err, req, res, next) => {
    logger.error('Express error:', err);
    res.status(err.status || 500).json({
        success: false,
        error: err.message || 'Internal Server Error'
    });
});

export default app;