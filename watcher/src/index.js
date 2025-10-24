

import os from 'os';
import { v4 as uuidv4 } from 'uuid';
import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
import { Worker } from 'worker_threads';
import { fileURLToPath } from 'url';
import CommandExecutor from './executors/commandExecutor.js';
import DiskChecker from './checkers/diskChecker.js';
import MemoryChecker from './checkers/memoryChecker.js';
import CpuChecker from './checkers/cpuChecker.js';
import ProcessChecker from './checkers/processChecker.js';
import ServiceChecker from './checkers/serviceChecker.js';
import NetworkChecker from './checkers/networkChecker.js';
import DiskDiagnostic from './diagnostics/diskDiagnostic.js';
import ApprovalHandler from './approvals/approvalHandler.js';
import FileUtils from './utils/fileUtils.js';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

const execAsync = promisify(exec);

class WatcherSystem {
    constructor(systemState = null) {
        this.systemState = systemState;
        this.config = {
            disk_usage_threshold_percent: 85,
            memory_usage_threshold_percent: 85,
            cpu_load_threshold: 80.0,
            inode_usage_threshold_percent: 80,
            large_file_threshold_gb: 1,
            log_file_age_days: 30,
            zombie_process_check: true,
            schedule_interval_days: 7,
            require_manual_review_gb: 5,
            frontend_url: process.env.FRONTEND_URL || 'http://localhost:8000'
        };

        // Initialize components
        this.commandExecutor = new CommandExecutor();
        this.fileUtils = new FileUtils();
        this.approvalHandler = new ApprovalHandler(this.config);

        // Initialize checkers
        this.diskChecker = new DiskChecker(this.config, this.commandExecutor, this.fileUtils);
        this.memoryChecker = new MemoryChecker(this.config, this.commandExecutor);
        this.cpuChecker = new CpuChecker(this.config, this.commandExecutor);
        this.processChecker = new ProcessChecker(this.config, this.commandExecutor);
        this.serviceChecker = new ServiceChecker(this.config, this.commandExecutor);
        this.networkChecker = new NetworkChecker(this.config, this.commandExecutor);
        this.diskDiagnostic = new DiskDiagnostic(this.commandExecutor);

        // Session tracking
        this.sessionId = uuidv4();
        this.sessionStart = new Date();
        this.sessionScans = [];
        this.sessionIssues = [];
        this.sessionActions = [];

        // Monitoring state
        this.isRunning = false;
        this.cpuHistory = [];
        this.memoryHistory = [];

        // Scan coordination
        this.currentScan = null;
        this.scanLock = false;
    }

    setSystemState(systemState) {
        this.systemState = systemState;
    }

    setSystemState(systemState) {
        this.systemState = systemState;
    }

