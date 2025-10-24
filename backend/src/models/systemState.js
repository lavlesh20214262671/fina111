import { v4 as uuidv4 } from 'uuid';
import fs from 'fs';
import path from 'path';
import yaml from 'yaml';
import logger from '../utils/logger.js';
import { Task, Step } from './dataModels.js';

const DANGEROUS_COMMANDS = [
    'rm', 'rmdir', 'dd', 'mkfs', 'mkswap', 'o+w', 'chmod', 'chown',
    'sudo rm', 'sudo rmdir', 'sudo dd', 'sudo mkfs', 'sudo mkswap',
    'systemctl', 'sudo systemctl', 'service ', 'sudo service',
    'kill ', 'pkill', 'shutdown', 'reboot'
];

class SystemState {
    constructor() {
        this.issues = new Map();
        this.actions = new Map();
        this.executionLogs = [];
        this.scanHistory = [];
        this.issueListeners = [];
        this.actionListeners = [];

        // Session management
        this.sessions = new Map();
        this.currentSessionId = uuidv4();

        // Configuration
        this.actionRules = null;
        this.dangerousCommands = DANGEROUS_COMMANDS;

        // Ensure there is always an active session when the service starts
        this.initializeSession(this.currentSessionId);
        logger.info(`🆕 New Session Started: ${this.currentSessionId}`);
    }

    async init() {
        await this.loadActionRules();
    }

    loadActionRules() {
        const candidatePaths = [
            path.resolve(process.cwd(), 'action_rules.yaml'),
            path.resolve(process.cwd(), '..', 'action_rules.yaml'),
            path.resolve(process.cwd(), '..', '..', 'action_rules.yaml')
        ];

        for (const candidate of candidatePaths) {
            if (fs.existsSync(candidate)) {
                try {
                    const rulesContent = fs.readFileSync(candidate, 'utf8');
                    this.actionRules = yaml.parse(rulesContent) || {};
                    logger.info(`✅ Action rules loaded from ${candidate}`);
                    return;
                } catch (error) {
                    logger.warn(`Failed parsing action rules at ${candidate}:`, error.message);
                }
            }
        }

        logger.info('📋 No action_rules.yaml found - AI will work without reference');
        this.actionRules = {};
    }

    initializeSession(sessionId) {
        this.sessions.set(sessionId, {
            sessionId,
            createdAt: new Date(),
            sessionStart: new Date(),
            tasks: new Map(),
            currentTaskId: null,
            taskHistory: [],
            aiConversationHistory: [],
            performanceMetrics: {
                scansCompleted: 0,
                issuesFound: 0,
                actionsExecuted: 0,
                successfulFixes: 0,
                failedActions: 0,
                aiInteractions: 0,
                aiTokensTotal: 0
            },
            lastAiCall: {}
        });
        logger.info(`Initialized new session ${sessionId}`);
    }

    createTaskForIssue(issue, prompt = '') {
        const session = this.sessions.get(this.currentSessionId);
        const taskId = uuidv4();

        const task = new Task({
            taskId,
            sessionId: this.currentSessionId,
            prompt: prompt || issue.description,
            status: 'new',
            createdAt: new Date(),
            commandHistory: [],
            resultsHistory: [],
            steps: []
        });

        session.tasks.set(taskId, task);
        session.currentTaskId = taskId;

        session.taskHistory.push({
            timestamp: new Date().toISOString(),
            taskType: 'task_start',
            description: `Started new task for issue: ${issue.description}`,
            sessionId: this.currentSessionId,
            taskId
        });

        return taskId;
    }

    addStepToTask(taskId, command, requiresApproval = false, previousStepId = null) {
        const session = this.sessions.get(this.currentSessionId);
        const task = session.tasks.get(taskId);
        const stepId = uuidv4();

        const step = new Step({
            stepId,
            command,
            requiresApproval,
            previousStepId,
            startedAt: new Date()
        });

        task.steps.push(step);
        return stepId;
    }

    updateStepStatus(taskId, stepId, status, result = null, approved = null) {
        const session = this.sessions.get(this.currentSessionId);
        const task = session.tasks.get(taskId);

        const step = task.steps.find(s => s.stepId === stepId);
        if (step) {
            step.status = status;
            if (result !== null) step.result = result;
            if (approved !== null) step.approved = approved;
            if (['executed', 'completed'].includes(status)) {
                step.completedAt = new Date();
            }
        }
    }

    getFullContextForAI(taskId) {
        const session = this.sessions.get(this.currentSessionId);
        const task = session.tasks.get(taskId);

        const previousSessions = Array.from(this.sessions.entries())
            .filter(([sid]) => sid !== this.currentSessionId)
            .map(([sid, s]) => ({
                sessionId: s.sessionId,
                createdAt: s.createdAt,
                taskHistory: s.taskHistory
            }));

        return {
            session: {
                sessionId: session.sessionId,
                createdAt: session.createdAt,
                taskHistory: session.taskHistory
            },
            task: task.toJSON(),
            steps: task.steps.map(s => s.toJSON()),
            previousSessions
        };
    }

