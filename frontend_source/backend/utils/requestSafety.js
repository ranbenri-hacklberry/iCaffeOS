import path from 'path';

export const AUDIO_EXTENSIONS = new Set(['.mp3', '.flac', '.m4a', '.wav', '.ogg', '.oga', '.opus', '.aac', '.m4p', '.aif', '.aiff']);
export const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

/**
 * Only plain http(s) URLs may be handed to yt-dlp. Anything else (including a
 * value that starts with '-') could be parsed as a command-line option.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isSafeMediaUrl(value) {
    if (typeof value !== 'string' || value.length === 0 || value.length > 2048) return false;
    if (value.trimStart().startsWith('-')) return false;
    try {
        const { protocol } = new URL(value);
        return protocol === 'http:' || protocol === 'https:';
    } catch {
        return false;
    }
}

/**
 * Request-supplied file paths are only served when they point at the expected
 * media type, so arbitrary files (.env, /etc/passwd, /proc/self/environ) cannot be read.
 * @param {unknown} filePath
 * @param {Set<string>} allowedExtensions
 * @returns {boolean}
 */
export function hasAllowedExtension(filePath, allowedExtensions) {
    if (typeof filePath !== 'string' || filePath.length === 0 || filePath.includes('\0')) return false;
    return allowedExtensions.has(path.extname(filePath).toLowerCase());
}

/**
 * Song / cache identifiers are UUIDs or numeric ids. Anything else could
 * traverse out of the directory it is joined into.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isSafeId(value) {
    return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

/**
 * Resolve a request path inside a root directory, or return null if it escapes it.
 * @param {string} rootDir
 * @param {string} requestPath
 * @returns {string | null}
 */
export function resolveInside(rootDir, requestPath) {
    if (typeof requestPath !== 'string' || requestPath.includes('\0')) return null;
    const root = path.resolve(rootDir);
    const resolved = path.resolve(root, `.${path.sep}${requestPath}`);
    return resolved === root || resolved.startsWith(root + path.sep) ? resolved : null;
}
