/**
 * Live End-to-End Database, Multi-Tenant Isolation, Concurrency & Billing Verification
 * Techflow Pilot SaaS Platform (Hotel New Onkar & Multi-Tenant POS)
 *
 * Usage (anonymous RLS checks only):
 *   node scripts/verify-live-pos.mjs
 *
 * Usage (authenticated POS concurrency & billing suite):
 *   POS_OWNER_EMAIL=... POS_OWNER_PASSWORD=... node scripts/verify-live-pos.mjs
 *
 * Usage (two-tenant cross-isolation & Super Admin isolation suite):
 *   TENANT_A_EMAIL=... TENANT_A_PASSWORD=... TENANT_B_EMAIL=... TENANT_B_PASSWORD=... node scripts/verify-live-pos.mjs
 *   (Optional: SUPER_ADMIN_EMAIL=... SUPER_ADMIN_PASSWORD=...)
 */

import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(
  fs
    .readFileSync('.env', 'utf8')
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    })
);

const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) {
  console.error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY in .env');
  process.exit(1);
}

const anonClient = createClient(url, key);

async function runAnonSecurityChecks() {
  console.log('1) Running anonymous RLS & RPC boundary checks...');
  const protectedTables = [
    'profiles',
    'businesses',
    'business_members',
    'role_permissions',
    'business_settings',
    'restaurant_tables',
    'menu_items',
    'orders',
    'invoices',
    'payments',
    'inventory_items',
    'expenses',
    'audit_logs',
  ];

  for (const tbl of protectedTables) {
    const { data, error } = await anonClient.from(tbl).select('id').limit(1);
    assert.equal((data ?? []).length, 0, `Anon read leaked rows from ${tbl}: ${error?.message}`);
  }
  console.log(`   PASS: All ${protectedTables.length} core tables blocked for unauthenticated reads.`);

  const saasTables = [
    { table: 'platform_admins', col: 'id' },
    { table: 'platform_audit_logs', col: 'id' },
    { table: 'onboarding_status', col: 'business_id' },
    { table: 'subscription_plans', col: 'id' },
    { table: 'business_subscriptions', col: 'id' },
    { table: 'business_entitlements', col: 'id' },
  ];

  let blockedSaas = 0;
  let pendingSaas = 0;
  for (const { table: tbl, col } of saasTables) {
    const { data, error } = await anonClient.from(tbl).select(col).limit(1);
    if (error && (error.code === '42P01' || error.message?.includes('does not exist'))) {
      pendingSaas += 1;
      continue;
    }
    assert.equal((data ?? []).length, 0, `Anon read leaked rows from SaaS table ${tbl}: ${error?.message}`);
    blockedSaas += 1;
  }
  console.log(
    `   PASS: SaaS control/subscription RLS blocked ${blockedSaas} applied tables (${pendingSaas} pending migration 0013–0016).`
  );
}