    addIssue(issue) {
        if (!issue) {
            return null;
        }

        // Normalise common fields
        const category = issue.category || 'uncategorized';
        const issueType = issue.issueType || issue.type || 'general';
        const description = issue.description || '';
        const severity = this.#normaliseSeverity(issue.severity || 'info');

        // If we only have informational telemetry, log it instead of storing a new issue
        if (severity === 'info' && category === 'SimNode') {
            this.logTask('telemetry', `${category}: ${description}`);
            return null;
        }

        const existing = this.#findExistingIssue(category, issueType, description);

        if (existing) {
            const existingSeverity = this.#normaliseSeverity(existing.severity || 'info');
            if (this.#severityWeight(severity) > this.#severityWeight(existingSeverity)) {
                existing.severity = issue.severity || severity;
            }

            if (issue.data) {
                existing.data = issue.data;
            }

            if (issue.recommendations?.length) {
                existing.recommendations = issue.recommendations;
            }

            if (issue.testCaseId || issue.test_case_id) {
                existing.testCaseId = issue.testCaseId || issue.test_case_id;
            }

            existing.timestamp = issue.timestamp instanceof Date
                ? issue.timestamp
                : new Date(issue.timestamp || Date.now());

            return existing.id;
        }

        const newIssue = issue;
        if (!newIssue.id) {
            newIssue.id = uuidv4();
        }

        if (!(newIssue.timestamp instanceof Date)) {
            newIssue.timestamp = new Date(newIssue.timestamp || Date.now());
        }

        newIssue.category = category;
        newIssue.issueType = issueType;
        newIssue.severity = issue.severity || severity;

        this.issues.set(newIssue.id, newIssue);

        const session = this.sessions.get(this.currentSessionId);
        session.performanceMetrics.issuesFound++;

        this.logTask('issue_detected', `New issue: ${newIssue.description}`);
        logger.info(`📍 Issue: ${newIssue.description}`);

        // Notify listeners
        this.issueListeners.forEach(listener => {
            try {
                listener(newIssue);
            } catch (err) {
                logger.error('Issue listener failed:', err);
            }
        });

        return newIssue.id;
    }