    async runComprehensiveScan() {
        console.log('======================================================================');
        console.log('COMPREHENSIVE SYSTEM HEALTH CHECK WITH DEEP DIAGNOSTICS');
        console.log(`Session: ${this.sessionId}`);
        console.log('======================================================================');

        const scanResults = {
            scan_time: new Date().toISOString(),
            hostname: os.hostname(),
            session_id: this.sessionId,
            checks: {},
            diagnostics: {}
        };

        const checks = [
            ['disk_usage', 'Disk Usage', () => this.diskChecker.checkDiskUsage()],
            ['memory_usage', 'Memory Usage', () => this.memoryChecker.checkMemoryUsage()],
            ['cpu_usage', 'CPU Usage', () => this.cpuChecker.checkCpuUsage()],
            ['inode_usage', 'Inode Usage', () => this.diskChecker.checkInodeUsage()],
            ['large_files', 'Large Files', () => this.diskChecker.findLargeFiles()],
            ['old_logs', 'Old Log Files', () => this.diskChecker.findOldLogs()],
            ['zombie_processes', 'Zombie Processes', () => this.processChecker.checkZombieProcesses()],
            ['failed_services', 'Failed Services', () => this.serviceChecker.checkFailedServices()],
            ['disk_io', 'Disk I/O', () => this.diskChecker.checkDiskIo()],
            ['network', 'Network', () => this.networkChecker.checkNetworkConnections()],
            ['oom_events', 'OOM Events', () => this.memoryChecker.checkOomEvents()],
            ['readonly_fs', 'Read-Only FS', () => this.diskChecker.checkFilesystemReadonly()]
        ];

        const scanId = uuidv4();
        const totalSteps = checks.length;

        this.currentScan = {
            scan_id: scanId,
            status: 'running',
            pid: process.pid,
            started_at: new Date().toISOString(),
            current_step: 0,
            total_steps: totalSteps,
            steps: []
        };

        for (let idx = 0; idx < checks.length; idx++) {
            const [key, name, checkFunc] = checks[idx];

            this.currentScan.current_step = idx + 1;
            const stepInfo = {
                key,
                name,
                status: 'running',
                started_at: new Date().toISOString()
            };
            this.currentScan.steps.push(stepInfo);

            console.log(`\n${name}...`);

            try {
                const result = await checkFunc();
                scanResults.checks[key] = result;

                // Add issues to system state if available
                if (this.systemState && result.issues) {
                    for (const issueData of result.issues) {
                        // Dynamic import to avoid circular dependency
                        const issueId = uuidv4();
                        const issue = {
                            id: issueId,
                            category: key,
                            issueType: issueData.type || key,
                            type: issueData.type || key,
                            severity: issueData.severity || 'warning',
                            description: issueData.description || '',
                            data: issueData.data || {},
                            timestamp: new Date().toISOString(),
                            recommendations: [],
                            testCaseId: issueData.test_case_id || ''
                        };

                        if (this.systemState.addIssue) {
                            this.systemState.addIssue(issue);
                        }
                    }
                }

                stepInfo.status = 'completed';
                stepInfo.completed_at = new Date().toISOString();
                stepInfo.result_summary = {
                    success: Boolean(result.success),
                    critical: Boolean(result.critical),
                    details: result.error || result.summary || null
                };

                if (result.success) {
                    console.log('  Complete');
                    if (result.critical) {
                        console.log('  CRITICAL ISSUE DETECTED');
                    }
                } else {
                    console.log(`  ${result.error || 'Failed'}`);
                }
            } catch (error) {
                scanResults.checks[key] = { success: false, error: error.message };
                stepInfo.status = 'failed';
                stepInfo.completed_at = new Date().toISOString();
                stepInfo.result_summary = { success: false, error: error.message };
                console.log(`  Error: ${error.message}`);
            }
        }

        // Run disk diagnostics if needed
        if (scanResults.checks.disk_usage?.critical_count > 0) {
            console.log('\nRunning deep disk diagnostics...');
            if (this.diskDiagnostic && typeof this.diskDiagnostic.runDiagnostics === 'function') {
                scanResults.diagnostics.disk = await this.diskDiagnostic.runDiagnostics('/');
            }
        }

        scanResults.health_score = this.calculateHealthScore(scanResults.checks);
        scanResults.critical_issues = this.extractCriticalIssues(scanResults.checks);

        // Add critical issues to system state
        if (this.systemState) {
            for (const issueData of scanResults.critical_issues) {
                const issue = {
                    id: uuidv4(),
                    category: issueData.category,
                    issueType: issueData.type || 'critical',
                    type: issueData.type || 'critical',
                    severity: issueData.severity,
                    description: issueData.message,
                    data: issueData.data || {},
                    timestamp: new Date().toISOString(),
                    recommendations: [],
                    testCaseId: issueData.test_case || ''
                };

                if (this.systemState.addIssue) {
                    this.systemState.addIssue(issue);
                }
            }
        }

        this.logSessionScan('comprehensive', scanResults);
        this.logSessionAction('scan_completed', 'Comprehensive system health scan completed');

        // Print all active issues to the server terminal after scan
        if (this.systemState && this.systemState.issues) {
            const issueCollection = this.systemState.issues instanceof Map
                ? Array.from(this.systemState.issues.values())
                : Array.isArray(this.systemState.issues)
                    ? this.systemState.issues
                    : Object.values(this.systemState.issues);

            const activeIssues = issueCollection.filter(issue => !issue.resolved);

            console.log('\n=== ACTIVE ISSUES DETECTED BY WATCHER ===');
            if (activeIssues.length > 0) {
                for (const issue of activeIssues) {
                    console.log(
                        `ID: ${issue.id} | Severity: ${issue.severity} | Category: ${issue.category} | Description: ${issue.description}`
                    );
                }
            } else {
                console.log('No active issues detected.');
            }
            console.log('=== END ACTIVE ISSUES ===\n');
        }

        // Update scan status
        if (this.currentScan) {
            this.currentScan.status = 'completed';
            this.currentScan.completed_at = new Date().toISOString();
            this.currentScan.health_score = scanResults.health_score;
            this.currentScan.critical_issues = scanResults.critical_issues;
        }

        console.log('\n' + '='.repeat(70));
        console.log(`HEALTH SCORE: ${scanResults.health_score}/100`);
        console.log(`CRITICAL ISSUES: ${scanResults.critical_issues.length}`);
        console.log(`Session Scans: ${this.sessionScans.length}`);
        console.log('='.repeat(70));

        return scanResults;
    }

