-- ESTOQ - Checks de seguranca para rodar no Supabase SQL Editor.
-- Este arquivo nao altera dados. Ele mostra pontos que precisam estar corretos.

-- 1. Tabelas expostas sem RLS devem retornar zero.
select
  'tables_without_rls' as check_name,
  count(*) as failures
from pg_tables t
join pg_class c on c.relname = t.tablename
join pg_namespace n on n.oid = c.relnamespace and n.nspname = t.schemaname
where t.schemaname = 'public'
  and t.tablename not like 'pg_%'
  and c.relkind = 'r'
  and c.relrowsecurity = false;

-- 2. Anon nao deve ter acesso direto a tabelas publicas.
select
  'anon_table_privileges' as check_name,
  count(*) as failures
from information_schema.role_table_grants
where table_schema = 'public'
  and grantee = 'anon';

-- 3. Tabelas sensiveis que nao podem ter escrita direta por anon.
select
  'sensitive_anon_write' as check_name,
  count(*) as failures
from information_schema.role_table_grants
where table_schema = 'public'
  and grantee = 'anon'
  and privilege_type in ('INSERT', 'UPDATE', 'DELETE')
  and table_name in (
    'companies',
    'company_users',
    'products',
    'customers',
    'suppliers',
    'sales',
    'sale_items',
    'stock_movements',
    'cash_movements',
    'accounts_receivable',
    'billing_events',
    'wiven_pending_subscriptions'
  );

-- 4. Funcoes SECURITY DEFINER publicas continuam sendo area sensivel.
-- Nao precisa ser zero, mas a lista deve ser pequena e justificada.
select
  n.nspname as schema_name,
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as arguments,
  p.prosecdef as security_definer
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.prosecdef = true
order by p.proname, arguments;

-- 5. Policies por cargo principais.
select
  schemaname,
  tablename,
  policyname,
  cmd,
  roles,
  qual,
  with_check
from pg_policies
where schemaname = 'public'
  and tablename in (
    'companies',
    'company_users',
    'products',
    'customers',
    'suppliers',
    'sales',
    'sale_items',
    'stock_movements',
    'cash_movements',
    'accounts_receivable',
    'product_batches',
    'plan_feedback'
  )
order by tablename, policyname;

-- 6. Verificar se existem triggers de bloqueio por assinatura.
select
  'subscription_lock_triggers' as check_name,
  count(*) as configured_triggers
from information_schema.triggers
where event_object_schema = 'public'
  and trigger_name like 'subscription_lock_%';

-- 7. Verificar triggers de integridade multiempresa.
select
  'company_relationship_triggers' as check_name,
  count(*) as configured_triggers
from information_schema.triggers
where event_object_schema = 'public'
  and trigger_name like 'enforce_company_relationships_%';

-- 8. Wiven pending nao deve ter privilegios diretos para authenticated.
select
  'wiven_pending_authenticated_privileges' as check_name,
  count(*) as failures
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name = 'wiven_pending_subscriptions'
  and grantee = 'authenticated';

