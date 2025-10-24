import express from 'express';
import systemState from '../models/systemState.js';

const router = express.Router();

// Create new session
router.post('/session/new', (req, res) => {
    try {
        const newSessionId = systemState.createNewSession();
        res.json({
            success: true,
            session_id: newSessionId,
            message: 'New session created'
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Switch to existing session
router.post('/session/switch/:sessionId', (req, res) => {
    try {
        const { sessionId } = req.params;
        systemState.switchSession(sessionId);
        res.json({
            success: true,
            session_id: sessionId,
            message: 'Session switched'
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// List all sessions
router.get('/session/list', (req, res) => {
    try {
        const sessions = [];

        for (const [sessionId, sessionData] of systemState.sessions.entries()) {
            const summary = systemState.getSessionSummary(sessionId);
            sessions.push({
                session_id: sessionId,
                session_start: sessionData.sessionStart.toISOString(),
                ai_interactions: summary.ai_interactions || 0,
                is_current: sessionId === systemState.currentSessionId
            });
        }

        res.json({
            sessions,
            current_session: systemState.currentSessionId
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

export default router;