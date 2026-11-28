// Local JSON store for Meta connections, scheduled/published posts and the audit log.
// Tokens are stored only as AES-256-GCM ciphertext (see tokenCrypto.js). File mode 0600.
// The same record shapes are mirrored by server/migrations/meta_social_publishing_supabase.sql
// for a future database backend (that migration is NOT applied).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export function createMetaStore({ dir, cipher, now = () => Date.now() }) {
  if (!dir) throw new Error('store dir required');
  if (!cipher) throw new Error('cipher required');
  const files = {
    connections: path.join(dir, 'connections.json'),
    posts: path.join(dir, 'posts.json'),
    audit: path.join(dir, 'audit.jsonl'),
  };
  const read = (file, fallback) => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8')) ?? fallback;
    } catch {
      return fallback;
    }
  };
  const write = (file, data) => {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  const iso = () => new Date(now()).toISOString();

  function audit(profileId, event, detail = {}) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const safe = JSON.parse(JSON.stringify(detail, (k, v) => (/token|secret|proof/i.test(k) || k === 'code' ? undefined : v)));
    fs.appendFileSync(files.audit, `${JSON.stringify({ at: iso(), profileId, event, ...safe })}\n`, { mode: 0o600 });
  }

  function readAudit(profileId, limit = 50) {
    try {
      const lines = fs.readFileSync(files.audit, 'utf8').trim().split('\n');
      return lines.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((e) => e && e.profileId === profileId).slice(-limit).reverse();
    } catch {
      return [];
    }
  }

  // ---------------------------------------------------------------- connections
  function getConnectionRaw(profileId) {
    return read(files.connections, {})[profileId] || null;
  }

  /** Saves a fresh OAuth result. pages: [{id,name,tasks,canPublish,accessToken,igUserId,igUsername}] */
  function saveOAuthResult(profileId, { fbUserId, fbUserName, userToken, userTokenExpiresAt, scopes, pages }) {
    const all = read(files.connections, {});
    const prev = all[profileId] || {};
    const keepSelected = prev.selectedPageId && pages.some((p) => p.id === prev.selectedPageId && p.canPublish) ? prev.selectedPageId : '';
    all[profileId] = {
      profileId,
      status: keepSelected ? 'connected' : 'select_page',
      fbUserId: String(fbUserId || ''),
      fbUserName: String(fbUserName || ''),
      userTokenEnc: cipher.encrypt(userToken, profileId), // KEHI: bound to this user
      userTokenExpiresAt: userTokenExpiresAt || null,
      scopes: Array.isArray(scopes) ? scopes : [],
      pages: pages.map((p) => ({
        id: p.id,
        name: p.name,
        tasks: p.tasks,
        canPublish: Boolean(p.canPublish),
        igUserId: p.igUserId || '',
        igUsername: p.igUsername || '',
        pageTokenEnc: cipher.encrypt(p.accessToken, profileId),
      })),
      selectedPageId: keepSelected,
      connectedAt: prev.connectedAt || iso(),
      updatedAt: iso(),
      lastCheckedAt: iso(),
      lastError: null,
    };
    write(files.connections, all);
    return all[profileId];
  }

  function selectPage(profileId, pageId) {
    const all = read(files.connections, {});
    const c = all[profileId];
    if (!c) return null;
    c.selectedPageId = String(pageId);
    c.status = 'connected';
    c.updatedAt = iso();
    c.lastError = null;
    write(files.connections, all);
    return c;
  }

  function updateConnection(profileId, patch) {
    const all = read(files.connections, {});
    if (!all[profileId]) return null;
    all[profileId] = { ...all[profileId], ...patch, updatedAt: iso() };
    write(files.connections, all);
    return all[profileId];
  }

  function markReauth(profileId, error) {
    return updateConnection(profileId, { status: 'reauth_required', lastError: error || null });
  }

  function deleteConnection(profileId) {
    const all = read(files.connections, {});
    if (!all[profileId]) return false;
    delete all[profileId];
    write(files.connections, all);
    return true;
  }

  function findProfilesByFbUser(fbUserId) {
    return Object.values(read(files.connections, {})).filter((c) => c.fbUserId === String(fbUserId)).map((c) => c.profileId);
  }

  /** Decrypted credentials for the selected page. Server-internal only. */
  function getPublishingCredentials(profileId) {
    const c = getConnectionRaw(profileId);
    if (!c || c.status !== 'connected' || !c.selectedPageId) return null;
    const page = c.pages.find((p) => p.id === c.selectedPageId);
    if (!page || !page.canPublish) return null;
    return {
      pageId: page.id,
      pageName: page.name,
      pageToken: cipher.decrypt(page.pageTokenEnc, profileId),
      igUserId: page.igUserId,
      igUsername: page.igUsername,
    };
  }

  function getPageToken(profileId, pageId) {
    const c = getConnectionRaw(profileId);
    const page = c?.pages?.find((p) => p.id === String(pageId));
    return page ? cipher.decrypt(page.pageTokenEnc, profileId) : '';
  }

  /** Safe view for the UI: no tokens, no ciphertext. */
  function toPublicConnection(c) {
    if (!c) return null;
    const page = c.pages.find((p) => p.id === c.selectedPageId) || null;
    return {
      status: c.status,
      fbUserName: c.fbUserName,
      scopes: c.scopes,
      userTokenExpiresAt: c.userTokenExpiresAt,
      connectedAt: c.connectedAt,
      lastCheckedAt: c.lastCheckedAt,
      lastError: c.lastError,
      selectedPage: page ? { id: page.id, name: page.name, igUserId: page.igUserId, igUsername: page.igUsername } : null,
      pages: c.pages.map((p) => ({ id: p.id, name: p.name, canPublish: p.canPublish, tasks: p.tasks, igUsername: p.igUsername, hasInstagram: Boolean(p.igUserId) })),
      quota: c.quota || null,
    };
  }

  // ---------------------------------------------------------------- posts
  function listPosts(profileId, { limit = 50 } = {}) {
    return (read(files.posts, [])).filter((p) => p.profileId === profileId).sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1)).slice(0, limit);
  }

  function getPost(id) {
    return read(files.posts, []).find((p) => p.id === id) || null;
  }

  function createPost(post) {
    const all = read(files.posts, []);
    const rec = { id: crypto.randomBytes(9).toString('base64url'), createdAt: iso(), updatedAt: iso(), ...post };
    all.push(rec);
    write(files.posts, all);
    return rec;
  }

  function updatePost(id, mutate) {
    const all = read(files.posts, []);
    const i = all.findIndex((p) => p.id === id);
    if (i < 0) return null;
    const next = typeof mutate === 'function' ? mutate(structuredClone(all[i])) : { ...all[i], ...mutate };
    next.updatedAt = iso();
    all[i] = next;
    write(files.posts, all);
    return next;
  }

  function listDueInstagram(atMs) {
    return read(files.posts, []).filter((p) => {
      const ig = p.results?.instagram;
      if (!ig || ig.status !== 'scheduled') return false;
      const due = Date.parse(p.scheduledAt || '') <= atMs;
      const retryOk = !ig.nextAttemptAt || Date.parse(ig.nextAttemptAt) <= atMs;
      return due && retryOk;
    });
  }

  function deleteProfileData(profileId) {
    deleteConnection(profileId);
    const posts = read(files.posts, []);
    const kept = posts.filter((p) => p.profileId !== profileId);
    if (kept.length !== posts.length) write(files.posts, kept);
  }

  return {
    files,
    audit,
    readAudit,
    getConnectionRaw,
    saveOAuthResult,
    selectPage,
    updateConnection,
    markReauth,
    deleteConnection,
    findProfilesByFbUser,
    getPublishingCredentials,
    getPageToken,
    toPublicConnection,
    listPosts,
    getPost,
    createPost,
    updatePost,
    listDueInstagram,
    deleteProfileData,
  };
}
