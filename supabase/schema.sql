-- ==============================================================================
-- ASTROWORLD — Core Production Supabase PostgreSQL Schema & Security Policies
--
-- Unified schema for the AstroWorld Vedic Astrology Platform:
--   1. Extensions
--   2. Core Astrology Tables (profiles, kundli_charts, user_bookmarks, audit_logs)
--   3. Strong Check Constraints (coordinate boundaries, time, date sanity)
--   4. High-Performance Query Indexes
--   5. Row Level Security (RLS) Policies on EVERY table
--   6. Automated Triggers (User Provisioning & Timestamp Maintenance)
-- ==============================================================================

BEGIN;

-- 1. Enable Required Extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ==============================================================================
-- 2. USER PROFILES TABLE (Mirrors and extends auth.users)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT,
  phone TEXT,
  avatar_url TEXT,
  birth_date DATE,
  birth_time TIME,
  birth_place TEXT,
  latitude NUMERIC(9, 6) CHECK (latitude IS NULL OR (latitude >= -90.0 AND latitude <= 90.0)),
  longitude NUMERIC(9, 6) CHECK (longitude IS NULL OR (longitude >= -180.0 AND longitude <= 180.0)),
  timezone TEXT DEFAULT 'Asia/Kolkata',
  preferred_chart_style TEXT DEFAULT 'NORTH_INDIAN' CHECK (preferred_chart_style IN ('NORTH_INDIAN', 'SOUTH_INDIAN', 'EAST_INDIAN')),
  preferred_ayanamsa TEXT DEFAULT 'LAHIRI' CHECK (preferred_ayanamsa IN ('LAHIRI', 'RAMAN', 'KRISHNAMURTI', 'FAGAN_BRADLEY', 'TROPICAL')),
  created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- ==============================================================================
-- 3. SAVED KUNDLI BIRTH CHARTS TABLE
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.kundli_charts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  year INTEGER NOT NULL CHECK (year >= 1800 AND year <= 2200),
  month INTEGER NOT NULL CHECK (month >= 1 AND month <= 12),
  day INTEGER NOT NULL CHECK (day >= 1 AND day <= 31),
  hour INTEGER NOT NULL CHECK (hour >= 0 AND hour <= 23),
  minute INTEGER NOT NULL CHECK (minute >= 0 AND minute <= 59),
  second INTEGER DEFAULT 0 CHECK (second >= 0 AND second <= 59),
  latitude NUMERIC(9, 6) NOT NULL CHECK (latitude >= -90.0 AND latitude <= 90.0),
  longitude NUMERIC(9, 6) NOT NULL CHECK (longitude >= -180.0 AND longitude <= 180.0),
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  city_name TEXT,
  gender TEXT DEFAULT 'male' CHECK (gender IN ('male', 'female', 'other')),
  notes TEXT,
  chart_style TEXT DEFAULT 'NORTH_INDIAN' CHECK (chart_style IN ('NORTH_INDIAN', 'SOUTH_INDIAN', 'EAST_INDIAN')),
  is_primary BOOLEAN DEFAULT false,
  calculation_metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- ==============================================================================
-- 4. USER ASTROLOGICAL BOOKMARKS TABLE (Yogas, Dasha Windows, Research)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.user_bookmarks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'GENERAL' CHECK (category IN ('GENERAL', 'YOGA', 'DASHA', 'TRANSIT', 'VARGA', 'RESEARCH', 'MEDICINE_REMEDY')),
  title TEXT NOT NULL,
  description TEXT,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- ==============================================================================
-- 5. SECURITY AUDIT LOGS TABLE (Access & Calculation Trail)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  ip_address TEXT,
  user_agent TEXT,
  details JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- ==============================================================================
