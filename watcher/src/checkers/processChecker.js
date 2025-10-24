

class ProcessChecker {
    constructor(config, commandExecutor) {
        this.config = config;
        this.commandExecutor = commandExecutor;
    }

    async checkZombieProcesses() {
        try {
            const psResult = await this.commandExecutor.runCommand("ps -eo stat,pid,ppid,user,cmd");

            if (!psResult.success) {
                return { success: false, error: psResult.error };
            }

            const zombies = [];
            const parentMap = {};

            const lines = psResult.output.split('\n').slice(1);
            for (const line of lines) {
                const parts = line.split(/\s+/, 5);
                if (parts.length >= 5) {
                    const stat = parts[0];
                    if (stat.includes('Z')) {
                        const zombieInfo = {
                            pid: parts[1],
                            ppid: parts[2],
                            user: parts[3],
                            command: parts[4].substring(0, 60)
                        };
                        zombies.push(zombieInfo);

                        const ppid = parts[2];
                        if (!parentMap[ppid]) {
                            parentMap[ppid] = [];
                        }
                        parentMap[ppid].push(parts[1]);
                    }
                }
            }

            const parentAnalysis = [];
            for (const [ppid, childPids] of Object.entries(parentMap)) {
                if (childPids.length > 1) {
                    const psParent = await this.commandExecutor.runCommand(`ps -p ${ppid} -o comm=`);
                    const parentName = psParent.success ? psParent.output : "unknown";

                    parentAnalysis.push({
                        ppid: ppid,
                        parent_name: parentName,
                        zombie_count: childPids.length,
                        zombie_pids: childPids,
                        severity: childPids.length > 3 ? "high" : "medium",
                        recommendation: `Restart parent process ${parentName} (PID ${ppid})`
                    });
                }
            }

            const issues = [];
            if (zombies.length > 0) {
                issues.push({
                    type: "zombie_process",
                    description: `${zombies.length} zombies found`,
                    severity: zombies.length > 5 ? "high" : "medium",
                    data: { zombies: zombies }
                });
            }

            return {
                success: true,
                command: "ps -eo stat,pid,ppid,user,cmd",
                zombie_processes: zombies,
                count: zombies.length,
                parent_analysis: parentAnalysis,
                critical: zombies.length > 0,
                test_case_id: parentAnalysis.length > 0 ? "ZOMBIE-2" : "ZOMBIE-1",
                issues
            };

        } catch (error) {
            return { success: false, error: error.message };
        }
    }
}

export default ProcessChecker;