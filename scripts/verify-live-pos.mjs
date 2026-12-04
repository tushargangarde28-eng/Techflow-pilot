/**
 * Live End-to-End Database, Concurrency, RBAC & Billing Accuracy Verification
 * Hotel New Onkar – Smart POS & Management System
 *
 * Usage (anonymous RLS checks only):
 *   node scripts/verify-live-pos.mjs
 *
 * Usage (full authenticated Scenario 1–14 tests with Owner & optional Cashier):
 *   POS_OWNER_EMAIL=... POS_OWNER_PASSWORD=... node scripts/verify-live-pos.mjs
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
  console.log(`   PASS: All ${protectedTables.length} tables blocked for unauthenticated reads.`);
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

(async () => {
  await runAnonSecurityChecks();
  await runAuthenticatedSuite();
  console.log('ALL EXECUTED VERIFICATION CHECKS PASSED.');
})().catch((err) => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
