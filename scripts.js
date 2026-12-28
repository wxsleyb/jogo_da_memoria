'use strict';

/* Jogo da Memória — pares de cartas com imagens do Picsum Photos. */

const $ = (selector) => document.querySelector(selector);
const ui = {
  board: $('#game-board'), hint: $('#board-hint'), stage: $('#board-stage'),
  presets: [...document.querySelectorAll('.preset')],
  start: $('#start-button'), startLabel: $('#start-button-label'),
  previewStart: $('#preview-start'), status: $('#setup-message'),
  attempts: $('#attempts-value'), time: $('#time-value'), pairs: $('#pairs-value'),
  level: $('#level-label'), progress: $('#progress-fill'), progressText: $('#progress-text'),
  progressTrack: $('#progress-track'), best: $('#best-record'),
  pause: $('#pause-button'), pauseOverlay: $('#pause-overlay'), resume: $('#resume-button'),
  zoomIn: $('#zoom-in'), zoomOut: $('#zoom-out'), zoomLabel: $('#zoom-label'),
  sound: $('#sound-toggle'), soundIcon: $('#sound-icon'),
  dialog: $('#win-dialog'), winTime: $('#win-time'), winAttempts: $('#win-attempts'),
  winPairs: $('#win-pairs'), winStars: $('#win-stars'), winRecord: $('#win-record'),
  closeWin: $('#close-win'), playAgain: $('#play-again'),
  rankingButton: $('#ranking-button'), rankingDialog: $('#ranking-dialog'),
  rankingClose: $('#ranking-close'), rankingPairs: $('#ranking-pairs'),
  rankingRows: $('#ranking-rows'), rankingStatus: $('#ranking-status'),
  connectionNote: $('#connection-note'),
  publishPanel: $('#publish-panel'), publishScore: $('#publish-score'),
  nickname: $('#ranking-nickname'), publishMessage: $('#publish-message'),
  publishInputRow: $('#publish-input-row'), viewRankingAfterPublish: $('#view-ranking-after-publish'),
  localNotice: $('#ranking-local-notice'), turnstile: $('#turnstile-target')
};

const game = {
  pairs: 3, attempts: 0, matches: 0, first: null, second: null,
  locked: false, running: false, paused: false, finished: false,
  startedAt: 0, elapsedMs: 0, timerId: null, flipTimeout: null,
  version: 0, zoom: 1, soundEnabled: false,
  onlineSession: null, onlineImages: null, preparing: false, rankingRequest: 0
};

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function readPairs() {
  return Number(ui.presets.find((button) => button.classList.contains('is-selected'))?.dataset.pairs || game.pairs);
}

function difficultyLabel(pairs) {
  if (pairs === 3) return 'FÁCIL';
  if (pairs === 6) return 'MÉDIO';
  if (pairs === 12) return 'DIFÍCIL';
  if (pairs === 16) return 'MUITO DIFÍCIL';
  return `${pairs} PARES`;
}

function setMessage(text, isError = false) {
  ui.status.textContent = text;
  ui.status.classList.toggle('is-error', isError);
}

