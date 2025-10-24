import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import systemState from '../models/systemState.js';
import logger from '../utils/logger.js';

const router = express.Router();

// Import watcher dynamically when first needed
let watcherSystemPromise = null;
const getWatcherSystem = async () => {
    if (!watcherSystemPromise) {
        watcherSystemPromise = (async () => {
            const watcherModule = await import('../../../watcher/src/index.js');
            const watcherExport = watcherModule.default || watcherModule.WatcherSystem;

            if (!watcherExport) {
                throw new Error('Watcher module failed to load');
            }

            const watcherInstance = typeof watcherExport.runComprehensiveScan === 'function'
                ? watcherExport
                : new watcherModule.WatcherSystem();

            if (!watcherInstance.systemState) {
                if (typeof watcherInstance.setSystemState === 'function') {
                    watcherInstance.setSystemState(systemState);
                } else {
                    watcherInstance.systemState = systemState;
                }
            }

            if (typeof watcherInstance.startScheduler === 'function' && !watcherInstance.isRunning) {
                watcherInstance.startScheduler(true);
            }

            return watcherInstance;
        })().catch((error) => {
            watcherSystemPromise = null;
            throw error;
        });
    }

    return watcherSystemPromise;
};

// Run full scan
router.post('/scan/full', async (req, res) => {
    try {
        logger.info('🔍 Starting 360° AI scan via API');

        const watcher = await getWatcherSystem();
        const scanResults = await watcher.runComprehensiveScan();

        const categories = scanResults.categories || scanResults.checks || {};
        let issuesCreated = 0;

        for (const [category, result] of Object.entries(categories)) {
            let issuesList = [];

            if (typeof result === 'object' && result !== null) {
                issuesList = result.issues || result.findings || [];
            }

            if (issuesList.length > 0) {
                for (const issueData of issuesList) {
                    const { SystemIssue } = await import('../models/dataModels.js');
                    const issue = new SystemIssue({
                        id: uuidv4(),
                        category,
                        issueType: issueData.type || issueData.issue_type || 'unknown',
                        severity: issueData.severity || 'warning',
                        description: issueData.description || issueData.msg || '',
                        data: issueData.data || {},
                        timestamp: new Date()
                    });

                    systemState.addIssue(issue);
                    issuesCreated++;
                }
            }
        }

        systemState.logScanCompletion(scanResults);

        res.json({
            success: true,
            scan_id: uuidv4(),
            session_id: systemState.currentSessionId,
            timestamp: new Date().toISOString(),
            issues_detected: issuesCreated,
            mode: 'ai_processed_with_rules_reference',
            message: 'Scan completed - AI processing issues with optional rules reference'
        });
    } catch (error) {
        logger.error('Scan failed:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Start background scan
router.post('/scan/background', async (req, res) => {
    try {
        const watcher = await getWatcherSystem();
        const result = await watcher.startBackgroundScan();
        res.json(result);
    } catch (error) {
        logger.error('Failed to start background scan:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Get scan status
router.get('/scan/status', async (req, res) => {
    try {
        const watcher = await getWatcherSystem();
        const status = await watcher.getScanStatus();
        res.json({ status });
    } catch (error) {
        logger.error('Failed to get scan status:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

export default router;