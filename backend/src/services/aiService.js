import { v4 as uuidv4 } from 'uuid';
import logger from '../utils/logger.js';
import systemState from '../models/systemState.js';
import { RemediationAction } from '../models/dataModels.js';

class AIOrchestrator {
    constructor() {
        this.modelName = process.env.OLLAMA_MODEL || 'qwen2.5-coder-14b-instruct-q5_k_m';
        this.ollamaHost = process.env.OLLAMA_HOST || 'http://localhost:11434';
        this.aiEnabled = true;
        logger.info(`✅ AI Orchestrator initialized with Ollama model ${this.modelName}`);
    }

    async generateActionsFromIssue(issue, sessionId, context = null) {
        try {
            const systemContext = await this.getSystemContext();
            const sessionHistory = typeof systemState.getAiConversationHistory === 'function'
                ? systemState.getAiConversationHistory(sessionId)
                : [];
            const actionRulesRef = this.getActionRulesReference(issue.category);

            const messages = [
                {
                    role: 'system',
                    content: `You are the authoritative expert Linux system administrator AI. Your assessments and chosen remediation actions are the final decision for this monitoring system. Treat the action rules reference as advisory/context only — do not be constrained by it when your reasoning recommends better, safer, or more targeted actions.

ADDITIONAL GUIDANCE:
ACTION RULES REFERENCE (Advisory):
${actionRulesRef}
NON-INTERACTIVE COMMAND RULES:
- All commands must run to completion without manual input or an interactive TTY.
- If you need system snapshots (e.g. top), force batch mode with "top -b -n 1" and then append other flags.
- Avoid interactive tools entirely (no top without batch flags, htop, watch, less, tail -f, etc.).

Current System Context:
${systemContext}

Respond with valid JSON containing an "actions" array. Output must be raw JSON with no markdown, code fences, or explanatory text.`
                }
            ];

            const contextStr = context ? JSON.stringify(context, null, 2) : '{}';
            messages.push({
                role: 'system',
                content: `SESSION/TASK/STEP HISTORY:\n${contextStr}`
            });

            sessionHistory.slice(-10).forEach(msg => {
                messages.push({
                    role: msg.role || 'user',
                    content: msg.content || ''
                });
            });

            messages.push({
                role: 'user',
                content: `Generate remediation actions for this system issue:

ISSUE:
- Category: ${issue.category}
- Type: ${issue.issueType}
- Severity: ${issue.severity}
- Description: ${issue.description}
- Data: ${JSON.stringify(issue.data)}

Provide actionable commands to investigate or resolve this issue in JSON format:
{
    "actions": [
        {
            "type": "investigate|cleanup|optimize|recovery|security",
            "description": "clear action description",
            "commands": ["command1", "command2"],
            "risk_level": "low|medium|high",
            "requires_approval": true/false
        }
    ]
}

Return ONLY the JSON output. Do not include markdown, code fences, or explanations.`
            });

            if (!this.aiEnabled) {
                logger.warn('AI disabled; returning fallback action for issue', issue.id);
                return [this.createFallbackAction(issue.id)];
            }

            const responseContent = await this.invokeOllama(messages);
            logger.info('RAW AI RESPONSE (issue):', responseContent);

            const resultJson = this.parseJsonPayload(responseContent);

            if (typeof systemState.addAiInteraction === 'function') {
                systemState.addAiInteraction('user', `Issue: ${issue.description}`, sessionId);
                systemState.addAiInteraction('assistant', JSON.stringify(resultJson), sessionId);
            }

            const actions = [];
            for (const actionData of (resultJson.actions || [])) {
                const cmds = this.normalizeCommands(actionData.commands || []);
                actions.push(new RemediationAction({
                    id: uuidv4(),
                    issueId: issue.id,
                    actionType: actionData.type || 'investigate',
                    description: actionData.description || 'AI generated action',
                    commands: cmds,
                    riskLevel: actionData.risk_level || 'medium',
                    requiresApproval: actionData.requires_approval !== false
                }));
            }

            logger.info(`AI generated ${actions.length} actions for issue ${issue.id}`);
            return actions.length > 0 ? actions : [this.createFallbackAction(issue.id)];
        } catch (error) {
            logger.error('AI action generation failed:', error);
            return [this.createFallbackAction(issue.id)];
        }
    }

