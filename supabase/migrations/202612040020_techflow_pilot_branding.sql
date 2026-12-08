-- ============================================================================
-- Migration 0020: Techflow Pilot Platform Plan Branding Update
-- Updates subscription catalog label to Techflow Pilot without altering tenant data.
-- ============================================================================

UPDATE public.subscription_plans
SET
  name = 'Techflow Pilot Early Access (Free)',
  updated_at = now()
WHERE plan_code = 'early_access';
