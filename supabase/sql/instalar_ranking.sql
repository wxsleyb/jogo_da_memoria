-- Ranking público do Jogo da Memória: toda escrita passa exclusivamente pela Edge Function.
-- Execute no SQL Editor de um projeto Supabase novo, dedicado a este jogo.

create table if not exists public.memory_ranking_sessions (
  id uuid primary key default gen_random_uuid(),
  secret_hash text not null check (secret_hash ~ '^[a-f0-9]{64}$'),
  pairs smallint not null check (pairs in (3,6,12,16)),
  deck jsonb not null check (jsonb_typeof(deck) = 'array'),
  first_pos smallint,
  matched_positions smallint[] not null default '{}',
  attempts integer not null default 0 check (attempts >= 0),
  status text not null default 'active' check (status in ('active','paused','finished')),
  started_at timestamptz not null default now(),
  paused_since timestamptz,
  paused_ms bigint not null default 0,
  elapsed_ms integer,
  published_at timestamptz,
  last_flip_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists memory_sessions_created_idx on public.memory_ranking_sessions(created_at);

create table if not exists public.memory_ranking_scores (
  id uuid primary key default gen_random_uuid(),
  pairs smallint not null check (pairs in (3,6,12,16)),
  player_hash text not null check (player_hash ~ '^[a-f0-9]{64}$'),
  nickname varchar(18) not null,
  attempts integer not null check (attempts >= pairs),
  elapsed_ms integer not null check (elapsed_ms > 0),
  stars smallint not null check (stars between 1 and 3),
  completed_at timestamptz not null default now(),
  unique (pairs, player_hash)
);
create index if not exists memory_ranking_order_idx on public.memory_ranking_scores(pairs,attempts,elapsed_ms,completed_at);

create table if not exists public.memory_ranking_limits (
  key_hash text not null,
  action text not null,
  window_start timestamptz not null,
  quantity integer not null default 0,
  primary key (key_hash,action,window_start)
);

-- Nenhuma tabela pode ser lida ou alterada diretamente por visitantes anônimos.
alter table public.memory_ranking_sessions enable row level security;
alter table public.memory_ranking_scores enable row level security;
alter table public.memory_ranking_limits enable row level security;
revoke all on public.memory_ranking_sessions from anon, authenticated, public;
revoke all on public.memory_ranking_scores from anon, authenticated, public;
revoke all on public.memory_ranking_limits from anon, authenticated, public;
-- A função utiliza a chave service_role APENAS no ambiente do Supabase.
grant all on public.memory_ranking_sessions to service_role;
grant all on public.memory_ranking_scores to service_role;
grant all on public.memory_ranking_limits to service_role;

-- Limitação de requisições por período: atualização atômica, resistente a concorrência.
create or replace function public.memory_check_rate_limit(
  p_key_hash text, p_action text, p_window_seconds integer, p_max_count integer
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare v_window timestamptz; v_count integer;
begin
  if p_key_hash !~ '^[a-f0-9]{64}$' or p_action !~ '^[a-z_]{1,32}$'
     or p_window_seconds < 30 or p_max_count < 1 then
    raise exception 'INVALID_LIMIT';
  end if;
  v_window := to_timestamp(floor(extract(epoch from clock_timestamp()) / p_window_seconds) * p_window_seconds);
  insert into public.memory_ranking_limits(key_hash,action,window_start,quantity)
    values(p_key_hash,p_action,v_window,1)
    on conflict(key_hash,action,window_start)
    do update set quantity = public.memory_ranking_limits.quantity + 1
    returning quantity into v_count;
  return v_count <= p_max_count;
end; $$;

-- A carta é revelada e a jogada é contabilizada SOMENTE após validação no banco.
-- O JSON do baralho nunca é enviado ao navegador inteiro.
create or replace function public.memory_flip(
  p_session uuid, p_secret_hash text, p_position integer
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  s public.memory_ranking_sessions%rowtype;
  v_card jsonb;
  v_same boolean;
  v_matched smallint[];
  v_attempts integer;
  v_matches integer;
  v_finish boolean;
  v_elapsed integer;
begin
  select * into s from public.memory_ranking_sessions
    where id=p_session and secret_hash=p_secret_hash for update;
  if not found then raise exception 'SESSION_INVALID'; end if;
  if s.status <> 'active' or s.created_at < clock_timestamp() - interval '90 minutes' then
    raise exception 'SESSION_NOT_ACTIVE';
  end if;
  if p_position is null or p_position < 0 or p_position >= s.pairs*2 then
    raise exception 'INVALID_POSITION';
  end if;
  if p_position = any(s.matched_positions) or (s.first_pos is not null and p_position=s.first_pos) then
    raise exception 'CARD_ALREADY_OPEN';
  end if;
  if s.attempts >= 400 then raise exception 'SESSION_LIMIT'; end if;
  -- Intervalo mínimo entre jogadas reduz automações de cliques em massa.
  if s.last_flip_at is not null and clock_timestamp() - s.last_flip_at < interval '35 milliseconds' then
    raise exception 'TOO_FAST';
  end if;

  v_card := s.deck -> p_position;
  if s.first_pos is null then
    update public.memory_ranking_sessions set first_pos=p_position, last_flip_at=clock_timestamp()
      where id=s.id;
    return jsonb_build_object('first',true,'src',v_card->>'src','nome',v_card->>'nome',
      'attempts',s.attempts,'matches',cardinality(s.matched_positions)/2,'finished',false);
  end if;

  v_same := (s.deck -> s.first_pos ->> 'pairId') = (v_card ->> 'pairId');
  v_attempts := s.attempts + 1;
  v_matched := s.matched_positions;
  if v_same then
    v_matched := array_append(array_append(v_matched,s.first_pos),p_position::smallint);
  end if;
  v_matches := cardinality(v_matched)/2;
  v_finish := v_matches=s.pairs;
  v_elapsed := null;
  if v_finish then
    v_elapsed := greatest(1, floor(extract(epoch from (clock_timestamp()-s.started_at))*1000 - s.paused_ms)::integer);
  end if;
  update public.memory_ranking_sessions
    set attempts=v_attempts, matched_positions=v_matched, first_pos=null,
        last_flip_at=clock_timestamp(), status=case when v_finish then 'finished' else 'active' end,
        elapsed_ms=case when v_finish then v_elapsed else null end
    where id=s.id;
  return jsonb_build_object('first',false,'src',v_card->>'src','nome',v_card->>'nome',
    'matched',v_same,'attempts',v_attempts,'matches',v_matches,
    'finished',v_finish,'elapsedMs',v_elapsed);
end; $$;

create or replace function public.memory_set_paused(
  p_session uuid, p_secret_hash text, p_pause boolean
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare s public.memory_ranking_sessions%rowtype; v_ms bigint;
begin
  select * into s from public.memory_ranking_sessions where id=p_session and secret_hash=p_secret_hash for update;
  if not found then raise exception 'SESSION_INVALID'; end if;
  if s.created_at < clock_timestamp()-interval '90 minutes' then raise exception 'SESSION_EXPIRED'; end if;
  if p_pause then
    if s.status <> 'active' then raise exception 'INVALID_PAUSE'; end if;
    update public.memory_ranking_sessions set status='paused', paused_since=clock_timestamp() where id=s.id;
    return jsonb_build_object('paused',true);
  else
    if s.status <> 'paused' then raise exception 'INVALID_RESUME'; end if;
    v_ms := floor(extract(epoch from (clock_timestamp()-s.paused_since))*1000)::bigint;
    update public.memory_ranking_sessions
      set status='active', paused_since=null, paused_ms=paused_ms+v_ms where id=s.id;
    return jsonb_build_object('paused',false);
  end if;
end; $$;

-- Publicação única por partida; mantém somente a melhor marca de cada apelido por navegador
-- em cada um dos 4 rankings. Apelido é previamente moderado na Edge Function.
create or replace function public.memory_publish(
  p_session uuid, p_secret_hash text, p_player_hash text, p_nickname text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare s public.memory_ranking_sessions%rowtype; v_stars integer; v_saved boolean; v_row_count integer;
begin
  if p_player_hash !~ '^[a-f0-9]{64}$' or char_length(p_nickname) not between 3 and 18 then
    raise exception 'INVALID_PLAYER';
  end if;
  select * into s from public.memory_ranking_sessions where id=p_session and secret_hash=p_secret_hash for update;
  if not found then raise exception 'SESSION_INVALID'; end if;
  if s.status <> 'finished' or s.published_at is not null or s.elapsed_ms is null then
    raise exception 'NOT_READY_TO_PUBLISH';
  end if;
  if s.elapsed_ms < s.pairs*700 then raise exception 'TIME_TOO_SHORT'; end if;
  -- Dados do resultado são EXCLUSIVAMENTE da partida validada no servidor.
  v_stars := case when s.attempts <= s.pairs*2 then 3
                  when s.attempts <= s.pairs*3 then 2 else 1 end;
  insert into public.memory_ranking_scores(pairs,player_hash,nickname,attempts,elapsed_ms,stars)
    values(s.pairs,p_player_hash,p_nickname,s.attempts,s.elapsed_ms,v_stars)
  on conflict(pairs,player_hash) do update
     set nickname=excluded.nickname, attempts=excluded.attempts,
         elapsed_ms=excluded.elapsed_ms, stars=excluded.stars, completed_at=clock_timestamp()
   where excluded.attempts < public.memory_ranking_scores.attempts
      or (excluded.attempts=public.memory_ranking_scores.attempts
          and excluded.elapsed_ms < public.memory_ranking_scores.elapsed_ms);
  get diagnostics v_row_count = row_count;
  v_saved := v_row_count > 0;
  update public.memory_ranking_sessions set published_at=clock_timestamp() where id=s.id;
  return jsonb_build_object('saved',v_saved,'stars',v_stars);
end; $$;

revoke execute on function public.memory_check_rate_limit(text,text,integer,integer) from PUBLIC, anon, authenticated;
revoke execute on function public.memory_flip(uuid,text,integer) from PUBLIC, anon, authenticated;
revoke execute on function public.memory_set_paused(uuid,text,boolean) from PUBLIC, anon, authenticated;
revoke execute on function public.memory_publish(uuid,text,text,text) from PUBLIC, anon, authenticated;
grant execute on function public.memory_check_rate_limit(text,text,integer,integer) to service_role;
grant execute on function public.memory_flip(uuid,text,integer) to service_role;
grant execute on function public.memory_set_paused(uuid,text,boolean) to service_role;
grant execute on function public.memory_publish(uuid,text,text,text) to service_role;

-- Limpeza periódica recomendada por Cron ou SQL manual:
-- delete from public.memory_ranking_sessions where created_at < now()-interval '7 days';
-- delete from public.memory_ranking_limits where window_start < now()-interval '2 days';
