/**
 * Social Messaging, Publishing & Cloud Media Hub types.
 * Mirrors supabase/migrations/20261130100000_social_messaging_hub.sql (UNAPPLIED)
 * and the /api/social/hub/* gateway contracts. Zero secrets are ever sent to the browser.
 */

export type ConnectorGroup = 'messaging' | 'publishing' | 'reviews' | 'media';

export type AuthType =
  | 'oauth2'
  | 'qr_session'
  | 'bot_token'
  | 'api_key'
  | 'imap_smtp'
  | 'local';

export type ProviderId =
  | 'sms_itnewsletter'
  | 'whatsapp_waha'
  | 'whatsapp_cloud'
  | 'meta_messenger'
  | 'meta_instagram'
  | 'meta_facebook_page'
  | 'tiktok'
  | 'x'
  | 'youtube'
  | 'google_business_profile'
  | 'telegram'
  | 'email_imap_smtp'
  | 'email_gmail'
  | 'email_outlook'
  | 'media_xai'
  | 'media_openai'
  | 'media_google'
  | 'media_local_flux';

export type ConnectionStatus =
  | 'not_connected'
  | 'connecting'
  | 'connected'
  | 'limited'
  | 'reauth_required'
  | 'error'
  | 'disabled';

export type InboxCapability = 'full' | 'limited' | 'none';

export interface ConnectorCapabilities {
  inbox: InboxCapability;
  reply: boolean;
  comments: boolean;
  reviews: boolean;
  publish: {
    image: boolean;
    video: boolean;
    text: boolean;
    schedule: boolean;
  };
  dm: boolean;
}

export interface ConnectorDescriptor {
  id: ProviderId;
  labelHe: string;
  group: ConnectorGroup;
  authType: AuthType;
  capabilities: ConnectorCapabilities;
  limitsHe: string[];
  requiredScopes: string[];
  needsPublicWebhook: boolean;
  fallbackIngest: 'polling' | 'none';
  configured: boolean;
  mode: 'mock' | 'live';
}

export interface IntegrationConnection {
  id: string;
  business_id: string;
  provider: ProviderId;
  status: ConnectionStatus;
  account_id: string | null;
  account_name: string | null;
  scopes: string[];
  expires_at: string | null;
  last_checked_at: string | null;
  error_code: string | null;
  capabilities: Partial<ConnectorCapabilities>;
  is_default: boolean;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export type InboxChannel =
  | 'sms'
  | 'whatsapp'
  | 'messenger'
  | 'instagram_dm'
  | 'facebook_comment'
  | 'instagram_comment'
  | 'tiktok_comment'
  | 'youtube_comment'
  | 'google_review'
  | 'telegram'
  | 'email';

export type ConversationStatus = 'open' | 'snoozed' | 'closed';

export type MessageDirection = 'in' | 'out' | 'system';

export type MessageKind =
  | 'message'
  | 'comment'
  | 'comment_reply'
  | 'review'
  | 'review_reply'
  | 'template'
  | 'system';

export type MessageStatus =
  | 'draft'
  | 'queued'
  | 'dry_run'
  | 'accepted'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed'
  | 'received';

export interface Contact {
  id: string;
  business_id: string;
  customer_id: string | null;
  display_name: string;
  avatar_url: string | null;
  phone_e164: string | null;
  phone_masked: string | null;
  email: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface Conversation {
  id: string;
  business_id: string;
  contact_id: string | null;
  connection_id: string | null;
  channel: InboxChannel;
  external_thread_id: string;
  status: ConversationStatus;
  assigned_to: string | null;
  unread_count: number;
  last_message_at: string;
  last_message_preview: string | null;
  reply_window_expires_at: string | null;
  post_ref: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface HubMessage {
  id: string;
  business_id: string;
  conversation_id: string;
  direction: MessageDirection;
  kind: MessageKind;
  body: string;
  attachments: Array<{ id?: string; url: string; kind: 'image' | 'video'; mime?: string }>;
  status: MessageStatus;
  provider_code: string | null;
  provider_message: string | null;
  external_message_id: string | null;
  dedup_id: string | null;
  sender_employee_id: string | null;
  sender_name: string | null;
  created_at: string;
  updated_at: string;
}

export type PublishNetwork =
  | 'facebook'
  | 'instagram'
  | 'tiktok'
  | 'x'
  | 'youtube_shorts'
  | 'google_business_profile';

export type PostStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'scheduled'
  | 'publishing'
  | 'published'
  | 'partially_published'
  | 'failed'
  | 'cancelled';

export interface PostRecord {
  id: string;
  business_id: string;
  body: string;
  link: string | null;
  media_asset_ids: string[];
  status: PostStatus;
  scheduled_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PostTargetRecord {
  id: string;
  business_id: string;
  post_id: string;
  network: PublishNetwork;
  connection_id: string | null;
  variant: Record<string, unknown>;
  media_asset_ids: string[];
  status: Exclude<PostStatus, 'partially_published'>;
  external_post_id: string | null;
  permalink: string | null;
  error_code: string | null;
  attempt_count: number;
  published_at: string | null;
  idempotency_key: string;
  created_at: string;
  updated_at: string;
}

export type MediaProviderId = 'xai' | 'openai' | 'google' | 'local_flux';
export type MediaKind = 'image' | 'video';
export type MediaJobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled' | 'expired';

export interface MediaAsset {
  id: string;
  business_id: string;
  kind: MediaKind;
  source: 'upload' | 'generated' | 'menu';
  provider: MediaProviderId | null;
  model: string | null;
  prompt: string | null;
  params: Record<string, unknown>;
  url: string;
  mime: string | null;
  width: number | null;
  height: number | null;
  duration_ms: number | null;
  bytes: number | null;
  job_id: string | null;
  created_by: string | null;
  created_at: string;
}

export interface MediaGenerationJob {
  id: string;
  business_id: string;
  provider: MediaProviderId;
  model: string;
  kind: MediaKind;
  prompt: string;
  params: Record<string, unknown>;
  status: MediaJobStatus;
  provider_request_id: string | null;
  asset_id: string | null;
  cost_estimate_usd: number;
  cost_actual_usd: number | null;
  error_code: string | null;
  created_by: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
}

export interface MediaLimits {
  business_id: string;
  provider: MediaProviderId;
  daily_usd_cap: number;
  monthly_usd_cap: number;
  max_video_seconds: number;
  max_images_per_day: number;
  require_manager_for_video: boolean;
  updated_at: string;
}
