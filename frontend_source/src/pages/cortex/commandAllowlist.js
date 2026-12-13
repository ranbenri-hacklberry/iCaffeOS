/**
 * Allowlist for AI-generated Cortex "system actions" (PR #2).
 *
 * The model's command is only sent to /api/lab/execute when it is a single, read-only
 * diagnostic command from this list. Shell chaining, redirection, substitution and
 * anything not listed are blocked. The server should enforce the same policy.
 */
export const ALLOWED_COMMAND_PREFIXES = [
    'docker ps',
    'docker stats --no-stream',
    'docker logs --tail',
    'docker compose ps',
    'pm2 list',
    'pm2 status',
    'pm2 logs --nostream',
    'git status',
    'git log',
    'df -h',
    'uptime',
    'free -h',
    'whoami',
    'date',
    'ps aux',
    'node --version',
    'npm --version',
    'tailscale status',
    'ls',
];

const FORBIDDEN = /[;&|\x60$<>\\\n\r]|\.\.|(^|\s)(sudo|rm|mv|dd|chmod|chown|curl|wget|kill|killall|shutdown|reboot|cat|env|printenv)(\s|$)/;

export function checkSystemCommand(command) {
    if (typeof command !== 'string' || !command.trim()) return { allowed: false, reason: 'empty command' };
    const cmd = command.trim().replace(/\s+/g, ' ');
    if (cmd.length > 200) return { allowed: false, reason: 'command too long' };
    if (FORBIDDEN.test(cmd)) return { allowed: false, reason: 'command contains forbidden characters or programs' };
    const ok = ALLOWED_COMMAND_PREFIXES.some((p) => cmd === p || cmd.startsWith(p + ' '));
    return ok ? { allowed: true } : { allowed: false, reason: 'command is not on the read-only allowlist' };
}