function updatePresetSelection(selectedPairs = readPairs()) {
  ui.presets.forEach((button) => {
    const selected = Number(button.dataset.pairs) === Number(selectedPairs);
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  if (!game.running) {
    game.pairs = Number(selectedPairs);
    game.matches = 0;
    game.attempts = 0;
    previewBoard(game.pairs);
    updateLevel(game.pairs);
    updateStatistics();
    updateBestRecord();
  }
}

function setBoardColumns(pairs, preview = false) {
  const count = pairs * 2;
  const columns = count <= 8 ? 3 : count <= 16 ? 4 : count <= 24 ? 6 : 8;
  const tablet = Math.min(columns, 6);
  const mobile = count <= 8 ? 3 : 4;
  ui.board.style.setProperty('--cols-desktop', columns);
  ui.board.style.setProperty('--cols-tablet', tablet);
  ui.board.style.setProperty('--cols-mobile', mobile);
  ui.board.style.setProperty('--board-base-width', `${columns * 110 + (columns - 1) * 12}px`);
  ui.board.style.setProperty('--board-scale', game.zoom);
}

function previewBoard(pairs = game.pairs) {
  ui.board.classList.add('is-preview');
  ui.board.replaceChildren();
  setBoardColumns(pairs, true);
  const fragment = document.createDocumentFragment();
  for (let index = 0; index < pairs * 2; index++) {
    const card = document.createElement('div');
    card.className = 'preview-card';
    fragment.appendChild(card);
  }
  ui.board.appendChild(fragment);
  ui.hint.hidden = false;
  ui.hint.querySelector('.board-hint-card strong').textContent = 'PRONTO PARA JOGAR?';
  ui.hint.querySelector('.board-hint-card p').textContent = 'Escolha uma dificuldade e clique em iniciar para revelar as cartas.';
  ui.previewStart.hidden = false;
}

function updateLevel(pairs = game.pairs) {
  ui.level.textContent = `${difficultyLabel(pairs)} · ${pairs} PARES`;
}

function formatTime(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000);
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function elapsedTime() {
  if (game.running && !game.paused && !game.finished) {
    return game.elapsedMs + performance.now() - game.startedAt;
  }
  return game.elapsedMs;
}

function updateTimer() {
  ui.time.textContent = formatTime(elapsedTime());
}

function updateStatistics() {
  ui.attempts.textContent = String(game.attempts);
  ui.pairs.innerHTML = `${game.matches} <span class="stat-total">/ ${game.pairs}</span>`;
  const percent = game.matches / game.pairs * 100;
  ui.progress.style.width = `${percent}%`;
  ui.progressText.textContent = `${Math.round(percent)}% concluído`;
  ui.progressTrack.setAttribute('aria-valuemax', String(game.pairs));
  ui.progressTrack.setAttribute('aria-valuenow', String(game.matches));
  updateTimer();
}

function getRecordKey() {
  return `jogo-memoria-best-${game.pairs}`;
}

function readRecord() {
  try {
    const data = JSON.parse(localStorage.getItem(getRecordKey()) || 'null');
    if (data && Number.isFinite(data.attempts) && Number.isFinite(data.timeMs)) return data;
  } catch (_error) { /* ignore */ }
  return null;
}

function updateBestRecord() {
  const previousPairs = game.pairs;
  if (!game.running) game.pairs = readPairs();
  const record = readRecord();
  ui.best.textContent = record ? `${record.attempts} tent. · ${formatTime(record.timeMs)}` : '—';
  game.pairs = previousPairs;
}

function saveRecord(timeMs) {
  const previous = readRecord();
  const isBetter = !previous || game.attempts < previous.attempts ||
    (game.attempts === previous.attempts && timeMs < previous.timeMs);
  if (isBetter) {
    try { localStorage.setItem(getRecordKey(), JSON.stringify({attempts: game.attempts, timeMs})); }
    catch (_error) { /* ignore */ }
  }
  return isBetter;
}

// Áudio com desbloqueio por toque: Safari/Chrome no iPhone usam WebKit.
let audioContext;
function getAudioContext() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!audioContext || audioContext.state === 'closed') {
    audioContext = new AudioContextClass();
  }
  return audioContext;
}

async function sound(type) {
  if (!game.soundEnabled) return;
  try {
    // No iOS, sinaliza reprodução de mídia para reduzir o bloqueio pelo modo silencioso.
    // A API é opcional e pode não existir em todos os navegadores.
    try {
      if ('audioSession' in navigator && navigator.audioSession) {
        navigator.audioSession.type = 'playback';
      }
    } catch (_error) { /* Não impedir áudio em navegadores sem suporte. */ }

    const context = getAudioContext();
    if (!context) return;
    // O iOS pode suspender ou interromper o contexto ao trocar de app/aba.
    // Aguarde a retomada ANTES de agendar os osciladores.
    if (context.state !== 'running') await context.resume();
    if (!game.soundEnabled || context.state !== 'running') return;

    const tones = type === 'win' ? [523, 659, 784] : type === 'match' ? [560, 760] :
      type === 'wrong' ? [280, 220] : [480];
    const start = context.currentTime + 0.01;
    tones.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const at = start + index * 0.085;
      oscillator.type = type === 'wrong' ? 'triangle' : 'square';
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.085, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.13);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    });
  } catch (_error) { /* Áudio opcional não interrompe a partida. */ }
}

