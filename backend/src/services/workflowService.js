import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import systemState from '../models/systemState.js';
import logger from '../utils/logger.js';

const execAsync = promisify(exec);

class WorkflowEngine {
    constructor() {
        this.activeWorkflows = new Map();
    }

    async executeAction(action, websocket = null) {
        action.status = 'executing';
        const results = [];

        for (const command of action.commands) {
            try {
                const commandToRun = this.maybeElevateCommand(command);

                if (websocket) {
                    websocket.send(JSON.stringify({
                        type: 'command_executing',
                        action_id: action.id,
                        command
                    }));
                }

                const result = await this.runCommand(commandToRun);

                const cmdResult = {
                    command,
                    executed_command: commandToRun,
                    success: result.success,
                    stdout: result.stdout?.substring(0, 1000) || '',
                    stderr: result.stderr?.substring(0, 1000) || '',
                    returncode: result.returncode || 0
                };

                results.push(cmdResult);

                systemState.logExecution({
                    timestamp: new Date().toISOString(),
                    action_id: action.id,
                    command,
                    success: cmdResult.success,
                    output: result.stdout?.substring(0, 500) || ''
                });

                if (websocket) {
                    websocket.send(JSON.stringify({
                        type: 'command_completed',
                        action_id: action.id,
                        command,
                        success: cmdResult.success
                    }));
                }
            } catch (error) {
                results.push({
                    command,
                    success: false,
                    error: error.message
                });
            }
        }

        action.status = 'completed';
        action.result = { results };

        // Persist results to file for audit
        try {
            const outPath = `/tmp/action_${action.id}_result.json`;
            await fs.writeFile(outPath, JSON.stringify({
                action_id: action.id,
                timestamp: new Date().toISOString(),
                results
            }, null, 2));
            logger.debug(`Persisted action results to ${outPath}`);
        } catch (err) {
            logger.debug('Failed to persist action results:', err);
        }

        const summary = {
            success: results.every(r => r.success),
            results
        };

        try {
            systemState.notifyActionCompleted(action, summary);
        } catch (err) {
            logger.error('Failed to notify action completion:', err);
        }

        return summary;
    }

    async runCommand(command) {
        try {
            const { stdout, stderr } = await execAsync(command, {
                timeout: 300000, // 5 minutes
                maxBuffer: 10 * 1024 * 1024 // 10MB
            });

            return {
                success: true,
                stdout,
                stderr,
                returncode: 0
            };
        } catch (error) {
            return {
                success: false,
                stdout: error.stdout || '',
                stderr: error.stderr || error.message,
                returncode: error.code || 1
            };
        }
    }

    maybeElevateCommand(command) {
        if (!command || command.trim().startsWith('sudo')) {
            return command;
        }

        const sensitiveKeywords = [
            '/var/', '/etc/', '/usr/', 'systemctl', 'journalctl',
            'dnf ', 'kill ', 'pkill', 'tar ', 'rm ', 'chmod', 'chown'
        ];

        const lowerCmd = command.toLowerCase();
        const needsElevation = sensitiveKeywords.some(keyword => lowerCmd.includes(keyword));

        if (needsElevation) {
            const escaped = command.replace(/'/g, "'\\''");
            return `sudo -n bash -lc '${escaped}'`;
        }

        return command;
    }
}

export default new WorkflowEngine();