async function runAuthenticatedSuite() {
  const email = process.env.POS_OWNER_EMAIL;
  const password = process.env.POS_OWNER_PASSWORD;
  if (!email || !password) {
    console.log('2) Skipping authenticated DB concurrency/billing scenarios (POS_OWNER_EMAIL / POS_OWNER_PASSWORD not supplied).');
    return;
  }

  console.log('2) Running authenticated end-to-end DB, Concurrency & Billing Accuracy tests...');
  const ownerClient = createClient(url, key);
  const { error: loginErr } = await ownerClient.auth.signInWithPassword({ email, password });
  assert.ifError(loginErr);

  const { data: ctx, error: ctxErr } = await ownerClient.rpc('get_my_business_context');
  assert.ifError(ctxErr);
  assert.ok(ctx?.business?.id, 'Owner must have an active business');
  assert.equal(ctx.membership.role, 'owner');
  const bizId = ctx.business.id;

  // Pick an available table & menu item
  const { data: tables } = await ownerClient
    .from('restaurant_tables')
    .select('*')
    .eq('business_id', bizId)
    .eq('status', 'available')
    .is('deleted_at', null)
    .limit(1);
  assert.ok(tables && tables.length > 0, 'Need at least 1 available table for test');
  const testTable = tables[0];

  const { data: menuItems } = await ownerClient
    .from('menu_items')
    .select('*')
    .eq('business_id', bizId)
    .eq('is_available', true)
    .is('deleted_at', null)
    .limit(2);
  assert.ok(menuItems && menuItems.length > 0, 'Need at least 1 menu item for test');
  const itemA = menuItems[0];

  // Scenario 1: Concurrent open_table_with_order on same table -> exactly 1 succeeds, 1 fails
  const [res1, res2] = await Promise.all([
    ownerClient.rpc('open_table_with_order', {
      p_business_id: bizId,
      p_table_id: testTable.id,
      p_items: [{ menu_item_id: itemA.id, quantity: 2 }],
      p_notes: 'Phase7 Concurrency Test',
      p_idempotency_key: `p7-conc-1-${Date.now()}`,
    }),
    ownerClient.rpc('open_table_with_order', {
      p_business_id: bizId,
      p_table_id: testTable.id,
      p_items: [{ menu_item_id: itemA.id, quantity: 1 }],
      p_notes: 'Phase7 Concurrency Test 2',
      p_idempotency_key: `p7-conc-2-${Date.now()}`,
    }),
  ]);
  const successes = [res1, res2].filter((r) => !r.error);
  const failures = [res1, res2].filter((r) => r.error);
  assert.equal(successes.length, 1, 'Exactly 1 concurrent table open must succeed');
  assert.equal(failures.length, 1, 'Second concurrent table open must be rejected');
  const order = successes[0].data;
  console.log('   PASS: Scenario 1 (Concurrent table open conflict prevented).');

  // Scenario 5: Simultaneous generate_invoice_from_order -> only 1 succeeds for same items
  const [bill1, bill2] = await Promise.all([
    ownerClient.rpc('generate_invoice_from_order', {
      p_business_id: bizId,
      p_order_id: order.id,
      p_bill_scope: 'combined',
      p_discount_amount: 0,
      p_idempotency_key: `p7-bill-1-${Date.now()}`,
    }),
    ownerClient.rpc('generate_invoice_from_order', {
      p_business_id: bizId,
      p_order_id: order.id,
      p_bill_scope: 'combined',
      p_discount_amount: 0,
      p_idempotency_key: `p7-bill-2-${Date.now()}`,
    }),
  ]);
  const billOk = [bill1, bill2].filter((r) => !r.error);
  assert.equal(billOk.length, 1, 'Only 1 simultaneous bill generation may succeed for same items');
  const invoice = billOk[0].data;
  console.log('   PASS: Scenario 5 (Duplicate simultaneous billing prevented).');

  // Scenario 6 & 8: Partial payment + repeated idempotent payment request
  const halfAmt = Number((Number(invoice.total_amount) / 2).toFixed(2));
  const remAmt = Number((Number(invoice.total_amount) - halfAmt).toFixed(2));
  const payKey = `p7-pay-${Date.now()}`;

  const p1 = await ownerClient.rpc('record_invoice_payment', {
    p_business_id: bizId,
    p_invoice_id: invoice.id,
    p_payment_method: 'upi',
    p_amount: halfAmt,
    p_idempotency_key: payKey,
  });
  assert.ifError(p1.error);
  assert.equal(p1.data.invoice.status, 'partially_paid');

  const p1Retry = await ownerClient.rpc('record_invoice_payment', {
    p_business_id: bizId,
    p_invoice_id: invoice.id,
    p_payment_method: 'upi',
    p_amount: halfAmt,
    p_idempotency_key: payKey,
  });
  assert.ifError(p1Retry.error);
  assert.equal(p1Retry.data.deduplicated, true, 'Retried payment must be deduplicated');

  const p2 = await ownerClient.rpc('record_invoice_payment', {
    p_business_id: bizId,
    p_invoice_id: invoice.id,
    p_payment_method: 'cash',
    p_amount: remAmt,
    p_idempotency_key: `${payKey}-final`,
  });
  assert.ifError(p2.error);
  assert.equal(p2.data.invoice.status, 'paid');
  console.log('   PASS: Scenarios 6 & 8 (Partial payment + repeated payment deduplication).');

  // Cleanup test bill & test order via Owner-only delete RPCs
  const delInv = await ownerClient.rpc('owner_delete_invoice', {
    p_business_id: bizId,
    p_invoice_id: invoice.id,
    p_reason: 'Phase 7 automated test cleanup',
  });
  assert.ifError(delInv.error);

  const delOrd = await ownerClient.rpc('owner_delete_order', {
    p_business_id: bizId,
    p_order_id: order.id,
  });
  assert.ifError(delOrd.error);
  console.log('   PASS: Cleanup complete (table restored to available).');
}