    calculateHealthScore(checks) {
        let score = 100;

        if (checks.disk_usage?.critical_count > 0) score -= 20;
        if (checks.memory_usage?.critical) score -= 15;
        if (checks.cpu_usage?.critical) score -= 15;
        if (checks.inode_usage?.critical_count > 0) score -= 10;
        if (checks.oom_events?.critical) score -= 15;
        if (checks.readonly_fs?.critical) score -= 25;
        if (checks.failed_services?.count > 0) score -= 10;
        if (checks.zombie_processes?.count > 5) score -= 8;
        if (checks.network?.critical) score -= 10;

        return Math.max(0, score);
    }

    extractCriticalIssues(checks) {
        const issues = [];

        if (checks.disk_usage?.critical_count > 0) {
            issues.push({
                severity: 'HIGH',
                category: 'Disk Space',
                message: `${checks.disk_usage.critical_count} partition(s) above threshold`,
                test_case: 'DISK-1'
            });
        }

        if (checks.memory_usage?.critical) {
            let msg = `Memory usage at ${checks.memory_usage.usage_percent}%`;
            if (checks.memory_usage.swap_thrashing) {
                msg += ' - SWAP THRASHING DETECTED';
            }
            issues.push({
                severity: 'HIGH',
                category: 'Memory',
                message: msg,
                test_case: checks.memory_usage.swap_thrashing ? 'MEM-2' : 'MEM-1'
            });
        }

        if (checks.oom_events?.critical) {
            issues.push({
                severity: 'CRITICAL',
                category: 'OOM Killer',
                message: `${checks.oom_events.oom_count} OOM events detected`,
                test_case: 'MEM-4'
            });
        }

        if (checks.readonly_fs?.critical) {
            issues.push({
                severity: 'CRITICAL',
                category: 'Filesystem',
                message: 'Read-only filesystem detected - MANUAL INTERVENTION REQUIRED',
                test_case: 'DISK-5'
            });
        }

        if (checks.cpu_usage?.sustained_high_load) {
            issues.push({
                severity: 'HIGH',
                category: 'CPU',
                message: 'Sustained high CPU load detected',
                test_case: 'CPU-1'
            });
        }

        if (checks.failed_services?.count > 0) {
            const flapping = checks.failed_services.failed_services?.filter(s => s.flapping).length || 0;
            const testCase = flapping > 0 ? 'SVC-2' : 'SVC-1';
            issues.push({
                severity: 'HIGH',
                category: 'Failed Services',
                message: `${checks.failed_services.count} service(s) failed${flapping > 0 ? `, ${flapping} flapping` : ''}`,
                test_case: testCase
            });
        }

        if (checks.zombie_processes?.count > 0) {
            issues.push({
                severity: 'MEDIUM',
                category: 'Zombie Processes',
                message: `${checks.zombie_processes.count} zombie process(es) found`,
                test_case: checks.zombie_processes.test_case_id || 'ZOMBIE-1'
            });
        }

        if (checks.network?.critical && checks.network.issues) {
            for (const issue of checks.network.issues) {
                issues.push({
                    severity: issue.severity.toUpperCase(),
                    category: 'Network',
                    message: `${issue.type}: ${issue.recommendation}`,
                    test_case: issue.test_case_id || 'NETWORK-1'
                });
            }
        }

        return issues;
    }

