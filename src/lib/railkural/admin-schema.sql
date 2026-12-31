-- RailKural Admin Control Center Schema
-- Apply via ensureAdminSchema() once DATABASE_URL is configured for the target Neon branch.
-- Ensure DATABASE_URL and NEON_AUTH_BASE_URL belong to matching Neon resources for that environment.
-- Do not apply to production without separate approval.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS trains (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  train_number VARCHAR(6) NOT NULL UNIQUE CHECK (train_number ~ '^[0-9]{4,6}$'),
  name VARCHAR(120) NOT NULL,
  origin VARCHAR(100) NOT NULL,
  destination VARCHAR(100) NOT NULL,
  via JSONB NOT NULL DEFAULT '[]'::jsonb,
  departs VARCHAR(10) NOT NULL DEFAULT '--:--',
  arrives VARCHAR(10) NOT NULL DEFAULT '--:--',
  platform SMALLINT CHECK (platform IS NULL OR (platform >= 1 AND platform <= 12)),
  coaches JSONB NOT NULL DEFAULT '[]'::jsonb,
  status VARCHAR(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trains_status ON trains (status);
CREATE INDEX IF NOT EXISTS idx_trains_number ON trains (train_number);

CREATE TABLE IF NOT EXISTS website_settings (
  id VARCHAR(32) PRIMARY KEY,
  website_name VARCHAR(80) NOT NULL DEFAULT 'RailKural',
  website_tagline VARCHAR(160) NOT NULL DEFAULT 'The Voice of Every Station',
  maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
  public_website_notice VARCHAR(500) NOT NULL DEFAULT '',
  default_display_mode VARCHAR(8) NOT NULL DEFAULT '3d' CHECK (default_display_mode IN ('3d', '2d')),
  public_website_status VARCHAR(24) NOT NULL DEFAULT 'operational' CHECK (public_website_status IN ('operational', 'degraded', 'maintenance')),
  feature_flags JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by VARCHAR(254),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL DEFAULT 1
);

ALTER TABLE website_settings ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS advertisements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(120) NOT NULL,
  format VARCHAR(16) NOT NULL CHECK (format IN ('scrolling', 'floating', 'banner')),
  status VARCHAR(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'active', 'inactive')),
  content_text VARCHAR(500) NOT NULL DEFAULT '',
  image_url VARCHAR(1000),
  click_url VARCHAR(1000),
  placement VARCHAR(24) NOT NULL DEFAULT 'top' CHECK (placement IN ('top', 'bottom', 'bottom-right', 'bottom-left', 'inline')),
  scroll_speed SMALLINT NOT NULL DEFAULT 60 CHECK (scroll_speed >= 10 AND scroll_speed <= 200),
  dismissible BOOLEAN NOT NULL DEFAULT TRUE,
  display_frequency VARCHAR(24) NOT NULL DEFAULT 'once_per_session' CHECK (display_frequency IN ('once_per_session', 'daily', 'always')),
  display_duration_sec SMALLINT NOT NULL DEFAULT 10 CHECK (display_duration_sec >= 3 AND display_duration_sec <= 120),
  priority SMALLINT NOT NULL DEFAULT 50 CHECK (priority >= 1 AND priority <= 100),
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_advertisements_status ON advertisements (status, priority DESC);
CREATE INDEX IF NOT EXISTS idx_advertisements_schedule ON advertisements (starts_at, ends_at);

CREATE TABLE IF NOT EXISTS website_announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(140) NOT NULL,
  content VARCHAR(1000) NOT NULL,
  notice_type VARCHAR(24) NOT NULL DEFAULT 'service_update' CHECK (notice_type IN ('maintenance', 'service_update', 'new_feature', 'important_alert', 'temporary')),
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  published BOOLEAN NOT NULL DEFAULT FALSE,
  dismissible BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_website_announcements_published ON website_announcements (published, starts_at, ends_at);

CREATE TABLE IF NOT EXISTS admin_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_email VARCHAR(254) NOT NULL,
  action VARCHAR(80) NOT NULL,
  resource_type VARCHAR(48) NOT NULL,
  resource_id VARCHAR(128),
  summary VARCHAR(300) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_activity_logs_created_at ON admin_activity_logs (created_at DESC);
