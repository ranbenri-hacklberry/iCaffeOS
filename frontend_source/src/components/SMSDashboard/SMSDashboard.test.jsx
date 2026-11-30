import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';

describe('L8: SMSDashboard outcome status mapping', () => {
  it('maps outcomes to dry_run | accepted | failed | provider_error and never writes sent', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/SMSDashboard/SMSDashboard.jsx'),
      'utf8',
    );
    expect(src).toContain("'dry_run'");
    expect(src).toContain("'accepted'");
    expect(src).toContain("'provider_error'");
    expect(src).toContain("'failed'");
    expect(src).not.toContain("? 'sent'");
    expect(src).not.toContain("=== 'sent'");
  });
});
