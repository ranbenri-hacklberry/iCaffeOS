// ABSOLUTE server-side send guard for Facebook/Instagram publishing.
// Vendored from AbraCadabra (kehi-studio @ 01c613d). KEHI: cancelling a scheduled post has its own capped path
// (consumeCancel + createCancelGraph) that works while the account is plan-locked, the breaker is open or the kill
// switch is on, and can never publish (DELETE of one post id only).
//
// Shared by every path that can publish (studio UI, MCP tools, the Instagram queue): the
// handler calls beginAttempt()/reserve() before accepting a post, and every write call to Meta
// goes through createGuardedGraph(), which calls consumeWrite() right before the HTTP request.
//
// - Limits are compile-time constants (HARD_LIMITS, frozen). There is no API, MCP tool or env
//   variable that raises them. The only runtime switches make things STRICTER (kill switch).
// - Every attempt counts, including blocked and invalid ones.
// - The circuit breaker trips on bursts, on repeated blocked attempts and on consecutive Meta
//   errors, and stays open until an operator resets it on the server
//   (`node scripts/meta-publish-guard.mjs reset …`). Time alone never closes it.
// - State lives in a 0600 JSON file and is re-read on every operation, so a restart never
//   clears counters or an open breaker, and the CLI reset/kill applies to a running server.
// - If the state file is unreadable, publishing fails closed.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const HARD_LIMITS = Object.freeze({
  minIntervalMs: MIN, // between two accepted posts of the same profile
  perProfile: Object.freeze({
    acceptedPerHour: 5, // posts approved (now or scheduled) per profile
    acceptedPerDay: 15,
    writesPerHour: 20, // POST/DELETE calls to Meta (FB post = 1, IG post = container + publish = 2)
    writesPerDay: 50,
    pendingScheduledMax: 20,
    uploadsPerHour: 30,
    cancelsPerHour: 10, // KEHI: cancelling scheduled posts (allowed while locked/killed, never publishes)
    cancelsPerDay: 30,
  }),
  global: Object.freeze({
    acceptedPerHour: 30,
    acceptedPerDay: 100,
    writesPerHour: 100,
    writesPerDay: 300,
    cancelsPerHour: 50, // KEHI
    cancelsPerDay: 150,
  }),
  breaker: Object.freeze({
    attemptsWindowMs: 5 * MIN,
    maxAttemptsInWindow: 10, // > 10 publish attempts in 5 min (any outcome) -> trip
    blockedWindowMs: 10 * MIN,
    maxBlockedInWindow: 5, // > 5 blocked attempts in 10 min -> trip
    maxConsecutiveErrors: 3, // 3 failed Meta writes in a row -> trip
    globalMaxAttemptsInWindow: 60,
    globalMaxConsecutiveErrors: 10,
  }),
  duplicateWindowMs: DAY, // identical content (targets + text + link + image) rejected for 24h
  idempotencyTtlMs: 7 * DAY,
});

export class GuardError extends Error {
  constructor(code, message, status = 429, extra = {}) {
    super(message);
    this.name = 'GuardError';
    this.code = code;
    this.status = status;
    this.kind = 'guard';
    Object.assign(this, extra);
  }
}

const MESSAGES = {
  PUBLISH_KILL_SWITCH: 'הפרסום לרשתות חסום כרגע בשרת (מתג חירום).',
  PUBLISH_BREAKER_OPEN: 'הפרסום ננעל אוטומטית אחרי ניסיונות חריגים או שגיאות חוזרות. רק מנהל השרת יכול לשחרר.',
  PUBLISH_GLOBAL_BREAKER_OPEN: 'הפרסום ננעל בכל השרת אחרי פעילות חריגה. רק מנהל השרת יכול לשחרר.',
  PUBLISH_MIN_INTERVAL: 'יותר מדי מהר: בין פוסט לפוסט צריך לעבור לפחות דקה.',
  PUBLISH_CAP_HOUR: 'הגעתם למכסת הפוסטים לשעה.',
  PUBLISH_CAP_DAY: 'הגעתם למכסת הפוסטים היומית.',
  PUBLISH_GLOBAL_CAP: 'השרת הגיע למכסת הפרסום הכוללת. נסו מאוחר יותר.',
  DUPLICATE_CONTENT: 'פוסט זהה כבר נשלח ב-24 השעות האחרונות.',
  SCHEDULED_CAP: 'יש יותר מדי פוסטים מתוזמנים שממתינים.',
  WRITE_CAP: 'הגעתם למכסת הקריאות לפרסום מול Meta.',
  UPLOAD_CAP: 'יותר מדי העלאות תמונה בשעה האחרונה.',
  CANCEL_CAP: 'יותר מדי ביטולים של פוסטים מתוזמנים. נסו שוב מאוחר יותר.',
  GUARD_STATE_UNREADABLE: 'מצב מגבלות הפרסום לא קריא. הפרסום חסום עד בדיקה.',
};

