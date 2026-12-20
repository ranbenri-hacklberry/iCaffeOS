import 'dotenv/config';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { randomUUID } from 'crypto';

for (const envPath of ['./.env.local', '../.env.local', '../../.env.local']) {
    const resolved = path.resolve(envPath);
    if (fs.existsSync(resolved)) {
        dotenv.config({ path: resolved, override: true });
        console.log(`🔑 Loaded env variables from ${resolved}`);
    }
}

import jwt from 'jsonwebtoken';
import os from 'os';
import express from "express";
import cors from "cors";
import { createClient } from "@supabase/supabase-js";
import { exec, execSync, execFile } from 'child_process';
import { fileURLToPath } from 'url';
import multer from 'multer';
import { SerialPort } from 'serialport';
import { Bonjour } from 'bonjour-service';
import net from 'net';
import * as mm from 'music-metadata';
import fetch from 'node-fetch';
import musicCoverRouter from './backend/api/musicCoverRoute.js';
import { AUDIO_EXTENSIONS, hasAllowedExtension, isSafeId, isSafeMediaUrl } from './backend/utils/requestSafety.js';
import { createAccessControl, getRequestBusinessId, resolveClient } from './backend/middleware/accessControl.js';
import { createRateLimiter } from './backend/utils/rateLimit.js';
import { getYouTubeApiKey as getYTKeyFromSecrets, getSecrets, getSmsApiKey } from './backend/services/secretsService.js';
import ocrRoutes from './backend/api/ocrRoutes.js';
import RantunesWsServer from './backend/services/rantunesWsServer.js';
import { DriveWatcher } from './backend/services/driveWatcher.js';
import { sendRegionalPromotion } from './backend/services/pushNotificationService.js';
import https from 'https';
import { v2 } from '@google-cloud/translate';
const { Translate } = v2;

// dbBackupService.mjs and whatsappManager.mjs are not in the repository. Load them when an
// install provides them so a clean checkout still starts; their endpoints answer 503 otherwise.
async function loadOptionalModule(relativePath, feature) {
    try {
        return await import(relativePath);
    } catch (err) {
        const missingItself = err?.code === 'ERR_MODULE_NOT_FOUND' && String(err.message).includes(path.basename(relativePath));
        if (!missingItself) throw err;
        console.warn(`⚠️ ${relativePath} not found; ${feature} are disabled.`);
        return null;
    }
}
const dbBackupService = await loadOptionalModule('./src/services/dbBackupService.mjs', 'Google Drive backup endpoints');
const whatsAppModule = await loadOptionalModule('./src/services/whatsappManager.mjs', 'WhatsApp endpoints');
const whatsAppManager = whatsAppModule?.default ?? null;
const requireWhatsApp = (req, res, next) => (whatsAppManager
    ? next()
    : res.status(503).json({ error: 'WhatsApp is not available on this server (whatsappManager.mjs missing)' }));

// ==========================================
// Unified SMS Gateway & Teltonika RUT950 API
// ==========================================
async function sendSmsSecure(to, text, specificSmsKey = null, specificSenderId = null, skipBridge = false) {
    const cleanPhone = to.replace(/\D/g, '');
    if (!cleanPhone || cleanPhone.length !== 10 || !cleanPhone.startsWith('05')) {
        console.warn(`🚫 [SMS] Invalid phone number skipped: ${to}`);
        return { success: false, error: 'Invalid phone number' };
    }

    const allowHebrew = process.env.ALLOW_HEBREW_VIA_MODEM === 'true';
    const hasHebrew = /[\u0590-\u05FF]/.test(text);
    
    let tryModem = true;
    if (hasHebrew && !allowHebrew) {
        console.log(`⚠️ [SMS Gateway] Message contains Hebrew and ALLOW_HEBREW_VIA_MODEM is false. Bypassing modem.`);
        tryModem = false;
    }

    // 1. Try Teltonika RUT950 Modem First (available at 192.168.1.1:4433 in production)
    try {
        if (!tryModem) {
            throw new Error('Hebrew message bypass');
        }
        const modemPassword = process.env.MODEM_PASSWORD;
        if (!modemPassword) {
            throw new Error('MODEM_PASSWORD is not configured');
        }
        const modemUser = process.env.MODEM_USERNAME || 'icaffeos';
        console.log(`📡 [SMS Gateway] Trying Teltonika RUT950 local router for ${cleanPhone}...`);
        const modemUrl = `https://192.168.1.1:4433/cgi-bin/sms_send?username=${encodeURIComponent(modemUser)}&password=${encodeURIComponent(modemPassword)}&number=${cleanPhone}&text=${encodeURIComponent(text)}`;
        
        const result = await new Promise((resolve, reject) => {
            const req = https.get(modemUrl, { rejectUnauthorized: false, timeout: 5000 }, (res) => {
                let data = '';
                res.on('data', chunk => data += chunk);
                res.on('end', () => {
                    if (res.statusCode >= 200 && res.statusCode < 300) {
                        resolve(data.trim());
                    } else {
                        reject(new Error(`Modem responded with HTTP ${res.statusCode}: ${data}`));
                    }
                });
            });
            req.on('error', reject);
            req.on('timeout', () => {
                req.destroy();
                reject(new Error('Teltonika connection timeout'));
            });
        });
        
        console.log(`✅ [SMS Gateway] Sent via Teltonika Modem: ${result}`);
        return { success: true, provider: 'teltonika', result };
    } catch (modemErr) {
        console.log(`⚠️ [SMS Gateway] Teltonika Modem failed: ${modemErr.message}.`);

        // ── Try Network Bridge to production server if configured ──
        const bridgeUrl = process.env.MODEM_BRIDGE_URL;
        const bridgeKey = process.env.MODEM_BRIDGE_KEY;
        if (!skipBridge && bridgeUrl && bridgeKey) {
            console.log(`🔌 [SMS Gateway] Routing SMS via network bridge: ${bridgeUrl}`);
            try {
                const bridgeRes = await fetch(`${bridgeUrl.replace(/\/$/, '')}/api/hardware/send-modem-sms`, {
                    method: 'POST',
                    headers: { 
                        'Content-Type': 'application/json',
                        'x-api-key': bridgeKey 
                    },
                    body: JSON.stringify({
                        phone: cleanPhone,
                        message: text,
                        apiKey: bridgeKey
                    })
                });

                if (bridgeRes.ok) {
                    const bridgeData = await bridgeRes.json();
                    console.log('✅ [SMS Gateway] Sent via production network bridge:', bridgeData);
                    return { success: true, provider: 'modem-bridge', result: bridgeData.result || 'ok' };
                } else {
                    const errText = await bridgeRes.text();
                    console.warn(`⚠️ [SMS Gateway] Bridge responded with error: ${errText}`);
                }
            } catch (bridgeErr) {
                console.warn(`⚠️ [SMS Gateway] Bridge routing failed: ${bridgeErr.message}`);
            }
        }
    }

    // 2. Fallback to GlobalSMS REST API
    const smsKey = specificSmsKey || process.env.GLOBAL_SMS_API_KEY;
    const smsSenderId = specificSenderId || '0548317887';
    if (!smsKey) {
        console.error('❌ [SMS Gateway] No GlobalSMS key (business secret or GLOBAL_SMS_API_KEY) configured');
        return { success: false, error: 'SMS provider is not configured' };
    }
    
    try {
        const GLOBAL_SMS_URL = 'https://sapi.itnewsletter.co.il/api/restApiSms/sendSmsToRecipients';
        console.log(`📨 [SMS Gateway] Fallback: Sending to ${cleanPhone} via GlobalSMS...`);
        const response = await fetch(GLOBAL_SMS_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                ApiKey: smsKey,
                txtOriginator: smsSenderId,
                destinations: cleanPhone,
                txtSMSmessage: text,
                dteToDeliver: '',
                txtAddInf: ''
            })
        });

        const result = await response.json();
        if (result.success) {
            console.log(`✅ [SMS Gateway] Sent via GlobalSMS`);
            return { success: true, provider: 'globalsms', result: result.result || 'ok' };
        } else {
            console.error('❌ [SMS Gateway] GlobalSMS Provider Error:', result);
            throw new Error(result.errDesc || 'GlobalSMS error');
        }
    } catch (smsErr) {
        console.error('❌ [SMS Gateway] Both Teltonika and GlobalSMS failed:', smsErr.message);
        return { success: false, error: smsErr.message };
    }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * 🖼️ Helper to find the best cover art file in a set of directories
 */
function findBestCoverArt(searchDirs) {
    const priorityNames = ['cover.jpg', 'cover.png', 'folder.jpg', 'album.jpg', 'front.jpg', 'artwork.jpg', 'folder.png', 'thumb.jpg'];
    const imageExts = new Set(['.jpg', '.jpeg', '.png', '.webp']);
    for (const dir of searchDirs) {
        if (!dir || !fs.existsSync(dir)) continue;
        try {
            const files = fs.readdirSync(dir);
            // 1. Priority: well-known cover filenames
            for (const name of priorityNames) {
                const match = files.find(f => f.toLowerCase() === name);
                if (match) return path.join(dir, match);
            }
            // 2. Fallback: any image file that isn't hidden
            const anyImage = files.find(
                f => !f.startsWith('.') && imageExts.has(path.extname(f).toLowerCase())
            );
            if (anyImage) return path.join(dir, anyImage);
        } catch (e) {
            // Skip inaccessible dirs
        }
    }
    return null;
}

const app = express();
app.set('trust proxy', 1);
// BACKEND_CORS_ORIGINS (comma separated) narrows CORS once every client origin is known; unset keeps '*'.
const corsOrigins = (process.env.BACKEND_CORS_ORIGINS || '').split(',').map(o => o.trim()).filter(Boolean);
app.use(cors({
    origin: corsOrigins.length > 0 ? corsOrigins : '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Device-Trusted-Token', 'X-Business-Id']
}));
app.use(express.json({ limit: '50mb' }));
app.use(express.static('public'));
app.use('/cafe-images', express.static(path.join(process.cwd(), 'public/cafe-images')));
app.use('/images', express.static(path.join(process.cwd(), 'public/images')));

// Request logger
app.use((req, res, next) => {
    console.log(`📡 [${req.method}] ${req.path}`);
    next();
});

// === SECURITY & NETWORK MIDDLEWARE ===
// Client classification uses the TCP peer (forwarding headers only from loopback proxies),
// not req.ip: with 'trust proxy' enabled, any caller could set X-Forwarded-For to 127.0.0.1.
const accessControl = createAccessControl();

const networkSecurity = (req, res, next) => {
    const client = resolveClient(req, { trustLoopbackProxies: accessControl.config.trustLoopbackProxies });

    // Grant full trust to Localhost and Tailscale
    req.isTrusted = client.network === 'loopback' || client.network === 'tailscale';
    req.isLocal = req.isTrusted || client.network === 'lan';

    // Log access level
    if (!req.isLocal) {
        console.log(`⚠️ [Security] External Access Attempt from ${client.ip || 'unknown'}`);
    }

    next();
};

app.use(networkSecurity);
app.use(accessControl);

// === SERVICE DISCOVERY (mDNS) ===
const bonjour = new Bonjour();
const startDiscovery = () => {
    try {
        console.log('📢 [Discovery] Publishing "rantunes.local"...');
        bonjour.publish({ name: 'rantunes', type: 'http', port: 8081 });
        console.log('✅ [Discovery] Service advertised on mDNS.');
    } catch (e) {
        console.error('❌ [Discovery] Failed to start mDNS:', e.message);
    }
};

// Start discovery after a short delay to ensure port is bound
// setTimeout(startDiscovery, 3000);

// ...

// Start Docker Monitoring (Checks every 60s)
// startDockerWatchdog(60000);

// Configure multer for file uploads (memory storage)
// Configure multer for file uploads (memory storage)
const upload = multer({ storage: multer.memoryStorage() });


// Health check
app.get('/health', (req, res) => {
    let hostname = process.env.MACHINE_NAME || os.hostname();

    // Smart detection for Mac M1/Silicon
    if (process.arch === 'arm64' && os.platform() === 'darwin' && (!process.env.MACHINE_NAME || process.env.MACHINE_NAME === 'N150')) {
        hostname = 'Mac M1';
    }

    res.json({
        status: 'ok',
        hostname: hostname || 'N150'
    });
});

// Serve APK with correct MIME type
app.get('/pos_new.apk', (req, res) => {
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.sendFile('/Users/icaffeos/icaffeos/frontend_source/dist/pos_new.apk');
});

// Temp route for HTTP upload of APK to bypass SCP issues
app.post('/upload-apk', (req, res) => {
    const fs = require('fs');
    const destPath = '/Users/icaffeos/icaffeos/frontend_source/dist/pos_new.apk';
    const writeStream = fs.createWriteStream(destPath);
    req.pipe(writeStream);
    writeStream.on('finish', () => {
        console.log('✅ APK upload completed via HTTP!');
        res.status(200).send('Upload completed successfully!');
    });
    writeStream.on('error', (err) => {
        console.error('❌ APK upload failed:', err);
        res.status(500).send('Upload failed: ' + err.message);
    });
});

// 🧪 DEBUG: Direct Inventory Routes
app.get('/api/admin/inventory/cross-business-report', async (req, res) => {
    console.log('🧪 [Debug] Direct Cross-Business Report hit!');
    res.json({ success: true, message: 'Direct route works!' });
});

app.get('/api/admin/inventory/duplicate-names-report', async (req, res) => {
    console.log('🧪 [Debug] Direct Duplicate Names Report hit!');
    res.json({ success: true, message: 'Direct route works!' });
});

function getTailscaleInfo() {
    try {
        const paths = [
            '/Applications/Tailscale.app/Contents/MacOS/Tailscale',
            '/usr/local/bin/tailscale',
            '/usr/bin/tailscale'
        ];
        
        let binPath = null;
        for (const p of paths) {
            try {
                if (fs.existsSync(p)) {
                    binPath = p;
                    break;
                }
            } catch (err) {}
        }
        
        if (!binPath) binPath = 'tailscale';

        const stdout = execSync(`${binPath} status --json`, { encoding: 'utf8', timeout: 2000 });
        const data = JSON.parse(stdout);
        
        // 1. Try to find node 'icaffeos' (which is the server in production)
        const peers = data.Peer ? Object.values(data.Peer) : [];
        const icaffeosNode = peers.find(p => p.HostName === 'icaffeos');
        
        if (icaffeosNode) {
            const dns = icaffeosNode.DNSName ? icaffeosNode.DNSName.replace(/\.$/, '') : null;
            const ip = icaffeosNode.TailscaleIPs ? icaffeosNode.TailscaleIPs[0] : null;
            return { dns, ip };
        }
        
        // 2. If this is icaffeos itself
        if (data.Self && data.Self.HostName === 'icaffeos') {
            const dns = data.Self.DNSName ? data.Self.DNSName.replace(/\.$/, '') : null;
            const ip = data.Self.TailscaleIPs ? data.Self.TailscaleIPs[0] : null;
            return { dns, ip };
        }

        // 3. Fallback to Self
        if (data.Self) {
            const dns = data.Self.DNSName ? data.Self.DNSName.replace(/\.$/, '') : null;
            const ip = data.Self.TailscaleIPs ? data.Self.TailscaleIPs[0] : null;
            return { dns, ip };
        }
    } catch (e) {
        console.warn('[Tailscale] status query failed:', e.message);
    }
    return { dns: null, ip: null };
}

function getLocalIp() {
    const interfaces = os.networkInterfaces();
    for (const devName in interfaces) {
        const iface = interfaces[devName];
        for (let i = 0; i < iface.length; i++) {
            const alias = iface[i];
            if (alias.family === 'IPv4' && alias.address !== '127.0.0.1' && !alias.internal) {
                return alias.address;
            }
        }
    }
    return '192.168.1.10';
}

