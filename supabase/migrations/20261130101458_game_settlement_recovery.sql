create function public.claim_paid_game_run(p_run_id text, p_score jsonb, p_network text)
returns boolean language plpgsql security invoker set search_path = ''
as $$
declare affected integer;
begin
  insert into public.game_used_runs (run_id, settlement_receipt)
  values (p_run_id, jsonb_build_object('state', 'pending', 'score', p_score, 'network', p_network))
  on conflict (run_id) do nothing;
  get diagnostics affected = row_count;
  return affected = 1;
end;
$$;

create function public.finish_paid_game_run(
  p_run_id text, p_state text, p_transaction text, p_network text default null
)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare affected integer;
begin
  if p_state = 'rejected' then
    delete from public.game_used_runs where run_id = p_run_id and settlement_receipt->>'state' = 'pending';
  elsif (p_state = 'settled' and nullif(p_transaction, '') is not null) or p_state = 'unconfirmed' then
    update public.game_used_runs
    set settlement_receipt = settlement_receipt || jsonb_build_object('state', p_state, 'transaction', p_transaction)
    where run_id = p_run_id and settlement_receipt->>'state' = 'pending' and settlement_receipt->>'network' = p_network;
  else
    return false;
  end if;
  get diagnostics affected = row_count;
  return affected = 1;
end;
$$;

revoke all on function public.claim_paid_game_run(text, jsonb, text) from public, anon, authenticated;
revoke all on function public.finish_paid_game_run(text, text, text, text) from public, anon, authenticated;
grant execute on function public.claim_paid_game_run(text, jsonb, text) to service_role;
grant execute on function public.finish_paid_game_run(text, text, text, text) to service_role;