const STATUS_FOR = { PUBLISH_KILL_SWITCH: 503, PUBLISH_BREAKER_OPEN: 423, PUBLISH_GLOBAL_BREAKER_OPEN: 423, GUARD_STATE_UNREADABLE: 503, DUPLICATE_CONTENT: 409 };

function err(code, extra = {}) {
  return new GuardError(code, MESSAGES[code] || code, STATUS_FOR[code] || 429, extra);
}

export function contentHash({ targets = [], message = '', link = '', mediaSha = '', facebookFormat = '' }) {
  const norm = String(message).normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  return crypto.createHash('sha256').update(JSON.stringify([[...targets].sort(), norm, String(link || '').trim(), mediaSha || '', facebookFormat || ''])).digest('hex');
}

const emptyProfile = () => ({ attempts: [], blocked: [], accepted: [], writes: [], uploads: [], cancels: [], lastAcceptedAt: 0, consecutiveErrors: 0, breaker: null, hashes: {}, idem: {}, mcpEnabled: false });
const emptyGlobal = () => ({ attempts: [], accepted: [], writes: [], cancels: [], consecutiveErrors: 0, breaker: null });

/**
 * @param {object} o
 * @param {string} o.file   state file (e.g. data/meta-social/guard.json)
 * @param {object} [o.env]  env object read on every call (META_PUBLISH_KILL_SWITCH=1 blocks all)
 * @param {Function} [o.now]
 */
