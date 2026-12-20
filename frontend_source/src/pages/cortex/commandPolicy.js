/**
 * Which model-proposed [SYSTEM_ACTION] commands the Cortex UI may send to the Edge Hub.
 *
 * The command text and its risk_level come from the model, so they are untrusted. Only
 * single diagnostic/restart commands from this list are allowed; anything else (including
 * chaining with ; && | or substitutions) is refused before it leaves the browser. The Edge
 * Hub must enforce its own allowlist as well: this check only protects this client.
 */

const NAME = '[A-Za-z0-9_.@-]+';
const COUNT = '\\d{1,4}';

const ALLOWED_COMMANDS = [
    /^uptime$/,
    /^df -h$/,
    /^free -[mh]$/,
    /^ps aux$/,
    /^tailscale status$/,
    /^docker ps( -a)?$/,
    /^docker stats --no-stream$/,
    new RegExp(`^docker logs( --tail ${COUNT})? ${NAME}$`),
    new RegExp(`^docker inspect ${NAME}$`),
    new RegExp(`^docker restart ${NAME}$`),
    /^docker compose ps$/,
    new RegExp(`^docker compose logs( --tail ${COUNT})?( ${NAME})?$`),
    new RegExp(`^docker compose restart ${NAME}$`),
    new RegExp(`^systemctl status ${NAME}$`),
    new RegExp(`^journalctl -u ${NAME}( -n ${COUNT})?( --no-pager)?$`)
];

const SHELL_METACHARACTERS = /[;&|`$<>\\(){}\n\r]/;

export function normalizeCommand(command) {
    return String(command ?? '').trim().replace(/[ \t]+/g, ' ');
}

export function checkCommand(command) {
    const normalized = normalizeCommand(command);
    if (!normalized) return { allowed: false, reason: 'empty command' };
    if (SHELL_METACHARACTERS.test(normalized)) {
        return { allowed: false, reason: 'shell operators are not allowed' };
    }
    if (!ALLOWED_COMMANDS.some(pattern => pattern.test(normalized))) {
        return { allowed: false, reason: 'command is not on the Edge Hub allowlist' };
    }
    return { allowed: true, command: normalized };
}

const PRIVATE_IPV4 = /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;

/** True when this page is served from the machine itself, the LAN, or the café's Tailscale network. */
export function isLocalPage(hostname, extraHosts = []) {
    const host = String(hostname || '').toLowerCase();
    if (!host) return false;
    if (host === 'localhost' || host.endsWith('.localhost') || host === '[::1]') return true;
    if (/\.(local|lan|home\.arpa)$/.test(host)) return true;
    if (PRIVATE_IPV4.test(host)) return true;
    return extraHosts.map(h => h.toLowerCase()).includes(host);
}
