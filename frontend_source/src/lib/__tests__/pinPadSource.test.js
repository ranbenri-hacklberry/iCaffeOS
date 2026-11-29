import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

const dir = dirname(fileURLToPath(import.meta.url));
const pinPad = readFileSync(resolve(dir, '../../components/maya/PINPad.tsx'), 'utf8');
const modal = readFileSync(resolve(dir, '../../components/PinCodeModal.jsx'), 'utf8');
const dialog = readFileSync(resolve(dir, '../../components/LeaveElevationDialog.jsx'), 'utf8');
const dashboard = readFileSync(resolve(dir, '../../pages/login/HierarchicalDashboard.jsx'), 'utf8');
const pinAuth = readFileSync(resolve(dir, '../pinAuth.js'), 'utf8');

describe('PIN UI source contracts', () => {
  it('PINPad has no Rescue Mode fallback and no PIN console logging', () => {
    expect(pinPad).not.toMatch(/Rescue Mode/);
    expect(pinPad).not.toMatch(/Forcing rescue identification/);
    expect(pinPad).not.toMatch(/console\.log\([^)]*PIN/);
    expect(pinPad).not.toMatch(/console\.log\([^)]*targetPin/);
    expect(pinPad).toMatch(/verifyEmployeePinSecure/);
    expect(pinPad).not.toMatch(/from ['\"].*lib\/supabase['\"]/);
    expect(pinPad).not.toMatch(/\.from\(\s*['\"]employees['\"]\s*\)/);
  });

  it('PinCodeModal uses the secure RPC and does not query employees by pin_code', () => {
    expect(modal).toMatch(/verifyManagerPinSecure/);
    expect(modal).toMatch(/createApprovalChallenge/);
    expect(modal).not.toMatch(/\.from\(\s*['\"]employees['\"]\s*\)/);
    expect(modal).not.toMatch(/eq\(\s*['\"]pin_code['\"]/);
    expect(modal).toMatch(/CLIENT_MAX_ATTEMPTS/);
  });

  it('POS confirmation dialog is i18n-ready and warns about removing manager permissions', () => {
    expect(dialog).toMatch(/tr\('המעבר לקופה \(מסך הקופאי\) יסיר את הרשאות המנהל מעמדת זו. להמשיך\?'\)/);
    expect(dialog).toMatch(/tr\('הסר הרשאות ועבור לקופה'\)/);
    expect(dialog).toMatch(/tr\('ביטול'\)/);
  });

  it('home dashboard no longer uses a client-only sudo timeout', () => {
    expect(dashboard).not.toMatch(/setSudoAccess/);
    expect(dashboard).toMatch(/beginElevation/);
    expect(dashboard).toMatch(/isElevated/);
    expect(dashboard).not.toMatch(/5 \* 60 \* 1000/);
  });

  it('pinAuth wrappers only talk to the secure RPCs', () => {
    expect(pinAuth).toMatch(/verify_manager_pin_secure/);
    expect(pinAuth).toMatch(/verify_employee_pin_secure/);
    expect(pinAuth).not.toMatch(/\.from\(/);
  });
});
