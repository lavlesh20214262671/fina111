import { WebSocketServer } from 'ws';
import os from 'os';
import systemState from '../models/systemState.js';
import logger from '../utils/logger.js';

let wss = null;
const clients = new Set();

export function initializeWebsocket(server) {
    wss = new WebSocketServer({
        server,
        path: '/api/ws/monitor'
    });

    wss.on('connection', (ws) => {
        logger.info('✅ WebSocket client connected');
        clients.add(ws);

        // Send initial status
        sendStatusUpdate(ws);

        // Set up ping interval
        const pingInterval = setInterval(() => {
            if (ws.readyState === ws.OPEN) {
                ws.ping();
            }
        }, 30000);

        ws.on('message', (message) => {
            try {
                // Handle incoming messages if needed
                logger.debug('WebSocket message received:', message.toString());
            } catch (error) {
                logger.error('WebSocket message error:', error);
            }
        });

        ws.on('close', () => {
            logger.info('WebSocket client disconnected');
            clients.delete(ws);
            clearInterval(pingInterval);
        });

        ws.on('error', (error) => {
            logger.error('WebSocket error:', error);
            clients.delete(ws);
            clearInterval(pingInterval);
        });
    });

    // Start status broadcast interval
    setInterval(() => {
        broadcastStatusUpdate();
    }, 10000); // Every 10 seconds

    logger.info('WebSocket server initialized');
}

function sendStatusUpdate(ws) {
    try {
        const activeIssues = Array.from(systemState.issues.values()).filter(i => !i.resolved);
        const criticalIssues = activeIssues.filter(i => i.severity === 'critical');

        const cpuUsage = os.loadavg()[0] / os.cpus().length * 100;
        const totalMem = os.totalmem();
        const freeMem = os.freemem();
        const memUsage = ((totalMem - freeMem) / totalMem) * 100;

        const sessionSummary = systemState.getSessionSummary();

        const message = {
            type: 'status_update',
            data: {
                system_metrics: {
                    cpu: Math.round(cpuUsage * 100) / 100,
                    memory: Math.round(memUsage * 100) / 100,
                    disk: 0
                },
                issues: {
                    active: activeIssues.length,
                    total: systemState.issues.size,
                    critical: criticalIssues.length
                },
                session: {
                    id: systemState.currentSessionId,
                    ai_interactions: sessionSummary.ai_interactions || 0,
                    rules_available: Boolean(systemState.actionRules),
                    last_ai_call: sessionSummary.ai_token_usage || {},
                    ai_tokens_total: sessionSummary.ai_tokens_total || 0
                }
            }
        };

        if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify(message));
        }
    } catch (error) {
        logger.error('Failed to send status update:', error);
    }
}

function broadcastStatusUpdate() {
    clients.forEach(client => {
        sendStatusUpdate(client);
    });
}

export function broadcastActivity(data) {
    const message = {
        type: 'activity',
        data
    };

    clients.forEach(client => {
        if (client.readyState === client.OPEN) {
            try {
                client.send(JSON.stringify(message));
            } catch (error) {
                logger.error('Failed to broadcast activity:', error);
            }
        }
    });
}

export function broadcastIssues(issues) {
    const message = {
        type: 'recent_issues',
        issues: issues.map(i => i.toJSON())
    };

    clients.forEach(client => {
        if (client.readyState === client.OPEN) {
            try {
                client.send(JSON.stringify(message));
            } catch (error) {
                logger.error('Failed to broadcast issues:', error);
            }
        }
    });
}