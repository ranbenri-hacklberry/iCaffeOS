-- UNAPPLIED — needs Ran's approval + backup.
-- Chapter 10 seating onboarding: seating zones (rooms: inside/terrace/garden/bar), tables, seats and the
-- floor-plan approval record. Table codes are unique across the whole business (all zones).
-- Table QR stickers encode only ICAFFE-TABLE:1:<business_id>:<dining_tables.client_id>:<code> (no secrets);
-- no column is needed for them.
-- The in-app floor-plan editor is the geometric source of truth (units: centimetres, room origin top-left).
-- Additive only: new tables, functions and policies; no UPDATE/DELETE of existing rows, no change to existing
-- tables (orders.table_id is NOT added here; that link is a separate, later migration).
-- Rollback: frontend_source/supabase/migrations_down/20261204120000_floor_rooms_tables_seats.down.sql

SET lock_timeout = '5s';

-- Authorization helpers (owner/manager/admin of the business, or super admin)
CREATE FUNCTION public.floor_is_member(p_business_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_business_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.employees e
    WHERE e.auth_user_id = auth.uid() AND (e.is_super_admin IS TRUE OR e.business_id = p_business_id)
  );
$$;

CREATE FUNCTION public.floor_can_edit(p_business_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_business_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.employees e
    WHERE e.auth_user_id = auth.uid()
      AND (e.is_super_admin IS TRUE
           OR (e.business_id = p_business_id
               AND (e.is_admin IS TRUE OR lower(coalesce(e.access_level, '')) IN ('owner', 'manager', 'admin'))))
  );
$$;

REVOKE ALL ON FUNCTION public.floor_is_member(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.floor_can_edit(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.floor_is_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.floor_can_edit(uuid) TO authenticated;

CREATE TABLE public.floor_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  client_id text NOT NULL,                       -- id used by the editor
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 40),
  kind text NOT NULL DEFAULT 'inside' CHECK (kind IN ('inside', 'terrace', 'garden', 'bar', 'other')),  -- seating zone
  style_photo_ref text CHECK (style_photo_ref IS NULL OR style_photo_ref ~ '^[a-z0-9_]{1,64}$'),     -- local file id only, never a URL
  length_cm integer NOT NULL CHECK (length_cm BETWEEN 200 AND 5000),
  width_cm integer NOT NULL CHECK (width_cm BETWEEN 200 AND 5000),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, client_id)
);

CREATE TABLE public.dining_tables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  room_id uuid NOT NULL REFERENCES public.floor_rooms(id) ON DELETE CASCADE,
  client_id text NOT NULL,
  code text NOT NULL CHECK (code ~ '^[A-Za-z0-9א-ת][A-Za-z0-9א-ת \-]{0,11}$'),
  shape text NOT NULL CHECK (shape IN ('round', 'rect')),
  width_cm integer NOT NULL CHECK (width_cm BETWEEN 40 AND 400),
  depth_cm integer NOT NULL CHECK (depth_cm BETWEEN 40 AND 400),
  rotation_deg smallint NOT NULL DEFAULT 0 CHECK (rotation_deg IN (0, 90)),
  center_x_cm integer NOT NULL CHECK (center_x_cm >= 0),
  center_y_cm integer NOT NULL CHECK (center_y_cm >= 0),
  seats smallint NOT NULL CHECK (seats BETWEEN 1 AND 20),
  source text NOT NULL DEFAULT 'editor' CHECK (source IN ('editor', 'homography', 'manual')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (shape <> 'round' OR width_cm = depth_cm),
  UNIQUE (business_id, client_id)
);
-- table codes are unique per business, case-insensitive, across all rooms
CREATE UNIQUE INDEX dining_tables_business_code_uq ON public.dining_tables (business_id, lower(code)) WHERE is_active;
CREATE INDEX dining_tables_room_idx ON public.dining_tables (room_id);

CREATE TABLE public.dining_seats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  table_id uuid NOT NULL REFERENCES public.dining_tables(id) ON DELETE CASCADE,
  seat_no smallint NOT NULL CHECK (seat_no BETWEEN 1 AND 20),
  x_cm integer NOT NULL,
  y_cm integer NOT NULL,
  UNIQUE (table_id, seat_no)
);

-- One record per approval of the layout (and optional calibration data of a photo, for the later homography path).
CREATE TABLE public.floor_layout_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  layout_hash text NOT NULL CHECK (layout_hash ~ '^[0-9a-f]{8,64}$'),
  approved_by text NOT NULL CHECK (length(btrim(approved_by)) > 0),
  approved_by_auth uuid DEFAULT auth.uid(),
  approved_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL DEFAULT 'editor' CHECK (source IN ('editor', 'homography')),
  -- optional photo calibration (no pixels): 4 image points [[x,y]x4] and the room dims they map to
  calibration jsonb CHECK (calibration IS NULL OR (jsonb_typeof(calibration) = 'object' AND NOT calibration ? 'image' AND NOT calibration ? 'pixels' AND NOT calibration ? 'base64')),
  style_photo_ref text CHECK (style_photo_ref IS NULL OR style_photo_ref ~ '^[a-z0-9_]{1,64}$')  -- local file id only, never a URL
);
CREATE INDEX floor_layout_approvals_business_idx ON public.floor_layout_approvals (business_id, approved_at DESC);

ALTER TABLE public.floor_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dining_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dining_seats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.floor_layout_approvals ENABLE ROW LEVEL SECURITY;

CREATE POLICY floor_rooms_select ON public.floor_rooms FOR SELECT TO authenticated USING (public.floor_is_member(business_id));
CREATE POLICY floor_rooms_write ON public.floor_rooms FOR ALL TO authenticated USING (public.floor_can_edit(business_id)) WITH CHECK (public.floor_can_edit(business_id));
CREATE POLICY dining_tables_select ON public.dining_tables FOR SELECT TO authenticated USING (public.floor_is_member(business_id));
CREATE POLICY dining_tables_write ON public.dining_tables FOR ALL TO authenticated USING (public.floor_can_edit(business_id)) WITH CHECK (public.floor_can_edit(business_id));
CREATE POLICY dining_seats_select ON public.dining_seats FOR SELECT TO authenticated USING (public.floor_is_member(business_id));
CREATE POLICY dining_seats_write ON public.dining_seats FOR ALL TO authenticated USING (public.floor_can_edit(business_id)) WITH CHECK (public.floor_can_edit(business_id));
CREATE POLICY floor_layout_approvals_select ON public.floor_layout_approvals FOR SELECT TO authenticated USING (public.floor_is_member(business_id));
CREATE POLICY floor_layout_approvals_insert ON public.floor_layout_approvals FOR INSERT TO authenticated WITH CHECK (public.floor_can_edit(business_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.floor_rooms, public.dining_tables, public.dining_seats TO authenticated;
GRANT SELECT, INSERT ON public.floor_layout_approvals TO authenticated;
