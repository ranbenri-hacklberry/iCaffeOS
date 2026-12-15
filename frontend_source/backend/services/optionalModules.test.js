import { describe, it, expect } from 'vitest';
import { createDbBackupStub, createWhatsAppStub, loadDbBackupService, loadWhatsAppManager } from './optionalModules.js';

describe('optional backend modules', () => {
    it('stubs fail safely', async () => {
        const b = createDbBackupStub();
        expect((await b.uploadBackupToDrive()).success).toBe(false);
        expect(await b.getLastBackupTime()).toBeNull();
        const w = createWhatsAppStub();
        expect(w.getStatus().connected).toBe(false);
        await expect(w.sendText('default', '050', 'hi')).rejects.toThrow();
    });
    it('loaders resolve even when the real modules are absent', async () => {
        const quiet = { warn: () => {} };
        const b = await loadDbBackupService(quiet);
        expect(typeof b.uploadBackupToDrive).toBe('function');
        const w = await loadWhatsAppManager(quiet);
        expect(typeof w.getStatus).toBe('function');
    });
});