async function runMultiTenantIsolationSuite() {
  const emailA = process.env.TENANT_A_EMAIL;
  const passA = process.env.TENANT_A_PASSWORD;
  const emailB = process.env.TENANT_B_EMAIL;
  const passB = process.env.TENANT_B_PASSWORD;
  const adminEmail = process.env.SUPER_ADMIN_EMAIL;
  const adminPass = process.env.SUPER_ADMIN_PASSWORD;

  if (!emailA || !passA || !emailB || !passB) {
    console.log(
      '3) Skipping live two-tenant cross-isolation suite (TENANT_A_EMAIL/PASSWORD and TENANT_B_EMAIL/PASSWORD not supplied).'
    );
    return;
  }

  console.log('3) Running live two-tenant cross-isolation & Super Admin boundary tests...');
  const clientA = createClient(url, key);
  const clientB = createClient(url, key);

  const { error: errA } = await clientA.auth.signInWithPassword({ email: emailA, password: passA });
  assert.ifError(errA);
  const { error: errB } = await clientB.auth.signInWithPassword({ email: emailB, password: passB });
  assert.ifError(errB);

  const { data: ctxA, error: ctxErrA } = await clientA.rpc('get_my_business_context');
  assert.ifError(ctxErrA);
  const { data: ctxB, error: ctxErrB } = await clientB.rpc('get_my_business_context');
  assert.ifError(ctxErrB);

  const bizA = ctxA?.business?.id;
  const bizB = ctxB?.business?.id;
  assert.ok(bizA && bizB, 'Both test tenants must belong to valid businesses');
  assert.notEqual(bizA, bizB, 'Test tenants A and B must belong to distinct businesses');

  // 3a. Spoofing p_business_id in get_my_business_context must NOT switch into unauthorized tenant B
  const { data: spoofCtx } = await clientA.rpc('get_my_business_context', { p_business_id: bizB });
  assert.notEqual(
    spoofCtx?.business?.id,
    bizB,
    'Tenant A must never hydrate unauthorized business context B'
  );

  // 3b. Cross-tenant table SELECT isolation
  const tenantTables = [
    'restaurant_tables',
    'menu_categories',
    'menu_items',
    'orders',
    'invoices',
    'payments',
    'inventory_items',
    'expenses',
    'customers',
    'business_subscriptions',
  ];
  for (const tbl of tenantTables) {
    const { data } = await clientA.from(tbl).select('id').eq('business_id', bizB).limit(1);
    assert.equal((data ?? []).length, 0, `Cross-tenant leak detected on ${tbl}`);
  }

  // 3c. Cross-tenant RPC calls must fail
  const { error: crossDashErr } = await clientA.rpc('get_dashboard_summary', { p_business_id: bizB });
  assert.ok(crossDashErr, 'Cross-tenant get_dashboard_summary must be rejected');

  const { error: crossTblErr } = await clientA.rpc('get_tables_with_active_orders', {
    p_business_id: bizB,
  });
  assert.ok(crossTblErr, 'Cross-tenant get_tables_with_active_orders must be rejected');

  // 3d. Regular tenant user must be rejected by Super Admin RPCs (unless also a platform admin)
  if (!ctxB?.is_platform_admin) {
    const { error: nonAdminErr } = await clientB.rpc('admin_get_dashboard_summary');
    assert.ok(nonAdminErr, 'Non-Super-Admin must be forbidden from admin_get_dashboard_summary');
  }

  console.log('   PASS: Two-tenant isolation, API spoofing prevention, and admin privilege barriers verified.');

  // 3e. Optional pure Super Admin financial isolation verification
  if (adminEmail && adminPass) {
    const saClient = createClient(url, key);
    const { error: saLoginErr } = await saClient.auth.signInWithPassword({
      email: adminEmail,
      password: adminPass,
    });
    assert.ifError(saLoginErr);

    const { data: saSummary, error: saSumErr } = await saClient.rpc('admin_get_dashboard_summary');
    assert.ifError(saSumErr);
    assert.ok(saSummary && typeof saSummary.total_businesses === 'number');

    const { data: saCtx } = await saClient.rpc('get_my_business_context');
    const assignedBizIds = new Set((saCtx?.memberships ?? []).map((m) => m.business_id));
    const unownedBiz = !assignedBizIds.has(bizB) ? bizB : !assignedBizIds.has(bizA) ? bizA : null;

    if (unownedBiz) {
      for (const finTbl of ['orders', 'invoices', 'payments', 'expenses', 'customers']) {
        const { data: leaked } = await saClient
          .from(finTbl)
          .select('id')
          .eq('business_id', unownedBiz)
          .limit(1);
        assert.equal(
          (leaked ?? []).length,
          0,
          `Super Admin must not read unassigned tenant financial table ${finTbl}`
        );
      }
      console.log('   PASS: Super Admin cannot access unassigned tenant financial tables.');
    }
  }
}

(async () => {
  await runAnonSecurityChecks();
  await runAuthenticatedSuite();
  await runMultiTenantIsolationSuite();
  console.log('ALL EXECUTED VERIFICATION CHECKS PASSED.');
})().catch((err) => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
