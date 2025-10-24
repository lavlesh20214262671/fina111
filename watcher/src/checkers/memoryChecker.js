

class MemoryChecker {
    constructor(config, commandExecutor) {
        this.config = config;
        this.commandExecutor = commandExecutor;
        this.memoryHistory = [];
    }

    async checkMemoryUsage() {
        try {
            const freeResult = await this.commandExecutor.runCommand("free -m");

            if (!freeResult.success) {
                return { success: false, error: freeResult.error };
            }

            const lines = freeResult.output.split('\n');
            const memLine = lines[1].split(/\s+/);

            const totalMb = parseInt(memLine[1]);
            const usedMb = parseInt(memLine[2]);
            const freeMb = parseInt(memLine[3]);
            const availableMb = memLine.length > 6 ? parseInt(memLine[6]) : freeMb;

            const usagePercent = (usedMb / totalMb) * 100;

            let swapInfo = {};
            if (lines.length > 2) {
                const swapLine = lines[2].split(/\s+/);
                if (swapLine[0].toLowerCase() === 'swap:') {
                    const swapTotal = parseInt(swapLine[1]);
                    const swapUsed = parseInt(swapLine[2]);
                    swapInfo = {
                        total_mb: swapTotal,
                        used_mb: swapUsed,
                        free_mb: parseInt(swapLine[3]),
                        usage_percent: swapTotal > 0 ? (swapUsed / swapTotal * 100) : 0
                    };
                }
            }

            const psResult = await this.commandExecutor.runCommand("ps aux --sort=-%mem | head -20");
            const topProcesses = [];
            if (psResult.success) {
                const processLines = psResult.output.split('\n').slice(1, 11);
                for (const line of processLines) {
                    const parts = line.split(/\s+/, 11);
                    if (parts.length >= 11) {
                        topProcesses.push({
                            user: parts[0],
                            pid: parts[1],
                            cpu: parts[2],
                            mem: parts[3],
                            vsz: parts[4],
                            rss: parts[5],
                            command: parts[10].substring(0, 50)
                        });
                    }
                }
            }

            this.memoryHistory.push({
                timestamp: new Date().toISOString(),
                used_mb: usedMb,
                available_mb: availableMb
            });

            if (this.memoryHistory.length > 10) {
                this.memoryHistory = this.memoryHistory.slice(-10);
            }

            let memoryTrend = null;
            if (this.memoryHistory.length >= 3) {
                const recentUsed = this.memoryHistory.slice(-3).map(h => h.used_mb);
                if (recentUsed.every((val, i) => i === 0 || recentUsed[i - 1] < val)) {
                    memoryTrend = "increasing";
                }
            }

            let swapThrashing = false;
            if (swapInfo.usage_percent > 50 && usagePercent > 90) {
                swapThrashing = true;
            }

            const issues = [];
            const criticalUsage = usagePercent >= this.config.memory_usage_threshold_percent;
            const elevatedUsage = usagePercent >= Math.max(60, this.config.memory_usage_threshold_percent * 0.8);

            if (criticalUsage || swapThrashing || (memoryTrend === 'increasing' && elevatedUsage)) {
                issues.push({
                    type: 'memory_usage',
                    description: `Memory usage ${usagePercent.toFixed(1)}%`,
                    severity: criticalUsage || swapThrashing ? 'high' : 'medium',
                    data: { used_mb: usedMb, total_mb: totalMb, swap: swapInfo }
                });
            }

            return {
                success: true,
                command: "free -m",
                total_mb: totalMb,
                used_mb: usedMb,
                free_mb: freeMb,
                available_mb: availableMb,
                usage_percent: Math.round(usagePercent * 100) / 100,
                critical: criticalUsage || swapThrashing,
                swap: swapInfo,
                swap_thrashing: swapThrashing,
                memory_trend: memoryTrend,
                top_processes: topProcesses,
                test_case_id: memoryTrend === "increasing" ? "MEM-1, MEM-2" : null,
                issues
            };

        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    async checkOomEvents() {
        try {
            const dmesgResult = await this.commandExecutor.runCommand("dmesg | grep -i oom", 30000);
            const journalctlResult = await this.commandExecutor.runCommand("journalctl -k --no-pager | grep -i oom | tail -50", 30000);

            const oomEvents = [];

            if (dmesgResult.success && dmesgResult.output) {
                const dmesgLines = dmesgResult.output.split('\n').slice(-20);
                for (const line of dmesgLines) {
                    if (line.toLowerCase().includes('killed process')) {
                        oomEvents.push({
                            source: "dmesg",
                            message: line,
                            type: "process_killed"
                        });
                    }
                }
            }

            if (journalctlResult.success && journalctlResult.output) {
                const journalLines = journalctlResult.output.split('\n').slice(-20);
                for (const line of journalLines) {
                    if (line.toLowerCase().includes('out of memory') || line.toLowerCase().includes('oom')) {
                        oomEvents.push({
                            source: "journalctl",
                            message: line.substring(0, 200),
                            type: "oom_event"
                        });
                    }
                }
            }

            const recommendations = [];
            if (oomEvents.length > 0) {
                recommendations.push(
                    { action: "increase_ram", description: "Consider adding more physical RAM" },
                    { action: "increase_swap", description: "Add or increase swap space" },
                    { action: "tune_applications", description: "Optimize memory-hungry applications" },
                    { action: "adjust_overcommit", description: "Tune vm.overcommit_memory kernel parameter" }
                );
            }

            return {
                success: true,
                oom_events: oomEvents,
                oom_count: oomEvents.length,
                critical: oomEvents.length > 0,
                recommendations,
                test_case_id: "MEM-4",
                issues: oomEvents.map(e => ({
                    type: "oom_event",
                    description: e.message,
                    severity: "critical",
                    data: e
                }))
            };

        } catch (error) {
            return { success: false, error: error.message };
        }
    }
}

export default MemoryChecker;