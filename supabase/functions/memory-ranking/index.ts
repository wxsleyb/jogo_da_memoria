/**
 * Ranking online: servidor decide cartas, tentativas e tempo.
 * Deploy: supabase functions deploy memory-ranking --no-verify-jwt
 * NÃO colocar chave secreta em arquivos do GitHub Pages.
 */
import { createClient } from "npm:@supabase/supabase-js@2.95.0";

const VALID_PAIRS = new Set([3, 6, 12, 16]);
const DENIED_WORDS = [
  // Palavrões e insultos
  "merda", "bosta", "porra", "caralho", "carai", "cacete",
  "foda", "foder", "fodase", "fudido", "fudida", "fodido",
  "fodida", "fuder", "fudeu", "puta", "puto", "putaria",
  "prostituta", "prostituto", "vagabunda", "vagabundo", "vadia", "piranha",
  "arrombado", "arrombada", "otario", "otaria", "babaca", "imbecil",
  "idiota", "escroto", "escrota", "corno", "cornudo", "cornuda",
  "filhodaputa", "filhadaputa", "vaicagar", "tomarnocu", "vaitomarnocu", "vaisefoder",
  "vaisefuder",
  // Termos sexuais ou explícitos
  "buceta", "boceta", "xereca", "xoxota", "piroca", "piru",
  "pinto", "penis", "vagina", "punheta", "boquete", "gozada",
  "masturbacao", "porn", "pornografia", "pornhub", "sexo", "sexual",
  "nudes",
  // Ódio, violência, assédio e discriminação
  "nazista", "nazismo", "hitler", "nazi", "racista", "racismo",
  "supremacista", "pedofilo", "pedofilia", "estuprador", "estupradora", "estupro",
  "assassino", "assassina", "genocidio", "terrorista", "traveco", "retardado",
  "retardada",
  // Ofensas em inglês
  "fuck", "fucking", "shit", "bitch", "cunt", "nigger",
  "nigga", "faggot", "dick", "cock", "asshole", "motherfucker",
  "bastard", "slut", "whore", "retard", "bullshit",
];

// Abreviações usadas para contornar a moderação (não inclua siglas muito genéricas).
const DENIED_ABBREVIATIONS = [
  "bct", "fdp", "pqp", "vsf", "tnc", "tmnc", "vtnc", "pnc",
  "kct", "crl", "krl", "crlh", "krlh", "ppk", "sfd", "fck",
  "wtf", "stfu", "gtfo",
];
const sane = (v: unknown) => typeof v === 'string' ? v : '';
const compact = (v: string) => v.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
  .replace(/[013457@$!]/g, ch => ({'0':'o','1':'i','3':'e','4':'a','5':'s','7':'t','@':'a','$':'s','!':'i'}[ch] || ch))
  .replace(/[^a-z]/g, '');

function validateNickname(raw: unknown): string {
  if (typeof raw !== 'string') throw new Error('Digite um apelido de 3 a 18 caracteres.');
  const name = raw.normalize('NFKC').trim().replace(/\s+/g, ' ');
  if (name.length < 3 || name.length > 18 || !/^[\p{Script=Latin}\p{N} ._-]+$/u.test(name))
    throw new Error('Use de 3 a 18 caracteres: letras, números, espaço, ponto, hífen ou underline.');
  if (!/\p{Script=Latin}/u.test(name)) throw new Error('O apelido precisa conter letras.');
  const simplified = compact(name);
  const extra = (Deno.env.get('RANKING_BLOCKED_TERMS') || '').split(',').map(compact).filter(Boolean);
  if ([...DENIED_WORDS, ...DENIED_ABBREVIATIONS, ...extra].some(word => simplified.includes(word)))
    throw new Error('Esse apelido não é permitido. Escolha outro nome.');
  return name;
}

