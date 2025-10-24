import express from 'express';
import systemState from '../models/systemState.js';

const router = express.Router();

// Get session logs
router.get('/logs', (req, res) => {
    try {
        const { limit = 200, session_id } = req.query;
        const sessionId = session_id || systemState.currentSessionId;

        const session = systemState.sessions.get(sessionId);
        if (!session) {
            return res.json({ logs: [], count: 0, session_id: sessionId });
        }

        const entries = session.taskHistory.slice(-parseInt(limit));

        res.json({
            logs: entries,
            count: entries.length,
            session_id: sessionId
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

export default router;