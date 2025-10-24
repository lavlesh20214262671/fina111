import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import systemState from '../models/systemState.js';
import logger from '../utils/logger.js';
import net from 'net';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);
const router = express.Router();

const A_PORT = parseInt(process.env.A_PORT || 5000);
const B_PORT = parseInt(process.env.B_PORT || 5001);
const API_BASE_URL = process.env.FRONTEND_URL || 'http://127.0.0.1:8000';
const ACTION_TIMEOUT = parseInt(process.env.SIM_ACTION_TIMEOUT || 15000);

// Check if port is open
function isPortOpen(host, port, timeout = 500) {
    return new Promise((resolve) => {
        const socket = new net.Socket();
        socket.setTimeout(timeout);
        socket.on('connect', () => {
            socket.destroy();
            resolve(true);
        });
        socket.on('timeout', () => {
            socket.destroy();
            resolve(false);
        });
        socket.on('error', () => {
            resolve(false);
        });
        socket.connect(port, host);
    });
}

// Safe kill process on specific port without affecting current process
async function killProcessOnPort(port) {
    try {
        // Use lsof to find the PID using the port and kill only that specific process
        const { stdout } = await execAsync(`lsof -ti:${port}`);
        const pids = stdout.trim().split('\n').filter(pid => pid && pid !== String(process.pid));

        let killedPids = [];
        for (const pid of pids) {
            if (pid && pid !== String(process.pid)) {
                try {
                    await execAsync(`kill -9 ${pid}`);
                    killedPids.push(pid);
                    logger.info(`Successfully killed process ${pid} on port ${port}`);
                } catch (killError) {
                    logger.warn(`Failed to kill process ${pid}: ${killError.message}`);
                }
            }
        }

        if (killedPids.length > 0) {
            logger.info(`Killed processes on port ${port}: ${killedPids.join(', ')}`);
            return true;
        } else {
            logger.info(`No foreign processes found on port ${port} (only current process)`);
            return false;
        }
    } catch (error) {
        // If lsof fails, it means no process is using the port
        logger.info(`No process found on port ${port} (or no permission): ${error.message}`);
        return false;
    }
}

// Call sim A
router.get('/sim/a', async (req, res) => {
    const url = `http://127.0.0.1:${A_PORT}/api/sim/a`;

    if (!await isPortOpen('127.0.0.1', A_PORT)) {
        logger.info('call_sim_a: port not open -> service not running');
        return res.status(503).json({ error: 'A not running' });
    }

    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), ACTION_TIMEOUT);

        const start = Date.now();
        const response = await fetch(url, { signal: controller.signal });
        const duration = (Date.now() - start) / 1000;
        clearTimeout(timeout);

        const data = await response.json();
        logger.info(`call_sim_a: 200 OK (duration=${duration.toFixed(2)}s)`);

        systemState.logTask('sim_check', `A responded in ${duration.toFixed(2)}s`);

        res.json(data);
    } catch (error) {
        logger.warn('call_sim_a: failed or timed out:', error.message);

        const { SystemIssue } = await import('../models/dataModels.js');
        const issue = new SystemIssue({
            id: uuidv4(),
            category: 'SimNode',
            issueType: 'A_unresponsive',
            severity: 'critical',
            description: `A did not respond within ${ACTION_TIMEOUT / 1000}s: ${error.message}`,
            data: { error: error.message },
            timestamp: new Date(),
            testCaseId: 'SIM-A'
        });
        systemState.addIssue(issue);

        res.status(500).json({ error: `A unhealthy: ${error.message}` });
    }
});

