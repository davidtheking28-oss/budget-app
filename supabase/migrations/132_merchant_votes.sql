create table public.merchant_votes (
  user_id uuid not null default auth.uid(),
  merchant text not null check (char_length(merchant) between 2 and 60),
  business boolean not null default false,
  category text check (char_length(category) between 1 and 40),
  source text not null check (source in ('applepay', 'statement')),
  updated_at timestamptz not null default now(),
  primary key (user_id, merchant, business)
);

alter table public.merchant_votes enable row level security;

create policy "own merchant votes" on public.merchant_votes
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create index merchant_votes_merchant on public.merchant_votes (merchant, business);

create function public.merchant_crowd() returns table (merchant text, business boolean, category text)
language sql stable security definer set search_path = '' as $$
  select merchant, business, category from (
    select v.merchant, v.business, v.category, count(*) as n,
      sum(count(*)) over (partition by v.merchant, v.business) as total,
      row_number() over (partition by v.merchant, v.business order by count(*) desc) as rk
    from public.merchant_votes v
    where v.category is not null and v.category not in ('שונות', 'אחר')
    group by v.merchant, v.business, v.category
  ) ranked
  where rk = 1 and n >= 2 and n * 2 > total
$$;

revoke all on function public.merchant_crowd() from public, anon;
grant execute on function public.merchant_crowd() to authenticated;
