import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSocialMetaService } from '../server.mjs';
import { SESSION_COOKIE } from '../session.mjs';

const BIZ = '11111111-1111-1111-1111-111111111111';
const PIN = '2468';

test('hub inbox routes: list, filter, read clears unread, 24h window enforces template, suggest never sends, assign logs system msg', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-inbox-'));
  const svc = createSocialMetaService({
    env: { NODE_ENV: 'test', META_GRAPH_MOCK: '1' },
    dataDir: dir,
    sessionKey: 's'.repeat(40),
    verifyPin: ({ pin }) => ({ valid: pin === PIN, employeeId: 'mgr-1', name: 'דנה' }),
  });
  const login = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/session',
    headers: { 'x-icaffeos-social': '1' },
    body: { businessId: BIZ, pin: PIN },
  });
  const cookie = login.headers['set-cookie'].split(';')[0];
  const H = { 'x-icaffeos-social': '1', cookie };

  // List all
  const list = await svc.route({ method: 'GET', pathname: '/api/social/hub/inbox/conversations', query: { businessId: BIZ }, headers: H });
  assert.equal(list.code, 200);
  assert.ok(list.out.conversations.length >= 8);

  // Open wa-croissant -> unread becomes 0
  const open = await svc.route({ method: 'GET', pathname: '/api/social/hub/inbox/conversations/wa-croissant', query: { businessId: BIZ }, headers: H });
  assert.equal(open.code, 200);
  assert.equal(open.out.conversation.unreadCount, 0);

  // Maya suggest draft does NOT create a message
  const beforeCount = open.out.messages.length;
  const sug = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/inbox/conversations/wa-croissant/suggest',
    headers: H,
    body: { businessId: BIZ },
  });
  assert.equal(sug.code, 200);
  assert.equal(sug.out.autoSent, false);
  assert.ok(sug.out.draft.includes('קרואסון'));
  const afterSug = await svc.route({ method: 'GET', pathname: '/api/social/hub/inbox/conversations/wa-croissant', query: { businessId: BIZ }, headers: H });
  assert.equal(afterSug.out.messages.length, beforeCount);

  // Reply without confirm:true is refused
  const noConf = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/inbox/conversations/wa-croissant/reply',
    headers: H,
    body: { businessId: BIZ, text: 'שומר לך!' },
  });
  assert.equal(noConf.code, 400);
  assert.equal(noConf.out.code, 'CONFIRM_REQUIRED');

  // Reply with confirm:true succeeds as dry_run
  const okReply = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/inbox/conversations/wa-croissant/reply',
    headers: H,
    body: { businessId: BIZ, text: 'שומר לך!', confirm: true },
  });
  assert.equal(okReply.code, 200);
  assert.equal(okReply.out.message.status, 'dry_run');

  // Expired 24h window blocks free-form reply, allows template
  const expReply = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/inbox/conversations/wa-catering-expired/reply',
    headers: H,
    body: { businessId: BIZ, text: 'שלום', confirm: true },
  });
  assert.equal(expReply.code, 409);
  assert.equal(expReply.out.code, 'WINDOW_CLOSED');

  const tplReply = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/inbox/conversations/wa-catering-expired/reply',
    headers: H,
    body: { businessId: BIZ, templateId: 'greeting', confirm: true },
  });
  assert.equal(tplReply.code, 200);
  assert.equal(tplReply.out.message.kind, 'template');

  // Assign logs a system message
  const assign = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/inbox/conversations/wa-croissant/assign',
    headers: H,
    body: { businessId: BIZ, assigneeId: 'yossi' },
  });
  assert.equal(assign.code, 200);
  assert.equal(assign.out.systemMessage.direction, 'system');
  assert.match(assign.out.systemMessage.text, /יוסי/);

  fs.rmSync(dir, { recursive: true, force: true });
});