    logSessionScan(scanType, results) {
        const scanEntry = {
            timestamp: new Date().toISOString(),
            scan_type: scanType,
            health_score: results.health_score || 0,
            critical_issues: results.critical_issues?.length || 0,
            session_id: this.sessionId
        };

        this.sessionScans.push(scanEntry);

        if (this.sessionScans.length > 50) {
            this.sessionScans = this.sessionScans.slice(-50);
        }
    }

    logSessionIssue(issueType, description, severity, testCase = null) {
        const issueEntry = {
            timestamp: new Date().toISOString(),
            issue_type: issueType,
            description: description,
            severity: severity,
            test_case: testCase,
            session_id: this.sessionId
        };

        this.sessionIssues.push(issueEntry);

        if (this.sessionIssues.length > 100) {
            this.sessionIssues = this.sessionIssues.slice(-100);
        }
    }

    logSessionAction(actionType, description, target = null) {
        const actionEntry = {
            timestamp: new Date().toISOString(),
            action_type: actionType,
            description: description,
            target: target,
            session_id: this.sessionId
        };

        this.sessionActions.push(actionEntry);

        if (this.sessionActions.length > 100) {
            this.sessionActions = this.sessionActions.slice(-100);
        }
    }

    getSessionSummary() {
        return {
            session_id: this.sessionId,
            session_start: this.sessionStart.toISOString(),
            session_duration: `${Math.floor((new Date() - this.sessionStart) / 1000)} seconds`,
            total_scans: this.sessionScans.length,
            total_issues: this.sessionIssues.length,
            total_actions: this.sessionActions.length,
            recent_scans: this.sessionScans.length > 0 ? this.sessionScans.slice(-10) : [],
            recent_issues: this.sessionIssues.length > 0 ? this.sessionIssues.slice(-20) : [],
            recent_actions: this.sessionActions.length > 0 ? this.sessionActions.slice(-20) : []
        };
    }

    generateReportPrompt(scanResults) {
        const prompt = [];

        prompt.push('='.repeat(80));
        prompt.push('COMPREHENSIVE SYSTEM HEALTH REPORT');
        prompt.push('='.repeat(80));
        prompt.push(`Hostname: ${scanResults.hostname || 'Unknown'}`);
        prompt.push(`Scan Time: ${scanResults.scan_time || 'N/A'}`);
        prompt.push(`Session ID: ${scanResults.session_id || 'N/A'}`);
        prompt.push(`Health Score: ${scanResults.health_score || 0}/100`);
        prompt.push('');

        if (scanResults.critical_issues && scanResults.critical_issues.length > 0) {
            prompt.push('CRITICAL ISSUES REQUIRING IMMEDIATE ATTENTION:');
            for (const issue of scanResults.critical_issues) {
                prompt.push(`  [${issue.severity}] ${issue.category}: ${issue.message}`);
                prompt.push(`      Test Case: ${issue.test_case || 'N/A'}`);
            }
            prompt.push('');
        }

        const checks = scanResults.checks || {};

        if (checks.disk_usage?.success) {
            prompt.push('DISK USAGE ANALYSIS:');
            for (const fs of checks.disk_usage.filesystems || []) {
                const status = fs.critical ? 'CRITICAL' : 'OK';
                prompt.push(
                    `  ${status} ${fs.mount_point}: ${fs.used}/${fs.total} (${fs.usage_percent}%) - ${fs.available} available`
                );
            }
            prompt.push('');
        }

        if (scanResults.diagnostics && scanResults.diagnostics.disk) {
            const diag = scanResults.diagnostics.disk;
            if (diag.success && diag.diagnosis && diag.diagnosis.issues_found) {
                prompt.push('DEEP DISK DIAGNOSTICS:');
                for (const issue of diag.diagnosis.issues_found) {
                    prompt.push(
                        `  - ${issue.type}: ${issue.description} (Test: ${issue.test_case_id || 'N/A'})`
                    );
                }
                prompt.push('');
            }
        }

        if (checks.memory_usage?.success) {
            const mem = checks.memory_usage;
            prompt.push(
                `MEMORY: ${mem.used_mb}MB / ${mem.total_mb}MB (${mem.usage_percent}%)`
            );

            if (mem.swap_thrashing) {
                prompt.push(
                    '  SWAP THRASHING DETECTED - System under severe memory pressure!'
                );
            }

            if (mem.memory_trend === 'increasing') {
                prompt.push(
                    '  Memory usage trending upward - possible memory leak (Test: MEM-1)'
                );
            }

            if (mem.top_processes && mem.top_processes.length > 0) {
                prompt.push('  Top Memory Consumers:');
                for (let i = 0; i < Math.min(5, mem.top_processes.length); i++) {
                    const proc = mem.top_processes[i];
                    prompt.push(
                        `    - PID ${proc.pid}: ${proc.command} (${proc.mem}%)`
                    );
                }
            }
            prompt.push('');
        }

        prompt.push('='.repeat(80));
        prompt.push('AI AGENT INSTRUCTIONS:');
        prompt.push(
            'Analyze the system health data and provide intelligent recommendations:'
        );
        prompt.push('1. Prioritize critical issues by severity and impact');
        prompt.push('2. Provide step-by-step remediation plans');
        prompt.push('3. Consider dependencies between issues');
        prompt.push('4. Flag actions requiring manual approval');
        prompt.push('5. Reference test case IDs in your analysis');
        prompt.push('='.repeat(80));

        return prompt.join('\n');
    }

