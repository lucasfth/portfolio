begin;

alter table public.game_used_runs add column settlement_receipt jsonb;

create function public.release_rejected_game_run(p_run_id text)
returns boolean language sql security definer set search_path = '' as $$
  with released as (
    delete from public.game_used_runs
    where run_id = p_run_id and settlement_receipt is null
    returning run_id
  ) select exists (select 1 from released);
$$;

create function public.record_game_settlement(p_run_id text, p_receipt jsonb)
returns boolean language sql security definer set search_path = '' as $$
  with recorded as (
    update public.game_used_runs set settlement_receipt = p_receipt
    where run_id = p_run_id and settlement_receipt is null
    returning run_id
  ) select exists (select 1 from recorded);
$$;

revoke all on function public.release_rejected_game_run(text) from public, anon, authenticated;
revoke all on function public.record_game_settlement(text, jsonb) from public, anon, authenticated;
grant execute on function public.release_rejected_game_run(text) to service_role;
grant execute on function public.record_game_settlement(text, jsonb) to service_role;

commit;