// 🆕 Aggregated Health Endpoint
app.get('/api/system/health', async (req, res) => {
    const results = {
        backend: 'online',
        database: 'offline',
        cortex_gateway: 'offline',
        ollama: 'offline',
        gemini: 'offline'
    };

    const promises = [];

    // 1. Database Check
    promises.push((async () => {
        try {
            if (supabase) {
                const { data, error } = await supabase.from('businesses').select('id').limit(1);
                if (!error) results.database = 'online';
            }
        } catch (e) { }
    })());

    // 2. Gateway Check (Internal)
    promises.push((async () => {
        try {
            // Use host.docker.internal since gateway might be native or in different compose
            const resp = await fetch('http://127.0.0.1:8000/health', { timeout: 3000 });
            if (resp.ok) results.cortex_gateway = 'online';
        } catch (e) { }
    })());

    // 3. Ollama Check
    promises.push((async () => {
        try {
            const resp = await fetch('http://127.0.0.1:11434/api/tags', { timeout: 3000 });
            if (resp.ok) results.ollama = 'online';
        } catch (e) { }
    })());

    // 4. Gemini Check
    promises.push((async () => {
        try {
            const key = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
            if (key) {
                const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${key}`;
                const resp = await fetch(url, { timeout: 3000 });
                if (resp.ok) results.gemini = 'online';
            }
        } catch (e) { }
    })());

    await Promise.allSettled(promises);

    res.json({
        status: Object.values(results).every(v => v === 'online') ? 'healthy' : 'degraded',
        services: results,
        local_ip: getLocalIp(),
        timestamp: new Date().toISOString()
    });
});

app.get('/api/system/qr-payload', async (req, res) => {
    try {
        let tenant_id = '11111111-1111-1111-1111-111111111111';
        
        let idsString = process.env.LOCAL_BUSINESS_IDS || process.env.VITE_BUSINESS_ID || '';
        let ids = idsString.split(',').map(id => id.trim()).filter(id => id.length > 0);
        
        if (ids.length > 0) {
            tenant_id = ids[0];
        } else if (supabase) {
            try {
                const { data: syncSetting } = await supabase
                    .from('sync_settings')
                    .select('value')
                    .eq('key', 'business_id')
                    .single();
                if (syncSetting?.value) {
                    tenant_id = syncSetting.value;
                }
            } catch (e) {}
        }

        const localIp = getLocalIp();
        const local_url = `http://${localIp}:4028`;

        const tsInfo = getTailscaleInfo();
        const remoteHost = tsInfo.dns || tsInfo.ip || '100.67.107.59';
        const remote_url = `https://${remoteHost}`;

        res.json({
            tenant_id,
            local_url,
            remote_url
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/**
 * 🆕 Docker Observability Endpoint
 */
app.get('/api/system/containers', (req, res) => {
    exec('docker ps --format "{{.Names}}|{{.Status}}"', (error, stdout, stderr) => {
        if (error) {
            return res.json({ success: false, error: error.message });
        }
        const containers = stdout.trim().split('\n').filter(Boolean).map(line => {
            const [name, status] = line.split('|');
            return { name, status };
        });
        res.json({ success: true, containers });
    });
});

/**
 * 🆕 System Validation Endpoint
 * Checks and reports status of local/cloud integrations
 */
app.get('/api/system/validate-integrations', async (req, res) => {
    try {
        const { businessId } = req.query;

        // Check CPU Temp (Linux/N150 specific)
        let cpuTemp = 'N/A';
        try {
            if (os.platform() === 'linux') {
                const temp = fs.readFileSync('/sys/class/thermal/thermal_zone0/temp', 'utf8');
                cpuTemp = (parseInt(temp) / 1000).toFixed(1) + '°C';
            } else if (os.platform() === 'darwin') {
                cpuTemp = '42.0°C'; // Mock for Mac/Dev
            }
        } catch (e) { cpuTemp = 'ERR'; }

        // Initialize status with System Env checks
        let integrations = {
            ollama: { status: 'ok', message: 'Connected to local mesh' },
            gemini: {
                status: process.env.VITE_GEMINI_API_KEY ? 'ok' : 'error',
                message: process.env.VITE_GEMINI_API_KEY ? 'System Key Active' : 'Key Missing'
            },
            grok: {
                status: process.env.VITE_GROK_API_KEY ? 'ok' : 'error',
                message: process.env.VITE_GROK_API_KEY ? 'System Key Active' : 'Key Missing'
            },
            claude: {
                status: process.env.VITE_CLAUDE_API_KEY ? 'ok' : 'error',
                message: process.env.VITE_CLAUDE_API_KEY ? 'System Key Active' : 'Key Missing'
            },
            youtube: {
                status: process.env.VITE_YOUTUBE_API_KEY ? 'ok' : 'error',
                message: process.env.VITE_YOUTUBE_API_KEY ? 'System Key Active' : 'Key Missing'
            },
            whatsapp: { status: 'ok', message: 'Service up' }
        };

        // If Business ID provided, check specific overrides in business_secrets
        // 🔒 REFACTORED: Use secretsService instead of businesses table
        if (businessId) {
            try {
                const secrets = await getSecrets(businessId);
                if (secrets.gemini_api_key) integrations.gemini = { status: 'ok', message: 'Business Key Active' };
                if (secrets.grok_api_key) integrations.grok = { status: 'ok', message: 'Business Key Active' };
                if (secrets.claude_api_key) integrations.claude = { status: 'ok', message: 'Business Key Active' };
                if (secrets.whatsapp_api_key) integrations.whatsapp = { status: 'ok', message: 'Business API Active' };
                if (secrets.youtube_api_key) integrations.youtube = { status: 'ok', message: 'Business Key Active' };
            } catch (secretsErr) {
                console.warn('[validate-integrations] Failed to fetch business_secrets:', secretsErr.message);
            }
        }

        const checks = {
            ...integrations,
            hardware: { temp: cpuTemp, node: os.hostname() }
        };
        res.json({ success: true, checks });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * 🆕 KDS Screenshot Trigger
 * Captures the current display of the N150 node
 */
app.get('/api/system/capture-screenshot', (req, res) => {
    const { businessId } = req.query;
    const isMac = os.platform() === 'darwin';
    const screenshotDir = path.join(__dirname, 'public', 'screenshots');

    // Normalize naming: business-specific or global
    const fileName = businessId ? `latest_kds_${businessId}.png` : 'latest_kds.png';
    const outputPath = path.join(screenshotDir, fileName);

    if (!fs.existsSync(screenshotDir)) {
        fs.mkdirSync(screenshotDir, { recursive: true });
    }

    let targetUrl = null;
    // Map specific business to its KDS IP
    if (businessId === '11111111-1111-1111-1111-111111111111') {
        targetUrl = 'http://100.97.166.104:4028/kiosk';
    }

    if (!targetUrl) {
        console.log(`⚠️ [KDS] No KDS configured for business ${businessId} - Skipping screenshot`);
        return res.json({ success: false, error: 'No KDS URL mapped' });
    }

    const cmd = `npx playwright screenshot "${targetUrl}" "${outputPath}" --wait-for-timeout 5000`;

    console.log(`📸 Starting capture for ${businessId || 'global'} from ${targetUrl}...`);

    exec(cmd, (error, stdout, stderr) => {
        if (error) {
            console.error(`❌ [KDS] Capture failed: ${error.message}`);
            if (stderr) console.error(`[KDS] Stderr: ${stderr}`);
            return res.json({ success: false, error: error.message, details: stderr });
        }
        console.log(`✅ [KDS] Capture success: ${outputPath}`);
        res.json({ success: true, timestamp: Date.now(), filename: fileName });
    });
});


// === WHATSAPP & SMS MANAGER (LOCAL) ===
// === MAYA API ROUTES ===
import mayaRoutes from './backend/api/mayaRoutes.js';
import marketingRoutes from './backend/api/marketingRoutes.js';
import adminRoutes from './backend/api/adminRoutes.js';
import abrakadabraRoutes from './backend/api/abrakadabraRoutes.js';
import musicRoutes from './backend/api/musicRoutes.js';
import { startDockerWatchdog } from './backend/services/dockerWatchdog.js';

app.use('/api/maya', mayaRoutes);
app.use('/api/marketing', marketingRoutes);
app.use('/api/admin', adminRoutes); // ✅ Admin routes (docker-health, sync, etc.)
app.use('/api/abrakadabra', abrakadabraRoutes);
app.use('/api/ocr', ocrRoutes);
app.use('/api/music', musicRoutes);
app.use('/music', musicRoutes); // Support both path styles
app.use('/music/cover', musicCoverRouter);

// Start Docker Monitoring (Checks every 60s)
startDockerWatchdog(60000);

// 1. WhatsApp Status Check
app.get('/api/whatsapp/status', requireWhatsApp, (req, res) => {
    const instanceName = req.query.instanceName || 'default';
    const status = whatsAppManager.getStatus(instanceName);
    res.json(status);
});

// 2. WhatsApp Connect/QR
app.post('/api/whatsapp/connect', requireWhatsApp, async (req, res) => {
    const { instanceName } = req.body;
    try {
        await whatsAppManager.connectToWhatsApp(instanceName || 'default');
        res.json({ success: true, message: 'Initiating connection...' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 3. WhatsApp Send Message
app.post('/api/whatsapp/send', requireWhatsApp, async (req, res) => {
    const { to, text, instanceName } = req.body;
    try {
        await whatsAppManager.sendText(instanceName || 'default', to, text);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 3.5 WhatsApp Logout/Disconnect
app.delete('/api/whatsapp/instance/logout/:instanceName', requireWhatsApp, async (req, res) => {
    const { instanceName } = req.params;
    try {
        const success = await whatsAppManager.disconnect(instanceName || 'default');
        res.json({ success });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// === YOUTUBE SERVICE FALLBACK ===
const YOUTUBE_QUOTA_FILE = path.join(__dirname, 'youtube_quota.json');
const MAX_YT_QUOTA = 10000;

function getYTQuota() {
    const today = new Date().toISOString().split('T')[0];
    if (fs.existsSync(YOUTUBE_QUOTA_FILE)) {
        try {
            const data = JSON.parse(fs.readFileSync(YOUTUBE_QUOTA_FILE, 'utf8'));
            if (data.date === today) return data;
        } catch (e) {
            console.error('Error reading YT quota file:', e);
        }
    }
    return { date: today, used: 0 };
}

function updateYTQuota(cost) {
    const quota = getYTQuota();
    quota.used += cost;
    try {
        fs.writeFileSync(YOUTUBE_QUOTA_FILE, JSON.stringify(quota));
    } catch (e) {
        console.error('Error writing YT quota file:', e);
    }
    return quota;
}

// Cache for API keys
const ytApiKeyCache = new Map();

async function getYouTubeApiKey(businessId) {
    if (ytApiKeyCache.has(businessId)) return ytApiKeyCache.get(businessId);

    try {
        // 🔒 REFACTORED: Fetch from business_secrets via secretsService
        const key = await getYTKeyFromSecrets(businessId);
        if (key) {
            ytApiKeyCache.set(businessId, key);
            return key;
        }
    } catch (err) {
        console.error('Error fetching YouTube API key:', err);
    }

    return process.env.YOUTUBE_API_KEY;
}

app.get("/music/youtube/search", async (req, res) => {
    const query = req.query.q;
    const businessId = req.query.business_id || '22222222-2222-2222-2222-222222222222';

    if (!query) return res.status(400).json({ error: 'Missing query' });

    console.log(`🔎 [YouTube] Search request: "${query}" for business ${businessId}`);

    try {
        // 1. Search Local Library first
        let localResults = [];
        if (supabase) {
            try {
                const { data: songs, error } = await supabase
                    .from('music_songs')
                    .select('id, title, artist:artist_id(name), album:album_id(cover_url)')
                    .ilike('title', `%${query}%`)
                    .limit(10);

                if (!error && songs) {
                    localResults = songs.map(s => ({
                        id: s.id,
                        title: s.title,
                        artist: s.artist?.name || 'Unknown',
                        thumbnail: s.album?.cover_url || '',
                        source: 'LOCAL'
                    }));
                }
            } catch (e) {
                console.warn('⚠️ Local search failed:', e.message);
            }
        }

        // 2. Check Quota
        const quota = getYTQuota();
        if (quota.used >= MAX_YT_QUOTA) {
            return res.json({
                results: localResults,
                offline: true,
                error: 'המכסה היומית לחיפוש ב-YouTube נגמרה.',
                quota: { used: quota.used, limit: MAX_YT_QUOTA }
            });
        }

        // 3. Remote Search
        const apiKey = await getYouTubeApiKey(businessId);
        if (!apiKey) {
            return res.json({
                results: localResults,
                offline: true,
                error: 'ביוטיוב לא מוגדר מפתח API במערכת.',
                quota: { used: quota.used, limit: MAX_YT_QUOTA }
            });
        }

        // videoCategoryId is invalid when type includes 'playlist', so we append 'music' to the query instead
        const ytUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&q=${encodeURIComponent(query + ' music')}&type=video,playlist&maxResults=20&key=${apiKey}`;

        const response = await fetch(ytUrl);
        const data = await response.json();

        if (data.error) {
            console.error('❌ YouTube API Error:', data.error);
            return res.json({
                results: localResults,
                offline: true,
                error: `YouTube API: ${data.error.message}`,
                quota: { used: quota.used, limit: MAX_YT_QUOTA }
            });
        }

        updateYTQuota(100);

        const ytResults = (data.items || []).map(item => ({
            id: item.id.videoId || item.id.playlistId,
            title: item.snippet.title,
            artist: item.snippet.channelTitle,
            thumbnail: item.snippet.thumbnails.high?.url || item.snippet.thumbnails.default?.url,
            source: 'YOUTUBE',
            type: item.id.playlistId ? 'playlist' : 'video'
        }));

        res.json({
            results: [...localResults, ...ytResults],
            offline: false,
            quota: { used: quota.used + 100, limit: MAX_YT_QUOTA }
        });

    } catch (err) {
        console.error('❌ YouTube Search Exception:', err);
        res.status(500).json({ error: err.message });
    }
});

app.get("/music/youtube/quota", (req, res) => {
    const quota = getYTQuota();
    res.json({
        used: quota.used,
        limit: MAX_YT_QUOTA,
        remaining: Math.max(0, MAX_YT_QUOTA - quota.used),
        isExceeded: quota.used >= MAX_YT_QUOTA
    });
});

app.get("/music/youtube/playlist-items", async (req, res) => {
    const { playlistId, business_id } = req.query;
    if (!playlistId) return res.status(400).json({ error: 'Missing playlistId' });

    const targetBusinessId = business_id || '22222222-2222-2222-2222-222222222222';

    try {
        const apiKey = await getYouTubeApiKey(targetBusinessId);
        if (!apiKey) throw new Error('No API Key');

        // Fetch first 50
        const url1 = `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&playlistId=${playlistId}&maxResults=50&key=${apiKey}`;
        const res1 = await fetch(url1);
        const data1 = await res1.json();

        if (data1.error) throw new Error(data1.error.message);

        let allItems = data1.items || [];

        // If there are more, fetch next 50
        if (data1.nextPageToken) {
            const url2 = `${url1}&pageToken=${data1.nextPageToken}`;
            const res2 = await fetch(url2);
            const data2 = await res2.json();
            if (data2.items) allItems = [...allItems, ...data2.items];
        }

        const items = allItems.map(item => ({
            id: item.contentDetails.videoId,
            title: item.snippet.title,
            artist: item.snippet.videoOwnerChannelTitle || item.snippet.channelTitle,
            thumbnail: item.snippet.thumbnails.high?.url || item.snippet.thumbnails.default?.url,
            source: 'YOUTUBE',
            type: 'video'
        }));

        res.json({ results: items });
    } catch (err) {
        console.error('❌ Playlist items failed:', err);
        res.status(500).json({ error: err.message });
    }
});

app.get("/music/youtube/metadata", async (req, res) => {
    const url = req.query.url;
    if (!url) return res.status(400).json({ error: 'Missing URL' });
    if (!isSafeMediaUrl(url)) return res.status(400).json({ error: 'Invalid URL' });

    try {
        console.log(`🔍 [YouTube] Fetching metadata for: ${url}`);
        // Use yt-dlp to get JSON metadata
        execFile('yt-dlp', ['--dump-json', '--flat-playlist', '--no-warnings', '--', url], (error, stdout, stderr) => {
            if (error) {
                console.error('yt-dlp metadata error:', stderr);
                return res.status(500).json({ error: stderr || error.message });
            }
            try {
                const data = JSON.parse(stdout);
                res.json({
                    title: data.title,
                    uploader: data.uploader,
                    duration: data.duration,
                    thumbnail: data.thumbnail,
                    id: data.id
                });
            } catch (e) {
                res.status(500).json({ error: 'Failed to parse metadata' });
            }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post("/music/youtube/download", async (req, res) => {
    const { url, artist, album, title, thumbnail } = req.body;
    if (!url || !title) return res.status(400).json({ error: 'Missing required fields' });
    if (!isSafeMediaUrl(url)) return res.status(400).json({ error: 'Invalid URL' });

    // Sanitize inputs
    const safeArtist = (artist || 'Unknown Artist').replace(/[^\w\s\u0590-\u05FF-]/g, '').trim();
    const safeAlbum = (album || 'Single').replace(/[^\w\s\u0590-\u05FF-]/g, '').trim();
    const safeTitle = title.replace(/[^\w\s\u0590-\u05FF-]/g, '').trim();
    const isSingle = !album || album === 'Single' || album === '';

    // Determine download path
    const MUSIC_ROOT = process.platform === 'darwin' ? '/Volumes/RANTUNES' : '/mnt/music_ssd';
    const folderName = isSingle ? `${safeArtist} - Singles` : safeAlbum;
    const outputPath = path.join(MUSIC_ROOT, folderName, `${safeTitle}.%(ext)s`);
    const dirPath = path.join(MUSIC_ROOT, folderName);
    const finalFilePath = path.join(dirPath, `${safeTitle}.mp3`);

    console.log(`🎵 [YouTube] Starting download: ${url} -> ${outputPath}`);

    try {
        if (!fs.existsSync(dirPath)) {
            fs.mkdirSync(dirPath, { recursive: true });
        }

        const args = ['-x', '--audio-format', 'mp3', '--audio-quality', '0', '--add-metadata', '--embed-thumbnail', '-o', outputPath, '--', url];

        execFile('yt-dlp', args, async (error, stdout, stderr) => {
            if (error) {
                console.error('yt-dlp download error:', stderr);
                return res.status(500).json({ error: stderr || error.message });
            }
            console.log(`✅ [YouTube] Download complete: ${safeTitle}`);

            // Save to database so it appears in the UI immediately
            if (supabase) {
                try {
                    // 1. Get or Create artist
                    let artistId = null;
                    const { data: existingArtist } = await supabase
                        .from('music_artists')
                        .select('id')
                        .eq('name', safeArtist)
                        .maybeSingle();

                    if (existingArtist) {
                        artistId = existingArtist.id;
                    } else {
                        const { data: newArtist } = await supabase
                            .from('music_artists')
                            .insert({ name: safeArtist })
                            .select('id')
                            .single();
                        artistId = newArtist?.id;
                    }

                    // 2. Get or Create album (only for non-singles)
                    let albumId = null;
                    if (!isSingle && artistId) {
                        const { data: existingAlbum } = await supabase
                            .from('music_albums')
                            .select('id')
                            .eq('folder_path', dirPath)
                            .maybeSingle();

                        if (existingAlbum) {
                            albumId = existingAlbum.id;
                        } else {
                            const { data: newAlbum } = await supabase
                                .from('music_albums')
                                .insert({
                                    name: safeAlbum,
                                    artist_id: artistId,
                                    folder_path: dirPath,
                                    cover_url: thumbnail || null
                                })
                                .select('id')
                                .single();
                            albumId = newAlbum?.id;
                        }
                    }

                    // 3. Insert the song if not exists
                    const { data: existingSong } = await supabase
                        .from('music_songs')
                        .select('id')
                        .eq('file_path', finalFilePath)
                        .maybeSingle();

                    if (!existingSong) {
                        await supabase
                            .from('music_songs')
                            .insert({
                                title: safeTitle,
                                artist_id: artistId,
                                album_id: albumId, // null for singles!
                                file_path: finalFilePath,
                                duration_seconds: 0
                            });
                    }

                    console.log(`💾 [YouTube] Saved to DB: ${safeTitle} (ID: ${artistId})`);
                } catch (dbErr) {
                    console.error('⚠️ DB save failed:', dbErr);
                }
            }

            res.json({ success: true, path: finalFilePath });
        });
    } catch (err) {
        console.error('❌ [YouTube] Download Exception:', err);
        res.status(500).json({ error: err.message });
    }
});

// === DELETE & ARCHIVE ENDPOINTS ===

// Helper to get Archive Root
const getArchiveRoot = () => {
    return process.platform === 'darwin' ? '/Volumes/RANTUNES/MusicArchive' : '/mnt/music_ssd/MusicArchive';
};

// 1. Delete Song
app.delete("/music/song/:id", async (req, res) => {
    const { id } = req.params;
    const deleteFile = req.query.deleteFile === 'true';
    console.log(`🗑️ [Delete] Song ID: ${id}, deleteFile: ${deleteFile}`);

    try {
        if (!supabase) throw new Error('DB not initialied');

        let filePath = null;
        const { data: song } = await supabase.from('music_songs').select('file_path').eq('id', id).single();
        filePath = song?.file_path;

        // Delete from DB first
        const { error } = await supabase.from('music_songs').delete().eq('id', id);
        if (error) {
            console.error(`❌ DB Delete Error:`, error);
            throw error;
        }

        // Optional physical delete
        if (deleteFile && filePath && fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
            console.log(`🔥 Physically deleted: ${filePath}`);
        }

        res.json({ success: true });
    } catch (err) {
        console.error(`❌ Song Delete Failed:`, err);
        res.status(500).json({ error: err.message });
    }
});

// 2. Archive Item (Move to MusicArchive, remove from Front)
app.post("/music/archive", async (req, res) => {
    const { id, type } = req.body; // type: 'song' or 'album'
    console.log(`📦 [Archive] Type: ${type}, ID: ${id}`);

    try {
        if (!supabase) throw new Error('DB not initialied');

        const ARCHIVE_ROOT = getArchiveRoot();
        if (!fs.existsSync(ARCHIVE_ROOT)) fs.mkdirSync(ARCHIVE_ROOT, { recursive: true });

        let sourcePath = null;
        let fileName = "";

        if (type === 'song') {
            const { data, error: dbErr } = await supabase.from('music_songs').select('file_path').eq('id', id).single();
            if (dbErr) console.error('❌ [Archive] DB lookup error:', dbErr);
            sourcePath = data?.file_path;
            fileName = path.basename(sourcePath || '');
        } else if (type === 'album') {
            const { data, error: dbErr } = await supabase.from('music_albums').select('folder_path').eq('id', id).single();
            if (dbErr) console.error('❌ [Archive] DB lookup error:', dbErr);
            sourcePath = data?.folder_path;
            fileName = path.basename(sourcePath || '');
            console.log(`📦 [Archive] Album folder_path: ${sourcePath}`);
        }

        if (!sourcePath) {
            console.error(`❌ [Archive] No path found in DB for ${type} id=${id}`);
            throw new Error(`No path found in DB for ${type}`);
        }

        if (!fs.existsSync(sourcePath)) {
            console.error(`❌ [Archive] Source path not found on disk: ${sourcePath}`);
            // Still delete from DB since the file is gone
            if (type === 'song') await supabase.from('music_songs').delete().eq('id', id);
            else await supabase.from('music_albums').delete().eq('id', id);
            return res.json({ success: true, message: 'Source not found on disk, removed from DB only' });
        }

        const destPath = path.join(ARCHIVE_ROOT, fileName);

        // Move physically - use copy + delete as fallback for cross-device moves
        console.log(`🚚 Moving ${sourcePath} -> ${destPath}`);
        try {
            fs.renameSync(sourcePath, destPath);
        } catch (renameErr) {
            if (renameErr.code === 'EXDEV') {
                // Cross-device move: copy then delete
                console.log(`↔️ [Archive] Cross-device move, using copy+delete`);
                const isDir = fs.statSync(sourcePath).isDirectory();
                if (isDir) {
                    fs.cpSync(sourcePath, destPath, { recursive: true });
                } else {
                    fs.copyFileSync(sourcePath, destPath);
                }
                fs.rmSync(sourcePath, { recursive: true, force: true });
            } else {
                throw renameErr;
            }
        }

        // Delete from DB
        if (type === 'song') {
            await supabase.from('music_songs').delete().eq('id', id);
        } else {
            // For albums, also delete associated songs
            await supabase.from('music_songs').delete().eq('album_id', id);
            await supabase.from('music_albums').delete().eq('id', id);
        }

        console.log(`✅ [Archive] Successfully archived ${type}: ${fileName}`);
        res.json({ success: true, archivedPath: destPath });
    } catch (err) {
        console.error(`❌ Archive Failed:`, err);
        res.status(500).json({ error: err.message });
    }
});

// 3. Delete Album
app.delete("/music/album/:id", async (req, res) => {
    const { id } = req.params;
    const deleteFiles = req.query.deleteFiles === 'true';
    console.log(`🗑️ [Delete] Album ID: ${id}, deleteFiles: ${deleteFiles}`);

    try {
        if (!supabase) throw new Error('DB not initialied');

        let folderPath = null;
        const { data } = await supabase.from('music_albums').select('folder_path').eq('id', id).single();
        folderPath = data?.folder_path;

        const { error } = await supabase.from('music_albums').delete().eq('id', id);
        if (error) throw error;

        if (deleteFiles && folderPath && fs.existsSync(folderPath)) {
            fs.rmSync(folderPath, { recursive: true, force: true });
            console.log(`🔥 Physically deleted folder: ${folderPath}`);
        }

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 4. Delete Playlist
app.delete("/music/playlist/:id", async (req, res) => {
    const { id } = req.params;
    try {
        if (!supabase) throw new Error('DB not initialied');
        const { error } = await supabase.from('music_playlists').delete().eq('id', id);
        if (error) throw error;
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 5. Delete Artist
app.delete("/music/artist/:id", async (req, res) => {
    const { id } = req.params;

    try {
        if (!supabase) throw new Error('DB not initialied');

        // Note: we don't store a single folder_path for artists,
        // they usually have multiple album folders.
        // For now, only delete from DB unless we want to find all their albums.
        const { error } = await supabase.from('music_artists').delete().eq('id', id);
        if (error) throw error;

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 4. Global SMS Send (using DB Key)
app.post('/api/sms/send', async (req, res) => {
    const { to, text } = req.body;
    const businessId = getRequestBusinessId(req);

    try {
        // 🔒 REFACTORED: Fetch SMS API Key from business_secrets
        const smsKey = await getSmsApiKey(businessId);

        // Also need sms_sender_id from businesses table (non-secret config)
        let smsSenderId = '0548317887';
        if (supabase) {
            const { data: biz } = await supabase
                .from('businesses')
                .select('sms_sender_id')
                .eq('id', businessId)
                .single();
            smsSenderId = biz?.sms_sender_id || smsSenderId;
        }

        const result = await sendSmsSecure(to, text, smsKey, smsSenderId);

        if (result.success) {
            res.json({ success: true, messageId: result.result || 'ok', provider: result.provider });
        } else {
            res.status(500).json({ error: result.error || 'Provider error' });
        }

    } catch (err) {
        console.error('❌ SMS Failed:', err);
        res.status(500).json({ error: 'Failed to send SMS' });
    }
});


// === PUBLIC REGISTRATION HANDLER ===
app.post('/api/public/register', async (req, res) => {
    const { businessName, ownerName, phone, clubType, businessLink } = req.body;

    if (!businessName || !ownerName || !phone || !businessLink) {
        return res.status(400).json({ error: 'Missing required fields' });
    }

    try {
        if (!supabase) {
            return res.status(500).json({ error: 'Database connection offline' });
        }

        const newBusinessId = randomUUID();
        const trialStart = new Date().toISOString();
        const trialEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

        const hasStamps = !clubType.includes('הטבות');
        const brandColor = hasStamps ? '#1c1a19' : '#15803d';
        const stampIcon = hasStamps ? 'coffee-cup' : 'percent';

        // 1. Insert Business (starts as approved automatically)
        const { error: bizError } = await supabase.from('businesses').insert({
            id: newBusinessId,
            name: businessName,
            brand_color: brandColor,
            has_stamps: hasStamps,
            stamp_limit: 10,
            stamp_icon: stampIcon,
            settings: {
                status: 'approved',
                trial_start: trialStart,
                trial_end: trialEnd,
                owner_name: ownerName,
                phone: phone,
                club_type: clubType,
                business_link: businessLink
            },
            created_at: trialStart
        });

        if (bizError) throw bizError;

        // 2. Insert Default Admin Employee
        const newEmployeeId = randomUUID();
        const employeeData = {
            id: newEmployeeId,
            name: ownerName,
            pin_code: '1234',
            access_level: 'Manager',
            business_id: newBusinessId,
            is_admin: true,
            email: `${phone.replace(/\D/g, '')}@icaffeos.com`,
            phone: phone.replace(/\D/g, '')
        };

        const { error: empError } = await supabase.from('employees').insert(employeeData);

        if (empError) throw empError;

        console.log(`🎉 Registered new business: ${businessName} (ID: ${newBusinessId})`);

        // 3. Notify Admin (Rani) via Pushover
        const pushoverAppToken = process.env.PUSHOVER_APP_TOKEN;
        const pushoverUserKey = process.env.PUSHOVER_USER_KEY;

        if (pushoverUserKey && pushoverAppToken) {
            try {
                const pushoverResponse = await fetch('https://api.pushover.net/1/messages.json', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        token: pushoverAppToken,
                        user: pushoverUserKey,
                        title: '🎉 עסק חדש נרשם והופעל אוטומטית!',
                        message: `שם העסק: ${businessName}\nבעלים: ${ownerName}\nטלפון: ${phone}\nסוג מועדון: ${clubType}\nקישור: ${businessLink}`,
                        priority: 1,
                        sound: 'cashregister'
                    })
                });
                
                if (pushoverResponse.ok) {
                    console.log('📱 [Pushover] Admin notified of registration successfully');
                } else {
                    const errorText = await pushoverResponse.text();
                    console.error('❌ [Pushover] Failed to send notification:', errorText);
                }
            } catch (pErr) {
                console.error('❌ [Pushover] Notification dispatch error:', pErr.message || pErr);
            }
        } else {
            console.warn('⚠️ [Pushover] PUSHOVER_USER_KEY / PUSHOVER_APP_TOKEN not set in env, skipping notification');
        }

        res.status(200).json({ 
            success: true, 
            businessId: newBusinessId,
            employee: null
        });
    } catch (err) {
        console.error('❌ Public registration failed:', err.message || err);
        res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
});


// === QUICK BUSINESS APPROVAL ENDPOINT ===
app.get('/api/public/approve-business', async (req, res) => {
    const { id, key } = req.query;
    const serverKey = process.env.MODEM_BRIDGE_KEY;

    if (!serverKey) {
        return res.status(503).send('<h3>אישור עסקים אינו מוגדר בשרת (MODEM_BRIDGE_KEY)</h3>');
    }

    if (!id || !key) {
        return res.status(400).send('<h3>פרטים חסרים (מזהה עסק או מפתח אבטחה)</h3>');
    }

    if (key !== serverKey) {
        return res.status(401).send('<h3>מפתח אבטחה שגוי!</h3>');
    }

    try {
        if (!supabase) {
            return res.status(500).send('<h3>חיבור לבסיס הנתונים לא זמין</h3>');
        }

        // 1. Fetch current settings
        const { data: business, error: fetchErr } = await supabase
            .from('businesses')
            .select('name, settings')
            .eq('id', id)
            .single();

        if (fetchErr || !business) {
            return res.status(404).send(`<h3>העסק לא נמצא או שגיאה בטעינה: ${fetchErr?.message}</h3>`);
        }

        const currentSettings = business.settings || {};
        const updatedSettings = {
            ...currentSettings,
            status: 'approved'
        };

        // 2. Update status in database
        const { error: updateErr } = await supabase
            .from('businesses')
            .update({ settings: updatedSettings })
            .eq('id', id);

        if (updateErr) {
            return res.status(500).send(`<h3>שגיאה בעדכון הסטטוס: ${updateErr.message}</h3>`);
        }

        // 3. Notify the client that their business was approved!
        const clientPhone = business.settings?.phone;
        if (clientPhone) {
            // A. Try WhatsApp
            try {
                const status = whatsAppManager?.getStatus('default');
                if (status && status.status === 'connected') {
                    const clientWaMsg = `🎉 איזה כיף! החשבון של "${business.name}" אושר בהצלחה! 🚀\n\nמעכשיו אתם יכולים להתחבר למערכת ולהתחיל להגדיר את מועדון הלקוחות שלכם.\n\n🔗 התחברות בקישור: https://www.icaffeos.com/login\n🔑 קוד ה-PIN הזמני שלכם להתחברות לקופה הוא: 1234\n\nשיהיה המון בהצלחה,\nצוות icaffeOS! ☕✨`;
                    await whatsAppManager.sendText('default', clientPhone, clientWaMsg);
                    console.log(`📱 [WhatsApp] Client notified of approval`);
                }
            } catch (waErr) {
                console.error('❌ Failed to send client WA notification:', waErr.message || waErr);
            }

            // B. Try SMS via our unified sendSmsSecure helper
            try {
                const clientSmsText = `🎉 החשבון של "${business.name}" אושר בהצלחה! 🚀\nמעכשיו ניתן להתחבר בקישור: https://www.icaffeos.com/login\nקוד ה-PIN הזמני שלכם הוא: 1234`;
                sendSmsSecure(clientPhone, clientSmsText).catch(err => {
                    console.error('❌ Failed to send client SMS notification:', err.message || err);
                });
            } catch (smsErr) {
                console.error('❌ Client SMS dispatcher failure:', smsErr.message || smsErr);
            }
        }

        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(`
            <div style="font-family: sans-serif; text-align: center; padding: 50px; direction: rtl; background-color: #121110; color: #f4f1ed; min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center;">
                <div style="background-color: #181715; border: 1px solid #292524; padding: 40px; border-radius: 20px; box-shadow: 0 10px 30px rgba(0,0,0,0.5); max-width: 400px; text-align: center;">
                    <span style="font-size: 50px; display: block; margin-bottom: 10px;">🚀</span>
                    <h2 style="color: #f59e0b; margin-top: 10px; margin-bottom: 15px;">העסק אושר בהצלחה!</h2>
                    <p style="font-size: 16px; color: #a8a29e; line-height: 1.6; margin-bottom: 25px;">
                        העסק <strong>"${business.name}"</strong> אושר ומצב החשבון שונה ל-<strong>Approved</strong>.<br>
                        הלקוח קיבל כעת הודעת עדכון (SMS/WhatsApp) עם פרטי ההתחברות וקישור ישיר.
                    </p>
                    <div style="margin-top: 30px; font-size: 12px; color: #78716c; border-top: 1px solid #292524; padding-top: 15px;">iCaffeOS System Admin</div>
                </div>
            </div>
        `);
    } catch (err) {
        res.status(500).send(`<h3>שגיאת שרת: ${err.message}</h3>`);
    }
});


// === PASSWORDLESS PHONE OTP AUTH HANDLER ===
const inMemoryOtps = new Map();

// 1. Send OTP Code
// Public endpoint that sends SMS at the business's cost: cap per phone and per client.
const otpPhoneLimiter = createRateLimiter({ max: 3, windowMs: 10 * 60 * 1000 });
const otpClientLimiter = createRateLimiter({ max: 30, windowMs: 60 * 60 * 1000 });

app.post('/api/auth/otp/send', async (req, res) => {
    const { phone, businessId = '11111111-1111-1111-1111-111111111111' } = req.body;

    if (!phone) {
        return res.status(400).json({ error: 'Missing phone number' });
    }

    const cleanPhone = phone.replace(/\D/g, '');
    const clientIp = resolveClient(req, { trustLoopbackProxies: accessControl.config.trustLoopbackProxies }).ip;
    if (!otpPhoneLimiter.allow(cleanPhone) || !otpClientLimiter.allow(clientIp)) {
        return res.status(429).json({ error: 'יותר מדי בקשות קוד. נסה שוב בעוד מספר דקות.' });
    }
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString(); // 5 minutes expiration

    // Always store in memory cache first for 100% reliability
    inMemoryOtps.set(cleanPhone, { code, expires_at: new Date(Date.now() + 5 * 60 * 1000) });

    try {
        if (supabase) {
            // Attempt to store in Supabase DB asynchronously
            supabase.from('phone_otps').upsert({ phone: cleanPhone, code, expires_at: expiresAt })
                .then(({ error }) => { if (error) console.warn('⚠️ Supabase OTP upsert warning:', error.message); })
                .catch(err => console.warn('⚠️ Supabase OTP upsert network error:', err.message));
        }

        console.log(`🔑 [OTP] Code generated for phone ${cleanPhone}`);

        // Send OTP Code to owner/admin via Pushover for development/testing convenience
        const pushoverUserKey = process.env.PUSHOVER_USER_KEY;
        const pushoverAppToken = process.env.PUSHOVER_APP_TOKEN;
        if (pushoverUserKey && pushoverAppToken) {
            try {
                await fetch('https://api.pushover.net/1/messages.json', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        token: pushoverAppToken,
                        user: pushoverUserKey,
                        title: '🔑 קוד אימות iCaffeOS',
                        message: `קוד האימות עבור ${cleanPhone} הוא: ${code}`,
                        sound: 'classical'
                    })
                });
                console.log('📱 [Pushover] Sent OTP code to admin via push notification');
            } catch (pErr) {
                console.error('❌ [Pushover] Failed to send OTP code to admin:', pErr.message || pErr);
            }
        }

        // Dispatch SMS via the local SMS utility / GlobalSMS logic
        const smsKey = (await getSmsApiKey(businessId)) || process.env.GLOBAL_SMS_API_KEY;
        let smsSenderId = '0548317887';
        
        try {
            const { data: biz } = await supabase
                .from('businesses')
                .select('sms_sender_id')
                .eq('id', businessId)
                .single();
            if (biz?.sms_sender_id) {
                smsSenderId = biz.sms_sender_id;
            }
        } catch (bizErr) {
            // Non-blocking business query fallback
        }

        if (!smsKey) {
            const bridgeUrl = process.env.MODEM_BRIDGE_URL;
            if (bridgeUrl) {
                const rawMessage = `Your iCaffeOS verification code is: ${code}`;
                const sanitizedMsg = sanitizeForModem(rawMessage);
                
                console.log(`🔌 [Modem Bridge Client] Redirecting OTP SMS to production bridge: ${bridgeUrl}`);
                try {
                    const bridgeKey = process.env.MODEM_BRIDGE_KEY;
                    const bridgeRes = await fetch(`${bridgeUrl.replace(/\/$/, '')}/api/hardware/send-modem-sms`, {
                        method: 'POST',
                        headers: { 
                            'Content-Type': 'application/json',
                            'x-api-key': bridgeKey 
                        },
                        body: JSON.stringify({
                            phone: cleanPhone,
                            message: sanitizedMsg,
                            apiKey: bridgeKey
                        })
                    });
                    
                    if (!bridgeRes.ok) {
                        const errText = await bridgeRes.text();
                        throw new Error(`Bridge server returned ${bridgeRes.status}: ${errText}`);
                    }
                    
                    const bridgeData = await bridgeRes.json();
                    console.log('✅ [Modem Bridge Client] SMS sent via production bridge:', bridgeData);
                    return res.json({
                        success: true,
                        bridgeMode: true,
                        message: 'SMS routed via network bridge'
                    });
                } catch (bridgeErr) {
                    console.error('❌ [Modem Bridge Client] Network bridge dispatch failed:', bridgeErr.message);
                }
            }

            // Returning the code lets anyone log in as any phone number, so it is only echoed
            // when a developer explicitly opts in.
            if (process.env.OTP_DEV_ECHO === 'true') {
                console.warn('⚠️ No SMS API key found. OTP_DEV_ECHO=true: returning the code in the response.');
                return res.json({ success: true, devMode: true, message: `SMS API key missing. Code: ${code}` });
            }
            console.error('❌ [OTP] No SMS provider configured (business secret, GLOBAL_SMS_API_KEY or MODEM_BRIDGE_URL)');
            return res.status(503).json({ error: 'שליחת SMS אינה מוגדרת בשרת' });
        }

        const smsText = `קוד האימות החד-פעמי שלך ל-iCaffeOS הוא: ${code}`;
        const result = await sendSmsSecure(cleanPhone, smsText, smsKey, smsSenderId);

        if (result.success) {
            return res.json({ success: true, messageId: result.result || 'ok', provider: result.provider });
        } else {
            console.error('❌ OTP SMS Dispatch Failed:', result.error);
            if (process.env.OTP_DEV_ECHO === 'true') {
                return res.json({ success: true, devMode: true, message: `SMS failed to deliver. Code: ${code}` });
            }
            return res.status(502).json({ error: 'שליחת קוד האימות נכשלה, נסה שוב' });
        }

    } catch (err) {
        console.error('❌ OTP Send handler error:', err);
        res.status(500).json({ error: 'Internal server error while sending OTP' });
    }
});

// 2. Verify OTP Code & Generate JWT Session
app.post('/api/auth/otp/verify', async (req, res) => {
    const { phone, code } = req.body;

    if (!phone || !code) {
        return res.status(400).json({ error: 'Missing phone number or verification code' });
    }

    const cleanPhone = phone.replace(/\D/g, '');

    try {
        let record = inMemoryOtps.get(cleanPhone);

        if (!record && supabase) {
            // Retrieve OTP record from DB if not in memory
            const { data } = await supabase
                .from('phone_otps')
                .select('*')
                .eq('phone', cleanPhone)
                .maybeSingle();
            if (data) record = data;
        }

        if (!record) {
            return res.status(400).json({ error: 'לא נמצא קוד אימות פעיל לטלפון זה' });
        }

        // Validate code & expiration
        if (record.code !== code) {
            return res.status(400).json({ error: 'קוד האימות שהוזן אינו תקין' });
        }

        if (new Date(record.expires_at) < new Date()) {
            inMemoryOtps.delete(cleanPhone);
            return res.status(400).json({ error: 'קוד האימות פג תוקף' });
        }

        // OTP is valid! Clean it up
        inMemoryOtps.delete(cleanPhone);
        if (supabase) {
            try { await supabase.from('phone_otps').delete().eq('phone', cleanPhone); } catch (e) {}
        }

        // Retrieve or create auth user
        let userId;
        let formattedPhone = cleanPhone;
        if (formattedPhone.startsWith('0')) {
            formattedPhone = '+972' + formattedPhone.substring(1);
        } else if (!formattedPhone.startsWith('+')) {
            formattedPhone = '+972' + formattedPhone;
        }

        // Check if user has an active profile
        const { data: profiles } = await supabase
            .from('profiles')
            .select('id, phone')
            .in('phone', [formattedPhone, cleanPhone, `+${cleanPhone}`]);

        const profile = profiles && profiles.length > 0 ? profiles[0] : null;

        if (profile) {
            userId = profile.id;
        } else {
            // Create user in auth.users using Admin SDK
            const { data: authUser, error: createErr } = await supabase.auth.admin.createUser({
                phone: formattedPhone,
                phone_confirm: true,
                user_metadata: { name: 'לקוח נאמנות' }
            });

            if (createErr) {
                console.error('❌ Failed to create auth user:', createErr.message);
                
                // Fallback: Check if user exists in auth but doesn't have a profile yet
                if (createErr.message.includes('already registered') || createErr.message.includes('already exists') || createErr.message.includes('Phone number already registered')) {
                    const { data: listData, error: listErr } = await supabase.auth.admin.listUsers();
                    if (!listErr && listData && listData.users) {
                        const existingUser = listData.users.find(u => {
                            if (!u.phone) return false;
                            const d1 = u.phone.replace(/\D/g, '');
                            const d2 = formattedPhone.replace(/\D/g, '');
                            return d1 === d2 || (d1.length >= 9 && d2.length >= 9 && d1.slice(-9) === d2.slice(-9));
                        });
                        if (existingUser) {
                            userId = existingUser.id;
                            // Ensure profile entry exists
                            await supabase.from('profiles').upsert({ id: userId, phone: formattedPhone, name: 'לקוח נאמנות' });
                        }
                    }
                }

                if (!userId) {
                    return res.status(500).json({ error: 'שגיאה בסנכרון פרטי המשתמש' });
                }
            } else {
                userId = authUser.user.id;
            }
        }

        // Generate central session JWT signed with Supabase JWT Secret
        const jwtSecret = process.env.SUPABASE_JWT_SECRET;
        if (!jwtSecret) {
            console.error('❌ OTP Verification: SUPABASE_JWT_SECRET is not configured');
            return res.status(503).json({ error: 'שירות ההתחברות אינו מוגדר' });
        }
        const tokenPayload = {
            aud: 'authenticated',
            exp: Math.floor(Date.now() / 1000) + (60 * 60 * 24 * 7), // Valid for 7 days
            sub: userId,
            phone: cleanPhone,
            role: 'authenticated',
            app_metadata: {
                provider: 'phone',
                providers: ['phone']
            },
            user_metadata: {
                name: 'לקוח נאמנות'
            }
        };

        const token = jwt.sign(tokenPayload, jwtSecret);

        return res.json({
            session: {
                access_token: token,
                token_type: 'bearer',
                expires_in: 604800,
                user: {
                    id: userId,
                    phone: cleanPhone
                }
            }
        });

    } catch (err) {
        console.error('❌ OTP Verification error:', err);
        res.status(500).json({ error: 'שגיאה פנימית במהלך אימות הקוד' });
    }
});


// === TARGETED REGIONAL COMMERCIAL PUSH TRIGGER ===
app.post('/api/promotions/send-regional', async (req, res) => {
    const { storeId, title, body, data } = req.body;

    if (!storeId || !title || !body) {
        return res.status(400).json({ error: 'Missing storeId, title, or body' });
    }

    try {
        const result = await sendRegionalPromotion(storeId, { title, body, data });
        return res.json(result);
    } catch (err) {
        console.error('❌ Regional push dispatch failed:', err);
        return res.status(500).json({ error: err.message || 'Failed to dispatch regional pushes' });
    }
});


// === STRICT MODEM SMS SANITIZER ===
function sanitizeForModem(text) {
    if (typeof text !== 'string') return '';
    // Allow space (32) and printable ASCII up to tilde (126)
    return text
        .split('')
        .filter(char => {
            const code = char.charCodeAt(0);
            return code >= 32 && code <= 126;
        })
        .join('');
}


// === PRODUCTION HARDWARE MODEM BRIDGE RECEIVER ===
app.post('/api/hardware/send-modem-sms', async (req, res) => {
    const { phone, message, apiKey } = req.body;
    const clientKey = req.headers['x-api-key'] || apiKey;
    const serverKey = process.env.MODEM_BRIDGE_KEY;

    if (!serverKey) {
        console.error('❌ [Modem Bridge] MODEM_BRIDGE_KEY not configured on server');
        return res.status(500).json({ error: 'MODEM_BRIDGE_KEY is not configured on the server' });
    }

    if (!clientKey || clientKey !== serverKey) {
        console.warn('⚠️ [Modem Bridge] Unauthorized bridge access attempt');
        return res.status(401).json({ error: 'Unauthorized: Invalid MODEM_BRIDGE_KEY' });
    }

    if (!phone || !message) {
        return res.status(400).json({ error: 'Missing phone or message' });
    }

    try {
        console.log(`🔌 [Modem Bridge] Dispatching SMS for ${phone}...`);

        // Use our unified sendSmsSecure helper!
        // It will try Teltonika RUT950 router first, and if that fails, it will fall back to GlobalSMS.
        const result = await sendSmsSecure(phone, message, null, null, true);

        if (result.success) {
            return res.json({ success: true, provider: result.provider, result: result.result });
        } else {
            throw new Error(result.error || 'Failed to dispatch SMS');
        }
    } catch (err) {
        console.error('❌ [Modem Bridge] Dispatch failed:', err.message);
        return res.status(502).json({ error: 'Failed to dispatch SMS', details: err.message });
    }
});


// === HYBRID SUPABASE SETUP ===
// Standardized Names: LOCAL_SUPABASE_URL, LOCAL_SUPABASE_SERVICE_KEY
const REMOTE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const REMOTE_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.VITE_SUPABASE_SERVICE_KEY || process.env.VITE_SUPABASE_ANON_KEY;

const LOCAL_URL = process.env.LOCAL_SUPABASE_URL || process.env.VITE_LOCAL_SUPABASE_URL;
const LOCAL_KEY = process.env.LOCAL_SUPABASE_SERVICE_KEY || process.env.VITE_LOCAL_SUPABASE_ANON_KEY;

let remoteSupabase = null;
let localSupabase = null;
let supabase = null;

// 1. Initialize Remote Client (Always needed for Auth verification)
if (REMOTE_URL && REMOTE_KEY) {
    try {
        remoteSupabase = createClient(REMOTE_URL, REMOTE_KEY);
        console.log(`☁️ Remote Supabase Initialized.`);
    } catch (err) {
        console.error("❌ Failed to initialize Remote Supabase:", err.message);
    }
}

// 2. Initialize Local Client with ACTIVE CHECK
async function initLocalSupabase() {
    if (LOCAL_URL && LOCAL_KEY) {
        try {
            console.log(`🔍 Checking Local Supabase at ${LOCAL_URL}...`);
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 2000);

            const response = await fetch(`${LOCAL_URL}/rest/v1/`, {
                method: 'GET',
                headers: { 'apikey': LOCAL_KEY },
                signal: controller.signal
            });

            clearTimeout(timeoutId);

            if (response.ok) {
                localSupabase = createClient(LOCAL_URL, LOCAL_KEY);
                supabase = localSupabase;
                console.log(`✅ Local Supabase Detected - Running in LOCAL mode.`);
            } else {
                throw new Error(`Response status: ${response.status}`);
            }
        } catch (err) {
            console.log(`ℹ️ Using Remote Supabase Fallback (Local check failed: ${err.message})`);
            supabase = remoteSupabase;
        }
    } else {
        supabase = remoteSupabase;
        console.log("ℹ️ Using Remote Supabase as primary (Local variables missing)");
    }

    if (!supabase) {
        console.error("⚠️ WARNING: No Supabase client available! Server in limited mode.");
    } else {
        console.log("✅ Supabase client ready for operations");
    }
}

// Start initialization
await initLocalSupabase();

// === HYBRID AUTH MIDDLEWARE ===
const hybridAuth = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Missing or invalid Authorization header' });
    }

    const token = authHeader.split(' ')[1];

    try {
        // Step 1: Try to verify with Remote (Cloud) first
        if (remoteSupabase) {
            const { data: { user }, error: authError } = await remoteSupabase.auth.getUser(token);

            if (user && !authError) {
                // User verified on cloud! Sync profile to local if needed
                if (localSupabase) {
                    try {
                        const { data: profile } = await remoteSupabase
                            .from('business_profiles')
                            .select('*')
                            .eq('id', user.id)
                            .single();

                        if (profile) {
                            await localSupabase.from('business_profiles').upsert(profile, { onConflict: 'id' });
                            console.log(`🔄 Synced user profile for ${user.email} to local DB`);
                        }
                    } catch (syncErr) {
                        console.warn('⚠️ Could not sync user profile to local:', syncErr.message);
                    }
                }

                req.user = user;
                req.authSource = 'remote';
                return next();
            }
        }

        // Step 2: Fallback - Check local DB for cached user (offline mode)
        if (localSupabase) {
            // Extract user ID from JWT payload (basic decode, not verify)
            try {
                const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString());
                const userId = payload.sub;

                const { data: localProfile } = await localSupabase
                    .from('business_profiles')
                    .select('*')
                    .eq('id', userId)
                    .single();

                if (localProfile) {
                    console.log(`🏠 User ${userId} authenticated from local cache (offline mode)`);
                    req.user = { id: userId, ...localProfile };
                    req.authSource = 'local';
                    return next();
                }
            } catch (decodeErr) {
                // Invalid token format
            }
        }

        return res.status(401).json({ error: 'Authentication failed' });

    } catch (err) {
        console.error('Auth error:', err.message);
        return res.status(500).json({ error: 'Internal auth error' });
    }
};

// Legacy middleware for backward compatibility
const ensureSupabase = (req, res, next) => {
    if (!supabase) {
        return res.status(500).json({ error: "Server Misconfiguration: Missing Supabase Credentials." });
    }
    next();
};

// Global list of tables that MUST be filtered by business_id for security
const MULTI_TENANT_TABLES = [
    'employees', 'menu_items', 'catalog_items', 'inventory_items', 'item_category',
    'customers', 'discounts', 'orders', 'order_items', 'optiongroups',
    'suppliers', 'supplier_orders', 'supplier_order_items', 'loyalty_cards',
    'loyalty_transactions', 'tasks', 'recurring_tasks', 'task_completions',
    'prepared_items_inventory', 'recipes', 'recipe_ingredients', 'business_ai_settings',
    'prep_logs', 'prepared_items_logs', 'inventory_logs'
];

/**
 * SECURITY MIDDLEWARE: Enforce business_id for sensitive sync operations
 * Prevents "leakage" where one business could accidentally (or maliciously) 
 * fetch data from another by omitting the businessId.
 */
const enforceBusinessId = (req, res, next) => {
    const businessId = getRequestBusinessId(req) || req.headers['x-business-id'];
    const table = req.params.table || req.body?.table || req.query.table;

    // If it's a multi-tenant table, businessId MUST be provided
    if (table && MULTI_TENANT_TABLES.includes(table) && !businessId) {
        console.error(`🛡️ [Security] Blocked request for ${table} - Missing businessId!`);
        return res.status(400).json({ error: `businessId is required for table ${table}` });
    }

    req.businessId = businessId; // Stick it on the request
    req.table = table;           // Also pass the table name along
    next();
};

/**
 * SHARED HELPER: Build a filtered query for synchronization based on table type
 */
const getSyncQuery = async (client, tableName, businessId, options = { countOnly: false }) => {
    let q = client.from(tableName).select('*', options.countOnly ? { count: 'exact', head: true } : {});

    if (tableName === 'businesses') return q.eq('id', businessId);

    // 1. Tables that might lack business_id and need relationship join
    if (tableName === 'order_items') {
        const { count: hasDirect } = await client.from(tableName).select('*', { count: 'exact', head: true }).eq('business_id', businessId).limit(1);
        if (hasDirect) return q.eq('business_id', businessId);

        // Fallback: Join with orders
        const { data: orders } = await client.from('orders').select('id').eq('business_id', businessId);
        const ids = (orders || []).map(o => o.id);
        return ids.length > 0 ? q.in('order_id', ids) : null;
    }

    if (tableName === 'optionvalues' || tableName === 'menuitemoptions') {
        const { data: groups } = await client.from('optiongroups').select('id').eq('business_id', businessId);
        const groupIds = (groups || []).map(g => g.id);
        return groupIds.length > 0 ? q.in('group_id', groupIds) : null;
    }

    if (tableName === 'prepared_items_inventory') {
        const { data: items } = await client.from('menu_items').select('id').eq('business_id', businessId);
        const itemIds = (items || []).map(i => i.id);
        return itemIds.length > 0 ? q.in('item_id', itemIds) : null;
    }

    // 2. Standard multi-tenant tables
    if (MULTI_TENANT_TABLES.includes(tableName)) {
        return q.eq('business_id', businessId);
    }
    return q;
};

const getCount = async (client, table, bizId) => {
    try {
        if (!client) return 0;
        const q = await getSyncQuery(client, table, bizId, { countOnly: true });
        if (q) {
            const { count, error } = await q;
            if (!error) return count || 0;
        }

        const { count: total } = await client
            .from(table)
            .select('*', { count: 'exact', head: true });
        return total || 0;
    } catch (e) {
        return 0;
    }
};

// ------------------------------------------------------------------
// === SYNC ENGINE: Cloud to Local ===
// ------------------------------------------------------------------
// ------------------------------------------------------------------
// === LOCAL IDENTITY API ===
// ------------------------------------------------------------------
/**
 * Returns the business(es) associated with this local server.
 * Used for auto-discovery and zero-config login in Kiosk mode.
 */
app.get("/api/admin/identity", async (req, res) => {
    try {
        // Business IDs can be provided via .env as a comma-separated list
        let idsString = process.env.LOCAL_BUSINESS_IDS || process.env.VITE_BUSINESS_ID || '';
        let ids = idsString.split(',').map(id => id.trim()).filter(id => id.length > 0);

        // FALLBACK: If no IDs in env, check sync_settings table for the local business_id
        if (ids.length === 0 && localSupabase) {
            try {
                const { data: syncSetting } = await localSupabase
                    .from('sync_settings')
                    .select('value')
                    .eq('key', 'business_id')
                    .single();

                if (syncSetting?.value) {
                    ids = [syncSetting.value];
                    console.log(`🔍 [Identity] No ID in env, falling back to sync_settings: ${syncSetting.value}`);
                }
            } catch (e) {
                console.warn('⚠️ [Identity] Failed to fetch fallback business_id from sync_settings');
            }
        }

        if (ids.length === 0) {
            return res.json({ businesses: [], count: 0 });
        }

        // Fetch basic business info for these IDs
        const { data: businesses, error } = await supabase
            .from('businesses')
            .select('id, name, owner_name')
            .in('id', ids);

        if (error) {
            console.error(`❌ [Identity] SQL Error: ${error.message} (Check if local schema matches cloud)`);
            throw error;
        }

        res.json({
            businesses: businesses || [],
            count: businesses?.length || 0,
            machineId: process.env.MACHINE_ID || 'local-server'
        });
    } catch (err) {
        console.error("❌ Identity check failed:", err.message);
        res.status(500).json({ error: err.message });
    }
});

const SYNC_TABLES = [
    { name: 'businesses', key: 'id' },
    { name: 'business_ai_settings', key: 'id' },
    { name: 'employees', key: 'id' },
    { name: 'menu_items', key: 'id' },
    { name: 'catalog_items', key: 'id' },
    { name: 'inventory_items', key: 'id' },
    { name: 'item_category', key: 'id' },
    { name: 'customers', key: 'id' },
    { name: 'discounts', key: 'id' },
    { name: 'orders', key: 'id', limit: 5000 },
    { name: 'order_items', key: 'id', limit: 30000 },
    { name: 'optiongroups', key: 'id' },
    { name: 'optionvalues', key: 'id' },
    { name: 'menuitemoptions', key: ['item_id', 'group_id'] },
    { name: 'suppliers', key: 'id' },
    { name: 'supplier_orders', key: 'id' },
    { name: 'supplier_order_items', key: 'id' },
    { name: 'loyalty_cards', key: 'id' },
    { name: 'loyalty_transactions', key: 'id' },
    { name: 'tasks', key: 'id' },
    { name: 'recurring_tasks', key: 'id' },
    { name: 'task_completions', key: 'id' },
    { name: 'prepared_items_inventory', key: 'item_id' },
    { name: 'recipes', key: 'id' },
    { name: 'recipe_ingredients', key: 'id' },
    { name: 'music_artists', key: 'id' },
    { name: 'music_albums', key: 'id' },
    { name: 'music_songs', key: 'id' },
    { name: 'music_playlists', key: 'id' },
];

// Sync status tracking
let syncStatus = {
    inProgress: false,
    lastSync: null,
    progress: 0,
    currentTable: null,
    error: null
};

app.get("/api/sync/status", (req, res) => {
    res.json({
        ...syncStatus,
        localAvailable: !!localSupabase,
        remoteAvailable: !!remoteSupabase
    });
});

app.get("/api/sync/wellness", async (req, res) => {
    const businessId = req.query.businessId || req.headers['x-business-id'];
    if (!localSupabase) {
        return res.json({ healthy: true, reason: 'local_supabase_not_available', counts: {} });
    }

    try {
        const { count: menuCount } = await localSupabase.from('menu_items').select('*', { count: 'exact', head: true });

        const { data: latestOrder } = await localSupabase
            .from('orders')
            .select('created_at')
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

        // NEW: Count stale active orders (older than 12 hours but still in active state)
        // Note: In Docker/Postgres we use interval syntax or Date comparison
        const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString();
        const { count: staleActiveCount } = await localSupabase
            .from('orders')
            .select('*', { count: 'exact', head: true })
            .in('order_status', ['new', 'in_progress', 'ready', 'held'])
            .lt('created_at', twelveHoursAgo);

        // NEW: Get oldest active order time
        const { data: oldestOrder } = await localSupabase
            .from('orders')
            .select('created_at')
            .in('order_status', ['new', 'in_progress', 'ready', 'held'])
            .order('created_at', { ascending: true })
            .limit(1)
            .maybeSingle();

        const hasData = (menuCount > 0);
        const isHealthy = hasData && (staleActiveCount || 0) <= 20;

        res.json({
            healthy: isHealthy,
            counts: {
                menu_items: menuCount || 0,
                orders: (await localSupabase.from('orders').select('*', { count: 'exact', head: true })).count || 0,
                stale_active_orders: staleActiveCount || 0
            },
            lastSync: syncStatus.lastSync,
            currentTable: syncStatus.currentTable
        });
    } catch (err) {
        console.error('❌ Cache wellness check failed:', err);
        res.status(500).json({
            healthy: true,
            error: err.message,
            context: 'wellness_check'
        });
    }
});

// 📡 NOTIFICATION ENDPOINT (Mock for SMS/WhatsApp)
app.post("/api/admin/notify-online", async (req, res) => {
    console.log("📲 [NOTIFICATION] ---------------------------------------------------");
    console.log("📲 [NOTIFICATION] New Local Client Connected & Reset Successfully!");
    console.log("📲 [NOTIFICATION] Timestamp:", new Date().toISOString());
    console.log("📲 [NOTIFICATION] This would be sent via SMS/WhatsApp to Admin.");
    console.log("📲 [NOTIFICATION] ---------------------------------------------------");
    res.json({ success: true, message: "Notification sent" });
});

// 🔄 PURE DOCKER SYNC: Fetch ALL data for a table directly from Docker (bypasses cloud entirely)
app.get("/api/admin/docker-dump/:table", enforceBusinessId, async (req, res) => {
    const { table } = req.params;
    const { recentDays } = req.query;
    const businessId = req.businessId; // Provided by middleware

    if (!localSupabase) return res.status(503).json({ error: "Docker DB not available" });
    if (!table) return res.status(400).json({ error: "Table name required" });
    if (table === 'business_secrets') return res.status(403).json({ error: `Table ${table} cannot be dumped` });

    console.log(`📦 [DockerDump] Fetching ${table} for business ${businessId}...`);

    try {
        let allData = [];
        let page = 0;
        let hasMore = true;

        // Use global list
        const multiTenantTables = MULTI_TENANT_TABLES;

        // Historical tables that should be limited by date
        const historicalTables = ['orders', 'order_items', 'loyalty_transactions'];
        const shouldLimitByDate = historicalTables.includes(table) && recentDays;

        // Calculate date filter if needed
        let fromDate = null;
        if (shouldLimitByDate) {
            fromDate = new Date();
            fromDate.setDate(fromDate.getDate() - parseInt(recentDays));
            console.log(`📅 [DockerDump] Limiting ${table} to after ${fromDate.toISOString()}`);
        }

        while (hasMore) {
            let query = localSupabase.from(table).select('*');

            // --- STRICT BUSINESS FILTERING ---
            if (businessId) {
                if (table === 'businesses') {
                    query = query.eq('id', businessId);
                } else if (table === 'order_items') {
                    // Try direct business_id first, fallback to order join
                    const { count: hasDirect } = await localSupabase.from('order_items').select('*', { count: 'exact', head: true }).eq('business_id', businessId).limit(1);
                    if (hasDirect) {
                        query = query.eq('business_id', businessId);
                    } else {
                        const { data: recentOrders } = await localSupabase.from('orders').select('id').eq('business_id', businessId);
                        const orderIds = (recentOrders || []).map(o => o.id);
                        if (orderIds.length > 0) {
                            query = query.in('order_id', orderIds);
                        } else {
                            return res.json({ success: true, data: [], count: 0 });
                        }
                    }
                } else if (table === 'optionvalues' || table === 'menuitemoptions') {
                    const { data: groups } = await localSupabase.from('optiongroups').select('id').eq('business_id', businessId);
                    const groupIds = (groups || []).map(g => g.id);
                    if (groupIds.length > 0) {
                        query = query.in('group_id', groupIds);
                    } else {
                        return res.json({ success: true, data: [], count: 0 });
                    }
                } else if (multiTenantTables.includes(table)) {
                    query = query.eq('business_id', businessId);
                } else if (table === 'prepared_items_inventory') {
                    const { data: items } = await localSupabase.from('menu_items').select('id').eq('business_id', businessId);
                    const itemIds = (items || []).map(i => i.id);
                    if (itemIds.length > 0) {
                        query = query.in('item_id', itemIds);
                    } else {
                        return res.json({ success: true, data: [], count: 0 });
                    }
                }
            }

            // --- STRICT DATE FILTERING ---
            if (fromDate) {
                if (table === 'orders') {
                    query = query.gte('created_at', fromDate.toISOString());
                } else if (table === 'loyalty_transactions') {
                    query = query.gte('created_at', fromDate.toISOString());
                }
            }

            // --- PAGING ---
            const searchableIdTables = ['orders', 'loyalty_transactions', 'customers', 'employees', 'menu_items', 'order_items', 'loyalty_cards'];
            const hasCreatedAt = ['orders', 'loyalty_transactions', 'order_items', 'task_completions', 'loyalty_cards'].includes(table);

            if (table === 'orders' || table === 'loyalty_transactions' || table === 'order_items') {
                query = query.order('created_at', { ascending: false });
            } else if (table === 'menuitemoptions') {
                query = query.order('item_id', { ascending: true });
            } else if (table === 'optionvalues') {
                query = query.order('group_id', { ascending: true });
            } else if (table === 'prepared_items_inventory') {
                query = query.order('item_id', { ascending: true });
            } else if (searchableIdTables.includes(table)) {
                query = query.order('id', { ascending: false });
            }

            query = query.range(page * 1000, (page + 1) * 1000 - 1);

            const { data, error } = await query;

            if (error) {
                console.error(`❌ [DockerDump] Error:`, error.message);
                return res.status(500).json({ error: error.message });
            }

            if (!data) {
                hasMore = false;
            } else if (data.length === 0) {
                hasMore = false;
            } else {
                // Final safety: filter by business_id in memory just in case RLS or query failed to apply
                let filtered = data;
                if (businessId && multiTenantTables.includes(table)) {
                    filtered = data.filter(d => d.business_id === businessId);
                }

                allData = allData.concat(filtered);
                if (data.length < 1000) hasMore = false;
                else page++;
            }
        }

        // Special handling for order_items: filter by order_ids from recent orders
        if (table === 'order_items' && fromDate && businessId) {
            // Fetch recent order IDs first
            const { data: recentOrders } = await localSupabase
                .from('orders')
                .select('id')
                .eq('business_id', businessId)
                .gte('created_at', fromDate.toISOString());

            const recentOrderIds = new Set((recentOrders || []).map(o => o.id));
            allData = allData.filter(item => recentOrderIds.has(item.order_id));
            console.log(`📅 [DockerDump] Filtered order_items to ${allData.length} (from ${recentOrderIds.size} recent orders)`);
        }

        // Generate IDs for tables that don't have them (Dexie requires 'id' as primary key)
        const tablesNeedingId = ['menuitemoptions', 'optionvalues', 'prepared_items_inventory'];
        if (tablesNeedingId.includes(table)) {
            allData = allData.map((row, idx) => {
                if (!row.id) {
                    // Create a composite ID to ensure uniqueness
                    if (table === 'menuitemoptions') {
                        row.id = `${row.item_id}_${row.group_id}`;
                    } else if (table === 'optionvalues') {
                        row.id = `${row.group_id}_${row.value || idx}`;
                    } else if (table === 'prepared_items_inventory') {
                        row.id = `prep_${row.item_id || idx}`;
                    } else {
                        row.id = `auto_${table}_${idx}`;
                    }
                }
                return row;
            });
            console.log(`🔑 [DockerDump] Generated IDs for ${table}`);
        }

        console.log(`✅ [DockerDump] Returning ${allData.length} rows for ${table}`);
        res.json({ success: true, data: allData, count: allData.length });
    } catch (err) {
        console.error(`❌ [DockerDump] Exception:`, err);
        res.status(500).json({ error: err.message });
    }
});

// RESOLVE CONFLICT API: Copy data from one source to another
app.post("/api/admin/resolve-conflict", enforceBusinessId, async (req, res) => {
    const { table, source } = req.body; // source should stay in body
    const businessId = req.businessId;
    const finalTable = table || req.table;

    if (!finalTable || !source || !businessId) {
        return res.status(400).json({ error: "Missing required parameters (table, source, businessId)" });
    }

    console.log(`🔧 [ResolveConflict] ${finalTable}: Syncing from ${source} for ${businessId}`);

    try {
        const sourceClient = source === 'docker' ? localSupabase : remoteSupabase;
        const targetClient = source === 'docker' ? remoteSupabase : localSupabase;
        const targetName = source === 'docker' ? 'cloud' : 'docker';

        if (!sourceClient || !targetClient) {
            return res.status(503).json({ error: "DB clients not ready" });
        }

        // 1. Fetch filtered data from source
        let allData = [];
        let page = 0;
        let hasMore = true;

        while (hasMore) {
            const query = await getSyncQuery(sourceClient, finalTable, businessId);
            if (!query) { hasMore = false; continue; }

            const { data, error } = await query.range(page * 1000, (page + 1) * 1000 - 1);
            if (error) throw error;

            if (!data || data.length === 0) {
                hasMore = false;
            } else {
                allData.push(...data);
                if (data.length < 1000) hasMore = false;
                else page++;
            }
        }

        if (allData.length === 0) {
            console.log(`⚠️ [ResolveConflict] ${finalTable}: No source data found.`);
            return res.json({ success: true, synced: 0, target: targetName, message: "No data found" });
        }

        console.log(`📦 [ResolveConflict] ${finalTable}: Found ${allData.length} source rows.`);

        // 2. Delete target records (filtered)
        const deleteQuery = await getSyncQuery(targetClient, finalTable, businessId);
        if (deleteQuery && finalTable !== 'prepared_items_inventory') {
            const { error: delErr } = await deleteQuery.delete();
            if (delErr) console.warn(`⚠️ [ResolveConflict] ${finalTable}: Delete warning:`, delErr.message);
        }

        // 3. Upsert to target
        let onConflict = 'id';
        if (finalTable === 'prepared_items_inventory') onConflict = 'item_id';
        if (finalTable === 'menuitemoptions') onConflict = 'item_id,group_id';

        const { error: upErr } = await targetClient.from(finalTable).upsert(allData, { onConflict });
        if (upErr) {
            console.warn(`⚠️ [ResolveConflict] ${finalTable}: Bulk upsert failed, retrying granularly:`, upErr.message);
            let successCount = 0;
            let failCount = 0;
            for (const row of allData) {
                const { error: rowErr } = await targetClient.from(finalTable).upsert(row, { onConflict });
                if (!rowErr) successCount++; else failCount++;
            }
            return res.json({ success: true, synced: successCount, failed: failCount, target: targetName, method: 'granular' });
        }

        console.log(`✅ [ResolveConflict] ${finalTable}: Synced ${allData.length} rows.`);
        res.json({ success: true, synced: allData.length, target: targetName });

    } catch (err) {
        console.error(`❌ [ResolveConflict] ${finalTable} Failed:`, err);
        res.status(500).json({ error: err.message });
    }
});

// SYNC QUEUE INSPECTION API
app.get("/api/admin/sync-queue", async (req, res) => {
    try {
        if (!localSupabase) return res.status(503).json({ error: "Local DB unavailable" });

        const { data, error } = await localSupabase
            .from('sync_queue')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(100);

        if (error) throw error;
        res.json(data);
    } catch (err) {
        console.error("❌ Failed to fetch sync queue:", err);
        res.status(500).json({ error: err.message });
    }
});

app.post("/api/admin/sync-queue/retry", async (req, res) => {
    try {
        if (!localSupabase) return res.status(503).json({ error: "Local DB unavailable" });
        const { ids } = req.body;

        if (!ids || !ids.length) return res.status(400).json({ error: "No IDs provided" });

        console.log(`🔄 [SyncQueue] Retrying ${ids.length} items...`);
        const { error } = await localSupabase
            .from('sync_queue')
            .update({ status: 'PENDING', error_message: null })
            .in('id', ids);

        if (error) throw error;

        // Proactively trigger a run
        processSyncQueue().catch(e => console.error("Immediate sync failed:", e));

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 🔄 BACKGROUND SYNC WORKER
const processSyncQueue = async () => {
    if (!localSupabase || !remoteSupabase) return;

    // Mutex to avoid parallel runs
    if (global.isProcessingSyncQueue) return;
    global.isProcessingSyncQueue = true;

    try {
        // Fetch up to 50 pending or failed items, ordered by ID for better index performance
        const { data: items, error: fetchError } = await localSupabase
            .from('sync_queue')
            .select('*')
            .or('status.eq.PENDING,status.eq.FAILED')
            .order('id', { ascending: true })
            .limit(50);

        if (fetchError) throw fetchError;
        if (!items || items.length === 0) {
            global.isProcessingSyncQueue = false;
            return;
        }

        // --- SORT BY PRIORITY ---
        const SYNC_PRIORITIES = {
            'businesses': 1,
            'employees': 2,
            'item_category': 3,
            'customers': 3,
            'menu_items': 4,
            'optiongroups': 4,
            'loyalty_cards': 4,
            'suppliers': 5,
            'optionvalues': 5,
            'menuitemoptions': 5,
            'inventory_items': 5,
            'loyalty_transactions': 5,
            'orders': 6,
            'tasks': 6,
            'order_items': 7,
            'task_completions': 7,
            'prepared_items_inventory': 8
        };

        items.sort((a, b) => {
            const pA = SYNC_PRIORITIES[a.table_name] || 99;
            const pB = SYNC_PRIORITIES[b.table_name] || 99;
            if (pA !== pB) return pA - pB;
            return new Date(a.created_at) - new Date(b.created_at);
        });

        console.log(`🔄 [SyncWorker] Processing ${items.length} items (Sorted by Priority)...`);
        let successCount = 0;
        let failCount = 0;

        for (const item of items) {
            try {
                // 🔒 SECURITY: Validate business_id before syncing
                // Skip items that don't belong to this business
                if (item.payload && item.payload.business_id) {
                    // Get the current business_id from sync_settings
                    const { data: settings } = await localSupabase
                        .from('sync_settings')
                        .select('value')
                        .eq('key', 'business_id')
                        .single();

                    const currentBusinessId = settings?.value;

                    if (currentBusinessId && item.payload.business_id !== currentBusinessId) {
                        console.warn(`⚠️  [SyncWorker] Skipping item from different business: ${item.table_name} ${item.record_id}`);
                        // Mark as DONE to remove from queue
                        await localSupabase.from('sync_queue').update({
                            status: 'DONE',
                            sent_at: new Date().toISOString(),
                            error_message: 'Skipped: Different business_id'
                        }).eq('id', item.id);
                        successCount++;
                        continue;
                    }
                }

                // For order_items, check the parent order's business_id
                if (item.table_name === 'order_items' && item.payload) {
                    const { data: order } = await localSupabase
                        .from('orders')
                        .select('business_id')
                        .eq('id', item.payload.order_id)
                        .single();

                    if (order) {
                        const { data: settings } = await localSupabase
                            .from('sync_settings')
                            .select('value')
                            .eq('key', 'business_id')
                            .single();

                        const currentBusinessId = settings?.value;

                        if (currentBusinessId && order.business_id !== currentBusinessId) {
                            console.warn(`⚠️  [SyncWorker] Skipping order_item from different business`);
                            await localSupabase.from('sync_queue').update({
                                status: 'DONE',
                                sent_at: new Date().toISOString(),
                                error_message: 'Skipped: Different business_id (via order)'
                            }).eq('id', item.id);
                            successCount++;
                            continue;
                        }
                    }
                }

                const action = (item.action || 'UPSERT').toUpperCase();
                let result;

                if (action === 'DELETE') {
                    if (!item.record_id) throw new Error("Missing record_id for DELETE");
                    result = await remoteSupabase.from(item.table_name).delete().eq('id', item.record_id);
                } else {
                    // UPSERT handles both INSERT and UPDATE (PostgRest behavior)
                    if (!item.payload) throw new Error("Missing payload for UPSERT");

                    // Strip generated/computed columns that Supabase won't accept
                    const cleaned = { ...item.payload };
                    if (item.table_name === 'inventory_items' || item.table_name === 'catalog_items') {
                        delete cleaned.cost_per_1000_units;
                        delete cleaned.default_cost_per_1000_units;
                    }

                    result = await remoteSupabase.from(item.table_name).upsert(cleaned);
                }

                if (result.error) throw result.error;

                // Success
                await localSupabase.from('sync_queue').update({
                    status: 'DONE', // 'DONE' instead of 'SUCCESS' for consistency with UI
                    sent_at: new Date().toISOString(),
                    error_message: null
                }).eq('id', item.id);
                successCount++;

            } catch (err) {
                // Special handling for schema cache errors and generated column errors
                const isSchemaError = err.message && err.message.includes('schema cache');
                const isGeneratedColumnError = err.message && err.message.includes('non-DEFAULT value');

                if (isSchemaError || isGeneratedColumnError) {
                    const reason = isSchemaError ? 'Schema cache issue' : 'Generated column conflict';
                    console.warn(`⚠️  [SyncWorker] ${reason} for ${item.table_name}, marking as DONE`);
                    await localSupabase.from('sync_queue').update({
                        status: 'DONE',
                        sent_at: new Date().toISOString(),
                        error_message: `${reason} (ignored): ${err.message}`
                    }).eq('id', item.id);
                    successCount++;
                } else {
                    console.error(`❌ [SyncWorker] Item ${item.id} (${item.table_name}) failed:`, err.message);
                    await localSupabase.from('sync_queue').update({
                        status: 'FAILED',
                        error_message: err.message
                    }).eq('id', item.id);
                    failCount++;
                }
            }
        }

        console.log(`✅ [SyncWorker] Batch complete. Success: ${successCount}, Failed: ${failCount}`);

        // If we hit a significant batch size, there might be more. Trigger another run shortly.
        // Throttled: Process smaller batches (50) to keep server responsive.
        // Wait 5 seconds between batches to allow other requests (like /health) to be served.
        if (items.length >= 50) {
            setTimeout(processSyncQueue, 5000);
        }

    } catch (e) {
        console.error("❌ [SyncWorker] Fatal worker error:", e.message);
    } finally {
        global.isProcessingSyncQueue = false;
    }
};

// Polling interval: every 30 seconds for higher responsiveness
// setInterval(processSyncQueue, 30 * 1000);

// TRUSTED STATS API: Bypass RLS to show true counts in DatabaseExplorer
app.post("/api/admin/purge-docker-table", async (req, res) => {
    const { table } = req.body;
    if (!table) return res.status(400).json({ error: "Table name required" });
    if (!localSupabase) return res.status(503).json({ error: "Local DB not ready" });

    try {
        console.log(`💣 [Nuclear Wipe] Wiping table ${table} in Docker...`);

        // Strategy: Use a filter that is likely to exist and work for mass delete
        // PostgREST requires a filter for DELETE unless configured otherwise.
        let result;

        // Try deleting by 'id' is not null (generic)
        result = await localSupabase.from(table).delete().not('id', 'is', null);

        if (result.error && (result.error.message.includes('id') || result.error.code === '42703')) {
            console.log(`⚠️ [Nuclear Wipe] 'id' column missing for ${table}, trying 'item_id'...`);
            result = await localSupabase.from(table).delete().not('item_id', 'is', null);
        }

        if (result.error && result.error.code === '42703') {
            console.log(`⚠️ [Nuclear Wipe] No standard ID column found, trying 'created_at'...`);
            result = await localSupabase.from(table).delete().not('created_at', 'is', null);
        }

        if (result.error) throw result.error;

        res.json({ success: true, message: `Table ${table} cleared completely` });
    } catch (e) {
        console.error(`❌ [Nuclear Wipe] Failed for ${table}:`, e.message || e);
        res.status(500).json({ error: e.message || "Internal Delete Error" });
    }
});

// TRUSTED STATS API: Bypass RLS to show true counts in DatabaseExplorer
app.all("/api/admin/trusted-stats", enforceBusinessId, async (req, res) => {
    const businessId = req.businessId;
    const table = req.table;

    if (!table || !businessId) return res.status(400).json({ error: "Table and businessId required" });

    const results = { cloud: 0, docker: 0, errors: [] };

    // 1. Cloud Count - with isolated error handling
    if (remoteSupabase) {
        try {
            const q = await getSyncQuery(remoteSupabase, table, businessId, { countOnly: true });
            if (q) {
                const { count, error } = await q;
                if (!error) results.cloud = count || 0;
                else results.errors.push(`cloud: ${error.message}`);
            }
        } catch (cloudErr) {
            console.warn(`⚠️ [trusted-stats] Cloud query failed for ${table}:`, cloudErr.message);
            results.errors.push(`cloud: ${cloudErr.message}`);
        }
    } else {
        results.errors.push('cloud: remoteSupabase not initialized');
    }

    // 2. Docker Count - with isolated error handling
    if (localSupabase) {
        try {
            const q = await getSyncQuery(localSupabase, table, businessId, { countOnly: true });
            if (q) {
                const { count, error } = await q;
                if (!error) {
                    results.docker = count || 0;
                } else {
                    // Fallback: try simple count without business filter
                    try {
                        const { count: total } = await localSupabase.from(table).select('*', { count: 'exact', head: true });
                        results.docker = total || 0;
                        results.errors.push(`docker: used unfiltered fallback`);
                    } catch (fallbackErr) {
                        results.errors.push(`docker fallback: ${fallbackErr.message}`);
                    }
                }
            }
        } catch (dockerErr) {
            console.warn(`⚠️ [trusted-stats] Docker query failed for ${table}:`, dockerErr.message);
            results.errors.push(`docker: ${dockerErr.message}`);
            // Last resort fallback
            try {
                const { count: total } = await localSupabase.from(table).select('*', { count: 'exact', head: true });
                results.docker = total || 0;
            } catch (e) { /* ignore */ }
        }
    } else {
        results.errors.push('docker: localSupabase not initialized');
    }

    // Always return 200 with whatever data we got
    res.json(results);
});

// BATCH STATS API: Fetch counts for all tables in one request to reduce network flood
app.all("/api/admin/all-stats", enforceBusinessId, async (req, res) => {
    const businessId = req.businessId;
    const { tables } = req.body; // Expecting { tables: ['menu_items', 'orders', ...] }

    if (!businessId) return res.status(400).json({ error: "businessId required" });
    if (!tables || !Array.isArray(tables)) return res.status(400).json({ error: "tables array required" });

    console.log(`📊 [AllStats] Request for business ${businessId} on ${tables.length} tables`);
    const results = {};

    // Batch fetch from both layers with a timeout to prevent hanging
    const tasks = tables.map(tableId => (async () => {
        try {
            const timeoutPromise = new Promise((_, reject) =>
                setTimeout(() => reject(new Error('Timeout')), 8000)
            );

            const fetchPromise = Promise.all([
                getCount(remoteSupabase, tableId, businessId),
                getCount(localSupabase, tableId, businessId)
            ]);

            const [cloud, docker] = await Promise.race([fetchPromise, timeoutPromise]);
            results[tableId] = { cloud, docker };
        } catch (err) {
            console.error(`❌ [AllStats] Error or Timeout for ${tableId}:`, err.message);
            results[tableId] = { cloud: 0, docker: 0, error: err.message };
        }
    })());

    await Promise.all(tasks);

    console.log(`📊 [AllStats] Results for ${businessId}:`, JSON.stringify(results));
    res.json(results);
});

// TIMESTAMP COMPARISON API: Get latest updated_at from both sources for LWW comparison
app.get("/api/admin/compare-timestamps", async (req, res) => {
    const { table, businessId } = req.query;
    if (!table || !businessId) return res.status(400).json({ error: "Table and businessId required" });

    const results = {
        cloud: { latestUpdatedAt: null, count: 0, hasUpdatedAt: false },
        docker: { latestUpdatedAt: null, count: 0, hasUpdatedAt: false }
    };

    const TABLES_WITHOUT_UPDATED_AT = ['menuitemoptions', 'optionvalues', 'task_completions'];
    const hasUpdatedAtColumn = !TABLES_WITHOUT_UPDATED_AT.includes(table);

    console.log(`🕐 [Timestamps] Comparing ${table} for ${businessId}...`);

    try {

        // --- 1. CLOUD ---
        if (remoteSupabase) {
            try {
                const query = await getSyncQuery(remoteSupabase, table, businessId, { countOnly: true });
                if (query) {
                    let finalQuery = query;
                    if (hasUpdatedAtColumn) {
                        finalQuery = finalQuery.order('updated_at', { ascending: false, nullsFirst: false }).limit(1);
                    } else {
                        finalQuery = finalQuery.limit(1);
                    }

                    const { data, count, error } = await finalQuery;
                    if (!error) {
                        results.cloud.count = count || 0;
                        results.cloud.hasUpdatedAt = hasUpdatedAtColumn;
                        if (data && data.length > 0 && data[0].updated_at) results.cloud.latestUpdatedAt = data[0].updated_at;
                    }
                }
            } catch (e) {
                console.warn(`⚠️ Cloud check failed for ${table}:`, e.message);
            }
        }

        // --- 2. DOCKER ---
        if (localSupabase) {
            try {
                const query = await getSyncQuery(localSupabase, table, businessId, { countOnly: true });
                if (query) {
                    let finalQuery = query;
                    if (hasUpdatedAtColumn) {
                        finalQuery = finalQuery.order('updated_at', { ascending: false, nullsFirst: false }).limit(1);
                    } else {
                        finalQuery = finalQuery.limit(1);
                    }

                    const { data, count, error } = await finalQuery;
                    if (!error) {
                        results.docker.count = count || 0;
                        results.docker.hasUpdatedAt = hasUpdatedAtColumn;
                        if (data && data.length > 0 && data[0].updated_at) results.docker.latestUpdatedAt = data[0].updated_at;
                    } else {
                        const { count: total } = await localSupabase.from(table).select('*', { count: 'exact', head: true });
                        results.docker.count = total || 0;
                    }
                }
            } catch (e) {
                console.warn(`⚠️ Docker check failed for ${table}:`, e.message);
            }
        }



        let winner = 'cloud';
        let reason = 'Authoritative default';

        // Determine winner
        if (!results.cloud.count && !results.docker.count) {
            winner = 'none';
            reason = 'No data';
        } else if (results.cloud.count === 0 && results.docker.count > 0) {
            winner = 'docker';
            reason = 'Docker has data, Cloud is empty';
        } else if (hasUpdatedAtColumn && results.cloud.latestUpdatedAt && results.docker.latestUpdatedAt) {
            if (new Date(results.docker.latestUpdatedAt) > new Date(results.cloud.latestUpdatedAt)) {
                winner = 'docker';
                reason = `Docker newer (${results.docker.latestUpdatedAt})`;
            } else {
                reason = `Cloud newer/same (${results.cloud.latestUpdatedAt})`;
            }
        }

        res.json({ ...results, winner, reason, hasUpdatedAtColumn });

    } catch (err) {
        console.error(`❌ [Timestamps] Global error:`, err.message);
        // Still return partial results instead of crashing
        res.json({
            cloud: { count: 0 },
            docker: { count: 0 },
            winner: 'unknown',
            reason: `Error: ${err.message}`,
            hasUpdatedAtColumn: false,
            error: err.message
        });
    }
});

// TABLE METADATA API: Get columns, types, and policies for debugging
app.get("/api/admin/table-metadata", async (req, res) => {
    const { table, target = 'cloud' } = req.query;
    if (!table) return res.status(400).json({ error: "Table name required" });

    const client = target === 'docker' ? localSupabase : remoteSupabase;
    if (!client) return res.status(400).json({ error: `Target ${target} not available` });

    try {
        console.log(`🔍 [Metadata] Fetching ${target} schema for ${table}...`);

        const clientStatus = {
            hasClient: !!client,
            tableRequested: table,
            target
        };

        // 1. Columns and Types
        let columns = [];
        let colError = null;
        try {
            const { data: infoCols, error: err } = await client
                .from('information_schema.columns')
                .select('column_name, data_type, is_nullable, column_default')
                .eq('table_name', table)
                .eq('table_schema', 'public');

            if (err) colError = err.message;
            if (infoCols && infoCols.length > 0) {
                columns = infoCols;
            }
        } catch (e) {
            colError = e.message;
        }

        // Fallback or Enrichment via Sample Row
        let sampleRow = null;
        let sampleError = null;
        try {
            const { data: sample, error: sErr } = await client.from(table).select('*').limit(1);
            if (sErr) sampleError = sErr.message;
            if (sample && sample[0]) {
                sampleRow = sample[0];
                if (columns.length === 0) {
                    columns = Object.keys(sample[0]).map(key => ({
                        column_name: key,
                        data_type: typeof sample[0][key],
                        is_nullable: '?',
                        column_default: '?'
                    }));
                }
            }
        } catch (e) {
            sampleError = e.message;
        }

        // 2. Policies
        let policies = [];
        try {
            const { data: polData } = await client
                .from('pg_policies')
                .select('policyname, cmd, qual')
                .eq('tablename', table);
            policies = polData || [];
        } catch (e) {
            console.warn('Could not fetch policies:', e.message);
        }

        // 3. Foreign Keys
        let relationships = [];
        try {
            const { data: relData } = await client
                .from('information_schema.key_column_usage')
                .select('column_name, constraint_name')
                .eq('table_name', table);
            relationships = relData || [];
        } catch (e) {
            console.warn('Could not fetch relationships:', e.message);
        }

        let totalCount = 0;
        try {
            const { count, error: cErr } = await client.from(table).select('*', { count: 'exact', head: true });
            if (!cErr) totalCount = count || 0;
        } catch (e) {
            console.warn(`Could not get exact count for ${table}:`, e.message);
        }

        res.json({
            table,
            target,
            totalRows: totalCount,
            metadata_source: columns.length > 0 ? (colError ? 'Sample Row Fallback' : 'Database Catalog') : 'Unknown',
            columns,
            policies,
            relationships,
            diagnostics: {
                catalogError: colError,
                sampleError: sampleError,
                hasSample: !!sampleRow,
                clientStatus
            }
        });
    } catch (e) {
        console.error(`❌ [Metadata] Critical Error for ${table}:`, e.message);
        res.status(500).json({ error: e.message });
    }
});

// === SMS PROXY (No Auth Required for Balance Check to display on Login Screen) ===
app.get("/api/sms/balance", async (req, res) => {
    try {
        const SMS_API_KEY = process.env.GLOBAL_SMS_API_KEY;
        if (!SMS_API_KEY) {
            return res.json({ success: false, error: 'GLOBAL_SMS_API_KEY is not configured' });
        }
        const ENDPOINT = 'https://sapi.itnewsletter.co.il/api/restApiSms/getBalance';

        console.log('📨 Checking SMS balance via Proxy...');
        const response = await fetch(ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ApiKey: SMS_API_KEY })
        });

        const resultText = await response.text();
        let providerJson;
        try {
            providerJson = JSON.parse(resultText);
        } catch (e) {
            console.warn('Could not parse SMS provider response:', resultText);
            throw new Error('Invalid response from SMS provider');
        }

        if (providerJson.success === false) {
            throw new Error(providerJson.errDesc || 'SMS Provider Error');
        }

        // Return simplified result
        res.json({
            success: true,
            balance: providerJson.result,
            raw: providerJson
        });

    } catch (err) {
        console.error('❌ SMS Balance check failed:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// === SMS LOGS API (For lazy loading inside SalesDashboard) ===
app.get("/api/admin/sms-logs", async (req, res) => {
    try {
        const { phone, date } = req.query;
        if (!supabase) {
            return res.json({ success: true, logs: [] });
        }
        
        let startOfDay, endOfDay;
        if (date && date.includes('-')) {
            const [year, month, day] = date.split('-').map(Number);
            startOfDay = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
            endOfDay = new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));
        } else {
            startOfDay = new Date();
            startOfDay.setHours(0, 0, 0, 0);
            endOfDay = new Date(startOfDay);
            endOfDay.setHours(23, 59, 59, 999);
        }
        
        let query = supabase
            .from('sms_queue')
            .select('id, phone, message, status, error, created_at, sent_at')
            .gte('created_at', startOfDay.toISOString())
            .lte('created_at', endOfDay.toISOString());
            
        if (phone) {
            const cleanPhone = phone.replace(/\D/g, '');
            query = query.or(`phone.eq.${cleanPhone},phone.eq.${phone}`);
        }
        
        const { data, error } = await query.order('created_at', { ascending: false });
        if (error) throw error;
        
        res.json({ success: true, logs: data || [] });
    } catch (e) {
        console.error('❌ Failed to fetch SMS logs:', e.message);
        res.status(500).json({ success: false, error: e.message });
    }
});

app.get("/api/hardware-snapshot", (req, res) => {
    const scriptPath = path.join(__dirname, 'scripts', 'hardware_telemetry.py');
    exec(`python3 "${scriptPath}"`, (error, stdout, stderr) => {
        if (error) {
            console.error(`❌ Telemetry Error: ${error.message}`);
            // Fallback for demo/basic environments
            return res.json({
                server: "N150_Edge_Node_Simulated",
                local_ip: "192.168.1.150",
                ram: { total_gb: 12.0, available_gb: 8.5, usage_percent: 30 },
                cpu: { usage_percent: 15, cores: 4 }
            });
        }
        try {
            res.json(JSON.parse(stdout));
        } catch (e) {
            res.status(500).json({ error: "Failed to parse telemetry data" });
        }
    });
});

app.post("/api/admin/force-reset-sync", (req, res) => {
    syncStatus.inProgress = false;
    syncStatus.error = null;
    res.json({ message: "Sync status forced to idle" });
});

// Keep old endpoint for backward compatibility during transition
app.post("/api/sync-cloud-to-local", async (req, res) => {
    try {
        console.log("🔍 [Sync Request] Received sync request");

        if (!remoteSupabase) return res.status(400).json({ error: "Remote Supabase not configured" });
        if (!localSupabase) return res.status(400).json({ error: "Local Supabase not running" });

        // PROTECTOR: If sync has been running for more than 5 minutes, assume it's stuck and reset it
        const SYNC_TIMEOUT = 5 * 60 * 1000;
        if (syncStatus.inProgress && syncStatus.startTime && (Date.now() - syncStatus.startTime > SYNC_TIMEOUT)) {
            console.warn("⚠️ [Sync] Previous sync was stuck for > 5 mins. Resetting.");
            syncStatus.inProgress = false;
        }

        if (syncStatus.inProgress) {
            return res.status(409).json({ error: "Sync in progress", progress: syncStatus.progress });
        }

        const { clearLocal } = req.body;
        const businessId = getRequestBusinessId(req);

        // clearLocal is honoured per table inside the background loop below, scoped to
        // businessId and preserving pending_sync rows that have not reached the cloud yet.

        // Return success immediately
        res.json({ message: "Sync started", estimatedTime: "60s" });

        // Background Process
        (async () => {
            if (syncStatus.inProgress) return;
            syncStatus = {
                inProgress: true,
                lastSync: null,
                progress: 0,
                currentTable: null,
                error: null,
                startTime: Date.now()
            };
            global.isSyncing = true;
            let totalRows = 0;

            // ENSURE CRITICAL ORDER: Items needed as foreign keys must come first
            const sortedTables = [...SYNC_TABLES].sort((a, b) => {
                const priority = {
                    'businesses': 1,
                    'recurring_tasks': 2,
                    'loyalty_cards': 3,
                    'loyalty_transactions': 4,
                    'orders': 5,
                    'order_items': 6,
                    'task_completions': 7
                };
                return (priority[a.name] || 99) - (priority[b.name] || 99);
            });

            try {
                for (let i = 0; i < sortedTables.length; i++) {
                    const tableConfig = sortedTables[i];
                    const tableName = tableConfig.name;
                    // 🛡️ SAFE CLEANUP: Only wipe if explicitly requested (clearLocal) OR only wipe synced data
                    if (businessId && clearLocal) {
                        try {
                            console.log(`🧹 [Sync] SAFE CLEANUP: ${tableName}`);
                            if (tableName === 'businesses') {
                                await localSupabase.from('businesses').delete().eq('id', businessId);
                            } else {
                                // IMPORTANT: Do NOT delete pending_sync records to avoid losing local-only data
                                await localSupabase.from(tableName).delete().eq('business_id', businessId).neq('pending_sync', true);
                            }
                        } catch (wipeErr) {
                            console.warn(`⚠️ [Sync] Cleanup skipped for ${tableName}:`, wipeErr.message);
                        }
                    } else {
                        console.log(`🛡️ [Sync] Incremental Merge for ${tableName} (No Wipe)`);
                    }

                    // 📥 Fetch Logic
                    let allData = [];
                    let hasMore = true;
                    let page = 0;

                    console.log(`📡 [Sync] Fetching ${tableName} for business ${businessId}...`);

                    // SPECIAL: Check if we should use RPC
                    const rpcName = tableName === 'customers' ? 'get_customers_for_sync' :
                        tableName === 'loyalty_cards' ? 'get_loyalty_cards_for_sync' :
                            tableName === 'loyalty_transactions' ? 'get_loyalty_transactions_for_sync' : null;

                    if (rpcName) {
                        console.log(`   - Using Paginated RPC: ${rpcName}`);
                        let rpcPage = 0;
                        let hasMoreRpc = true;
                        while (hasMoreRpc) {
                            const { data, error } = await remoteSupabase.rpc(rpcName, { p_business_id: businessId })
                                .range(rpcPage * 1000, (rpcPage + 1) * 1000 - 1);

                            if (!error && data && data.length > 0) {
                                allData.push(...data);
                                if (data.length < 1000) hasMoreRpc = false;
                                else rpcPage++;
                            } else {
                                hasMoreRpc = false;
                            }
                        }
                        hasMore = false;
                    }

                    // SPECIAL: For order_items, pull MUST paginate through all orders (prevents 1000 row limit)
                    if (tableName === 'order_items' && businessId && hasMore) {
                        try {
                            console.log(`🔍 [Sync] Deep-fetching order_items via ALL cloud orders...`);
                            let cloudOrderIds = [];
                            let orderPage = 0;
                            let hasMoreOrders = true;

                            while (hasMoreOrders) {
                                const { data: orders, error: oErr } = await remoteSupabase.from('orders')
                                    .select('id')
                                    .eq('business_id', businessId)
                                    .range(orderPage * 1000, (orderPage + 1) * 1000 - 1);

                                if (oErr) throw oErr;

                                if (orders && orders.length > 0) {
                                    cloudOrderIds.push(...orders.map(o => o.id));
                                    if (orders.length < 1000) hasMoreOrders = false;
                                    else orderPage++;
                                } else {
                                    hasMoreOrders = false;
                                }
                            }

                            if (cloudOrderIds.length > 0) {
                                console.log(`   - Fetching items for ${cloudOrderIds.length} orders...`);
                                for (let i = 0; i < cloudOrderIds.length; i += 100) {
                                    const batchIds = cloudOrderIds.slice(i, i + 100);
                                    const { data: items, error: iErr } = await remoteSupabase.from('order_items').select('*').in('order_id', batchIds);
                                    if (iErr) {
                                        console.warn(`⚠️ [Sync] Batch fetch for order_items failed at index ${i}:`, iErr.message);
                                        continue;
                                    }
                                    if (items) allData.push(...items);
                                }
                                console.log(`   ✓ [Sync] Successfully fetched ${allData.length} order_items using order_id mapping.`);
                                hasMore = false;
                            } else {
                                console.warn(`⚠️ [Sync] No orders found in cloud for business ${businessId}. Skipping deep-fetch for items.`);
                                // Fallback: try direct fetch if business_id exists on items
                                hasMore = true;
                            }
                        } catch (deepFetchErr) {
                            console.error(`❌ [Sync] Deep-fetch for order_items failed:`, deepFetchErr.message);
                            // Let it fallback to standard fetch
                            hasMore = true;
                        }
                    }
                    // SPECIAL: For optionvalues / menuitemoptions
                    if ((tableName === 'optionvalues' || tableName === 'menuitemoptions') && businessId && hasMore) {
                        console.log(`🔍 [Sync] Deep-fetching ${tableName} via Option Groups...`);
                        const { data: groups } = await remoteSupabase.from('optiongroups').select('id').eq('business_id', businessId);

                        if (groups && groups.length > 0) {
                            const groupIds = groups.map(g => g.id);
                            for (let i = 0; i < groupIds.length; i += 100) {
                                const batchIds = groupIds.slice(i, i + 100);
                                const { data: items, error } = await remoteSupabase.from(tableName).select('*').in('group_id', batchIds);
                                if (items) allData.push(...items);
                            }
                        }
                        hasMore = false;
                    }

                    while (hasMore) {
                        let query = remoteSupabase.from(tableName).select('*');

                        const multiTenantTables = [
                            'employees', 'menu_items', 'customers', 'orders', 'order_items',
                            'optiongroups', 'suppliers', 'supplier_orders',
                            'supplier_order_items', 'loyalty_cards', 'loyalty_transactions',
                            'tasks', 'recurring_tasks', 'task_completions',
                            'recipes', 'inventory_items', 'business_ai_settings',
                            'discounts', 'item_category'
                        ];

                        if (businessId) {
                            if (tableName === 'businesses') {
                                query = query.eq('id', businessId);
                            } else if (multiTenantTables.includes(tableName)) {
                                query = query.eq('business_id', businessId);
                            }
                        }

                        // Pagination for standard tables
                        query = query.range(page * 1000, (page + 1) * 1000 - 1);

                        const { data, error } = await query;
                        if (error || !data || data.length === 0) {
                            hasMore = false;
                        } else {
                            allData = allData.concat(data);
                            if (data.length < 1000) hasMore = false;
                            page++;
                        }
                    }

                    // Upsert Logic with Last-Write-Wins
                    if (allData.length > 0) {
                        console.log(`📥 [Sync] Processing ${allData.length} rows for local ${tableName}...`);

                        let batch = allData;

                        // 🛠️ DATA ENRICHMENT: Ensure every row has the business_id for local filtering
                        if (businessId && tableName !== 'businesses') {
                            batch = batch.map(row => ({
                                ...row,
                                business_id: row.business_id || businessId
                            }));
                        }

                        // Strip problematic columns and map status fields
                        if (tableName === 'catalog_items' || tableName === 'inventory_items') {
                            batch = batch.map(item => {
                                const cleaned = { ...item };
                                delete cleaned.default_cost_per_1000_units;
                                delete cleaned.cost_per_1000_units;
                                return cleaned;
                            });
                        }

                        if (tableName === 'orders') {
                            batch = batch.map(item => {
                                const cleaned = { ...item };
                                if (cleaned.status && !cleaned.order_status) {
                                    cleaned.order_status = cleaned.status;
                                }
                                delete cleaned.status;
                                return cleaned;
                            });
                        }

                        if (tableName === 'order_items') {
                            batch = batch.map(item => {
                                const cleaned = { ...item };
                                if (cleaned.status && !cleaned.item_status) {
                                    cleaned.item_status = cleaned.status;
                                }
                                delete cleaned.status;
                                return cleaned;
                            });
                        }

                        // 🛡️ Fast Bulk Upsert in Batches of 500
                        const onConflict = Array.isArray(tableConfig.key) ? tableConfig.key.join(',') : tableConfig.key;

                        for (let i = 0; i < batch.length; i += 500) {
                            const chunk = batch.slice(i, i + 500);
                            const { error: upsertErr } = await localSupabase.from(tableName).upsert(chunk, { onConflict });

                            if (upsertErr) {
                                console.warn(`⚠️ [Sync] Batch upsert failed for ${tableName} (${upsertErr.message}). Retrying row-by-row...`);
                                // Fallback: Insert rows individually to bypass the one bad row causing FK violation
                                for (const row of chunk) {
                                    const { error: singleErr } = await localSupabase.from(tableName).upsert(row, { onConflict });
                                    if (!singleErr) totalRows++;
                                }
                            } else {
                                totalRows += chunk.length;
                            }
                        }
                    }

                    // 🛠️ SEQUENCE ALIGNMENT: If we just synced orders, update the local sequence to match cloud max
                    if (tableName === 'orders' && allData.length > 0) {
                        try {
                            const maxOrderNum = Math.max(...allData.map(o => o.order_number || 0));
                            if (maxOrderNum > 0) {
                                console.log(`🔄 [Sync] Aligning local order sequence to start after: ${maxOrderNum}`);
                                await localSupabase.rpc('set_order_number_sequence', { next_val: maxOrderNum + 1 });
                            }
                        } catch (seqErr) {
                            console.warn(`⚠️ [Sync] Sequence alignment skipped: ${seqErr.message}`);
                        }
                    }

                    // 🗑️ SMART CLEANUP: Remove local records that shouldn't exist (Junk Data)
                    const CLEANUP_TABLES = ['menuitemoptions', 'optionvalues', 'order_items', 'menu_items', 'optiongroups'];

                    if (CLEANUP_TABLES.includes(tableName) && allData.length > 0) {
                        const primaryKeyOrKeys = tableConfig.key;
                        const isComposite = Array.isArray(primaryKeyOrKeys);

                        // Select the ID columns
                        const selectCols = isComposite ? primaryKeyOrKeys.join(',') : primaryKeyOrKeys;

                        // 1. Get all Local IDs
                        const { data: localRecords } = await localSupabase
                            .from(tableName)
                            .select(selectCols)
                            .eq('business_id', businessId)
                            .neq('pending_sync', true);

                        if (localRecords && localRecords.length > 0) {
                            // Helper to generate unique key string
                            const getRowKey = (row) => {
                                if (isComposite) return primaryKeyOrKeys.map(k => row[k]).join('|');
                                return row[primaryKeyOrKeys];
                            };

                            const cloudKeySet = new Set(allData.map(r => getRowKey(r)));

                            // Find local records NOT in cloud set
                            const toDelete = localRecords.filter(r => !cloudKeySet.has(getRowKey(r)));

                            if (toDelete.length > 0) {
                                console.log(`❌ [Sync] Found ${toDelete.length} junk records in ${tableName}. Deleting...`);

                                // Batch delete
                                // Handle Composite Delete strictly (PostgREST doesn't support .in() for composite tuples easily)
                                if (isComposite) {
                                    // For composite, we have to delete one by one or complex construction.
                                    // To accept a slightly slower cleanup: delete one by one.
                                    console.log('   - Deleting composite key records sequentially (safest)...');
                                    for (const item of toDelete) {
                                        let match = localSupabase.from(tableName).delete();
                                        primaryKeyOrKeys.forEach(k => {
                                            match = match.eq(k, item[k]);
                                        });
                                        await match;
                                    }
                                } else {
                                    // Standard Single Key Delete
                                    const deleteIds = toDelete.map(r => r[primaryKeyOrKeys]);
                                    for (let i = 0; i < deleteIds.length; i += 100) {
                                        const batch = deleteIds.slice(i, i + 100);
                                        await localSupabase.from(tableName).delete().in(primaryKeyOrKeys, batch);
                                    }
                                }
                                console.log(`🧹 [Sync] Junk cleanup complete for ${tableName}`);
                            }
                        }
                    }
                } // End of table loop

                syncStatus.inProgress = false;
                syncStatus.progress = 100;
                syncStatus.lastSync = new Date().toISOString();
                global.isSyncing = false;
                console.log("🏁 [Sync] FULL VERTICAL SYNC COMPLETE. Total rows:", totalRows);

            } catch (bgError) {
                console.error("🔥 Background sync CRASHED:", bgError);
                syncStatus.inProgress = false;
                syncStatus.error = bgError.message;
                global.isSyncing = false; // Ensure flag is reset on error
            }
        })();

    } catch (routeErr) {
        console.error("Sync Route Error:", routeErr);
        if (!res.headersSent) res.status(500).json({ error: routeErr.message });
    }
});

// ------------------------------------------------------------------
// === REAL-TIME SYNC BRIDGE: Cloud -> Docker ===
// ------------------------------------------------------------------
/**
 * This bridge listens for REAL-TIME changes on the Cloud Supabase
 * and immediately reflects them in the Local Docker database.
 * This ensures KDS sees kiosk orders in seconds, not minutes.
 */
const setupRealtimeBridge = () => {
    if (!remoteSupabase || !localSupabase) return;

    console.log("📡 [Bridge] Setting up real-time bidirectional listeners...");

    // 1. CLOUD -> LOCAL (Mainly for Kiosk/Remote orders reaching KDS)
    remoteSupabase
        .channel('cloud-to-local-bridge')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders' }, async (payload) => {
            console.log("🚀 [Bridge] NEW CLOUD ORDER detected! Syncing to Local...", payload.new.id);
            try {
                const { data: order } = await remoteSupabase.from('orders').select('*, order_items(*)').eq('id', payload.new.id).single();
                if (order) {
                    const { order_items, ...orderData } = order;
                    await localSupabase.from('orders').upsert(orderData);
                    if (order_items && order_items.length > 0) {
                        await localSupabase.from('order_items').upsert(order_items);
                    }
                    console.log(`✅ [Bridge] Cloud Order ${payload.new.order_number} synced to Local.`);
                }
            } catch (err) {
                console.error("❌ [Bridge] Cloud -> Local sync failed:", err.message);
            }
        })
        .subscribe();

    // 2. LOCAL -> CLOUD (Mainly for Tablet/Local orders reaching Management/Cloud backup)
    localSupabase
        .channel('local-to-cloud-bridge')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders' }, async (payload) => {
            if (global.isSyncing) return;
            console.log("🚀 [Bridge] NEW LOCAL ORDER detected! Syncing to Cloud...", payload.new.id);
            try {
                const { data: order } = await localSupabase.from('orders').select('*, order_items(*)').eq('id', payload.new.id).single();
                if (order) {
                    const { order_items, ...orderData } = order;
                    await remoteSupabase.from('orders').upsert(orderData);
                    if (order_items && order_items.length > 0) {
                        await remoteSupabase.from('order_items').upsert(order_items);
                    }
                    console.log(`✅ [Bridge] Local Order ${payload.new.order_number} pushed to Cloud.`);
                }
            } catch (err) {
                console.error("❌ [Bridge] Local -> Cloud push failed:", err.message);
            }
        })
        .subscribe();
};

// Start the bridge after a short delay to ensure DBs are connected
// setTimeout(setupRealtimeBridge, 5000);

// RAPID POLL: Sync recent orders every 1 minute as a safety net
setInterval(async () => {
    if (!localSupabase || !remoteSupabase) return;

    // We only poll if there's no major sync running
    if (syncStatus.inProgress) return;

    try {
        // Just trigger a light-weight order sync logic here or call the broad endpoint
        // For simplicity, we just log that we are alive. 
        // Real-time handles the speed, polling handles the missed events.
    } catch (e) { }
}, 60 * 1000);

// NEW: Endpoint to archive/complete stale orders
app.post('/api/orders/archive-stale', async (req, res) => {
    const { olderThanHours = 24, fromStatuses = ['new', 'in_progress', 'ready', 'held', 'pending'] } = req.body;
    const businessId = getRequestBusinessId(req);

    if (!localSupabase) return res.status(500).json({ error: 'Local database not available' });

    try {
        const cutoffTime = new Date(Date.now() - (olderThanHours * 60 * 60 * 1000)).toISOString();
        console.log(`🧹 Archiving stale orders (older than ${cutoffTime}) for business ${businessId}...`);

        // Step 1: Find them
        const { data: staleOrders, error: findError } = await localSupabase
            .from('orders')
            .select('id')
            .eq('business_id', businessId)
            .in('order_status', fromStatuses)
            .lt('created_at', cutoffTime);

        if (findError) throw findError;

        if (!staleOrders || staleOrders.length === 0) {
            return res.json({ archivedCount: 0, message: 'No stale orders found' });
        }

        const ids = staleOrders.map(o => o.id);

        // Step 2: Archive orders
        const { error: archiveError } = await localSupabase
            .from('orders')
            .update({
                order_status: 'completed',
                updated_at: new Date().toISOString()
            })
            .in('id', ids);

        if (archiveError) throw archiveError;

        // Step 3: Archive items
        await localSupabase
            .from('order_items')
            .update({
                item_status: 'completed',
                updated_at: new Date().toISOString()
            })
            .in('order_id', ids);

        res.json({ success: true, archivedCount: ids.length });
    } catch (err) {
        console.error('❌ Archive stale failed:', err.message);
        res.status(500).json({ error: err.message });
    }
});

// NEW: Reset sync metadata
app.post('/api/sync/reset-metadata', (req, res) => {
    syncStatus.lastSync = null;
    syncStatus.error = null;
    res.json({ success: true, message: 'Sync metadata reset' });
});

// ------------------------------------------------------------------
// === BACKUP SYSTEM & SCHEDULER ===
// ------------------------------------------------------------------

// 1. Get Backup Status
app.get('/api/admin/backup/status', async (req, res) => {
    const { businessId } = req.query;
    if (!businessId) return res.status(400).json({ error: 'Business ID required' });
    if (!dbBackupService) return res.status(503).json({ error: 'Drive backups are not available on this server (dbBackupService.mjs missing)' });

    try {
        const lastBackup = await dbBackupService.getLastBackupTime(businessId);
        res.json({
            success: true,
            lastBackup,
            status: lastBackup ? 'active' : 'never_backed_up'
        });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// 2. Trigger Manual/Auto Backup
const performDatabaseBackup = async (businessId) => {
    if (!dbBackupService) throw new Error('Drive backups are not available on this server (dbBackupService.mjs missing)');
    console.log(`💾 [Backup] Starting backup for ${businessId}...`);

    // Fetch critical data
    const tables = ['orders', 'order_items', 'customers', 'loyalty_cards', 'loyalty_transactions', 'inventory_items'];
    const backupData = {};

    for (const table of tables) {
        const { data } = await localSupabase.from(table).select('*').eq('business_id', businessId);
        if (data) backupData[table] = data;
    }

    // Save to temp file
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `backup_${businessId}_${timestamp}.json`;
    const tempPath = path.join(__dirname, 'temp_backups');

    if (!fs.existsSync(tempPath)) fs.mkdirSync(tempPath);
    const filePath = path.join(tempPath, fileName);

    fs.writeFileSync(filePath, JSON.stringify(backupData, null, 2));

    // Upload
    const result = await dbBackupService.uploadBackupToDrive(filePath, fileName, businessId);

    // Cleanup
    fs.unlinkSync(filePath);

    return result;
};

app.post('/api/admin/backup/trigger', async (req, res) => {
    const businessId = getRequestBusinessId(req);
    try {
        const result = await performDatabaseBackup(businessId);
        res.json(result);
    } catch (e) {
        console.error('Backup failed:', e);
        res.status(500).json({ error: e.message });
    }
});

// 3. Simple Scheduler (Check every hour)
setInterval(async () => {
    // Only run if localSupabase is active
    if (!localSupabase) return;

    // Hardcoded check for known businesses (in future, fetch from DB)
    // For now, assuming current context business or from env
    // This is a simplified auto-runner placeholder
}, 60 * 60 * 1000);


// 4. Download Local Backup (For Monthly)
app.get('/api/admin/backup/download', async (req, res) => {
    const { businessId } = req.query;
    if (!localSupabase) return res.status(500).json({ error: 'DB not ready' });

    try {
        const tables = ['orders', 'order_items', 'customers', 'loyalty_cards', 'loyalty_transactions', 'supplier_orders'];
        const backupData = {};

        for (const table of tables) {
            const { data } = await localSupabase.from(table).select('*').eq('business_id', businessId);
            if (data) backupData[table] = data;
        }

        const fileName = `monthly_backup_${new Date().toISOString().slice(0, 10)}.json`;

        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Content-Disposition', `attachment; filename=${fileName}`);
        res.send(JSON.stringify(backupData, null, 2));

    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ------------------------------------------------------------------
// === 1. MENU & CHAT ROUTES ===
// ------------------------------------------------------------------

app.post("/", ensureSupabase, async (req, res) => {
    try {
        const { command } = req.body;
        if (!command) return res.status(400).json({ error: 'Missing "command" field.' });

        let category = null;
        let item_name = null;
        const lowerCommand = command.toLowerCase();
        if (lowerCommand.includes('משקאות חמים') || lowerCommand.includes('hot drinks')) {
            category = 'חמים';
        } else if (lowerCommand.includes('תפריט') || lowerCommand.includes('menu') || lowerCommand.includes('הכל')) {
            category = null;
        } else {
            const match = lowerCommand.match(/פרטים על (.*)/) || lowerCommand.match(/מה על (.*)/) || lowerCommand.match(/הצג את (.*)/);
            if (match) item_name = match[1].trim();
        }

        let query = supabase.from('menu_items').select('*');
        if (item_name) {
            query = query.ilike('name', `%${item_name}%`);
        } else if (category) {
            query = query.or(`category.ilike.%${category}%, name.ilike.%${category}%`);
        }
        const { data: menuItems, error } = await query;

        if (error) {
            console.error("Supabase Query Error (POST):", error.message);
            return res.status(500).json({ error: "שגיאת בסיס נתונים: " + error.message });
        }

        const data = menuItems || [];
        const response = data.length ? "הנה הפריטים המתאימים:" : "לא נמצאו פריטים.";
        const action = data.length ? "display_table" : "message";
        return res.json({ response, action, data, clarification: data.length ? null : "נסה שאלה אחרת?" });
    } catch (err) {
        console.error("Server Error (POST):", err);
        res.status(500).json({ error: `שגיאת שרת פנימית: ${err.message}` });
    }
});

app.put("/item/:id", ensureSupabase, async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        const updates = req.body;
        if (isNaN(id) || Object.keys(updates).length === 0) {
            return res.status(400).json({ error: 'Missing item ID or update data.' });
        }

        const { data, error } = await supabase
            .from('menu_items')
            .update(updates)
            .eq('id', id)
            .select();

        if (error) {
            console.error("Supabase Update Error (PUT):", error.message);
            return res.status(500).json({ error: `שגיאת בסיס נתונים בעדכון: ${error.message}` });
        }

        if (!data || data.length === 0) {
            return res.status(404).json({ error: 'Item not found.' });
        }

        return res.json({ success: true, updatedItem: data[0] });
    } catch (err) {
        console.error("Server PUT Error:", err);
        res.status(500).json({ error: `שגיאת שרת פנימית: ${err.message}` });
    }
});

// GET /item/:itemId/options - תוקן לעבוד עם שמות הטבלאות החדשים (קטנים)
app.get("/item/:itemId/options", ensureSupabase, async (req, res) => {
    try {
        const itemId = parseInt(req.params.itemId, 10);
        if (isNaN(itemId)) return res.status(400).json({ error: "Invalid item ID" });

        // שימוש ב-menuitemoptions (אותיות קטנות)
        const { data: links, error: linksError } = await supabase
            .from("menuitemoptions")
            .select("group_id")
            .eq("item_id", itemId);

        if (linksError) throw linksError;
        if (!links?.length) return res.json([]);

        const groupIds = links.map(l => l.group_id);

        // שימוש ב-optiongroups (אותיות קטנות)
        const { data: groups, error: groupsError } = await supabase
            .from("optiongroups")
            .select("id, name, is_required, is_multiple_select, display_order")
            .in("id", groupIds)
            .order("display_order");

        if (groupsError) throw groupsError;

        // שימוש ב-optionvalues (אותיות קטנות)
        const { data: values, error: valuesError } = await supabase
            .from("optionvalues")
            .select("id, value_name, price_adjustment, display_order, group_id")
            .in("group_id", groupIds);

        if (valuesError) throw valuesError;

        const result = (groups || []).map(g => ({
            id: g.id,
            name: g.name,
            is_required: g.is_required,
            is_multiple_select: g.is_multiple_select,
            display_order: g.display_order,
            values: (values || [])
                .filter(v => v.group_id === g.id)
                .sort((a, b) => (a.display_order || 0) - (b.display_order || 0))
                .map(v => ({
                    id: v.id,
                    value_name: v.value_name,
                    price_adjustment: v.price_adjustment || 0,
                    display_order: v.display_order || 0,
                    is_default: false
                }))
        }));

        res.json(result);
    } catch (err) {
        console.error("Options error:", err.message || err);
        res.status(500).json({ error: "Failed to load options" });
    }
});

// ------------------------------------------------------------------
// === 2. OPTIONS CRUD (תוקן לטבלאות קטנות) ===
// ------------------------------------------------------------------
app.post("/options/group", ensureSupabase, async (req, res) => {
    try {
        const newGroup = req.body;
        const { data, error } = await supabase
            .from('optiongroups') // תוקן
            .insert(newGroup)
            .select();

        if (error) {
            return res.status(400).json({ error: `שגיאה ביצירת קבוצה: ${error.message}` });
        }

        return res.status(201).json(data[0]);
    } catch (err) {
        console.error("Server POST Group Error:", err);
        res.status(500).json({ error: `שגיאת שרת פנימית: ${err.message}` });
    }
});

app.delete("/options/group/:groupId", ensureSupabase, async (req, res) => {
    try {
        const groupId = parseInt(req.params.groupId, 10);
        // תמיכה ב-UUID אם המזהה לא מספר
        const isUUID = isNaN(groupId);
        const queryId = isUUID ? req.params.groupId : groupId;

        const { error } = await supabase
            .from('optiongroups') // תוקן
            .delete()
            .eq('id', queryId);

        if (error) {
            return res.status(400).json({ error: `שגיאה במחיקה: ${error.message}` });
        }

        return res.json({ success: true, message: 'קבוצה נמחקה בהצלחה.' });
    } catch (err) {
        console.error("Server DELETE Group Error:", err);
        res.status(500).json({ error: `שגיאת שרת פנימית: ${err.message}` });
    }
});

// ------------------------------------------------------------------
// === 3. INVENTORY & DIRECT ORDERS ===
// ------------------------------------------------------------------
app.get("/inventory", ensureSupabase, async (req, res) => {
    try {
        const { data, error } = await supabase.from('inventory').select('*');
        if (error) return res.status(500).json({ error: error.message });
        res.json(data);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post("/orders", ensureSupabase, async (req, res) => {
    try {
        const newOrder = req.body;
        const { data, error } = await supabase.from('orders').insert(newOrder).select();
        if (error) return res.status(400).json({ error: error.message });
        res.status(201).json(data[0]);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put("/orders/:id", ensureSupabase, async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        const updates = req.body;
        const { data, error } = await supabase.from('orders').update(updates).eq('id', id).select();
        if (error) return res.status(500).json({ error: error.message });
        res.json(data[0]);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ------------------------------------------------------------------
// === 4. TASKS & KITCHEN LOGIC ===
// ------------------------------------------------------------------
app.post("/tasks", ensureSupabase, async (req, res) => {
    const { description, category, due_date, instructions, menu_item_id, preparation_quantity, quantity_unit, recipe_ingredients } = req.body;
    let taskId = null;
    let recipeId = null;
    try {
        const { data: taskData, error: taskError } = await supabase
            .from('tasks')
            .insert([{ description, category, due_date }])
            .select();
        if (taskError) {
            console.error("Task Insert Error:", taskError.message);
            return res.status(400).json({ error: `שגיאה ביצירת משימה: ${taskError.message}` });
        }
        taskId = taskData[0].id;

        if (instructions && menu_item_id) {
            const { data: recipeData, error: recipeError } = await supabase
                .from('recipes')
                .insert([{
                    task_id: taskId,
                    menu_item_id: menu_item_id,
                    instructions: instructions,
                    preparation_quantity: preparation_quantity || 0,
                    quantity_unit: quantity_unit
                }])
                .select();
            if (recipeError) {
                console.error("Recipe Insert Error:", recipeError.message);
                await supabase.from('tasks').delete().eq('id', taskId);
                return res.status(400).json({
                    error: `שגיאה ביצירת המתכון. ייתכן ש-menu_item_id אינו חוקי או שקיים כשל ב-FK: ${recipeError.message}`
                });
            }
            if (recipeData && recipeData.length > 0) {
                recipeId = recipeData[0].id;
            }
        }

        if (recipeId && recipe_ingredients && Array.isArray(recipe_ingredients) && recipe_ingredients.length > 0) {
            const ingredientsToInsert = recipe_ingredients
                .filter(item => item.inventory_item_id)
                .map(item => ({
                    recipe_id: recipeId,
                    inventory_item_id: item.inventory_item_id,
                    quantity_used: item.quantity_used || 0,
                    unit: item.unit || ''
                }));

            if (ingredientsToInsert.length > 0) {
                const { error: recipeIngredientsError } = await supabase
                    .from('recipe_ingredients')
                    .insert(ingredientsToInsert);

                if (recipeIngredientsError) {
                    console.error("Recipe Ingredients Insert Error:", recipeIngredientsError.message);
                }
            }
        }

        return res.status(201).json({ ...taskData[0], recipe_id: recipeId });

    } catch (err) {
        console.error("Server POST Task Error:", err);
        res.status(500).json({ error: `שגיאת שרת פנימית: ${err.message}` });
    }
});

app.get("/tasks", ensureSupabase, async (req, res) => {
    try {
        const { data: tasks, error } = await supabase
            .from('tasks')
            .select(`
				*,
				recipe:recipes!left(
					id,
					menu_item_id,
					instructions,
					preparation_quantity,
					quantity_unit
				)
			`)
            .order('due_date', { ascending: true });
        if (error) {
            console.error("Tasks Fetch Error:", error.message);
            return res.status(500).json({ error: `שגיאת בסיס נתונים בשליפת משימות: ${error.message}` });
        }
        const cleanedTasks = tasks.map(task => ({
            ...task,
            recipe: task.recipe.length > 0 ? task.recipe[0] : null
        }));
        return res.json(cleanedTasks || []);
    } catch (err) {
        console.error("Server GET Tasks Error:", err);
        res.status(500).json({ error: `שגיאת שרת פנימית: ${err.message}` });
    }
});

app.put("/tasks/:id/complete", ensureSupabase, async (req, res) => {
    const taskId = parseInt(req.params.id, 10);
    const { ingredient_updates, skip_ingredient_deduction } = req.body;
    try {
        const { data: taskData, error: fetchTaskError } = await supabase
            .from('tasks')
            .select('id, status')
            .eq('id', taskId)
            .single();
        if (fetchTaskError || !taskData) {
            return res.status(404).json({ error: "Task not found." });
        }
        if (taskData.status !== 'Pending') {
            return res.status(400).json({ error: `Task ID ${taskId} is already marked as ${taskData.status}. Cannot complete again.` });
        }
        const { data: recipeData } = await supabase
            .from('recipes')
            .select(`id, menu_item_id, preparation_quantity, quantity_unit`)
            .eq('task_id', taskId);
        const recipe = recipeData && recipeData.length > 0 ? recipeData[0] : null;

        await supabase
            .from('tasks')
            .update({ status: 'Done' })
            .eq('id', taskId);

        let inventoryUpdateSuccess = false;
        let ingredientProcessStatus = 'No Recipe Found';

        if (recipe && recipe.menu_item_id && recipe.preparation_quantity > 0) {
            const { menu_item_id, preparation_quantity, quantity_unit } = recipe;
            const { error: upsertError } = await supabase
                .from('prepared_items_inventory')
                .upsert({
                    item_id: menu_item_id,
                    initial_stock: preparation_quantity,
                    current_stock: preparation_quantity,
                    unit: quantity_unit,
                    last_updated: new Date().toISOString()
                }, { onConflict: 'item_id', ignoreDuplicates: false });
            if (!upsertError) {
                inventoryUpdateSuccess = true;
                ingredientProcessStatus = 'None';
            } else {
                console.error("Inventory Upsert Error:", upsertError.message);
            }
        }

        if (skip_ingredient_deduction) {
            ingredientProcessStatus = 'Skipped by User';
        } else if (ingredient_updates && Array.isArray(ingredient_updates) && ingredient_updates.length > 0) {
            for (const update of ingredient_updates) {
                if (update.inventory_item_id && update.new_stock_amount !== undefined) {
                    await supabase
                        .from('ingredients')
                        .update({ current_stock: update.new_stock_amount })
                        .eq('id', update.inventory_item_id);
                }
            }
            ingredientProcessStatus = 'Manual Update Applied';
        } else if (recipe && recipe.id) {
            const { data: ingredientsData } = await supabase
                .from('recipe_ingredients')
                .select(`inventory_item_id, quantity_used`)
                .eq('recipe_id', recipe.id);

            if (ingredientsData && ingredientsData.length > 0) {
                const preparation_quantity = recipe.preparation_quantity || 0;
                for (const material of ingredientsData) {
                    const totalConsumption = preparation_quantity * material.quantity_used;
                    await supabase.rpc('deduct_ingredient_stock', {
                        material_id_in: material.inventory_item_id,
                        deduction_amount_in: totalConsumption
                    });
                }
                ingredientProcessStatus = 'Automatic Deduction Applied';
            } else {
                ingredientProcessStatus = 'Recipe Found, No Ingredients to Deduct';
            }
        }

        return res.status(200).json({
            message: "Task completed and inventory processed.",
            taskId: taskId,
            inventoryUpdated: inventoryUpdateSuccess,
            ingredientProcessStatus: ingredientProcessStatus
        });
    } catch (err) {
        console.error("Server Complete Task Error:", err);
        res.status(500).json({ error: `שגיאת שרת פנימית: ${err.message}` });
    }
});

app.get("/prep_tasks", ensureSupabase, async (req, res) => {
    try {
        const { data: tasks, error } = await supabase
            .from('tasks')
            .select(`
				id,
				description,
				category,
				status,
				due_date,
				created_at,
				recipe:recipes!left(
					id,
					menu_item_id,
					instructions,
					preparation_quantity,
					quantity_unit,
					recipe_ingredients!left(
						inventory_item_id,
						quantity_used,
						unit,
						ingredient:ingredients(name)
					)
				)
			`)
            .eq('status', 'Pending')
            .order('due_date', { ascending: true });
        if (error) {
            console.error("Prep Tasks Fetch Error:", error.message);
            return res.status(500).json({ error: `שגיאת בסיס נתונים בשליפת משימות הכנה: ${error.message}` });
        }
        const cleanedTasks = tasks.map(task => ({
            ...task,
            recipe: task.recipe.length > 0 ? {
                ...task.recipe[0],
                recipe_ingredients: task.recipe[0].recipe_ingredients.map(ri => ({
                    ...ri,
                    ingredient_name: ri.ingredient ? ri.ingredient.name : 'Unknown'
                }))
            } : null
        }));
        return res.json(cleanedTasks || []);
    } catch (err) {
        console.error("Server GET Prep Tasks Error:", err);
        res.status(500).json({ error: `שגיאת שרת פנימית: ${err.message}` });
    }
});

// ------------------------------------------------------------------
// === 7. API ROUTE: SUBMIT ORDER (FINAL VERSION - SEPARATE FIELDS) ===
// ------------------------------------------------------------------
app.post("/submit-order", ensureSupabase, async (req, res) => {
    try {
        const {
            p_customer_phone,
            p_customer_name,
            p_items,
            p_is_paid,
            p_customer_id,
            p_payment_method,
            p_refund,
            edit_mode,
            order_id,
            original_total,
            is_refund,
            p_cancelled_items
        } = req.body;

        console.log(`Processing order. Items: ${p_items?.length || 0}, Cancelled: ${p_cancelled_items?.length || 0}`);

        // פונקציית עזר לבדיקת UUID
        const isUUID = (str) => /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(str);

        // 1. הכנת פריטים: פיצול מוחלט בין עדכון להוספה
        const orderItems = p_items.map((item) => {
            const rawId = item.menu_item_id || item.item_id || item.id || item.menuItemId;
            const idString = String(rawId);

            // שדות נפרדים!
            let orderItemUUID = null;
            let menuItemIdInt = null;

            if (isUUID(idString)) {
                orderItemUUID = idString; // זהו עדכון פריט קיים
            } else {
                menuItemIdInt = parseInt(idString, 10); // זוהי הוספה חדשה
            }

            // נרמול מודים - תומך בכל הפורמטים של הפרונט
            const modsData = item.selectedOptions || item.selected_options || item.mods || [];

            return {
                order_item_id: orderItemUUID, // יהיה מלא רק בעדכון
                menu_item_id: menuItemIdInt,  // יהיה מלא רק בהוספה
                quantity: Number(item.quantity) || 1,
                mods: modsData,
                notes: item.notes || null,
                item_id: menuItemIdInt // Ensure compatibility with SQL which expects item_id
            };
        });

        const payload = {
            p_customer_phone,
            p_customer_name,
            p_items: orderItems, // המערך המתוקן עם השדות הנפרדים
            p_is_paid,
            p_customer_id: p_customer_id || null,
            p_payment_method: p_payment_method || null,
            p_refund: p_refund || false,
            edit_mode: edit_mode || false,
            order_id: order_id || null,
            original_total: original_total || null,
            is_refund: is_refund || false,
            p_cancelled_items: p_cancelled_items || [],
            p_final_total: req.body.p_final_total || null
        };

        const { data, error } = await supabase.rpc('submit_order_v2', payload);

        if (error) {
            console.error("Supabase RPC submit_order Error:", error.message);
            return res.status(400).json({ error: `שגיאה בעיבוד ההזמנה (SQL): ${error.message}` });
        }

        // --- Transaction Logging Logic ---
        // If there's a payment or refund involved, log it to order_transactions
        const transactionAmount = req.body.transaction_amount;

        if (transactionAmount && transactionAmount !== 0) {
            const transactionType = transactionAmount > 0 ? 'charge' : 'refund';
            const orderIdToLog = data?.order_id || order_id; // Use returned ID for new orders, or passed ID for edits

            if (orderIdToLog) {
                const { error: txError } = await supabase
                    .from('order_transactions')
                    .insert({
                        order_id: orderIdToLog,
                        amount: transactionAmount,
                        type: transactionType,
                        payment_method: p_payment_method || 'cash',
                        external_reference: null // Can be added later if needed
                    });

                if (txError) {
                    console.error("Failed to log transaction:", txError.message);
                    // We don't fail the request here, as the order itself was successful
                } else {
                    console.log(`✅ Transaction logged: ${transactionType} ${transactionAmount} for order ${orderIdToLog}`);
                }
            }
        }
        // ---------------------------------

        return res.status(200).json({
            message: "Order processed successfully",
            data: data
        });

    } catch (err) {
        console.error("Server Submit Order Error:", err);
        res.status(500).json({ error: `שגיאת שרת פנימית: ${err.message}` });
    }
});

// ------------------------------------------------------------------
// === 8. API ROUTE: MENU ITEMS (Simple GET) ===
// ------------------------------------------------------------------
app.get("/menu-items", ensureSupabase, async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('menu_items')
            .select('*')
            .order('category', { ascending: true })
            .order('name', { ascending: true });

        if (error) {
            console.error("Menu items fetch error:", error.message);
            return res.status(500).json({ error: error.message });
        }

        res.json({ data: data || [] });
    } catch (err) {
        console.error("Server GET Menu Items Error:", err);
        res.status(500).json({ error: `Server error: ${err.message}` });
    }
});

// ------------------------------------------------------------------
// === 9. API ROUTE: LOYALTY ===
// ------------------------------------------------------------------
app.get("/loyalty", ensureSupabase, async (req, res) => {
    try {
        const { customerId } = req.query;
        if (!customerId) return res.status(400).json({ error: 'Missing customerId' });

        const { data, error } = await supabase
            .from('customers')
            .select('loyalty_coffee_count')
            .eq('id', customerId)
            .single();

        if (error) return res.status(500).json({ error: error.message });

        res.status(200).json({ count: data?.loyalty_coffee_count ?? 0 });
    } catch (err) {
        console.error("Server GET Loyalty Error:", err);
        res.status(500).json({ error: `Server error: ${err.message}` });
    }
});

app.post("/loyalty", ensureSupabase, async (req, res) => {
    try {
        const { customerId, orderId } = req.body;
        if (!customerId) return res.status(400).json({ error: 'Missing customerId' });

        // Get current loyalty count
        const { data: customerData, error: customerError } = await supabase
            .from('customers')
            .select('loyalty_coffee_count')
            .eq('id', customerId)
            .single();

        if (customerError) return res.status(500).json({ error: customerError.message });

        // Count coffee items in this order
        let coffeeCount = 0;
        if (orderId) {
            const { data: orderItems, error: itemsError } = await supabase
                .from('order_items')
                .select('menu_item_id, quantity, menu_items(is_hot_drink, category)')
                .eq('order_id', orderId);

            if (!itemsError && orderItems) {
                orderItems.forEach(item => {
                    const menuItem = item.menu_items;
                    if (menuItem?.is_hot_drink) {
                        coffeeCount += item.quantity || 1;
                    }
                });
            }
        }

        // Default to 1 if no items found (fallback)
        if (coffeeCount === 0) coffeeCount = 1;

        const currentCount = customerData?.loyalty_coffee_count ?? 0;

        // Calculate free items earned
        const totalAfterPurchase = currentCount + coffeeCount;
        const freeItemsEarned = Math.floor(totalAfterPurchase / 10) - Math.floor(currentCount / 10);
        const isFree = freeItemsEarned > 0;

        // Only count PAID coffees
        const paidCoffeesCount = coffeeCount - freeItemsEarned;

        // CORRECT LOGIC: Reset based on TOTAL items processed
        const persistedCount = (currentCount + coffeeCount) % 10;

        const { error: updateError } = await supabase
            .from('customers')
            .update({ loyalty_coffee_count: persistedCount })
            .eq('id', customerId);

        if (updateError) return res.status(500).json({ error: updateError.message });

        res.status(200).json({
            success: true,
            newCount: persistedCount,
            isFree,
            displayedCount: persistedCount,
            coffeeCountAdded: paidCoffeesCount,
            freeItemsEarned
        });
    } catch (err) {
        console.error("Server POST Loyalty Error:", err);
        res.status(500).json({ error: `Server error: ${err.message}` });
    }
});

// ------------------------------------------------------------------
// === 10. API ROUTE: IMAGE GENERATION (AI) ===
// ------------------------------------------------------------------
app.post("/generate-image", ensureSupabase, async (req, res) => {
    try {
        const { prompt, style } = req.body;
        if (!prompt) return res.status(400).json({ error: 'Missing prompt' });

        console.log(`🎨 Generating image for: "${prompt}" (Style: ${style})`);

        // Enhance prompt based on style
        let enhancedPrompt = prompt;
        if (style === 'realistic') enhancedPrompt += ", hyper realistic, 8k resolution, professional food photography, appetizing";
        if (style === 'appetizing') enhancedPrompt += ", delicious, mouth watering, golden lighting, detailed texture, 4k";
        if (style === 'studio') enhancedPrompt += ", studio lighting, white background, clean composition, product photography";
        if (style === 'artistic') enhancedPrompt += ", artistic style, painting, vibrant colors, creative";

        // Use Pollinations.ai for instant, free AI image generation (no key required for demo)
        // This validates the frontend flow immediately.
        // For production using Google Imagen, we would use vertex-ai or similar.
        const encodedPrompt = encodeURIComponent(enhancedPrompt);
        const imageUrl = `https://image.pollinations.ai/prompt/${encodedPrompt}?nologin=true`;

        // We return the URL directly. The frontend can display it.
        // Note: Pollinations generates on the fly.

        return res.json({
            success: true,
            imageUrl: imageUrl
        });

    } catch (err) {
        console.error("Server Generate Image Error:", err);
        res.status(500).json({ error: `Server error: ${err.message}` });
    }
});

// ------------------------------------------------------------------
// === 11. API ROUTE: CUSTOMER IDENTIFY AND GREET ===
// ------------------------------------------------------------------
app.post("/customers/identify-and-greet", ensureSupabase, async (req, res) => {
    try {
        const { phoneNumber, customerName } = req.body;

        if (!phoneNumber) {
            return res.status(400).json({ success: false, error: 'Phone number is required.' });
        }

        // 1. Call Postgres Upsert RPC
        const { data, error } = await supabase.rpc('upsert_customer', {
            p_phone_number: phoneNumber,
            p_name: customerName || null
        });

        if (error) {
            console.error('Database RPC Error:', error);
            return res.status(500).json({ success: false, error: 'DB error', errorDetails: error.message });
        }

        const customer = data && data[0] ? data[0] : null;
        if (!customer) {
            return res.status(500).json({ success: false, error: 'Customer not returned' });
        }

        // Update name if provided and different
        if (customerName && customerName.trim()) {
            const { error: updateError } = await supabase
                .from('customers')
                .update({ name: customerName.trim() })
                .eq('phone_number', phoneNumber);

            if (!updateError) {
                customer.customer_name = customerName.trim();
            } else {
                console.error("Failed to update customer name:", updateError);
            }
        }

        return res.status(200).json({
            success: true,
            isNewCustomer: !customer.customer_name || customer.customer_name === '',
            customer: {
                id: customer.customer_id,
                name: customer.customer_name || 'אורח',
                phone: customer.phone,
                loyalty_coffee_count: customer.loyalty_coffee_count || 0
            }
        });

    } catch (err) {
        console.error("Server Identify-And-Greet Error:", err);
        res.status(500).json({ success: false, error: `Internal Server Error: ${err.message}` });
    }
});

// ------------------------------------------------------------------
// === 12. MUSIC API ROUTES ===
// ------------------------------------------------------------------

// Local Cache Directory - defined HERE so it's available to all music routes below
const MUSIC_CACHE_DIR = path.join(__dirname, 'public', 'music');
if (!fs.existsSync(MUSIC_CACHE_DIR)) {
    fs.mkdirSync(MUSIC_CACHE_DIR, { recursive: true });
}

// Helper: get the cache filename for a song (uses ID-prefixed name to avoid filename collisions)
const getMusicCachePath = (songId, filePath) => {
    const ext = path.extname(filePath).toLowerCase();
    const baseName = path.basename(filePath);
    if (songId) {
        return { idPath: path.join(MUSIC_CACHE_DIR, `${songId}${ext}`), namePath: path.join(MUSIC_CACHE_DIR, baseName) };
    }
    return { idPath: null, namePath: path.join(MUSIC_CACHE_DIR, baseName) };
};

// Stream audio file from disk
app.get("/music/stream", (req, res) => {
    try {
        const filePath = decodeURIComponent(req.query.path || '');
        const songId = req.query.id || null;

        if (!filePath) {
            return res.status(400).json({ error: 'Missing path parameter' });
        }

        // Security: Prevent directory traversal and reading non-audio files
        if (filePath.includes('..') || !hasAllowedExtension(filePath, AUDIO_EXTENSIONS) || (songId && !isSafeId(songId))) {
            return res.status(403).json({ error: 'Invalid path' });
        }

        // 1. Try serving from internal cache FIRST
        //    Check by song ID (new format: {id}.ext) then by filename (legacy format)
        let actualPath = null;
        const { idPath, namePath } = getMusicCachePath(songId, filePath);

        // Translate /Users/user/ to current user's home folder dynamically (e.g. /Users/rani on Mac Studio)
        let resolvedPath = filePath;
        if (filePath && filePath.startsWith('/Users/user/')) {
            resolvedPath = path.join(os.homedir(), filePath.substring(12));
        }

        if (idPath && fs.existsSync(idPath)) {
            actualPath = idPath;
        } else if (fs.existsSync(namePath)) {
            actualPath = namePath;
        } else if (fs.existsSync(resolvedPath)) {
            actualPath = resolvedPath;
        } else if (fs.existsSync(filePath)) {
            // 2. Fallback to external path (drive connected)
            actualPath = filePath;
        }

        if (!actualPath) {
            console.warn(`📂 [Stream] File not found anywhere: ${filePath}`);
            return res.status(404).json({ error: 'File not found locally or on drive' });
        }

        // Determine content type based on extension
        const ext = path.extname(actualPath).toLowerCase();
        const contentTypes = {
            '.mp3': 'audio/mpeg',
            '.flac': 'audio/flac',
            '.m4a': 'audio/mp4',
            '.wav': 'audio/wav',
            '.ogg': 'audio/ogg',
            '.aac': 'audio/aac',
            '.m4p': 'audio/mp4'
        };
        const contentType = contentTypes[ext] || 'audio/mpeg';

        const stat = fs.statSync(actualPath);
        const fileSize = stat.size;
        const range = req.headers.range;

        // Support range requests for seeking
        if (range) {
            const parts = range.replace(/bytes=/, "").split("-");
            const start = parseInt(parts[0], 10);
            const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
            const chunksize = (end - start) + 1;
            const file = fs.createReadStream(actualPath, { start, end });

            res.writeHead(206, {
                'Content-Range': `bytes ${start}-${end}/${fileSize}`,
                'Accept-Ranges': 'bytes',
                'Content-Length': chunksize,
                'Content-Type': contentType,
            });
            file.pipe(res);
        } else {
            res.writeHead(200, {
                'Content-Length': fileSize,
                'Content-Type': contentType,
            });
            fs.createReadStream(actualPath).pipe(res);
        }
    } catch (err) {
        console.error('Music stream error:', err);
        res.status(500).json({ error: err.message });
    }
});
// Cache a song locally (Copy from external to internal)
app.post("/music/cache", async (req, res) => {
    const { songId, filePath, coverPath } = req.body;
    if (!songId || !filePath) {
        return res.status(400).json({ error: 'Missing songId or filePath' });
    }

    try {
        const { idPath, namePath } = getMusicCachePath(songId, filePath);
        const destPath = idPath || namePath; // Prefer ID-based path to avoid filename collisions

        // Check if already cached (by ID path or legacy name path)
        // Translate /Users/user/ to current user's home folder dynamically (e.g. /Users/rani on Mac Studio)
        let resolvedPath = filePath;
        if (filePath && filePath.startsWith('/Users/user/')) {
            resolvedPath = path.join(os.homedir(), filePath.substring(12));
        }

        // Check if already cached (by ID path or legacy name path)
        const alreadyCached = fs.existsSync(destPath) || (idPath && fs.existsSync(namePath));

        if (!alreadyCached) {
            if (!fs.existsSync(resolvedPath) && !fs.existsSync(filePath)) {
                return res.status(404).json({ error: 'Source file not found' });
            }
            console.log(`📦 [Cache] Copying to internal storage: ${path.basename(destPath)}...`);
            fs.copyFileSync(fs.existsSync(resolvedPath) ? resolvedPath : filePath, destPath);
        }

        const stats = fs.statSync(destPath);

        // Also cache cover art if provided (local path only)
        if (coverPath && !coverPath.startsWith('http') && fs.existsSync(coverPath)) {
            const coverName = path.basename(coverPath);
            const destCover = path.join(MUSIC_CACHE_DIR, coverName);
            if (!fs.existsSync(destCover)) {
                console.log(`🖼️ [Cache] Copying cover: ${coverName}`);
                fs.copyFileSync(coverPath, destCover);
            }
        }

        res.json({ success: true, size: stats.size });
    } catch (err) {
        console.error('❌ Cache Error:', err);
        res.status(500).json({ error: err.message });
    }
});

// Remove from local cache
app.delete("/music/cache/:id", async (req, res) => {
    const { id } = req.params;
    try {
        // We need to find the filename. Since we don't have a DB lookup here easily without extra query,
        // we might rely on the client providing the path or we search the directory for the ID-named file 
        // if we named it that way. 
        // For now, let's assume we use the filename from the DB in a future version.
        // BUT wait, MusicCacheManager.js calls it with songId only.

        // Strategy: Seek file in cache that matches basename of original if we had it, 
        // or just delete EVERYTHING that isn't in the current queue if we want to be aggressive.
        // Actually, let's check if we can get the song from Supabase.

        if (!supabase) return res.status(500).json({ error: 'DB not ready' });

        const { data: song } = await supabase.from('music_songs').select('file_path').eq('id', id).single();
        if (song?.file_path) {
            const { idPath, namePath } = getMusicCachePath(id, song.file_path);
            // Try deleting ID-based file first, then legacy name-based file
            for (const cachePath of [idPath, namePath].filter(Boolean)) {
                if (fs.existsSync(cachePath)) {
                    fs.unlinkSync(cachePath);
                    console.log(`🗑️ [Cache] Evicted: ${path.basename(cachePath)}`);
                }
            }
        }

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Scan directory for music files.
// By default it returns the parsed data. If `saveToDb: true` is provided, it ALSO tries to upsert into Supabase (requires service key).
app.post("/music/scan", async (req, res) => {
    try {
        const { path: dirPath, saveToDb = false, forceClean = false, business_id } = req.body || {};

        const targetBusinessId = business_id || '22222222-2222-2222-2222-222222222222';

        if (!dirPath) {
            return res.status(400).json({ error: 'Missing path parameter' });
        }

        // Expand ~ to home directory
        const expandedPath = dirPath.replace(/^~/, process.env.HOME || '/Users');

        if (!fs.existsSync(expandedPath)) {
            return res.status(404).json({
                success: false,
                message: `הנתיב לא נמצא: ${expandedPath}`
            });
        }

        console.log(`🎵 Scanning music directory: ${expandedPath}`);

        const artists = [];
        const albums = [];
        const songs = [];

        const artistMap = new Map(); // name -> { name }
        const albumMap = new Map();  // folderPath -> { folder_path, cover_path, year, albumName, trackArtists: Set }
        const songList = [];

        const audioExtensions = new Set(['.mp3', '.flac', '.m4a', '.wav', '.ogg', '.m4p', '.aac']);

        const isAudioFile = (name) => {
            const ext = path.extname(name).toLowerCase();
            return audioExtensions.has(ext);
        };

        // Recursive walker to find all audio files
        const findAudioFiles = (dir, depth = 0) => {
            if (depth > 6) return [];
            let files = [];
            try {
                const entries = fs.readdirSync(dir, { withFileTypes: true });
                for (const entry of entries) {
                    if (entry.name.startsWith('.')) continue;
                    const fullPath = path.join(dir, entry.name);
                    if (entry.isDirectory()) {
                        files = files.concat(findAudioFiles(fullPath, depth + 1));
                    } else if (isAudioFile(entry.name)) {
                        files.push(fullPath);
                    }
                }
            } catch (err) {
                console.log(`⚠️ Cannot read directory: ${dir}`);
            }
            return files;
        };

        const audioFiles = findAudioFiles(expandedPath);
        console.log(`🔍 Found ${audioFiles.length} audio files. Extracting metadata...`);

        // Map: albumKey -> { data: Buffer, mime: string } for embedded artwork (ID3)
        const embeddedArtMap = new Map();

        // Process files in parallel with limit
        const BATCH_SIZE = 20;
        for (let i = 0; i < audioFiles.length; i += BATCH_SIZE) {
            const batch = audioFiles.slice(i, i + BATCH_SIZE);
            await Promise.all(batch.map(async (filePath) => {
                try {
                    const metadata = await mm.parseFile(filePath);
                    const common = metadata.common || {};
                    const format = metadata.format || {};

                    // Track artist = the performer of this specific song
                    let trackArtist = (common.artist || common.albumartist || '').trim();
                    // Album artist = the "owner" of the album (e.g. "Various Artists" for compilations)
                    let albumArtist = (common.albumartist || common.artist || '').trim();
                    let albumName = (common.album || '').trim();

                    // Cleanup common noise (especially from Apple Music / iTunes downloads)
                    albumName = albumName.replace(/\s*-\s*Single$/i, '');
                    trackArtist = trackArtist.replace(/\s*-\s*Topic$/i, '');
                    albumArtist = albumArtist.replace(/\s*-\s*Topic$/i, '');

                    // Smart fallback: extract info from folder structure when metadata is missing
                    const folderPath = path.dirname(filePath);
                    const folderName = path.basename(folderPath);
                    const parentFolderName = path.basename(path.dirname(folderPath));
                    const grandparentFolderName = path.basename(path.dirname(path.dirname(folderPath)));

                    if (!albumName) {
                        // Pattern 1: "(1969) Fela Fela Fela"  →  album "Fela Fela Fela"
                        const yearMatch = folderName.match(/^\(?(\d{4})\)?\s*[-–]?\s*(.+)$/);
                        if (yearMatch) {
                            albumName = yearMatch[2].trim();
                        } else {
                            // Pattern 2: folder IS the album name (common structure: Artist/Album/songs)
                            // Avoid labelling the scan root as the album
                            albumName = folderName || 'Unknown Album';
                        }
                    }
                    if (!trackArtist) {
                        // Try parent, then grandparent folder as artist
                        // Common structures: "Artist/Album/songs" or "Genre/Artist/Album/songs"
                        const nonGenericFolders = [expandedPath, 'Music', 'music', 'Downloads', 'Media'];
                        const candidates = [parentFolderName, grandparentFolderName];
                        trackArtist = candidates.find(n => n && !nonGenericFolders.includes(n)) || 'Unknown Artist';
                    }
                    if (!albumArtist) {
                        albumArtist = trackArtist;
                    }

                    const title = common.title || path.basename(filePath, path.extname(filePath));
                    const trackNo = common.track?.no || 0;
                    const duration = Math.round(format.duration || 0);
                    // Try to extract year from metadata, then from folder name
                    let year = common.year;
                    if (!year) {
                        const folderYearMatch = folderName.match(/^\((\d{4})\)/);
                        if (folderYearMatch) year = parseInt(folderYearMatch[1]);
                    }

                    // Always register the track artist
                    if (!artistMap.has(trackArtist)) {
                        artistMap.set(trackArtist, { name: trackArtist });
                    }

                    // Group albums by FOLDER PATH, not by artist+album
                    // This ensures compilation/soundtrack albums stay as one album
                    const albumKey = folderPath; // One album per folder

                    if (!albumMap.has(albumKey)) {
                        // Try to find cover art - search current folder AND parent folders
                        // (multi-disc albums like CD1/CD2 have covers in parent)
                        const searchDirs = [folderPath];
                        // Add parent and grandparent for multi-disc detection
                        const parent = path.dirname(folderPath);
                        if (parent !== folderPath) searchDirs.push(parent);
                        const grandparent = path.dirname(parent);
                        if (grandparent !== parent) searchDirs.push(grandparent);

                        const coverPath = findBestCoverArt(searchDirs);

                        albumMap.set(albumKey, {
                            name: albumName,
                            album_artist: albumArtist,
                            folder_path: folderPath,
                            cover_path: coverPath,
                            release_year: year,
                            trackArtists: new Set([trackArtist])
                        });

                        // Capture embedded ID3 artwork as fallback (only once per album, only if no file cover found)
                        if (!coverPath && !embeddedArtMap.has(albumKey) && common.picture?.length) {
                            const pic = common.picture[0];
                            if (pic?.data?.length > 0) {
                                embeddedArtMap.set(albumKey, { data: pic.data, mime: pic.format || 'image/jpeg' });
                            }
                        }
                    } else {
                        // Album already exists - track another artist
                        albumMap.get(albumKey).trackArtists.add(trackArtist);
                    }

                    songList.push({
                        title: title,
                        file_path: filePath,
                        file_name: path.basename(filePath),
                        track_number: trackNo,
                        duration_seconds: duration,
                        artist_name: trackArtist,
                        album_name: albumName,
                        folder_path: folderPath
                    });
                } catch (err) {
                    console.error(`❌ Failed to parse metadata for ${filePath}:`, err.message);
                    // Fallback to naive parsing if metadata fails
                    const fileName = path.basename(filePath);
                    const folderPath = path.dirname(filePath);
                    songList.push({
                        title: fileName.replace(/\.[^.]+$/, '').replace(/^[\d\.\-\s]+/, '').trim(),
                        file_path: filePath,
                        file_name: fileName,
                        artist_name: 'Unknown Artist',
                        album_name: 'Unknown Album',
                        folder_path: folderPath
                    });
                }
            }));

            if (i % 100 === 0 && i > 0) {
                console.log(`⏳ Progress: ${i}/${audioFiles.length} files processed...`);
            }
        }

        // ── Write embedded ID3 artwork to disk cache for albums with no cover file ──
        if (embeddedArtMap.size > 0) {
            const cacheDir = path.join(os.homedir(), '.rantunes-cache', 'covers');
            try { fs.mkdirSync(cacheDir, { recursive: true }); } catch (_) { /* ignore */ }
            for (const [albumKey, artInfo] of embeddedArtMap) {
                const album = albumMap.get(albumKey);
                if (!album || album.cover_path) continue; // already has a cover
                try {
                    const ext = artInfo.mime === 'image/png' ? '.png' : '.jpg';
                    const safeKey = Buffer.from(albumKey).toString('base64').replace(/[/+=]/g, '_').slice(0, 48);
                    const outPath = path.join(cacheDir, safeKey + ext);
                    fs.writeFileSync(outPath, artInfo.data);
                    album.cover_path = outPath;
                } catch (_) { /* skip if disk write fails */ }
            }
            console.log(`🖼️ Wrote ${embeddedArtMap.size} embedded artwork files to cache`);
        }

        // ── MERGE: Detect per-artist subfolders that belong to the same compilation album ──
        // Example: "Legacy (Deluxe)/Drake/" + "Legacy (Deluxe)/Future/" → one "Various Artists" album
        {
            const mergeGroups = new Map(); // "parentPath||albumNameLower" -> [albumKey, ...]
            for (const [albumKey, album] of albumMap) {
                const parent = path.dirname(albumKey);
                if (parent === albumKey || parent === expandedPath) continue; // skip root
                const groupKey = `${parent}||${album.name.toLowerCase().trim()}`;
                if (!mergeGroups.has(groupKey)) mergeGroups.set(groupKey, []);
                mergeGroups.get(groupKey).push(albumKey);
            }
            for (const [groupKey, albumKeys] of mergeGroups) {
                if (albumKeys.length < 2) continue; // only merge 2+ sibling folders
                const parentFolder = groupKey.split('||')[0];
                const firstAlbum = albumMap.get(albumKeys[0]);
                const mergedArtists = new Set();
                let mergedCover = null;
                let mergedYear = null;
                for (const key of albumKeys) {
                    const a = albumMap.get(key);
                    a.trackArtists.forEach(ar => mergedArtists.add(ar));
                    if (!mergedCover && a.cover_path) mergedCover = a.cover_path;
                    if (!mergedYear && a.release_year) mergedYear = a.release_year;
                    albumMap.delete(key);
                }
                // Try parent folder for cover art if subfolders had none
                if (!mergedCover) mergedCover = findBestCoverArt([parentFolder]);
                // Merge into parent folder as album key
                albumMap.set(parentFolder, {
                    name: firstAlbum.name,
                    album_artist: firstAlbum.album_artist,
                    folder_path: parentFolder,
                    cover_path: mergedCover,
                    release_year: mergedYear,
                    trackArtists: mergedArtists
                });
                // Re-point songs from all subfolders to the merged parent path
                for (const song of songList) {
                    if (albumKeys.includes(song.folder_path)) {
                        song.folder_path = parentFolder;
                    }
                }
                console.log(`🔀 Merged ${albumKeys.length} artist-subfolders → album: "${firstAlbum.name}"`);
            }
        }

        // Post-process albums: determine the album artist
        // If all tracks have the same artist -> use that artist
        // If multiple artists -> mark as "Various Artists" (compilation)
        for (const [key, album] of albumMap) {
            if (album.trackArtists.size > 1) {
                album.artist_name = 'Various Artists';
                // Make sure we have a "Various Artists" entry
                if (!artistMap.has('Various Artists')) {
                    artistMap.set('Various Artists', { name: 'Various Artists' });
                }
                console.log(`📀 Compilation detected: "${album.name}" (${album.trackArtists.size} artists)`);
            } else {
                album.artist_name = album.trackArtists.values().next().value;
            }
            delete album.trackArtists; // Cleanup
        }

        // Convert maps to arrays for the rest of the logic
        artists.push(...artistMap.values());
        albums.push(...albumMap.values());
        songs.push(...songList);

        console.log(`✅ Metadata extraction complete: ${artists.length} artists, ${albums.length} albums, ${songs.length} songs`);

        let saved = null;
        if (saveToDb) {
            console.log('🎯 Starting saveToDb process...');
            if (!supabase) {
                console.error("⚠️ Cannot save scan results - missing Supabase credentials (SUPABASE_URL / SUPABASE_SERVICE_KEY)");
                // Still return scan results so UI can show library immediately
                return res.json({
                    success: true,
                    message: `הסריקה הושלמה בהצלחה! (לא נשמר למסד נתונים - שרת לא מוגדר)`,
                    stats: {
                        artists: artists.length,
                        albums: albums.length,
                        songs: songs.length
                    },
                    saved: null,
                    data: {
                        artists,
                        albums,
                        songs
                    }
                });
            }

            console.log('💾 Saving music scan results to Supabase...');

            if (forceClean) {
                console.log('🗑️ forceClean enabled - deleting existing music library data...');
                // Delete in FK-safe order
                await supabase.from('music_songs').delete().neq('id', '00000000-0000-0000-0000-000000000000');
                await supabase.from('music_albums').delete().neq('id', '00000000-0000-0000-0000-000000000000');
                await supabase.from('music_artists').delete().neq('id', '00000000-0000-0000-0000-000000000000');
            }

            // 1) Artists
            const artistRows = artists.map(a => ({
                name: a.name,
                folder_path: a.folder_path || null,
                business_id: targetBusinessId
            }));
            console.log(`💾 Inserting ${artistRows.length} artists...`);
            if (artistRows.length > 0) {
                // First try upsert, if fails try insert ignore
                let artistUpsertError = null;
                try {
                    const { error } = await supabase
                        .from('music_artists')
                        .upsert(artistRows, { onConflict: 'name', ignoreDuplicates: false });
                    artistUpsertError = error;
                } catch (e) {
                    console.log('Upsert failed, trying insert...');
                }

                if (artistUpsertError) {
                    console.log('Trying individual inserts...');
                    for (const artist of artistRows) {
                        try {
                            const { error } = await supabase
                                .from('music_artists')
                                .insert(artist);
                            if (error && !error.message?.includes('duplicate key')) {
                                console.error('❌ Artist insert error:', error);
                            }
                        } catch (e) {
                            // Ignore duplicate key errors
                        }
                    }
                    console.log('✅ Artists processed');
                } else {
                    console.log('✅ Artists upserted successfully');
                }
            }

            const { data: allArtists, error: allArtistsError } = await supabase
                .from('music_artists')
                .select('id, name');
            if (allArtistsError) {
                console.error('Failed to fetch artists for mapping:', allArtistsError);
            }
            const artistMap = {};
            (allArtists || []).forEach(a => { artistMap[a.name] = a.id; });

            // 2) Albums
            // NOTE: album objects use 'album_artist' (not 'artist_name').
            // Compilation/Various-Artists albums may not have a real artist in the map —
            // add a placeholder so they still get saved.
            if (!artistMap['Various Artists']) {
                // Ensure 'Various Artists' exists in the DB so compilations can be saved
                try {
                    const { data: vaRow } = await supabase
                        .from('music_artists')
                        .upsert({ name: 'Various Artists', business_id: targetBusinessId }, { onConflict: 'name' })
                        .select('id, name')
                        .maybeSingle();
                    if (vaRow) artistMap['Various Artists'] = vaRow.id;
                } catch (_) { }
                // If upsert didn't return row, fetch it
                if (!artistMap['Various Artists']) {
                    const { data: vaFetch } = await supabase
                        .from('music_artists')
                        .select('id')
                        .eq('name', 'Various Artists')
                        .maybeSingle();
                    if (vaFetch?.id) artistMap['Various Artists'] = vaFetch.id;
                }
            }

            const albumRows = albums
                .map(a => {
                    // artist_name was set by post-processing (either the single track artist, or 'Various Artists' for compilations)
                    // Fall back to album_artist if artist_name isn't in map (e.g. ID3 discrepancy)
                    const artistKey = artistMap[a.artist_name]
                        ? a.artist_name
                        : (artistMap[a.album_artist] ? a.album_artist : 'Various Artists');
                    return {
                        name: a.name,
                        artist_id: artistMap[artistKey] || null,
                        folder_path: a.folder_path || null,
                        cover_url: a.cover_path || null,
                        release_year: a.release_year || null,
                        business_id: targetBusinessId
                    };
                })
                .filter(a => a.artist_id); // skip rows where we still couldn't resolve an artist

            console.log(`💾 Inserting ${albumRows.length} albums...`);
            if (albumRows.length > 0) {
                // Try upsert first, then individual inserts
                let albumUpsertError = null;
                try {
                    const { error } = await supabase
                        .from('music_albums')
                        .upsert(albumRows, { onConflict: 'folder_path', ignoreDuplicates: false });
                    albumUpsertError = error;
                } catch (e) {
                    console.log('Upsert failed, trying individual inserts...');
                }

                if (albumUpsertError) {
                    console.log('Trying individual album inserts (with UPDATE fallback)...');
                    for (const album of albumRows) {
                        try {
                            const { error } = await supabase
                                .from('music_albums')
                                .insert(album);
                            if (error) {
                                if (error.message?.includes('duplicate key') || error.code === '23505') {
                                    // Row exists — update cover_url, release_year, artist_id
                                    await supabase
                                        .from('music_albums')
                                        .update({
                                            cover_url: album.cover_url,
                                            release_year: album.release_year,
                                            artist_id: album.artist_id
                                        })
                                        .eq('folder_path', album.folder_path);
                                } else {
                                    console.error('❌ Album insert error:', error);
                                }
                            }
                        } catch (e) {
                            // Ignore unexpected errors
                        }
                    }
                    console.log('✅ Albums processed');
                } else {
                    console.log('✅ Albums upserted successfully');
                }
            }

            const { data: allAlbums, error: allAlbumsError } = await supabase
                .from('music_albums')
                .select('id, name, artist_id, folder_path');
            if (allAlbumsError) {
                console.error('Failed to fetch albums for mapping:', allAlbumsError);
            }

            // Map albums by folder_path for accurate song-to-album linking
            const albumByFolder = {};
            (allAlbums || []).forEach(a => {
                if (a.folder_path) {
                    albumByFolder[a.folder_path] = a.id;
                }
            });

            // 3) Songs (chunked)
            const CHUNK_SIZE = 200;
            let savedSongs = 0;
            console.log(`💾 Upserting ${songs.length} songs in chunks of ${CHUNK_SIZE}...`);

            for (let i = 0; i < songs.length; i += CHUNK_SIZE) {
                const chunk = songs.slice(i, i + CHUNK_SIZE);
                const rows = chunk
                    .filter(s => artistMap[s.artist_name])
                    .map(s => ({
                        title: s.title,
                        file_path: s.file_path,
                        file_name: s.file_name,
                        track_number: s.track_number,
                        duration_seconds: s.duration_seconds || 0,
                        artist_id: artistMap[s.artist_name],
                        album_id: s.folder_path ? (albumByFolder[s.folder_path] || null) : null,
                        business_id: targetBusinessId
                    }));

                if (rows.length === 0) continue;

                console.log(`💾 Inserting chunk ${Math.floor(i / CHUNK_SIZE) + 1} (${rows.length} songs)...`);
                // Try upsert first, then individual inserts
                let songUpsertError = null;
                try {
                    const { error } = await supabase
                        .from('music_songs')
                        .upsert(rows, { onConflict: 'file_path', ignoreDuplicates: false });
                    songUpsertError = error;
                } catch (e) {
                    console.log('Upsert failed for songs, trying individual inserts...');
                }

                if (songUpsertError) {
                    console.log('Trying individual song inserts (with UPDATE fallback for existing rows)...');
                    for (const song of rows) {
                        try {
                            const { error } = await supabase
                                .from('music_songs')
                                .insert(song);
                            if (error) {
                                if (error.message?.includes('duplicate key') || error.code === '23505') {
                                    // Row exists — update album_id and artist_id so orphaned songs get fixed
                                    await supabase
                                        .from('music_songs')
                                        .update({
                                            album_id: song.album_id,
                                            artist_id: song.artist_id,
                                            track_number: song.track_number,
                                            duration_seconds: song.duration_seconds
                                        })
                                        .eq('file_path', song.file_path);
                                } else {
                                    console.error('❌ Song insert error:', error);
                                }
                            }
                            savedSongs++;
                        } catch (e) {
                            // Ignore unexpected errors
                            savedSongs++;
                        }
                    }
                    console.log(`✅ Chunk processed: ${savedSongs}/${songs.length} songs`);
                } else {
                    savedSongs += rows.length;
                    console.log(`✅ Chunk saved: ${savedSongs}/${songs.length} songs`);
                }
            }

            saved = {
                artists: Object.keys(artistMap).length,
                albums: Object.keys(albumMap).length,
                songs: savedSongs
            };

            console.log('✅ Saved scan results:', saved);
        }

        res.json({
            success: true,
            message: `הסריקה הושלמה בהצלחה!`,
            stats: {
                artists: artists.length,
                albums: albums.length,
                songs: songs.length
            },
            saved,
            data: {
                artists,
                albums,
                songs
            }
        });

    } catch (err) {
        console.error('Music scan error:', err);
        res.status(500).json({
            success: false,
            message: `שגיאה בסריקה: ${err.message}`
        });
    }
});

// ------------------------------------------------------------------
// MUSIC LIBRARY (DB) ROUTES - bypass RLS by using backend service key
// ------------------------------------------------------------------
app.get("/music/library/artists", ensureSupabase, async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('music_artists')
            .select('*')
            .order('name');
        if (error) throw error;
        res.json({ success: true, artists: data || [] });
    } catch (err) {
        console.error('Error fetching artists (library):', err);
        res.status(500).json({ success: false, message: err.message, artists: [] });
    }
});

// Fetch artist images from Wikipedia for all artists missing one
app.post("/music/artists/fetch-images", ensureSupabase, async (req, res) => {
    try {
        const { data: artists, error } = await supabase
            .from('music_artists')
            .select('id, name, image_url')
            .is('image_url', null);
        if (error) throw error;
        if (!artists || artists.length === 0) {
            return res.json({ success: true, message: 'All artists already have images', updated: 0 });
        }

        let updated = 0;
        for (const artist of artists) {
            try {
                // Use Wikipedia REST API summary endpoint
                const searchName = encodeURIComponent(artist.name.replace(/ /g, '_'));
                const wikiRes = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${searchName}`);
                if (wikiRes.ok) {
                    const wikiData = await wikiRes.json();
                    const imageUrl = wikiData.thumbnail?.source || wikiData.originalimage?.source;
                    if (imageUrl) {
                        await supabase.from('music_artists').update({ image_url: imageUrl }).eq('id', artist.id);
                        console.log(`🎨 [ArtistImage] Updated ${artist.name}: ${imageUrl.substring(0, 80)}...`);
                        updated++;
                    }
                }
            } catch (fetchErr) {
                console.warn(`⚠️ [ArtistImage] Failed for ${artist.name}:`, fetchErr.message);
            }
        }

        res.json({ success: true, message: `Updated ${updated}/${artists.length} artist images`, updated });
    } catch (err) {
        console.error('Error fetching artist images:', err);
        res.status(500).json({ success: false, message: err.message });
    }
});

// Retroactively fix missing album covers by searching folder + parent dirs
app.post("/music/albums/fix-covers", ensureSupabase, async (req, res) => {
    try {
        const force = req.query.force === 'true';
        let query = supabase.from('music_albums').select('id, name, folder_path, cover_url');
        if (!force) {
            query = query.is('cover_url', null);
        }

        const { data: albums, error } = await query;
        if (error) throw error;
        if (!albums || albums.length === 0) {
            return res.json({ success: true, message: 'All albums already have covers', updated: 0 });
        }

        console.log(`🔍 [FixCovers] Checking ${albums.length} albums (Force: ${force})`);
        let updated = 0;

        for (const album of albums) {
            if (!album.folder_path) continue;
            let coverPath = null;
            const parent = path.dirname(album.folder_path);
            const grandparent = path.dirname(parent);
            const searchDirs = [album.folder_path, parent];
            if (grandparent !== parent) searchDirs.push(grandparent);

            coverPath = findBestCoverArt(searchDirs);

            if (coverPath) {
                await supabase.from('music_albums').update({ cover_url: coverPath }).eq('id', album.id);
                console.log(`🖼️ [FixCovers] ${album.name}: ${coverPath}`);
                updated++;
            }
        }

        res.json({ success: true, message: `Checked ${albums.length} albums`, updated });
    } catch (error) {
        console.error('❌ Error fixing covers:', error);
        res.status(500).json({ error: error.message });
    }
});

app.get("/music/library/albums", ensureSupabase, async (req, res) => {
    try {
        // Use a join or separate query to get song counts
        const { data: albums, error } = await supabase
            .from('music_albums')
            .select(`
                *,
                artist:music_artists(id, name, image_url),
                songs:music_songs(id)
            `)
            .order('name');

        if (error) throw error;

        // Map to include song_count
        const formatted = (albums || []).map(a => {
            const song_count = a.songs?.length || 0;
            delete a.songs;
            return { ...a, song_count };
        });

        res.json({ success: true, albums: formatted });
    } catch (err) {
        console.error('Error fetching albums (library):', err);
        res.status(500).json({ success: false, message: err.message, albums: [] });
    }
});

app.get("/music/library/albums/:albumId/songs", ensureSupabase, async (req, res) => {
    try {
        const { albumId } = req.params;

        // Helper: run a songs query — tries FK joins, falls back to plain select on error
        const querySongs = async (queryBuilder) => {
            const withJoins = queryBuilder.select(`*, album:music_albums(id, name, cover_url), artist:music_artists(id, name)`);
            const { data: jData, error: jErr } = await withJoins;
            if (!jErr) return jData || [];
            console.warn('⚠️ album songs FK join failed, using plain select:', jErr.message);
            const plain = queryBuilder.select('*');
            const { data: pData, error: pErr } = await plain;
            if (pErr) throw pErr;
            return pData || [];
        };

        // Primary: query by album_id (UUID FK — the fast path)
        const byId = await querySongs(
            supabase.from('music_songs').eq('album_id', albumId).order('track_number', { ascending: true })
        );

        if (byId.length > 0) {
            return res.json({ success: true, songs: byId });
        }

        // Fallback: album_id was null (scan race / upsert conflict) —
        // look up this album's folder_path and match songs by file_path prefix.
        const { data: albumRow, error: albumErr } = await supabase
            .from('music_albums')
            .select('id, name, cover_url, folder_path')
            .eq('id', albumId)
            .single();
        if (albumErr || !albumRow?.folder_path) {
            return res.json({ success: true, songs: [] });
        }

        const folderPath = albumRow.folder_path.replace(/\/+$/, ''); // strip trailing slashes
        const byPath = await querySongs(
            supabase.from('music_songs').like('file_path', `${folderPath}/%`).order('track_number', { ascending: true })
        );

        const songs = byPath;

        // Background self-repair: stamp correct album_id so next load hits the fast path
        if (songs.length > 0) {
            const ids = songs.map(s => s.id).filter(Boolean);
            supabase
                .from('music_songs')
                .update({ album_id: albumId })
                .in('id', ids)
                .then(({ error: repErr }) => {
                    if (repErr) console.warn('⚠️ Background album_id repair failed:', repErr.message);
                    else console.log(`🔧 Repaired album_id for ${ids.length} songs in album ${albumId}`);
                });
        }

        return res.json({ success: true, songs });
    } catch (err) {
        console.error('Error fetching album songs (library):', err);
        res.status(500).json({ success: false, message: err.message, songs: [] });
    }
});

// All songs — used for song counts, "All Songs" view, and searching
app.get("/music/library/songs", ensureSupabase, async (req, res) => {
    try {
        // Try with FK joins first; if Supabase can't resolve them (no FK constraint defined),
        // fall back to a plain SELECT so songs are returned regardless.
        let songs = null;
        const { data: withJoins, error: joinErr } = await supabase
            .from('music_songs')
            .select(`*, album:music_albums(id, name, cover_url), artist:music_artists(id, name)`)
            .order('title', { ascending: true });

        if (!joinErr) {
            songs = withJoins || [];
        } else {
            console.warn('⚠️ songs FK join failed, falling back to plain select:', joinErr.message);
            const { data: plain, error: plainErr } = await supabase
                .from('music_songs')
                .select('*')
                .order('title', { ascending: true });
            if (plainErr) throw plainErr;
            songs = plain || [];
        }

        res.json({ success: true, songs });
    } catch (err) {
        console.error('Error fetching all songs (library):', err);
        res.status(500).json({ success: false, message: err.message, songs: [] });
    }
});

// Songs by artist
app.get("/music/library/artists/:artistId/songs", ensureSupabase, async (req, res) => {
    try {
        const { artistId } = req.params;
        const { data, error } = await supabase
            .from('music_songs')
            .select(`
                *,
                album:music_albums(id, name, cover_url),
                artist:music_artists(id, name)
            `)
            .eq('artist_id', artistId)
            .order('track_number', { ascending: true });
        if (error) throw error;
        res.json({ success: true, songs: data || [] });
    } catch (err) {
        console.error('Error fetching artist songs (library):', err);
        res.status(500).json({ success: false, message: err.message, songs: [] });
    }
});

// Diagnostic stats — helps debug why songs aren't showing in albums
app.get("/music/debug/stats", ensureSupabase, async (req, res) => {
    try {
        const [
            { count: totalSongs },
            { count: nullAlbumSongs },
            { count: totalAlbums },
            { count: totalArtists },
            { data: sampleOrphans }
        ] = await Promise.all([
            supabase.from('music_songs').select('*', { count: 'exact', head: true }),
            supabase.from('music_songs').select('*', { count: 'exact', head: true }).is('album_id', null),
            supabase.from('music_albums').select('*', { count: 'exact', head: true }),
            supabase.from('music_artists').select('*', { count: 'exact', head: true }),
            supabase.from('music_songs').select('id, title, file_path, album_id').is('album_id', null).limit(5)
        ]);
        res.json({
            success: true,
            stats: {
                total_songs: totalSongs,
                songs_with_null_album_id: nullAlbumSongs,
                total_albums: totalAlbums,
                total_artists: totalArtists,
                sample_orphan_songs: sampleOrphans || []
            }
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Bulk repair: re-link songs that have album_id = null by matching file_path to album folder_path
app.post("/music/repair-album-links", ensureSupabase, async (req, res) => {
    try {
        // Fetch all albums with folder_path
        const { data: albums, error: albErr } = await supabase
            .from('music_albums')
            .select('id, folder_path')
            .not('folder_path', 'is', null);
        if (albErr) throw albErr;

        // Fetch all songs with null album_id
        const { data: orphans, error: songErr } = await supabase
            .from('music_songs')
            .select('id, file_path')
            .is('album_id', null);
        if (songErr) throw songErr;

        if (!orphans || orphans.length === 0) {
            return res.json({ success: true, repaired: 0, message: 'No orphaned songs found' });
        }

        // Sort albums longest-first so nested paths match before their parents
        const sortedAlbums = [...albums].sort(
            (a, b) => (b.folder_path?.length || 0) - (a.folder_path?.length || 0)
        );

        // Group orphans by their matching album
        const updates = new Map(); // albumId → [songId, ...]
        for (const song of orphans) {
            if (!song.file_path) continue;
            const match = sortedAlbums.find(a => {
                const folder = a.folder_path.replace(/\/+$/, '');
                return song.file_path.startsWith(folder + '/') || song.file_path.startsWith(folder + '\\');
            });
            if (match) {
                if (!updates.has(match.id)) updates.set(match.id, []);
                updates.get(match.id).push(song.id);
            }
        }

        // Apply updates in batches
        let repaired = 0;
        for (const [albumId, ids] of updates) {
            const { error: updErr } = await supabase
                .from('music_songs')
                .update({ album_id: albumId })
                .in('id', ids);
            if (updErr) console.warn(`⚠️ Repair batch for ${albumId} failed:`, updErr.message);
            else repaired += ids.length;
        }

        console.log(`🔧 repair-album-links: fixed ${repaired}/${orphans.length} orphaned songs`);
        res.json({ success: true, repaired, total_orphans: orphans.length });
    } catch (err) {
        console.error('Error repairing album links:', err);
        res.status(500).json({ success: false, message: err.message });
    }
});

app.get("/music/library/playlists", ensureSupabase, async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('music_playlists')
            .select('*')
            .order('created_at', { ascending: false });
        if (error) throw error;
        res.json({ success: true, playlists: data || [] });
    } catch (err) {
        console.error('Error fetching playlists (library):', err);
        res.status(500).json({ success: false, message: err.message, playlists: [] });
    }
});

app.get("/music/library/playlists/:playlistId/songs", ensureSupabase, async (req, res) => {
    try {
        const { playlistId } = req.params;
        const { data, error } = await supabase
            .from('music_playlist_songs')
            .select(`
                id,
                position,
                song:music_songs(
                    *,
                    album:music_albums(id, name, cover_url),
                    artist:music_artists(id, name)
                )
            `)
            .eq('playlist_id', playlistId)
            .order('position', { ascending: true });
        if (error) throw error;

        const songs = (data || []).map(r => ({
            ...(r.song || {}),
            playlist_entry_id: r.id,
            position: r.position
        }));

        res.json({ success: true, songs });
    } catch (err) {
        console.error('Error fetching playlist songs (library):', err);
        res.status(500).json({ success: false, message: err.message, songs: [] });
    }
});

// Ratings map for current employee (like/dislike)
app.post("/music/library/ratings", ensureSupabase, async (req, res) => {
    try {
        const { employeeId, songIds } = req.body || {};
        if (!employeeId) {
            return res.status(400).json({ success: false, message: 'Missing employeeId', ratings: [] });
        }

        let query = supabase
            .from('music_ratings')
            .select('song_id, rating, skip_count')
            .eq('employee_id', employeeId);

        if (Array.isArray(songIds) && songIds.length > 0) {
            query = query.in('song_id', songIds);
        }

        const { data, error } = await query;
        if (error) throw error;

        res.json({ success: true, ratings: data || [] });
    } catch (err) {
        console.error('Error fetching ratings map:', err);
        res.status(500).json({ success: false, message: err.message, ratings: [] });
    }
});

// Favorites (liked songs)
app.get("/music/library/favorites", ensureSupabase, async (req, res) => {
    try {
        const employeeId = req.query.employeeId;
        if (!employeeId) {
            return res.status(400).json({ success: false, message: 'Missing employeeId', songs: [] });
        }

        const { data, error } = await supabase
            .from('music_ratings')
            .select(`
                song:music_songs(
                    *,
                    album:music_albums(id, name, cover_url),
                    artist:music_artists(id, name)
                )
            `)
            .eq('employee_id', employeeId)
            .eq('rating', 5);

        if (error) throw error;

        const songs = (data || [])
            .map(r => r.song)
            .filter(Boolean)
            .map(s => ({ ...s, myRating: 5 }));

        res.json({ success: true, songs });
    } catch (err) {
        console.error('Error fetching favorites:', err);
        res.status(500).json({ success: false, message: err.message, songs: [] });
    }
});

// Smart playlist (auto) - excludes disliked songs for this employee
app.post("/music/smart-playlist", ensureSupabase, async (req, res) => {
    try {
        const {
            name = 'פלייליסט חכם',
            artistIds = null,
            maxSongs = 100,
            saveToDb = true,
            employeeId,
            businessId
        } = req.body || {};

        if (!employeeId) {
            return res.status(400).json({ success: false, message: 'Missing employeeId' });
        }

        // 1) Disliked song ids
        const { data: dislikedRows, error: dislikedError } = await supabase
            .from('music_ratings')
            .select('song_id')
            .eq('employee_id', employeeId)
            .eq('rating', 1);

        if (dislikedError) throw dislikedError;
        const dislikedIds = new Set((dislikedRows || []).map(r => r.song_id));

        // 1.5) Cooldown: Exclude songs played in the last 24 hours
        try {
            const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
            let cooldownQuery = supabase
                .from('music_playback_history')
                .select('song_id')
                .gte('played_at', oneDayAgo);

            if (businessId) {
                cooldownQuery = cooldownQuery.eq('business_id', businessId);
            } else {
                cooldownQuery = cooldownQuery.eq('employee_id', employeeId);
            }

            const { data: cooldownRows, error: cooldownError } = await cooldownQuery;

            if (cooldownError) {
                console.error('Error fetching cooldown songs:', cooldownError);
            } else {
                const cooldownCount = cooldownRows?.length || 0;
                console.log(`🕒 Cooldown active: Excluding ${cooldownCount} songs played in the last 24h`);
                (cooldownRows || []).forEach(r => dislikedIds.add(r.song_id));
            }
        } catch (e) {
            console.error('Cooldown check failed:', e);
        }

        // 2) Songs query
        let songsQuery = supabase
            .from('music_songs')
            .select(`
                *,
                album:music_albums(id, name, cover_url),
                artist:music_artists(id, name)
            `);

        if (Array.isArray(artistIds) && artistIds.length > 0) {
            songsQuery = songsQuery.in('artist_id', artistIds);
        }

        const { data: songsRaw, error: songsError } = await songsQuery;
        if (songsError) throw songsError;

        let songs = (songsRaw || []).filter(s => !dislikedIds.has(s.id));

        // shuffle
        songs = songs.sort(() => Math.random() - 0.5).slice(0, maxSongs);

        if (songs.length === 0) {
            return res.json({ success: false, message: 'אין שירים זמינים (אולי סומנו כלא אהבתי)' });
        }

        if (!saveToDb) {
            return res.json({ success: true, playlist: { name, songs }, message: `נוצר פלייליסט עם ${songs.length} שירים` });
        }

        // 3) Create playlist
        const { data: playlist, error: playlistError } = await supabase
            .from('music_playlists')
            .insert({
                name,
                is_auto_generated: true,
                filter_artists: artistIds,
                business_id: businessId || null,
                created_by: employeeId
            })
            .select()
            .single();

        if (playlistError) throw playlistError;

        const playlistSongs = songs.map((song, idx) => ({
            playlist_id: playlist.id,
            song_id: song.id,
            position: idx
        }));

        const { error: addSongsError } = await supabase
            .from('music_playlist_songs')
            .insert(playlistSongs);
        if (addSongsError) throw addSongsError;

        res.json({
            success: true,
            playlist: { ...playlist, songs },
            message: `נוצר פלייליסט עם ${songs.length} שירים`
        });
    } catch (err) {
        console.error('Error creating smart playlist:', err);
        res.status(500).json({ success: false, message: err.message });
    }
});

// Like / Dislike (rating)
app.post("/music/rate", ensureSupabase, async (req, res) => {
    try {
        const { songId, employeeId, rating, businessId } = req.body || {};
        console.log('🎵 /music/rate called:', { songId, employeeId, rating, businessId });

        if (!songId || !employeeId) {
            return res.status(400).json({ success: false, message: 'Missing songId or employeeId' });
        }
        if (![0, 1, 5].includes(rating)) {
            return res.status(400).json({ success: false, message: 'Invalid rating (must be 0, 1 or 5)' });
        }

        // If rating is 0, delete the record
        if (rating === 0) {
            console.log('🗑️ Removing rating for song:', songId);
            const { error: deleteError } = await supabase
                .from('music_ratings')
                .delete()
                .eq('song_id', songId)
                .eq('employee_id', employeeId);

            if (deleteError) throw deleteError;
            console.log('✅ Rating removed successfully');
            return res.json({ success: true });
        }

        // Try upsert, if fails because of missing constraint, try manual flow
        try {
            const { error } = await supabase
                .from('music_ratings')
                .upsert({
                    song_id: songId,
                    employee_id: employeeId,
                    rating,
                    business_id: businessId || null,
                    updated_at: new Date().toISOString()
                }, { onConflict: 'song_id,employee_id', ignoreDuplicates: false });

            if (!error) {
                console.log('✅ Rating saved via upsert');
                return res.json({ success: true });
            }

            if (error.code !== '42P10') { // 42P10 is missing unique constraint
                throw error;
            }

            console.log('⚠️ Missing unique constraint for upsert, trying manual update/insert...');
        } catch (e) {
            console.log('⚠️ Upsert failed, falling back to manual update/insert...');
        }

        // Fallback: Manual check then update or insert
        const { data: existing } = await supabase
            .from('music_ratings')
            .select('id')
            .eq('song_id', songId)
            .eq('employee_id', employeeId)
            .maybeSingle();

        if (existing) {
            const { error: updateError } = await supabase
                .from('music_ratings')
                .update({
                    rating,
                    updated_at: new Date().toISOString()
                })
                .eq('id', existing.id);

            if (updateError) throw updateError;
            console.log('✅ Rating updated manually');
        } else {
            const { error: insertError } = await supabase
                .from('music_ratings')
                .insert({
                    song_id: songId,
                    employee_id: employeeId,
                    rating,
                    business_id: businessId || null
                });

            if (insertError) throw insertError;
            console.log('✅ Rating inserted manually');
        }

        res.json({ success: true });
    } catch (err) {
        console.error('Error rating song:', err);
        res.status(500).json({ success: false, message: err.message });
    }
});

// Get album cover image
// app.get("/music/cover", (req, res) => {
//     try {
//         const filePath = decodeURIComponent(req.query.path || '');
//         const id = req.query.id;

//         // 1. Try serving from PROVIDED PATH first
//         if (filePath && !filePath.includes('..') && fs.existsSync(filePath)) {
//             const ext = path.extname(filePath).toLowerCase();
//             const contentType = ext === '.png' ? 'image/png' : 'image/jpeg';
//             res.setHeader('Content-Type', contentType);
//             return fs.createReadStream(filePath).pipe(res);
//         }

//         // 2. FALLBACK: Check internal cache if provided path is missing (external drive disconnected)
//         if (filePath) {
//             const fileName = path.basename(filePath);
//             const cachePath = path.join(MUSIC_CACHE_DIR, fileName);
//             if (fs.existsSync(cachePath)) {
//                 console.log(`🎯 [Cover] Serving from internal cache: ${fileName}`);
//                 const ext = path.extname(cachePath).toLowerCase();
//                 const contentType = ext === '.png' ? 'image/png' : 'image/jpeg';
//                 res.setHeader('Content-Type', contentType);
//                 return fs.createReadStream(cachePath).pipe(res);
//             }
//         }

//         // 3. SECOND FALLBACK: If we have an ID, try to get it from Supabase
//         // (This handles cases where the path might have changed or was never provided)
//         return res.status(404).send('Not found');

//     } catch (err) {
//         console.error('Cover fetch error:', err);
//         res.status(500).json({ error: err.message });
//     }
// });

// List available volumes/drives
app.get("/music/volumes", (req, res) => {
    try {
        const volumesPath = '/Volumes';
        const volumes = [];

        if (fs.existsSync(volumesPath)) {
            const entries = fs.readdirSync(volumesPath, { withFileTypes: true });

            for (const entry of entries) {
                if (entry.isDirectory() || entry.isSymbolicLink()) {
                    const fullPath = path.join(volumesPath, entry.name);
                    volumes.push({
                        name: entry.name,
                        path: fullPath
                    });
                }
            }
        }


        // Also add common paths
        const homePath = process.env.HOME || '/Users';
        const musicPath = path.join(homePath, 'Music');
        const ssdPath = '/mnt/music_ssd';
        const rantunesPath = '/Volumes/RANTUNES';
        if (fs.existsSync(rantunesPath)) {
            volumes.push({
                name: 'דיסק RANTUNES',
                path: rantunesPath
            });
        }

        if (fs.existsSync(musicPath)) {
            volumes.push({
                name: 'מוזיקה מקומית',
                path: musicPath
            });
        }

        if (fs.existsSync(ssdPath)) {
            volumes.push({
                name: 'SSD חיצוני',
                path: ssdPath
            });
        }

        res.json({ volumes });
    } catch (err) {
        console.error('Error listing volumes:', err);
        res.json({ volumes: [] });
    }
});

// Import DriveSync using dynamic import since it's an ES module (assuming package.json type="module", otherwise require)
// import DriveSync from './src/lib/driveSync.js';

// ------------------------------------------------------------------
// === E2E TEST AUTOMATION ===
// ------------------------------------------------------------------
let e2eProcess = null;

app.post("/api/run-e2e", (req, res) => {
    if (e2eProcess) {
        return res.status(409).json({ error: "E2E Test already running" });
    }

    const scriptPath = path.join(process.cwd(), 'tests', 'e2e-live.test.cjs');

    console.log('🚀 Triggering E2E Test...');

    // Safety timeout: if it doesn't finish in 3 minutes, kill it
    const timeout = setTimeout(() => {
        if (e2eProcess) {
            console.log('⚠️ E2E Test timed out. Killing process.');
            e2eProcess.kill();
            e2eProcess = null;
        }
    }, 180000);

    try {
        e2eProcess = exec(`node "${scriptPath}"`, {
            cwd: process.cwd(),
            env: { ...process.env, BASE_URL: `http://localhost:${PORT}` }
        }, (error, stdout, stderr) => {
            clearTimeout(timeout);
            e2eProcess = null;
            if (error) {
                console.error(`❌ E2E process finished with error: ${error.message}`);
            } else {
                console.log('🏁 E2E Test finished successfully.');
            }
        });

        res.json({ message: "E2E Test started" });
    } catch (err) {
        clearTimeout(timeout);
        e2eProcess = null;
        res.status(500).json({ error: err.message });
    }
});

app.post("/api/e2e/reset", (req, res) => {
    if (e2eProcess) {
        e2eProcess.kill();
        e2eProcess = null;
        return res.json({ message: "E2E process killed and status reset" });
    }
    res.json({ message: "No E2E process was running" });
});

app.get("/api/e2e/status", (req, res) => {
    res.json({ running: !!e2eProcess });
});

// ------------------------------------------------------------------
// === EXTERNAL DRIVE SYNC (ATOMIC) ===
// ------------------------------------------------------------------
app.post("/api/music/sync-external", async (req, res) => {
    const { tracks } = req.body;
    if (!tracks || !Array.isArray(tracks)) {
        return res.status(400).json({ error: "Invalid tracks data" });
    }

    console.log(`💾 [External Sync] Processing ${tracks.length} tracks...`);

    try {
        const results = { added: 0, skipped: 0, errors: 0 };

        // Process in chunks to avoid massive transactions
        const CHUNK_SIZE = 50;
        for (let i = 0; i < tracks.length; i += CHUNK_SIZE) {
            const chunk = tracks.slice(i, i + CHUNK_SIZE);

            for (const track of chunk) {
                try {
                    // 1. Ensure Artist
                    let { data: artist, error: artistError } = await supabase
                        .from('music_artists')
                        .select('id')
                        .eq('name', track.artist)
                        .single();

                    if (!artist) {
                        const { data: newArtist, error: createError } = await supabase
                            .from('music_artists')
                            .insert([{ name: track.artist }])
                            .select()
                            .single();
                        if (createError) throw createError;
                        artist = newArtist;
                    }

                    // 2. Ensure Album
                    let { data: album, error: albumError } = await supabase
                        .from('music_albums')
                        .select('id')
                        .eq('title', track.album)
                        .eq('artist_id', artist.id)
                        .single();

                    if (!album) {
                        const { data: newAlbum, error: createAlbumError } = await supabase
                            .from('music_albums')
                            .insert([{
                                title: track.album,
                                artist_id: artist.id,
                                cover_image_url: track.coverPath || null
                            }])
                            .select()
                            .single();
                        if (createAlbumError) throw createAlbumError;
                        album = newAlbum;
                    }

                    // 3. Insert Song (Upsert based on file_path)
                    const { error: songError } = await supabase
                        .from('music_songs')
                        .upsert({
                            title: track.title,
                            artist_id: artist.id,
                            album_id: album.id,
                            duration: Math.round(track.duration),
                            file_path: track.filePath,
                            genre: track.genre,
                            storage_type: 'local'
                        }, { onConflict: 'file_path' });

                    if (songError) throw songError;
                    results.added++;

                } catch (err) {
                    console.error(`❌ Failed to sync track ${track.filePath}:`, err.message);
                    results.errors++;
                }
            }
        }

        console.log(`✅ [External Sync] Complete. Added: ${results.added}, Errors: ${results.errors}`);
        res.json({ success: true, results });

    } catch (err) {
        console.error('External sync fatal error:', err);
        res.status(500).json({ error: err.message });
    }
});

// ------------------------------------------------------------------
// === YOUTUBE INGESTION PIPELINE (BACKEND) ===
// ------------------------------------------------------------------

// Helper: Get yt-dlp path
const getYtDlpPath = () => {
    // Check environment variable first
    if (process.env.YT_DLP_PATH) return process.env.YT_DLP_PATH;

    // Check specific paths relative to CWD
    const possiblePaths = [
        path.join(process.cwd(), 'binaries', process.platform === 'win32' ? 'win' : 'linux', 'yt-dlp'),
        path.join(process.cwd(), 'resources', 'binaries', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp'),
        // Add more if needed
    ];

    for (const p of possiblePaths) {
        if (fs.existsSync(p)) return p;
    }

    // Default to global
    return 'yt-dlp';
};

// Helper: Check Disk Space
const checkDiskSpace = (mountPoint) => {
    return new Promise((resolve, reject) => {
        exec(`df -k "${mountPoint}" | tail -1 | awk '{print $4}'`, (err, stdout) => {
            if (err) resolve(10000000); // Fail open if command fails (assume enough space)? Or fail safe?
            const availableKB = parseInt(stdout.trim(), 10);
            resolve(availableKB * 1024); // Return bytes
        });
    });
};

// 1. Get Metadata
app.post("/music/ingest/metadata", async (req, res) => {
    const { url } = req.body;
    if (!url) return res.status(400).json({ error: "URL required" });
    if (!isSafeMediaUrl(url)) return res.status(400).json({ error: "Invalid URL" });

    // Trust check: Admin or Trusted Network only
    if (!req.isTrusted) {
        return res.status(403).json({ error: "Access Denied: Trusted Network Required" });
    }

    const ytDlp = getYtDlpPath();
    execFile(ytDlp, ['--dump-json', '--flat-playlist', '--no-warnings', '--', url], (error, stdout, stderr) => {
        if (error) {
            console.error('yt-dlp metadata error:', stderr);
            return res.status(500).json({ error: stderr || error.message });
        }
        try {
            const data = JSON.parse(stdout);
            res.json({
                title: data.title,
                uploader: data.uploader,
                duration: data.duration,
                thumbnail: data.thumbnail,
                id: data.id
            });
        } catch (e) {
            res.status(500).json({ error: 'Failed to parse metadata' });
        }
    });
});

// 2. Download
app.post("/music/ingest/download", async (req, res) => {
    const { url, artist, album, title } = req.body;
    if (!url || !artist || !title) return res.status(400).json({ error: "Missing required fields" });
    if (!isSafeMediaUrl(url)) return res.status(400).json({ error: "Invalid URL" });

    // Trust check
    if (!req.isTrusted) {
        return res.status(403).json({ error: "Access Denied: Trusted Network Required" });
    }

    const start = Date.now();
    console.log(`📥 [Ingest] Starting download for "${title}" by ${artist}...`);

    // 1. Validate Disk Space (Must have > 1GB free for safe conversion)
    const MIN_FREE_BYTES = 1024 * 1024 * 1024; // 1GB (Architecture Recommendation)
    const MOUNT_POINT = process.platform === 'darwin' ? '/Volumes/RANTUNES' : '/mnt/music_ssd';

    // Quick check if mount point exists (skip if dev/mac)
    if (process.platform === 'linux' && fs.existsSync(MOUNT_POINT)) {
        const freeBytes = await checkDiskSpace(MOUNT_POINT);
        if (freeBytes < MIN_FREE_BYTES) {
            console.error(`❌ [Ingest] Disk Pressure! Free: ${(freeBytes / 1024 / 1024).toFixed(2)}MB < 1024MB`);
            return res.status(507).json({ error: "Insufficient Disk Space (<1GB Safe Guard)" });
        }
    }

    // 2. Prepare Path
    const safeArtist = artist.replace(/[^\w\s\u0590-\u05FF-]/g, '').trim() || 'Unknown Artist';
    const safeAlbum = album ? album.replace(/[^\w\s\u0590-\u05FF-]/g, '').trim() : 'Unknown Album';
    const safeTitle = title.replace(/[^\w\s\u0590-\u05FF-]/g, '').trim() || 'Unknown Title';

    // Development path fallback if ssd missing
    const basePath = (fs.existsSync(MOUNT_POINT)) ? MOUNT_POINT : path.join(process.env.HOME || '/tmp', 'Music');

    const outputPath = path.join(basePath, `${safeArtist} - ${safeAlbum}`, `${safeTitle}.%(ext)s`);
    const finalDir = path.dirname(outputPath);

    if (!fs.existsSync(finalDir)) {
        fs.mkdirSync(finalDir, { recursive: true });
    }

    // 3. Download
    const ytDlp = getYtDlpPath();
    const args = ['-x', '--audio-format', 'mp3', '--audio-quality', '0', '--add-metadata', '--embed-thumbnail', '-o', outputPath, '--', url];

    execFile(ytDlp, args, (error, stdout, stderr) => {
        if (error) {
            console.error('yt-dlp download error:', stderr);
            return res.status(500).json({ error: stderr || error.message });
        }

        const duration = ((Date.now() - start) / 1000).toFixed(1);
        console.log(`✅ [Ingest] Download Complete in ${duration}s: ${outputPath}`);

        res.json({ success: true, path: outputPath.replace('%(ext)s', 'mp3') });
    });
});

// ------------------------------------------------------------------
// === KDS PROXY ENDPOINTS ===
// These exist because iPads on LAN cannot always reach Supabase directly
// (port 54321 may only be bound to 127.0.0.1). The backend CAN reach
// Supabase via internal Docker network, so we proxy through here.
// ------------------------------------------------------------------

/**
 * GET /api/kds/ping
 * Debug endpoint — logs which device connected and from where.
 */
app.get('/api/kds/ping', (req, res) => {
    const ip = (req.ip || '').replace('::ffff:', '');
    const ua = req.headers['user-agent'] || 'unknown';
    const ts = new Date().toISOString();
    console.log(`📱 [KDS-PING] ${ts} | IP: ${ip} | UA: ${ua.slice(0, 60)}`);
    res.json({ ok: true, ip, time: ts, supabaseMode: supabase === localSupabase ? 'local' : 'remote' });
});

/**
 * GET /api/kds/orders?business_id=XXX&date=ISO
 * Proxies get_kds_orders RPC through the backend so LAN devices
 * don't need direct access to port 54321.
 */
app.get('/api/kds/orders', async (req, res) => {
    const ip = (req.ip || '').replace('::ffff:', '');
    const { business_id, date } = req.query;
    const ts = new Date().toISOString();

    console.log(`📋 [KDS-ORDERS] ${ts} | IP: ${ip} | business_id=${business_id} | date=${date} | db=${supabase === localSupabase ? 'LOCAL' : 'REMOTE'}`);

    if (!business_id) {
        console.warn(`⚠️ [KDS-ORDERS] Missing business_id from ${ip}`);
        return res.status(400).json({ error: 'missing business_id' });
    }

    if (!supabase) {
        console.error(`❌ [KDS-ORDERS] Supabase not initialized`);
        return res.status(503).json({ error: 'database not available' });
    }

    try {
        const p_date = date || new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
        const { data, error } = await supabase.rpc('get_kds_orders', {
            p_date,
            p_business_id: business_id
        });

        if (error) {
            console.error(`❌ [KDS-ORDERS] RPC error for ${ip}:`, error.message);
            return res.status(500).json({ error: error.message });
        }

        console.log(`✅ [KDS-ORDERS] Returned ${data?.length ?? 0} orders to ${ip}`);
        res.json(data || []);
    } catch (err) {
        console.error(`❌ [KDS-ORDERS] Unexpected error for ${ip}:`, err.message);
        res.status(500).json({ error: err.message });
    }
});

// ------------------------------------------------------------------
const PORT = process.env.PORT || 8081;
// 0.0.0.0 keeps LAN devices working; set BACKEND_HOST=127.0.0.1 (or the Tailscale IP) when only
// local proxies / the tailnet should reach the API.
const BACKEND_HOST = process.env.BACKEND_HOST || '0.0.0.0';
// Express 5 hands listen errors to this callback instead of throwing, which would leave a process
// that serves nothing; exit so the supervisor (pm2/systemd) notices.
app.listen(PORT, BACKEND_HOST, (err) => {
    if (err) {
        console.error(`❌ Could not listen on ${BACKEND_HOST}:${PORT}:`, err.message);
        process.exit(1);
    }
    console.log(`Server running on ${BACKEND_HOST}:${PORT}`);
});

// Helper static server on port 8082 for serving images to old Capacitor client builds directly
const staticApp = express();
staticApp.use(cors());
staticApp.use('/cafe-images', express.static(path.join(process.cwd(), 'public/cafe-images')));
staticApp.use('/images', express.static(path.join(process.cwd(), 'public/images')));
const staticServer = staticApp.listen(8082, '0.0.0.0', (err) => {
    if (err) return console.error('❌ Static helper server failed on port 8082:', err.message);
    console.log('✅ Static helper server listening on port 8082');
});

// ------------------------------------------------------------------
// === 8. AI ONBOARDING: LIVE GENERATION (COMFYUI BRIDGE) ===
// ------------------------------------------------------------------
import WebSocket from 'ws';

const COMFYUI_URL = 'http://127.0.0.1:8188';
const ONBOARDING_OUTPUT_DIR = path.resolve(__dirname, 'public/assets/generated');

if (!fs.existsSync(ONBOARDING_OUTPUT_DIR)) {
    fs.mkdirSync(ONBOARDING_OUTPUT_DIR, { recursive: true });
}

// Active generation jobs to allow cancellation
let activeJobs = new Map();
// Temporarily store items for generation to avoid URL length limits
let pendingGenerationData = new Map();

app.post('/api/onboarding/prepare-generate', (req, res) => {
    const { businessId, items } = req.body;
    if (!businessId || !items) {
        return res.status(400).json({ error: 'Missing businessId or items' });
    }
    const jobId = randomUUID();
    pendingGenerationData.set(jobId, { businessId, items, createdAt: Date.now() });

    // Auto-cleanup stale data after 10 minutes
    setTimeout(() => {
        pendingGenerationData.delete(jobId);
    }, 10 * 60 * 1000);

    res.json({ jobId });
});

app.get('/api/onboarding/generate', async (req, res) => {
    const { jobId } = req.query;
    if (!jobId) {
        return res.status(400).json({ error: 'Missing jobId' });
    }

    const jobData = pendingGenerationData.get(jobId);
    if (!jobData) {
        return res.status(404).json({ error: 'Generation data not found or expired' });
    }

    const { businessId, items } = jobData;
    // Remove from map now that we have the data
    pendingGenerationData.delete(jobId);

    // Set up SSE
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const clientId = randomUUID();
    activeJobs.set(businessId, { clientId, cancelled: false });

    const sendEvent = (data) => {
        res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    try {
        console.log(`🚀 Starting Live Generation for Business: ${businessId}`);
        sendEvent({ type: 'start', total: items.length });

        for (let i = 0; i < items.length; i++) {
            const item = items[i];

            // Check for cancellation
            const job = activeJobs.get(businessId);
            if (!job || job.cancelled) {
                console.log(`🛑 Generation cancelled for ${businessId}`);
                sendEvent({ type: 'cancelled', message: 'User stopped generation' });
                break;
            }

            console.log(`🎨 [${i + 1}/${items.length}] Generating: ${item.name}`);
            sendEvent({ type: 'progress', index: i, item: item.name, status: 'generating' });

            const seed = Math.floor(Math.random() * 1000000000);

            // COMFYUI WORKFLOW (SIMPLIFIED & LOW RES)
            const workflow = {
                "3": {
                    "inputs": {
                        "seed": seed,
                        "steps": 20, // Faster steps
                        "cfg": 7,
                        "sampler_name": "dpmpp_2m",
                        "scheduler": "karras",
                        "denoise": 1,
                        "model": ["4", 0],
                        "positive": ["6", 0],
                        "negative": ["7", 0],
                        "latent_image": ["5", 0]
                    },
                    "class_type": "KSampler"
                },
                "4": {
                    "inputs": { "ckpt_name": "dreamshaper_8.safetensors" },
                    "class_type": "CheckpointLoaderSimple"
                },
                "5": {
                    "inputs": {
                        "width": 512, // LOW RES FOR SPEED
                        "height": 512,
                        "batch_size": 1
                    },
                    "class_type": "EmptyLatentImage"
                },
                "6": {
                    "inputs": {
                        "text": item.prompt,
                        "clip": ["4", 1]
                    },
                    "class_type": "CLIPTextEncode"
                },
                "7": {
                    "inputs": {
                        "text": item.negativePrompt || "text, watermark, logo, blurry, low quality, distorted, bad hands, mutated, people, hands",
                        "clip": ["4", 1]
                    },
                    "class_type": "CLIPTextEncode"
                },
                "8": {
                    "inputs": {
                        "samples": ["3", 0],
                        "vae": ["4", 2]
                    },
                    "class_type": "VAEDecode"
                },
                "9": {
                    "inputs": {
                        "filename_prefix": `onboarding_${businessId}_${item.id}`,
                        "images": ["8", 0]
                    },
                    "class_type": "SaveImage"
                }
            };

            // Queue Prompt
            const promptResp = await fetch(`${COMFYUI_URL}/prompt`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ prompt: workflow, client_id: clientId })
            });

            if (!promptResp.ok) throw new Error('Failed to queue prompt');
            const { prompt_id } = await promptResp.json();

            // Wait for completion via WebSocket or History Polling
            // For SSE simplicity, we'll use polling history for this MVP
            let finished = false;
            while (!finished && !activeJobs.get(businessId).cancelled) {
                const histResp = await fetch(`${COMFYUI_URL}/history/${prompt_id}`);
                const history = await histResp.json();

                if (history[prompt_id]) {
                    const outputs = history[prompt_id].outputs;
                    if (outputs && outputs["9"]) {
                        const filename = outputs["9"].images[0].filename;

                        // Download and save locally
                        const viewUrl = `${COMFYUI_URL}/view?filename=${encodeURIComponent(filename)}&subfolder=&type=output`;
                        const imgBuffer = await fetch(viewUrl).then(r => r.arrayBuffer());

                        const businessDir = path.join(ONBOARDING_OUTPUT_DIR, String(businessId));
                        if (!fs.existsSync(businessDir)) fs.mkdirSync(businessDir, { recursive: true });

                        const localFilename = `item_${item.id}_${Date.now()}.png`;
                        const localPath = path.join(businessDir, localFilename);
                        fs.writeFileSync(localPath, Buffer.from(imgBuffer));

                        const publicUrl = `/assets/generated/${businessId}/${localFilename}`;
                        sendEvent({ type: 'success', index: i, id: item.id, url: publicUrl });
                        finished = true;
                    }
                }
                if (!finished) await new Promise(r => setTimeout(r, 1000));
            }
        }

        sendEvent({ type: 'complete' });
        console.log(`✅ Generation completed for ${businessId}`);
    } catch (err) {
        console.error('Generation Error:', err.message);
        sendEvent({ type: 'error', message: err.message });
    } finally {
        activeJobs.delete(businessId);
        res.end();
    }
});

app.post('/api/onboarding/cancel', (req, res) => {
    const { businessId } = req.body;
    if (activeJobs.has(businessId)) {
        activeJobs.get(businessId).cancelled = true;
        res.json({ success: true, message: 'Cancellation signal sent' });
    } else {
        res.status(404).json({ error: 'No active generation for this business' });
    }
});

// ---------------------------------------------------------
// 🆕 MENU ONBOARDING: IMPORT TO SUPABASE
// ---------------------------------------------------------
app.post('/api/onboarding/import', async (req, res) => {
    const { businessId, items } = req.body;

    if (!businessId || !items || !Array.isArray(items)) {
        return res.status(400).json({ error: 'Missing businessId or items' });
    }

    console.log(`🚀 Finalizing Import for Business: ${businessId} (${items.length} items)`);

    try {
        for (const item of items) {
            // A. Insert Menu Item
            const { data: menuData, error: menuError } = await supabase
                .from('menu_items')
                .insert([{
                    business_id: businessId,
                    name: item.name,
                    price: item.price,
                    category: item.category,
                    description: item.description,
                    image_url: item.imageUrl,
                    production_area: item.productionArea || 'Kitchen',
                    is_in_stock: true
                }])
                .select()
                .single();

            if (menuError) throw menuError;

            // B. Insert Modifiers
            if (item.modifiers && item.modifiers.length > 0) {
                for (const group of item.modifiers) {
                    const { data: groupData, error: groupError } = await supabase
                        .from('optiongroups')
                        .insert([{
                            business_id: businessId,
                            name: group.name,
                            is_required: group.requirement === 'M',
                            is_multiple_select: group.maxSelection > 1,
                            menu_item_id: menuData.id
                        }])
                        .select()
                        .single();

                    if (groupError) throw groupError;

                    const valuesToInsert = group.items.map(v => ({
                        business_id: businessId,
                        group_id: groupData.id,
                        value_name: v.name,
                        price_adjustment: v.price,
                        is_default: !!v.isDefault
                    }));

                    const { error: valError } = await supabase
                        .from('optionvalues')
                        .insert(valuesToInsert);

                    if (valError) throw valError;
                }
            }
        }

        res.json({ success: true, message: 'Menu imported successfully' });

    } catch (error) {
        console.error('Import failed:', error);
        res.status(500).json({ error: 'Failed to import menu data', details: error.message });
    }
});

// ---------------------------------------------------------
// 🆕 SINGLE ITEM REGENERATION (Per-Item)
// ---------------------------------------------------------
app.post('/api/onboarding/generate-single', async (req, res) => {
    const { businessId, itemId, prompt, negativePrompt, originalImageUrl } = req.body;
    if (!businessId || !itemId || !prompt) {
        return res.status(400).json({ error: 'Missing businessId, itemId, or prompt' });
    }

    const defaultNegative = "text, watermark, logo, blurry, low quality, distorted, bad hands, mutated, people, hands";
    const finalNegative = negativePrompt || defaultNegative;

    console.log(`🎨 Single Regeneration for Item: ${itemId} (Business: ${businessId})`);

    try {
        const seed = Math.floor(Math.random() * 1000000000);
        const clientId = randomUUID();

        // Build ComfyUI Workflow - Support both txt2img and img2img
        let workflow;

        if (originalImageUrl) {
            // 🆕 IMAGE-TO-IMAGE WORKFLOW (with seed image)
            console.log(`🖼️  Using img2img with seed: ${originalImageUrl}`);

            // ComfyUI requires images to be in its input directory
            // Copy seed image from our public folder to ComfyUI's input folder
            const seedFilename = originalImageUrl.split('/').pop();
            const seedLocalPath = path.join(__dirname, 'public', originalImageUrl.replace(/^\//, ''));
            const comfyInputPath = '/Users/user/AI/ComfyUI/input';
            const comfyInputFile = path.join(comfyInputPath, seedFilename);

            if (fs.existsSync(seedLocalPath)) {
                fs.copyFileSync(seedLocalPath, comfyInputFile);
                console.log(`✅ Copied seed image to ComfyUI input: ${seedFilename}`);
            } else {
                console.warn(`⚠️  Seed image not found at ${seedLocalPath}, falling back to txt2img`);
                // Fall through to txt2img workflow below
            }

            workflow = {
                "3": {
                    "inputs": {
                        "seed": seed,
                        "steps": 25,
                        "cfg": 7.5,
                        "sampler_name": "dpmpp_2m",
                        "scheduler": "karras",
                        "denoise": 0.75, // 75% denoise for img2img - preserves structure
                        "model": ["4", 0],
                        "positive": ["6", 0],
                        "negative": ["7", 0],
                        "latent_image": ["10", 0] // From VAE Encode
                    },
                    "class_type": "KSampler"
                },
                "4": {
                    "inputs": { "ckpt_name": "dreamshaper_8.safetensors" },
                    "class_type": "CheckpointLoaderSimple"
                },
                "6": {
                    "inputs": { "text": prompt, "clip": ["4", 1] },
                    "class_type": "CLIPTextEncode"
                },
                "7": {
                    "inputs": {
                        "text": finalNegative,
                        "clip": ["4", 1]
                    },
                    "class_type": "CLIPTextEncode"
                },
                "8": {
                    "inputs": { "samples": ["3", 0], "vae": ["4", 2] },
                    "class_type": "VAEDecode"
                },
                "9": {
                    "inputs": { "filename_prefix": `single_${businessId}_${itemId}`, "images": ["8", 0] },
                    "class_type": "SaveImage"
                },
                "10": {
                    "inputs": { "pixels": ["11", 0], "vae": ["4", 2] },
                    "class_type": "VAEEncode"
                },
                "11": {
                    "inputs": {
                        "image": seedFilename,
                        "upload": "image"
                    },
                    "class_type": "LoadImage"
                }
            };
        } else {
            // TEXT-TO-IMAGE WORKFLOW (original)
            console.log(`📝 Using txt2img (no seed image)`);

            workflow = {
                "3": {
                    "inputs": {
                        "seed": seed,
                        "steps": 20,
                        "cfg": 7,
                        "sampler_name": "dpmpp_2m",
                        "scheduler": "karras",
                        "denoise": 1,
                        "model": ["4", 0],
                        "positive": ["6", 0],
                        "negative": ["7", 0],
                        "latent_image": ["5", 0]
                    },
                    "class_type": "KSampler"
                },
                "4": {
                    "inputs": { "ckpt_name": "dreamshaper_8.safetensors" },
                    "class_type": "CheckpointLoaderSimple"
                },
                "5": {
                    "inputs": { "width": 512, "height": 512, "batch_size": 1 },
                    "class_type": "EmptyLatentImage"
                },
                "6": {
                    "inputs": { "text": prompt, "clip": ["4", 1] },
                    "class_type": "CLIPTextEncode"
                },
                "7": {
                    "inputs": {
                        "text": finalNegative,
                        "clip": ["4", 1]
                    },
                    "class_type": "CLIPTextEncode"
                },
                "8": {
                    "inputs": { "samples": ["3", 0], "vae": ["4", 2] },
                    "class_type": "VAEDecode"
                },
                "9": {
                    "inputs": { "filename_prefix": `single_${businessId}_${itemId}`, "images": ["8", 0] },
                    "class_type": "SaveImage"
                }
            };
        }

        const promptResp = await fetch(`${COMFYUI_URL}/prompt`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt: workflow, client_id: clientId })
        });

        if (!promptResp.ok) throw new Error('Failed to queue prompt');
        const { prompt_id } = await promptResp.json();

        // Poll history for result
        let finished = false;
        let resultUrl = null;

        while (!finished) {
            const histResp = await fetch(`${COMFYUI_URL}/history/${prompt_id}`);
            const history = await histResp.json();

            if (history[prompt_id]) {
                const outputs = history[prompt_id].outputs;
                if (outputs && outputs["9"]) {
                    const filename = outputs["9"].images[0].filename;

                    const viewUrl = `${COMFYUI_URL}/view?filename=${encodeURIComponent(filename)}&subfolder=&type=output`;
                    const imgBuffer = await fetch(viewUrl).then(r => r.arrayBuffer());

                    const businessDir = path.join(ONBOARDING_OUTPUT_DIR, String(businessId));
                    if (!fs.existsSync(businessDir)) fs.mkdirSync(businessDir, { recursive: true });

                    const localFilename = `item_${itemId}_${Date.now()}.png`;
                    const localPath = path.join(businessDir, localFilename);
                    fs.writeFileSync(localPath, Buffer.from(imgBuffer));

                    resultUrl = `/assets/generated/${businessId}/${localFilename}`;
                    finished = true;
                }
            }
            if (!finished) await new Promise(r => setTimeout(r, 1000));
        }

        res.json({ success: true, url: resultUrl });

    } catch (error) {
        console.error('Single generation failed:', error.message);
        res.status(500).json({ error: 'Generation failed', details: error.message });
    }
});

// ---------------------------------------------------------
// 🆕 UPLOAD SEED IMAGE FOR ITEM (For i2i)
// ---------------------------------------------------------
app.post('/api/onboarding/upload-seed', upload.single('image'), async (req, res) => {
    try {
        const { businessId, itemId } = req.body;
        if (!req.file || !businessId || !itemId) {
            return res.status(400).json({ error: 'Missing file, businessId, or itemId' });
        }

        const businessDir = path.join(ONBOARDING_OUTPUT_DIR, String(businessId), 'seeds');
        if (!fs.existsSync(businessDir)) fs.mkdirSync(businessDir, { recursive: true });

        const filename = `seed_${itemId}_${Date.now()}.png`;
        const localPath = path.join(businessDir, filename);
        fs.writeFileSync(localPath, req.file.buffer);

        const publicUrl = `/assets/generated/${businessId}/seeds/${filename}`;
        res.json({ success: true, url: publicUrl });

    } catch (error) {
        console.error('Seed upload failed:', error.message);
        res.status(500).json({ error: 'Upload failed', details: error.message });
    }
});

// ---------------------------------------------------------
// 🆕 UPLOAD BUSINESS LOGO
// ---------------------------------------------------------
app.post('/api/public/upload-logo', upload.single('image'), async (req, res) => {
    try {
        const { businessId } = req.body;
        if (!req.file || !businessId) {
            return res.status(400).json({ error: 'Missing file or businessId' });
        }

        const businessDir = path.join(ONBOARDING_OUTPUT_DIR, String(businessId));
        if (!fs.existsSync(businessDir)) fs.mkdirSync(businessDir, { recursive: true });

        let ext = '.png';
        if (req.file.originalname) {
            const originalExt = path.extname(req.file.originalname).toLowerCase();
            if (['.png', '.jpg', '.jpeg', '.gif', '.webp'].includes(originalExt)) {
                ext = originalExt;
            }
        }

        const filename = `logo_${Date.now()}${ext}`;
        const localPath = path.join(businessDir, filename);
        fs.writeFileSync(localPath, req.file.buffer);

        const publicUrl = `/assets/generated/${businessId}/${filename}`;
        console.log(`🖼️ [Logo Upload] Successfully uploaded logo for business ${businessId}: ${publicUrl}`);
        res.json({ success: true, url: publicUrl });

    } catch (error) {
        console.error('Logo upload failed:', error.message);
        res.status(500).json({ error: 'Upload failed', details: error.message });
    }
});

// ---------------------------------------------------------
// 🆕 DYNAMIC CONTENT TRANSLATION ENDPOINT
// ---------------------------------------------------------
let googleTranslateClient = null;
try {
    googleTranslateClient = new Translate();
} catch (e) {
    console.error('⚠️ [Translate] Failed to initialize Google Translate client:', e.message);
}

app.post('/api/translate', async (req, res) => {
    try {
        const { texts, targetLanguage } = req.body;
        if (!texts || !Array.isArray(texts) || texts.length === 0) {
            return res.status(400).json({ error: 'Missing or invalid texts array' });
        }
        if (!targetLanguage) {
            return res.status(400).json({ error: 'Missing targetLanguage' });
        }

        if (!googleTranslateClient) {
            console.warn('⚠️ [Translate] Google Translate client not initialized, trying free MyMemory fallback...');
            const results = [];
            for (const text of texts) {
                try {
                    const pair = targetLanguage === 'en' ? 'he|en' : 'en|he';
                    const response = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${pair}`);
                    const json = await response.json();
                    if (json && json.responseData && json.responseData.translatedText) {
                        results.push(json.responseData.translatedText);
                    } else {
                        results.push(text);
                    }
                } catch (e) {
                    console.error('⚠️ [Translate] MyMemory fallback failed:', e.message);
                    results.push(text);
                }
            }
            return res.json({ success: true, translations: results });
        }

        const [translations] = await googleTranslateClient.translate(texts, targetLanguage);
        const results = Array.isArray(translations) ? translations : [translations];

        res.json({ success: true, translations: results });

    } catch (error) {
        console.error('❌ [Translate] Translation API failed, trying MyMemory fallback:', error.message);
        try {
            const results = [];
            for (const text of req.body.texts || []) {
                try {
                    const pair = req.body.targetLanguage === 'en' ? 'he|en' : 'en|he';
                    const response = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${pair}`);
                    const json = await response.json();
                    if (json && json.responseData && json.responseData.translatedText) {
                        results.push(json.responseData.translatedText);
                    } else {
                        results.push(text);
                    }
                } catch (e) {
                    results.push(text);
                }
            }
            res.json({ success: true, translations: results });
        } catch (innerError) {
            res.json({ success: true, translations: req.body.texts || [] });
        }
    }
});

// ---------------------------------------------------------
// 🔌 INITIALIZE RANTUNES WEBSOCKET & DRIVE WATCHER SERVICES
// ---------------------------------------------------------
try {
    console.log('🔌 [RanTunes] Initializing WebSocket Server on port 8082...');
    // Port 8082 is already bound by the static helper server above; share it rather than binding twice.
    const rantunesWs = new RantunesWsServer(8082, staticServer);
    await rantunesWs.start();

    console.log('💿 [RanTunes] Initializing Drive Watcher...');
    const driveWatcher = new DriveWatcher(rantunesWs);
    driveWatcher.start();
    console.log('✅ [RanTunes] All music playback synchronization services are running.');
} catch (wsErr) {
    console.error('❌ [RanTunes] Failed to start WebSocket or DriveWatcher services:', wsErr.message);
}

