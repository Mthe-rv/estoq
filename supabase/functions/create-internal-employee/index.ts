import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import { requiredEnv, supabaseAdminKey, supabasePublishableKey } from "../_shared/env.ts";
import { logEvent } from "../_shared/logger.ts";

function bearerToken(request: Request) {
  const header = request.headers.get("authorization") || "";
  return header.toLowerCase().startsWith("bearer ") ? header.slice(7) : "";
}

function clean(value: string) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9._-]+/g, "");
}

function internalEmail(companyCode: string, username: string) {
  return `${clean(companyCode)}.${clean(username)}@users.estoqq.com.br`;
}

function passwordValidationMessage(password: string) {
  const value = String(password || "");
  if (value.length < 8) return "A senha precisa ter no minimo 8 caracteres.";
  if (!/[A-Za-z]/.test(value)) return "A senha precisa ter pelo menos uma letra.";
  if (!/\d/.test(value)) return "A senha precisa ter pelo menos um numero.";
  if (!/[^A-Za-z0-9]/.test(value)) return "A senha precisa ter pelo menos um simbolo.";
  return "";
}

function maxUsersForPlan(plan: string) {
  if (plan === "starter") return 2;
  if (plan === "professional") return 5;
  return 2147483647;
}

function maxUsersForCompany(company: { plan?: string; subscription_status?: string; trial_ends_at?: string | null; created_at?: string | null; demo_access?: boolean }) {
  if (company.demo_access) return 2147483647;
  const trialEnd = company.trial_ends_at || company.created_at;
  const trialActive = company.subscription_status === "trial" && (!trialEnd || new Date(trialEnd).getTime() > Date.now());
  return trialActive ? 2147483647 : maxUsersForPlan(company.plan || "professional");
}

async function findAuthUserIdByEmail(supabaseAdmin: any, email: string) {
  let page = 1;
  const perPage = 1000;

  while (page <= 10) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage });
    if (error) throw error;

    const found = data.users.find((user) => user.email?.toLowerCase() === email.toLowerCase());
    if (found) return found.id;
    if (data.users.length < perPage) break;
    page += 1;
  }

  return "";
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Metodo nao permitido." }, 405);

  try {
    const token = bearerToken(request);
    if (!token) return jsonResponse({ error: "Faca login para cadastrar funcionarios." }, 401);

    const supabaseUser = createClient(requiredEnv("SUPABASE_URL"), supabasePublishableKey(), {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const supabaseAdmin = createClient(requiredEnv("SUPABASE_URL"), supabaseAdminKey(), {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: authData, error: userError } = await supabaseUser.auth.getUser(token);
    if (userError || !authData.user) return jsonResponse({ error: "Sessao invalida." }, 401);

    const { companyId, name, username, password, role, commissionRate = 0 } = await request.json();
    const cleanUsername = clean(username);
    if (!companyId || !name || !cleanUsername || !password || !role) {
      return jsonResponse({ error: "Informe nome, usuario, senha e cargo." }, 400);
    }
    const passwordError = passwordValidationMessage(password);
    if (passwordError) return jsonResponse({ error: passwordError }, 400);
    if (!["manager", "cashier", "seller_cashier", "seller"].includes(role)) return jsonResponse({ error: "Cargo invalido." }, 400);

    const { data: actor } = await supabaseUser
      .from("company_users")
      .select("role, active")
      .eq("company_id", companyId)
      .eq("user_id", authData.user.id)
      .maybeSingle();

    if (!actor?.active || !["owner", "manager"].includes(actor.role)) {
      return jsonResponse({ error: "Seu cargo nao permite cadastrar funcionarios." }, 403);
    }
    if (actor.role === "manager" && role === "manager") {
      return jsonResponse({ error: "Gerente nao pode cadastrar outro gerente." }, 403);
    }

    const { data: company, error: companyError } = await supabaseUser
      .from("companies")
      .select("id, name, plan, subscription_status, trial_ends_at, created_at, company_code, demo_access")
      .eq("id", companyId)
      .maybeSingle();
    if (companyError || !company) return jsonResponse({ error: "Empresa nao encontrada." }, 404);

    const { count } = await supabaseUser
      .from("company_users")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .eq("active", true);

    const { data: existingMember } = await supabaseUser
      .from("company_users")
      .select("id, user_id")
      .eq("company_id", companyId)
      .eq("username", cleanUsername)
      .maybeSingle();

    if (!existingMember && Number(count || 0) >= maxUsersForCompany(company)) {
      return jsonResponse({ error: "Limite de usuarios do plano atingido." }, 400);
    }

    const email = internalEmail(company.company_code, cleanUsername);
    let userId = existingMember?.user_id || "";

    if (userId) {
      const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, {
        password,
        user_metadata: { name, companyId, companyCode: company.company_code, username: cleanUsername, loginType: "internal" },
      });
      if (error) return jsonResponse({ error: error.message }, 400);
    } else {
      const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { name, companyId, companyCode: company.company_code, username: cleanUsername, loginType: "internal" },
      });
      if (error) {
        if (error.message.toLowerCase().includes("already been registered") || error.message.toLowerCase().includes("already registered")) {
          userId = await findAuthUserIdByEmail(supabaseAdmin, email);
          if (userId) {
            const { error: updateError } = await supabaseAdmin.auth.admin.updateUserById(userId, {
              password,
              email_confirm: true,
              user_metadata: { name, companyId, companyCode: company.company_code, username: cleanUsername, loginType: "internal" },
            });
            if (updateError) return jsonResponse({ error: updateError.message }, 400);
          }
        }
        if (!userId) return jsonResponse({ error: error.message }, 400);
      }
      if (created.user?.id) userId = created.user.id;
    }

    const memberPayload = {
      company_id: companyId,
      user_id: userId,
      name: String(name).trim(),
      email,
      username: cleanUsername,
      login_type: "internal",
      internal_email: email,
      role,
      active: true,
      commission_rate: Number(commissionRate || 0),
      updated_at: new Date().toISOString(),
    };

    const { error: saveError } = existingMember
      ? await supabaseAdmin.from("company_users").update(memberPayload).eq("id", existingMember.id)
      : await supabaseAdmin.from("company_users").insert(memberPayload);
    if (saveError) return jsonResponse({ error: saveError.message }, 400);

    return jsonResponse({ ok: true, username: cleanUsername, companyCode: company.company_code });
  } catch (error) {
    logEvent("error", "create_internal_employee_failed", { error });
    return jsonResponse({ error: error.message || "Nao foi possivel cadastrar funcionario." }, 500);
  }
});
