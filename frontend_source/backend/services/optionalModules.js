/**
 * backend_server.js depends on two modules that were never committed to the repo
 * (src/services/dbBackupService.mjs, src/services/whatsappManager.mjs). They exist only
 * on some deployed machines. Loading them optionally lets the backend start from a clean
 * checkout, while machines that have the real files keep using them unchanged.
 */
const unavailable = (name) => async () => {
    throw new Error(name + ' is not installed on this machine');
};

export function createDbBackupStub() {
    return {
        available: false,
        uploadBackupToDrive: async () => ({ success: false, error: 'dbBackupService is not installed on this machine' }),
        getLastBackupTime: async () => null,
    };
}

export function createWhatsAppStub() {
    return {
        available: false,
        getStatus: () => ({ status: 'unavailable', connected: false }),
        connectToWhatsApp: unavailable('whatsappManager'),
        sendText: unavailable('whatsappManager'),
        disconnect: async () => false,
    };
}

async function tryImport(specifier, logger) {
    try {
        return await import(specifier);
    } catch (err) {
        if (err && (err.code === 'ERR_MODULE_NOT_FOUND' || /Cannot find module/.test(String(err.message)))) {
            logger.warn?.('[optionalModules] ' + specifier + ' not found - using a disabled stub');
            return null;
        }
        throw err;
    }
}

export async function loadDbBackupService(logger = console) {
    const mod = await tryImport('../../src/services/dbBackupService.mjs', logger);
    if (!mod) return createDbBackupStub();
    return { available: true, uploadBackupToDrive: mod.uploadBackupToDrive, getLastBackupTime: mod.getLastBackupTime };
}

export async function loadWhatsAppManager(logger = console) {
    const mod = await tryImport('../../src/services/whatsappManager.mjs', logger);
    if (!mod) return createWhatsAppStub();
    return mod.default ?? mod;
}