// Caso o iOS tenha suspendido o áudio, uma nova interação libera o contexto.
document.addEventListener('pointerdown', () => {
  if (game.soundEnabled && audioContext && audioContext.state !== 'running') {
    audioContext.resume().catch(() => {});
  }
}, {passive: true});

function cancelActiveTimers() {
  clearInterval(game.timerId);
  clearTimeout(game.flipTimeout);
  game.timerId = null;
  game.flipTimeout = null;
}

function photoUrl(seed, id, retry = 0) {
  return `https://picsum.photos/seed/memoria-${seed}-${id}-${retry}/320/400`;
}

function createCard(item, position, photoSeed, version) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'card';
  card.dataset.pair = String(item.id);
  card.setAttribute('aria-label', `Carta ${position + 1}, virada para baixo`);
  card.setAttribute('aria-pressed', 'false');

  const inner = document.createElement('span');
  inner.className = 'card-inner';
  const back = document.createElement('span');
  back.className = 'card-face card-back';
  const front = document.createElement('span');
  front.className = 'card-face card-front';

  const image = document.createElement('img');
  image.className = 'front-image';
  image.alt = '';
  image.loading = 'eager';
  image.decoding = 'async';
  image.src = photoUrl(photoSeed, item.id);
  let retries = 0;
  image.addEventListener('error', () => {
    if (version !== game.version) return;
    if (retries < 2) {
      retries += 1;
      image.src = photoUrl(photoSeed, item.id, retries);
    } else {
      card.classList.add('photo-error');
      setMessage('Algumas imagens das cartas não carregaram. Verifique sua conexão e reinicie a partida.', true);
    }
  });

  front.appendChild(image);
  inner.append(back, front);
  card.appendChild(inner);
  card.addEventListener('click', () => flipCard(card, item, position, version));
  return card;
}

// O servidor informa somente as imagens disponíveis, nunca as posições dos pares.
// Guardamos DUAS instâncias carregadas de cada imagem e movemos os elementos para
// as cartas quando forem autorizadas pelo servidor. Não há novo src nem novo download
// ao revelar ou virar novamente uma carta que já foi vista.
async function preloadOnlinePhotos(assets, pairs, version) {
  if (!Array.isArray(assets) || assets.length !== pairs ||
      new Set(assets).size !== pairs ||
      assets.some(src => typeof src !== 'string' ||
        !/^https:\/\/picsum\.photos\/seed\/memoria-[a-z0-9-]+\/320\/400$/.test(src))) {
    throw new Error('A lista de cartas recebida é inválida. Atualize o servidor do ranking.');
  }
  const cache = new Map();
  let completed = 0;
  let nextIndex = 0;

  async function loadOne(src) {
    let lastError;
    for (let attempt = 0; attempt < 2; attempt++) {
      const image = new Image();
      image.className = 'front-image';
      image.alt = '';
      image.decoding = 'async';
      try {
        await new Promise((resolve, reject) => {
          let done = false;
          const timer = setTimeout(() => finish(false), 18000);
          function finish(ok) {
            if (done) return;
            done = true;
            clearTimeout(timer);
            image.onload = image.onerror = null;
            if (ok && image.naturalWidth > 0) resolve();
            else reject(new Error('Falha ao carregar uma das imagens das cartas.'));
          }
          image.onload = () => finish(true);
          image.onerror = () => finish(false);
          image.src = src;
          if (image.complete) finish(image.naturalWidth > 0);
        });
        if (typeof image.decode === 'function') await image.decode();
        return image;
      } catch (error) { lastError = error; }
    }
    throw lastError || new Error('Não foi possível carregar as cartas.');
  }

  async function worker() {
    while (nextIndex < assets.length && version === game.version) {
      const src = assets[nextIndex++];
      const first = await loadOne(src);
      const second = await loadOne(src);
      if (version !== game.version) return;
      cache.set(src, [first, second]);
      completed++;
      const info = `Carregando cartas... ${completed} de ${pairs}`;
      setMessage(info);
      ui.hint.querySelector('.board-hint-card p').textContent = info + '. O cronômetro ainda está parado.';
    }
  }
  await Promise.all(Array.from({length:Math.min(4,pairs)},() => worker()));
  if (version !== game.version) throw new Error('Preparação cancelada.');
  if (cache.size !== pairs) throw new Error('Não foi possível preparar todas as cartas.');
  return cache;
}

