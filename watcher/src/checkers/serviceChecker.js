

class ServiceChecker {
    constructor(config, commandExecutor) {
        this.config = config;
        this.commandExecutor = commandExecutor;
    }

    async checkFailedServices() {
        try {
            const systemctlCheck = await this.commandExecutor.runCommand("command -v systemctl");

            if (!systemctlCheck.success) {
                return this._checkServicesNonSystemd();
            }

            const failedResult = await this.commandExecutor.runCommand("systemctl --failed --no-pager");

            const failedServices = [];
            const lines = failedResult.output ? failedResult.output.split('\n') : [];

            for (const line of lines) {
                if (line.includes('loaded') && line.includes('failed')) {
                    const parts = line.split(/\s+/);
                    if (parts.length >= 4) {
                        const serviceName = parts[0];

                        const statusResult = await this.commandExecutor.runCommand(`systemctl status ${serviceName} --no-pager`, 10000);
                        const logResult = await this.commandExecutor.runCommand(`journalctl -u ${serviceName} -n 50 --no-pager`, 15000);

                        let restartCount = 0;
                        if (logResult.success) {
                            restartCount = (logResult.output.toLowerCase().match(/starting/g) || []).length;
                        }

                        failedServices.push({
                            unit: serviceName,
                            load: parts[1],
                            active: parts[2],
                            sub: parts[3],
                            restart_count_recent: restartCount,
                            flapping: restartCount > 5,
                            status_output: statusResult.success ? statusResult.output.substring(0, 300) : "",
                            recent_logs: logResult.success ? logResult.output.substring(0, 500) : ""
                        });
                    }
                }
            }

            const dependencyAnalysis = [];
            for (const serviceInfo of failedServices) {
                const serviceName = serviceInfo.unit;

                const depsResult = await this.commandExecutor.runCommand(`systemctl list-dependencies --reverse ${serviceName} --no-pager`, 10000);

                if (depsResult.success) {
                    const dependentServices = [];
                    const depsLines = depsResult.output.split('\n').slice(1, 6);

                    for (const line of depsLines) {
                        if (line.includes('●') || line.includes('○')) {
                            const depName = line.trim().split(/\s+/).pop();
                            dependentServices.push(depName);
                        }
                    }

                    if (dependentServices.length > 0) {
                        dependencyAnalysis.push({
                            failed_service: serviceName,
                            dependent_services: dependentServices,
                            impact: dependentServices.length > 2 ? "high" : "medium"
                        });
                    }
                }
            }

            const flappingCount = failedServices.filter(s => s.flapping).length;

            return {
                success: true,
                command: "systemctl --failed",
                failed_services: failedServices,
                count: failedServices.length,
                dependency_analysis: dependencyAnalysis,
                critical: failedServices.length > 0,
                test_case_id: "SVC-1, SVC-2, SVC-3",
                issues: failedServices.map(s => ({
                    type: "service_failed",
                    description: `${s.unit} failed`,
                    severity: "high",
                    data: s
                }))
            };

        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    async _checkServicesNonSystemd() {
        try {
            const serviceResult = await this.commandExecutor.runCommand("service --status-all 2>&1");

            const services = [];
            if (serviceResult.success) {
                const lines = serviceResult.output.split('\n');

                for (const line of lines) {
                    if (line.includes('[ - ]') || line.includes('[ ? ]')) {
                        const serviceName = line.trim().split(/\s+/).pop();
                        services.push({
                            name: serviceName,
                            status: "unknown",
                            note: "Non-systemd environment detected"
                        });
                    }
                }
            }

            return {
                success: true,
                command: "service --status-all",
                services: services.slice(0, 20),
                note: "Non-systemd environment - limited service monitoring available",
                test_case_id: "SVC-4"
            };

        } catch (error) {
            return { success: false, error: error.message };
        }
    }
}

export default ServiceChecker;