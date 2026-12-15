/**
 * Provider-agnostic guest payment adapter. A provider is
 *   { id, label, testMode, pay({ amount, tip, currency, reference, mode, units }) → Promise<{ status:'succeeded'|'failed', providerRef }> }
 * `amount` = the part of the bill being paid, `tip` is separate; the provider charges amount + tip.
 * The UI only ever calls getProvider(id).pay(...), so Hyp / Tranzila / Cardcom / Meshulam / Stripe plug in later by registering
 * an adapter here (its secrets and webhooks live server-side, in an edge function; the browser never holds keys). Real adapters
 * typically open a hosted payment page / iframe and resolve when the server confirms the charge.
 * Only 'stub' exists: TEST MODE, no network, no keys, no real charge.
 */
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

export const stubProvider = {
  id: 'stub',
  label: 'תשלום בדיקה (ללא חיוב)',
  testMode: true,
  async pay({ amount, tip = 0, reference }) {
    await delay(500);
    if (!(amount > 0) || tip < 0) return { status: 'failed', providerRef: '' };
    return { status: 'succeeded', providerRef: `stub_${String(reference || 'x').slice(0, 20)}_${Date.now().toString(36)}` };
  },
};

const REGISTRY = { stub: stubProvider };
export const registerProvider = (p) => { if (p?.id && typeof p.pay === 'function') REGISTRY[p.id] = p; };
export const getProvider = (id) => REGISTRY[id] || stubProvider;