function createOnlineCard(position, version) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'card';
  card.dataset.pos = String(position);
  card.setAttribute('aria-label', `Carta ${position + 1}, virada para baixo`);
  card.setAttribute('aria-pressed', 'false');
  const inner = document.createElement('span');
  inner.className = 'card-inner';
  const back = document.createElement('span');
  back.className = 'card-face card-back';
  const front = document.createElement('span');
  front.className = 'card-face card-front';
  const image = document.createElement('img');
  image.className = 'front-image';
  image.alt = '';
  image.decoding = 'async';
  front.appendChild(image);
  inner.append(back, front);
  card.appendChild(inner);
  card.addEventListener('click', () => flipOnlineCard(card, position, version));
  return card;
}

async function flipOnlineCard(card, position, version) {
  if (version !== game.version || !game.running || game.paused || game.finished || game.locked ||
      card.disabled || card.classList.contains('is-flipped')) return;
  game.locked = true;
  try {
    let result;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        result = await RankingOnline.request('flip', {
          sessionId: game.onlineSession.sessionId,
          token: game.onlineSession.token,
          position
        });
        break;
      } catch (error) {
        if (error.status === 429 && attempt === 0) {
          await new Promise(resolve => setTimeout(resolve, 150));
        } else throw error;
      }
    }
    if (version !== game.version) return;
    const move = result.move;
    if (card.dataset.photoReady !== 'true') {
      const ready = game.onlineImages?.get(move.src);
      const image = ready?.pop();
      if (!image || !image.complete || image.naturalWidth === 0)
        throw new Error('Carta não preparada. Reinicie a partida para evitar atraso no ranking.');
      card.querySelector('.card-front').replaceChildren(image);
      card.dataset.photoReady = 'true';
    }
    card.classList.add('is-flipped');
    card.setAttribute('aria-pressed', 'true');
    card.setAttribute('aria-label', `Carta ${position + 1} revelada`);
    sound('flip');
    if (move.first) {
      game.first = {card, position};
      game.locked = false;
      return;
    }
    const first = game.first;
    if (!first) throw new Error('A partida perdeu o estado. Inicie outra partida.');
    game.attempts = move.attempts;
    game.matches = move.matches;
    updateStatistics();
    if (move.matched) {
      sound('match');
      game.flipTimeout = setTimeout(() => {
        if (version !== game.version) return;
        first.card.classList.add('is-matched');
        card.classList.add('is-matched');
        first.card.disabled = true;
        card.disabled = true;
        game.first = null;
        game.locked = false;
        if (move.finished) finishGame(move.elapsedMs);
      }, 380);
    } else {
      first.card.classList.add('is-wrong');
      card.classList.add('is-wrong');
      sound('wrong');
      game.flipTimeout = setTimeout(() => {
        if (version !== game.version) return;
        for (const flipped of [first.card, card]) {
          flipped.classList.remove('is-flipped', 'is-wrong');
          flipped.setAttribute('aria-pressed', 'false');
          flipped.setAttribute('aria-label', `Carta ${Number(flipped.dataset.pos) + 1}, virada para baixo`);
          // Mantém a imagem previamente carregada na carta, sem novo acesso à rede.
        }
        game.first = null;
        game.locked = false;
      }, 960);
    }
  } catch (error) {
    if (version !== game.version) return;
    // Não repetimos operações ambíguas automaticamente; o servidor pode já tê-las recebido.
    game.locked = true;
    game.running = false;
    cancelActiveTimers();
    ui.pause.disabled = true;
    ui.startLabel.textContent = 'Nova partida';
    setMessage(`${error.message || 'Erro de conexão.'} Inicie uma nova partida para continuar.`, true);
  }
}

