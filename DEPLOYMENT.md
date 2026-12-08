# Techflow Pilot – Multi-Tenant Restaurant & Bar POS SaaS
## Production Deployment, Migration & Verification Guide

> **Tagline:** Run Your Restaurant Smarter.  
> **First Founding Tenant:** Hotel New Onkar (`11111111-1111-4111-8111-111111111111`)

---

## 1. Supabase Database Migrations & Edge Functions

Run the SQL migrations in your **Supabase SQL Editor** (or via `supabase db push`) in exact numerical order:

1. `supabase/migrations/202612040001_init_core_and_auth.sql` — Auth, profiles, businesses, roles, permissions, settings
2. `supabase/migrations/202612040002_pos_schema.sql` — Tenant operational tables (`business_id NOT NULL` on all tables)
3. `supabase/migrations/202612040003_rls_and_role_permissions.sql` — Row Level Security across all 25 core tables
4. `supabase/migrations/202612040004_auth_and_staff_rpcs.sql` — Auth context & staff management RPCs
5. `supabase/migrations/202612040005_phase2_tables_orders_realtime.sql` — Realtime publication, table concurrency locks, order RPCs, dashboard RPC
6. `supabase/migrations/202612040006_starter_menu_items.sql` — Starter menu items
7. `supabase/migrations/202612040007_phase3_menu_billing_payments.sql` — Menu management, atomic invoice generation, idempotent payments, refunds
8. `supabase/migrations/202612040008_phase4_inventory_recipes_purchases_expenses.sql` — Stock, recipes, auto-deduction, purchases, suppliers, expenses
9. `supabase/migrations/202612040009_phase5_reports_customers_audit.sql` — Server-side reports & customer management RPCs
10. `supabase/migrations/202612040010_owner_only_delete_rpcs.sql` — Owner-only soft deletes with audit logging
11. `supabase/migrations/202612040011_owner_delete_bills.sql` — Owner-only bill soft deletion & stock reversal
12. `supabase/migrations/202612040012_security_hardening_null_guards.sql` — `is_owner()` NULL-guard & `anon` RPC execution revocation
13. `supabase/migrations/202612040013_restopilot_multitenant_core.sql` — SaaS `businesses` extensions, `platform_admins`, `platform_audit_logs`, `onboarding_status`, active-business RLS checks, `provision_tenant_defaults()`
14. `supabase/migrations/202612040014_cross_tenant_rpc_hardening.sql` — Cross-tenant FK validation inside menu/recipe/inventory/purchase RPCs
15. `supabase/migrations/202612040015_super_admin_rpcs.sql` — Control-plane RPCs (`admin_*`) & `business-logos` storage bucket
16. `supabase/migrations/202612040016_subscription_ready.sql` — Pre-billing subscription catalog, `business_subscriptions`, `business_entitlements`, Hotel New Onkar founding backfill
17. `supabase/migrations/202612040017_fix_business_context_record.sql` — Hotfix typing `v_member` cleanly as `public.business_members` in `get_my_business_context()`
18. `supabase/migrations/202612040018_owner_clear_recent_orders.sql` — Fix `owner_delete_order` deleted-bill check & add Owner-only `owner_clear_recent_orders()` RPC
19. `supabase/migrations/202612040019_super_admin_invoice_config.sql` — Per-hotel `invoice_template` JSONB configuration, extended invoice snapshots, and Super Admin invoice editor RPCs
20. `supabase/migrations/202612040020_techflow_pilot_branding.sql` — Update default early-access subscription plan title to Techflow Pilot

Then run (if bootstrapping a fresh database):
- `supabase/seed.sql` — Hotel New Onkar business record, settings, permissions matrix, categories, and tables
- `supabase/seeds/hotel_new_onkar_menu.sql` — Full 67-item Restaurant & Bar menu (optional/recommended)

Bootstrap your Platform Super Admin account (replace `<USER_UUID>` with your `auth.users.id`):
```sql
INSERT INTO public.platform_admins (user_id, is_active, notes)
VALUES ('<USER_UUID>', true, 'Primary Techflow Pilot Platform Super Admin')
ON CONFLICT (user_id) DO UPDATE SET is_active = true, updated_at = now();
```

Deploy both Supabase Edge Functions:
```bash
npx supabase functions deploy create-staff-user
npx supabase functions deploy admin-provision-business
```

---

## 2. GitHub & Vercel Deployment (Web SaaS Dashboard)

1. **Push source to GitHub**:
   - Confirm `.env` and `.env.local` are **NOT** tracked (`git status` must never list them; `.gitignore` excludes them).
   - Commit and push your repository to GitHub.

2. **Import into Vercel**:
   - **Vercel → Add New → Project** → select your repository.
   - Framework Preset: **Vite** (`vercel.json` is preconfigured).
   - Build Command: `npm run build` | Output Directory: `dist`.

3. **Environment Variables in Vercel** (**Production**, **Preview**, **Development**):
   - `VITE_SUPABASE_URL` = your Supabase project URL (`https://<ref>.supabase.co`)
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = your Supabase publishable/anon key (**never** expose `service_role` in frontend env vars)
   - `VITE_APP_NAME` = `Techflow Pilot`

4. **Supabase Auth Redirect URLs**:
   - In **Supabase Dashboard → Authentication → URL Configuration**, set **Site URL** to your production domain and add `https://*.vercel.app/**` (plus `http://localhost:5173/login` for local testing) to **Redirect URLs** so owner invitations and password recovery links resolve properly.

---

## 3. Android APK / AAB Build (Capacitor + Android Studio)

1. Sync latest web build into Android:
   ```bash
   npm run cap:sync
   ```
2. Open in Android Studio:
   ```bash
   npm run cap:open
   ```
3. **Debug APK via CLI** (safe for Windows workspace paths):
   ```powershell
   $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
   cd android
   java "-Dorg.gradle.appname=gradlew" -classpath "gradle\wrapper\gradle-wrapper.jar" org.gradle.wrapper.GradleWrapperMain assembleDebug --no-daemon
   ```

---

## 4. Automated Verification & Two-Tenant Isolation Testing

- **Unit, Security, Subscription & Multi-Tenant Architecture Tests**:
  ```bash
  npm test
  ```
- **Typecheck, Lint & Production Build**:
  ```bash
  npm run typecheck && npm run lint && npm run build
  ```
- **Live Anonymous RLS Verification**:
  ```bash
  node scripts/verify-live-pos.mjs
  ```
- **Live Two-Tenant Cross-Isolation + Super Admin Financial Isolation Test**:
  ```powershell
  $env:TENANT_A_EMAIL="owner-a@example.com"
  $env:TENANT_A_PASSWORD="password-a"
  $env:TENANT_B_EMAIL="owner-b@example.com"
  $env:TENANT_B_PASSWORD="password-b"
  $env:SUPER_ADMIN_EMAIL="superadmin@example.com"
  $env:SUPER_ADMIN_PASSWORD="password-sa"
  node scripts/verify-live-pos.mjs
  ```
- **Live Authenticated POS Concurrency & Billing Accuracy Test**:
  ```powershell
  $env:POS_OWNER_EMAIL="owner@example.com"
  $env:POS_OWNER_PASSWORD="your-password"
  node scripts/verify-live-pos.mjs
  ```
