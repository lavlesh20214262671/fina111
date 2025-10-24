

class FileUtils {
    constructor() {
        this._SIZE_PATTERN = /^(\d+(?:\.\d+)?)([a-zA-Z]{0,2})$/;
        this._UNITS = {
            "": 1,
            "B": 1,
            "K": 1024,
            "KB": 1024,
            "KIB": 1024,
            "M": 1024 ** 2,
            "MB": 1024 ** 2,
            "MIB": 1024 ** 2,
            "G": 1024 ** 3,
            "GB": 1024 ** 3,
            "GIB": 1024 ** 3,
            "T": 1024 ** 4,
            "TB": 1024 ** 4,
            "TIB": 1024 ** 4,
            "P": 1024 ** 5,
            "PB": 1024 ** 5,
            "PIB": 1024 ** 5,
        };
    }

    /**
     * Convert strings like '1.5G' or '750MB' into raw bytes.
     * @param {string} value - Size string to convert
     * @returns {number} Size in bytes
     */
    sizeToBytes(value) {
        if (!value) {
            return 0;
        }

        const cleaned = value.trim().toUpperCase().replace("I", "");
        const match = cleaned.match(/^(\d+(?:\.\d+)?)([a-zA-Z]{0,2})$/);
        if (!match) {
            return 0;
        }

        const number = parseFloat(match[1]);
        const unit = match[2];
        const factor = this._UNITS[unit] || 1;
        return Math.floor(number * factor);
    }

    /**
     * Return a human-readable representation of a byte count.
     * @param {number} size - Size in bytes
     * @param {number} precision - Number of decimal places
     * @returns {string} Human-readable size
     */
    bytesToHuman(size, precision = 2) {
        if (size < 0) {
            return `-${this.bytesToHuman(Math.abs(size), precision)}`;
        }

        const units = ["B", "KB", "MB", "GB", "TB", "PB"];
        let value = size;

        for (const unit of units) {
            if (value < 1024 || unit === units[units.length - 1]) {
                return `${value.toFixed(precision)}${unit}`;
            }
            value /= 1024;
        }

        return `${value.toFixed(precision)}PB`;
    }

    /**
     * Parse "size|path|timestamp" lines emitted by find/printf pipelines.
     * @param {string} line - Line to parse
     * @returns {Object|null} Parsed data or null if parsing failed
     */
    parseFindOutput(line) {
        const parts = line.trim().split("|");
        if (parts.length < 2) {
            return null;
        }

        const sizePart = parts[0];
        const pathPart = parts[1];
        const timestamp = parts.length > 2 ? parts[2] : "";

        let sizeBytes;
        try {
            sizeBytes = parseInt(sizePart);
            if (isNaN(sizeBytes)) {
                return null;
            }
        } catch (e) {
            return null;
        }

        return {
            path: pathPart,
            size_bytes: sizeBytes,
            size: this.bytesToHuman(sizeBytes),
            timestamp: timestamp,
        };
    }

    /**
     * Aggregate file metadata into a compact summary.
     * @param {Array} entries - Array of file entries
     * @returns {Object} Summary of the entries
     */
    summarizeFiles(entries) {
        let totalSize = 0;
        let count = 0;

        for (const entry of entries) {
            try {
                totalSize += parseInt(entry.size_bytes || 0);
                count += 1;
            } catch (e) {
                continue;
            }
        }

        return {
            count: count.toString(),
            total_size_bytes: totalSize.toString(),
            total_size: this.bytesToHuman(totalSize),
        };
    }

    /**
     * Return a safe absolute path without resolving symlinks.
     * @param {string} path - Path to normalize
     * @returns {string} Normalized path
     */
    normalizePath(path) {
        try {
            // Simple path normalization - in a real implementation, 
            // you might use a library like 'path' for more robust handling
            return path.replace(/^~/, process.env.HOME || '');
        } catch (e) {
            return path;
        }
    }

    /**
     * Check whether path resides within the supplied directory prefix.
     * @param {string} path - Path to check
     * @param {string} prefix - Directory prefix
     * @returns {boolean} Whether path is within prefix
     */
    isWithinPrefix(path, prefix) {
        try {
            const normalizedPath = this.normalizePath(path);
            const normalizedPrefix = this.normalizePath(prefix);

            // Simple check if path starts with prefix
            // In a real implementation, you might use a library like 'path' for more robust handling
            return normalizedPath.startsWith(normalizedPrefix);
        } catch (e) {
            return false;
        }
    }

    /**
     * Parse a single ls -lh output line, returning size/path metadata.
     * @param {string} line - ls output line to parse
     * @returns {Object|null} Parsed data or null if parsing failed
     */
    parseLsLine(line) {
        const parts = line.split(/\s+/);
        if (parts.length < 9) {
            return null;
        }

        const size = parts[4];
        const path = parts.slice(8).join(' ');

        return {
            path: path,
            size: size,
            size_bytes: this.sizeToBytes(size),
            raw: line.trim(),
        };
    }

    /**
     * Return the current UTC timestamp as ISO-8601 string.
     * @returns {string} Current UTC timestamp
     */
    utcNowIso() {
        return new Date().toISOString();
    }
}

export default FileUtils;