import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

class CommandExecutor {
    async runCommand(command, timeout = 60000) {
        try {
            const { stdout, stderr } = await execAsync(command, {
                timeout,
                maxBuffer: 10 * 1024 * 1024
            });

            return {
                success: true,
                output: stdout
            };
        } catch (error) {
            return {
                success: false,
                error: error.stderr || error.message
            };
        }
    }
}

export default CommandExecutor;