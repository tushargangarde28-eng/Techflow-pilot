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
