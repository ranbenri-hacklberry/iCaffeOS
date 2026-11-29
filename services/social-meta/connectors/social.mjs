// Social publishing & reviews connectors: Facebook Page, Instagram, TikTok, X, YouTube Shorts, Google Business Profile.
import { makeConnector } from './common.mjs';
import { createMockOAuthProvider } from './mockProviders.mjs';
import { buildOAuthLifecycle } from './messaging.mjs';

export function createSocialConnectors({ store, now = () => Date.now(), env = {} } = {}) {
  const xPaidTier = String(env.X_API_TIER || 'free').toLowerCase() !== 'free';

  const fbOAuth = createMockOAuthProvider({
    provider: 'meta_facebook_page',
    defaultAccountId: 'fb_page_101',
    defaultAccountName: 'קפה שקד (Facebook Page)',
    scopes: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'],
  });
  const igOAuth = createMockOAuthProvider({
    provider: 'meta_instagram',
    defaultAccountId: 'ig_pro_202',
    defaultAccountName: '@cafeshaked.demo',
    scopes: ['instagram_basic', 'instagram_manage_messages', 'instagram_manage_comments', 'instagram_content_publish'],
  });
  const ttOAuth = createMockOAuthProvider({
    provider: 'tiktok',
    defaultAccountId: 'tt_creator_303',
    defaultAccountName: '@cafeshaked.tiktok',
    scopes: ['user.info.basic', 'video.upload', 'video.publish'],
  });
  const xOAuth = createMockOAuthProvider({
    provider: 'x',
    defaultAccountId: 'x_acct_404',
    defaultAccountName: '@cafeshaked',
    scopes: ['tweet.read', 'tweet.write', 'users.read', 'offline.access', 'media.write'],
  });
  const ytOAuth = createMockOAuthProvider({
    provider: 'youtube',
    defaultAccountId: 'yt_ch_505',
    defaultAccountName: 'קפה שקד — YouTube',
    scopes: ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.force-ssl'],
  });
  const gbpOAuth = createMockOAuthProvider({
    provider: 'google_business_profile',
    defaultAccountId: 'gbp_loc_606',
    defaultAccountName: 'קפה שקד — פרופיל העסק בגוגל',
    scopes: ['https://www.googleapis.com/auth/business.manage'],
  });

  const facebookPage = makeConnector({
    id: 'meta_facebook_page',
    labelHe: 'Facebook Page',
    group: 'publishing',
    authType: 'oauth2',
    requiredScopes: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'],
    needsPublicWebhook: true,
    fallbackIngest: 'polling',
    capabilities: {
      inbox: 'limited',
      reply: true,
      comments: true,
      publish: { image: true, video: true, text: true, schedule: true },
    },
    limitsHe: [
      'פרסום לדף עסקי בלבד — פרסום לקבוצות פייסבוק חסום במדיניות Meta ו-iCaffeOS.',
      'תזמון מובנה בפייסבוק אפשרי החל מ-11 דקות ועד 30 יום קדימה.',
      'איסוף תגובות בזמן אמת דורש Webhook ציבורי; בפולינג ייתכן עיכוב.',
    ],
    ...buildOAuthLifecycle({
      id: 'meta_facebook_page',
      store,
      mockProvider: fbOAuth,
      defaultScopes: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'],
      now,
    }),
  });

  const instagram = makeConnector({
    id: 'meta_instagram',
    labelHe: 'Instagram Professional',
    group: 'publishing',
    authType: 'oauth2',
    requiredScopes: ['instagram_basic', 'instagram_manage_messages', 'instagram_manage_comments', 'instagram_content_publish'],
    needsPublicWebhook: true,
    fallbackIngest: 'polling',
    capabilities: {
      inbox: 'full',
      reply: true,
      comments: true,
      dm: true,
      publish: { image: true, video: true, text: false, schedule: true },
    },
    limitsHe: [
      'דורש חשבון Instagram עסקי/יוצר המקושר לדף פייסבוק (לא חשבון פרטי).',
      'פרסום חובה עם מדיה (תמונה או וידאו), עד 2,200 תווים ועד 30 האשטגים.',
      'הודעות DM כפופות לחלון מענה של 24 שעות; פרסום יומי מוגבל ב-API.',
    ],
    ...buildOAuthLifecycle({
      id: 'meta_instagram',
      store,
      mockProvider: igOAuth,
      defaultScopes: ['instagram_basic', 'instagram_manage_messages', 'instagram_manage_comments', 'instagram_content_publish'],
      now,
    }),
  });

  const tiktok = makeConnector({
    id: 'tiktok',
    labelHe: 'TikTok',
    group: 'publishing',
    authType: 'oauth2',
    requiredScopes: ['user.info.basic', 'video.upload', 'video.publish'],
    needsPublicWebhook: true,
    fallbackIngest: 'polling',
    capabilities: {
      inbox: 'limited',
      reply: false,
      comments: true,
      dm: false,
      publish: { image: false, video: true, text: false, schedule: true },
    },
    limitsHe: [
      'פרסום וידאו בלבד; אפליקציה לא-מאושרת מוגבלת לפרסום פרטי (SELF_ONLY) עד השלמת ביקורת TikTok.',
      'חובה לבצע שאילתת creator_info ואישור פרטיות מפורש של המשתמש לפני פרסום ישיר.',
      'אין API כללי להודעות DM בטיקטוק — מוצג קישור "פתח בטיקטוק" בלבד.',
      'קריאת/תגובת תגובות מוגבלת לחשבונות עסקיים מאושרים (TikTok API for Business).',
    ],
    ...buildOAuthLifecycle({
      id: 'tiktok',
      store,
      mockProvider: ttOAuth,
      defaultScopes: ['user.info.basic', 'video.upload', 'video.publish'],
      now,
    }),
  });

  const xConnector = makeConnector({
    id: 'x',
    labelHe: 'X (Twitter)',
    group: 'publishing',
    authType: 'oauth2',
    requiredScopes: ['tweet.read', 'tweet.write', 'users.read', 'offline.access', 'media.write'],
    needsPublicWebhook: false,
    fallbackIngest: 'polling',
    capabilities: {
      inbox: 'none',
      reply: false,
      dm: false,
      publish: { image: xPaidTier, video: xPaidTier, text: xPaidTier, schedule: xPaidTier },
    },
    limitsHe: [
      'דורש מנוי API בתשלום לפרסום עסקי, העלאת מדיה והודעות DM (ברירת מחדל מוסתרת עד לבחירת חבילה).',
      'מגבלת 280 תווים לחשבונות רגילים.',
    ],
    ...buildOAuthLifecycle({
      id: 'x',
      store,
      mockProvider: xOAuth,
      defaultScopes: ['tweet.read', 'tweet.write', 'users.read', 'offline.access', 'media.write'],
      now,
    }),
  });

  const youtube = makeConnector({
    id: 'youtube',
    labelHe: 'YouTube Shorts',
    group: 'publishing',
    authType: 'oauth2',
    requiredScopes: ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.force-ssl'],
    needsPublicWebhook: false,
    fallbackIngest: 'polling',
    capabilities: {
      inbox: 'limited',
      reply: true,
      comments: true,
      dm: false,
      publish: { image: false, video: true, text: false, schedule: true },
    },
    limitsHe: [
      'Shorts: וידאו אנכי (9:16) עד 3 דקות דרך videos.insert.',
      'מכסת ברירת מחדל של 10,000 יחידות ליום (~6 העלאות וידאו ביום).',
      'פרויקט API שלא עבר אימות (Audit) של Google מעלה סרטונים כ-Private בלבד.',
      'תגובות זמינות דרך commentThreads; אין תמיכה בהודעות DM.',
    ],
    ...buildOAuthLifecycle({
      id: 'youtube',
      store,
      mockProvider: ytOAuth,
      defaultScopes: ['youtube.upload', 'youtube.force-ssl'],
      now,
    }),
  });

  const gbp = makeConnector({
    id: 'google_business_profile',
    labelHe: 'Google Business Profile (ביקורות)',
    group: 'reviews',
    authType: 'oauth2',
    requiredScopes: ['https://www.googleapis.com/auth/business.manage'],
    needsPublicWebhook: false,
    fallbackIngest: 'polling',
    capabilities: {
      inbox: 'limited',
      reply: true,
      reviews: true,
      dm: false,
      publish: { image: true, video: false, text: true, schedule: true },
    },
    limitsHe: [
      'קריאה ומענה לביקורות Google + פרסום עדכונים מקומיים (דורש אישור גישה ל-Business Profile API).',
      'Google Business Messages נסגר ב-2024 — אין שירות הודעות פרטיות.',
      'מודול Q&A הוצא משימוש ואינו נתמך.',
    ],
    ...buildOAuthLifecycle({
      id: 'google_business_profile',
      store,
      mockProvider: gbpOAuth,
      defaultScopes: ['business.manage'],
      now,
    }),
  });

  return [facebookPage, instagram, tiktok, xConnector, youtube, gbp];
}