const encoder = new TextEncoder();
async function sha256(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(input));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function secretToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map(b=>b.toString(16).padStart(2,'0')).join('');
}
function randomInt(length: number): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] % length;
}
function shuffle<T>(arr: readonly T[]): T[] {
  const list = [...arr];
  for (let i=list.length-1;i>0;i--) { const j=randomInt(i+1); [list[i],list[j]]=[list[j],list[i]]; }
  return list;
}

async function checkTurnstile(token: unknown, remoteip: string): Promise<void> {
  const secret = Deno.env.get('TURNSTILE_SECRET_KEY');
  if (!secret) return;
  if (typeof token !== 'string' || !token) throw new Error('Confirme a verificação de segurança.');
  const data = new URLSearchParams({secret,response:token});
  if (remoteip) data.set('remoteip',remoteip);
  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method:'POST', body:data, headers:{'Content-Type':'application/x-www-form-urlencoded'}
  });
  const json = await response.json();
  if (!json.success) throw new Error('Verificação de segurança não concluída.');
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin') || '';
  const allowed = (Deno.env.get('RANKING_ALLOWED_ORIGINS') || '').split(',').map(s=>s.trim()).filter(Boolean);
  // O Origin limita solicitações de navegadores, mas não substitui autenticação nem rate limit.
  if (!allowed.includes(origin)) return new Response('Origem não autorizada.', {status:403});
  const cors = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type',
    'Vary': 'Origin',
    'Cache-Control': 'no-store'
  };
  const reply = (data: Record<string,unknown>,status=200) => new Response(JSON.stringify(data), {
    status, headers:{...cors,'Content-Type':'application/json;charset=utf-8'}
  });
  if (req.method==='OPTIONS') return new Response(null,{status:204,headers:cors});
  if (req.method!=='POST') return reply({error:'Método inválido.'},405);

  const supaUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SECRET_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const salt = Deno.env.get('RANKING_IP_SALT');
  if (!supaUrl || !serviceKey || !salt || salt.length < 24) return reply({error:'Servidor ainda não configurado.'},503);
  const db = createClient(supaUrl,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  let body: Record<string, unknown>;
  try {
    const raw = await req.text();
    if(raw.length>4096) return reply({error:'Solicitação muito grande.'},413);
    const parsed = JSON.parse(raw);
    if(!parsed || typeof parsed!=='object' || Array.isArray(parsed)) return reply({error:'Dados inválidos.'},400);
    body = parsed as Record<string,unknown>;
  } catch { return reply({error:'Dados inválidos.'},400); }

  const action = body.action;
  const ip = (req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || 'unknown').split(',')[0].trim();
  // Hash irreversível no banco, sem guardar IP em texto simples.
  const ipHash = await sha256(salt + ':ip:' + ip);
  const rate = async (name: string, period: number, max: number) => {
    const {data,error} = await db.rpc('memory_check_rate_limit',{
      p_key_hash:ipHash,p_action:name,p_window_seconds:period,p_max_count:max
    });
    if (error) throw error;
    return Boolean(data);
  };
  try {
    if (action==='top') {
      const pairs=Number(body.pairs);
      if(!VALID_PAIRS.has(pairs)) return reply({error:'Dificuldade inválida.'},400);
      if(!await rate('top',60,120)) return reply({error:'Muitas consultas. Tente novamente.'},429);
      const {data,error}=await db.from('memory_ranking_scores')
        .select('nickname,attempts,elapsed_ms,stars,completed_at')
        .eq('pairs',pairs)
        .order('attempts',{ascending:true}).order('elapsed_ms',{ascending:true})
        .order('completed_at',{ascending:true}).limit(20);
      if(error) throw error;
      return reply({results:(data||[]).map((row: { nickname: string; attempts: number; elapsed_ms: number; stars: number; completed_at: string })=>({...row,nickname:(()=>{
        try {return validateNickname(row.nickname);} catch {return 'Jogador';}
      })()}))});
    }
    if (action==='start') {
      const pairs=Number(body.pairs);
      if(!VALID_PAIRS.has(pairs)) return reply({error:'Dificuldade inválida.'},400);
      if(!await rate('start',600,30)) return reply({error:'Muitas partidas iniciadas. Tente novamente mais tarde.'},429);
      const gameSeed=secretToken();
      const choices=Array.from({length:pairs},(_,i)=>{
        const src=`https://picsum.photos/seed/memoria-${gameSeed.slice(0,20)}-${i}/320/400`;
        return {src,nome:`Fotografia ${i+1}`};
      });
      const deck=shuffle(choices.flatMap((asset,i)=>[
        {src:asset.src,nome:asset.nome,pairId:i},{src:asset.src,nome:asset.nome,pairId:i}
      ]));
      const token=secretToken();
      const {data,error}=await db.from('memory_ranking_sessions')
        .insert({pairs,secret_hash:await sha256(token),deck,status:'preparing',started_at:null})
        .select('id').single();
      if(error) throw error;
      // Lista de URLs apenas: a ordem não revela o posicionamento de nenhuma carta.
      return reply({sessionId:data.id,token,pairs,assets:shuffle(choices.map(c=>c.src))});
    }
    if (action==='ready' || action==='flip' || action==='pause' || action==='resume' || action==='publish') {
      const sessionId=sane(body.sessionId),token=sane(body.token);
      if(!/^[0-9a-f]{8}-[0-9a-f-]{27,36}$/i.test(sessionId) || !/^[a-f0-9]{64}$/.test(token))
        return reply({error:'Partida inválida.'},400);
      const hash=await sha256(token);
      if (action==='ready') {
        // O cliente só confirma prontidão depois de carregar e decodificar as imagens.
        // O servidor inicia o tempo neste RPC atômico; não confia em hora do cliente.
        const {data,error}=await db.rpc('memory_mark_ready',{
          p_session:sessionId,p_secret_hash:hash
        });
        if(error) throw error;
        return reply({ready:data});
      }
      if (action==='flip') {
        const pos=body.position;
        if(!Number.isInteger(pos) || (pos as number)<0 || (pos as number)>31)
          return reply({error:'Carta inválida.'},400);
        const {data,error}=await db.rpc('memory_flip',{p_session:sessionId,p_secret_hash:hash,p_position:pos});
        if(error) { if (error.message.includes('TOO_FAST')) return reply({error:'Um clique por vez, por favor.'},429); throw error; }
        return reply({move:data});
      }
      if (action==='pause'||action==='resume') {
        const {data,error}=await db.rpc('memory_set_paused',{
          p_session:sessionId,p_secret_hash:hash,p_pause:action==='pause'
        });
        if(error) throw error;
        return reply(data);
      }
      if (!await rate('publish',3600,25)) return reply({error:'Limite de inscrições atingido. Tente mais tarde.'},429);
      const nickname=validateNickname(body.nickname);
      await checkTurnstile(body.turnstileToken,ip==='unknown'?'':ip);
      const playerToken=sane(body.playerToken);
      if(!/^[0-9a-f]{8}-[0-9a-f-]{27,36}$/i.test(playerToken))
        return reply({error:'Identificador do jogador inválido.'},400);
      const playerHash=await sha256(salt+':player:'+playerToken);
      const {data,error}=await db.rpc('memory_publish',{
        p_session:sessionId,p_secret_hash:hash,p_player_hash:playerHash,p_nickname:nickname
      });
      if(error) throw error;
      return reply({result:data});
    }
    return reply({error:'Ação desconhecida.'},400);
  } catch (err) {
    if (err instanceof Error && (/apelido|caracteres|letras|verificação/i).test(err.message))
      return reply({error:err.message},400);
    console.warn('Erro na operação de ranking',action,err instanceof Error ? err.message:'erro desconhecido');
    return reply({error:'Não foi possível concluir a operação. Confira sua conexão e tente novamente.'},400);
  }
});
