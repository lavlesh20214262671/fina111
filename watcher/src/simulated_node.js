import express from 'express';
import os from 'os';
import { performance } from 'perf_hooks';
import { program } from 'commander';
import fs from 'fs';
import path from 'path';

const app = express();

const A_DURATION = parseInt(process.env.A_DURATION) || 5;
const B_MODE = "loop";

app.get('/api/sim/a', (req, res) => {
    const start = performance.now();
    while (performance.now() - start < A_DURATION * 1000) {
        let sum = 0;
        for (let i = 0; i < 1000; i++) {
            sum += i * i;
        }
    }
    const duration = (performance.now() - start) / 1000;
    return res.json({
        status: 'ok',
        message: 'A finished heavy work',
        duration: duration
    });
});

app.get('/api/sim/b', (req, res) => {
    const mode = req.query.mode || B_MODE;
    if (mode === 'loop') {
        while (true) {
            let sum = 0;
            for (let i = 0; i < 1000; i++) {
                sum += i * i;
            }
        }
    }
    return res.json({
        status: 'ok',
        message: `B finished in mode ${mode}`
    });
});

program
    .requiredOption('-p, --port <number>', 'Port to run on')
    .requiredOption('-r, --role <type>', 'Role of the node', ['A', 'B'])
    .parse();

const options = program.opts();

// Write PID file for process management
const pidFile = path.join(process.cwd(), `${options.role.toLowerCase()}.pid`);
fs.writeFileSync(pidFile, process.pid.toString());

try {
    console.error(`Starting simulated_node role=${options.role} on port=${options.port} (A_DURATION=${A_DURATION}) PID: ${process.pid}`);
    app.listen(options.port, '127.0.0.1', () => {
        console.log(`Server running on port ${options.port}`);
    });
} catch (error) {
    console.error(error);
    throw error;
}

// Clean up PID file on exit
process.on('exit', () => {
    if (fs.existsSync(pidFile)) {
        fs.unlinkSync(pidFile);
    }
});