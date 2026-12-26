-- Acesso ao Google de cada conta, guardado cifrado pela função google-conta (supabase/functions/google-conta).
-- Só a função alcança esta tabela: nem o app, nem o site, nem a própria pessoa leem ou gravam aqui.
-- Pode ser rodado de novo sem perder dados.

create table if not exists public.google_connections (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  google_sub    text not null,                                       -- conta Google da pessoa, para não trocar uma pela outra
  client        text not null check (client in ('web', 'desktop')),  -- por onde a autorização entrou: renovar exige o mesmo
  scopes        text[] not null default '{}',                        -- o que a pessoa autorizou
  refresh_token text not null,                                       -- cifrado; a chave fica nos segredos da função, fora do banco
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- sem nenhuma regra de acesso de propósito: com o RLS ligado, ninguém além da função passa
alter table public.google_connections enable row level security;
revoke all on public.google_connections from public, anon, authenticated;
grant select, insert, update, delete on public.google_connections to service_role;
