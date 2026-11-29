import React from 'react';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import PhoneOtpForm, { OTP_LENGTH } from './PhoneOtpForm';

vi.mock('@/lib/phoneOtp', () => ({
  requestPhoneOtp: vi.fn(),
  verifyPhoneOtp: vi.fn(),
}));

vi.mock('@/lib/i18n/tr', () => ({
  tr: (s) => s,
}));

import { requestPhoneOtp, verifyPhoneOtp } from '@/lib/phoneOtp';

const here = dirname(fileURLToPath(import.meta.url));

describe('PhoneOtpForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requestPhoneOtp.mockResolvedValue({ ok: true, phone: '+972501234567' });
    verifyPhoneOtp.mockResolvedValue({ ok: true, session: {}, user: {} });
  });

  it('step 1 shows only the phone field and send button', () => {
    render(<PhoneOtpForm />);
    expect(screen.getByTestId('phone-otp-form-phone-input')).toBeInTheDocument();
    expect(screen.getByTestId('phone-otp-form-send')).toHaveTextContent('שלחו לי קוד');
    expect(screen.queryByTestId('phone-otp-form-code-input')).toBeNull();
  });

  it('after send, step 2 shows only the code field and change/resend links', async () => {
    render(<PhoneOtpForm />);
    fireEvent.change(screen.getByTestId('phone-otp-form-phone-input'), { target: { value: '0501234567' } });
    fireEvent.click(screen.getByTestId('phone-otp-form-send'));
    await waitFor(() => expect(screen.getByTestId('phone-otp-form-code-input')).toBeInTheDocument());
    const input = screen.getByTestId('phone-otp-form-code-input');
    expect(input).toHaveAttribute('autocomplete', 'one-time-code');
    expect(input).toHaveAttribute('inputmode', 'numeric');
    expect(screen.queryByTestId('phone-otp-form-phone-input')).toBeNull();
    expect(screen.queryByTestId('phone-otp-form-send')).toBeNull();
    expect(screen.getByTestId('phone-otp-form-change-number')).toHaveTextContent('שינוי מספר');
    expect(screen.getByTestId('phone-otp-form-resend')).toHaveTextContent('שלחו שוב');
    expect(requestPhoneOtp).toHaveBeenCalledTimes(1);
  });

  it('auto-submits when the full code is typed or pasted, without a submit button', async () => {
    const onVerified = vi.fn();
    render(<PhoneOtpForm onVerified={onVerified} />);
    fireEvent.change(screen.getByTestId('phone-otp-form-phone-input'), { target: { value: '0501234567' } });
    fireEvent.click(screen.getByTestId('phone-otp-form-send'));
    await waitFor(() => expect(screen.getByTestId('phone-otp-form-code-input')).toBeInTheDocument());
    const input = screen.getByTestId('phone-otp-form-code-input');
    fireEvent.change(input, { target: { value: '123456' } });
    await waitFor(() => expect(verifyPhoneOtp).toHaveBeenCalledTimes(1));
    expect(verifyPhoneOtp).toHaveBeenCalledWith('0501234567', '123456', 'sms');
    await waitFor(() => expect(onVerified).toHaveBeenCalled());

    vi.clearAllMocks();
    verifyPhoneOtp.mockResolvedValue({ ok: true, session: {}, user: {} });
    fireEvent.click(screen.getByTestId('phone-otp-form-change-number'));
    fireEvent.change(screen.getByTestId('phone-otp-form-phone-input'), { target: { value: '0501234567' } });
    fireEvent.click(screen.getByTestId('phone-otp-form-send'));
    await waitFor(() => expect(screen.getByTestId('phone-otp-form-code-input')).toBeInTheDocument());
    const again = screen.getByTestId('phone-otp-form-code-input');
    fireEvent.paste(again, { clipboardData: { getData: () => '98 76 54' } });
    await waitFor(() => expect(verifyPhoneOtp).toHaveBeenCalledTimes(1));
    expect(verifyPhoneOtp).toHaveBeenCalledWith('0501234567', '987654', 'sms');
  });

  it('login and invite screens use the human copy and two-step form', () => {
    const login = readFileSync(join(here, '../../pages/login/LoginScreen.jsx'), 'utf8');
    const invite = readFileSync(join(here, '../../pages/login/EmployeeInvitePage.jsx'), 'utf8');
    for (const src of [login, invite]) {
      expect(src).toContain('PhoneOtpForm');
      expect(src).toContain('כמעט סיימנו! נשלח לך קוד בהודעה כדי לוודא שזה באמת אתה.');
      expect(src).toContain('רוצה להיכנס בפעם הבאה עם טביעת אצבע או זיהוי פנים?');
      expect(src).toContain('כן, לשמור טביעת אצבע או זיהוי פנים');
      expect(src).not.toContain('אמת את מספר הטלפון עם קוד חד-פעמי');
      expect(src).not.toContain('המנהל מזמין לפי שם וטלפון');
    }
    expect(invite).toContain('invite-details');
    expect(invite).toContain('business_name');
    expect(OTP_LENGTH).toBe(6);
  });
});
