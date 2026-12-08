// Supabase Edge Function: admin-provision-business
// Privileged Super Admin provisioning for tenant businesses & direct owner account creation.
// Never exposes SUPABASE_SERVICE_ROLE_KEY or returns passwords in API responses/logs.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

type BusinessType =
  | 'Restaurant'
  | 'Hotel Restaurant'
  | 'Bar / Permit Room'
  | 'Cafe'
  | 'Other';

type BusinessStatus = 'pending' | 'active' | 'suspended' | 'inactive' | 'archived';
type OnboardingStage = 'not_started' | 'in_progress' | 'completed';

interface CreateBusinessPayload {
  action: 'create_business';
  businessName: string;
  businessType: BusinessType;
  phone?: string;
  email?: string;
  addressLine: string;
  city: string;
  district?: string;
  state: string; l
  country: string;
  pincode?: string;
  logoUrl?: string;
  ownerFullName: string;
  ownerEmail: string;
  ownerPhone?: string;
  ownerPassword?: string;
  initialStatus: BusinessStatus;
  onboardingStatus: OnboardingStage;
  allowExistingOwner?: boolean;
}

interface ManageOwnerPayload {
  action: 'manage_owner';
  businessId: string;
  mode: 'set_password' | 'assign_owner';
  ownerEmail: string;
  ownerFullName?: string;
  ownerPhone?: string;
  ownerPassword?: string;
  allowExistingOwner?: boolean;
}

type RequestPayload = CreateBusinessPayload | ManageOwnerPayload;

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function slugifyBusinessName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'techflow-pilot-business';
}

function deriveInvoicePrefix(name: string): string {
  const letters = name
    .split(/\s+/)
    .map((w) => w.replace(/[^a-zA-Z0-9]/g, '')[0])
    .filter(Boolean)
    .join('')
    .toUpperCase()
    .slice(0, 4);
  if (letters.length >= 2) return letters;
  const fallback = name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 4);
  return fallback || 'RP';
}

