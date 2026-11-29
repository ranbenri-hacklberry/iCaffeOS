import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  toSmsDestination,
  maskPhone,
  readQuotedEnvValue,
  resolveSmsProviderConfig,
  buildSendPayload,
  interpretGlobalSmsResponse,
} from '../sms/globalSms';

describe('toSmsDestination', () => {
  it('keeps a local 0-prefixed Israeli number', () => {
    expect(toSmsDestination('050-610-2416')).toBe('0506102416');
    expect(toSmsDestination('0506102416')).toBe('0506102416');
  });

  it('converts +972 and 972 forms to a local 0-prefix', () => {
    expect(toSmsDestination('+972506102416')).toBe('0506102416');
    expect(toSmsDestination('972506102416')).toBe('0506102416');
    expect(toSmsDestination('+972-50-610-2416')).toBe('0506102416');
  });
});

describe('maskPhone', () => {
  it('keeps only the last four digits', () => {
    expect(maskPhone('0506102416')).toBe('***2416');
    expect(maskPhone('+972506102416')).toBe('***2416');
  });
});

describe('interpretGlobalSmsResponse', () => {
  it('treats HTTP 200 with success:false as a failure (the 16:12 false-ok bug)', () => {
    const out = interpretGlobalSmsResponse(200, JSON.stringify({
      success: false,
      result: 0,
      errDesc: 'e 1',
    }));
    expect(out).toMatchObject({
      ok: false,
      error: 'provider_failed',
      httpStatus: 200,
      success: false,
      result: 0,
      errDesc: 'e 1',
    });
  });

  it('does not treat upstream HTTP ok as success when the body is empty', () => {
    expect(interpretGlobalSmsResponse(200, '')).toMatchObject({ ok: false, error: 'empty_body', httpStatus: 200 });
  });

  it('rejects HTML bodies even on HTTP 200', () => {
    expect(interpretGlobalSmsResponse(200, '<html>error</html>')).toMatchObject({
      ok: false,
      error: 'provider_html',
      httpStatus: 200,
    });
  });

  it('rejects non-JSON text', () => {
    expect(interpretGlobalSmsResponse(200, 'Failure invalid')).toMatchObject({
      ok: false,
      error: 'provider_nonjson',
      httpStatus: 200,
    });
  });

  it('accepts success:true and success:"true" (OTP hook rule)', () => {
    expect(interpretGlobalSmsResponse(200, JSON.stringify({ success: true, result: 1, errDesc: '' }))).toMatchObject({
      ok: true,
      result: 1,
    });
    expect(interpretGlobalSmsResponse(200, JSON.stringify({ success: 'true', result: 1 }))).toMatchObject({
      ok: true,
    });
  });

  it('treats HTTP 500 as failure when success is missing or false', () => {
    expect(interpretGlobalSmsResponse(500, JSON.stringify({ success: false, errDesc: 'down' }))).toMatchObject({
      ok: false,
      httpStatus: 500,
      errDesc: 'down',
    });
  });

  it('masks phones inside errDesc', () => {
    const out = interpretGlobalSmsResponse(200, JSON.stringify({
      success: false,
      errDesc: 'bad dest 0506102416',
    }));
    expect(out.errDesc).toBe('bad dest ***2416');
    expect(out.errDesc).not.toContain('0506102416');
  });
});

describe('buildSendPayload', () => {
  it('matches the working OTP hook / sendSmsToRecipients field set, including originator', () => {
    const payload = buildSendPayload({
      apiKey: 'test-key',
      originator: '0548317887',
      dest: '0506102416',
      text: 'בדיקת SMS מ-iCaffeOS ✅',
    });
    expect(payload).toEqual({
      ApiKey: 'test-key',
      txtOriginator: '0548317887',
      destinations: '0506102416',
      txtSMSmessage: 'בדיקת SMS מ-iCaffeOS ✅',
      dteToDeliver: '',
      txtAddInf: '',
    });
    // JSON encoding keeps Hebrew + emoji as UTF-8 code points (not \\u escaped by default)
    const encoded = JSON.stringify(payload);
    expect(encoded).toContain('בדיקת SMS מ-iCaffeOS ✅');
    expect(JSON.parse(encoded).txtSMSmessage).toBe('בדיקת SMS מ-iCaffeOS ✅');
  });
});

describe('readQuotedEnvValue / resolveSmsProviderConfig', () => {
  it('reads a quoted key literally so $ and # are not expanded', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'globalsms-'));
    // A key whose $VAR would be truncated or interpolated by dotenv-expand.
    writeFileSync(join(cwd, '.env.local'), "GLOBAL_SMS_API_KEY='ABC$HOME#DEF$UNSET_X12'\n", 'utf8');
    const literal = readQuotedEnvValue('GLOBAL_SMS_API_KEY', { cwd });
    expect(literal).toBe('ABC$HOME#DEF$UNSET_X12');
    expect(literal).toHaveLength(22);
    expect(literal).not.toBe(literal.replace(/\$HOME/, process.env.HOME || ''));
  });

  it('loads originator from supabase/.env when it is missing from .env.local', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'globalsms-'));
    writeFileSync(join(cwd, '.env.local'), "GLOBAL_SMS_API_KEY='file-key-value-with-$SIG'\n", 'utf8');
    mkdirSync(join(cwd, 'supabase'));
    writeFileSync(join(cwd, 'supabase/.env'), 'GLOBAL_SMS_ORIGINATOR=0548317887\n', 'utf8');
    const cfg = resolveSmsProviderConfig(
      { GLOBAL_SMS_API_KEY: 'truncated' },
      { cwd },
    );
    expect(cfg.key).toBe('file-key-value-with-$SIG');
    expect(cfg.keyLen).toBe('file-key-value-with-$SIG'.length);
    expect(cfg.keySource).toBe('file');
    expect(cfg.originator).toBe('0548317887');
    expect(cfg.originatorLen).toBe(10);
    expect(cfg.originatorSource).toBe('file');
    expect(cfg.hookConfigured).toBe(true);
  });

  it('is not configured when originator is missing', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'globalsms-'));
    writeFileSync(join(cwd, '.env.local'), "GLOBAL_SMS_API_KEY='abcd'\n", 'utf8');
    const cfg = resolveSmsProviderConfig({}, { cwd });
    expect(cfg.hookConfigured).toBe(false);
    expect(cfg.originatorSource).toBe('missing');
  });
});
