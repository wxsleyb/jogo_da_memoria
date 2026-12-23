-- ATUALIZAÇÃO incremental: executar DEPOIS de instalar_ranking.sql.
-- Não apaga resultados ou sessões anteriores.
-- Precisa ser aplicada ANTES de publicar a Edge Function com pré-carregamento.

begin;

-- Novo estado: aguardando o navegador carregar as imagens antes de iniciar o tempo.
alter table public.memory_ranking_sessions
  drop constraint if exists memory_ranking_sessions_status_check;

alter table public.memory_ranking_sessions
  add constraint memory_ranking_sessions_status_check
  check (status in ('preparing','active','paused','finished'));

-- Uma sessão nova fica com started_at = NULL até a confirmação de prontidão.
alter table public.memory_ranking_sessions
  alter column started_at drop default,
  alter column started_at drop not null;

-- Apenas a Edge Function com chave de servidor pode executar este RPC.
create or replace function public.memory_mark_ready(
  p_session uuid, p_secret_hash text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare s public.memory_ranking_sessions%rowtype; v_now timestamptz;
begin
  select * into s from public.memory_ranking_sessions
    where id = p_session and secret_hash = p_secret_hash for update;
  if not found then raise exception 'SESSION_INVALID'; end if;
  if s.status = 'preparing' then
    if s.created_at < clock_timestamp() - interval '15 minutes' then
      raise exception 'PREPARATION_EXPIRED';
    end if;
    v_now := clock_timestamp();
    update public.memory_ranking_sessions
      set status = 'active', started_at = v_now,
          paused_ms = 0, paused_since = null, last_flip_at = null
      where id = s.id;
    return jsonb_build_object('started', true, 'alreadyReady', false);
  end if;
  -- Repetir ready após uma falha de rede é seguro: não reinicia o cronômetro.
  if s.status = 'active' and s.attempts = 0 and s.first_pos is null
      and cardinality(s.matched_positions) = 0 then
    return jsonb_build_object('started', true, 'alreadyReady', true);
  end if;
  raise exception 'SESSION_NOT_PREPARING';
end; $$;

revoke execute on function public.memory_mark_ready(uuid,text) from PUBLIC, anon, authenticated;
grant execute on function public.memory_mark_ready(uuid,text) to service_role;

commit;

-- Inspeção opcional:
-- select status, count(*) from public.memory_ranking_sessions group by status;
