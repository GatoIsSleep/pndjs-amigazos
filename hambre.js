// Modo "Juegos del Hambre": simulador por días (mañana, tarde, noche) con los PNDJs.
// Cada tributo tiene sus rasgos (atributos.js) con una intensidad al azar, estadísticas que cambian
// con cada evento (eventos.js), objetos, alianzas y estados que se ganan jugando.
// Usa utilidades de la página ($, shuffle, photo, setImg, show, toast, scrollToBox, REDUCE, FALLBACK).
const HG = (() => {
  const rnd = (n) => Math.floor(Math.random() * n);
  const pickOne = (a) => a[rnd(a.length)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const FASES = ['Mañana', 'Tarde', 'Noche'];
  const MULTS = [0.5, 1, 1.5, 2];
  const CORE = STATS.map((s) => s[0]);
  const ARENA_TAG = { 'Lluvia ácida': 'acido', 'Incendio forestal': 'fuego', 'Mutos lobo': 'bestia', 'Inundación': 'agua',
                      'Terremoto': 'caida', 'Niebla venenosa': 'gas', 'Rastrevíspulas': 'avispas' };
  function wpick(arr, w) {
    const ws = arr.map(w);
    let r = Math.random() * ws.reduce((a, b) => a + b, 0);
    for (let i = 0; i < arr.length; i++) if ((r -= ws[i]) <= 0) return arr[i];
    return arr[arr.length - 1];
  }
  const listJoin = (a) => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} y ${a[a.length - 1]}`;
  const fmt = (v) => (Math.round(v * 2) / 2).toString().replace('.', ',');
  const sign = (v) => (v > 0 ? '+' : '−') + fmt(Math.abs(v));

  // ---------- Eventos: "muertes|texto|efectos" -> objeto ----------
  function parse(s, extraTag) {
    const [code, text, fx = ''] = s.split('|');
    const n = Math.max(1, ...[...text.matchAll(/\{(\d)\}/g)].map((m) => +m[1]));
    const deaths = [], kills = [], acc = [];
    for (const tok of code.split(' ').filter(Boolean)) {
      if (tok[0] === 'x') { for (const c of tok.slice(1)) { deaths.push(+c - 1); acc.push(+c - 1); } continue; }
      const [a, b] = tok.split('>');
      for (const v of b) { deaths.push(+v - 1); kills.push({ killers: [...a].map((c) => +c - 1), victim: +v - 1 }); }
    }
    const tags = new Set(extraTag ? [extraTag] : []), eff = [], betray = [];
    for (const tok of fx.split(' ').filter(Boolean)) {
      if (tok[0] === '#') tags.add(tok.slice(1));
      else if (/^T\d\d$/.test(tok)) betray.push([+tok[1] - 1, +tok[2] - 1]);
      else { const [pos, what] = tok.split(':'); eff.push({ ps: [...pos].map((c) => +c - 1).filter((i) => i < n), what }); }
    }
    const has = (re) => eff.some((e) => re.test(e.what));
    return {
      raw: s, text, n, deaths, kills, acc, tags: [...tags], eff, betray,
      food: has(/^hambre-|^\+comida/), heal: has(/^salud\+/), sponsor: has(/^!favorito/), ally: has(/^alianza/),
      rest: has(/^!-agotamiento/), leave: has(/^sinalianza/), betrayer: betray.length > 0 || has(/^traiciona/),
    };
  }
  const POOL = {
    sangre: EVENTOS.sangre.map((e) => parse(e)),
    dia: EVENTOS.dia.map((e) => parse(e)),
    noche: EVENTOS.noche.map((e) => parse(e)),
    banquete: EVENTOS.banquete.map((e) => parse(e)),
    arena: EVENTOS.arena.map((a) => ({ ...a, eventos: a.eventos.map((e) => parse(e, ARENA_TAG[a.nombre])) })),
  };

  let G = null;          // partida en curso
  let exporting = false;
  let timer = 0;
  let speed = 1;
  try { speed = clamp(+localStorage.getItem('pndj-hg-vel') || 1, 1, 5); } catch { /* sin almacenamiento */ }

  const alive = () => G.players.filter((p) => p.alive);
  const plain = (tpl, ps) => tpl.replace(/\{(\d)\}/g, (_, i) => ps[i - 1].m.name);
  const cause = (p) => p.causa || (p.by ? `por ${p.by.map((k) => k.m.name).join(' y ')}` : 'accidente');

  // =====================================================================
  //  Tributos: rasgos, estadísticas, objetos y estados
  // =====================================================================
  const lvl = (p, id) => p.est[id] || 0;
  const item = (p, id) => p.items[id] || 0;
  const tm = (p, id) => p.rasgos.find((t) => t.id === id)?.mult || 0;
  const tx = (p, key) => p.rasgos.reduce((a, t) => a + (RASGOS[t.id].x?.[key] || 0) * t.mult, 0);

  function makePlayer(m, i) {
    const a = ASIGNACIONES[m.id];
    const pick2 = (tipo) => shuffle(Object.keys(RASGOS).filter((k) => RASGOS[k].tipo === tipo)).slice(0, 2);
    const ids = (a ? [...a[0], ...a[1]] : [...pick2('g'), ...pick2('b')]).filter((id) => RASGOS[id]);
    const rasgos = ids.map((id) => ({ id, mult: pickOne(MULTS) }));
    const base = Object.fromEntries(CORE.map((k) => [k, 5]));
    for (const t of rasgos) for (const [k, v] of Object.entries(RASGOS[t.id].st || {})) base[k] += v * t.mult;
    const p = {
      i, m, azar: !a, rasgos, base, mod: Object.fromEntries(CORE.map((k) => [k, 0])),
      salud: 100, hambre: 10, items: {}, est: {}, allies: new Set(),
      alive: true, kills: 0, diedDay: 0, by: null, causa: '',
    };
    p.start = eff(p);
    return p;
  }

  // Estadísticas efectivas: base + cambios de la partida + estados + objetos + hambre y salud
  function eff(p) {
    const e = {};
    for (const k of CORE) e[k] = p.base[k] + p.mod[k];
    for (const [id, l] of Object.entries(p.est)) for (const [k, v] of Object.entries(ESTADOS[id].st || {})) e[k] += v * l;
    for (const [id, c] of Object.entries(p.items)) if (c) for (const [k, v] of Object.entries(OBJETOS[id].st || {})) e[k] += v;
    if (p.hambre >= 75) { e.vel -= 2; e.fuerza -= 1; } else if (p.hambre >= 50) e.vel -= 1;
    if (p.salud < 35) { e.vel -= 1; e.fuerza -= 1; }
    for (const k of CORE) e[k] = clamp(Math.round(e[k] * 2) / 2, 0, 12);
    e.salud = Math.round(p.salud); e.hambre = Math.round(p.hambre);
    return e;
  }
  // Multiplicador de peligro según rasgos y estados en un contexto (pelea, accidente, noche, #agua…)
  function risk(p, ctx) {
    let r = 1;
    for (const c of ctx) {
      let d = 0;
      for (const t of p.rasgos) d += (RASGOS[t.id].r?.[c] || 0) * t.mult;
      for (const [id, l] of Object.entries(p.est)) d += (ESTADOS[id].r?.[c] || 0) * l;
      r *= Math.max(.15, 1 + d);
    }
    return r;
  }
  function phaseCtx() {
    const k = G.ph.kind;
    return k === 'noche' ? ['noche'] : k === 'arena' ? ['desastre'] : k === 'sangre' || k === 'banquete' ? ['sangre'] : [];
  }
  function power(p, tags) {
    const e = eff(p), k = G.ph.kind;
    let v = tags.includes('distancia') ? e.punt * .75 + e.fuerza * .25 + (item(p, 'arco') ? 1.5 : 0) : e.fuerza;
    if (k === 'noche') v += tx(p, 'noche') + (item(p, 'gafas') ? 1.5 : 0);
    if (k === 'sangre' || k === 'banquete') v += tx(p, 'sangre');
    if (tags.includes('trampa')) v += (e.ingenio - 5) * .5 + tx(p, 'trampa') + lvl(p, 'trampero') * .7;
    return v;
  }
  function defense(p) {
    const e = eff(p);
    return e.vel * .45 + e.sigilo * .35 + e.suerte * .2 + p.salud / 50 + lvl(p, 'paranoia') * .4;
  }
  const aggro = (p) => clamp(1 + tx(p, 'aggro') + .3 * lvl(p, 'venganza') + .2 * lvl(p, 'asesino') + .3 * lvl(p, 'locura'), .15, 4);
  function vulnerability(q, killers, ctx) {
    const e = eff(q);
    let w = risk(q, ['pelea', ...ctx]) * (1 + (100 - q.salud) / 80) *
            clamp(1 - (e.sigilo - 5) * .08, .3, 2) * clamp(1 - (e.vel - 5) * .05, .4, 1.6);
    if (killers.some((k) => k.allies.has(q))) w *= killers.some((k) => tx(k, 'betray') > 0 || lvl(k, 'traidor')) ? .5 : .1;
    for (const a of q.allies) if (a.alive) w *= 1 - clamp(tx(a, 'leader'), 0, .6);
    return Math.max(w, .02);
  }
  // Qué tan bien le viene un evento no mortal al protagonista (el juego "piensa" un poco)
  function suit(p, ev) {
    const e = eff(p);
    let s = 1;
    if (ev.food) s *= .5 + p.hambre / 40;
    if (ev.heal) s *= .5 + (100 - p.salud) / 35;
    if (ev.sponsor) s *= .35 + tx(p, 'sponsor') + .35 * lvl(p, 'favorito') + Math.max(0, e.carisma - 5) * .08;
    if (ev.ally) s *= lvl(p, 'desconfianza') >= ESTADOS.desconfianza.max ? .1 : Math.max(.15, .7 + (e.carisma - 5) * .12 + tx(p, 'ally'));
    if (ev.betrayer) {
      s *= tx(p, 'loyal') ? .02 : Math.max(.05, .35 + tx(p, 'betray') + .4 * lvl(p, 'traidor') + .3 * lvl(p, 'locura'));
      if (!ev.betray.length && !p.allies.size) s *= .05;
    }
    if (ev.rest) s *= .5 + .7 * lvl(p, 'agotamiento');
    if (ev.leave) s *= p.allies.size ? .6 + tx(p, 'coward') : .05;
    return s;
  }

  // ---------- Cambios ----------
  function addEst(q, id, d) {
    const s = ESTADOS[id];
    if (!s) return;
    const l = clamp((q.est[id] || 0) + d, 0, s.max);
    if (l) q.est[id] = l; else delete q.est[id];
  }
  function stat(q, k, v) {
    if (k === 'salud') {
      v = v < 0 ? v * Math.max(.3, 1 + tx(q, 'dmg')) : v * (1 + tx(q, 'heal'));
      q.salud = clamp(q.salud + v, 0, 100);
    } else if (k === 'hambre') q.hambre = clamp(q.hambre + v, 0, 100);
    else if (k in q.mod) {
      if (k === 'cordura' && v < 0) v *= Math.max(.2, 1 + tx(q, 'cordLoss'));
      q.mod[k] = clamp(q.mod[k] + v, -4, 4);
    }
  }
  function ally(who, T) {
    let made = false;
    for (const a of who) for (const b of who) {
      if (a === b || a.allies.has(b)) continue;
      const nope = [a, b].find((q) => lvl(q, 'desconfianza') >= ESTADOS.desconfianza.max);
      if (nope) { T.note(`🤨 ${nope.m.name} no se fía de nadie y se niega a aliarse`); continue; }
      a.allies.add(b); b.allies.add(a); made = true;
      addEst(a, 'solitario', -9); addEst(b, 'solitario', -9);
    }
    if (made) T.note(`🤝 Alianza: ${listJoin(who.map((q) => q.m.name))}`);
  }
  function betray(a, v, T) {
    T.touch(v);
    const wasMax = lvl(v, 'desconfianza') >= ESTADOS.desconfianza.max;
    addEst(v, 'desconfianza', 1); addEst(a, 'traidor', 1);
    a.allies.delete(v); v.allies.delete(a);
    if (tm(v, 'rencor')) addEst(v, 'venganza', 1);
    T.note(wasMax ? `🗡️ ${a.m.name} traiciona a ${v.m.name}, que ya estaba HASTA EL PALO de traiciones`
                  : `🗡️ ${a.m.name} traiciona a ${v.m.name}`);
  }
  function betrayAll(q, T) {
    const vs = [...q.allies].filter((v) => v.alive);
    for (const v of vs) betray(q, v, T);
  }
  function leave(q, T) {
    if (!q.allies.size) return;
    for (const a of q.allies) { T.touch(a); a.allies.delete(q); }
    q.allies.clear();
    addEst(q, 'solitario', 1);
    T.note(`🐺 ${q.m.name} rompe con su alianza`);
  }
  function one(q, what, T) {
    let m;
    if (what === 'sinalianza') leave(q, T);
    else if (what === 'traiciona') betrayAll(q, T);
    else if ((m = what.match(/^\+(\w+)$/))) { if (OBJETOS[m[1]]) q.items[m[1]] = Math.min((q.items[m[1]] || 0) + 1, m[1] === 'comida' ? 3 : 1); }
    else if ((m = what.match(/^-(\w+)$/))) { if (q.items[m[1]]) q.items[m[1]]--; }
    else if ((m = what.match(/^!-(\w+)$/))) addEst(q, m[1], -1);
    else if ((m = what.match(/^!(\w+)$/))) addEst(q, m[1], 1);
    else if ((m = what.match(/^(\w+)([+-])(\d+)$/))) stat(q, m[1], (m[2] === '+' ? 1 : -1) * +m[3]);
  }
  function applyEff(ev, ps, T) {
    for (const { ps: idx, what } of ev.eff) {
      const who = idx.map((i) => ps[i]).filter((q) => q && q.alive);
      if (!who.length) continue;
      if (what === 'alianza') { if (who.length > 1) ally(who, T); continue; }
      if (what === 'rompe') { for (const a of who) for (const b of who) a.allies.delete(b); continue; }
      for (const q of who) one(q, what, T);
    }
    for (const [a, v] of ev.betray) if (ps[a]?.alive && ps[v]?.alive) betray(ps[a], ps[v], T);
  }
  function kill(v, by, causa) {
    v.alive = false; v.diedDay = G.day; v.by = by; v.causa = causa || '';
    for (const a of v.allies) a.allies.delete(v);
    v.allies = new Set();
    G.days[G.day - 1].fallen.push(v);
  }
  function applyDeaths(ev, ps, T) {
    for (const d of ev.deaths) {
      const v = ps[d], k = ev.kills.find((x) => x.victim === d);
      const ks = k ? k.killers.map((i) => ps[i]) : null;
      if (ks) {
        for (const kk of ks) {
          kk.kills++; addEst(kk, 'asesino', 1); addEst(kk, 'adrenalina', 1);
          if (kk.allies.has(v)) {
            addEst(kk, 'traidor', 1);
            T.note(`🗡️ ${kk.m.name} traiciona a su aliado ${v.m.name}`);
            for (const a of v.allies) if (a.alive && !ks.includes(a)) { T.touch(a); addEst(a, 'desconfianza', 1); }
          }
        }
      }
      for (const a of v.allies) if (a.alive && !(ks || []).includes(a)) { T.touch(a); addEst(a, 'venganza', 1); }
      kill(v, ks, '');
    }
    applyEff(ev, ps, T);
  }

  // ---------- Registro de un evento con sus cambios ----------
  function snap(p) { return { e: eff(p), items: { ...p.items }, est: { ...p.est } }; }
  function estLabel(id, l) {
    const s = ESTADOS[id];
    if (s.max > 1 && l >= s.max) return `${s.em} ${s.nombre} · ¡HASTA EL PALO!`;
    return `${s.em} ${s.nombre}${l > 1 ? ' ' + 'I'.repeat(l) : ''}`;
  }
  function chips(p, s) {
    const out = [], e = eff(p);
    const d = (k) => Math.round((e[k] - s.e[k]) * 2) / 2;
    if (d('salud')) out.push([`❤️ Salud ${sign(d('salud'))}`, d('salud') > 0]);
    if (d('hambre')) out.push([`🍗 Hambre ${sign(d('hambre'))}`, d('hambre') < 0]);
    for (const [k, em, nom] of STATS) if (d(k)) out.push([`${em} ${nom} ${sign(d(k))}`, d(k) > 0]);
    for (const [id, o] of Object.entries(OBJETOS)) {
      const a = s.items[id] || 0, b = p.items[id] || 0;
      if (b > a) out.push([`${o.em} +${o.nombre}`, true]);
      else if (b < a) out.push([`${o.em} −${o.nombre}`, false]);
    }
    for (const [id, st] of Object.entries(ESTADOS)) {
      const a = s.est[id] || 0, b = p.est[id] || 0;
      if (b > a) out.push([estLabel(id, b), st.bueno, st.max > 1 && b >= st.max ? 'palo' : '']);
      else if (b < a) out.push([b ? estLabel(id, b) : `${st.em} ${st.nombre} ✕`, !st.bueno]);
    }
    return out;
  }
  function mind(q) {
    const c = eff(q).cordura;
    if (c <= 2) q.est.locura = 1; else if (c >= 4) delete q.est.locura;
  }
  function record(tpl, ps, fn, extra = {}) {
    const touched = new Map(), notes = [];
    const T = { touch: (q) => { if (!touched.has(q)) touched.set(q, { s: snap(q), alive: q.alive }); }, note: (n) => notes.push(n), causa: '' };
    ps.forEach(T.touch);
    fn(T);
    for (const [q, t] of touched) {
      if (!q.alive) continue;
      mind(q);
      if (q.salud <= 0) {
        if (alive().length > G.target) kill(q, null, T.causa || 'por sus heridas'); else q.salud = 1;
      }
    }
    const dead = [...touched].filter(([q, t]) => t.alive && !q.alive).map(([q]) => q);
    const fx = [...touched].filter(([q]) => q.alive).map(([q, t]) => ({ p: q, c: chips(q, t.s) })).filter((x) => x.c.length);
    return { tpl, ps, text: plain(tpl, ps), dead, fx, notes, kind: 'ev', ...extra };
  }

  // ---------- Al empezar cada fase: hambre, curas y heridas ----------
  const DMG_TXT = { hambre: 'se está muriendo de hambre', herida: 'sangra por su herida', quemaduras: 'sufre por sus quemaduras',
                    hipotermia: 'tiembla de frío', intoxicacion: 'vomita todo lo que comió' };
  const DEATH_TXT = { hambre: 'de hambre', herida: 'por sus heridas', quemaduras: 'por sus quemaduras', hipotermia: 'de frío', intoxicacion: 'envenenado' };
  function passive(kind) {
    const recs = [];
    const rate = { sangre: 3, dia: 7, banquete: 6, arena: 7, noche: 5 }[kind];
    for (const p of shuffle(alive())) {
      const parts = [];
      const rec = record('', [p], (T) => {
        p.hambre = clamp(p.hambre + rate * Math.max(.3, 1 + tx(p, 'hunger') - .2 * lvl(p, 'cazador')), 0, 100);
        if (p.hambre >= 55 && item(p, 'comida')) { p.items.comida--; p.hambre = clamp(p.hambre - 45, 0, 100); parts.push('se come sus provisiones'); }
        if ((p.salud <= 50 || lvl(p, 'herida')) && item(p, 'botiquin')) {
          p.items.botiquin--; stat(p, 'salud', 35); delete p.est.herida; delete p.est.intoxicacion; parts.push('usa su botiquín');
        }
        if (lvl(p, 'hipotermia') && item(p, 'manta')) { delete p.est.hipotermia; parts.push('se abriga con su manta'); }
        if ((lvl(p, 'herida') || lvl(p, 'intoxicacion')) && Math.random() < .5 * tm(p, 'plantas')) {
          addEst(p, 'herida', -1); addEst(p, 'intoxicacion', -1); parts.push('se cura con plantas que conoce');
        }
        let dmg = 0, worst = '', wv = 0;
        for (const [id, l] of Object.entries(p.est)) {
          const t = (ESTADOS[id].tick || 0) * l;
          if (t) { dmg += t; if (t > wv) { wv = t; worst = id; } }
        }
        if (p.hambre >= 85) { dmg += 8; if (8 > wv) worst = 'hambre'; }
        if (dmg) { stat(p, 'salud', -dmg); if (dmg >= 6) parts.push(DMG_TXT[worst]); T.causa = DEATH_TXT[worst]; }
        for (const id of Object.keys(p.est)) {
          const d = ESTADOS[id].decay;
          if (d === 'fase' || (d === 'noche' && kind === 'noche' && lvl(p, 'paranoia') < 2) || (d === 'dia' && G.phase === 0)) addEst(p, id, -1);
        }
      });
      if (!parts.length && !rec.dead.length) continue;
      rec.tpl = `{1} ${listJoin(parts) || 'no aguanta más'}${rec.dead.length ? '... y no lo supera.' : '.'}`;
      rec.text = plain(rec.tpl, rec.ps);
      rec.kind = 'auto';
      recs.push(rec);
    }
    return recs;
  }

  // ---------- Elegir y resolver un evento ----------
  const ESCAPES_K = [
    '{1} ve venir a {2} y consigue escapar, aunque malherido.',
    '{2} intenta acabar con {1}, pero {1} se escabulle en el último segundo.',
    '{1} sobrevive de milagro al ataque de {2}.',
    '{2} acorrala a {1}, pero {1} logra huir con una herida.',
  ];
  const ESCAPES_A = [
    '{1} está a punto de morir, pero se salva por los pelos.',
    'Por un momento parecía el final de {1}, pero sale con vida.',
    '{1} se libra de una muerte segura… a medias.',
  ];
  const ACC_STATE = { caida: 'cojera', trampa: 'cojera', fuego: 'quemaduras', acido: 'quemaduras', agua: 'hipotermia', frio: 'hipotermia',
                      veneno: 'intoxicacion', avispas: 'intoxicacion', gas: 'intoxicacion' };
  // El rasgo que más ayudó a sobrevivir
  function savior(v, ctx) {
    let best = null, bs = .08;
    for (const t of v.rasgos) {
      const R = RASGOS[t.id];
      let s = 0;
      for (const c of ctx) s -= (R.r?.[c] || 0);
      s += ((R.st?.vel || 0) + (R.st?.sigilo || 0) + (R.st?.suerte || 0)) * .08;
      s *= t.mult;
      if (s > bs) { bs = s; best = `${R.em} ${R.nombre} ×${fmt(t.mult)}`; }
    }
    return best || '✨ pura suerte';
  }
  function nearMiss(ev, ps, kill, ctx) {
    const v = ps[ev.deaths[0]];
    const k = kill ? ps[kill.killers[0]] : null;
    const blessed = !kill && lvl(v, 'bendicion') > 0;
    const saved = blessed ? `${ESTADOS.bendicion.em} Bendición` : savior(v, kill ? ['pelea', ...ctx] : ['accidente', ...ctx]);
    const near = plain(ev.text, ps);
    return record(pickOne(kill ? ESCAPES_K : ESCAPES_A), k ? [v, k] : [v], (T) => {
      if (blessed) addEst(v, 'bendicion', -1);
      stat(v, 'salud', -(kill ? 18 + rnd(14) : 12 + rnd(12)));
      if (kill) {
        addEst(v, 'herida', 1);
        if (tm(v, 'rencor')) addEst(v, 'venganza', 1);
        if (k.allies.has(v)) betray(k, v, T);
      } else addEst(v, ev.tags.map((t) => ACC_STATE[t]).find(Boolean) || 'herida', 1);
      if (G.ph.kind === 'arena') addEst(v, 'superviviente', 1);
      if (v.salud < 1) v.salud = 1;
    }, { near, saved, kind: 'near' });
  }

  function stepEvent() {
    const ph = G.ph;
    ph.left = ph.left.filter((p) => p.alive);
    if (!ph.left.length || alive().length <= G.target) return null;
    const take = (q) => { ph.left.splice(ph.left.indexOf(q), 1); return q; };
    const maxDeaths = alive().length - G.target;
    const wantFatal = maxDeaths > 0 && Math.random() < ph.pFatal;
    const n = ph.left.length;
    let cands = ph.pool.filter((e) => e.n <= n && e.deaths.length <= maxDeaths && (e.deaths.length > 0) === wantFatal);
    if (!cands.length) cands = ph.pool.filter((e) => e.n <= n && e.deaths.length <= maxDeaths);
    if (!cands.length) { ph.left = []; return null; }
    const fresh = cands.filter((e) => !G.used.has(e.raw));
    if (fresh.length) cands = fresh;
    const ctxBase = phaseCtx();

    const deadly = cands.filter((e) => e.deaths.length), safe = cands.filter((e) => !e.deaths.length);
    if ((wantFatal && deadly.length) || !safe.length) return fatal(wpick(deadly, (e) => 1 / e.n), take, ctxBase);
    {
      // No mortal: el primero de la cola protagoniza el evento que mejor le encaja
      const prot = ph.left[0];
      const ev = wpick(safe, (e) => suit(prot, e) / e.n);
      G.used.add(ev.raw);
      const ps = [take(prot)];
      for (let i = 1; i < ev.n; i++) {
        const traitor = ev.betray.some(([a, v]) => a === 0 && v === i);
        ps.push(take(traitor ? wpick(ph.left, (q) => (prot.allies.has(q) ? 4 : 1) * risk(q, ['traicion'])) : pickOne(ph.left)));
      }
      return record(ev.text, ps, (T) => applyEff(ev, ps, T));
    }
  }
  function fatal(ev, take, ctxBase) {
    const ph = G.ph;
    G.used.add(ev.raw);
    const ctx = [...ev.tags, ...ctxBase];
    const ps = new Array(ev.n);
    // Asesinos: los más agresivos y fuertes · víctimas: las más vulnerables · accidentes: los más propensos
    for (const i of new Set(ev.kills.flatMap((k) => k.killers))) {
      if (!ps[i]) ps[i] = take(wpick(ph.left, (q) => aggro(q) * clamp(power(q, ev.tags) / 6, .25, 3)));
    }
    for (const k of ev.kills) {
      if (ps[k.victim]) continue;
      const ks = k.killers.map((i) => ps[i]);
      ps[k.victim] = take(wpick(ph.left, (q) => vulnerability(q, ks, ctx)));
    }
    for (const i of ev.acc) if (!ps[i]) ps[i] = take(wpick(ph.left, (q) => risk(q, ['accidente', ...ctx])));
    for (let i = 0; i < ev.n; i++) if (!ps[i]) ps[i] = take(pickOne(ph.left));
    // ¿Se salva? Solo en eventos con una víctima
    if (ev.deaths.length === 1) {
      const v = ps[ev.deaths[0]];
      const kill = ev.kills.find((k) => k.victim === ev.deaths[0]);
      let pEsc;
      if (kill) {
        const ks = kill.killers.map((i) => ps[i]);
        const pow = Math.max(...ks.map((k) => power(k, ev.tags))) + (ks.length - 1) * 1.5;
        pEsc = clamp(.1 + .06 * (defense(v) - pow) + (1 - risk(v, ['pelea', ...ctx])) * .25, .03, .45);
      } else {
        pEsc = lvl(v, 'bendicion') ? 1 : clamp(.08 + (eff(v).suerte - 5) * .025 + (1 - risk(v, ['accidente', ...ctx])) * .4, .02, .55);
      }
      if (Math.random() < pEsc) return nearMiss(ev, ps, kill, ctx);
    }
    return record(ev.text, ps, (T) => applyDeaths(ev, ps, T));
  }

  // ---------- Fases ----------
  function fatalChance(kind) {
    let p = { sangre: .34, banquete: .42, arena: .42 }[kind] ?? Math.min(.55, (kind === 'noche' ? .11 : .09) + .035 * G.day);
    if (G.dry >= 1) p += .2; // si ayer no cayó nadie, la arena se pone más peligrosa
    return Math.min(p, .78);
  }
  function planPhase() {
    if (G.phase === -1 || G.phase === 2) {
      G.day++; G.phase = 0;
      G.days.push({ fallen: [], events: [], special: null });
    } else G.phase++;
    let title = `Día ${G.day} · ${FASES[G.phase]}`, sub, kind, pool;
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
    G.ph = { kind, pool, title, sub, left: shuffle(alive()), pFatal: fatalChance(kind), recs: [], done: false };
    G.queue = passive(kind);
  }
  function pull() {
    if (G.ph.done) return null;
    const rec = G.queue.length ? G.queue.shift() : stepEvent();
    if (!rec) { G.ph.done = true; if (G.phase === 2) G.dry = G.days[G.day - 1].fallen.length ? 0 : G.dry + 1; return null; }
    G.days[G.day - 1].events.push(rec);
    G.ph.recs.push(rec);
    return rec;
  }
  const dayOver = () => G.phase === 2 || alive().length <= G.target;
  const gameOver = () => alive().length <= G.target || (G.dayLimit && G.day >= G.dayLimit) || G.day >= 60;
  function decideWinners() {
    let winners = alive();
    if (G.dayLimit && winners.length > G.target) {
      const best = Math.max(...winners.map((p) => p.kills));
      winners = [pickOne(winners.filter((p) => p.kills === best))];
    }
    return winners;
  }
  function newGame(list, cond) {
    let target = 1, dayLimit = 0;
    if (cond === 'last2') target = 2;
    else if (cond === 'last3') target = 3;
    else if (/^d\d+$/.test(cond)) dayLimit = +cond.slice(1);
    if (target >= list.length) target = 1;
    G = {
      players: [], target, dayLimit, cond,
      day: 0, phase: -1, step: 'intro', ph: null, queue: [], revealing: false,
      days: [], used: new Set(), dry: 0,
      feastDay: list.length >= 6 ? 3 + rnd(2) : 0,
      arenaLeft: shuffle(POOL.arena), weapon: pickOne(ARMAS), winners: null,
    };
    G.players = list.map(makePlayer);
  }
  // Partida completa sin pantalla (para pruebas): HG.simulate(lista, 'last1')
  function simulate(list, cond) {
    const prev = G;
    newGame(list, cond);
    for (;;) {
      planPhase();
      while (pull());
      if (dayOver() && gameOver()) break;
    }
    const out = { G, winners: decideWinners() };
    G = prev;
    return out;
  }

  // =====================================================================
  //  Pantalla
  // =====================================================================
  function start(list, cond) {
    stop();
    newGame(list, cond);
    renderIntro();
    show('hg');
    scrollToBox('hg');
  }
  function stop() {
    clearTimeout(timer);
    if (G) G.revealing = false;
    hideTip();
  }
  function next() {
    if (!G || exporting || G.step === 'end') return;
    if (G.revealing) return revealAll();
    if (G.step === 'intro') return startPhase();
    if (G.step === 'phaseDone') {
      if (dayOver()) { G.step = 'fallen'; return renderFallen(); }
      return startPhase();
    }
    if (G.step === 'fallen') return gameOver() ? finish() : startPhase();
  }
  function startPhase() {
    planPhase();
    G.step = 'phase'; G.revealing = true;
    setScreen(G.ph.title, G.ph.sub, 'Mostrar todo ⏭');
    schedule(400);
  }
  const delay = () => 5000 / speed;
  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(tick, ms);
    const bar = $('hgTimerFill');
    bar.style.transition = 'none'; bar.style.width = '0%';
    void bar.offsetWidth;
    bar.style.transition = `width ${ms}ms linear`; bar.style.width = '100%';
  }
  function tick() {
    if (!G || !G.revealing) return;
    const rec = pull();
    if (!rec) return phaseDone();
    renderRec(rec, true);
    schedule(delay());
  }
  function revealAll() {
    clearTimeout(timer);
    let rec, blood = false;
    while ((rec = pull())) { renderRec(rec, false); blood ||= rec.dead.length > 0; }
    if (blood) bloodFlash();
    phaseDone();
  }
  function setSpeed(v) {
    speed = v;
    try { localStorage.setItem('pndj-hg-vel', v); } catch { /* sin almacenamiento */ }
    for (const b of document.querySelectorAll('#hgSpeed button')) b.classList.toggle('on', +b.dataset.v === v);
    if (G && G.revealing) schedule(delay());
  }
  function bloodFlash() {
    const el = $('hgBlood');
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  }

  // ---------- Piezas ----------
  function face(p, dead) {
    const f = photo(p.m);
    f.classList.add('hg-face');
    if (dead) f.classList.add('dead');
    f.dataset.pid = p.i;
    return f;
  }
  function evText(tpl, ps) {
    const el = document.createElement('p');
    for (const part of tpl.split(/(\{\d\})/)) {
      const m = part.match(/^\{(\d)\}$/);
      if (m) { const b = document.createElement('b'); b.textContent = ps[m[1] - 1].m.name; el.append(b); }
      else el.append(part);
    }
    return el;
  }
  function chipEl([t, good, extra]) {
    const c = document.createElement('span');
    c.className = `hg-chip ${good ? 'up' : 'down'} ${extra || ''}`;
    c.textContent = t;
    return c;
  }
  function renderRec(rec, live) {
    const card = document.createElement('div');
    card.className = 'hg-ev' + (rec.dead.length ? ' fatal' : '') + (rec.kind !== 'ev' ? ' ' + rec.kind : '');
    if (!live) card.style.animation = 'none';
    const faces = document.createElement('div'); faces.className = 'hg-faces';
    for (const p of rec.ps) faces.append(face(p, rec.dead.includes(p)));
    const body = document.createElement('div'); body.className = 'hg-body';
    if (rec.near) {
      const n = document.createElement('p'); n.className = 'hg-near';
      n.textContent = `Casi: «${rec.near}»`;
      body.append(n);
    }
    body.append(evText(rec.tpl, rec.ps));
    if (rec.saved) {
      const s = document.createElement('p'); s.className = 'hg-saved';
      s.textContent = `Le salvó: ${rec.saved}`;
      body.append(s);
    }
    for (const n of rec.notes) {
      const el = document.createElement('p'); el.className = 'hg-note'; el.textContent = n; body.append(el);
    }
    for (const { p, c } of rec.fx) {
      const row = document.createElement('div'); row.className = 'hg-fx';
      const f = face(p, false); f.classList.add('xs');
      row.append(f, ...c.map(chipEl));
      body.append(row);
    }
    card.append(faces, body);
    $('hgEvents').append(card);
    renderGrid();
    if (live) {
      if (rec.dead.length) bloodFlash();
      card.scrollIntoView({ block: 'nearest', behavior: REDUCE ? 'auto' : 'smooth' });
    }
  }
  function bar(v, cls) {
    const b = document.createElement('span'); b.className = 'hg-bar ' + cls;
    const f = document.createElement('i'); f.style.width = `${clamp(v, 0, 100)}%`;
    b.append(f);
    return b;
  }
  function badges(p) {
    const s = document.createElement('span'); s.className = 'hg-badges';
    const parts = [];
    for (const [id, l] of Object.entries(p.est)) parts.push(ESTADOS[id].em + (l > 1 ? (l >= ESTADOS[id].max ? '🔥' : '²') : ''));
    for (const [id, c] of Object.entries(p.items)) if (c) parts.push(OBJETOS[id].em + (c > 1 ? '×' + c : ''));
    if (p.allies.size) parts.push('🤝');
    s.textContent = parts.join(' ');
    return s;
  }
  function statusCard(p) {
    const d = document.createElement('div'); d.className = 'hg-st'; d.dataset.pid = p.i; d.tabIndex = 0;
    const info = document.createElement('div'); info.className = 'hg-st-i';
    const nm = document.createElement('b'); nm.textContent = p.m.name;
    const bars = document.createElement('span'); bars.className = 'hg-st-bars';
    bars.append(bar(p.salud, 'hp'), bar(p.hambre, 'food'));
    info.append(nm, bars, badges(p));
    d.append(photo(p.m), info);
    return d;
  }
  function statusGrid() {
    const g = document.createElement('div'); g.className = 'hg-status';
    for (const p of alive()) g.append(statusCard(p));
    return g;
  }
  function fallenMini(p) {
    const d = document.createElement('div'); d.className = 'mini dead'; d.dataset.pid = p.i; d.tabIndex = 0;
    const s = document.createElement('span'); s.textContent = p.m.name;
    const c = document.createElement('small'); c.textContent = cause(p);
    d.append(photo(p.m), s, c);
    return d;
  }
  function h4(t, hint) {
    const h = document.createElement('h4'); h.textContent = t;
    if (hint) { const s = document.createElement('small'); s.textContent = hint; h.append(' ', s); }
    return h;
  }
  function renderGrid() {
    const g = $('hgGrid'); g.textContent = '';
    const sorted = G.players.slice().sort((a, b) => b.alive - a.alive);
    for (const p of sorted) g.append(face(p, !p.alive));
    $('hgCount').textContent = `Quedan ${alive().length} de ${G.players.length}`;
  }
  function setScreen(title, sub, btn) {
    hideTip();
    $('hgTitle').textContent = title;
    $('hgSub').textContent = sub;
    $('hgNext').textContent = btn;
    $('hgEvents').textContent = '';
    $('hgTimer').classList.toggle('off', !G.revealing);
    renderGrid();
    if (G.step !== 'intro') scrollToBox('hg');
  }
  function renderIntro() {
    G.step = 'intro';
    setScreen('Los tributos', `${G.players.length} PNDJs entran en la arena. ${condText()} ¡Que la suerte esté siempre de vuestra parte!`,
      '¡Que empiecen los Juegos! »');
    const hint = document.createElement('p'); hint.className = 'hg-hint';
    hint.textContent = 'Cada tributo lleva sus 2 rasgos buenos y 2 malos con una intensidad al azar (×0,5 a ×2). Pasa el ratón por encima (o tócalo) para ver su ficha.';
    const box = document.createElement('div'); box.className = 'hg-intro';
    for (const p of G.players) {
      const d = document.createElement('div'); d.className = 'mini'; d.dataset.pid = p.i; d.tabIndex = 0;
      const s = document.createElement('span'); s.textContent = p.m.name;
      const t = document.createElement('span'); t.className = 'hg-traits';
      for (const r of p.rasgos) {
        const e = document.createElement('i'); e.className = RASGOS[r.id].tipo; e.textContent = RASGOS[r.id].em; t.append(e);
      }
      d.append(photo(p.m), s, t); box.append(d);
    }
    $('hgEvents').append(hint, box);
  }
  function condText() {
    if (G.dayLimit) return `Al final del día ${G.dayLimit} gana quien tenga más eliminaciones.`;
    if (G.target > 1) return `Ganan los ${G.target} últimos en pie.`;
    return 'Solo puede quedar uno.';
  }
  function phaseDone() {
    clearTimeout(timer);
    G.revealing = false; G.step = 'phaseDone';
    while (pull()); // por si acaso
    $('hgTimer').classList.add('off');
    const recs = G.ph.recs;
    const fallen = recs.flatMap((r) => r.dead);
    if (!recs.length) {
      const p = document.createElement('p'); p.className = 'hg-none'; p.textContent = 'No pasa nada destacable.';
      $('hgEvents').append(p);
    }
    $('hgSub').textContent = G.ph.sub + (fallen.length ? ` (${fallen.length === 1 ? 'cae 1 tributo' : `caen ${fallen.length} tributos`})` : '');
    const box = document.createElement('div'); box.className = 'hg-round';
    box.append(h4(`Fin de ${['la mañana', 'la tarde', 'la noche'][G.phase]} · Día ${G.day}`));
    if (fallen.length) {
      const f = document.createElement('div'); f.className = 'hg-fallen';
      fallen.forEach((p) => f.append(fallenMini(p)));
      box.append(f);
    } else {
      const p = document.createElement('p'); p.className = 'hg-none'; p.textContent = 'Nadie ha caído en esta ronda.'; box.append(p);
    }
    box.append(h4('Cómo están los tributos', 'pasa el ratón o toca para ver la ficha'), statusGrid());
    $('hgEvents').append(box);
    $('hgNext').textContent = 'Continuar »';
    renderGrid();
  }
  function renderFallen() {
    const fallen = G.days[G.day - 1].fallen;
    setScreen(`Día ${G.day} · Cañonazos`,
      fallen.length ? `Se oye${fallen.length > 1 ? 'n' : ''} ${fallen.length} cañonazo${fallen.length > 1 ? 's' : ''} a lo lejos. En el cielo aparecen sus caras:`
                    : 'Hoy no ha sonado ningún cañonazo.',
      gameOver() ? 'Ver el final »' : 'Continuar »');
    const box = document.createElement('div'); box.className = 'hg-fallen';
    for (const p of fallen) box.append(fallenMini(p));
    $('hgEvents').append(box, h4('Siguen en pie', 'pasa el ratón o toca para ver la ficha'), statusGrid());
  }

  // ---------- Ficha (tooltip) ----------
  function tipContent(p) {
    const w = document.createElement('div');
    const head = document.createElement('div'); head.className = 'tt-head';
    const hi = document.createElement('div');
    const nm = document.createElement('b'); nm.textContent = p.m.name;
    const st = document.createElement('small');
    st.textContent = p.alive
      ? `En pie · ${p.kills} eliminaci${p.kills === 1 ? 'ón' : 'ones'}`
      : `Cayó el día ${p.diedDay} · ${cause(p)}`;
    hi.append(nm, st);
    head.append(photo(p.m), hi);
    w.append(head);
    const tr = document.createElement('div'); tr.className = 'tt-traits';
    for (const t of p.rasgos) {
      const R = RASGOS[t.id];
      const c = document.createElement('span'); c.className = 'tt-tr ' + R.tipo;
      c.textContent = `${R.em} ${R.nombre}`;
      const m = document.createElement('em'); m.textContent = `×${fmt(t.mult)}`;
      c.append(m); tr.append(c);
    }
    w.append(tr);
    if (p.azar) { const n = document.createElement('p'); n.className = 'tt-note'; n.textContent = 'Sin rasgos asignados: se eligieron al azar.'; w.append(n); }
    const e = eff(p);
    const rows = document.createElement('div'); rows.className = 'tt-stats';
    const row = (label, val, pct, cls, delta) => {
      const l = document.createElement('span'); l.className = 'tt-l'; l.textContent = label;
      const b = bar(pct, cls);
      const v = document.createElement('span'); v.className = 'tt-v'; v.textContent = val;
      if (delta) { const d = document.createElement('i'); d.className = delta > 0 ? 'up' : 'down'; d.textContent = (delta > 0 ? ' ▲' : ' ▼') + fmt(Math.abs(delta)); v.append(d); }
      rows.append(l, b, v);
    };
    row('❤️ Salud', e.salud, e.salud, 'hp');
    row('🍗 Hambre', e.hambre, e.hambre, 'food');
    for (const [k, em, nom] of STATS) row(`${em} ${nom}`, fmt(e[k]), e[k] * 10, 'stat', Math.round((e[k] - p.start[k]) * 2) / 2);
    w.append(rows);
    const tags = document.createElement('div'); tags.className = 'tt-tags';
    for (const [id, l] of Object.entries(p.est)) {
      const s = ESTADOS[id];
      tags.append(chipEl([estLabel(id, l), s.bueno, s.max > 1 && l >= s.max ? 'palo' : '']));
    }
    for (const [id, c] of Object.entries(p.items)) if (c) tags.append(chipEl([`${OBJETOS[id].em} ${OBJETOS[id].nombre}${c > 1 ? ' ×' + c : ''}`, true, 'item']));
    if (tags.childNodes.length) w.append(tags);
    if (p.allies.size) {
      const a = document.createElement('p'); a.className = 'tt-note';
      a.textContent = `🤝 Aliados: ${[...p.allies].map((q) => q.m.name).join(', ')}`;
      w.append(a);
    }
    return w;
  }
  let tipFor = null;
  function showTip(p, x, y, el) {
    const tip = $('hgTip');
    if (tipFor !== p) { tip.textContent = ''; tip.append(tipContent(p)); tipFor = p; }
    tip.classList.remove('hidden');
    if (el) { const r = el.getBoundingClientRect(); x = r.right; y = r.top; }
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let left = x + 14, top = y + 14;
    if (left + w > innerWidth - 8) left = Math.max(8, x - w - 14);
    if (top + h > innerHeight - 8) top = Math.max(8, innerHeight - h - 8);
    tip.style.left = `${left}px`; tip.style.top = `${top}px`;
  }
  function hideTip() { $('hgTip').classList.add('hidden'); tipFor = null; }
  const pidOf = (t) => {
    const el = t.closest?.('[data-pid]');
    return el && G && el.closest('#hg, #hgEnd') ? [el, G.players[+el.dataset.pid]] : [null, null];
  };
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const [el, p] = pidOf(e.target);
    if (p) showTip(p, e.clientX, e.clientY); else if (tipFor) hideTip();
  });
  document.addEventListener('click', (e) => {
    const [el, p] = pidOf(e.target);
    if (p && e.pointerType !== 'mouse') { if (tipFor === p) hideTip(); else showTip(p, 0, 0, el); }
    else if (!p && tipFor) hideTip();
  });
  document.addEventListener('focusin', (e) => { const [el, p] = pidOf(e.target); if (p) showTip(p, 0, 0, el); });
  document.addEventListener('focusout', (e) => { if (pidOf(e.target)[1]) hideTip(); });
  addEventListener('scroll', () => { if (tipFor) hideTip(); }, { passive: true });

  // ---------- Final ----------
  function finish() {
    stop();
    G.step = 'end';
    const winners = G.winners = decideWinners();
    const names = winners.map((p) => p.m.name);
    $('hgEndTitle').textContent = winners.length > 1
      ? `¡${names.slice(0, -1).join(', ')} y ${names[names.length - 1]} ganan los Juegos del Hambre!`
      : `¡${names[0]} gana los Juegos del Hambre!`;
    const box = $('hgWinners'); box.textContent = '';
    box.classList.toggle('many', winners.length > 1);
    for (const p of winners) {
      const w = document.createElement('div'); w.className = 'hg-win';
      w.innerHTML = '<div class="aura"></div><div class="rays"></div><span class="crown" aria-hidden="true">👑</span>';
      const pol = document.createElement('span'); pol.className = 'polaroid'; pol.dataset.pid = p.i; pol.tabIndex = 0;
      const cap = document.createElement('span'); cap.className = 'cap'; cap.textContent = p.m.name;
      pol.append(photo(p.m), cap);
      const wp = document.createElement('span'); wp.className = 'weapon'; wp.textContent = G.weapon[0]; wp.title = G.weapon[1];
      w.append(pol, wp);
      box.append(w);
    }
    const days = G.day;
    $('hgStats').textContent = `${days} día${days > 1 ? 's' : ''} en la arena · arma de la victoria: ${G.weapon[0]} ${G.weapon[1]} · ` +
      `rasgos: ${winners.flatMap((p) => p.rasgos.map((t) => RASGOS[t.id].em)).join(' ')}`;
    const ranking = G.players.filter((p) => p.kills).sort((a, b) => b.kills - a.kills).slice(0, 5);
    const ol = $('hgKills'); ol.textContent = '';
    for (const p of ranking) {
      const li = document.createElement('li'); li.dataset.pid = p.i;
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

  return { start, next, stop, setSpeed, exportVideo, share, simulate,
           get speed() { return speed; }, get active() { return !!G && G.step !== 'end'; } };
})();

$('hgNext').onclick = HG.next;
$('hgVideo').onclick = HG.exportVideo;
$('hgShare').onclick = HG.share;
$('hgQuit').onclick = () => { HG.stop(); renderStart(); scrollToBox('start'); };
$('hgAgain').onclick = () => { HG.stop(); renderStart(); scrollToBox('start'); };
for (const b of document.querySelectorAll('#hgSpeed button')) b.onclick = () => HG.setSpeed(+b.dataset.v);
HG.setSpeed(HG.speed);
document.addEventListener('keydown', (e) => {
  if ($('hg').classList.contains('hidden')) return;
  if (e.target.closest('button, input, select, textarea')) return;
  if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') { e.preventDefault(); HG.next(); }
  else if (/^[1-5]$/.test(e.key)) HG.setSpeed(+e.key);
});
