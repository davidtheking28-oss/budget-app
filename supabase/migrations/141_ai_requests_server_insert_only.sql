-- Browsers could insert their own ai_requests rows, so a handful of throwaway accounts
-- could fill the shared daily cap (trigger from 082) without calling any AI function.
-- The edge functions now insert with the service role; clients keep read-only access.
-- Apply only after parse-expense, parse-receipt, parse-statement and summarize-meeting
-- are redeployed.
drop policy if exists "own_requests_insert" on public.ai_requests;
revoke insert on public.ai_requests from anon, authenticated;
