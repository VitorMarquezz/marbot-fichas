-- Fornada 005: tira a tabela da ligação com o Meu Pluggy (Pluggy), que saiu do app em 21/12/2026.
-- Rode depois do 004: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo.
-- Segurança: se a tabela tiver alguma conexão gravada, o script para e não apaga nada.
-- O arquivo 004 continua na pasta porque o banco real já o recebeu; este desfaz o que ele criou.
do $$
begin
  if to_regclass('public.bank_connections') is null then
    return; -- já foi tirada (ou o 004 nunca rodou)
  end if;
  if exists (select 1 from public.bank_connections) then
    raise exception 'A tabela bank_connections tem conexões gravadas. Nada foi apagado: fale com quem cuida do app antes de continuar.';
  end if;
  drop table public.bank_connections;
end $$;

-- avisa a API que a tabela saiu
notify pgrst, 'reload schema';
