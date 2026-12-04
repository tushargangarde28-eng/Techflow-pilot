-- ============================================================================
-- Migration 0001: Extensions, Enums, Core Auth, Businesses & RBAC Tables
-- Hotel New Onkar - Smart POS & Management System
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Role & Domain Enums
DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM ('owner', 'manager', 'cashier');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.table_status AS ENUM ('available', 'occupied', 'reserved', 'bill_pending', 'cleaning');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.order_type AS ENUM ('dine_in', 'takeaway', 'parcel');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.order_status AS ENUM ('new', 'in_progress', 'ready', 'completed', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.payment_status AS ENUM ('unpaid', 'partial', 'paid', 'refunded');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.invoice_status AS ENUM ('draft', 'issued', 'partially_paid', 'paid', 'cancelled', 'refunded');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.payment_method AS ENUM ('cash', 'upi', 'card', 'other');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.billing_category AS ENUM ('food', 'liquor');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.inventory_movement_type AS ENUM (
    'opening',
    'purchase',
    'sale_deduction',
    'manual_addition',
    'manual_reduction',
    'wastage',
    'reversal'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Generic updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. profiles (1:1 with auth.users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  phone text,
  email text,
  avatar_url text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Auto-create profile when a new auth.users row is created
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email, phone)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(COALESCE(NEW.email, 'Staff'), '@', 1)),
    NEW.email,
    NEW.raw_user_meta_data->>'phone'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 2. businesses
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.businesses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  legal_name text,
  address_line text NOT NULL,
  village_city text NOT NULL DEFAULT 'Nimgaon Gangarda',
  district text NOT NULL DEFAULT 'Ahilyanagar',
  state text NOT NULL DEFAULT 'Maharashtra',
  country text NOT NULL DEFAULT 'India',
  pincode text,
  phone text,
  email text,
  gstin text,
  fssai_license text,
  excise_license text,
  currency_code text NOT NULL DEFAULT 'INR',
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_businesses_updated_at
  BEFORE UPDATE ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. business_members (Staff & Roles per business)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.business_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role public.app_role NOT NULL DEFAULT 'cashier',
  display_title text,
  is_active boolean NOT NULL DEFAULT true,
  invited_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_business_members_user_id ON public.business_members(user_id);
CREATE INDEX IF NOT EXISTS idx_business_members_business_role ON public.business_members(business_id, role);

CREATE TRIGGER trg_business_members_updated_at
  BEFORE UPDATE ON public.business_members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. role_permissions (Granular server-enforced permissions per role)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.role_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  permission_key text NOT NULL,
  description text,
  is_allowed boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, role, permission_key)
);

CREATE INDEX IF NOT EXISTS idx_role_permissions_lookup
  ON public.role_permissions(business_id, role, permission_key);

CREATE TRIGGER trg_role_permissions_updated_at
  BEFORE UPDATE ON public.role_permissions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. business_settings (Tax, invoice, printing & POS rules)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.business_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL UNIQUE REFERENCES public.businesses(id) ON DELETE CASCADE,
  invoice_prefix_food text NOT NULL DEFAULT 'HNO-F',
  invoice_prefix_liquor text NOT NULL DEFAULT 'HNO-L',
  invoice_prefix_combined text NOT NULL DEFAULT 'HNO',
  next_food_invoice_seq integer NOT NULL DEFAULT 1 CHECK (next_food_invoice_seq >= 1),
  next_liquor_invoice_seq integer NOT NULL DEFAULT 1 CHECK (next_liquor_invoice_seq >= 1),
  next_combined_invoice_seq integer NOT NULL DEFAULT 1 CHECK (next_combined_invoice_seq >= 1),
  next_order_seq integer NOT NULL DEFAULT 1 CHECK (next_order_seq >= 1),
  default_food_tax_percent numeric(5,2) NOT NULL DEFAULT 5.00 CHECK (default_food_tax_percent >= 0 AND default_food_tax_percent <= 100),
  default_liquor_tax_percent numeric(5,2) NOT NULL DEFAULT 0.00 CHECK (default_liquor_tax_percent >= 0 AND default_liquor_tax_percent <= 100),
  prices_include_tax boolean NOT NULL DEFAULT false,
  allow_combined_food_liquor_bill boolean NOT NULL DEFAULT true,
  receipt_paper_width_mm integer NOT NULL DEFAULT 80 CHECK (receipt_paper_width_mm IN (58, 80)),
  receipt_footer_note text DEFAULT 'Thank you for visiting Hotel New Onkar! Visit again.',
  enabled_payment_methods public.payment_method[] NOT NULL DEFAULT ARRAY['cash', 'upi', 'card', 'other']::public.payment_method[],
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_business_settings_updated_at
  BEFORE UPDATE ON public.business_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- Helper Security Definer Functions for RLS & RPCs
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_business_member(p_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.business_members bm
    JOIN public.profiles p ON p.id = bm.user_id
    WHERE bm.business_id = p_business_id
      AND bm.user_id = auth.uid()
      AND bm.is_active = true
      AND p.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_role(p_business_id uuid)
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT bm.role
  FROM public.business_members bm
  JOIN public.profiles p ON p.id = bm.user_id
  WHERE bm.business_id = p_business_id
    AND bm.user_id = auth.uid()
    AND bm.is_active = true
    AND p.is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_owner(p_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role(p_business_id) = 'owner'::public.app_role, false);
$$;

CREATE OR REPLACE FUNCTION public.has_permission(p_business_id uuid, p_permission_key text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN public.current_user_role(p_business_id) IS NULL THEN false
    WHEN public.current_user_role(p_business_id) = 'owner'::public.app_role THEN true
    ELSE COALESCE(
      (
        SELECT rp.is_allowed
        FROM public.role_permissions rp
        WHERE rp.business_id = p_business_id
          AND rp.role = public.current_user_role(p_business_id)
          AND rp.permission_key = p_permission_key
        LIMIT 1
      ),
      false
    )
  END;
$$;