async function findUserIdByEmail(
  adminClient: ReturnType<typeof createClient>,
  normalizedEmail: string
): Promise<string | null> {
  const { data: profileMatch } = await adminClient
    .from('profiles')
    .select('id')
    .ilike('email', normalizedEmail)
    .maybeSingle();

  if (profileMatch?.id) return profileMatch.id;

  let page = 1;
  while (page <= 10) {
    const { data: pageData, error } = await adminClient.auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (error || !pageData?.users?.length) break;
    const hit = pageData.users.find((u) => u.email?.toLowerCase() === normalizedEmail);
    if (hit) return hit.id;
    if (pageData.users.length < 200) break;
    page += 1;
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
      return jsonResponse({ error: 'Server environment is missing Supabase configuration.' }, 500);
    }

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: 'Missing Authorization header' }, 401);
    }

    // 1. Authenticate caller JWT
    const callerClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user: caller },
      error: callerErr,
    } = await callerClient.auth.getUser();

    if (callerErr || !caller) {
      return jsonResponse({ error: 'Invalid or expired session' }, 401);
    }

    // 2. Verify active platform_admin privileges server-side
    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: adminRecord, error: adminErr } = await adminClient
      .from('platform_admins')
      .select('is_active')
      .eq('user_id', caller.id)
      .maybeSingle();

    const { data: callerProfile } = await adminClient
      .from('profiles')
      .select('is_active')
      .eq('id', caller.id)
      .maybeSingle();

    if (adminErr || !adminRecord?.is_active || !callerProfile?.is_active) {
      return jsonResponse({ error: 'Forbidden: Super Admin authorization required.' }, 403);
    }

    const body: RequestPayload = await req.json();

    // =========================================================================
    // ACTION 1: CREATE BUSINESS & DIRECTLY CREATE/ASSIGN OWNER ACCOUNT
    // =========================================================================
    if (body.action === 'create_business') {
      const businessName = body.businessName?.trim();
      const addressLine = body.addressLine?.trim();
      const city = body.city?.trim();
      const state = body.state?.trim();
      const country = body.country?.trim() || 'India';
      const ownerFullName = body.ownerFullName?.trim();
      const ownerEmail = body.ownerEmail?.trim().toLowerCase();
      const ownerPassword = body.ownerPassword ?? '';

      if (!businessName || !addressLine || !city || !state || !ownerFullName || !ownerEmail) {
        return jsonResponse({ error: 'All required business and owner fields must be provided.' }, 400);
      }

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) {
        return jsonResponse({ error: 'Enter a valid owner email address.' }, 400);
      }

      const validStatuses: BusinessStatus[] = ['pending', 'active', 'inactive'];
      const initialStatus: BusinessStatus = validStatuses.includes(body.initialStatus)
        ? body.initialStatus
        : 'active';

      const validOnboarding: OnboardingStage[] = ['not_started', 'in_progress', 'completed'];
      const onboardingStatus: OnboardingStage = validOnboarding.includes(body.onboardingStatus)
        ? body.onboardingStatus
        : 'not_started';

      // Check whether owner already exists BEFORE creating the business
      let ownerUserId = await findUserIdByEmail(adminClient, ownerEmail);

      if (ownerUserId && !body.allowExistingOwner) {
        return jsonResponse(
          {
            code: 'OWNER_EXISTS',
            error:
              'An account already exists for this owner email. Enable "Allow linking existing owner account" to assign them without creating a duplicate login.',
          },
          409
        );
      }

      if (!ownerUserId && ownerPassword.length < 8) {
        return jsonResponse(
          { error: 'Owner account password must be at least 8 characters.' },
          400
        );
      }

      // Compute unique slug
      const baseSlug = slugifyBusinessName(businessName);
      const { data: slugConflict } = await adminClient
        .from('businesses')
        .select('id')
        .ilike('business_slug', baseSlug)
        .maybeSingle();

      const uniqueSlug = slugConflict
        ? `${baseSlug}-${crypto.randomUUID().slice(0, 6)}`
        : baseSlug;

      // Insert business row
      const { data: createdBiz, error: bizErr } = await adminClient
        .from('businesses')
        .insert({
          name: businessName,
          business_slug: uniqueSlug,
          business_type: body.businessType || 'Hotel Restaurant',
          owner_name: ownerFullName,
          owner_email: ownerEmail,
          phone: body.phone?.trim() || body.ownerPhone?.trim() || null,
          email: body.email?.trim().toLowerCase() || ownerEmail,
          address_line: addressLine,
          village_city: city,
          district: body.district?.trim() || city,
          state,
          country,
          pincode: body.pincode?.trim() || null,
          logo_url: body.logoUrl?.trim() || null,
          status: initialStatus,
          onboarding_status: onboardingStatus,
        })
        .select('*')
        .single();

      if (bizErr || !createdBiz) {
        return jsonResponse({ error: bizErr?.message ?? 'Failed to create business record.' }, 400);
      }

      const cleanupBusiness = async () => {
        await adminClient.from('businesses').delete().eq('id', createdBiz.id);
      };

      // Provision defaults (settings, 25 role_permissions, starter categories/tables, onboarding, subscription)
      const { error: defaultsErr } = await adminClient.rpc('provision_tenant_defaults', {
        p_business_id: createdBiz.id,
        p_prefix_code: deriveInvoicePrefix(businessName),
      });

      if (defaultsErr) {
        await cleanupBusiness();
        return jsonResponse(
          { error: `Failed to initialize business defaults: ${defaultsErr.message}` },
          500
        );
      }

      if (onboardingStatus === 'not_started') {
        await adminClient
          .from('onboarding_status')
          .update({
            tables_configured: false,
            menu_configured: false,
            staff_added: true,
            tax_configured: false,
            completed_at: null,
          })
          .eq('business_id', createdBiz.id);
      } else if (onboardingStatus === 'completed') {
        await adminClient
          .from('onboarding_status')
          .update({
            tables_configured: true,
            menu_configured: true,
            staff_added: true,
            tax_configured: true,
            completed_at: new Date().toISOString(),
          })
          .eq('business_id', createdBiz.id);
      }

      // Directly create confirmed Supabase Auth user or reuse existing user
      let ownerMode: 'created' | 'existing_assigned' = 'existing_assigned';
      let createdFreshAuthUser = false;

      if (!ownerUserId) {
        const { data: newUserRes, error: createErr } = await adminClient.auth.admin.createUser({
          email: ownerEmail,
          password: ownerPassword,
          email_confirm: true,
          user_metadata: {
            full_name: ownerFullName,
            phone: body.ownerPhone?.trim() || null,
          },
        });

        if (createErr || !newUserRes.user) {
          await cleanupBusiness();
          return jsonResponse(
            { error: createErr?.message ?? 'Failed to create owner auth account.' },
            400
          );
        }

        ownerUserId = newUserRes.user.id;
        createdFreshAuthUser = true;
        ownerMode = 'created';

        await adminClient.from('profiles').upsert(
          {
            id: ownerUserId,
            full_name: ownerFullName,
            email: ownerEmail,
            phone: body.ownerPhone?.trim() || null,
            is_active: true,
          },
          { onConflict: 'id' }
        );
      }

      // Link Owner membership
      const { error: memberErr } = await adminClient.from('business_members').insert({
        business_id: createdBiz.id,
        user_id: ownerUserId,
        role: 'owner',
        display_title: 'Owner',
        is_active: true,
        invited_by: caller.id,
      });

      if (memberErr) {
        if (createdFreshAuthUser && ownerUserId) {
          await adminClient.auth.admin.deleteUser(ownerUserId);
        }
        await cleanupBusiness();
        return jsonResponse({ error: `Failed to assign business owner: ${memberErr.message}` }, 400);
      }

      await adminClient.from('platform_audit_logs').insert({
        actor_id: caller.id,
        business_id: createdBiz.id,
        action: 'business.created',
        entity_type: 'businesses',
        entity_id: createdBiz.id,
        new_values: {
          name: createdBiz.name,
          business_type: createdBiz.business_type,
          status: createdBiz.status,
          onboarding_status: createdBiz.onboarding_status,
          owner_email: ownerEmail,
          owner_mode: ownerMode,
        },
      });

      return jsonResponse(
        {
          business: createdBiz,
          ownerMode,
          message:
            ownerMode === 'existing_assigned'
              ? `${createdBiz.name} created and existing owner (${ownerEmail}) assigned.`
              : `${createdBiz.name} created and owner account (${ownerEmail}) is ready to sign in.`,
        },
        201
      );
    }

    // =========================================================================
    // ACTION 2: MANAGE OWNER (DIRECT PASSWORD UPDATE OR CREATE/ASSIGN OWNER)
    // =========================================================================
    if (body.action === 'manage_owner') {
      const ownerEmail = body.ownerEmail?.trim().toLowerCase();
      if (!body.businessId || !ownerEmail) {
        return jsonResponse({ error: 'Business ID and owner email are required.' }, 400);
      }

      const { data: biz, error: bizErr } = await adminClient
        .from('businesses')
        .select('id, name, owner_name, owner_email')
        .eq('id', body.businessId)
        .single();

      if (bizErr || !biz) {
        return jsonResponse({ error: 'Business not found.' }, 404);
      }

      if (body.mode === 'set_password') {
        const newPassword = body.ownerPassword ?? '';
        if (newPassword.length < 8) {
          return jsonResponse({ error: 'New password must be at least 8 characters.' }, 400);
        }

        const targetUserId = await findUserIdByEmail(adminClient, ownerEmail);
        if (!targetUserId) {
          return jsonResponse({ error: `No user account found for ${ownerEmail}.` }, 404);
        }

        const { error: updErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
          password: newPassword,
          email_confirm: true,
        });
        if (updErr) {
          return jsonResponse({ error: updErr.message }, 400);
        }

        await adminClient.from('platform_audit_logs').insert({
          actor_id: caller.id,
          business_id: biz.id,
          action: 'owner.password_updated',
          entity_type: 'businesses',
          entity_id: biz.id,
          new_values: { owner_email: ownerEmail },
        });

        return jsonResponse({
          message: `Password updated for owner account ${ownerEmail}.`,
        });
      }

      // mode === 'assign_owner'
      let targetUserId = await findUserIdByEmail(adminClient, ownerEmail);
      let assignMode: 'created' | 'existing_assigned' = 'existing_assigned';

      if (targetUserId && !body.allowExistingOwner) {
        return jsonResponse(
          {
            code: 'OWNER_EXISTS',
            error:
              'This email already belongs to a Techflow Pilot user. Check "Allow linking existing account" to assign them as Owner.',
          },
          409
        );
      }

      if (!targetUserId) {
        const pwd = body.ownerPassword ?? '';
        if (pwd.length < 8) {
          return jsonResponse(
            { error: 'Password (min 8 characters) is required when creating a new owner account.' },
            400
          );
        }

        const fullName = body.ownerFullName?.trim() || ownerEmail.split('@')[0];
        const { data: createRes, error: createErr } = await adminClient.auth.admin.createUser({
          email: ownerEmail,
          password: pwd,
          email_confirm: true,
          user_metadata: {
            full_name: fullName,
            phone: body.ownerPhone?.trim() || null,
          },
        });

        if (createErr || !createRes.user) {
          return jsonResponse(
            { error: createErr?.message ?? 'Failed to create new owner account.' },
            400
          );
        }
        targetUserId = createRes.user.id;
        assignMode = 'created';

        await adminClient.from('profiles').upsert(
          {
            id: targetUserId,
            full_name: fullName,
            email: ownerEmail,
            phone: body.ownerPhone?.trim() || null,
            is_active: true,
          },
          { onConflict: 'id' }
        );
      }

      const { error: upsertErr } = await adminClient.from('business_members').upsert(
        {
          business_id: biz.id,
          user_id: targetUserId,
          role: 'owner',
          display_title: 'Owner',
          is_active: true,
          invited_by: caller.id,
        },
        { onConflict: 'business_id,user_id' }
      );

      if (upsertErr) {
        return jsonResponse({ error: upsertErr.message }, 400);
      }

      await adminClient
        .from('businesses')
        .update({
          owner_email: ownerEmail,
          owner_name: body.ownerFullName?.trim() || biz.owner_name,
        })
        .eq('id', biz.id);

      await adminClient.from('platform_audit_logs').insert({
        actor_id: caller.id,
        business_id: biz.id,
        action: 'owner.assigned',
        entity_type: 'business_members',
        entity_id: targetUserId,
        old_values: { owner_email: biz.owner_email, owner_name: biz.owner_name },
        new_values: {
          owner_email: ownerEmail,
          owner_name: body.ownerFullName?.trim() || biz.owner_name,
          mode: assignMode,
        },
      });

      return jsonResponse({
        assignMode,
        message:
          assignMode === 'created'
            ? `Owner account created for ${ownerEmail} and assigned to ${biz.name}.`
            : `Existing account ${ownerEmail} assigned as Owner.`,
      });
    }

    return jsonResponse({ error: 'Unsupported action.' }, 400);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Unexpected server error.' },
      500
    );
  }
});