async function startGame() {
  const pairs = readPairs();
  const version = ++game.version;
  if (ui.dialog.open) ui.dialog.close();
  cancelActiveTimers();
  game.onlineSession = null;
  game.onlineImages = null;
  game.preparing = true;
  ui.presets.forEach(button => { button.disabled = true; });
  game.pairs = pairs;
  game.attempts = 0;
  game.matches = 0;
  game.first = null;
  game.second = null;
  game.locked = true;
  game.running = false;
  game.paused = false;
  game.finished = false;
  game.elapsedMs = 0;
  ui.start.disabled = true;
  ui.startLabel.textContent = 'Preparando...';
  ui.hint.hidden = false;
  ui.hint.querySelector('.board-hint-card strong').textContent = 'PREPARANDO O JOGO';
  ui.hint.querySelector('.board-hint-card p').textContent = 'Preparando a partida e as cartas. O cronômetro ainda não começou.';
  ui.previewStart.hidden = true;
  ui.pauseOverlay.hidden = true;
  ui.pause.disabled = true;
  updateLevel(pairs);
  updateStatistics();
  updateBestRecord();
  setMessage('Preparando o tabuleiro...');
  let localFallback = false;
  try {
    const fragment = document.createDocumentFragment();
    if (RankingOnline.enabled) {
      try {
        game.onlineSession = await RankingOnline.request('start', {pairs});
      } catch (error) {
        localFallback = true;
        ui.connectionNote.classList.remove('is-connected');
        ui.connectionNote.textContent = 'Ranking indisponível no momento. Partidas locais não são publicadas.';
      }
    }
    if (version !== game.version) return;
    if (game.onlineSession) {
      // Nenhuma posição é revelada nesta etapa. A função start retorna somente
      // a lista embaralhada de URLs (uma por par), separada do baralho secreto.
      game.onlineImages = await preloadOnlinePhotos(game.onlineSession.assets, pairs, version);
      if (version !== game.version) return;
      setMessage('Cartas prontas! Confirmando início oficial no Supabase...');
      ui.hint.querySelector('.board-hint-card p').textContent = 'Cartas prontas. Confirmando início oficial no servidor...';
      await RankingOnline.request('ready', {
        sessionId: game.onlineSession.sessionId,
        token: game.onlineSession.token
      });
      if (version !== game.version) return;
      ui.connectionNote.classList.add('is-connected');
      ui.connectionNote.textContent = 'Ranking online conectado. Esta partida pode entrar no Top 20.';
      for (let position = 0; position < pairs * 2; position++) {
        fragment.appendChild(createOnlineCard(position, version));
      }
    } else {
      const items = shuffle(Array.from({length: pairs}, (_unused, index) => [
        {id: index}, {id: index}
      ]).flat());
      const photoSeed = Math.floor(Math.random() * 100000000);
      items.forEach((item, position) => fragment.appendChild(
        createCard(item, position, photoSeed, version)
      ));
    }
    ui.board.replaceChildren(fragment);
    ui.board.classList.remove('is-preview');
    setBoardColumns(pairs);
    ui.hint.hidden = true;
    game.preparing = false;
    game.running = true;
    game.locked = false;
    game.startedAt = performance.now();
    ui.pause.disabled = false;
    ui.pause.innerHTML = '<span aria-hidden="true">Ⅱ</span> Pausar';
    ui.startLabel.textContent = 'Reiniciar partida';
    updateStatistics();
    game.timerId = setInterval(updateTimer, 200);
    setMessage(game.onlineSession ? 'Partida online: esta pontuação poderá entrar no ranking!' :
      localFallback ? 'Ranking indisponível. Você está jogando uma partida local.' :
      'Partida local. Para publicar recordes, configure o Supabase.');
  } catch (error) {
    if (version !== game.version) return;
    game.locked = false;
    game.running = false;
    game.preparing = false;
    if (game.onlineSession) {
      ui.connectionNote.classList.remove('is-connected');
      ui.connectionNote.textContent = 'Não foi possível preparar as cartas. A partida ranqueada não foi iniciada.';
    }
    game.onlineSession = null;
    game.onlineImages = null;
    ui.startLabel.textContent = 'Tentar novamente';
    previewBoard(pairs);
    setMessage(error.message || 'Não foi possível preparar o jogo.', true);
  } finally {
    if (version === game.version) {
      ui.start.disabled = false;
      ui.presets.forEach(button => { button.disabled = false; });
    }
  }
}

