import { randomUUID } from 'crypto';

class ApprovalHandler {
    constructor(config) {
        this.config = config;
        this.approvalLinks = {};
    }

    sendToBackend(scanResults, sessionId, logSessionIssue) {
        const token = this._generateUUID();
        const prompt = this._generateReportPrompt(scanResults);

        this.approvalLinks[token] = {
            watcher_prompt: prompt,
            scan_results: scanResults,
            created_at: new Date(),
            status: 'processing',
            session_id: sessionId
        };

        const criticalIssues = scanResults.critical_issues || [];
        for (const critical of criticalIssues) {
            try {
                logSessionIssue(
                    critical.category || 'unknown',
                    critical.message || '',
                    critical.severity || 'warning',
                    critical.test_case
                );
            } catch (error) {
                // Logging errors should not break the approval pipeline
            }
        }

        return token;
    }

    getProcessingData(processingToken) {
        return this.approvalLinks[processingToken] || null;
    }

    getApprovalData(approvalToken) {
        return this.approvalLinks[approvalToken] || null;
    }

    updateApprovalStatus(token, status, executed = false) {
        if (!this.approvalLinks[token]) {
            return;
        }

        this.approvalLinks[token].status = status;
        this.approvalLinks[token].executed = executed;
        this.approvalLinks[token].updated_at = new Date();
    }

    getPendingApprovalsCount() {
        return Object.values(this.approvalLinks)
            .filter(meta => meta.status === 'waiting_approval')
            .length;
    }

    getTotalScansCount() {
        return Object.keys(this.approvalLinks).length;
    }

    requestApproval(action) {
        return Boolean(action);
    }

    _generateReportPrompt(scanResults) {
        const lines = [];
        lines.push('='.repeat(80));
        lines.push('🏥 COMPREHENSIVE SYSTEM HEALTH REPORT');
        lines.push('='.repeat(80));
        lines.push(`Hostname: ${scanResults.hostname || 'Unknown'}`);
        lines.push(`Scan Time: ${scanResults.scan_time || 'N/A'}`);
        lines.push(`Session ID: ${scanResults.session_id || 'N/A'}`);
        lines.push(`Health Score: ${scanResults.health_score || 0}/100`);
        lines.push('');

        const criticalIssues = scanResults.critical_issues || [];
        for (const issue of criticalIssues) {
            lines.push(`[${issue.severity || 'HIGH'}] ${issue.category || 'Unknown'}: ${issue.message || ''}`);
            if (issue.test_case) {
                lines.push(`  Test Case: ${issue.test_case}`);
            }
        }

        if (criticalIssues.length > 0) {
            lines.push('');
        }

        const checks = scanResults.checks || {};
        const diskUsage = checks.disk_usage || {};
        const filesystems = diskUsage.filesystems || [];

        for (const fs of filesystems) {
            const status = fs.critical ? '⚠️ CRITICAL' : '✅ OK';
            lines.push(`${status} ${fs.mount_point || '-'} ${fs.usage_percent || 0}% used (${fs.used || '0'} / ${fs.total || '0'})`);
        }

        if (filesystems.length > 0) {
            lines.push('');
        }

        const memory = checks.memory_usage || {};
        if (Object.keys(memory).length > 0) {
            lines.push(`Memory: ${memory.used_mb || 0}MB / ${memory.total_mb || 0}MB (${memory.usage_percent || 0}%)`);
            if (memory.swap_thrashing) {
                lines.push('  ⚠️ Swap thrashing detected');
            }
            lines.push('');
        }

        lines.push('='.repeat(80));
        lines.push('AI Guidance: Prioritise critical issues, propose remediation steps, flag approvals.');
        lines.push('='.repeat(80));

        return lines.join('\n');
    }

    _generateUUID() {
        return randomUUID();
    }
}

export default ApprovalHandler;