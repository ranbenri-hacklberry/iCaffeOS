import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

const dir = dirname(fileURLToPath(import.meta.url));
const sqlPath = resolve(dir, '../../../supabase/migrations/20261129060000_pin_security_qr_and_elevation.sql');
const sql = readFileSync(sqlPath, 'utf8');

describe('unapplied PIN/QR/elevation migration file', () => {
  it('documents that it must not be applied without approval', () => {
    expect(sql).toMatch(/do not apply/i);
    expect(sql).toMatch(/restore point/i);
  });

  it('defines the secure RPCs, challenges, and elevation sessions', () => {
    for (const name of [
      'verify_manager_pin_secure',
      'verify_employee_pin_secure',
      'create_manager_approval_challenge',
      'get_manager_approval_challenge',
      'get_manager_approval_challenge_status',
      'approve_manager_approval_challenge',
      'consume_manager_approval_challenge',
      'validate_manager_elevation',
      'end_manager_elevation',
    ]) {
      expect(sql).toContain(name);
    }
  });

  it('compares pin_hash with crypt and falls back to plaintext only when hash is missing', () => {
    expect(sql).toMatch(/crypt\s*\(\s*p_pin/i);
    expect(sql).toMatch(/p_hash IS NOT NULL/);
    expect(sql).toMatch(/WHEN p_hash IS NOT NULL[\s\S]*WHEN p_code IS NOT NULL/i);
    expect(sql).not.toMatch(/ALTER TABLE public\.employees ENABLE ROW LEVEL SECURITY/);
    expect(sql).not.toMatch(/UPDATE public\.employees[\s\S]*pin_/i);
  });

  it('does not hardcode the well-known PIN 1111 and has server-side lockout + short-lived challenges', () => {
    expect(sql).not.toMatch(/['"]1111['"]/);
    expect(sql).toMatch(/15 minutes/);
    expect(sql).toMatch(/v_fails >= 5/);
    expect(sql).toMatch(/interval '60 seconds'/);
    expect(sql).toMatch(/interval '8 hours'/);
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/REVOKE ALL ON TABLE public\.manager_elevation_sessions/);
    expect(sql).toMatch(/REVOKE ALL ON TABLE public\.manager_approval_challenges/);
  });
});
