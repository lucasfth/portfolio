begin;

-- Keep historical definitions for migration history, but block the runtime role
-- from releasing a dispatched claim or writing a receipt without a payment ref.
revoke execute on function public.claim_paid_game_run(text, jsonb, text) from public, anon, authenticated, service_role;
revoke execute on function public.finish_paid_game_run(text, text, text, text) from public, anon, authenticated, service_role;
revoke execute on function public.release_rejected_game_run(text) from public, anon, authenticated, service_role;
revoke execute on function public.record_game_settlement(text, jsonb) from public, anon, authenticated, service_role;

commit;
