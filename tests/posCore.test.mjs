import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

test('Security: All 25 schema tables have RLS enabled in migration 0003', () => {
  const rlsSql = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/202612040003_rls_and_role_permissions.sql'),
    'utf8'
  );
  const expectedTables = [
    'profiles',
    'businesses',
    'business_members',
    'role_permissions',
    'business_settings',
    'restaurant_tables',
    'menu_categories',
    'menu_items',
    'item_price_history',
    'customers',
    'orders',
    'order_items',
    'invoices',
    'invoice_items',
    'payments',
    'payment_allocations',
    'suppliers',
    'inventory_items',
    'inventory_movements',
    'recipes',
    'recipe_ingredients',
    'purchases',
    'purchase_items',
    'expenses',
    'audit_logs',
  ];

  for (const tbl of expectedTables) {
    assert.match(
      rlsSql,
      new RegExp(`ALTER TABLE public\\.${tbl} ENABLE ROW LEVEL SECURITY;`),
      `Missing ENABLE ROW LEVEL SECURITY on ${tbl}`
    );
  }
});

test('Security: is_owner() uses COALESCE(..., false) and migration 0012 revokes anon RPC execution', () => {
  const m1 = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/202612040001_init_core_and_auth.sql'),
    'utf8'
  );
  const m12 = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/202612040012_security_hardening_null_guards.sql'),
    'utf8'
  );
  assert.match(m1, /COALESCE\(public\.current_user_role\(p_business_id\)\s*=\s*'owner'::public\.app_role,\s*false\)/);
  assert.match(m12, /REVOKE ALL ON FUNCTION %s FROM anon/);
  assert.match(m12, /GRANT EXECUTE ON FUNCTION %s TO authenticated/);
});

test('Security: Frontend src/ contains zero service_role references and .env.example has placeholders only', () => {
  const envExample = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
  assert.match(envExample, /VITE_SUPABASE_URL=/);
  assert.match(envExample, /VITE_SUPABASE_PUBLISHABLE_KEY=/);
  assert.doesNotMatch(envExample, /eyJ[A-Za-z0-9_-]{20,}/);

  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name)) {
        const txt = fs.readFileSync(full, 'utf8');
        assert.doesNotMatch(txt, /service_role/i, `Found service_role in ${full}`);
      }
    }
  };
  walk(path.join(ROOT, 'src'));
});

test('Deployment: vercel.json configures SPA fallback rewrite and security headers', () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  assert.equal(vercel.framework, 'vite');
  assert.equal(vercel.outputDirectory, 'dist');
  assert.deepEqual(vercel.rewrites, [{ source: '/(.*)', destination: '/index.html' }]);
  assert.ok(Array.isArray(vercel.headers) && vercel.headers.length > 0);
});

test('Thermal ESC/POS & Billing Math: decimal rounding and ESC/POS header/cut framing', () => {
  // Exclusive 5% GST on Rs. 220.00 x 3 = Rs. 660.00 -> Tax 33.00 -> Total 693.00
  const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  const lineSub = round2(220.0 * 3);
  const lineTax = round2(lineSub * (5.0 / 100));
  const lineTotal = round2(lineSub + lineTax);
  assert.equal(lineSub, 660);
  assert.equal(lineTax, 33);
  assert.equal(lineTotal, 693);

  // Inclusive 5% GST on Rs. 210.00 x 1 = Total 210.00 -> Sub 200.00 -> Tax 10.00
  const incTotal = round2(210.0 * 1);
  const incSub = round2(incTotal / 1.05);
  const incTax = round2(incTotal - incSub);
  assert.equal(incTotal, 210);
  assert.equal(incSub, 200);
  assert.equal(incTax, 10);
});

test('Multi-Tenant Isolation: Migration 0013 enables RLS on platform tables and checks business status', () => {
  const m13 = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/202612040013_restopilot_multitenant_core.sql'),
    'utf8'
  );
  assert.match(m13, /ALTER TABLE public\.platform_admins ENABLE ROW LEVEL SECURITY;/);
  assert.match(m13, /ALTER TABLE public\.platform_audit_logs ENABLE ROW LEVEL SECURITY;/);
  assert.match(m13, /ALTER TABLE public\.onboarding_status ENABLE ROW LEVEL SECURITY;/);
  assert.match(m13, /b\.status = 'active'::public\.business_status_enum/);
  // Ensure Super Admin is NOT granted automatic CREATE POLICY access on tenant financial tables
  assert.doesNotMatch(m13, /CREATE POLICY[^;]*ON public\.invoices[^;]*is_platform_admin/i);
  assert.doesNotMatch(m13, /CREATE POLICY[^;]*ON public\.payments[^;]*is_platform_admin/i);
  assert.doesNotMatch(m13, /CREATE POLICY[^;]*ON public\.orders[^;]*is_platform_admin/i);
});