export function createSendGuard({ file, env = process.env, now = () => Date.now() }) {
  if (!file) throw new Error('guard file required');
  const killFile = path.join(path.dirname(file), 'KILL_SWITCH');

  function load() {
    if (!fs.existsSync(file)) return { v: 1, profiles: {}, global: emptyGlobal() };
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      throw err('GUARD_STATE_UNREADABLE');
    }
    if (!raw || typeof raw !== 'object' || !raw.profiles || !raw.global) throw err('GUARD_STATE_UNREADABLE');
    return raw;
  }
  function save(s) {
    const t = now();
    const keep = (arr, ms) => (arr || []).filter((x) => t - x < ms);
    s.global.attempts = keep(s.global.attempts, DAY);
    s.global.accepted = keep(s.global.accepted, DAY);
    s.global.writes = keep(s.global.writes, DAY);
    s.global.cancels = keep(s.global.cancels, DAY);
    for (const p of Object.values(s.profiles)) {
      for (const k of ['attempts', 'blocked', 'accepted', 'writes', 'uploads', 'cancels']) p[k] = keep(p[k], DAY);
      for (const [h, at] of Object.entries(p.hashes || {})) if (t - at >= HARD_LIMITS.duplicateWindowMs) delete p.hashes[h];
      const idem = Object.entries(p.idem || {}).filter(([, v]) => t - v.at < HARD_LIMITS.idempotencyTtlMs).sort((a, b) => b[1].at - a[1].at).slice(0, 500);
      p.idem = Object.fromEntries(idem);
    }
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(s), { mode: 0o600 });
    fs.renameSync(tmp, file);
  }
  const prof = (s, pid) => {
    const key = String(pid);
    s.profiles[key] = { ...emptyProfile(), ...(s.profiles[key] || {}) };
    return s.profiles[key];
  };
  const within = (arr, ms) => (arr || []).filter((x) => now() - x < ms).length;

  function killSwitchOn() {
    const v = String(env.META_PUBLISH_KILL_SWITCH || '').trim().toLowerCase();
    return ['1', 'true', 'on', 'yes'].includes(v) || fs.existsSync(killFile);
  }

  function trip(target, reason) {
    if (!target.breaker) target.breaker = { open: true, reason, trippedAt: new Date(now()).toISOString() };
  }

  /** Throws if publishing is halted for this profile (kill switch / breaker). Does not count. */
  function assertNotHalted(s, p) {
    if (killSwitchOn()) throw err('PUBLISH_KILL_SWITCH');
    if (s.global.breaker?.open) throw err('PUBLISH_GLOBAL_BREAKER_OPEN', { breaker: s.global.breaker });
    if (p.breaker?.open) throw err('PUBLISH_BREAKER_OPEN', { breaker: p.breaker });
  }

  /** Record a blocked attempt (may trip the breaker), persist, and return the error to throw. */
  function blocked(s, p, code, extra) {
    p.blocked.push(now());
    if (within(p.blocked, HARD_LIMITS.breaker.blockedWindowMs) > HARD_LIMITS.breaker.maxBlockedInWindow) trip(p, 'too_many_blocked_attempts');
    save(s);
    return err(code, extra);
  }

  return {
    limits: HARD_LIMITS,
    killFile,

    /** Step 1 of every publish request (UI or MCP). Always counts, even when it then fails. */
    beginAttempt(pid) {
      const s = load();
      const p = prof(s, pid);
      const t = now();
      p.attempts.push(t);
      // A profile whose breaker is already open cannot reach Meta anyway; its loop must not
      // also lock every other account, so it no longer feeds the global burst counter.
      if (!p.breaker?.open) s.global.attempts.push(t);
      if (within(p.attempts, HARD_LIMITS.breaker.attemptsWindowMs) > HARD_LIMITS.breaker.maxAttemptsInWindow) trip(p, 'attempt_burst');
      if (within(s.global.attempts, HARD_LIMITS.breaker.attemptsWindowMs) > HARD_LIMITS.breaker.globalMaxAttemptsInWindow) trip(s.global, 'global_attempt_burst');
      try {
        assertNotHalted(s, p);
      } catch (e) {
        p.blocked.push(t);
        save(s);
        throw e;
      }
      save(s);
    },

    /** Count a request that was rejected for a non-guard reason (validation etc.) as blocked. */
    noteRejected(pid) {
      const s = load();
      const p = prof(s, pid);
      p.blocked.push(now());
      if (within(p.blocked, HARD_LIMITS.breaker.blockedWindowMs) > HARD_LIMITS.breaker.maxBlockedInWindow) trip(p, 'too_many_blocked_attempts');
      save(s);
    },

    lookupIdempotency(pid, key) {
      if (!key) return null;
      const p = load().profiles[String(pid)];
      const hit = p?.idem?.[String(key)];
      return hit && now() - hit.at < HARD_LIMITS.idempotencyTtlMs ? hit.postId : null;
    },

    rememberIdempotency(pid, key, postId) {
      if (!key) return;
      const s = load();
      prof(s, pid).idem[String(key)] = { postId, at: now() };
      save(s);
    },

    /**
     * Step 2: reserve one accepted post. Checks halt, min interval, hourly/daily caps
     * (profile + global), duplicate content and the pending-schedule cap.
     */
    reserve(pid, { hash = '', pendingScheduled = 0, scheduled = false } = {}) {
      const s = load();
      const p = prof(s, pid);
      assertNotHalted(s, p);
      const L = HARD_LIMITS;
      const t = now();
      if (p.lastAcceptedAt && t - p.lastAcceptedAt < L.minIntervalMs) throw blocked(s, p, 'PUBLISH_MIN_INTERVAL', { retryAfterMs: L.minIntervalMs - (t - p.lastAcceptedAt) });
      if (within(p.accepted, HOUR) >= L.perProfile.acceptedPerHour) throw blocked(s, p, 'PUBLISH_CAP_HOUR');
      if (within(p.accepted, DAY) >= L.perProfile.acceptedPerDay) throw blocked(s, p, 'PUBLISH_CAP_DAY');
      if (within(s.global.accepted, HOUR) >= L.global.acceptedPerHour || within(s.global.accepted, DAY) >= L.global.acceptedPerDay) throw blocked(s, p, 'PUBLISH_GLOBAL_CAP');
      if (hash && p.hashes[hash] && t - p.hashes[hash] < L.duplicateWindowMs) throw blocked(s, p, 'DUPLICATE_CONTENT');
      if (scheduled && pendingScheduled >= L.perProfile.pendingScheduledMax) throw blocked(s, p, 'SCHEDULED_CAP');
      p.accepted.push(t);
      s.global.accepted.push(t);
      p.lastAcceptedAt = t;
      if (hash) p.hashes[hash] = t;
      save(s);
    },

    /** Called immediately before every write request to Meta (inside the guarded graph). */
    consumeWrite(pid) {
      const s = load();
      const p = prof(s, pid);
      assertNotHalted(s, p);
      const L = HARD_LIMITS;
      if (within(p.writes, HOUR) >= L.perProfile.writesPerHour || within(p.writes, DAY) >= L.perProfile.writesPerDay) throw blocked(s, p, 'WRITE_CAP');
      if (within(s.global.writes, HOUR) >= L.global.writesPerHour || within(s.global.writes, DAY) >= L.global.writesPerDay) throw blocked(s, p, 'WRITE_CAP');
      const t = now();
      p.writes.push(t);
      s.global.writes.push(t);
      save(s);
    },

    recordWriteResult(pid, ok) {
      const s = load();
      const p = prof(s, pid);
      if (ok) {
        p.consecutiveErrors = 0;
        s.global.consecutiveErrors = 0;
      } else {
        p.consecutiveErrors += 1;
        s.global.consecutiveErrors += 1;
        if (p.consecutiveErrors >= HARD_LIMITS.breaker.maxConsecutiveErrors) trip(p, 'consecutive_meta_errors');
        if (s.global.consecutiveErrors >= HARD_LIMITS.breaker.globalMaxConsecutiveErrors) trip(s.global, 'global_consecutive_meta_errors');
      }
      save(s);
    },

    consumeUpload(pid) {
      const s = load();
      const p = prof(s, pid);
      if (killSwitchOn()) throw err('PUBLISH_KILL_SWITCH');
      if (within(p.uploads, HOUR) >= HARD_LIMITS.perProfile.uploadsPerHour) throw blocked(s, p, 'UPLOAD_CAP');
      p.uploads.push(now());
      save(s);
    },

    /**
     * KEHI: every cancel request counts here first (also for unknown posts). Deliberately NOT blocked by the kill
     * switch, an open breaker or a lapsed plan (cancelling only ever removes a scheduled post), but capped per account
     * and per machine, and fail-closed when the state file is unreadable.
     */
    consumeCancel(pid) {
      const s = load();
      const p = prof(s, pid);
      s.global.cancels = s.global.cancels || [];
      const L = HARD_LIMITS;
      if (within(p.cancels, HOUR) >= L.perProfile.cancelsPerHour || within(p.cancels, DAY) >= L.perProfile.cancelsPerDay) { save(s); throw err('CANCEL_CAP'); }
      if (within(s.global.cancels, HOUR) >= L.global.cancelsPerHour || within(s.global.cancels, DAY) >= L.global.cancelsPerDay) { save(s); throw err('CANCEL_CAP'); }
      const t = now();
      p.cancels.push(t);
      s.global.cancels.push(t);
      save(s);
    },

    /** True when the queue must not publish for this profile right now (no counting). */
    isHalted(pid) {
      try {
        const s = load();
        assertNotHalted(s, prof(s, pid));
        return false;
      } catch {
        return true;
      }
    },

    isMcpEnabled(pid) {
      try {
        return Boolean(load().profiles[String(pid)]?.mcpEnabled);
      } catch {
        return false;
      }
    },

    /** Owner opt-in for MCP publishing. Exposed only through the studio session route, never via MCP. */
    setMcpEnabled(pid, enabled) {
      const s = load();
      prof(s, pid).mcpEnabled = Boolean(enabled);
      save(s);
      return Boolean(enabled);
    },

    /** Read-only snapshot (fresh copies; mutating it changes nothing). */
    status(pid) {
      let s;
      try {
        s = load();
      } catch {
        return { ok: false, error: 'GUARD_STATE_UNREADABLE', limits: JSON.parse(JSON.stringify(HARD_LIMITS)) };
      }
      const p = { ...emptyProfile(), ...(s.profiles[String(pid)] || {}) };
      return {
        ok: true,
        killSwitch: killSwitchOn(),
        breaker: p.breaker ? { ...p.breaker } : { open: false },
        globalBreaker: s.global.breaker ? { ...s.global.breaker } : { open: false },
        mcpEnabled: Boolean(p.mcpEnabled),
        usage: {
          acceptedLastHour: within(p.accepted, HOUR),
          acceptedLast24h: within(p.accepted, DAY),
          writesLastHour: within(p.writes, HOUR),
          writesLast24h: within(p.writes, DAY),
          cancelsLastHour: within(p.cancels, HOUR),
          cancelsLast24h: within(p.cancels, DAY),
          attemptsLast5Min: within(p.attempts, HARD_LIMITS.breaker.attemptsWindowMs),
          blockedLast10Min: within(p.blocked, HARD_LIMITS.breaker.blockedWindowMs),
          consecutiveErrors: p.consecutiveErrors,
          nextAllowedAt: p.lastAcceptedAt ? new Date(p.lastAcceptedAt + HARD_LIMITS.minIntervalMs).toISOString() : null,
        },
        limits: JSON.parse(JSON.stringify(HARD_LIMITS)),
      };
    },

    /** OPERATOR ONLY (scripts/meta-publish-guard.mjs). Not reachable from HTTP or MCP. */
    resetBreaker({ profileId = '', global = false, by = 'operator' } = {}) {
      const s = load();
      const out = [];
      if (global) {
        s.global.breaker = null;
        s.global.consecutiveErrors = 0;
        s.global.attempts = [];
        out.push('global');
      }
      if (profileId) {
        const p = prof(s, profileId);
        p.breaker = null;
        p.consecutiveErrors = 0;
        p.attempts = [];
        p.blocked = [];
        out.push(profileId);
      }
      s.lastReset = { at: new Date(now()).toISOString(), by, targets: out };
      save(s);
      return out;
    },
  };
}