-- INDEXES
-- ==============================================================================
CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);
CREATE INDEX IF NOT EXISTS idx_kundli_charts_user_id ON public.kundli_charts(user_id);
CREATE INDEX IF NOT EXISTS idx_kundli_charts_user_primary ON public.kundli_charts(user_id, is_primary) WHERE is_primary = true;
CREATE INDEX IF NOT EXISTS idx_kundli_charts_created_at ON public.kundli_charts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_bookmarks_user_id ON public.user_bookmarks(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_user ON public.audit_logs(user_id, created_at DESC);

-- ==============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ==============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kundli_charts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own" ON public.profiles FOR SELECT USING (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own" ON public.profiles FOR INSERT WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles FOR UPDATE USING (auth.uid() = id);

DROP POLICY IF EXISTS "charts_select_own" ON public.kundli_charts;
CREATE POLICY "charts_select_own" ON public.kundli_charts FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "charts_insert_own" ON public.kundli_charts;
CREATE POLICY "charts_insert_own" ON public.kundli_charts FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "charts_update_own" ON public.kundli_charts;
CREATE POLICY "charts_update_own" ON public.kundli_charts FOR UPDATE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "charts_delete_own" ON public.kundli_charts;
CREATE POLICY "charts_delete_own" ON public.kundli_charts FOR DELETE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "bookmarks_select_own" ON public.user_bookmarks;
CREATE POLICY "bookmarks_select_own" ON public.user_bookmarks FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "bookmarks_insert_own" ON public.user_bookmarks;
CREATE POLICY "bookmarks_insert_own" ON public.user_bookmarks FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "bookmarks_delete_own" ON public.user_bookmarks;
CREATE POLICY "bookmarks_delete_own" ON public.user_bookmarks FOR DELETE USING (auth.uid() = user_id);

REVOKE ALL ON TABLE public.audit_logs FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE
    public.profiles,
    public.kundli_charts,
    public.user_bookmarks,
    public.audit_logs
TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    public.profiles,
    public.kundli_charts,
    public.user_bookmarks
TO authenticated;

-- Anonymous profile reads are intentionally disabled. Authenticated users retain their own-row RLS policy.
REVOKE SELECT ON TABLE public.profiles FROM anon;

-- ==============================================================================
-- DATABASE TRIGGERS & AUTOMATION
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, avatar_url)
  VALUES (
    new.id,
    new.email,
    COALESCE(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data->>'avatar_url'
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    full_name = COALESCE(EXCLUDED.full_name, public.profiles.full_name),
    updated_at = timezone('utc'::text, now());
  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();

CREATE OR REPLACE FUNCTION public.handle_profile_deleted()
RETURNS trigger AS $$
BEGIN
  DELETE FROM auth.users WHERE id = old.id;
  RETURN old;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';

DROP TRIGGER IF EXISTS on_profile_deleted ON public.profiles;
CREATE TRIGGER on_profile_deleted
  AFTER DELETE ON public.profiles
  FOR EACH ROW EXECUTE PROCEDURE public.handle_profile_deleted();

CREATE OR REPLACE FUNCTION public.handle_auth_user_deleted()
RETURNS trigger AS $$
BEGIN
  DELETE FROM public.profiles WHERE id = old.id;
  RETURN old;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';

DROP TRIGGER IF EXISTS on_auth_user_deleted ON auth.users;
CREATE TRIGGER on_auth_user_deleted
  BEFORE DELETE ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_auth_user_deleted();

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger AS $$
BEGIN
  new.updated_at = timezone('utc'::text, now());
  RETURN new;
END;
$$ LANGUAGE plpgsql SET search_path = '';

DROP TRIGGER IF EXISTS update_profiles_modtime ON public.profiles;
CREATE TRIGGER update_profiles_modtime
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE PROCEDURE public.set_updated_at();

DROP TRIGGER IF EXISTS update_kundli_charts_modtime ON public.kundli_charts;
CREATE TRIGGER update_kundli_charts_modtime
  BEFORE UPDATE ON public.kundli_charts
  FOR EACH ROW EXECUTE PROCEDURE public.set_updated_at();

NOTIFY pgrst, 'reload schema';

COMMIT;
