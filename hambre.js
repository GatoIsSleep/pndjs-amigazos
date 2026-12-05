// Modo "Juegos del Hambre": simulador por días (mañana, tarde, noche) con los PNDJs
// y exportación de un resumen en vídeo MP4. Usa EVENTOS y ARMAS (eventos.js) y las
// utilidades de la página ($, shuffle, photo, setImg, show, toast, scrollToBox, REDUCE).
const HG = (() => {
  const rnd = (n) => Math.floor(Math.random() * n);
  const pickOne = (a) => a[rnd(a.length)];
  const FASES = ['Mañana', 'Tarde', 'Noche'];

  // ---------- Eventos: "muertes|texto" -> objeto ----------
  function parse(s) {
    const cut = s.indexOf('|');
    const code = s.slice(0, cut), text = s.slice(cut + 1);
    const n = Math.max(1, ...[...text.matchAll(/\{(\d)\}/g)].map((m) => +m[1]));
    const deaths = [], kills = [];
    for (const tok of code.split(' ').filter(Boolean)) {
      if (tok[0] === 'x') { for (const c of tok.slice(1)) deaths.push(+c - 1); continue; }
      const [a, b] = tok.split('>');
      for (const v of b) {
        deaths.push(+v - 1);
        kills.push({ killers: [...a].map((c) => +c - 1), victim: +v - 1 });
      }
    }
    return { raw: s, text, n, deaths, kills };
  }
  const POOL = {
    sangre: EVENTOS.sangre.map(parse),
    dia: EVENTOS.dia.map(parse),
    noche: EVENTOS.noche.map(parse),
    banquete: EVENTOS.banquete.map(parse),
    arena: EVENTOS.arena.map((a) => ({ ...a, eventos: a.eventos.map(parse) })),
  };

  let G = null;          // partida en curso
  let exporting = false;

  const alive = () => G.players.filter((p) => p.alive);
  const plain = (ev, ps) => ev.text.replace(/\{(\d)\}/g, (_, i) => ps[i - 1].m.name);

  // ---------- Inicio ----------
  function start(list, cond) {
    const players = list.map((m) => ({ m, alive: true, kills: 0, diedDay: 0, by: null }));
    let target = 1, dayLimit = 0;
    if (cond === 'last2') target = 2;
    else if (cond === 'last3') target = 3;
    else if (/^d\d+$/.test(cond)) dayLimit = +cond.slice(1);
    if (target >= players.length) target = 1;
    G = {
      players, target, dayLimit, cond,
      day: 0, phase: -1, step: 'intro',
      days: [], used: new Set(), dry: 0,
      feastDay: players.length >= 6 ? 3 + rnd(2) : 0,
      arenaLeft: shuffle(POOL.arena), arenaToday: false,
      weapon: pickOne(ARMAS), winners: null,
    };
    renderIntro();
    show('hg');
    scrollToBox('hg');
  }

  // ---------- Simulación de una fase ----------
  function fatalChance(kind) {
    const d = G.day;
    let p = { sangre: .3, banquete: .4, arena: .38 }[kind] ??
            Math.min(.5, (kind === 'noche' ? .09 : .07) + .03 * d);
    if (G.dry >= 1) p += .2; // si ayer no cayó nadie, la arena se pone más peligrosa
    return Math.min(p, .75);
  }

  function chooseEvent(pool, left, maxDeaths, pFatal) {
    let c = pool.filter((e) => e.n <= left && e.deaths.length <= maxDeaths);
    const wantFatal = maxDeaths > 0 && Math.random() < pFatal;
    const byType = c.filter((e) => (e.deaths.length > 0) === wantFatal);
    if (byType.length) c = byType;
    const fresh = c.filter((e) => !G.used.has(e.raw));
    if (fresh.length) c = fresh;
    // Menos participantes, más probable (para que no todo sean peleas de 4)
    const weights = c.map((e) => 1 / e.n);
    let r = Math.random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < c.length; i++) if ((r -= weights[i]) <= 0) return c[i];
    return c[c.length - 1];
  }

  function runPhase(pool, kind) {
    const order = shuffle(alive());
    const out = [];
    const pFatal = fatalChance(kind);
    let i = 0;
    while (i < order.length && alive().length > G.target) {
      const left = order.length - i;
      const maxDeaths = alive().length - G.target;
      const ev = chooseEvent(pool, left, maxDeaths, pFatal);
      const ps = order.slice(i, i + ev.n);
      i += ev.n;
      G.used.add(ev.raw);
      for (const k of ev.kills) for (const kk of k.killers) ps[kk].kills++;
      const dead = ev.deaths.map((d) => ps[d]);
      for (const d of ev.deaths) {
        const p = ps[d];
        const k = ev.kills.find((x) => x.victim === d);
        p.alive = false; p.diedDay = G.day;
        p.by = k ? k.killers.map((x) => ps[x]) : null;
        G.days[G.day - 1].fallen.push(p);
      }
      const rec = { ev, ps, dead, text: plain(ev, ps) };
      G.days[G.day - 1].events.push(rec);
      out.push(rec);
    }
    return out;
  }

  // ---------- Avance (botón Continuar) ----------
  function next() {
    if (!G || exporting) return;
    if (G.step === 'fallen') {
      if (alive().length <= G.target || (G.dayLimit && G.day >= G.dayLimit)) return finish();
      G.step = 'phase'; G.phase = -1;
    }
    if (G.step === 'intro') { G.step = 'phase'; G.phase = -1; }
    if (G.step === 'phase') {
      if (G.phase === 2 || (G.phase >= 0 && alive().length <= G.target)) {
        G.step = 'fallen';
        return renderFallen();
      }
      if (G.phase === -1) {
        G.day++;
        G.days.push({ fallen: [], events: [], special: null });
        G.arenaToday = false;
      }
      G.phase++;
      const before = G.days[G.day - 1].fallen.length;
      let title = `Día ${G.day} · ${FASES[G.phase]}`, sub = '', kind, pool;
      if (G.day === 1 && G.phase === 0) {
        kind = 'sangre'; pool = POOL.sangre;
        title = 'Día 1 · El baño de sangre';
        sub = 'Suena el gong. Los tributos bajan de sus plataformas y corren hacia la Cornucopia.';
      } else if (G.phase === 0 && G.day === G.feastDay && alive().length > G.target + 1) {
        kind = 'banquete'; pool = POOL.banquete;
        title = `Día ${G.day} · El banquete`;
        sub = 'Los Vigilantes anuncian un banquete en la Cornucopia con algo que cada tributo necesita.';
        G.days[G.day - 1].special = 'El banquete';
      } else if (G.phase === 1 && G.day >= 2 && G.arenaLeft.length && Math.random() < .3) {
        const a = G.arenaLeft.pop();
        kind = 'arena'; pool = a.eventos;
        title = `Día ${G.day} · ${a.nombre}`;
        sub = a.intro;
        G.days[G.day - 1].special = a.nombre;
      } else {
        kind = G.phase === 2 ? 'noche' : 'dia';
        pool = POOL[kind];
        sub = G.phase === 2 ? 'Cae la noche sobre la arena.' : G.phase === 0 ? 'Amanece en la arena.' : 'El sol aprieta en la arena.';
      }
      const recs = runPhase(pool, kind);
      if (G.phase === 2) {
        G.dry = G.days[G.day - 1].fallen.length ? 0 : G.dry + 1;
      }
      renderPhase(title, sub, recs, G.days[G.day - 1].fallen.length - before);
    }
  }

  // ---------- Pintado ----------
  function evText(rec) {
    const p = document.createElement('p');
    for (const part of rec.ev.text.split(/(\{\d\})/)) {
      const m = part.match(/^\{(\d)\}$/);
      if (m) { const b = document.createElement('b'); b.textContent = rec.ps[m[1] - 1].m.name; p.append(b); }
      else p.append(part);
    }
    return p;
  }
  function face(p, dead) {
    const f = photo(p.m);
    f.classList.add('hg-face');
    if (dead) f.classList.add('dead');
    f.title = p.m.name;
    return f;
  }
  function renderGrid() {
    const g = $('hgGrid'); g.textContent = '';
    const sorted = G.players.slice().sort((a, b) => b.alive - a.alive);
    for (const p of sorted) g.append(face(p, !p.alive));
    $('hgCount').textContent = `Quedan ${alive().length} de ${G.players.length}`;
  }
  function setScreen(title, sub, btn) {
    $('hgTitle').textContent = title;
    $('hgSub').textContent = sub;
    $('hgNext').textContent = btn;
    $('hgEvents').textContent = '';
    renderGrid();
    if (G.step !== 'intro') scrollToBox('hg');
  }
  function renderIntro() {
    setScreen('Los tributos', `${G.players.length} PNDJs entran en la arena. ${condText()} ¡Que la suerte esté siempre de vuestra parte!`,
      '¡Que empiecen los Juegos! »');
    const box = document.createElement('div'); box.className = 'hg-intro';
    for (const p of G.players) {
      const d = document.createElement('div'); d.className = 'mini';
      const s = document.createElement('span'); s.textContent = p.m.name;
      d.append(photo(p.m), s); box.append(d);
    }
    $('hgEvents').append(box);
  }
  function condText() {
    if (G.dayLimit) return `Al final del día ${G.dayLimit} gana quien tenga más eliminaciones.`;
    if (G.target > 1) return `Ganan los ${G.target} últimos en pie.`;
    return 'Solo puede quedar uno.';
  }
  function renderPhase(title, sub, recs, deaths) {
    setScreen(title, sub, 'Continuar »');
    if (!recs.length) {
      const p = document.createElement('p'); p.className = 'hg-none'; p.textContent = 'No pasa nada destacable.';
      $('hgEvents').append(p);
    }
    recs.forEach((rec, k) => {
      const card = document.createElement('div');
      card.className = 'hg-ev' + (rec.dead.length ? ' fatal' : '');
      card.style.animationDelay = REDUCE ? '0s' : `${Math.min(k * 60, 900)}ms`;
      const faces = document.createElement('div'); faces.className = 'hg-faces';
      for (const p of rec.ps) faces.append(face(p, rec.dead.includes(p)));
      card.append(faces, evText(rec));
      $('hgEvents').append(card);
    });
    $('hgSub').textContent = sub + (deaths ? ` (${deaths === 1 ? 'cae 1 tributo' : `caen ${deaths} tributos`})` : '');
  }
  function renderFallen() {
    const fallen = G.days[G.day - 1].fallen;
    setScreen(`Día ${G.day} · Cañonazos`,
      fallen.length ? `Se oye${fallen.length > 1 ? 'n' : ''} ${fallen.length} cañonazo${fallen.length > 1 ? 's' : ''} a lo lejos. En el cielo aparecen sus caras:`
                    : 'Hoy no ha sonado ningún cañonazo.',
      'Continuar »');
    const box = document.createElement('div'); box.className = 'hg-fallen';
    for (const p of fallen) {
      const d = document.createElement('div'); d.className = 'mini dead';
      const s = document.createElement('span'); s.textContent = p.m.name;
      const c = document.createElement('small'); c.textContent = cause(p);
      d.append(photo(p.m), s, c); box.append(d);
    }
    $('hgEvents').append(box);
  }
  const cause = (p) => p.by ? `por ${p.by.map((k) => k.m.name).join(' y ')}` : 'accidente';

  // ---------- Final ----------
  function finish() {
    G.step = 'end';
    let winners = alive();
    if (G.dayLimit && winners.length > G.target) {
      const best = Math.max(...winners.map((p) => p.kills));
      winners = [pickOne(winners.filter((p) => p.kills === best))];
    }
    G.winners = winners;
    const names = winners.map((p) => p.m.name);
    $('hgEndTitle').textContent = winners.length > 1
      ? `¡${names.slice(0, -1).join(', ')} y ${names[names.length - 1]} ganan los Juegos del Hambre!`
      : `¡${names[0]} gana los Juegos del Hambre!`;
    const box = $('hgWinners'); box.textContent = '';
    box.classList.toggle('many', winners.length > 1);
    for (const p of winners) {
      const w = document.createElement('div'); w.className = 'hg-win';
      w.innerHTML = '<div class="aura"></div><div class="rays"></div><span class="crown" aria-hidden="true">👑</span>';
      const pol = document.createElement('span'); pol.className = 'polaroid';
      const cap = document.createElement('span'); cap.className = 'cap'; cap.textContent = p.m.name;
      pol.append(photo(p.m), cap);
      const wp = document.createElement('span'); wp.className = 'weapon'; wp.textContent = G.weapon[0]; wp.title = G.weapon[1];
      w.append(pol, wp);
      box.append(w);
    }
    const days = G.day;
    $('hgStats').textContent = `${days} día${days > 1 ? 's' : ''} en la arena · arma de la victoria: ${G.weapon[0]} ${G.weapon[1]}`;
    const ranking = G.players.filter((p) => p.kills).sort((a, b) => b.kills - a.kills).slice(0, 5);
    const ol = $('hgKills'); ol.textContent = '';
    for (const p of ranking) {
      const li = document.createElement('li');
      li.append(photo(p.m));
      const t = document.createElement('span'); t.textContent = `${p.m.name} · ${p.kills} eliminaci${p.kills > 1 ? 'ones' : 'ón'}`;
      li.append(t); ol.append(li);
    }
    $('hgKillBox').classList.toggle('hidden', !ranking.length);
    $('hgVideoMsg').textContent = '';
    $('hgVideoBar').classList.add('hidden');
    show('hgEnd');
    scrollToBox('hgEnd');
  }

  // =====================================================================
  //  Vídeo MP4: intro, resumen de cada día y el ganador con aura y arma
  // =====================================================================
  const FPS = 30;
  const GOLD = '#ffd23f', PINK = '#ff5fb8';
  const FONT = '"Trebuchet MS", Verdana, sans-serif';
  const EMOJI = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
  const ease = (t) => 1 - Math.pow(1 - Math.min(Math.max(t, 0), 1), 3);
  const back = (t) => { t = Math.min(Math.max(t, 0), 1); const c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

  function loadImg(src) {
    return new Promise((res) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => res(img);
      img.onerror = () => res(null);
      img.src = src;
    });
  }
  // Para el vídeo se pide la foto en PNG (las animadas dan su primer fotograma)
  const stillUrl = (u) => (u || FALLBACK).replace(/\.(gif|webp)(\?|$)/, '.png$2');
  function loadScript(src) {
    return new Promise((res, rej) => {
      if (window.Mp4Muxer) return res();
      const s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = rej;
      document.head.append(s);
    });
  }

  function bg(ctx, W, t, dark) {
    const g = ctx.createLinearGradient(0, 0, 0, W);
    g.addColorStop(0, dark ? '#14042a' : '#5a169e');
    g.addColorStop(1, dark ? '#2b0d4f' : '#2b0d4f');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, W);
    ctx.save();
    ctx.globalAlpha = .05; ctx.strokeStyle = '#fff'; ctx.lineWidth = W / 60;
    const off = (t * 40) % (W / 18);
    for (let x = -W; x < W * 2; x += W / 18) { ctx.beginPath(); ctx.moveTo(x + off, 0); ctx.lineTo(x + off - W, W); ctx.stroke(); }
    ctx.restore();
    const r = ctx.createRadialGradient(W / 2, -W * .1, 0, W / 2, -W * .1, W * .9);
    r.addColorStop(0, 'rgba(196,138,242,.45)'); r.addColorStop(1, 'rgba(196,138,242,0)');
    ctx.fillStyle = r; ctx.fillRect(0, 0, W, W);
  }
  function text(ctx, s, x, y, size, color, opts = {}) {
    ctx.save();
    ctx.font = `${opts.weight || 'bold'} ${size}px ${opts.font || FONT}`;
    ctx.textAlign = opts.align || 'center'; ctx.textBaseline = 'middle';
    let fit = size;
    if (opts.max) while (ctx.measureText(s).width > opts.max && fit > 10) { fit -= 2; ctx.font = `${opts.weight || 'bold'} ${fit}px ${opts.font || FONT}`; }
    ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowOffsetY = size / 14; ctx.shadowBlur = size / 6;
    if (opts.glow) { ctx.shadowColor = opts.glow; ctx.shadowOffsetY = 0; ctx.shadowBlur = size * .6; }
    ctx.fillStyle = color; ctx.globalAlpha = opts.alpha ?? 1;
    ctx.fillText(s, x, y);
    ctx.restore();
  }
  function wrap(ctx, s, maxW, size) {
    ctx.font = `${size}px ${FONT}`;
    const words = s.split(' '), lines = [];
    let line = '';
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
    }
    if (line) lines.push(line);
    return lines;
  }
  function avatar(ctx, img, x, y, r, o = {}) {
    ctx.save();
    if (o.glow) { ctx.shadowColor = o.glow; ctx.shadowBlur = r * .5; }
    ctx.beginPath(); ctx.arc(x, y, r + (o.ring || 0), 0, Math.PI * 2);
    ctx.fillStyle = o.ringColor || '#fff'; ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip();
    if (o.gray) ctx.filter = 'grayscale(1) brightness(.75)';
    if (img) ctx.drawImage(img, x - r, y - r, r * 2, r * 2);
    else { ctx.fillStyle = '#8a3ad6'; ctx.fillRect(x - r, y - r, r * 2, r * 2); }
    ctx.filter = 'none';
    if (o.gray) { ctx.fillStyle = 'rgba(40,0,60,.25)'; ctx.fillRect(x - r, y - r, r * 2, r * 2); }
    ctx.restore();
  }
  function cross(ctx, x, y, r, k) {
    if (k <= 0) return;
    k = Math.min(k, 1);
    ctx.save();
    ctx.strokeStyle = '#ff2a4f'; ctx.lineWidth = r * .16; ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 6;
    const a = r * .62, k1 = Math.min(k * 2, 1), k2 = Math.max(0, k * 2 - 1);
    ctx.beginPath(); ctx.moveTo(x - a, y - a); ctx.lineTo(x - a + 2 * a * k1, y - a + 2 * a * k1); ctx.stroke();
    if (k2 > 0) { ctx.beginPath(); ctx.moveTo(x + a, y - a); ctx.lineTo(x + a - 2 * a * k2, y - a + 2 * a * k2); ctx.stroke(); }
    ctx.restore();
  }
  function grid(n, W, top, bottom, maxR) {
    // Reparte n círculos en una cuadrícula que quepa entre top y bottom
    const area = W * .88, h = bottom - top;
    let best = null;
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      const cell = Math.min(area / cols, h / rows);
      if (!best || cell > best.cell) best = { cols, rows, cell };
    }
    const r = Math.min(maxR, best.cell * .36);
    const pts = [];
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / best.cols);
      const inRow = Math.min(best.cols, n - row * best.cols);
      const col = i % best.cols;
      pts.push({ x: W / 2 + (col - (inRow - 1) / 2) * best.cell, y: top + (row + .5) * (h / best.rows), r, cell: best.cell });
    }
    return pts;
  }

  function buildScenes(W, imgs) {
    const scenes = [];
    const U = W / 1080; // escala respecto a 1080 px
    // 1. Intro
    scenes.push({
      dur: 4.2,
      draw(ctx, t) {
        bg(ctx, W, t);
        const k = back(t / .7);
        text(ctx, 'LOS JUEGOS', W / 2, 120 * U, 92 * U * k, GOLD, { glow: 'rgba(255,210,63,.6)' });
        text(ctx, 'DEL HAMBRE', W / 2, 220 * U, 92 * U * k, GOLD, { glow: 'rgba(255,210,63,.6)' });
        text(ctx, 'de los PNDJs', W / 2, 300 * U, 44 * U, PINK, { alpha: ease((t - .4) / .5), weight: 'bold italic' });
        const pts = grid(G.players.length, W, 360 * U, 990 * U, 80 * U);
        G.players.forEach((p, i) => {
          const s = back((t - .6 - i * (1.6 / G.players.length)) / .35);
          if (s <= 0) return;
          avatar(ctx, imgs.get(p.m.id), pts[i].x, pts[i].y, pts[i].r * s, { ring: 4 * U });
        });
        text(ctx, `${G.players.length} tributos · ${condText().replace('.', '')}`, W / 2, 1040 * U, 28 * U, '#f1e2ff', { alpha: ease((t - 2.2) / .5), max: W * .9 });
      },
    });
    // 2. Un resumen por día
    G.days.forEach((d, di) => {
      const fallen = d.fallen;
      const left = G.players.filter((p) => !p.alive ? p.diedDay > di + 1 : true).length;
      const fatalEvs = d.events.filter((e) => e.dead.length);
      const hl = (fatalEvs.length ? pickOne(fatalEvs) : d.events.length ? pickOne(d.events) : null);
      const dur = Math.min(9, Math.max(4, 3 + fallen.length * .5));
      scenes.push({
        dur,
        draw(ctx, t) {
          bg(ctx, W, t + di * 3);
          const k = back(t / .5);
          text(ctx, `DÍA ${di + 1}`, W / 2, 110 * U, 110 * U * k, GOLD, { glow: 'rgba(255,210,63,.5)' });
          const sub = (fallen.length ? `${fallen.length} cañonazo${fallen.length > 1 ? 's' : ''}` : 'Ningún cañonazo') +
                      ` · quedan ${left}` + (d.special ? ` · ${d.special}` : '');
          text(ctx, sub, W / 2, 205 * U, 36 * U, PINK, { alpha: ease((t - .3) / .4), max: W * .9 });
          const hlLines = hl ? wrap(ctx, hl.text, W * .78, 32 * U).slice(0, 3) : [];
          const hlTop = W - (60 + hlLines.length * 42) * U;
          if (fallen.length) {
            const pts = grid(fallen.length, W, 245 * U, hlTop - 85 * U, 130 * U);
            fallen.forEach((p, i) => {
              const t0 = .5 + i * Math.min(.35, (dur - 2.2) / fallen.length);
              const s = back((t - t0) / .35);
              if (s <= 0) return;
              const { x, y, r } = pts[i];
              avatar(ctx, imgs.get(p.m.id), x, y, r * s, { ring: 4 * U, gray: true, ringColor: '#ff2a4f' });
              cross(ctx, x, y, r * s, (t - t0 - .25) / .4);
              const fs = Math.max(16, Math.min(34, r * .32));
              text(ctx, p.m.name, x, y + r + fs * .95, fs, '#fff', { alpha: ease((t - t0) / .3), max: pts[i].cell * .95 });
              text(ctx, cause(p), x, y + r + fs * 2.05, fs * .72, '#e3c8ff', { alpha: ease((t - t0 - .2) / .3), max: pts[i].cell * .95, weight: 'normal' });
            });
          } else {
            text(ctx, 'Nadie cayó hoy', W / 2, (250 * U + hlTop) / 2, 70 * U, '#fff', { alpha: ease((t - .4) / .4) });
          }
          if (hlLines.length) {
            const a = ease((t - 1) / .5);
            ctx.save(); ctx.globalAlpha = a * .85; ctx.fillStyle = 'rgba(20,0,40,.6)';
            const bh = hlLines.length * 42 * U + 34 * U;
            roundRect(ctx, W * .07, hlTop - 20 * U, W * .86, bh, 18 * U); ctx.fill(); ctx.restore();
            hlLines.forEach((l, i) => text(ctx, l, W / 2, hlTop + 4 * U + i * 42 * U, 32 * U, '#fff', { alpha: a, weight: 'italic' }));
          }
        },
      });
    });
    // 3. El ganador
    const winners = G.winners;
    const sparks = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), s: .4 + Math.random(), v: .05 + Math.random() * .12, p: Math.random() * 6 }));
    scenes.push({
      dur: 8.5,
      draw(ctx, t) {
        bg(ctx, W, t, true);
        // rayos dorados girando
        ctx.save(); ctx.translate(W / 2, 520 * U); ctx.rotate(t * .25);
        for (let i = 0; i < 24; i++) {
          ctx.rotate(Math.PI / 12);
          const g = ctx.createLinearGradient(0, 0, W * .8, 0);
          g.addColorStop(0, 'rgba(255,210,63,.35)'); g.addColorStop(1, 'rgba(255,210,63,0)');
          ctx.fillStyle = g; ctx.globalAlpha = ease(t / 1) * (i % 2 ? .55 : 1);
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W * .8, -W * .07); ctx.lineTo(W * .8, W * .07); ctx.closePath(); ctx.fill();
        }
        ctx.restore();
        // chispas que suben
        for (const s of sparks) {
          const y = ((s.y - t * s.v) % 1 + 1) % 1;
          const tw = .5 + .5 * Math.sin(t * 6 + s.p);
          ctx.save(); ctx.globalAlpha = tw * ease(t / 1.2); ctx.fillStyle = s.s > 1 ? GOLD : '#fff';
          ctx.shadowColor = GOLD; ctx.shadowBlur = 12 * U;
          ctx.beginPath(); ctx.arc(s.x * W, y * W, 3 * s.s * U, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        }
        const n = winners.length;
        const r = (n === 1 ? 210 : n === 2 ? 160 : 125) * U;
        const xs = winners.map((_, i) => W / 2 + (i - (n - 1) / 2) * (r * 2.7));
        const cy = 500 * U;
        const pop = back((t - .2) / .7);
        winners.forEach((p, i) => {
          const x = xs[i];
          // aura: anillos dorados que laten
          for (let k = 3; k >= 0; k--) {
            const rr = r + (26 + k * 26) * U + Math.sin(t * 4 + k) * 9 * U;
            ctx.save(); ctx.globalAlpha = (.55 - k * .11) * ease((t - .3) / .6);
            ctx.strokeStyle = k % 2 ? PINK : GOLD; ctx.lineWidth = (10 - k * 2) * U;
            ctx.shadowColor = GOLD; ctx.shadowBlur = 40 * U;
            ctx.beginPath(); ctx.arc(x, cy, rr * pop, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
          }
          const glow = ctx.createRadialGradient(x, cy, r * .6, x, cy, r * 2.1);
          glow.addColorStop(0, 'rgba(255,210,63,.55)'); glow.addColorStop(1, 'rgba(255,210,63,0)');
          ctx.save(); ctx.globalAlpha = (.75 + .25 * Math.sin(t * 3)) * ease(t / .8); ctx.fillStyle = glow;
          ctx.fillRect(x - r * 2.2, cy - r * 2.2, r * 4.4, r * 4.4); ctx.restore();
          if (pop > 0) avatar(ctx, imgs.get(p.m.id), x, cy, r * pop, { ring: 12 * U, ringColor: GOLD, glow: GOLD });
          // corona
          const cb = Math.sin(t * 3) * 8 * U;
          text(ctx, '👑', x - r * .15, cy - r * pop - 48 * U + cb, r * .62, '#fff', { font: EMOJI, weight: 'normal', alpha: ease((t - .8) / .4) });
          // arma girando alrededor
          const ang = t * 1.7 + i * 2;
          const wx = x + Math.cos(ang) * (r + 70 * U), wy = cy + Math.sin(ang) * (r + 70 * U);
          ctx.save(); ctx.globalAlpha = ease((t - 1.1) / .5);
          ctx.translate(wx, wy);
          const wg = ctx.createRadialGradient(0, 0, 0, 0, 0, r * .55);
          wg.addColorStop(0, 'rgba(255,255,255,.95)'); wg.addColorStop(.45, 'rgba(255,210,63,.6)'); wg.addColorStop(1, 'rgba(255,210,63,0)');
          ctx.fillStyle = wg; ctx.beginPath(); ctx.arc(0, 0, r * .55, 0, Math.PI * 2); ctx.fill();
          ctx.rotate(ang + Math.PI / 2 + Math.sin(t * 8) * .25);
          ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 10 * U;
          ctx.font = `${r * .7}px ${EMOJI}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(G.weapon[0], 0, 0); ctx.restore();
        });
        // destello blanco al aparecer
        if (t < .5) { ctx.save(); ctx.globalAlpha = 1 - t / .5; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, W); ctx.restore(); }
        const tk = back((t - 1.2) / .6);
        text(ctx, n > 1 ? '¡GANADORES!' : '¡GANADOR!', W / 2, 860 * U, 104 * U * tk, GOLD, { glow: 'rgba(255,210,63,.8)' });
        text(ctx, winners.map((p) => p.m.name).join(' · '), W / 2, 952 * U, 58 * U, '#fff', { alpha: ease((t - 1.6) / .5), max: W * .9 });
        const kills = winners.reduce((a, p) => a + p.kills, 0);
        text(ctx, `${kills} eliminaci${kills === 1 ? 'ón' : 'ones'} · ${G.day} día${G.day > 1 ? 's' : ''} · arma: ${G.weapon[1]}`,
          W / 2, 1022 * U, 32 * U, PINK, { alpha: ease((t - 2) / .5), max: W * .9 });
        // fundido final
        if (t > 7.6) { ctx.save(); ctx.globalAlpha = Math.min(1, (t - 7.6) / .9); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, W); ctx.restore(); }
      },
    });
    return scenes;
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function drawAt(ctx, scenes, time) {
    let acc = 0;
    for (const s of scenes) {
      if (time < acc + s.dur || s === scenes[scenes.length - 1]) { s.draw(ctx, Math.min(time - acc, s.dur)); return; }
      acc += s.dur;
    }
  }

  async function pickCodec(W) {
    for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42002a', 'avc1.42001f']) {
      const cfg = { codec, width: W, height: W, bitrate: 6_000_000, framerate: FPS, avc: { format: 'avc' } };
      try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return cfg; } catch { /* siguiente */ }
    }
    return null;
  }

  function progress(p, msg) {
    $('hgVideoBar').classList.remove('hidden');
    $('hgVideoFill').style.width = `${Math.round(p * 100)}%`;
    if (msg) $('hgVideoMsg').textContent = msg;
  }

  function download(blob, ext) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const name = (G.winners[0]?.m.name || 'pndj').normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
    a.download = `juegos-del-hambre-${name || 'pndj'}.${ext}`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  }

  async function exportVideo() {
    if (!G || !G.winners || exporting) return;
    exporting = true;
    $('hgVideo').disabled = true;
    try {
      progress(0, 'Preparando las fotos…');
      const imgs = new Map();
      await Promise.all(G.players.map(async (p) => imgs.set(p.m.id, await loadImg(stillUrl(p.m.avatar)))));
      let W = 1080;
      let cfg = typeof VideoEncoder !== 'undefined' ? await pickCodec(W) : null;
      if (!cfg && typeof VideoEncoder !== 'undefined') { W = 720; cfg = await pickCodec(W); }
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = W;
      const ctx = canvas.getContext('2d');
      const scenes = buildScenes(W, imgs);
      const total = scenes.reduce((a, s) => a + s.dur, 0);
      if (cfg) {
        await loadScript('https://cdn.jsdelivr.net/npm/mp4-muxer@5.1.3/build/mp4-muxer.min.js');
        const muxer = new Mp4Muxer.Muxer({
          target: new Mp4Muxer.ArrayBufferTarget(),
          video: { codec: 'avc', width: W, height: W },
          fastStart: 'in-memory',
        });
        let failed = null;
        const enc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => { failed = e; } });
        enc.configure(cfg);
        const frames = Math.ceil(total * FPS);
        for (let f = 0; f < frames; f++) {
          if (failed) throw failed;
          drawAt(ctx, scenes, f / FPS);
          const vf = new VideoFrame(canvas, { timestamp: Math.round(f * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
          enc.encode(vf, { keyFrame: f % (FPS * 2) === 0 });
          vf.close();
          if (enc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 0));
          if (f % 15 === 0) { progress(f / frames, `Creando el vídeo… ${Math.round((f / frames) * 100)}%`); await new Promise((r) => setTimeout(r, 0)); }
        }
        await enc.flush();
        if (failed) throw failed;
        muxer.finalize();
        download(new Blob([muxer.target.buffer], { type: 'video/mp4' }), 'mp4');
        progress(1, '¡Vídeo MP4 descargado! 🎬');
      } else {
        // Navegadores sin WebCodecs: se graba en tiempo real
        const mime = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']
          .find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m));
        if (!mime) throw new Error('sin grabador');
        const rec = new MediaRecorder(canvas.captureStream(FPS), { mimeType: mime, videoBitsPerSecond: 6_000_000 });
        const chunks = [];
        rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
        const stopped = new Promise((r) => { rec.onstop = r; });
        rec.start(250);
        const t0 = performance.now();
        await new Promise((resolve) => {
          const loop = () => {
            const time = (performance.now() - t0) / 1000;
            drawAt(ctx, scenes, Math.min(time, total));
            progress(Math.min(time / total, 1), `Grabando el vídeo en tiempo real… ${Math.round(Math.min(time / total, 1) * 100)}%`);
            if (time < total) requestAnimationFrame(loop); else resolve();
          };
          loop();
        });
        rec.stop(); await stopped;
        const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
        download(new Blob(chunks, { type: mime.split(';')[0] }), ext);
        progress(1, ext === 'mp4' ? '¡Vídeo MP4 descargado! 🎬' : 'Tu navegador no sabe crear MP4, así que se descargó en WebM. Prueba con Chrome o Edge para MP4.');
      }
    } catch (e) {
      console.error(e);
      $('hgVideoMsg').textContent = 'No se pudo crear el vídeo en este navegador. Prueba con Chrome o Edge actualizados.';
    } finally {
      exporting = false;
      $('hgVideo').disabled = false;
    }
  }

  function share() {
    const link = location.origin + location.pathname;
    const names = G.winners.map((p) => p.m.name).join(' y ');
    const text = `${names} ganó los Juegos del Hambre de los PNDJs con ${G.weapon[0]} ${G.weapon[1]}. Haz los tuyos en ${link}`;
    navigator.clipboard.writeText(text).then(() => toast('¡Resultado copiado!'), () => toast('No se pudo copiar'));
  }

  return { start, next, exportVideo, share, get active() { return !!G && G.step !== 'end'; } };
})();

$('hgNext').onclick = HG.next;
$('hgVideo').onclick = HG.exportVideo;
$('hgShare').onclick = HG.share;
$('hgQuit').onclick = () => { renderStart(); scrollToBox('start'); };
$('hgAgain').onclick = () => { renderStart(); scrollToBox('start'); };
document.addEventListener('keydown', (e) => {
  if ($('hg').classList.contains('hidden')) return;
  if (e.target.closest('button, input, select, textarea')) return;
  if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') { e.preventDefault(); HG.next(); }
});