    sendToBackend(scanResults) {
        return this.approvalHandler.sendToBackend(
            scanResults,
            this.sessionId,
            this.logSessionIssue.bind(this)
        );
    }

    async startBackgroundScan() {
        if (this.scanLock) {
            return {
                success: false,
                message: 'Scan already running',
                scan: this.getScanStatus()
            };
        }

        this.scanLock = true;

        const scanId = uuidv4();
        const outPath = `/tmp/watcher_scan_${scanId}.json`;
        const logPath = `/tmp/watcher_scan_${scanId}.log`;

        // Create worker thread for background scan
        const workerPath = path.join(moduleDir, 'backgroundScanWorker.js');

        try {
            // Write header to log file
            const header = (
                `=== SCAN ${scanId} STARTED at ${new Date().toISOString()} ===\n` +
                `PID: ${process.pid}\n` +
                `OUT: ${outPath}\n` +
                `LOG: ${logPath}\n` +
                '------------------------------------------------------------\n'
            );

            fs.writeFileSync(logPath, header);

            // Create worker
            const worker = new Worker(workerPath, {
                workerData: {
                    scanId,
                    outPath,
                    logPath,
                    sessionId: this.sessionId
                }
            });

            // Record scan metadata
            this.currentScan = {
                scan_id: scanId,
                status: 'running',
                pid: process.pid,
                started_at: new Date().toISOString(),
                out_path: outPath,
                log_path: logPath,
                worker: worker
            };

            // Monitor worker
            worker.on('message', (message) => {
                if (message.type === 'progress') {
                    // Update progress if needed
                    if (this.currentScan) {
                        this.currentScan.current_step = message.step;
                    }
                }
            });

            worker.on('error', (error) => {
                console.error(`Background scan worker error: ${error.message}`);
                this.scanLock = false;

                if (this.currentScan) {
                    this.currentScan.status = 'failed';
                    this.currentScan.error = error.message;
                    this.currentScan.completed_at = new Date().toISOString();
                }
            });

            worker.on('exit', async (code) => {
                this.scanLock = false;

                // Mark completed
                if (this.currentScan) {
                    this.currentScan.status = code === 0 ? 'completed' : 'failed';
                    this.currentScan.completed_at = new Date().toISOString();
                }

                // Load results if available
                let results = { success: false, error: 'Unknown error' };

                try {
                    if (fs.existsSync(outPath)) {
                        const data = fs.readFileSync(outPath, 'utf8');
                        results = JSON.parse(data);
                    }
                } catch (error) {
                    results = {
                        success: false,
                        error: `Failed to read scan output: ${error.message}`
                    };
                }

                // Send to approval handler
                try {
                    const token = this.approvalHandler.sendToBackend(
                        results,
                        this.sessionId,
                        this.logSessionIssue.bind(this)
                    );

                    if (this.currentScan) {
                        this.currentScan.processing_token = token;
                    }
                } catch (error) {
                    this.logSessionAction(
                        'error',
                        `Failed to send scan to backend: ${error.message}`
                    );
                }

                // Append summary to log file
                try {
                    const completedAt = this.currentScan?.completed_at || 'N/A';
                    const msg = (
                        `\n=== SCAN ${scanId} COMPLETED at ${completedAt} ===\n` +
                        `Results: ${results.success ? 'success' : results.error}\n`
                    );

                    fs.appendFileSync(logPath, msg);
                } catch (error) {
                    console.error(`Failed to write scan completion to log: ${error.message}`);
                }
            });

            return {
                success: true,
                message: 'Scan started',
                scan: this.getScanStatus()
            };
        } catch (error) {
            this.scanLock = false;
            return {
                success: false,
                message: `Failed to start background scan: ${error.message}`,
                error: error.message
            };
        }
    }

