// Shared media provider config loader, cost estimator, cap enforcement, and fallback logic.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(HERE, 'config.json');

export function loadMediaConfig(customPath = CONFIG_PATH) {
  return JSON.parse(fs.readFileSync(customPath, 'utf8'));
}

export function connectorToMediaProvider(id) {
  return String(id || '').replace(/^media_/, '');
}

export function mediaProviderToConnector(id) {
  const clean = String(id || '');
  return clean.startsWith('media_') ? clean : `media_${clean}`;
}

export function estimateCost({ provider = 'xai', kind = 'image', durationSec = 5, count = 1, model = null }, config = loadMediaConfig()) {
  const pCfg = config.providers?.[provider];
  if (!pCfg) throw new Error(`Unknown media provider: ${provider}`);
  const mCfg = kind === 'video' ? pCfg.models?.video : pCfg.models?.image;
  if (!mCfg) return { supported: false, usd: 0, model: null, units: 0 };
  const units = kind === 'video' ? Math.max(1, Number(durationSec) || 5) : Math.max(1, Number(count) || 1);
  const price = Number(mCfg.pricePerUnitUsd || 0);
  const usd = Number((units * price).toFixed(4));
  return { supported: true, usd, model: model || mCfg.id, units, unit: mCfg.unit };
}

export function checkMediaCaps({
  req,
  limits,
  usageToday = { usd: 0, images: 0 },
  usageMonth = { usd: 0 },
  estimateUsd = 0,
  isManager = true,
}) {
  const kind = req.kind || 'image';
  const durationSec = Number(req.durationSec || 0);
  const count = Number(req.count || 1);

  if (kind === 'video') {
    if (limits.requireManagerForVideo && !isManager) {
      return { allowed: false, code: 'MANAGER_REQUIRED_FOR_VIDEO', reasonHe: 'יצירת וידאו דורשת אישור מנהל.' };
    }
    if (durationSec > Number(limits.maxVideoSeconds || 10)) {
      return {
        allowed: false,
        code: 'VIDEO_DURATION_CAP',
        reasonHe: `אורך הווידאו מוגבל ל-${limits.maxVideoSeconds} שניות.`,
      };
    }
  } else {
    if (usageToday.images + count > Number(limits.maxImagesPerDay || 20)) {
      return {
        allowed: false,
        code: 'DAILY_IMAGES_CAP',
        reasonHe: `הגעתם לתקרת ${limits.maxImagesPerDay} תמונות ביום.`,
        canFallbackLocalFlux: req.provider !== 'local_flux',
      };
    }
  }

  if (estimateUsd > 0) {
    if (usageToday.usd + estimateUsd > Number(limits.dailyUsdCap || 3)) {
      return {
        allowed: false,
        code: 'DAILY_USD_CAP',
        reasonHe: `הבקשה חורגת מתקרת ההוצאה היומית ($${limits.dailyUsdCap}).`,
        canFallbackLocalFlux: kind === 'image' && req.provider !== 'local_flux',
      };
    }
    if (usageMonth.usd + estimateUsd > Number(limits.monthlyUsdCap || 30)) {
      return {
        allowed: false,
        code: 'MONTHLY_USD_CAP',
        reasonHe: `הבקשה חורגת מתקרת ההוצאה החודשית ($${limits.monthlyUsdCap}).`,
        canFallbackLocalFlux: kind === 'image' && req.provider !== 'local_flux',
      };
    }
  }

  return { allowed: true };
}

export function recommendFallback({ provider, kind, reasonCode }) {
  if (kind === 'video') {
    return { available: false, target: null, messageHe: 'אין יצירת וידאו מקומית.' };
  }
  if (provider === 'local_flux') {
    return { available: false, target: null, messageHe: 'FLUX המקומי כבר נבחר.' };
  }
  return {
    available: true,
    target: 'local_flux',
    reasonCode,
    messageHe: 'הספק בענן אינו זמין או הגיע לתקרה. אפשר לעבור ליצירת תמונה מקומית ב-FLUX (ללא עלות).',
  };
}