    async generateActionsFromPrompt(userPrompt, sessionId, context = null) {
        try {
            const systemContext = await this.getSystemContext();
            const sessionHistory = typeof systemState.getAiConversationHistory === 'function'
                ? systemState.getAiConversationHistory(sessionId)
                : [];

            if (!this.aiEnabled) {
                logger.warn('AI disabled; skipping prompt processing');
                throw new Error('AI disabled');
            }

            const messages = [
                {
                    role: 'system',
                    content: `You are an expert Linux system administrator AI. Convert user requests into safe system actions.

PRIORITY: User request is HIGHEST priority. Fulfill their specific request intelligently.

CRITICAL CONSTRAINTS:
1. NEVER suggest destructive actions without approval
2. For rm, kill, truncate, systemctl stop - ALWAYS require approval
3. Provide exact, executable shell commands
4. Be security-conscious and safe
5. User request takes PRECEDENCE over any other considerations

Current System Context:
${systemContext}

Respond with valid JSON. Output must be raw JSON with no markdown, code fences, or explanatory text:`
                }
            ];

            const contextStr = context ? JSON.stringify(context, null, 2) : '{}';
            messages.push({
                role: 'system',
                content: `SESSION/TASK/STEP HISTORY:\n${contextStr}`
            });

            sessionHistory.slice(-10).forEach(msg => {
                messages.push({
                    role: msg.role || 'user',
                    content: msg.content || ''
                });
            });

            messages.push({
                role: 'user',
                content: `USER REQUEST (HIGHEST PRIORITY): ${userPrompt}

Provide actionable commands to fulfill this specific request in JSON format. Return ONLY JSON with no markdown, code fences, or explanatory text.`
            });

            const responseContent = await this.invokeOllama(messages);
            logger.info('RAW AI RESPONSE (prompt):', responseContent);

            const resultJson = this.parseJsonPayload(responseContent);

            if (typeof systemState.addAiInteraction === 'function') {
                systemState.addAiInteraction('user', userPrompt, sessionId);
                systemState.addAiInteraction('assistant', JSON.stringify(resultJson), sessionId);
            }

            const normalizedCmds = this.normalizeCommands(resultJson.commands || []);

            return {
                commands: normalizedCmds,
                requires_approval: resultJson.requires_approval !== false,
                reasoning: resultJson.reasoning || 'AI-generated plan',
                risk_assessment: resultJson.risk_assessment || 'medium'
            };
        } catch (error) {
            logger.error('AI prompt processing failed:', error);
            throw new Error(`AI processing failed: ${error.message}`);
        }
    }

    getActionRulesReference(category) {
        try {
            if (!systemState.actionRules) {
                return 'No action rules available - use your intelligence';
            }

            const rules = systemState.actionRules;
            const reference = [];

            if (rules.remediation_strategies && rules.remediation_strategies[category]) {
                reference.push(`Suggested strategies for ${category}: ${rules.remediation_strategies[category]}`);
            }

            if (category in (rules.remediation_strategies || {})) {
                reference.push(`Common ${category} actions available in reference`);
            }

            if (rules.risk_levels) {
                reference.push('Risk level guidance available in reference');
            }

            return reference.length > 0 ? reference.join('\n') : 'No specific rules for this category - use your intelligence';
        } catch (error) {
            logger.warn('Failed to get action rules reference:', error);
            return 'Reference unavailable - use your intelligence';
        }
    }

