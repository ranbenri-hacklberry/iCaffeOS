import React, { useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useConnections } from '@/lib/integrations/useConnections';
import ConnectCard from '@/components/integrations/ConnectCard';
import ConnectFlowDialog from '@/components/integrations/ConnectFlowDialog';

const FALLBACK_WAHA = {
  id: 'whatsapp_waha',
  labelHe: 'WhatsApp (WAHA מקומי)',
  group: 'messaging',
  authType: 'qr_session',
  capabilities: { inbox: 'full', reply: true, dm: true, publish: { image: false, video: false, text: false, schedule: false } },
  limitsHe: [
    'מבוסס על אוטומציית WhatsApp Web (לא רשמי) — קיים סיכון חסימה בהפצת המוניות או ספאם.',
    'חיבור אחד לכל מספר טלפון; מוגבל לקצב מינימלי של הודעה כל 1.2 שניות.',
  ],
  connection: { status: 'not_connected' },
};

/**
 * Thin wrapper around the shared WhatsApp ConnectCard + ConnectFlowDialog.
 * QR codes are rendered locally via `qrcode` (never sent to external QR generators).
 */
const WhatsAppConnect = ({ businessId: businessIdProp = null } = {}) => {
  const { currentUser } = useAuth();
  const businessId = businessIdProp || currentUser?.business_id || '';
  const hub = useConnections(businessId);
  const [busy, setBusy] = useState(false);
  const [flow, setFlow] = useState({ open: false, payload: null, error: null });

  const connector = hub.byId?.whatsapp_waha || FALLBACK_WAHA;

  const handleConnect = async () => {
    setBusy(true);
    const r = await hub.startConnect('whatsapp_waha');
    setBusy(false);
    if (r.ok) {
      setFlow({ open: true, payload: r.data, error: null });
    } else {
      setFlow({ open: true, payload: { authType: 'qr_session', qrText: '' }, error: r.data?.error || 'לא ניתן להתחיל חיבור.' });
    }
  };

  const handleSubmit = async (values) => {
    setBusy(true);
    const r = await hub.submitCredentials('whatsapp_waha', values);
    setBusy(false);
    if (r.ok) {
      setFlow({ open: false, payload: null, error: null });
    } else {
      setFlow((s) => ({ ...s, error: r.data?.error || 'החיבור נכשל.' }));
    }
  };

  return (
    <div data-testid="whatsapp-connect-wrapper">
      <ConnectCard
        connector={connector}
        busy={busy}
        onConnect={handleConnect}
        onCheck={async () => { setBusy(true); await hub.check('whatsapp_waha'); setBusy(false); }}
        onDisconnect={async () => { setBusy(true); await hub.disconnect('whatsapp_waha'); setBusy(false); }}
      />
      <ConnectFlowDialog
        open={flow.open}
        connector={connector}
        flowPayload={flow.payload}
        busy={busy}
        error={flow.error}
        onClose={() => setFlow({ open: false, payload: null, error: null })}
        onSubmitCredentials={handleSubmit}
      />
    </div>
  );
};

export default WhatsAppConnect;
