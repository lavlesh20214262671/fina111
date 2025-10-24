import logger from '../utils/logger.js';

const CONTROLLER_INTERVAL = parseInt(process.env.CONTROLLER_INTERVAL || 60) * 1000;
let controllerInterval = null;

export function startControllerLoop() {
    if (controllerInterval) {
        logger.info('Controller loop already running');
        return;
    }

    logger.info(`Controller loop started (interval=${CONTROLLER_INTERVAL / 1000}s)`);

    const runController = async () => {
        try {
            logger.info('[Auto] Running controller C health check...');

            const response = await fetch('http://127.0.0.1:8000/api/sim/c', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' }
            });

            if (response.ok) {
                logger.info(`[Auto] Controller C response: ${response.status}`);
            } else {
                logger.error(`[Auto] Controller C health check failed: ${response.statusText}`);
            }
        } catch (error) {
            logger.error('[Auto] Controller C health check failed:', error.message);
        }
    };

    controllerInterval = setInterval(runController, CONTROLLER_INTERVAL);
}

export function stopControllerLoop() {
    if (controllerInterval) {
        clearInterval(controllerInterval);
        controllerInterval = null;
        logger.info('Controller loop stopped');
    }
}