/** Recovers a guard file that was corrupted (operator only): moves it aside, starting fresh with breakers OPEN. */
export function quarantineGuardFile(file) {
  if (!fs.existsSync(file)) return null;
  const aside = `${file}.corrupt-${Date.now()}`;
  fs.renameSync(file, aside);
  fs.writeFileSync(file, JSON.stringify({ v: 1, profiles: {}, global: { ...emptyGlobal(), breaker: { open: true, reason: 'state_recovered', trippedAt: new Date().toISOString() } } }), { mode: 0o600 });
  return aside;
}

const WRITE_PATH_RE = /\/(feed|photos|media|media_publish)$/;

/**
 * Wraps a Graph client so every publishing write (POST …/feed, …/photos, …/media,
 * …/media_publish and any DELETE) passes the guard first and reports its outcome.
 * GETs (status, quota, read-back) are not counted.
 */
export function createGuardedGraph(graph, guard, pid) {
  const guarded = async (method, p, params, opts) => {
    guard.consumeWrite(pid);
    try {
      const out = await (method === 'POST' ? graph.post(p, params, opts) : graph.del(p, params, opts));
      guard.recordWriteResult(pid, true);
      return out;
    } catch (e) {
      guard.recordWriteResult(pid, false);
      throw e;
    }
  };
  return {
    ...graph,
    get: graph.get,
    post: (p, params, opts) => (WRITE_PATH_RE.test(String(p)) ? guarded('POST', p, params, opts) : Promise.reject(new GuardError('WRITE_PATH_NOT_ALLOWED', `Write to ${String(p).split('/').pop()} is not allowed`, 403))),
    del: (p, params, opts) => guarded('DELETE', p, params, opts),
    guarded: true,
  };
}

/**
 * KEHI: Graph client for cancelling ONE scheduled Facebook post. Only DELETE of a numeric post id; every POST and every
 * other path is refused, so this client can never publish. The cancel quota is taken by consumeCancel() before.
 */
const POST_ID_RE = /^\d{1,30}(_\d{1,30})?$/;
export function createCancelGraph(graph) {
  return {
    get: graph.get,
    post: () => Promise.reject(new GuardError('WRITE_PATH_NOT_ALLOWED', 'Publishing is not possible on the cancel path', 403)),
    del: (p, params, opts) => (POST_ID_RE.test(String(p)) ? graph.del(p, params, opts) : Promise.reject(new GuardError('WRITE_PATH_NOT_ALLOWED', 'Only a scheduled post id can be deleted', 403))),
    guarded: true,
    cancelOnly: true,
  };
}