    getScanStatus() {
        if (!this.currentScan) {
            return { status: 'idle' };
        }

        // Return a copy without the worker object (can't be serialized)
        const { worker, ...scanStatus } = this.currentScan;
        return scanStatus;
    }

    getProcessingData(processingToken) {
        return this.approvalHandler.getProcessingData(processingToken);
    }

    getApprovalData(approvalToken) {
        return this.approvalHandler.getApprovalData(approvalToken);
    }

    updateApprovalStatus(token, status, executed = false) {
        this.approvalHandler.updateApprovalStatus(token, status, executed);
    }

    getStatus() {
        return {
            is_running: this.isRunning,
            session_id: this.sessionId,
            session_start: this.sessionStart.toISOString(),
            session_scans: this.sessionScans.length,
            session_issues: this.sessionIssues.length,
            schedule_interval_days: this.config.schedule_interval_days,
            pending_approvals: this.approvalHandler.getPendingApprovalsCount(),
            total_scans: this.approvalHandler.getTotalScansCount(),
            thresholds: {
                disk_usage_percent: this.config.disk_usage_threshold_percent,
                memory_usage_percent: this.config.memory_usage_threshold_percent,
                cpu_load_percent: this.config.cpu_load_threshold,
                large_file_gb: this.config.large_file_threshold_gb
            }
        };
    }

    startScheduler(startImmediately = false) {
        if (this.isRunning) {
            console.log('Scheduler already running');
            return;
        }

        this.isRunning = true;
        const intervalDays = Math.max(0.001, parseFloat(this.config.schedule_interval_days || 7));
        const intervalMs = Math.max(5000, intervalDays * 24 * 3600 * 1000);

        console.log(`Watcher scheduler started (interval: ${intervalDays} days)`);

        const runScan = async () => {
            if (!this.isRunning) return;

            try {
                await this.runComprehensiveScan();
            } catch (error) {
                console.error('Scheduler scan error:', error);
            }
        };

        if (startImmediately) {
            runScan();
        } else {
            console.log('Scheduler will wait until first interval before scanning');
        }

        this.schedulerInterval = setInterval(runScan, intervalMs);
    }

    stopScheduler() {
        if (!this.isRunning) {
            console.log('Scheduler is not running');
            return;
        }

        this.isRunning = false;
        if (this.schedulerInterval) {
            clearInterval(this.schedulerInterval);
            this.schedulerInterval = null;
        }

        console.log('Watcher scheduler stopped');
    }

    async runManualScan() {
        console.log('\nMANUAL SCAN TRIGGERED');
        const scanResults = await this.runComprehensiveScan();
        const processingToken = this.sendToBackend(scanResults);
        return processingToken;
    }
}

const watcherInstance = new WatcherSystem();

export { WatcherSystem };
export default watcherInstance;