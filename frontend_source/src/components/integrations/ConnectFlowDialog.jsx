import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { X, Loader2, ExternalLink, KeyRound, QrCode, CheckCircle2, AlertTriangle } from 'lucide-react';
import { tr, uiDir } from '@/lib/i18n/tr';

/**
 * Unified modal for completing connector setup:
 * - oauth2: opens server-side OAuth popup (never receives tokens in JS)
 * - qr_session: renders QR locally via `qrcode` npm (NEVER sends QR secrets to external services)
 * - api_key / bot_token / imap_smtp: write-only credential submission to gateway
 */
export default function ConnectFlowDialog({
  open,
  connector,
  flowPayload,
  busy = false,
  error = null,
  onClose,
  onSubmitCredentials,
  onOpenOAuthPopup,
}) {
  const [formValues, setFormValues] = useState({});
  const [qrDataUrl, setQrDataUrl] = useState('');

  useEffect(() => {
    setFormValues({});
    setQrDataUrl('');
  }, [connector?.id, open]);

  useEffect(() => {
    let active = true;
    const qrText = flowPayload?.qrText;
    if (!open || !qrText) return undefined;
    QRCode.toDataURL(String(qrText), { width: 224, margin: 1, errorCorrectionLevel: 'M' })
      .then((url) => { if (active) setQrDataUrl(url); })
      .catch(() => { if (active) setQrDataUrl(''); });
    return () => { active = false; };
  }, [open, flowPayload?.qrText]);

  if (!open || !connector) return null;

  const authType = flowPayload?.authType || connector.authType;
  const formFields = flowPayload?.formFields || connector.formFields || [];

  const handleSubmit = (e) => {
    e.preventDefault();
    onSubmitCredentials?.(formValues);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-xs flex items-center justify-center p-4"
      dir={uiDir()}
      role="dialog"
      aria-modal="true"
      aria-label={connector.labelHe}
      data-testid="connect-flow-dialog"
    >
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-facelift-lg max-w-md w-full p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-lg font-black text-slate-900">{tr(connector.labelHe)}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('סגור')}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
          >
            <X size={18} />
          </button>
        </div>

        {error ? (
          <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs font-bold text-red-700 flex items-center gap-2">
            <AlertTriangle size={14} />
            <span>{error}</span>
          </div>
        ) : null}

        {authType === 'oauth2' ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">
              {tr('ההתחברות מתבצעת בחלון מאובטח בצד השרת. הדפדפן אינו מקבל טוקנים.')}
            </p>
            <div className="rounded-xl bg-[#FAF8F5] border border-[#E8DFD2] p-3 text-xs text-slate-600 space-y-1">
              <div className="font-bold text-slate-800">{tr('הרשאות מבוקשות:')}</div>
              <div className="flex flex-wrap gap-1" dir="ltr">
                {(connector.requiredScopes || []).map((sc) => (
                  <span key={sc} className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-mono text-[11px]">{sc}</span>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-sm font-bold text-slate-600 hover:bg-slate-50"
              >
                {tr('ביטול')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onOpenOAuthPopup?.(flowPayload?.authUrl)}
                data-testid="connect-oauth-launch"
                className="min-h-[44px] inline-flex items-center gap-2 px-4 rounded-xl bg-[#F97316] text-white text-sm font-bold hover:bg-orange-600 disabled:opacity-50"
              >
                {busy ? <Loader2 size={16} className="animate-spin" /> : <ExternalLink size={16} />}
                {tr('פתח חלון אישור')}
              </button>
            </div>
          </div>
        ) : null}

        {authType === 'qr_session' ? (
          <div className="space-y-4 text-center">
            <div className="flex items-center justify-center gap-2 text-sm font-bold text-slate-700">
              <QrCode size={18} className="text-[#4F7A6A]" />
              <span>{tr('סרקו את קוד ה-QR ב-WhatsApp (נוצר מקומית במכשיר)')}</span>
            </div>
            <div className="inline-flex items-center justify-center p-3 rounded-2xl bg-white border border-slate-200">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={tr('קוד QR לחיבור WhatsApp')}
                  data-testid="whatsapp-local-qr"
                  className="w-56 h-56"
                />
              ) : (
                <div className="w-56 h-56 flex items-center justify-center text-slate-400">
                  <Loader2 size={24} className="animate-spin" />
                </div>
              )}
            </div>
            {flowPayload?.pairingCode ? (
              <div className="rounded-xl bg-[#FAF8F5] border border-[#E8DFD2] px-3 py-2 text-sm">
                <span className="text-slate-500">{tr('קוד צימוד: ')}</span>
                <span className="font-mono font-black text-slate-900 tracking-widest" dir="ltr">{flowPayload.pairingCode}</span>
              </div>
            ) : null}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-sm font-bold text-slate-600"
              >
                {tr('סגור')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onSubmitCredentials?.({ mockConfirm: true, instanceName: flowPayload?.instanceName || 'default' })}
                data-testid="whatsapp-mock-confirm"
                className="min-h-[44px] inline-flex items-center gap-2 px-4 rounded-xl bg-[#F97316] text-white text-sm font-bold hover:bg-orange-600 disabled:opacity-50"
              >
                {busy ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                {tr('אשר חיבור הדמיה')}
              </button>
            </div>
          </div>
        ) : null}

        {['api_key', 'bot_token', 'imap_smtp'].includes(authType) ? (
          <form onSubmit={handleSubmit} className="space-y-3">
            <p className="text-xs text-slate-500">
              {tr('המפתח נשלח פעם אחת בלבד לשמירה מוצפנת בשרת המקומי ואינו מוצג שוב בדפדפן.')}
            </p>
            {formFields.map((field) => (
              <div key={field.name} className="space-y-1">
                {field.type === 'checkbox' ? (
                  <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(formValues[field.name])}
                      onChange={(e) => setFormValues((prev) => ({ ...prev, [field.name]: e.target.checked }))}
                      className="rounded border-slate-300 text-orange-500 focus:ring-orange-500"
                    />
                    <span>{tr(field.labelHe)}</span>
                  </label>
                ) : (
                  <>
                    <label className="block text-xs font-bold text-slate-700">{tr(field.labelHe)}</label>
                    <input
                      type={field.type || 'text'}
                      required={Boolean(field.required)}
                      dir="ltr"
                      autoComplete="off"
                      value={formValues[field.name] || ''}
                      onChange={(e) => setFormValues((prev) => ({ ...prev, [field.name]: e.target.value }))}
                      data-testid={`connect-field-${field.name}`}
                      className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
                    />
                  </>
                )}
              </div>
            ))}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-sm font-bold text-slate-600 hover:bg-slate-50"
              >
                {tr('ביטול')}
              </button>
              <button
                type="submit"
                disabled={busy}
                data-testid="connect-submit-btn"
                className="min-h-[44px] inline-flex items-center gap-2 px-4 rounded-xl bg-[#F97316] text-white text-sm font-bold hover:bg-orange-600 disabled:opacity-50"
              >
                {busy ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />}
                {tr('שמור וחבר')}
              </button>
            </div>
          </form>
        ) : null}
      </div>
    </div>
  );
}
