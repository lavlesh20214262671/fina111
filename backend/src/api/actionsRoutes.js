import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import systemState from '../models/systemState.js';
import aiService from '../services/aiService.js';
import workflowService from '../services/workflowService.js';
import logger from '../utils/logger.js';

const router = express.Router();

// Process user AI prompt
router.post('/ai/prompt', async (req, res) => {
    try {
        const { prompt, session_id } = req.body;

        if (!prompt) {
            return res.status(400).json({ success: false, error: 'Prompt is required' });
        }

        logger.info('🎯 User prompt received:', prompt);

        const sessionId = session_id || systemState.currentSessionId;

        if (!aiService.aiEnabled) {
            return res.status(503).json({
                success: false,
                error: 'AI services are unavailable'
            });
        }

        // Process in background
        setImmediate(async () => {
            try {
                await processAiPromptInBackground(prompt, sessionId);
            } catch (err) {
                logger.error('Background AI prompt processing failed:', err);
            }
        });

        res.json({
            success: true,
            message: 'AI prompt is being processed in the background.'
        });
    } catch (error) {
        logger.error('User prompt processing failed:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

async function processAiPromptInBackground(prompt, sessionId) {
    logger.info(`Running AI prompt in background for session ${sessionId}`);

    // Create fake issue for tracking
    const { SystemIssue } = await import('../models/dataModels.js');
    const fakeIssue = new SystemIssue({
        id: uuidv4(),
        category: 'ai_prompt',
        issueType: 'user_prompt',
        severity: 'info',
        description: prompt,
        data: {},
        timestamp: new Date()
    });

    const taskId = systemState.createTaskForIssue(fakeIssue, prompt);
    let resolved = false;
    let previousStepId = null;
    let stepNum = 0;

    while (!resolved && stepNum < 10) {
        const context = systemState.getFullContextForAI(taskId);
        const actionPlan = await aiService.generateActionsFromPrompt(prompt, sessionId, context);

        for (const cmd of actionPlan.commands) {
            const requiresApproval = actionPlan.requires_approval || systemState.commandRequiresApproval(cmd);
            const stepId = systemState.addStepToTask(taskId, cmd, requiresApproval, previousStepId);
            previousStepId = stepId;

            const { RemediationAction } = await import('../models/dataModels.js');
            const action = new RemediationAction({
                id: uuidv4(),
                issueId: fakeIssue.id,
                actionType: 'ai_prompt',
                description: `AI response to prompt: ${prompt.substring(0, 80)}`,
                commands: [cmd],
                riskLevel: actionPlan.risk_assessment || 'medium',
                requiresApproval
            });

            systemState.addAction(action);

            if (requiresApproval) {
                systemState.updateStepStatus(taskId, stepId, 'waiting_approval');
                logger.info('Approval required for AI-generated command:', cmd);
            } else {
                const result = await workflowService.executeAction(action);
                const cmdResult = result.results?.[0] || { command: cmd, success: result.success || false };
                const status = cmdResult.success ? 'executed' : 'failed';
                systemState.updateStepStatus(taskId, stepId, status, cmdResult);
                logger.info('Executed AI prompt command:', cmd);
            }
        }

        resolved = true;
        stepNum++;
    }
}

// Approve and execute action
router.post('/actions/:actionId/approve-and-execute', async (req, res) => {
    try {
        const { actionId } = req.params;
        const action = systemState.actions.get(actionId);

        if (!action) {
            return res.status(404).json({ success: false, error: 'Action not found' });
        }

        if (action.status !== 'pending') {
            return res.status(400).json({
                success: false,
                error: `Action not in pending state (${action.status})`
            });
        }

        action.requiresApproval = false;
        action.status = 'approved';
        systemState.logTask('action_approved_and_executed', `Action approved and queued: ${action.id}`);

        // Execute in background
        setImmediate(async () => {
            try {
                await workflowService.executeAction(action);
            } catch (err) {
                logger.error('Failed to execute approved action:', err);
            }
        });

        res.json({
            success: true,
            message: 'Action approved and execution started',
            action_id: actionId
        });
    } catch (error) {
        logger.error('Approve and execute failed:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Execute action immediately
router.post('/actions/:actionId/execute', async (req, res) => {
    try {
        const { actionId } = req.params;
        const action = systemState.actions.get(actionId);

        if (!action) {
            return res.status(404).json({ success: false, error: 'Action not found' });
        }

        setImmediate(async () => {
            try {
                await workflowService.executeAction(action);
            } catch (err) {
                logger.error('Failed to execute action:', err);
            }
        });

        systemState.logTask('action_execution_started', `Execution started for action: ${action.id}`);

        res.json({
            success: true,
            message: 'Action execution started',
            action_id: actionId
        });
    } catch (error) {
        logger.error('Execute action failed:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Reject action
router.post('/actions/:actionId/reject', async (req, res) => {
    try {
        const { actionId } = req.params;
        const { reason = '' } = req.body;

        const action = systemState.actions.get(actionId);
        if (!action) {
            return res.status(404).json({ success: false, error: 'Action not found' });
        }

        if (action.status !== 'pending') {
            return res.json({
                success: false,
                message: `Action already ${action.status}`,
                action_id: actionId
            });
        }

        if (!systemState.rejectAction(actionId, reason)) {
            return res.status(500).json({ success: false, error: 'Failed to reject action' });
        }

        res.json({
            success: true,
            message: 'Action rejected',
            action_id: actionId,
            reason
        });
    } catch (error) {
        logger.error('Reject action failed:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Get pending actions
router.get('/actions/pending', (req, res) => {
    try {
        const pending = Array.from(systemState.actions.values()).filter(action => {
            if (!action.requiresApproval || action.status !== 'pending') return false;

            // Filter out stale fallback actions
            if (action.commands?.every(cmd => cmd.trim().startsWith("echo 'AI system unavailable"))) {
                return false;
            }

            return true;
        });

        res.json({
            actions: pending.map(a => a.toJSON()),
            count: pending.length
        });
    } catch (error) {
        logger.error('Get pending actions failed:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Get action detail
router.get('/actions/:actionId/detail', (req, res) => {
    try {
        const { actionId } = req.params;
        const action = systemState.actions.get(actionId);

        if (!action) {
            return res.status(404).json({ success: false, error: 'Action not found' });
        }

        res.json({ action: action.toJSON() });
    } catch (error) {
        logger.error('Get action detail failed:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

export default router;