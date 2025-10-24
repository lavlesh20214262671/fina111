export class SystemIssue {
    constructor({
        id,
        category,
        issueType,
        severity,
        description,
        data = {},
        timestamp = new Date(),
        resolved = false,
        recommendations = [],
        testCaseId = ''
    }) {
        this.id = id;
        this.category = category;
        this.issueType = issueType;
        this.severity = severity;
        this.description = description;
        this.data = data;
        this.timestamp = timestamp;
        this.resolved = resolved;
        this.recommendations = recommendations;
        this.testCaseId = testCaseId;
    }

    toJSON() {
        return {
            id: this.id,
            category: this.category,
            type: this.issueType,
            severity: this.severity,
            description: this.description,
            data: this.data,
            timestamp: this.timestamp.toISOString(),
            resolved: this.resolved,
            recommendations: this.recommendations,
            test_case_id: this.testCaseId
        };
    }
}

export class RemediationAction {
    constructor({
        id,
        issueId,
        actionType,
        description,
        commands = [],
        riskLevel,
        requiresApproval,
        status = 'pending',
        result = null,
        metadata = {}
    }) {
        this.id = id;
        this.issueId = issueId;
        this.actionType = actionType;
        this.description = description;
        this.commands = commands;
        this.riskLevel = riskLevel;
        this.requiresApproval = requiresApproval;
        this.status = status;
        this.result = result;
        this.metadata = metadata;
    }

    toJSON() {
        return {
            id: this.id,
            issue_id: this.issueId,
            action_type: this.actionType,
            description: this.description,
            commands: this.commands,
            risk_level: this.riskLevel,
            requires_approval: this.requiresApproval,
            status: this.status,
            result: this.result,
            metadata: this.metadata
        };
    }
}

export class Step {
    constructor({
        stepId,
        command,
        result = null,
        status = 'pending',
        requiresApproval = false,
        approved = null,
        startedAt = null,
        completedAt = null,
        previousStepId = null
    }) {
        this.stepId = stepId;
        this.command = command;
        this.result = result;
        this.status = status;
        this.requiresApproval = requiresApproval;
        this.approved = approved;
        this.startedAt = startedAt;
        this.completedAt = completedAt;
        this.previousStepId = previousStepId;
    }

    toJSON() {
        return {
            step_id: this.stepId,
            command: this.command,
            result: this.result,
            status: this.status,
            requires_approval: this.requiresApproval,
            approved: this.approved,
            started_at: this.startedAt ? this.startedAt.toISOString() : null,
            completed_at: this.completedAt ? this.completedAt.toISOString() : null,
            previous_step_id: this.previousStepId
        };
    }
}

export class Task {
    constructor({
        taskId,
        sessionId,
        prompt,
        status = 'new',
        createdAt = new Date(),
        completedAt = null,
        commandHistory = [],
        resultsHistory = [],
        steps = []
    }) {
        this.taskId = taskId;
        this.sessionId = sessionId;
        this.prompt = prompt;
        this.status = status;
        this.createdAt = createdAt;
        this.completedAt = completedAt;
        this.commandHistory = commandHistory;
        this.resultsHistory = resultsHistory;
        this.steps = steps;
    }

    toJSON() {
        return {
            task_id: this.taskId,
            session_id: this.sessionId,
            prompt: this.prompt,
            status: this.status,
            created_at: this.createdAt.toISOString(),
            completed_at: this.completedAt ? this.completedAt.toISOString() : null,
            command_history: this.commandHistory,
            results_history: this.resultsHistory,
            steps: this.steps.map(s => s.toJSON ? s.toJSON() : s)
        };
    }
}

export class SessionActivity {
    constructor({
        activityId,
        sessionId,
        timestamp = new Date(),
        activityType,
        description,
        details = {},
        taskId = null,
        commandHistory = [],
        requiresApproval = false,
        approved = false
    }) {
        this.activityId = activityId;
        this.sessionId = sessionId;
        this.timestamp = timestamp;
        this.activityType = activityType;
        this.description = description;
        this.details = details;
        this.taskId = taskId;
        this.commandHistory = commandHistory;
        this.requiresApproval = requiresApproval;
        this.approved = approved;
    }

    toJSON() {
        return {
            activity_id: this.activityId,
            session_id: this.sessionId,
            task_id: this.taskId,
            timestamp: this.timestamp.toISOString(),
            activity_type: this.activityType,
            description: this.description,
            details: this.details,
            command_history: this.commandHistory,
            requires_approval: this.requiresApproval,
            approved: this.approved
        };
    }
}