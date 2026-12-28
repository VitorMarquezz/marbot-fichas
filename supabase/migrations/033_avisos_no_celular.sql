-- Forná 033: liga os avisos no celular (resumo da manhã, gravar e postar) sem nenhuma chave para copiar.
-- Rode depois do 031 e de publicar a função "lembretes": cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
begin;

-- Uma linha só: a senha do agendador, que nasce aqui, e as chaves dos avisos, que a função "lembretes" cria na primeira chamada.
create table if not exists public.avisos_chaves (
  um boolean primary key default true check (um),
  segredo text not null default gen_random_uuid()::text || gen_random_uuid()::text,
  publica text,
  privada text
);
insert into public.avisos_chaves default values on conflict do nothing;

-- sem nenhuma regra de acesso de propósito: só o servidor lê
alter table public.avisos_chaves enable row level security;
revoke all on public.avisos_chaves from public, anon, authenticated, service_role;
grant select, update on public.avisos_chaves to service_role;

/* A chave pública pode ser vista: é com ela que o celular aceita os avisos. */
create or replace function public.aviso_chave() returns text
language sql stable security definer set search_path = '' as $$ select publica from public.avisos_chaves $$;
revoke all on function public.aviso_chave() from public, anon;
grant execute on function public.aviso_chave() to authenticated;

commit;

-- A cada 5 minutos o banco chama a função. O endereço é o deste projeto; em outro projeto, troque.
do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_cron;
    create extension if not exists pg_net;
    perform cron.schedule('lembretes', '*/5 * * * *', $job$
      select net.http_post(
        url := 'https://ftpwcnhcgtsnfmzwrzqd.supabase.co/functions/v1/lembretes',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || (select segredo from public.avisos_chaves)),
        body := '{}'::jsonb, timeout_milliseconds := 30000)
    $job$);
  end if;
end $do$;

notify pgrst, 'reload schema';