function flipCard(card, item, position, version) {
  if (version !== game.version || !game.running || game.finished || game.paused || game.locked ||
      card.classList.contains('is-flipped') || card.classList.contains('is-matched')) return;
  card.classList.add('is-flipped');
  card.setAttribute('aria-label', `Carta ${position + 1}: carta revelada`);
  card.setAttribute('aria-pressed', 'true');
  sound('flip');
  if (!game.first) {
    game.first = {card, item, position};
    return;
  }
  game.second = {card, item, position};
  game.attempts++;
  game.locked = true;
  updateStatistics();
  const first = game.first;
  const second = game.second;
  if (first.item.id === second.item.id) {
    sound('match');
    game.flipTimeout = setTimeout(() => {
      if (version !== game.version) return;
      first.card.classList.add('is-matched');
      second.card.classList.add('is-matched');
      first.card.disabled = true;
      second.card.disabled = true;
      first.card.setAttribute('aria-label', `Par encontrado: carta ${first.position + 1}`);
      second.card.setAttribute('aria-label', `Par encontrado: carta ${second.position + 1}`);
      game.matches++;
      game.first = game.second = null;
      game.locked = false;
      updateStatistics();
      if (game.matches === game.pairs) finishGame();
    }, 380);
  } else {
    first.card.classList.add('is-wrong');
    second.card.classList.add('is-wrong');
    sound('wrong');
    game.flipTimeout = setTimeout(() => {
      if (version !== game.version) return;
      [first, second].forEach(({card: c, position: p}) => {
        c.classList.remove('is-flipped', 'is-wrong');
        c.setAttribute('aria-label', `Carta ${p + 1}, virada para baixo`);
        c.setAttribute('aria-pressed', 'false');
      });
      game.first = game.second = null;
      game.locked = false;
    }, 960);
  }
}

async function pauseGame() {
  if (!game.running || game.finished || game.locked) return;
  const wasPaused = game.paused;
  const version = game.version;
  if (game.onlineSession) {
    game.locked = true;
    ui.pause.disabled = true;
    ui.resume.disabled = true;
    try {
      await RankingOnline.request(wasPaused ? 'resume' : 'pause', {
        sessionId: game.onlineSession.sessionId,
        token: game.onlineSession.token
      });
      if (version !== game.version) return;
    } catch (error) {
      if (version !== game.version) return;
      setMessage(error.message || 'Falha ao alterar a pausa. Tente novamente.', true);
      game.locked = false;
      ui.pause.disabled = false;
      ui.resume.disabled = false;
      return;
    }
    game.locked = false;
    ui.pause.disabled = false;
    ui.resume.disabled = false;
  }
  if (wasPaused) {
    game.startedAt = performance.now();
    game.paused = false;
    ui.pauseOverlay.hidden = true;
    ui.pause.innerHTML = '<span aria-hidden="true">Ⅱ</span> Pausar';
    game.timerId = setInterval(updateTimer, 200);
    setMessage('Partida retomada. Boa sorte!');
  } else {
    game.elapsedMs = elapsedTime();
    game.paused = true;
    clearInterval(game.timerId);
    game.timerId = null;
    ui.pauseOverlay.hidden = false;
    ui.pause.innerHTML = '<span aria-hidden="true">▶</span> Retomar';
    updateTimer();
    setMessage('Partida pausada. O cronômetro está parado.');
  }
}

