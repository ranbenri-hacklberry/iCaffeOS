// Single source of truth for all messaging, publishing, reviews & cloud media connectors.
import { createMessagingConnectors } from './connectors/messaging.mjs';
import { createSocialConnectors } from './connectors/social.mjs';
import { createMediaConnectors } from './connectors/media.mjs';

export const GROUP_LABELS_HE = Object.freeze({
  messaging: 'הודעות',
  publishing: 'פרסום',
  reviews: 'ביקורות',
  media: 'יצירת מדיה',
});

export function createConnectorRegistry({ store, now = () => Date.now(), env = {} } = {}) {
  const list = [
    ...createMessagingConnectors({ store, now, env }),
    ...createSocialConnectors({ store, now, env }),
    ...createMediaConnectors({ store, now, env }),
  ];
  const byId = new Map(list.map((c) => [c.id, c]));

  return {
    all() {
      return list;
    },
    get(id) {
      return byId.get(String(id || '')) || null;
    },
    descriptors({ mode = 'mock' } = {}) {
      return list.map((c) => ({
        id: c.id,
        labelHe: c.labelHe,
        group: c.group,
        authType: c.authType,
        capabilities: c.capabilities,
        limitsHe: c.limitsHe,
        requiredScopes: c.requiredScopes || [],
        needsPublicWebhook: Boolean(c.needsPublicWebhook),
        fallbackIngest: c.fallbackIngest || 'none',
        formFields: c.formFields || [],
        configured: true,
        mode,
      }));
    },
    groupIds(group) {
      return list.filter((c) => c.group === group).map((c) => c.id);
    },
  };
}