    #findExistingIssue(category, issueType, description) {
        for (const existing of this.issues.values()) {
            if (existing.resolved) {
                continue;
            }

            const existingCategory = existing.category || 'uncategorized';
            const existingType = existing.issueType || existing.type || 'general';
            const existingDescription = existing.description || '';

            if (existingCategory === category && existingType === issueType && existingDescription === description) {
                return existing;
            }
        }
        return null;
    }

    #normaliseSeverity(severity) {
        if (!severity) return 'info';
        const lowered = String(severity).toLowerCase();
        switch (lowered) {
            case 'critical':
            case 'high':
            case 'medium':
            case 'low':
            case 'warning':
            case 'info':
                return lowered;
            case 'severe':
                return 'critical';
            default:
                return lowered;
        }
    }

    #severityWeight(severity) {
        switch (this.#normaliseSeverity(severity)) {
            case 'critical':
                return 5;
            case 'high':
                return 4;
            case 'medium':
            case 'warning':
                return 3;
            case 'low':
                return 2;
            case 'info':
            default:
                return 1;
        }
    }

    addAction(action) {
        this.actions.set(action.id, action);
        this.logTask('action_created', `Action: ${action.description}`);
    }

    notifyActionCompleted(action, result) {
        this.actionListeners.forEach(listener => {
            try {
                listener(action, result);
            } catch (err) {
                logger.error('Action listener failed:', err);
            }
        });
    }

    rejectAction(actionId, reason = '') {
        const action = this.actions.get(actionId);
        if (!action) return false;

        action.status = 'rejected';
        action.requiresApproval = false;
        action.result = {
            status: 'rejected',
            reason,
            timestamp: new Date().toISOString()
        };

        const summary = `Action rejected: ${action.description}${reason ? ` (reason: ${reason})` : ''}`;
        this.logTask('action_rejected', summary);
        return true;
    }

    markIssueResolved(issueId, note = '') {
        const issue = this.issues.get(issueId);
        if (!issue) return;

        if (!issue.resolved) {
            issue.resolved = true;
            const summary = note || `Resolved issue: ${issue.description}`;
            this.logTask('issue_resolved', summary);
        }
    }

    logExecution(logEntry) {
        this.executionLogs.push(logEntry);
        const session = this.sessions.get(this.currentSessionId);
        session.performanceMetrics.actionsExecuted++;

        if (logEntry.success) {
            session.performanceMetrics.successfulFixes++;
        } else {
            session.performanceMetrics.failedActions++;
        }
    }

    logScanCompletion(scanResults) {
        this.scanHistory.push({
            timestamp: new Date().toISOString(),
            sessionId: this.currentSessionId,
            results: scanResults
        });

        const session = this.sessions.get(this.currentSessionId);
        session.performanceMetrics.scansCompleted++;
        this.logTask('scan_completed', 'Scan completed');
    }

    logTask(taskType, description) {
        const session = this.sessions.get(this.currentSessionId);
        const taskEntry = {
            timestamp: new Date().toISOString(),
            taskType,
            description,
            sessionId: this.currentSessionId
        };

        session.taskHistory.push(taskEntry);

        // Keep only last 1000 entries
        if (session.taskHistory.length > 1000) {
            session.taskHistory = session.taskHistory.slice(-1000);
        }
    }

    commandRequiresApproval(command) {
        if (!command) return false;
        const lowerCmd = command.toLowerCase().trim();
        return this.dangerousCommands.some(dangerous => lowerCmd.includes(dangerous));
    }

    addAiInteraction(role, content, sessionId = null) {
        const sid = sessionId || this.currentSessionId;
        const session = this.sessions.get(sid);

        if (!session) {
            this.initializeSession(sid);
            return this.addAiInteraction(role, content, sid);
        }

        session.aiConversationHistory.push({
            role,
            content,
            timestamp: new Date().toISOString()
        });

        // Keep only last 50 interactions
        if (session.aiConversationHistory.length > 50) {
            session.aiConversationHistory = session.aiConversationHistory.slice(-50);
        }

        session.performanceMetrics.aiInteractions++;
    }

    recordAiUsage(usage, sessionId = null) {
        const sid = sessionId || this.currentSessionId;
        const session = this.sessions.get(sid);

        if (!session) return;

        try {
            const promptTokens = parseInt(usage?.prompt_tokens || 0) || 0;
            const completionTokens = parseInt(usage?.completion_tokens || 0) || 0;
            const totalTokens = parseInt(usage?.total_tokens || (promptTokens + completionTokens)) || 0;

            session.lastAiCall = {
                prompt_tokens: promptTokens,
                completion_tokens: completionTokens,
                total_tokens: totalTokens,
                timestamp: new Date().toISOString()
            };

            session.performanceMetrics.aiTokensTotal += totalTokens;
        } catch (err) {
            logger.warn('Failed to record AI usage:', err);
        }
    }

    getAiConversationHistory(sessionId = null) {
        const sid = sessionId || this.currentSessionId;
        const session = this.sessions.get(sid);
        return session?.aiConversationHistory || [];
    }

    createNewSession() {
        const newSessionId = uuidv4();
        this.initializeSession(newSessionId);
        this.currentSessionId = newSessionId;
        logger.info(`🆕 Created new session: ${newSessionId}`);
        return newSessionId;
    }

    switchSession(sessionId) {
        if (this.sessions.has(sessionId)) {
            this.currentSessionId = sessionId;
            logger.info(`🔄 Switched to session: ${sessionId}`);
        } else {
            logger.warn(`Session ${sessionId} not found, creating new one`);
            this.createNewSession();
        }
    }

    registerIssueListener(callback) {
        if (callback && !this.issueListeners.includes(callback)) {
            this.issueListeners.push(callback);
        }
    }

    registerActionListener(callback) {
        if (callback && !this.actionListeners.includes(callback)) {
            this.actionListeners.push(callback);
        }
    }

    getSessionSummary(sessionId = null) {
        const sid = sessionId || this.currentSessionId;
        const session = this.sessions.get(sid);

        if (!session) return {};

        const activeIssues = Array.from(this.issues.values()).filter(i => !i.resolved);
        const pendingActions = Array.from(this.actions.values()).filter(a => a.status === 'pending');
        const completedActions = Array.from(this.actions.values()).filter(a => a.status === 'completed');

        const metrics = session.performanceMetrics;
        const successRate = metrics.actionsExecuted > 0
            ? ((metrics.successfulFixes / metrics.actionsExecuted) * 100).toFixed(1)
            : 0;

        return {
            session_id: sid,
            session_start: session.sessionStart.toISOString(),
            session_duration: new Date() - session.sessionStart,
            performance: metrics,
            ai_token_usage: session.lastAiCall,
            ai_tokens_total: metrics.aiTokensTotal,
            current_state: {
                active_issues: activeIssues.length,
                total_issues: this.issues.size,
                pending_actions: pendingActions.length,
                completed_actions: completedActions.length,
                success_rate: parseFloat(successRate)
            },
            ai_interactions: metrics.aiInteractions
        };
    }

    getCurrentSession() {
        return this.sessions.get(this.currentSessionId);
    }
}

// Export singleton instance
export default new SystemState();