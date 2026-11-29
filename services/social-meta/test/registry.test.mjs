import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHubStore } from '../hubStore.mjs';
import { createConnectorRegistry, GROUP_LABELS_HE } from '../registry.mjs';

test('registry exposes all 17 connectors with valid shape, capabilities, and non-empty honest limitsHe', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-reg-'));
  const store = createHubStore({ dir });
  const registry = createConnectorRegistry({ store });
  const descriptors = registry.descriptors({ mode: 'mock' });

  assert.equal(descriptors.length, 17);
  const ids = new Set(descriptors.map((d) => d.id));
  for (const required of [
    'sms_itnewsletter', 'whatsapp_waha', 'meta_messenger', 'telegram',
    'email_imap_smtp', 'email_gmail', 'email_outlook',
    'meta_facebook_page', 'meta_instagram', 'tiktok', 'x', 'youtube', 'google_business_profile',
    'media_xai', 'media_openai', 'media_google', 'media_local_flux',
  ]) {
    assert.ok(ids.has(required), `missing connector ${required}`);
  }

  for (const d of descriptors) {
    assert.ok(d.labelHe && typeof d.labelHe === 'string');
    assert.ok(Object.keys(GROUP_LABELS_HE).includes(d.group), `bad group ${d.group}`);
    assert.ok(['oauth2', 'qr_session', 'bot_token', 'api_key', 'imap_smtp', 'local'].includes(d.authType));
    assert.ok(Array.isArray(d.limitsHe) && d.limitsHe.length >= 1, `limitsHe empty for ${d.id}`);
    assert.ok(d.capabilities && typeof d.capabilities.publish === 'object');
  }

  const tt = registry.get('tiktok');
  assert.equal(tt.capabilities.dm, false);
  const gbp = registry.get('google_business_profile');
  assert.equal(gbp.capabilities.dm, false);
  assert.equal(gbp.capabilities.reviews, true);
  const x = registry.get('x');
  assert.equal(x.capabilities.publish.text, false);
  assert.equal(x.capabilities.dm, false);

  fs.rmSync(dir, { recursive: true, force: true });
});