function finishGame(serverElapsedMs = null) {
  game.elapsedMs = serverElapsedMs === null ? elapsedTime() : serverElapsedMs;
  game.finished = true;
  game.running = false;
  cancelActiveTimers();
  ui.pause.disabled = true;
  ui.startLabel.textContent = 'Nova partida';
  updateStatistics();
  const newRecord = saveRecord(game.elapsedMs);
  updateBestRecord();
  ui.winTime.textContent = formatTime(game.elapsedMs);
  ui.winAttempts.textContent = String(game.attempts);
  ui.winPairs.textContent = String(game.pairs);
  const stars = game.attempts <= game.pairs * 2 ? 3 : game.attempts <= game.pairs * 3 ? 2 : 1;
  ui.winStars.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
  ui.winStars.setAttribute('aria-label', `${stars} de 3 estrelas`);
  ui.winRecord.textContent = newRecord ? 'Novo recorde pessoal!' : 'Muito bem! Tente superar seu recorde.';
  ui.publishPanel.hidden = !game.onlineSession;
  ui.localNotice.hidden = Boolean(game.onlineSession);
  ui.publishMessage.textContent = '';
  ui.publishInputRow.hidden = false;
  ui.turnstile.hidden = false;
  ui.viewRankingAfterPublish.hidden = true;
  ui.nickname.value = '';
  ui.publishScore.disabled = false;
  if (game.onlineSession && RankingOnline.turnstileEnabled()) {
    RankingOnline.prepareTurnstile(ui.turnstile).catch(error => {
      ui.publishMessage.textContent = error.message;
    });
  }
  setMessage('Vitória! Você encontrou todos os pares.');
  sound('win');
  if (typeof ui.dialog.showModal === 'function') ui.dialog.showModal();
  else ui.dialog.setAttribute('open', '');
}

async function submitScore() {
  if (!game.onlineSession || !game.finished) return;
  const nickname = ui.nickname.value.normalize('NFKC').trim();
  if (nickname.length < 3 || nickname.length > 18) {
    ui.publishMessage.textContent = 'Escolha um apelido de 3 a 18 caracteres.';
    return;
  }
  if (RankingOnline.turnstileEnabled() && !RankingOnline.currentTurnstileToken()) {
    ui.publishMessage.textContent = 'Conclua a verificação de segurança.';
    return;
  }
  ui.publishScore.disabled = true;
  ui.publishMessage.textContent = 'Publicando resultado...';
  try {
    const response = await RankingOnline.request('publish', {
      sessionId: game.onlineSession.sessionId,
      token: game.onlineSession.token,
      playerToken: RankingOnline.playerToken(nickname),
      nickname,
      turnstileToken: RankingOnline.currentTurnstileToken()
    });
    ui.publishMessage.textContent = response.result.saved
      ? 'Resultado salvo! Confira a classificação da sua dificuldade.'
      : 'Seu recorde anterior nessa dificuldade continua valendo.';
    ui.publishInputRow.hidden = true;
    ui.turnstile.hidden = true;
    ui.viewRankingAfterPublish.hidden = false;
  } catch (error) {
    ui.publishMessage.textContent = error.message || 'Não foi possível publicar.';
    ui.publishScore.disabled = false;
  }
}

async function openRanking(pairs = readPairs()) {
  ui.rankingPairs.value = String(pairs);
  if (!ui.rankingDialog.open) ui.rankingDialog.showModal();
  await loadRanking();
}

