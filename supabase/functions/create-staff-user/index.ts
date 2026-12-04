// Supabase Edge Function: create-staff-user
// Privileged server-side creation of Manager/Cashier accounts by an authenticated Owner.
// Never exposes SUPABASE_SERVICE_ROLE_KEY to the frontend.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface CreateStaffPayload {
  businessId: string;
  email: string;
  password: string;
  fullName: string;
  phone?: string;
  role: 'manager' | 'cashier';
  displayTitle?: string;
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
      return new Response(
        JSON.stringify({ error: 'Server environment is missing Supabase configuration.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 1. Verify caller identity using caller JWT
    const callerClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user: caller },
      error: callerErr,
    } = await callerClient.auth.getUser();

    if (callerErr || !caller) {
      return new Response(JSON.stringify({ error: 'Invalid or expired session' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body: CreateStaffPayload = await req.json();
    if (!body.businessId || !body.email || !body.password || !body.fullName || !body.role) {
      return new Response(JSON.stringify({ error: 'Missing required fields' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!['manager', 'cashier'].includes(body.role)) {
      return new Response(
        JSON.stringify({ error: 'Only manager or cashier accounts can be created via staff onboarding' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (body.password.length < 8) {
      return new Response(
        JSON.stringify({ error: 'Temporary password must be at least 8 characters' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 2. Service-role client for privileged check & user creation
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    const { data: membership, error: memberErr } = await adminClient
      .from('business_members')
      .select('role, is_active')
      .eq('business_id', body.businessId)
      .eq('user_id', caller.id)
      .single();

    if (memberErr || !membership || membership.role !== 'owner' || !membership.is_active) {
      return new Response(
        JSON.stringify({ error: 'Forbidden: only an active Owner can create staff accounts' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 3. Create Supabase Auth user
    const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
      email: body.email.trim().toLowerCase(),
      password: body.password,
      email_confirm: true,
      user_metadata: {
        full_name: body.fullName.trim(),
        phone: body.phone?.trim() ?? null,
      },
    });

    if (createErr || !created.user) {
      return new Response(JSON.stringify({ error: createErr?.message ?? 'Failed to create auth user' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const newUserId = created.user.id;

    // 4. Link business membership
    const { data: memberRow, error: linkErr } = await adminClient
      .from('business_members')
      .insert({
        business_id: body.businessId,
        user_id: newUserId,
        role: body.role,
        display_title: body.displayTitle?.trim() || (body.role === 'manager' ? 'Floor Manager' : 'POS Cashier'),
        is_active: true,
        invited_by: caller.id,
      })
      .select('*')
      .single();

    if (linkErr) {
      await adminClient.auth.admin.deleteUser(newUserId);
      return new Response(JSON.stringify({ error: linkErr.message }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 5. Write audit log
    await adminClient.from('audit_logs').insert({
      business_id: body.businessId,
      actor_id: caller.id,
      actor_role: 'owner',
      action: 'staff.created',
      entity_type: 'business_members',
      entity_id: memberRow.id,
      new_values: {
        email: body.email.trim().toLowerCase(),
        full_name: body.fullName.trim(),
        role: body.role,
      },
    });

    return new Response(JSON.stringify({ member: memberRow }), {
      status: 201,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Unexpected server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
