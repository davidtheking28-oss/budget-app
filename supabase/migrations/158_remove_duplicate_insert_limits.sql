drop trigger if exists client_errors_limit on public.client_errors;
drop trigger if exists support_messages_limit on public.support_messages;
drop function if exists public.limit_client_errors_insert();
drop function if exists public.limit_support_messages_insert();
