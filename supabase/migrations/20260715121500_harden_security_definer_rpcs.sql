-- ESTOQ - Revisao das RPCs SECURITY DEFINER apontadas pelo Supabase Advisor.
-- As RPCs abaixo continuam SECURITY DEFINER quando fazem transacoes multi-tabela
-- ou precisam contornar RLS somente depois de validar auth.uid(), empresa e cargo.
-- O hardening aqui reduz a superficie publica, remove overloads legados do cliente
-- e documenta quais endpoints privilegiados foram revisados.

do $$
declare
  function_signature text;
  target_function regprocedure;
  callable_functions text[] := array[
    'public.claim_pending_company_membership()',
    'public.claim_pending_paid_subscription(text, text, text)',
    'public.create_company_for_current_user(text, text, text, text, text, text)',
    'public.create_company_for_owner(text, text)',
    'public.get_reports_snapshot(uuid, text)',
    'public.register_sale_cart(uuid, jsonb, uuid, text, date, uuid, numeric, numeric)',
    'public.register_stock_movement(uuid, uuid, text, numeric, text)',
    'public.receive_account_receivable(uuid, text)',
    'public.reverse_sale(uuid, text, text)',
    'public.register_purchase(uuid, uuid, uuid, numeric, numeric, text)',
    'public.create_fiscal_invoice_from_sale(uuid, text, text)',
    'public.update_fiscal_invoice_status(uuid, text, text, text, text, text)',
    'public.update_company_employee_role(uuid, text)',
    'public.set_company_employee_active(uuid, boolean)',
    'public.remove_company_employee(uuid)'
  ];
  deprecated_client_functions text[] := array[
    'public.add_company_employee(uuid, text, text, text)',
    'public.register_sale(uuid, uuid, uuid, numeric, text, date, uuid, numeric)',
    'public.register_sale_cart(uuid, jsonb, uuid, text, date, uuid, numeric)',
    'public.create_company_for_current_user(text, text, text)',
    'public.create_company_for_current_user(text, text, text, text)'
  ];
begin
  foreach function_signature in array callable_functions loop
    target_function := to_regprocedure(function_signature);
    if target_function is not null then
      execute format('revoke all on function %s from public, anon', target_function);
      execute format('grant execute on function %s to authenticated', target_function);
      execute format(
        'comment on function %s is %L',
        target_function,
        'SECURITY DEFINER reviewed: callable only by authenticated users; function body validates auth.uid(), company membership and/or role before privileged writes.'
      );
    end if;
  end loop;

  foreach function_signature in array deprecated_client_functions loop
    target_function := to_regprocedure(function_signature);
    if target_function is not null then
      execute format('revoke all on function %s from public, anon, authenticated', target_function);
      execute format(
        'comment on function %s is %L',
        target_function,
        'Deprecated or backend-only RPC. Direct browser execution revoked after Supabase Advisor SECURITY DEFINER review.'
      );
    end if;
  end loop;
end $$;
