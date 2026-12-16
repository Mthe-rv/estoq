create or replace function public.remove_company_employee(
  p_member_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_user_id uuid := auth.uid();
  v_company_id uuid;
  v_target_user_id uuid;
  v_target_role text;
begin
  if v_user_id is null then
    raise exception 'Usuario nao autenticado.';
  end if;

  select company_id, user_id, role
  into v_company_id, v_target_user_id, v_target_role
  from public.company_users
  where id = p_member_id;

  if v_company_id is null then
    raise exception 'Funcionario nao encontrado.';
  end if;

  if v_target_user_id = v_user_id then
    raise exception 'Voce nao pode excluir o proprio acesso.';
  end if;

  if v_target_role = 'owner' then
    raise exception 'Nao e possivel excluir um dono da empresa por esta tela.';
  end if;

  if not exists (
    select 1
    from public.company_users
    where company_id = v_company_id
      and user_id = v_user_id
      and role = 'owner'
      and active = true
  ) then
    raise exception 'Somente o dono pode excluir funcionarios.';
  end if;

  delete from public.company_users
  where id = p_member_id;

  return true;
end;
$$;

create or replace function private.audit_company_users()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if tg_op = 'INSERT' then
    perform private.write_audit_log(new.company_id, private.audit_actor_id(), 'Funcionario cadastrado', new.name || ' - ' || new.email, 'success');
    return new;
  elsif tg_op = 'UPDATE' then
    if old.role is distinct from new.role then
      perform private.write_audit_log(new.company_id, private.audit_actor_id(), 'Permissao alterada', new.name || ' agora e ' || new.role, 'warning');
    elsif old.active is distinct from new.active then
      perform private.write_audit_log(new.company_id, private.audit_actor_id(), case when new.active then 'Funcionario ativado' else 'Funcionario bloqueado' end, new.name, 'warning');
    elsif old.user_id is distinct from new.user_id then
      perform private.write_audit_log(new.company_id, private.audit_actor_id(new.user_id), 'Funcionario vinculou acesso', new.name || ' - ' || new.email, 'success');
    elsif old.name is distinct from new.name or old.email is distinct from new.email then
      perform private.write_audit_log(new.company_id, private.audit_actor_id(), 'Funcionario atualizado', new.name || ' - ' || new.email, 'info');
    end if;
    return new;
  elsif tg_op = 'DELETE' then
    perform private.write_audit_log(old.company_id, private.audit_actor_id(), 'Funcionario excluido', old.name || ' - ' || old.email, 'warning');
    return old;
  end if;

  return null;
end;
$$;

drop trigger if exists audit_company_users on public.company_users;
create trigger audit_company_users
after insert or update or delete on public.company_users
for each row execute function private.audit_company_users();

revoke all on function public.remove_company_employee(uuid) from public;
revoke all on function public.remove_company_employee(uuid) from anon;
grant execute on function public.remove_company_employee(uuid) to authenticated;