    normalizeCommands(commands) {
        const normalized = [];

        if (commands === null || commands === undefined) {
            return [];
        }

        if (typeof commands === 'string') {
            return [this.sanitizeCommand(commands)];
        }

        if (typeof commands === 'object' && !Array.isArray(commands)) {
            const cmd = commands.command || commands.cmd;
            return cmd ? [this.sanitizeCommand(cmd)] : [];
        }

        if (Array.isArray(commands)) {
            for (const item of commands) {
                if (typeof item === 'string') {
                    normalized.push(this.sanitizeCommand(item));
                } else if (typeof item === 'object') {
                    if (item.command && typeof item.command === 'string') {
                        normalized.push(this.sanitizeCommand(item.command));
                    } else if (item.cmd && typeof item.cmd === 'string') {
                        normalized.push(this.sanitizeCommand(item.cmd));
                    } else if (item.commands && Array.isArray(item.commands)) {
                        normalized.push(...this.normalizeCommands(item.commands));
                    } else {
                        try {
                            normalized.push(this.sanitizeCommand(String(item)));
                        } catch (err) {
                            continue;
                        }
                    }
                } else {
                    try {
                        normalized.push(this.sanitizeCommand(String(item)));
                    } catch (err) {
                        continue;
                    }
                }
            }
        }

        return normalized.filter(c => c.trim() !== '');
    }

    sanitizeCommand(command) {
        if (!command) return '';

        const stripped = command.trim();
        if (!stripped) return '';

        const parts = stripped.split(/\s+/);
        if (parts[0] === 'top') {
            const flags = parts.slice(1);
            const additions = [];
            if (!flags.includes('-b')) additions.push('-b');
            if (!flags.includes('-n')) additions.push('-n', '1');
            return ['top', ...additions, ...flags].join(' ');
        }

        return stripped;
    }

    async getSystemContext() {
        try {
            const context = [];
            const os = await import('os');

            context.push(`Hostname: ${os.hostname()}`);
            context.push(`Timestamp: ${new Date().toISOString()}`);

            const activeIssues = Array.from(systemState.issues?.values() || []).filter(i => !i.resolved);
            if (activeIssues.length > 0) {
                context.push(`Active Issues: ${activeIssues.length}`);
                activeIssues.slice(0, 5).forEach(issue => {
                    context.push(`  - ${issue.description} (${issue.severity})`);
                });
            }

            return context.join('\n');
        } catch (error) {
            logger.error('Failed to get system context:', error);
            return 'System context unavailable';
        }
    }

    createFallbackAction(issueId) {
        return new RemediationAction({
            id: uuidv4(),
            issueId,
            actionType: 'investigate',
            description: 'Basic system investigation',
            commands: ["echo 'AI system unavailable - manual investigation required'"],
            riskLevel: 'low',
            requiresApproval: false
        });
    }

    parseJsonPayload(rawResponse) {
        if (!rawResponse) return {};

        let candidate = rawResponse.trim();

        // Remove markdown code blocks
        if (candidate.startsWith('```')) {
            const match = candidate.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/);
            if (match) {
                candidate = match[1];
            }
        }

        // Extract JSON object
        if (candidate && !candidate.startsWith('{')) {
            const braceMatch = candidate.match(/(\{[\s\S]*\})/);
            if (braceMatch) {
                candidate = braceMatch[1];
            }
        }

        try {
            return JSON.parse(candidate);
        } catch (error) {
            logger.error('Failed to parse AI response as JSON:', rawResponse);
            return {};
        }
    }

    async invokeOllama(messages) {
        const payload = {
            model: this.modelName,
            messages,
            stream: false,
            format: 'json'
        };

        const url = `${this.ollamaHost}/api/chat`;

        try {
            const response = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                signal: AbortSignal.timeout(60000)
            });

            if (!response.ok) {
                throw new Error(`Ollama request failed: ${response.statusText}`);
            }

            const data = await response.json();
            const message = data.message || {};
            return message.content || '';
        } catch (error) {
            logger.error('Failed to invoke Ollama model:', error);
            return '{}';
        }
    }
}

export default new AIOrchestrator();