# Hotel New Onkar – Smart POS & Management System
## Production Deployment & Verification Guide

---

## 1. Supabase Database & Edge Function Setup

Run the SQL files in your **Supabase SQL Editor** (or via `supabase db push`) in exact numerical order:

1. `supabase/migrations/202612040001_init_core_and_auth.sql` — Auth, profiles, businesses, roles, permissions, settings
2. `supabase/migrations/202612040002_pos_schema.sql` — Tables, menu, orders, invoices, payments, inventory, recipes, expenses, audit_logs
3. `supabase/migrations/202612040003_rls_and_role_permissions.sql` — Row Level Security on all 25 tables
4. `supabase/migrations/202612040004_auth_and_staff_rpcs.sql` — Auth context & staff management RPCs
5. `supabase/migrations/202612040005_phase2_tables_orders_realtime.sql` — Realtime publication, table concurrency locks, order RPCs, dashboard RPC
6. `supabase/migrations/202612040006_starter_menu_items.sql` — Starter menu items (if empty)
7. `supabase/migrations/202612040007_phase3_menu_billing_payments.sql` — Menu management, atomic invoice generation, idempotent payments, refunds
8. `supabase/migrations/202612040008_phase4_inventory_recipes_purchases_expenses.sql` — Stock, recipes, auto-deduction, purchases, suppliers, expenses
9. `supabase/migrations/202612040009_phase5_reports_customers_audit.sql` — Server-side reports & customer management RPCs
10. `supabase/migrations/202612040010_owner_only_delete_rpcs.sql` — Owner-only soft deletes with audit logging
11. `supabase/migrations/202612040011_owner_delete_bills.sql` — Owner-only bill soft deletion & stock reversal
12. `supabase/migrations/202612040012_security_hardening_null_guards.sql` — `is_owner()` NULL-guard & `anon` RPC execution revocation

Then run:
- `supabase/seed.sql` — Hotel New Onkar business record, settings, permissions matrix, categories, and tables
- `supabase/seeds/hotel_new_onkar_menu.sql` — Full 67-item Restaurant & Bar menu (optional/recommended)

Deploy the Edge Function for Owner staff account creation:
```bash
npx supabase functions deploy create-staff-user
```

---

## 2. GitHub & Vercel Deployment (Web Dashboard)

1. **Push source to GitHub**:
   - Confirm `.env` and `.env.local` are **NOT** tracked (`git status` should never list them; `.gitignore` already excludes them).
   - Commit and push your repository to GitHub.

2. **Import into Vercel**:
   - Go to **Vercel → Add New → Project** and select your GitHub repository.
   - Framework Preset: **Vite** (already configured in `vercel.json`).
   - Build Command: `npm run build`
   - Output Directory: `dist`

3. **Configure Environment Variables in Vercel** (for **Production**, **Preview**, and **Development**):
   - `VITE_SUPABASE_URL` = your Supabase project URL (`https://<ref>.supabase.co`)
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = your Supabase publishable/anon key (**never** add `service_role` key here)
   - `VITE_APP_NAME` = `Hotel New Onkar POS`

4. **Update Supabase Auth Redirect URLs**:
   - In **Supabase Dashboard → Authentication → URL Configuration**, set **Site URL** to your Vercel production URL (e.g. `https://hotel-new-onkar-pos.vercel.app`) and add `https://*.vercel.app/**` to **Redirect URLs**.

5. **SPA Routing & Headers**:
   - `vercel.json` already routes all paths (`/(.*)`) to `/index.html` and sets `X-Content-Type-Options`, `X-Frame-Options`, and `Referrer-Policy`.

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
3. **Debug APK via CLI** (on Windows paths containing `&` / non-ASCII characters):
   ```powershell
   $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
   cd android
   java "-Dorg.gradle.appname=gradlew" -classpath "gradle\wrapper\gradle-wrapper.jar" org.gradle.wrapper.GradleWrapperMain assembleDebug --no-daemon
   ```
4. **Signed Release APK / AAB**:
   - In Android Studio: **Build → Generate Signed App Bundle / APK**, choose your keystore, and generate `.aab` (Play Store) or `.apk` (direct tablet/phone install).
   - Test on a physical Android phone:
     - Bottom navigation (`Home`, `Tables`, `Billing`, `Reports`, `More`)
     - Realtime sync with desktop web dashboard
     - Offline draft order creation & automatic reconnect sync
     - Bluetooth 58mm/80mm thermal printer pairing & receipt printing

---

## 4. Automated Test & Verification Commands

- **Unit, Security & Math Tests**:
  ```bash
  npm test
  ```
- **Typecheck, Lint & Production Build**:
  ```bash
  npm run typecheck && npm run lint && npm run build
  ```
- **Live Database Concurrency & Billing Accuracy Test** (with Owner credentials):
  ```powershell
  $env:POS_OWNER_EMAIL="owner@example.com"
  $env:POS_OWNER_PASSWORD="your-password"
  node scripts/verify-live-pos.mjs
  ```
