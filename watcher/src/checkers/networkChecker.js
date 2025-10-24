

class NetworkChecker {
    constructor(config, commandExecutor) {
        this.config = config;
        this.commandExecutor = commandExecutor;
    }

    async checkNetworkConnections() {
        try {
            const ssCheck = await this.commandExecutor.runCommand("command -v ss");

            let cmd, result, summaryResult;

            if (ssCheck.success) {
                cmd = "ss -tunapl";
                result = await this.commandExecutor.runCommand(cmd, 15000);
                summaryResult = await this.commandExecutor.runCommand("ss -s", 10000);
            } else {
                cmd = "netstat -tunapl";
                result = await this.commandExecutor.runCommand(cmd, 15000);
                summaryResult = { success: false };
            }

            if (!result.success) {
                return { success: false, error: result.error };
            }

            const output = result.output;
            const established = (output.match(/ESTAB/g) || []).length;
            const timeWait = (output.match(/TIME-WAIT/g) || []).length + (output.match(/TIME_WAIT/g) || []).length;
            const synRecv = (output.match(/SYN-RECV/g) || []).length + (output.match(/SYN_RECV/g) || []).length;
            const listening = (output.match(/LISTEN/g) || []).length;

            const timeWaitExcessive = timeWait > 5000;
            const synFloodDetected = synRecv > 100;

            const listeningServices = [];
            const listenResult = await this.commandExecutor.runCommand("ss -tlnp 2>/dev/null || netstat -tlnp 2>/dev/null", 10000);
            if (listenResult.success) {
                const lines = listenResult.output.split('\n').slice(1, 21);
                for (const line of lines) {
                    if (line.includes('LISTEN')) {
                        listeningServices.push(line.substring(0, 150));
                    }
                }
            }

            const analysis = {
                established: established,
                time_wait: timeWait,
                syn_recv: synRecv,
                listening: listening
            };

            const issues = [];
            if (timeWaitExcessive) {
                issues.push({
                    type: "excessive_time_wait",
                    severity: "medium",
                    count: timeWait,
                    recommendation: "Tune kernel parameters: net.ipv4.tcp_tw_reuse, consider connection pooling",
                    test_case_id: "NETWORK-3"
                });
            }

            if (synFloodDetected) {
                issues.push({
                    type: "possible_syn_flood",
                    severity: "high",
                    count: synRecv,
                    recommendation: "Implement rate limiting, check firewall rules, investigate source IPs",
                    test_case_id: "NETWORK-1"
                });
            }

            return {
                success: true,
                command: cmd,
                connections: analysis,
                listening_services: listeningServices,
                issues: issues,
                summary: summaryResult.success ? summaryResult.output.substring(0, 300) : null,
                critical: issues.length > 0
            };

        } catch (error) {
            return { success: false, error: error.message };
        }
    }
}

export default NetworkChecker;