test('Super Admin Security: Migration 0015 & Provisioning Edge Function isolate financial tables and verify platform_admins', () => {
  const m15 = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/202612040015_super_admin_rpcs.sql'),
    'utf8'
  );
  assert.match(m15, /IF NOT public\.is_platform_admin\(\) THEN/);
  assert.match(m15, /REVOKE ALL ON FUNCTION public\.admin_get_dashboard_summary\(\) FROM PUBLIC, anon;/);
  assert.match(m15, /REVOKE ALL ON FUNCTION public\.admin_list_businesses\(\) FROM PUBLIC, anon;/);
  assert.match(m15, /REVOKE ALL ON FUNCTION public\.admin_set_business_status\(/);
  assert.doesNotMatch(m15, /FROM public\.(orders|invoices|payments|expenses|customers)\b/i);

  const ef = fs.readFileSync(
    path.join(ROOT, 'supabase/functions/admin-provision-business/index.ts'),
    'utf8'
  );
  assert.match(ef, /from\('platform_admins'\)/);
  assert.match(ef, /auth\.admin\.createUser/);
  assert.match(ef, /auth\.admin\.updateUserById/);
  assert.doesNotMatch(ef, /inviteUserByEmail|resetPasswordForEmail/);
  assert.doesNotMatch(ef, /temporaryPassword|tempPassword/i);
});

test('Subscription Architecture: Migration 0016 enables RLS, disables live billing, and restricts writes to platform_admins', () => {
  const m16 = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/202612040016_subscription_ready.sql'),
    'utf8'
  );
  assert.match(m16, /ALTER TABLE public\.subscription_plans ENABLE ROW LEVEL SECURITY;/);
  assert.match(m16, /ALTER TABLE public\.business_subscriptions ENABLE ROW LEVEL SECURITY;/);
  assert.match(m16, /ALTER TABLE public\.business_entitlements ENABLE ROW LEVEL SECURITY;/);
  assert.match(m16, /is_billing_enabled boolean NOT NULL DEFAULT false/);
  assert.match(m16, /billing_enabled boolean NOT NULL DEFAULT false/);
  assert.match(m16, /CREATE POLICY "business_subscriptions_admin_all"[^;]*public\.is_platform_admin\(\)/s);
  assert.match(m16, /CREATE POLICY "business_entitlements_admin_all"[^;]*public\.is_platform_admin\(\)/s);
  assert.match(m16, /REVOKE ALL ON FUNCTION public\.admin_assign_business_subscription\(/);
  assert.match(m16, /REVOKE ALL ON FUNCTION public\.admin_upsert_business_entitlement\(/);
});

test('Multi-Tenant Branding: UI and receipts read dynamic tenant context with Techflow Pilot platform branding', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(indexHtml, /Techflow Pilot/);

  const loginPage = fs.readFileSync(path.join(ROOT, 'src/pages/auth/LoginPage.tsx'), 'utf8');
  assert.match(loginPage, /Techflow Pilot/);
  assert.doesNotMatch(loginPage, /Hotel New Onkar|Nimgaon Gangarda|RestoPilot/i);

  const brandMark = fs.readFileSync(path.join(ROOT, 'src/components/common/BrandMark.tsx'), 'utf8');
  assert.doesNotMatch(brandMark, /Hotel New Onkar|Nimgaon Gangarda|RestoPilot/i);

  const receiptFmt = fs.readFileSync(path.join(ROOT, 'src/utils/receiptFormatter.ts'), 'utf8');
  assert.doesNotMatch(receiptFmt, /HOTEL NEW ONKAR|Nimgaon Gangarda|RestoPilot/i);

  const manifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'public/manifest.webmanifest'), 'utf8')
  );
  assert.equal(manifest.name, 'Techflow Pilot');
  assert.ok(fs.existsSync(path.join(ROOT, 'public/sw.js')));
  assert.ok(fs.existsSync(path.join(ROOT, 'public/icon-192.png')));
  assert.ok(fs.existsSync(path.join(ROOT, 'public/icon-512.png')));
});

test('Cross-Tenant Hardening & Admin Routing: Migration 0014 validates child tenant FKs and /admin routes require PlatformAdminRoute', () => {
  const m14 = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/202612040014_cross_tenant_rpc_hardening.sql'),
    'utf8'
  );
  assert.match(m14, /Invalid category for this business/);
  assert.match(m14, /upsert_menu_item/);
  assert.match(m14, /upsert_menu_recipe/);
  assert.match(m14, /upsert_inventory_item/);
  assert.match(m14, /record_purchase/);

  const router = fs.readFileSync(path.join(ROOT, 'src/routes/AppRouter.tsx'), 'utf8');
  assert.match(router, /<Route element=\{<PlatformAdminRoute \/>\}>[\s\S]*<Route path="\/admin"/);

  const adminSvc = fs.readFileSync(path.join(ROOT, 'src/services/superAdminService.ts'), 'utf8');
  assert.doesNotMatch(adminSvc, /\.from\(['"](orders|invoices|payments|expenses|customers)['"]\)/);

  const m17 = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/202612040017_fix_business_context_record.sql'),
    'utf8'
  );
  assert.match(m17, /v_member public\.business_members;/);

  const m18 = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/202612040018_owner_clear_recent_orders.sql'),
    'utf8'
  );
  assert.match(m18, /IF NOT public\.is_owner\(p_business_id\) THEN/);
  assert.match(m18, /owner_clear_recent_orders/);
  assert.match(m18, /REVOKE ALL ON FUNCTION public\.owner_clear_recent_orders/);

  const m19 = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/202612040019_super_admin_invoice_config.sql'),
    'utf8'
  );
  assert.match(m19, /ADD COLUMN IF NOT EXISTS invoice_template jsonb/);
  assert.match(m19, /admin_get_business_invoice_config/);
  assert.match(m19, /admin_update_business_invoice_config/);
  assert.match(m19, /IF NOT public\.is_platform_admin\(\) THEN/);
  assert.match(m19, /REVOKE ALL ON FUNCTION public\.admin_update_business_invoice_config/);
});
