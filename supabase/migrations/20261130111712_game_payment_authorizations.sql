begin;

create unique index game_payment_authorization_once on public.game_used_runs (
  (settlement_receipt->'paymentRef'->>'network'),
  (lower(settlement_receipt->'paymentRef'->>'asset')),
  (lower(settlement_receipt->'paymentRef'->>'payer')),
  (lower(settlement_receipt->'paymentRef'->>'nonce'))
);

create function public.claim_game_payment(p_run_id text, p_score jsonb, p_payment_ref jsonb)
returns boolean language sql security invoker set search_path = '' as $$
  with claimed as (
    insert into public.game_used_runs (run_id, settlement_receipt)
    values (p_run_id, jsonb_build_object('state', 'pending', 'score', p_score, 'paymentRef', p_payment_ref))
    on conflict do nothing
    returning run_id
  ) select exists (select 1 from claimed);
$$;

create function public.record_game_payment(p_run_id text, p_receipt jsonb)
returns boolean language sql security definer set search_path = '' as $$
  with recorded as (
    update public.game_used_runs
    set settlement_receipt = settlement_receipt || jsonb_build_object(
      'state', p_receipt->>'state', 'transaction', p_receipt->>'transaction', 'network', p_receipt->>'network')
    where run_id = p_run_id and settlement_receipt->>'state' = 'pending'
      and p_receipt->>'state' in ('settled', 'unconfirmed')
      and p_receipt->>'network' = settlement_receipt->'paymentRef'->>'network'
      and (p_receipt->>'state' = 'unconfirmed' or nullif(p_receipt->>'transaction', '') is not null)
    returning run_id
  ) select exists (select 1 from recorded);
$$;

revoke all on function public.claim_game_payment(text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.record_game_payment(text, jsonb) from public, anon, authenticated;
grant execute on function public.claim_game_payment(text, jsonb, jsonb) to service_role;
grant execute on function public.record_game_payment(text, jsonb) to service_role;

create function public.claim_and_save_free_game_score(
  p_run_id text, p_date date, p_normalized_nickname text, p_display_nickname text,
  p_level integer, p_elapsed_ms integer
)
returns public.game_scores language plpgsql security invoker set search_path = '' as $$
begin
  if not public.claim_game_run(p_run_id) then return null; end if;
  return public.save_game_best_score(p_run_id, p_date, p_normalized_nickname,
    p_display_nickname, p_level, p_elapsed_ms);
end;
$$;

revoke all on function public.claim_and_save_free_game_score(text, date, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_and_save_free_game_score(text, date, text, text, integer, integer) to service_role;

commit;
