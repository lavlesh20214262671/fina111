import fs from 'fs';
import path from 'path';

const backendRoot = process.cwd();
const LOG_DIR = path.join(backendRoot, 'logs');
const LOG_FILE = path.join(LOG_DIR, 'backend.log');

// Ensure log directory exists
if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
}

const LOG_LEVELS = {
    DEBUG: 0,
    INFO: 1,
    WARN: 2,
    ERROR: 3
};

const currentLogLevel = LOG_LEVELS[process.env.LOG_LEVEL?.toUpperCase() || 'INFO'];

class Logger {
    constructor() {
        this.logStream = fs.createWriteStream(LOG_FILE, { flags: 'a' });
    }

    formatMessage(level, ...args) {
        const timestamp = new Date().toISOString();
        const message = args.map(arg =>
            typeof arg === 'object' ? JSON.stringify(arg) : String(arg)
        ).join(' ');
        return `${timestamp} - ${level} - ${message}\n`;
    }

    log(level, ...args) {
        if (LOG_LEVELS[level] >= currentLogLevel) {
            const formatted = this.formatMessage(level, ...args);
            console.log(formatted.trim());
            this.logStream.write(formatted);
        }
    }

    debug(...args) {
        this.log('DEBUG', ...args);
    }

    info(...args) {
        this.log('INFO', ...args);
    }

    warn(...args) {
        this.log('WARN', ...args);
    }

    error(...args) {
        this.log('ERROR', ...args);
    }
}

export default new Logger();