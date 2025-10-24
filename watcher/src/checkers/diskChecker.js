class DiskChecker {
    constructor(config, commandExecutor, fileUtils) {
        this.config = config;
        this.commandExecutor = commandExecutor;
        this.fileUtils = fileUtils;
    }

    async checkDiskUsage() {
        const issues = [];

        try {
            const result = await this.commandExecutor.runCommand(
                'df -P -B1 / --exclude-type=tmpfs --exclude-type=devtmpfs --exclude-type=squashfs'
            );

            if (!result.success) {
                return { success: false, error: result.error };
            }

            const filesystems = [];
            const lines = result.output.split('\n').slice(1);

            for (const line of lines) {
                const parts = line.split(/\s+/);
                if (parts.length >= 6) {
                    try {
                        const totalBytes = parseInt(parts[1]);
                        const usedBytes = parseInt(parts[2]);
                        const availableBytes = parseInt(parts[3]);
                        const usagePercent = parseInt(parts[4].replace('%', ''));
                        const mountPoint = parts[5];

                        const fsInfo = {
                            filesystem: parts[0],
                            total_bytes: totalBytes,
                            used_bytes: usedBytes,
                            available_bytes: availableBytes,
                            total: this.fileUtils.bytesToHuman(totalBytes),
                            used: this.fileUtils.bytesToHuman(usedBytes),
                            available: this.fileUtils.bytesToHuman(availableBytes),
                            usage_percent: usagePercent,
                            mount_point: mountPoint,
                            critical: usagePercent >= this.config.disk_usage_threshold_percent,
                            warning: usagePercent >= (this.config.disk_usage_threshold_percent - 10)
                        };

                        filesystems.push(fsInfo);

                        if (fsInfo.critical) {
                            issues.push({
                                type: 'disk_usage_critical',
                                description: `Critical disk usage on ${mountPoint}: ${usagePercent}%`,
                                severity: 'critical',
                                data: fsInfo
                            });
                        } else if (fsInfo.warning) {
                            issues.push({
                                type: 'disk_usage_warning',
                                description: `High disk usage on ${mountPoint}: ${usagePercent}%`,
                                severity: 'warning',
                                data: fsInfo
                            });
                        }
                    } catch (err) {
                        continue;
                    }
                }
            }

            const criticalCount = filesystems.filter(fs => fs.critical).length;

            return {
                success: true,
                command: 'df -P -B1 /',
                filesystems,
                critical_count: criticalCount,
                issues
            };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    async checkInodeUsage() {
        try {
            const result = await this.commandExecutor.runCommand('df -i');

            if (!result.success) {
                return { success: false, error: result.error };
            }

            const inodes = [];
            const lines = result.output.split('\n').slice(1);

            for (const line of lines) {
                const parts = line.split(/\s+/);
                if (parts.length >= 6) {
                    try {
                        const usageStr = parts[4].replace('%', '');
                        if (usageStr !== '-') {
                            const usage = parseInt(usageStr);
                            inodes.push({
                                filesystem: parts[0],
                                total: parts[1],
                                used: parts[2],
                                free: parts[3],
                                usage_percent: usage,
                                mount_point: parts[5],
                                critical: usage >= this.config.inode_usage_threshold_percent
                            });
                        }
                    } catch (err) {
                        continue;
                    }
                }
            }

            const criticalCount = inodes.filter(i => i.critical).length;

            return {
                success: true,
                command: 'df -i',
                inodes,
                critical_count: criticalCount,
                test_case_id: 'DISK-6, INODE-1, INODE-2',
                issues: inodes
                    .filter(i => i.critical)
                    .map(i => ({
                        type: 'inode_usage',
                        description: `${i.mount_point} inode ${i.usage_percent}%`,
                        severity: 'high',
                        data: i
                    }))
            };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    async checkDiskIo() {
        try {
            const whichResult = await this.commandExecutor.runCommand('which iostat');
            if (!whichResult.success) {
                return {
                    success: false,
                    error: 'iostat not installed (install sysstat package)',
                    recommendation: 'Install sysstat: sudo apt-get install sysstat'
                };
            }

            const iostatResult = await this.commandExecutor.runCommand('iostat -x 1 2', 10000);
            if (!iostatResult.success) {
                return { success: false, error: iostatResult.error };
            }

            const devices = [];
            const lines = iostatResult.output.split('\n');
            let inDeviceSection = false;

            for (const line of lines) {
                if (line.includes('Device') && line.includes('rrqm/s')) {
                    inDeviceSection = true;
                    continue;
                }

                if (inDeviceSection && line.trim()) {
                    const parts = line.split(/\s+/);
                    if (parts.length >= 14) {
                        try {
                            const util = parseFloat(parts[parts.length - 1]);
                            devices.push({
                                device: parts[0],
                                util_percent: util,
                                await: parseFloat(parts[parts.length - 3]),
                                critical: util >= 90.0
                            });
                        } catch (err) {
                            continue;
                        }
                    }
                }
            }

            const criticalDevices = devices.filter(d => d.critical);

            return {
                success: true,
                command: 'iostat -x 1 2',
                devices,
                critical_devices: criticalDevices,
                test_case_id: 'DISK-4, DISKIO-1',
                issues: criticalDevices.map(d => ({
                    type: 'disk_io',
                    description: `Device ${d.device} at ${d.util_percent}% util`,
                    severity: 'high',
                    data: d
                }))
            };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    async checkFilesystemReadonly() {
        try {
            const mountResult = await this.commandExecutor.runCommand('mount');
            const dmesgResult = await this.commandExecutor.runCommand('dmesg | tail -n 50');

            const readonlyFs = [];
            const lines = mountResult.output.split('\n');

            for (const line of lines) {
                if ((line.includes('on / ') || line.includes('type ext') || line.includes('type xfs')) &&
                    (line.includes('(ro,') || line.includes(',ro)'))
                ) {
                    readonlyFs.push({
                        mount: line,
                        severity: 'critical'
                    });
                }
            }

            const kernelErrors = [];
            if (dmesgResult.success) {
                const errorKeywords = ['error', 'read-only', 'remount', 'i/o error', 'filesystem'];
                const dmesgLines = dmesgResult.output.split('\n');

                for (const line of dmesgLines) {
                    if (errorKeywords.some(kw => line.toLowerCase().includes(kw))) {
                        kernelErrors.push(line);
                    }
                }
            }

            return {
                success: true,
                readonly_filesystems: readonlyFs,
                kernel_errors: kernelErrors.slice(0, 20),
                critical: readonlyFs.length > 0,
                test_case_id: 'DISK-5',
                recommendation: 'Manual intervention required - do not attempt automatic fixes for read-only filesystems',
                issues: readonlyFs.map(fs => ({
                    type: 'readonly_fs',
                    description: fs.mount,
                    severity: 'critical',
                    data: fs
                }))
            };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    async findLargeFiles(sizeGb = null, mountPoint = '/') {
        try {
            const size = sizeGb || this.config.large_file_threshold_gb;
            const command = `find ${mountPoint} -xdev -type f -size +${size}G -printf '%s|%p|%TY-%Tm-%Td %TH:%TM:%TS\\n' 2>/dev/null | head -50`;

            const result = await this.commandExecutor.runCommand(command, 180000);

            if (!result.success) {
                return { success: false, error: result.error };
            }

            const files = [];
            const lines = result.output.split('\n');

            for (const line of lines) {
                if (line.includes('|')) {
                    const parts = line.split('|');
                    if (parts.length >= 3) {
                        const sizeBytes = parseInt(parts[0]);
                        const path = parts[1];
                        const mtime = parts[2];

                        files.push({
                            path,
                            size_bytes: sizeBytes,
                            size: this.fileUtils.bytesToHuman(sizeBytes),
                            mtime
                        });
                    }
                }
            }

            return {
                success: true,
                command,
                files,
                issues: files.map(f => ({
                    type: 'large_file',
                    description: `Found large file ${f.path} (${f.size})`,
                    severity: f.size_bytes >= (this.config.require_manual_review_gb * 1024 * 1024 * 1024) ? 'high' : 'medium',
                    data: f
                })),
                count: files.length,
                test_case_id: 'LARGE-1, LARGE-2, LARGE-3, LARGE-4'
            };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    async findOldLogs() {
        try {
            const command = `find /var/log -type f \\( -name '*.log*' -o -name '*.gz' -o -name '*.old' -o -name '*backup*' \\) -mtime +${this.config.log_file_age_days} -exec ls -lh {} \\; 2>/dev/null | head -100`;

            const result = await this.commandExecutor.runCommand(command, 90000);

            if (!result.success) {
                return { success: false, error: result.error };
            }

            const logs = [];
            let totalSizeBytes = 0;
            const lines = result.output.split('\n');

            for (const line of lines) {
                if (line && line.startsWith('-')) {
                    const parts = line.split(/\s+/, 9);
                    if (parts.length >= 9) {
                        const sizeStr = parts[4];
                        const sizeBytes = this.fileUtils.sizeToBytes(sizeStr);
                        totalSizeBytes += sizeBytes;

                        logs.push({
                            size: sizeStr,
                            size_bytes: sizeBytes,
                            path: parts[8]
                        });
                    }
                }
            }

            return {
                success: true,
                command,
                old_logs: logs,
                issues: logs.map(l => ({
                    type: 'old_log',
                    description: `Old log file ${l.path} (${l.size})`,
                    severity: 'medium',
                    data: l
                })),
                count: logs.length,
                total_size: this.fileUtils.bytesToHuman(totalSizeBytes),
                total_size_bytes: totalSizeBytes
            };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }
}

export default DiskChecker;
