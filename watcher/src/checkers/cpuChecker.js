import os from 'os';

class CpuChecker {
    constructor(config, commandExecutor) {
        this.config = config;
        this.commandExecutor = commandExecutor;
        this.cpuHistory = [];
    }

    async checkCpuUsage() {
        try {
            const uptimeResult = await this.commandExecutor.runCommand("uptime");

            if (!uptimeResult.success) {
                return { success: false, error: uptimeResult.error };
            }

            const uptimeOutput = uptimeResult.output;
            const loadAvg = uptimeOutput.split("load average:")[1].trim().split(',');
            const load1min = parseFloat(loadAvg[0].trim());
            const load5min = parseFloat(loadAvg[1].trim());
            const load15min = parseFloat(loadAvg[2].trim());

            const cpuCount = os.cpus().length || 1;
            const cpuLoadPercent = (load1min / cpuCount) * 100;

            const psResult = await this.commandExecutor.runCommand("ps aux --sort=-%cpu | head -15");
            const topProcesses = [];
            if (psResult.success) {
                const lines = psResult.output.split('\n').slice(1, 11);
                for (const line of lines) {
                    const parts = line.split(/\s+/, 11);
                    if (parts.length >= 11) {
                        topProcesses.push({
                            user: parts[0],
                            pid: parts[1],
                            cpu: parseFloat(parts[2]),
                            mem: parts[3],
                            command: parts[10].substring(0, 60)
                        });
                    }
                }
            }

            let cpuSteal = 0;
            const mpstatResult = await this.commandExecutor.runCommand("mpstat 1 1 2>/dev/null");
            if (mpstatResult.success && mpstatResult.output.toLowerCase().includes('steal')) {
                const lines = mpstatResult.output.split('\n');
                for (const line of lines) {
                    if (line.includes('Average') || line.toLowerCase().includes('all')) {
                        const parts = line.split(/\s+/);
                        for (const part of parts) {
                            try {
                                const val = parseFloat(part);
                                if (!isNaN(val) && 0 < val < 100) {
                                    cpuSteal = Math.max(cpuSteal, val);
                                }
                            } catch (e) {
                                // Ignore parsing errors
                            }
                        }
                    }
                }
            }

            this.cpuHistory.push({
                timestamp: new Date().toISOString(),
                load_1min: load1min,
                load_percent: cpuLoadPercent
            });

            if (this.cpuHistory.length > 10) {
                this.cpuHistory = this.cpuHistory.slice(-10);
            }

            let sustainedHigh = false;
            if (this.cpuHistory.length >= 5) {
                const recentLoads = this.cpuHistory.slice(-5).map(h => h.load_percent);
                sustainedHigh = recentLoads.every(load => load > this.config.cpu_load_threshold);
            }

            const issues = [];
            const highLoad = cpuLoadPercent >= this.config.cpu_load_threshold;
            const warningLoad = cpuLoadPercent >= Math.max(60, this.config.cpu_load_threshold * 0.75);
            const stealHigh = cpuSteal > 10;

            if (highLoad || sustainedHigh || stealHigh) {
                issues.push({
                    type: 'cpu_load',
                    description: `Load ${cpuLoadPercent.toFixed(1)}%`,
                    severity: 'high',
                    data: { load_1min: load1min, steal_percent: cpuSteal, sustained_high: sustainedHigh }
                });
            } else if (warningLoad) {
                issues.push({
                    type: 'cpu_load',
                    description: `Load ${cpuLoadPercent.toFixed(1)}%`,
                    severity: 'medium',
                    data: { load_1min: load1min }
                });
            }

            return {
                success: true,
                command: "uptime && ps aux --sort=-%cpu",
                load_average: {
                    "1min": load1min,
                    "5min": load5min,
                    "15min": load15min,
                    "cpu_count": cpuCount,
                    "load_percent": Math.round(cpuLoadPercent * 100) / 100
                },
                cpu_steal_percent: Math.round(cpuSteal * 100) / 100,
                sustained_high_load: sustainedHigh,
                top_processes: topProcesses,
                critical: highLoad || sustainedHigh || stealHigh,
                test_case_id: sustainedHigh ? "CPU-1" : (stealHigh ? "CPU-4" : null),
                issues
            };

        } catch (error) {
            return { success: false, error: error.message };
        }
    }
}

export default CpuChecker;