async function loadRanking() {
  const requestNo = ++game.rankingRequest;
  ui.rankingRows.replaceChildren();
  if (!RankingOnline.enabled) {
    ui.rankingStatus.textContent = 'Ranking ainda não conectado. Configure ranking-config.js e publique a função no Supabase.';
    return;
  }
  ui.rankingStatus.textContent = 'Consultando Top 20...';
  try {
    const result = await RankingOnline.request('top', {pairs: Number(ui.rankingPairs.value)});
    if (requestNo !== game.rankingRequest) return;
    const rows = result.results || [];
    const fragment = document.createDocumentFragment();
    rows.slice(0, 20).forEach((score, index) => {
      const row = document.createElement('tr');
      const cells = [index < 3 ? ['🥇','🥈','🥉'][index] : `${index+1}º`,
        score.nickname, String(score.attempts), formatTime(score.elapsed_ms),
        '★'.repeat(score.stars) + '☆'.repeat(3-score.stars)];
      cells.forEach((value, cellIndex) => {
        const td = document.createElement('td');
        td.textContent = value;
        if (cellIndex === 1) td.className = 'ranking-name';
        if (cellIndex === 4) td.className = 'ranking-stars';
        row.appendChild(td);
      });
      fragment.appendChild(row);
    });
    ui.rankingRows.replaceChildren(fragment);
    ui.rankingStatus.textContent = rows.length
      ? 'Classificação atualizada. Menos tentativas e depois menor tempo.'
      : 'Ainda não há resultados publicados nesta dificuldade.';
    ui.connectionNote.textContent = 'Ranking online disponível para partidas concluídas.';
    ui.connectionNote.classList.add('is-connected');
  } catch (error) {
    if (requestNo !== game.rankingRequest) return;
    ui.rankingStatus.textContent = error.message || 'Não foi possível consultar o ranking.';
  }
}

function setZoom(next) {
  game.zoom = Math.max(.7, Math.min(1.3, Math.round(next * 10) / 10));
  ui.board.style.setProperty('--board-scale', game.zoom);
  ui.zoomLabel.textContent = `${Math.round(game.zoom * 100)}%`;
  ui.zoomIn.disabled = game.zoom >= 1.3;
  ui.zoomOut.disabled = game.zoom <= .7;
}

ui.presets.forEach((button) => button.addEventListener('click', () => {
  updatePresetSelection(Number(button.dataset.pairs));
  if (game.running) setMessage('Dificuldade alterada. Clique em Reiniciar para aplicar.');
}));
ui.start.addEventListener('click', startGame);
ui.previewStart.addEventListener('click', startGame);
ui.playAgain.addEventListener('click', startGame);
ui.rankingButton.addEventListener('click', () => openRanking(readPairs()));
ui.viewRankingAfterPublish.addEventListener('click', () => {
  ui.dialog.close();
  openRanking(game.pairs);
});
ui.rankingClose.addEventListener('click', () => ui.rankingDialog.close());
ui.rankingPairs.addEventListener('change', loadRanking);
ui.publishScore.addEventListener('click', submitScore);
ui.nickname.addEventListener('keydown', event => {
  if (event.key === 'Enter') { event.preventDefault(); submitScore(); }
});
ui.closeWin.addEventListener('click', () => ui.dialog.close());
ui.pause.addEventListener('click', pauseGame);
ui.resume.addEventListener('click', pauseGame);
ui.zoomIn.addEventListener('click', () => setZoom(game.zoom + .1));
ui.zoomOut.addEventListener('click', () => setZoom(game.zoom - .1));
ui.sound.addEventListener('click', () => {
  game.soundEnabled = !game.soundEnabled;
  ui.sound.setAttribute('aria-pressed', String(game.soundEnabled));
  const label = game.soundEnabled ? 'Desativar efeitos sonoros' : 'Ativar efeitos sonoros';
  ui.sound.setAttribute('aria-label', label);
  ui.sound.title = label;
  ui.soundIcon.innerHTML = game.soundEnabled
    ? '<path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15 9a4 4 0 0 1 0 6"/><path d="M18 6a8 8 0 0 1 0 12"/>'
    : '<path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="m16 9 5 6m0-6-5 6"/>';
  if (game.soundEnabled) sound('match');
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.running && !game.paused) pauseGame();
});

if (RankingOnline.enabled) {
  ui.connectionNote.textContent = 'Rankings configurados. Conectando ao serviço online...';
} else {
  ui.connectionNote.textContent = 'Ranking ainda não conectado. Você pode jogar localmente.';
}
previewBoard();
updateLevel();
updateStatistics();
updateBestRecord();
setZoom(1);
