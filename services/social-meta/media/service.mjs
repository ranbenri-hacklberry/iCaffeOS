// Cloud & local media generation service for /api/social/hub/media/*.
// Enforces daily/monthly USD caps, video duration cap, manager video gate, job polling,
// immediate temp-URL download, and secret log scrubbing.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  loadMediaConfig,
  connectorToMediaProvider,
  mediaProviderToConnector,
  estimateCost,
  checkMediaCaps,
  recommendFallback,
} from './provider.mjs';
import { createXaiProvider } from './xai.mjs';
import { createOpenAiProvider } from './openai.mjs';
import { createGoogleMediaProvider } from './google.mjs';
import { createLocalFluxProvider } from './localFlux.mjs';
import { scrubSecretsFromText } from '../connectors/common.mjs';

const id = () => crypto.randomBytes(8).toString('base64url');

function json(code, obj) {
  return { code, kind: 'json', out: obj, headers: {} };
}

export function createMediaHubService({
  dir,
  hubStore,
  now = () => Date.now(),
  config = loadMediaConfig(),
  fetchImpl = globalThis.fetch,
  mock = true,
  log = () => {},
} = {}) {
  if (!dir) throw new Error('media service dir required');
  const filesDir = path.join(dir, 'files');
  fs.mkdirSync(filesDir, { recursive: true, mode: 0o700 });
  const dbFile = path.join(dir, 'media.json');

  const load = () => {
    try { return JSON.parse(fs.readFileSync(dbFile, 'utf8')); } catch { return { businesses: {} }; }
  };
  const save = (data) => {
    const tmp = `${dbFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, dbFile);
  };
  const biz = (data, businessId) => {
    const bid = String(businessId || '').toLowerCase();
    if (!data.businesses[bid]) {
      data.businesses[bid] = {
        limits: { ...config.defaults },
        jobs: [],
        assets: [
          {
            id: 'seed-asset-1',
            businessId: bid,
            kind: 'image',
            source: 'menu',
            provider: null,
            model: null,
            prompt: 'קרואסון פיסטוק טרי בעגלה',
            params: { aspectRatio: '1:1' },
            url: '/cafe-images/iced_coffee_3330.jpg',
            mime: 'image/jpeg',
            width: 512,
            height: 512,
            createdAt: new Date(now() - 3600_000).toISOString(),
          },
        ],
        ledger: [],
      };
      save(data);
    }
    return data.businesses[bid];
  };

  function getProviderInstance(businessId, providerId) {
    const clean = connectorToMediaProvider(providerId || config.defaultProvider);
    const connId = mediaProviderToConnector(clean);
    const secrets = hubStore ? hubStore.getSecrets(businessId, connId) : null;
    const conn = hubStore ? hubStore.getConnection(businessId, connId) : null;
    const apiKey = secrets?.apiKey || '';
    const isMock = mock || !apiKey;

    if (clean === 'xai') return createXaiProvider({ fetchImpl, apiKey, config, mock: isMock });
    if (clean === 'openai') {
      return createOpenAiProvider({
        fetchImpl,
        apiKey,
        config,
        mock: isMock,
        videoEnabled: Boolean(conn?.metadata?.videoEnabled),
      });
    }
    if (clean === 'google') return createGoogleMediaProvider({ fetchImpl, apiKey, config, mock: isMock });
    if (clean === 'local_flux') return createLocalFluxProvider({ fetchImpl, config, mock: isMock });
    throw new Error(`Unknown media provider: ${clean}`);
  }

  function usageSummary(b) {
    const todayPrefix = new Date(now()).toISOString().slice(0, 10);
    const monthPrefix = todayPrefix.slice(0, 7);
    let todayUsd = 0;
    let todayImages = 0;
    let monthUsd = 0;
    for (const row of b.ledger || []) {
      const day = String(row.createdAt || '').slice(0, 10);
      if (day.startsWith(monthPrefix)) monthUsd += Number(row.costUsd || 0);
      if (day === todayPrefix) {
        todayUsd += Number(row.costUsd || 0);
        if (row.kind === 'image') todayImages += Number(row.units || 0);
      }
    }
    return {
      today: { usd: Number(todayUsd.toFixed(4)), images: todayImages },
      month: { usd: Number(monthUsd.toFixed(4)) },
      limits: b.limits,
    };
  }

  function resolveProvider(businessId, requestedProvider) {
    if (requestedProvider) return connectorToMediaProvider(requestedProvider);
    const def = hubStore?.getDefaults(businessId)?.media || 'media_xai';
    return connectorToMediaProvider(def);
  }

  function persistBytes(businessId, assetId, bytes, mime) {
    const ext = mime === 'video/mp4' ? 'mp4' : mime === 'image/svg+xml' ? 'svg' : 'png';
    const rel = `${assetId}.${ext}`;
    fs.writeFileSync(path.join(filesDir, rel), bytes, { mode: 0o600 });
    return {
      fileName: rel,
      url: `/api/social/hub/media/assets/${assetId}/file?businessId=${encodeURIComponent(businessId)}`,
      bytes: bytes.length,
    };
  }

  return {
    config,
    usage(businessId) {
      const b = biz(load(), businessId);
      return { ...usageSummary(b), ledger: (b.ledger || []).slice(0, 50) };
    },
    setLimits(businessId, patch = {}) {
      const data = load();
      const b = biz(data, businessId);
      b.limits = {
        ...b.limits,
        ...(patch.dailyUsdCap !== undefined ? { dailyUsdCap: Math.max(0, Number(patch.dailyUsdCap)) } : {}),
        ...(patch.monthlyUsdCap !== undefined ? { monthlyUsdCap: Math.max(0, Number(patch.monthlyUsdCap)) } : {}),
        ...(patch.maxVideoSeconds !== undefined ? { maxVideoSeconds: Math.max(1, Number(patch.maxVideoSeconds)) } : {}),
        ...(patch.maxImagesPerDay !== undefined ? { maxImagesPerDay: Math.max(1, Number(patch.maxImagesPerDay)) } : {}),
        ...(patch.requireManagerForVideo !== undefined ? { requireManagerForVideo: Boolean(patch.requireManagerForVideo) } : {}),
      };
      save(data);
      return b.limits;
    },
    estimate(businessId, req = {}) {
      const provider = resolveProvider(businessId, req.provider);
      const est = estimateCost({ ...req, provider }, config);
      const b = biz(load(), businessId);
      const sum = usageSummary(b);
      const cap = checkMediaCaps({
        req: { ...req, provider },
        limits: b.limits,
        usageToday: sum.today,
        usageMonth: sum.month,
        estimateUsd: est.usd,
        isManager: true,
      });
      return { provider, ...est, cap, usage: sum };
    },

    async generate(businessId, req = {}, { isManager = true, actor = 'מנהל' } = {}) {
      const provider = resolveProvider(businessId, req.provider);
      const prompt = String(req.prompt || '').trim();
      if (!prompt) return { error: { status: 400, code: 'EMPTY_PROMPT', message: 'יש להזין תיאור ליצירה.' } };

      const kind = req.kind === 'video' ? 'video' : 'image';
      const est = estimateCost({ ...req, provider, kind }, config);
      if (!est.supported) {
        return {
          error: {
            status: 400,
            code: 'KIND_UNSUPPORTED',
            message: kind === 'video' ? 'הספק הנבחר אינו תומך ביצירת וידאו.' : 'הספק אינו תומך בסוג זה.',
            fallback: recommendFallback({ provider, kind, reasonCode: 'KIND_UNSUPPORTED' }),
          },
        };
      }

      const data = load();
      const b = biz(data, businessId);
      const sum = usageSummary(b);
      const cap = checkMediaCaps({
        req: { ...req, provider, kind },
        limits: b.limits,
        usageToday: sum.today,
        usageMonth: sum.month,
        estimateUsd: est.usd,
        isManager,
      });
      if (!cap.allowed) {
        return {
          error: {
            status: 429,
            code: cap.code,
            message: cap.reasonHe,
            fallback: recommendFallback({ provider, kind, reasonCode: cap.code }),
          },
        };
      }

      const adapter = getProviderInstance(businessId, provider);
      const jobId = id();
      const job = {
        id: jobId,
        businessId: String(businessId).toLowerCase(),
        provider,
        model: est.model,
        kind,
        prompt,
        params: {
          aspectRatio: req.aspectRatio || '1:1',
          durationSec: kind === 'video' ? Number(req.durationSec || 5) : undefined,
          style: req.style || 'menu_photo',
          referenceImageUrl: req.referenceImageUrl || null,
        },
        status: 'queued',
        providerRequestId: null,
        assetId: null,
        costEstimateUsd: est.usd,
        costActualUsd: null,
        errorCode: null,
        createdBy: actor,
        startedAt: new Date(now()).toISOString(),
        finishedAt: null,
        createdAt: new Date(now()).toISOString(),
      };

      try {
        const started = await adapter.generate({ ...req, kind, prompt, model: est.model });
        job.providerRequestId = started.providerRequestId || null;
        job.tempUrl = started.url || null;
        job.b64 = started.b64 || null;
        job.status = started.status === 'done' ? 'running' : (started.status || 'running');
      } catch (e) {
        const cleanErr = scrubSecretsFromText(e.message || 'GENERATION_FAILED');
        log({ op: 'media_generate_err', provider, err: cleanErr });
        job.status = 'failed';
        job.errorCode = e.code || cleanErr;
        job.finishedAt = new Date(now()).toISOString();
        b.jobs.unshift(job);
        save(data);
        return {
          error: {
            status: 502,
            code: job.errorCode,
            message: cleanErr,
            fallback: recommendFallback({ provider, kind, reasonCode: job.errorCode }),
          },
        };
      }

      b.jobs.unshift(job);
      save(data);
      return { job: this.publicJob(job) };
    },

    publicJob(job) {
      if (!job) return null;
      const { b64, tempUrl, ...rest } = job;
      return rest;
    },

    async pollJob(businessId, jobId) {
      const data = load();
      const b = biz(data, businessId);
      const job = b.jobs.find((j) => j.id === jobId);
      if (!job) return null;
      if (['done', 'failed', 'cancelled', 'expired'].includes(job.status)) {
        const asset = job.assetId ? b.assets.find((a) => a.id === job.assetId) || null : null;
        return { job: this.publicJob(job), asset };
      }

      const adapter = getProviderInstance(businessId, job.provider);
      try {
        const res = await adapter.poll(job);
        if (res.status === 'done' && res.bytes) {
          const assetId = id();
          const stored = persistBytes(businessId, assetId, res.bytes, res.mime || 'image/png');
          const asset = {
            id: assetId,
            businessId: job.businessId,
            kind: job.kind,
            source: 'generated',
            provider: job.provider,
            model: job.model,
            prompt: job.prompt,
            params: job.params,
            url: stored.url,
            fileName: stored.fileName,
            mime: res.mime || 'image/png',
            bytes: stored.bytes,
            durationMs: res.durationMs || null,
            jobId: job.id,
            createdAt: new Date(now()).toISOString(),
          };
          b.assets.unshift(asset);
          job.status = 'done';
          job.assetId = assetId;
          job.costActualUsd = job.costEstimateUsd;
          job.finishedAt = new Date(now()).toISOString();
          delete job.b64;
          delete job.tempUrl;
          b.ledger.unshift({
            id: b.ledger.length + 1,
            provider: job.provider,
            kind: job.kind,
            units: job.kind === 'video' ? Number(job.params?.durationSec || 5) : 1,
            costUsd: job.costActualUsd,
            jobId: job.id,
            createdAt: job.finishedAt,
          });
          save(data);
          return { job: this.publicJob(job), asset };
        }
        if (['failed', 'expired', 'cancelled'].includes(res.status)) {
          job.status = res.status;
          job.errorCode = scrubSecretsFromText(res.errorCode || res.status.toUpperCase());
          job.finishedAt = new Date(now()).toISOString();
          save(data);
        }
      } catch (e) {
        const cleanErr = scrubSecretsFromText(e.message || 'POLL_FAILED');
        log({ op: 'media_poll_err', provider: job.provider, err: cleanErr });
        job.status = 'failed';
        job.errorCode = cleanErr;
        job.finishedAt = new Date(now()).toISOString();
        save(data);
      }
      return { job: this.publicJob(job), asset: null };
    },

    async cancelJob(businessId, jobId) {
      const data = load();
      const b = biz(data, businessId);
      const job = b.jobs.find((j) => j.id === jobId);
      if (!job) return null;
      if (['done', 'failed', 'expired'].includes(job.status)) return this.publicJob(job);
      const adapter = getProviderInstance(businessId, job.provider);
      await adapter.cancel(job).catch(() => {});
      job.status = 'cancelled';
      job.finishedAt = new Date(now()).toISOString();
      save(data);
      return this.publicJob(job);
    },

    listAssets(businessId, { source = 'all', provider = 'all', kind = 'all' } = {}) {
      const b = biz(load(), businessId);
      return (b.assets || []).filter((a) => {
        if (source !== 'all' && a.source !== source) return false;
        if (provider !== 'all' && a.provider !== provider) return false;
        if (kind !== 'all' && a.kind !== kind) return false;
        return true;
      });
    },

    readAssetFile(businessId, assetId) {
      const b = biz(load(), businessId);
      const asset = b.assets.find((a) => a.id === assetId);
      if (!asset || !asset.fileName) return null;
      const full = path.join(filesDir, asset.fileName);
      if (!fs.existsSync(full)) return null;
      return { bytes: fs.readFileSync(full), mime: asset.mime || 'image/png' };
    },

    translatePrompt(text = '') {
      const s = String(text || '').trim();
      if (!s) return { english: '', source: 'maya_translate' };
      const glossary = [
        ['קרואסון פיסטוק', 'fresh pistachio croissant'],
        ['קרואסון', 'flaky golden croissant'],
        ['קפה הפוך', 'latte art cappuccino in ceramic cup'],
        ['אספרסו', 'rich espresso shot'],
        ['אייס קפה', 'iced coffee in clear glass with condensation'],
        ['עגלת קפה', 'artisan specialty coffee cart'],
        ['כריך אבוקדו', 'fresh avocado sourdough sandwich'],
        ['בוקר', 'warm morning sunlight'],
      ];
      let out = s;
      for (const [he, en] of glossary) {
        out = out.replace(new RegExp(he, 'g'), en);
      }
      if (/[\u0590-\u05FF]/.test(out)) {
        out = `Artisan cafe editorial photography: ${out.replace(/[\u0590-\u05FF]+/g, '').trim() || 'specialty coffee and fresh pastry on warm wooden counter'}, natural morning light, shallow depth of field`;
      }
      return { english: out.trim(), source: 'maya_translate' };
    },

    handler() {
      return async ({ method, sub, query = {}, body = {}, businessId, actor = 'מנהל' }) => {
        const ok = (extra) => json(200, { ok: true, mode: mock ? 'mock' : 'live', ...extra });
        if (method === 'GET' && sub === '/config') return ok({ config });
        if (method === 'GET' && sub === '/usage') return ok(this.usage(businessId));
        if (method === 'POST' && sub === '/limits') return ok({ limits: this.setLimits(businessId, body) });
        if (method === 'POST' && sub === '/estimate') return ok(this.estimate(businessId, body));
        if (method === 'POST' && sub === '/translate-prompt') return ok(this.translatePrompt(body.prompt));
        if (method === 'POST' && sub === '/generate') {
          const out = await this.generate(businessId, body, { isManager: true, actor });
          if (out.error) return json(out.error.status || 400, { ok: false, ...out.error });
          return ok(out);
        }
        if (method === 'GET' && sub === '/assets') {
          return ok({ assets: this.listAssets(businessId, query) });
        }
        let m;
        if (method === 'GET' && (m = sub.match(/^\/assets\/([A-Za-z0-9_-]{1,80})\/file$/))) {
          const f = this.readAssetFile(businessId, m[1]);
          if (!f) return json(404, { ok: false, error: 'Asset file not found' });
          return { code: 200, kind: 'bytes', out: f.bytes, headers: { 'content-type': f.mime } };
        }
        if (method === 'GET' && (m = sub.match(/^\/jobs\/([A-Za-z0-9_-]{1,80})$/))) {
          const out = await this.pollJob(businessId, m[1]);
          if (!out) return json(404, { ok: false, error: 'Job not found' });
          return ok(out);
        }
        if (method === 'POST' && (m = sub.match(/^\/jobs\/([A-Za-z0-9_-]{1,80})\/cancel$/))) {
          const job = await this.cancelJob(businessId, m[1]);
          if (!job) return json(404, { ok: false, error: 'Job not found' });
          return ok({ job });
        }
        return json(404, { ok: false, error: 'Not found' });
      };
    },
  };
}
