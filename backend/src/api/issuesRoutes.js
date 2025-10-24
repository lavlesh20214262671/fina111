import express from 'express';
import systemState from '../models/systemState.js';

const router = express.Router();

// Get all issues with filtering
router.get('/issues', (req, res) => {
    try {
        const { severity, category, resolved = 'false' } = req.query;

        let issues = Array.from(systemState.issues.values());

        // Apply filters
        if (severity) {
            issues = issues.filter(i => i.severity === severity);
        }

        if (category) {
            issues = issues.filter(i => i.category && i.category.includes(category));
        }

        if (resolved === 'false') {
            issues = issues.filter(i => !i.resolved);
        }

        res.json({
            issues: issues.map(i => (typeof i.toJSON === 'function' ? i.toJSON() : i)),
            count: issues.length
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Get issue details with actions
router.get('/issues/:issueId', (req, res) => {
    try {
        const { issueId } = req.params;
        const issue = systemState.issues.get(issueId);

        if (!issue) {
            return res.status(404).json({ success: false, error: 'Issue not found' });
        }

        const actions = Array.from(systemState.actions.values()).filter(a => a.issueId === issueId);

        res.json({
            issue: typeof issue.toJSON === 'function' ? issue.toJSON() : issue,
            actions: actions.map(a => (typeof a.toJSON === 'function' ? a.toJSON() : a)),
            action_count: actions.length
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Resolve issue
router.post('/issues/:issueId/resolve', (req, res) => {
    try {
        const { issueId } = req.params;

        if (!systemState.issues.has(issueId)) {
            return res.status(404).json({ success: false, error: 'Issue not found' });
        }

        const issue = systemState.issues.get(issueId);
        issue.resolved = true;

        if (typeof systemState.logTask === 'function') {
            systemState.logTask('issue_resolved', `Resolved issue: ${issue.description}`);
        }

        res.json({
            success: true,
            message: 'Issue marked as resolved'
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

export default router;