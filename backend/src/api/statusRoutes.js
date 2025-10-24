import express from 'express';
import os from 'os';
import disk from 'diskusage';
import systemState from '../models/systemState.js';

const router = express.Router();

// Get system status
router.get('/status', (req, res) => {
    try {
        const activeIssues = Array.from(systemState.issues.values()).filter(i => !i.resolved);
        const criticalIssues = activeIssues.filter(i => i.severity === 'critical');
        const sessionSummary = systemState.getSessionSummary();

        const cpuUsage = os.loadavg()[0] / os.cpus().length * 100;
        const totalMem = os.totalmem();
        const freeMem = os.freemem();
        const memUsage = ((totalMem - freeMem) / totalMem) * 100;

        // Disk usage
        let diskUsage = 0;
        try {
            const d = disk.checkSync('/');
            diskUsage = ((d.total - d.free) / d.total) * 100;
        } catch (err) {
            // ignore
        }

        res.json({
            status: 'healthy',
            timestamp: new Date().toISOString(),
            session_id: systemState.currentSessionId,
            mode: 'ai_first_with_rules_reference',
            monitor: {
                is_running: true
            },
            issues: {
                total: systemState.issues.size,
                active: activeIssues.length,
                critical: criticalIssues.length
            },
            system_metrics: {
                cpu: Math.round(cpuUsage * 100) / 100,
                memory: Math.round(memUsage * 100) / 100,
                disk: Math.round(diskUsage * 100) / 100
            },
            ai_metrics: {
                interactions: sessionSummary.ai_interactions || 0,
                rules_available: Boolean(systemState.actionRules),
                mode: 'primary_with_optional_reference',
                last_ai_call: sessionSummary.ai_token_usage || {},
                ai_tokens_total: sessionSummary.ai_tokens_total || 0
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Health check
router.get('/health', (req, res) => {
    res.json({
        status: 'healthy',
        service: '360° System Monitor AI Agent',
        version: '4.0.0',
        mode: 'ai_first_with_optional_rules',
        timestamp: new Date().toISOString(),
        session_id: systemState.currentSessionId,
        ai_enabled: true,
        rules_available: Boolean(systemState.actionRules)
    });
});

// Test endpoint
router.get('/test', (req, res) => {
    res.json({
        success: true,
        message: 'API is working!'
    });
});

// Config endpoint
router.get('/config', (req, res) => {
    res.json({
        auto_refresh_interval: process.env.AUTO_REFRESH_INTERVAL || 600000
    });
});

export default router;