// Call sim B with safe auto-kill on timeout
router.get('/sim/b', async (req, res) => {
    const mode = req.query.mode || 'loop';
    const url = `http://127.0.0.1:${B_PORT}/api/sim/b?mode=${mode}`;

    if (!await isPortOpen('127.0.0.1', B_PORT)) {
        logger.info('call_sim_b: port not open -> service not running');
        return res.status(503).json({ error: 'B not running' });
    }

    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), ACTION_TIMEOUT);

        const start = Date.now();
        const response = await fetch(url, { signal: controller.signal });
        const duration = (Date.now() - start) / 1000;
        clearTimeout(timeout);

        const data = await response.json();
        logger.info(`call_sim_b: 200 OK (duration=${duration.toFixed(2)}s)`);

        systemState.logTask('sim_check', `B responded in ${duration.toFixed(2)}s`);

        res.json(data);
    } catch (error) {
        logger.warn('call_sim_b: failed or timed out, attempting to kill B process...');

        // Safe auto-kill B when it times out
        const killSuccess = await killProcessOnPort(B_PORT);

        const { SystemIssue } = await import('../models/dataModels.js');
        const issue = new SystemIssue({
            id: uuidv4(),
            category: 'SimNode',
            issueType: 'B_unresponsive_killed',
            severity: 'critical',
            description: `B did not respond within ${ACTION_TIMEOUT / 1000}s. Auto-kill attempted: ${killSuccess ? 'SUCCESS' : 'FAILED'}`,
            data: {
                error: error.message,
                killSuccess,
                timeout: ACTION_TIMEOUT,
                bPort: B_PORT
            },
            timestamp: new Date(),
            testCaseId: 'SIM-B'
        });
        systemState.addIssue(issue);

        res.status(500).json({
            error: `B unhealthy: ${error.message}`,
            action: `Auto-kill attempted on port ${B_PORT}`,
            killSuccess,
            message: killSuccess ? 'B process was terminated' : 'B process may still be running'
        });
    }
});

// Controller C - health check both A and B in parallel
router.post('/sim/c', async (req, res) => {
    logger.info('Controller C health check started');
    const actions = [];
    const health = {};

    const checks = [
        { role: 'A', port: A_PORT },
        { role: 'B', port: B_PORT }
    ];

    // Run A and B checks in parallel
    const checkPromises = checks.map(async ({ role, port }) => {
        const running = await isPortOpen('127.0.0.1', port);

        if (!running) {
            logger.info(`Controller: ${role} not running on port ${port}`);
            health[role] = { running: false, healthy: null, pid: null };
            actions.push(`${role} not running`);
            return;
        }

        try {
            const endpoint = role === 'A' ? '/api/sim/a' : '/api/sim/b?mode=loop';
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), ACTION_TIMEOUT);

            const start = Date.now();
            const response = await fetch(`${API_BASE_URL}${endpoint}`, {
                signal: controller.signal
            });
            const duration = (Date.now() - start) / 1000;
            clearTimeout(timeout);

            const data = await response.json();

            health[role] = {
                running: true,
                healthy: true,
                duration,
                response: data
            };
            actions.push(`${role} OK (dur=${duration.toFixed(2)}s)`);
            logger.info(`Controller: ${role} OK (dur=${duration.toFixed(2)}s)`);

            systemState.logTask('sim_check', `${role} responded in ${duration.toFixed(2)}s`);

        } catch (error) {
            logger.warn(`Controller: ${role} unresponsive:`, error.message);

            // Auto-kill only B when unresponsive
            let killSuccess = false;
            if (role === 'B') {
                killSuccess = await killProcessOnPort(port);
                actions.push(`B unresponsive - auto-kill: ${killSuccess ? 'SUCCESS' : 'FAILED'}`);
            } else {
                // For A, just log that it timed out (shouldn't happen since A takes only 5s)
                actions.push(`A unresponsive within ${ACTION_TIMEOUT / 1000}s (unexpected)`);
            }

            health[role] = {
                running: true,
                healthy: false,
                error: error.message,
                killed: role === 'B' ? killSuccess : undefined
            };

            const { SystemIssue } = await import('../models/dataModels.js');
            const issue = new SystemIssue({
                id: uuidv4(),
                category: 'SimNode',
                issueType: `${role}_unresponsive${role === 'B' && killSuccess ? '_killed' : ''}`,
                severity: role === 'B' ? 'critical' : 'warning',
                description: `${role} did not respond within ${ACTION_TIMEOUT / 1000}s${role === 'B' && killSuccess ? ' and was automatically killed' : ''}`,
                data: {
                    error: error.message,
                    autoKilled: role === 'B',
                    killSuccess: role === 'B' ? killSuccess : undefined
                },
                timestamp: new Date(),
                testCaseId: `SIM-${role}`
            });
            systemState.addIssue(issue);
        }
    });

    // Wait for all checks to complete (max 15 seconds)
    await Promise.allSettled(checkPromises);

    const activeIssues = Array.from(systemState.issues.values())
        .filter(i => !i.resolved);

    logger.info(`Controller C health check finished. active_issues=${activeIssues.length}`);

    res.json({
        health,
        actions,
        active_issues_count: activeIssues.length,
        active_issues: activeIssues.map(i => ({
            id: i.id,
            type: i.issueType,
            severity: i.severity,
            desc: i.description
        }))
    });
});

export default router;