'use strict';
/* Cliente público do ranking online: somente acessa a Edge Function.
 * O servidor controla o baralho, as jogadas, o tempo e o envio do resultado.
 */
window.RankingOnline = (() => {
  const cfg = window.RANKING_CONFIG || {};
  // Aceita também o endereço copiado de Data API (/rest/v1/) e
  // a URL completa da Edge Function, normalizando para a URL base.
  const rawUrl = String(cfg.supabaseUrl || '').trim();
  const url = rawUrl
    .replace(/\/(?:rest\/v1|functions\/v1\/memory-ranking)\/?$/i, '')
    .replace(/\/+$/, '');
  const enabled = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url);
  let widgetId = null;
  let widgetToken = '';
  let widgetReady = null;
  const siteKey = String(cfg.turnstileSiteKey || '').trim();

  async function request(action, data = {}) {
    if (!enabled) throw new Error('O ranking online ainda não está configurado.');
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 18000);
    try {
      const response = await fetch(url + '/functions/v1/memory-ranking', {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...data }),
        signal: ctrl.signal
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) { const error=new Error(json.error || 'Não foi possível acessar o ranking online.'); error.status=response.status; throw error; }
      return json;
    } catch (err) {
      if (err && err.name === 'AbortError') throw new Error('A conexão demorou demais. Tente novamente.');
      if (err instanceof TypeError) throw new Error('Não foi possível conectar ao ranking. Confira a configuração e a internet.');
      throw err;
    } finally { clearTimeout(timeout); }
  }
  // Cada apelido salvo no mesmo navegador pode ter seu próprio resultado.
  // Não é uma conta nem impede que apelidos iguais sejam usados em outros aparelhos.
  function randomPlayerId() {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    // Para contextos em que randomUUID não esteja disponível, preserva a aleatoriedade forte.
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map(x => x.toString(16).padStart(2,'0')).join('');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  }
  function playerToken(nickname) {
    const key = 'memoria-ranking-players-v1';
    const nameKey = String(nickname).normalize('NFKC').trim().toLocaleLowerCase('pt-BR');
    try {
      const players = JSON.parse(localStorage.getItem(key) || '{}');
      let token = players[nameKey];
      if (!token || !/^[0-9a-f-]{36}$/i.test(token)) {
        token = randomPlayerId();players[nameKey] = token;
        localStorage.setItem(key, JSON.stringify(players));
      }
      return token;
    } catch (_) {
      if (!playerToken.backup) playerToken.backup = new Map();
      if (!playerToken.backup.has(nameKey)) playerToken.backup.set(nameKey,randomPlayerId());
      return playerToken.backup.get(nameKey);
    }
  }
  function turnstileEnabled() { return Boolean(siteKey); }
  function currentTurnstileToken() { return widgetToken; }
  async function prepareTurnstile(container) {
    if (!siteKey || !container) return;
    if (!widgetReady) {
      widgetReady = new Promise((resolve, reject) => {
        const tag = document.createElement('script');
        tag.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        tag.async = true;
        tag.onload = resolve;
        tag.onerror = () => reject(new Error('Não foi possível carregar a verificação de segurança.'));
        document.head.appendChild(tag);
      });
    }
    await widgetReady;
    widgetToken = '';
    if (widgetId === null) {
      widgetId = window.turnstile.render(container, {
        sitekey: siteKey,
        callback: token => { widgetToken = token; },
        'expired-callback': () => { widgetToken = ''; },
        'error-callback': () => { widgetToken = ''; }
      });
    } else window.turnstile.reset(widgetId);
  }
  return { enabled, request, playerToken, turnstileEnabled, currentTurnstileToken, prepareTurnstile };
})();
