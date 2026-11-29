import { describe, it, expect } from 'vitest';
import { validatePublishTargets, composerProblems, resultLabel } from './composerRules';

describe('composerRules multi-network validation', () => {
  it('blocks Facebook groups and enforces Instagram media + char/hashtag limits', () => {
    const grp = validatePublishTargets({
      targets: ['facebook'],
      body: 'הצטרפו לקבוצה',
      link: 'https://facebook.com/groups/123',
    });
    expect(grp.valid).toBe(false);
    expect(grp.globalErrors[0]).toContain('קבוצות פייסבוק');

    const igNoMedia = validatePublishTargets({
      targets: ['instagram'],
      body: 'קפה חם',
      mediaAssets: [],
    });
    expect(igNoMedia.valid).toBe(false);
    expect(igNoMedia.errorsByTarget.instagram[0]).toContain('חובה לצרף');

    const igOk = validatePublishTargets({
      targets: ['instagram'],
      body: 'קפה חם #בוקר',
      mediaAssets: [{ id: '1', kind: 'image' }],
    });
    expect(igOk.valid).toBe(true);
  });

  it('requires video and explicit TikTok consent + privacyLevel, and YouTube Shorts title', () => {
    const ttMissing = validatePublishTargets({
      targets: ['tiktok'],
      body: 'רילס',
      mediaAssets: [{ id: 'v1', kind: 'video' }],
      variants: { tiktok: { privacyLevel: 'SELF_ONLY' } },
    });
    expect(ttMissing.valid).toBe(false);
    expect(ttMissing.errorsByTarget.tiktok.join(' ')).toContain('תנאי הפרסום');

    const ttOk = validatePublishTargets({
      targets: ['tiktok', 'youtube_shorts'],
      body: 'מאפה פיסטוק',
      mediaAssets: [{ id: 'v1', kind: 'video' }],
      variants: {
        tiktok: { privacyLevel: 'SELF_ONLY', tiktokCreatorInfoAck: true, tiktokConsentAccepted: true },
        youtube_shorts: { title: 'קרואסון פיסטוק #Shorts' },
      },
    });
    expect(ttOk.valid).toBe(true);
  });

  it('keeps legacy composerProblems and resultLabel', () => {
    expect(composerProblems({ targets: [], message: '' }).length).toBeGreaterThan(0);
    expect(resultLabel('pending_approval')).toBe('ממתין לאישור מנהל');
    expect(resultLabel('published')).toBe('פורסם');
  });
});
