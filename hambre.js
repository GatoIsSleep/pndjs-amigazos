// Modo "Juegos del Hambre": simulador por días (mañana, tarde, noche) con los PNDJs.
// Cada tributo tiene sus rasgos (atributos.js) con una intensidad al azar, estadísticas que cambian
// con cada evento (eventos.js), objetos, alianzas y estados que se ganan jugando.
// Usa utilidades de la página ($, shuffle, photo, setImg, show, toast, scrollToBox, REDUCE, FALLBACK), que la página
// entrega una sola vez (APP) para que no se puedan usar desde la consola.
{
const { $, shuffle, photo, setImg, show, toast, scrollToBox, REDUCE, FALLBACK, renderStart, esMiembro } = APP;
const SIM = !!globalThis.__SIM__;   // pruebas sin navegador
const HG = (() => {
  const rnd = (n) => Math.floor(Math.random() * n);
  const pickOne = (a) => a[rnd(a.length)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const FASES = ['Mañana', 'Tarde', 'Noche'];
  const MULTS = [0.5, 1, 1.5, 2];
  const CORE = STATS.map((s) => s[0]);
  const ARENA_TAG = { 'Lluvia ácida': 'acido', 'Incendio forestal': 'fuego', 'Mutos lobo': 'bestia', 'Inundación': 'agua',
                      'Terremoto': 'caida', 'Niebla venenosa': 'gas', 'Rastrevíspulas': 'avispas', 'Ventisca': 'frio',
                      'Tormenta eléctrica': 'fuego' };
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
    // ¿Le hace algo malo a otro? (en equipos, esos eventos no se dan entre compañeros)
    const malo = (w) => /^-\w|^\w+-\d|^!(herida|cojera|intoxicacion|hipotermia|paranoia|desconfianza|quemaduras|agotamiento|malafama)$/.test(w);
    const hostil = betray.length > 0 || has(/^traiciona$|^rompe$|^sinalianza$/) || eff.some((e) => e.ps.length && !e.ps.includes(0) && malo(e.what)) ||
      /roba|quita|ataca|asusta|empuja|pelea|persigue|abandona|apuñala|vende|engaña|piedra|echa a/i.test(text);
    return {
      raw: s, text, n, deaths, kills, acc, tags: [...tags], eff, betray, hostil,
      food: has(/^hambre-|^\+comida/), heal: has(/^salud\+/), sponsor: has(/^!favorito/), ally: has(/^alianza/),
      rest: has(/^!-agotamiento/), leave: has(/^sinalianza/), betrayer: betray.length > 0 || has(/^traiciona/),
    };
  }
  const POOL = {
    sangre: EVENTOS.sangre.map((e) => parse(e)),
    dia: EVENTOS.dia.map((e) => parse(e)),
    noche: EVENTOS.noche.map((e) => parse(e)),
    banquete: EVENTOS.banquete.map((e) => parse(e)),
    equipo: EVENTOS.equipo.map((e) => parse(e)),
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

  // ---------- Equipos ----------
  // En el modo por equipos los compañeros nunca se atacan entre sí. Dos equipos pueden sellar un pacto
  // (todos sus miembros pasan a ser aliados)… hasta que alguien con Traición en la sangre lo rompe.
  const COLORES = [
    ['🔴', 'Rojo', '#e0304f'], ['🔵', 'Azul', '#2f7bea'], ['🟢', 'Verde', '#22a35a'], ['🟡', 'Amarillo', '#d9a400'],
    ['🟣', 'Morado', '#8f3fdc'], ['🟠', 'Naranja', '#f07a1a'], ['⚫', 'Negro', '#333333'], ['⚪', 'Blanco', '#9a9aa6'],
    ['🟤', 'Marrón', '#8b5a2b'], ['🩷', 'Rosa', '#ff5fb8'], ['🩵', 'Celeste', '#2fb3d9'], ['🩶', 'Gris', '#7c7c86'],
    ['💜', 'Lila', '#b07ae8'], ['💚', 'Lima', '#6fbf2a'], ['🧡', 'Mandarina', '#ff8c2e'], ['❤️', 'Carmesí', '#a3102f'],
  ];
  const colorEq = (i) => COLORES[i] ? { em: COLORES[i][0], nombre: `Equipo ${COLORES[i][1]}`, color: COLORES[i][2] }
    : { em: '🏳️', nombre: `Distrito ${i + 1}`, color: '#6e5a86' };
  const companeros = (p) => p.team ? p.team.miembros.filter((q) => q !== p && q.alive) : [];
  const mismo = (a, b) => !!(a && b && a.team && a.team === b.team);
  const vivosEq = (t) => t.miembros.filter((p) => p.alive);
  const equiposVivos = () => G.teams.filter((t) => t.miembros.some((p) => p.alive));
  const parEq = (a, b) => a.id < b.id ? `${a.id}-${b.id}` : `${b.id}-${a.id}`;
  const pactados = (a, b) => G.pactos.has(parEq(a, b));
  const socios = (t) => equiposVivos().filter((u) => u !== t && pactados(t, u));
  const nomEq = (t) => `${t.em} ${t.nombre}`;
  // ¿Se ha terminado la partida? (quedan los tributos o equipos que pide la condición)
  function terminado() {
    return G.teams ? equiposVivos().length <= G.target : alive().length <= G.target;
  }
  // ¿Puede caer {q} (además de los que ya van a caer en este mismo evento) sin pasarse del final?
  function puedeMorir(q, ya = []) {
    if (!q || !q.alive) return false;
    const fuera = new Set([...ya, q]);
    if (!G.teams) return alive().filter((p) => !fuera.has(p)).length >= G.target;
    return G.teams.filter((t) => t.miembros.some((p) => p.alive && !fuera.has(p))).length >= G.target;
  }

  // =====================================================================
  //  Tributos: rasgos, estadísticas, objetos y estados
  // =====================================================================
  const lvl = (p, id) => p.est[id] || 0;
  const item = (p, id) => p.items[id] || 0;
  const tm = (p, id) => p.rasgos.find((t) => t.id === id)?.mult || 0;
  const tx = (p, key) => p.rasgos.reduce((a, t) => a + (RASGOS[t.id].x?.[key] || 0) * t.mult, 0);

  // ---------- Antitrampas ----------
  // Los rasgos y la base de cada tributo quedan congelados y "sellados": si alguien los cambia (con la consola,
  // con un punto de interrupción…) se detecta y ese tributo se queda con TODOS los rasgos malos.
  const MALOS = Object.keys(RASGOS).filter((k) => RASGOS[k].tipo === 'b');
  const sello = new WeakMap();
  function setRasgos(p, rasgos) {
    p.rasgos = Object.freeze(rasgos.map((t) => Object.freeze({ ...t })));
    const base = Object.fromEntries(CORE.map((k) => [k, 5]));
    for (const t of p.rasgos) for (const [k, v] of Object.entries(RASGOS[t.id].st || {})) base[k] += v * t.mult;
    p.base = Object.freeze(base);
    sello.set(p, { rasgos: p.rasgos, base: p.base, m: p.m });
  }
  function castigar(p) {
    if (!p) return [];
    if (!p.tramposo) {
      p.tramposo = true;
      setRasgos(p, MALOS.map((id) => ({ id, mult: 1 })));
      if (!SIM && G && G.players.includes(p)) avisoTrampa(p);
    }
    return [p.m.id];
  }
  function vigilar() {
    if (!G) return;
    for (const p of G.players) {
      const s = sello.get(p);
      const ok = s && p.rasgos === s.rasgos && p.base === s.base && p.m === s.m &&
        p.salud <= 100 && p.hambre >= 0 && p.hambre <= 100 && CORE.every((k) => Number.isFinite(p.mod[k]) && Math.abs(p.mod[k]) <= 40);
      if (ok) continue;
      if (s) { p.m = s.m; p.rasgos = s.rasgos; p.base = s.base; }
      p.salud = Math.min(p.salud, 100); p.hambre = clamp(p.hambre, 0, 100);
      for (const k of CORE) if (!Number.isFinite(p.mod[k]) || Math.abs(p.mod[k]) > 40) p.mod[k] = 0;
      reportar(`ficha de ${p.m.name} alterada`, { ids: castigar(p) });
    }
  }
  // La guardia avisa de cada trampa: si se puede saber a qué tributo iba dirigida, se le castiga.
  const reportar = GUARDIA.conectar((motivo, info) => {
    if (!G) return [];
    if (info.ids && info.ids.length) return info.ids.flatMap((id) => castigar(G.players.find((q) => q.m.id === String(id))));
    const n = info.node, el = n && (n.nodeType === 1 ? n : n.parentNode);
    if (!el || !el.closest) return [];
    const t = el.closest('[data-pid]');
    if (t && t.closest('#hg, #hgEnd')) return castigar(G.players[+t.dataset.pid]);
    if (el.closest('#hgTip')) return castigar(tipFor);
    return [];
  });
  function avisoTrampa(p) {
    const card = document.createElement('div'); card.className = 'hg-ev fatal hg-trampa';
    const faces = document.createElement('div'); faces.className = 'hg-faces'; faces.append(face(p, !p.alive));
    const body = document.createElement('div'); body.className = 'hg-body';
    const k = document.createElement('p'); k.className = 'hg-skill b'; k.textContent = '🚨 Trampa detectada';
    body.append(k, evText('{1} intentó hacer trampa y ahora tiene TODOS los rasgos malos. 😈', [p]));
    card.append(faces, body);
    if (G.step === 'intro') { renderIntro(); $('hgEvents').prepend(card); }
    else if (G.step === 'end') { /* la partida ya terminó: solo queda marcada */ }
    else { $('hgEvents').append(card); renderGrid(); }
    if (tipFor === p) hideTip();
  }

  function makePlayer(m, i) {
    const a = ASIGNACIONES[m.id];
    const tramposo = GUARDIA.castigado(m.id);
    const pick2 = (tipo) => shuffle(Object.keys(RASGOS).filter((k) => RASGOS[k].tipo === tipo)).slice(0, 2);
    const ids = tramposo ? MALOS : (a ? [...a[0], ...a[1]] : [...pick2('g'), ...pick2('b')]).filter((id) => RASGOS[id]);
    const p = {
      i, m, azar: !a && !tramposo, tramposo, rasgos: null, base: null, mod: Object.fromEntries(CORE.map((k) => [k, 0])),
      salud: 100, hambre: 10, items: {}, est: {}, allies: new Set(), enemigos: new Set(), vengar: new Set(),
      alive: true, kills: 0, diedDay: 0, by: null, causa: '',
    };
    setRasgos(p, ids.map((id) => ({ id, mult: tramposo ? 1 : pickOne(MULTS) })));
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
    for (const k of CORE) e[k] = clamp(Math.round(e[k]), 0, 10);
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
    if (killers.some((k) => mismo(k, q))) return 0; // a los compañeros de equipo no se les toca
    let w = risk(q, ['pelea', ...ctx]) * (1 + (100 - q.salud) / 80) *
            clamp(1 - (e.sigilo - 5) * .08, .3, 2) * clamp(1 - (e.vel - 5) * .05, .4, 1.6) * (1 + .5 * lvl(q, 'cojera'));
    if (killers.some((k) => k.allies.has(q))) w *= killers.some((k) => tx(k, 'betray') > 0 || lvl(k, 'traidor')) ? .5 : .1;
    for (const a of q.allies) if (a.alive) w *= 1 - clamp(tx(a, 'leader'), 0, .6);
    // Los equipos protegen a los suyos, y van a por el equipo que les traicionó
    if (G.teams) {
      w *= 1 - clamp(companeros(q).reduce((s, a) => s + tx(a, 'leader') * .5, 0), 0, .5);
      if (killers.some((k) => G.rivales.has(parEq(k.team, q.team)))) w *= 2.5;
    }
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
  // ---------- Pactos entre equipos ----------
  function pactar(a, b, T) {
    if (a === b || pactados(a, b)) return false;
    G.pactos.add(parEq(a, b));
    G.rivales.delete(parEq(a, b));
    for (const p of vivosEq(a)) for (const q of vivosEq(b)) { T.touch(p); T.touch(q); p.allies.add(q); q.allies.add(p); }
    T.note(`🤝 Pacto entre el ${nomEq(a)} y el ${nomEq(b)}`);
    return true;
  }
  // Se rompe el pacto: dejan de ser aliados y, si hubo traición, el equipo traicionado jura venganza
  function romperPacto(a, b, T, traidor) {
    if (!pactados(a, b)) return;
    G.pactos.delete(parEq(a, b));
    for (const p of a.miembros) for (const q of b.miembros) { p.allies.delete(q); q.allies.delete(p); }
    if (!traidor) return;
    G.rivales.add(parEq(a, b));
    const vict = traidor.team === a ? b : a;
    for (const v of vivosEq(vict)) {
      T.touch(v);
      addEst(v, 'desconfianza', 1); addEst(v, 'venganza', 1);
      v.vengar.add(traidor); v.enemigos.add(traidor);
    }
    T.note(`💔 Pacto roto: ${traidor.m.name} traiciona al ${nomEq(vict)}, que jura venganza`);
  }
  function ally(who, T) {
    if (G.teams) {
      // Entre compañeros no hace falta; entre equipos distintos, se sella un pacto
      const teams = [...new Set(who.map((q) => q.team))];
      if (teams.length < 2) return;
      const nope = who.find((q) => lvl(q, 'desconfianza') >= ESTADOS.desconfianza.max);
      if (nope) { T.note(`🤨 ${nope.m.name} no se fía de nadie y se niega a pactar`); return; }
      for (let i = 0; i < teams.length; i++) for (let j = i + 1; j < teams.length; j++) pactar(teams[i], teams[j], T);
      return;
    }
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
    if (G.teams && !mismo(a, v)) romperPacto(a.team, v.team, T, a);
  }
  function betrayAll(q, T) {
    const vs = [...q.allies].filter((v) => v.alive);
    for (const v of vs) betray(q, v, T);
  }
  function leave(q, T) {
    if (G.teams) {
      const ss = socios(q.team);
      if (!ss.length) return;
      for (const t of ss) romperPacto(q.team, t, T, null);
      addEst(q, 'solitario', 1);
      T.note(`🐺 ${q.m.name} convence a su equipo de ir por libre: se acaba el pacto con ${listJoin(ss.map((t) => 'el ' + nomEq(t)))}`);
      return;
    }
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
      if (what === 'rompe') {
        for (const a of who) for (const b of who) a.allies.delete(b);
        if (G.teams && who.length > 1 && !mismo(who[0], who[1])) romperPacto(who[0].team, who[1].team, T, null);
        continue;
      }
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
  // Tipo de muerte (para la animación del vídeo)
  function deathTipo(ev, killed) {
    const t = new Set(ev.tags);
    if (/mina|explos/i.test(ev.text)) return 'explosion';
    if (killed) {
      for (const k of ['distancia', 'fuego', 'agua', 'veneno', 'trampa', 'caida', 'bestia']) if (t.has(k)) return k;
      return 'pelea';
    }
    for (const k of ['caida', 'agua', 'fuego', 'veneno', 'bestia', 'avispas', 'gas', 'frio', 'acido', 'trampa', 'hambre', 'herida']) if (t.has(k)) return k;
    return 'otro';
  }
  // {k} acaba con {v}: racha, adrenalina, traición si eran aliados y sed de venganza en sus aliados
  function murder(k, v, T, tipo) {
    k.kills++; addEst(k, 'asesino', 1); addEst(k, 'adrenalina', 1);
    if (k.allies.has(v)) {
      addEst(k, 'traidor', 1);
      T.note(`🗡️ ${k.m.name} traiciona a su aliado ${v.m.name}`);
      for (const a of v.allies) if (a.alive && a !== k) { T.touch(a); addEst(a, 'desconfianza', 1); }
    }
    for (const a of new Set([...v.allies, ...companeros(v)])) if (a.alive && a !== k) { T.touch(a); addEst(a, 'venganza', 1); a.vengar.add(k); }
    v._tipo = tipo || 'pelea';
    kill(v, [k], '');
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
      for (const a of new Set([...v.allies, ...companeros(v)])) if (a.alive && !(ks || []).includes(a)) { T.touch(a); addEst(a, 'venganza', 1); (ks || []).forEach((k) => a.vengar.add(k)); }
      v._tipo = deathTipo(ev, !!ks);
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
    const T = { touch: (q) => { if (!touched.has(q)) touched.set(q, { s: snap(q), alive: q.alive }); }, note: (n) => notes.push(n), causa: '', tipo: '' };
    ps.forEach(T.touch);
    fn(T);
    for (const [q, t] of touched) {
      if (!q.alive) continue;
      mind(q);
      if (q.salud <= 0) {
        if (puedeMorir(q)) { q._tipo = T.tipo || 'herida'; kill(q, null, T.causa || 'por sus heridas'); } else q.salud = 1;
      }
    }
    const dead = [...touched].filter(([q, t]) => t.alive && !q.alive).map(([q]) => q);
    const fx = [...touched].filter(([q]) => q.alive).map(([q, t]) => ({ p: q, c: chips(q, t.s) })).filter((x) => x.c.length);
    const text = plain(tpl, ps);
    for (const q of dead) q.muerte = { tipo: q._tipo || 'otro', texto: text, fase: G.ph.title };
    return { tpl, ps, text, dead, fx, notes, kind: 'ev', ...extra };
  }

  // ---------- Al empezar cada fase: hambre, curas y heridas ----------
  const DMG_TXT = { hambre: 'se está muriendo de hambre', herida: 'sangra por su herida', quemaduras: 'sufre por sus quemaduras',
                    hipotermia: 'tiembla de frío', intoxicacion: 'vomita todo lo que comió' };
  const TIPO_PASIVO = { hambre: 'hambre', herida: 'herida', quemaduras: 'fuego', hipotermia: 'frio', intoxicacion: 'veneno' };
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
        if (dmg) { stat(p, 'salud', -dmg); if (dmg >= 6) parts.push(DMG_TXT[worst]); T.causa = DEATH_TXT[worst]; T.tipo = TIPO_PASIVO[worst]; }
        for (const id of Object.keys(p.est)) {
          const d = ESTADOS[id].decay;
          if (d === 'fase' || (d === 'noche' && kind === 'noche' && lvl(p, 'paranoia') < 2) || (d === 'dia' && G.phase === 0)) addEst(p, id, -1);
        }
      });
      if (!parts.length && !rec.dead.length) continue;
      rec.tpl = `{1} ${listJoin(parts) || 'no aguanta más'}${rec.dead.length ? '... y no lo supera.' : '.'}`;
      rec.text = plain(rec.tpl, rec.ps);
      for (const q of rec.dead) q.muerte.texto = rec.text;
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
        addEst(v, 'herida', 1); v.enemigos.add(k);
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
    if (!ph.left.length || terminado()) return null;
    const take = (q) => { ph.left.splice(ph.left.indexOf(q), 1); return q; };
    const maxDeaths = G.teams ? alive().length - 1 : alive().length - G.target;
    if (G.teams) { const r = stepEquipo(ph.left[0], take); if (r) return r; }
    if (Math.random() < REAC_P) { const r = reaction(ph.left[0], take); if (r) return r; }
    const wantFatal = maxDeaths > 0 && Math.random() < ph.pFatal;
    const n = ph.left.length;
    let cands = ph.pool.filter((e) => e.n <= n && e.deaths.length <= maxDeaths && (e.deaths.length > 0) === wantFatal);
    if (!cands.length) cands = ph.pool.filter((e) => e.n <= n && e.deaths.length <= maxDeaths);
    if (!cands.length) { ph.left = []; return null; }
    const fresh = cands.filter((e) => !G.used.has(e.raw));
    if (fresh.length) cands = fresh;
    const ctxBase = phaseCtx();

    const deadly = cands.filter((e) => e.deaths.length);
    let safe = cands.filter((e) => !e.deaths.length);
    if ((wantFatal && deadly.length) || !safe.length) {
      const r = deadly.length ? fatal(wpick(deadly, (e) => 1 / e.n), take, ctxBase) : null;
      if (r) return r;
      if (!safe.length) safe = ph.pool.filter((e) => !e.deaths.length && e.n <= n);
      if (!safe.length) { ph.left = []; return null; }
    }
    // No mortal: el primero de la cola protagoniza el evento que mejor le encaja
    const prot = ph.left[0];
    if (G.teams) {
      // Los eventos "malos" (robos, empujones…) no se dan entre compañeros de equipo
      const otros = ph.left.filter((q) => q !== prot && !mismo(q, prot)).length;
      const ok = safe.filter((e) => !e.hostil || e.n - 1 <= otros);
      safe = ok.length ? ok : safe.filter((e) => e.n === 1);
      if (!safe.length) { take(prot); return null; }
    }
    const ev = wpick(safe, (e) => suit(prot, e) / e.n);
    G.used.add(ev.raw);
    const ps = [take(prot)];
    for (let i = 1; i < ev.n; i++) {
      const traitor = ev.betray.some(([a, v]) => a === 0 && v === i);
      let pool = ph.left;
      if (G.teams && ev.hostil) { const c = ph.left.filter((q) => !ps.some((x) => mismo(x, q))); if (c.length) pool = c; }
      const w = (q) => (traitor ? (prot.allies.has(q) ? 4 : 1) * risk(q, ['traicion']) : 1) *
        (G.teams && !ev.hostil ? (mismo(q, prot) ? (ev.ally ? .3 : 3) : 1) : 1);
      ps.push(take(wpick(pool, w)));
    }
    return record(ev.text, ps, (T) => applyEff(ev, ps, T));
  }

  // ---------- Modo por equipos: momentos del equipo y traiciones entre equipos ----------
  function eventoEquipo(prot, take) {
    const mates = shuffle(G.ph.left.filter((q) => q !== prot && mismo(q, prot)));
    const opts = POOL.equipo.filter((e) => e.n - 1 <= mates.length);
    if (!opts.length) return null;
    const fresh = opts.filter((e) => !G.used.has(e.raw));
    const ev = wpick(fresh.length ? fresh : opts, (e) => suit(prot, e) / e.n);
    G.used.add(ev.raw);
    const ps = [take(prot), ...mates.slice(0, ev.n - 1).map(take)];
    const rec = record(ev.text, ps, (T) => applyEff(ev, ps, T));
    rec.skill = [`${prot.team.em} ${prot.team.nombre}`, true];
    return rec;
  }
  // Quien tiene Traición en la sangre (o ya es Traidor) acaba traicionando al equipo con el que pactó
  function ganasDeTraicion(a) {
    return tm(a, 'traicion') + .5 * lvl(a, 'traidor') + .3 * tm(a, 'sangre_fria') + .3 * lvl(a, 'locura');
  }
  const TRAICIONES = [
    { id: 'fuego', fases: ['noche'], peso: 3,
      txt: (t) => `{1} espera a que el ${nomEq(t)} se duerma y prende fuego a su campamento. 🔥` },
    { id: 'fuego', fases: ['dia', 'banquete'], peso: 1.5,
      txt: (t) => `{1} se ofrece a vigilar el campamento del ${nomEq(t)}… y en cuanto se van, le prende fuego. 🔥` },
    { id: 'robo', peso: 2,
      txt: (t) => `{1} se cuela en el campamento del ${nomEq(t)} y se lleva absolutamente todo lo que tenían.` },
    { id: 'veneno', fases: ['dia', 'banquete'], peso: 2,
      txt: (t) => `{1} echa unas bayas venenosas en el agua del ${nomEq(t)}, sus aliados.` },
    { id: 'emboscada', fases: ['noche'], peso: 2,
      txt: (t) => `En plena noche, {1} rompe el pacto y ataca al ${nomEq(t)} mientras duermen…` },
    { id: 'minas', fases: ['dia'], peso: 1.5,
      txt: (t) => `{1} le dice al ${nomEq(t)} que ha encontrado comida… y les lleva directos a un campo de minas.` },
  ];
  function traicionEquipo(a, t, take) {
    const kind = G.ph.kind;
    const tr = wpick(TRAICIONES.filter((x) => !x.fases || x.fases.includes(kind)), (x) => x.peso);
    const vs = shuffle(vivosEq(t)).slice(0, 4);
    for (const v of vs) if (G.ph.left.includes(v)) take(v);
    if (G.ph.left.includes(a)) take(a);
    const ps = [a, ...vs];
    const tag = (q) => `{${ps.indexOf(q) + 1}}`;
    let tpl = tr.txt(t);
    let rec;
    if (tr.id === 'emboscada') {
      const v = wpick(vs, (q) => vulnerability(q, [a], ['noche', 'sueno']) || .01);
      rec = atacar(a, v, { txt: tpl, ok: `…y acaba con ${tag(v)} antes de que pueda despertarse.`,
        ko: `…pero ${tag(v)} se despierta a tiempo y huye con una herida.`, bonus: 2 * Math.max(1, tm(a, 'traicion')),
        tags: ['sueno'], ps, okFx: (T) => romperPacto(a.team, t, T, a), koFx: (T) => romperPacto(a.team, t, T, a) });
    } else {
      const partes = [];
      rec = record('', ps, (T) => {
        const caen = [];
        for (const v of vs) {
          if (tr.id === 'robo') { for (const k of Object.keys(v.items)) while (v.items[k] > 0) { v.items[k]--; one(a, '+' + k, T); } addEst(v, 'paranoia', 1); continue; }
          const ctx = tr.id === 'fuego' ? ['fuego', 'accidente'] : tr.id === 'veneno' ? ['veneno', 'accidente'] : ['trampa', 'accidente', 'caida'];
          const p0 = { fuego: .26, veneno: .2, minas: .3 }[tr.id];
          if (lvl(v, 'bendicion')) { addEst(v, 'bendicion', -1); partes.push(`${tag(v)} se salva de milagro`); continue; }
          if (puedeMorir(v, caen) && Math.random() < clamp(p0 * risk(v, ctx), .05, .6)) {
            caen.push(v);
            partes.push({ fuego: `${tag(v)} no consigue salir de las llamas`, veneno: `${tag(v)} bebe demasiado y no lo supera`, minas: `${tag(v)} pisa una mina` }[tr.id]);
            continue;
          }
          if (tr.id === 'fuego') { stat(v, 'salud', -(10 + rnd(12))); addEst(v, 'quemaduras', 1); for (const k of ['comida', 'manta', 'mapa']) delete v.items[k]; }
          else if (tr.id === 'veneno') { stat(v, 'salud', -(8 + rnd(10))); addEst(v, 'intoxicacion', 1); }
          else { stat(v, 'salud', -(10 + rnd(10))); addEst(v, 'cojera', 1); }
          if (v.salud < 1) v.salud = 1;
        }
        const tipo = { fuego: 'fuego', veneno: 'veneno', minas: 'explosion' }[tr.id];
        for (const v of caen) murder(a, v, T, tipo);
        romperPacto(a.team, t, T, a);
        addEst(a, 'traidor', 1);
      });
      const sobre = vs.filter((v) => v.alive);
      if (tr.id === 'robo') tpl += ` Cuando vuelven, el campamento está vacío.`;
      else {
        if (tr.id === 'fuego' && sobre.length) partes.push(`${listJoin(sobre.map(tag))} escapa${sobre.length > 1 ? 'n' : ''} con quemaduras y sin provisiones`);
        else if (tr.id === 'veneno' && sobre.length) partes.push(`${listJoin(sobre.map(tag))} se pasa${sobre.length > 1 ? 'n' : ''} el día vomitando`);
        else if (tr.id === 'minas' && sobre.length) partes.push(`${listJoin(sobre.map(tag))} sale${sobre.length > 1 ? 'n' : ''} cojeando de milagro`);
        const fr = partes.filter((x) => typeof x === 'string');
        if (fr.length) tpl += ` ${listJoin(fr)}.`;
      }
      rec.tpl = tpl; rec.text = plain(tpl, ps);
      for (const q of rec.dead) q.muerte.texto = rec.text;
    }
    const m = tm(a, 'traicion');
    rec.skill = m ? [`${RASGOS.traicion.em} ${RASGOS.traicion.nombre} ×${fmt(m)} · ${a.m.name}`, false]
                  : [`${ESTADOS.traidor.em} Traición entre equipos · ${a.m.name}`, false];
    rec.kind = rec.kind === 'ev' ? 'ev traicion' : rec.kind;
    return rec;
  }
  // Pacto entre equipos por iniciativa de alguien con carisma
  function pactoEquipo(a, take) {
    const libres = G.ph.left.filter((q) => q !== a && !mismo(q, a) && !pactados(q.team, a.team) && !G.rivales.has(parEq(q.team, a.team)));
    if (!libres.length || lvl(a, 'desconfianza') >= ESTADOS.desconfianza.max) return null;
    const b = take(wpick(libres, (q) => .5 + eff(q).carisma / 5));
    take(a);
    return record(`{1} y {2} se reúnen en secreto: el ${nomEq(a.team)} y el ${nomEq(b.team)} sellan un pacto.`, [a, b], (T) => pactar(a.team, b.team, T));
  }
  function stepEquipo(a, take) {
    const kind = G.ph.kind;
    if (kind === 'sangre' || kind === 'arena') return null;
    const ss = socios(a.team);
    const g = ganasDeTraicion(a);
    if (ss.length && g > 0 && Math.random() < clamp(.22 * g, 0, .6)) return traicionEquipo(a, pickOne(ss), take);
    // Cuando quedan pocos equipos, hasta el más leal se lo piensa
    if (ss.length && equiposVivos().length <= 3 && !tx(a, 'loyal') && Math.random() < .04) return traicionEquipo(a, pickOne(ss), take);
    if (!ss.length && equiposVivos().length > 3 && Math.random() < .05 * (1 + tx(a, 'ally') + (eff(a).carisma - 5) * .15)) {
      const r = pactoEquipo(a, take); if (r) return r;
    }
    if (Math.random() < .2) return eventoEquipo(a, take);
    return null;
  }
  // ---------- Reacciones (reacciones.js): los rasgos y estados provocan situaciones ----------
  const REAC_P = .38;
  function reaction(a, take) {
    const ph = G.ph, opts = [];
    for (const R of REACCIONES) {
      if (!(R.fases || ['dia', 'noche', 'banquete']).includes(ph.kind)) continue;
      let m = 1;
      if (R.rasgo) { m = tm(a, R.rasgo); if (!m) continue; }
      else if (!R.objetivoEstado && ESTADOS[R.estado]) { m = lvl(a, R.estado); if (!m) continue; }
      if (R.cond && !R.cond(a, H)) continue;
      const n = R.n || 2;
      let ws = null;
      if (n > 1) {
        ws = ph.left.filter((q) => q !== a && !mismo(q, a)).map((q) => [q, R.objetivo ? R.objetivo(q, a, H) : 1]).filter((x) => x[1] > 0);
        if (ws.length < n - 1) continue;
      }
      opts.push({ R, m, ws, n });
    }
    if (!opts.length) return null;
    const o = wpick(opts, (x) => (x.R.peso || 1) * (x.R.rasgo ? x.m : 1));
    take(a);
    let b = null, c = null;
    if (o.ws) { b = wpick(o.ws, (x) => x[1])[0]; take(b); }
    if (o.n === 3) { c = wpick(o.ws.filter((x) => x[0] !== b), (x) => x[1])[0]; take(c); }
    const rec = o.R.run(a, b, H, o.m, c);
    const R = o.R;
    if (R.rasgo) { const T = RASGOS[R.rasgo]; rec.skill = [`${T.em} ${T.nombre} ×${fmt(o.m)} · ${a.m.name}`, T.tipo === 'g']; }
    else if (R.estado === 'hambre') rec.skill = [`🍗 Hambre extrema · ${a.m.name}`, false];
    else { const S = ESTADOS[R.estado], who = R.objetivoEstado ? b : a; rec.skill = [`${S.em} ${S.nombre} · ${who.m.name}`, S.bueno && !R.objetivoEstado]; }
    return rec;
  }
  // Une "…apunta…" + "…tiro certero" en una sola frase
  const join = (a, b) => `${a} ${a.endsWith('…') && b.startsWith('…') ? b.slice(1) : b}`;
  function atacar(atk, vic, o) {
    const ctx = phaseCtx(), tags = o.tags || [];
    const p = o.chance != null ? clamp(o.chance, .05, .85)
      : clamp(.28 + .07 * (power(atk, tags) + (o.bonus || 0) - defense(vic)) + (risk(vic, ['pelea', ...tags, ...ctx]) - 1) * .25, .08, .88);
    const win = puedeMorir(vic) && !mismo(atk, vic) && Math.random() < p;
    const ps = o.ps || [atk, vic];
    // Si falla, la víctima puede devolver el golpe (atacar también es arriesgado)
    const counter = !win && !o.sinHerida && puedeMorir(atk) && !mismo(atk, vic) &&
      Math.random() < clamp(.1 + .06 * (power(vic, []) - power(atk, [])) + .12 * tm(vic, 'sangre_fria'), .03, .4);
    const tpl = join(o.txt, win ? o.ok : o.ko) +
      (counter ? ` Antes de huir, {${ps.indexOf(vic) + 1}} se da la vuelta y acaba con {${ps.indexOf(atk) + 1}}.` : '');
    return record(tpl, ps, (T) => {
      if (win) { murder(atk, vic, T, o.tipo); o.okFx?.(T); return; }
      if (counter) { stat(vic, 'salud', -(8 + rnd(10))); murder(vic, atk, T, 'pelea'); return; }
      if (!o.sinHerida) { stat(vic, 'salud', -(12 + rnd(14))); addEst(vic, 'herida', 1); }
      vic.enemigos.add(atk);
      if (atk.allies.has(vic)) betray(atk, vic, T);
      o.koFx?.(T);
      if (vic.salud < 1) vic.salud = 1;
    });
  }
  function peligro(v, o) {
    const blessed = lvl(v, 'bendicion') > 0;
    const pr = clamp((o.p || .2) * risk(v, ['accidente', o.tipo, ...phaseCtx()]), .03, .7);
    const dies = puedeMorir(v) && !blessed && Math.random() < pr;
    return record(join(o.txt, dies ? o.ok : o.ko), o.ps || [v], (T) => {
      if (dies) { v._tipo = o.tipo || 'otro'; kill(v, null, ''); return; }
      if (blessed) addEst(v, 'bendicion', -1);
      stat(v, 'salud', -(6 + rnd(10)));
      o.koFx?.(T);
      if (v.salud < 1) v.salud = 1;
    }, blessed ? { saved: `${ESTADOS.bendicion.em} Bendición` } : {});
  }
  function duelo(a, b, o) {
    const aWins = Math.random() < clamp(.5 + .08 * (power(a, []) - power(b, [])), .15, .85);
    if (!puedeMorir(aWins ? b : a) || mismo(a, b)) {
      return record(join(o.txt, '…y tras una pelea eterna los dos acaban en el suelo, sin fuerzas para rematar.'), [a, b], () => {
        stat(a, 'salud', -12); stat(b, 'salud', -12); a.salud = Math.max(a.salud, 1); b.salud = Math.max(b.salud, 1);
      });
    }
    return record(join(o.txt, aWins ? o.a : o.b), [a, b], (T) => {
      if (aWins) murder(a, b, T); else murder(b, a, T);
    });
  }
  const H = {
    lvl, item, tm, eff, aggro, rnd: Math.random, pick: pickOne, power: (p) => power(p, []),
    aliados: (a, b) => a.allies.has(b), odiaA: (a, b) => a.enemigos.has(b), venga: (a, b) => a.vengar.has(b),
    odia: (a, b) => a.enemigos.add(b),
    cosas: (p) => Object.keys(p.items).filter((k) => p.items[k] > 0),
    nombre: (k) => OBJETOS[k].nombre.toLowerCase(),
    give: (p, k) => one(p, '+' + k),
    quitar: (p, k) => { if (!p.items[k]) return false; p.items[k]--; return true; },
    mover: (from, to, k) => { while (from.items[k] > 0) { from.items[k]--; one(to, '+' + k); } },
    stat, est: addEst,
    ally: (T, ps) => ally(ps.filter((q) => q && q.alive), T),
    romper: (a, b) => { a.allies.delete(b); b.allies.delete(a); },
    betray: (T, a, b) => betray(a, b, T),
    hacer: (tpl, ps, fn) => record(tpl, ps, fn),
    atacar, peligro, duelo,
  };

  function fatal(ev, take, ctxBase) {
    const ph = G.ph;
    const ctx = [...ev.tags, ...ctxBase];
    const ps = new Array(ev.n);
    // Se eligen sin sacarlos de la cola: si no hay combinación válida (p. ej. en equipos), no pasa nada
    const pool = ph.left.slice();
    const pick = (w) => {
      const c = pool.filter((q) => w(q) > 0);
      if (!c.length) return null;
      const q = wpick(c, w);
      pool.splice(pool.indexOf(q), 1);
      return q;
    };
    const muertos = [];
    // Asesinos: los más agresivos y fuertes (si son varios, mejor compañeros o aliados)
    // · víctimas: las más vulnerables (nunca de su equipo) · accidentes: los más propensos
    const kIdx = [...new Set(ev.kills.flatMap((k) => k.killers))];
    for (const i of kIdx) {
      if (ps[i]) continue;
      const first = kIdx.map((j) => ps[j]).find(Boolean);
      ps[i] = pick((q) => aggro(q) * clamp(power(q, ev.tags) / 6, .25, 3) * (first && (mismo(q, first) || first.allies.has(q)) ? 4 : 1));
      if (!ps[i]) return null;
    }
    for (const k of ev.kills) {
      if (ps[k.victim]) continue;
      const ks = k.killers.map((i) => ps[i]);
      ps[k.victim] = pick((q) => puedeMorir(q, muertos) ? vulnerability(q, ks, ctx) : 0);
      if (!ps[k.victim]) return null;
      muertos.push(ps[k.victim]);
    }
    for (const i of ev.acc) {
      if (ps[i]) continue;
      ps[i] = pick((q) => puedeMorir(q, muertos) ? risk(q, ['accidente', ...ctx]) : 0);
      if (!ps[i]) return null;
      muertos.push(ps[i]);
    }
    for (let i = 0; i < ev.n; i++) if (!ps[i]) { ps[i] = pick(() => 1); if (!ps[i]) return null; }
    // Comprobación final: todas las muertes del evento caben y nadie mata a un compañero
    const dd = [];
    for (const d of ev.deaths) { if (!puedeMorir(ps[d], dd)) return null; dd.push(ps[d]); }
    for (const k of ev.kills) if (k.killers.some((i) => mismo(ps[i], ps[k.victim]))) return null;
    G.used.add(ev.raw);
    ps.forEach(take);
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
    } else if (G.phase === 0 && G.day === G.feastDay && (G.teams ? equiposVivos().length > G.target + 1 : alive().length > G.target + 1)) {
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
    // Si todos los equipos que quedan tienen pacto entre sí, el pacto se rompe: solo puede ganar uno
    if (G.teams && G.pactos.size) {
      const vivos = equiposVivos();
      const todos = vivos.every((a) => vivos.every((b) => a === b || pactados(a, b)));
      if (todos && vivos.length <= G.target + 1) {
        const rec = record(`💔 Solo quedan ${listJoin(vivos.map((t) => 'el ' + nomEq(t)))}. El pacto se acaba: ahora cada equipo va a por la victoria.`, [], (T) => {
          for (const a of vivos) for (const b of vivos) if (a.id < b.id) romperPacto(a, b, T, null);
        });
        rec.kind = 'auto';
        G.queue.unshift(rec);
      }
    }
  }
  function pull() {
    if (G.ph.done) return null;
    vigilar();
    const rec = G.queue.length ? G.queue.shift() : stepEvent();
    if (!rec) { G.ph.done = true; if (G.phase === 2) G.dry = G.days[G.day - 1].fallen.length ? 0 : G.dry + 1; return null; }
    rec.day = G.day; rec.fase = G.ph.title;
    G.days[G.day - 1].events.push(rec);
    G.ph.recs.push(rec);
    return rec;
  }
  const dayOver = () => G.phase === 2 || terminado();
  const gameOver = () => terminado() || (G.dayLimit && G.day >= G.dayLimit) || G.day >= 60;
  const killsEq = (t) => t.miembros.reduce((a, p) => a + p.kills, 0);
  function decideWinners() {
    if (G.teams) {
      let ts = equiposVivos();
      if (G.dayLimit && ts.length > G.target) {
        const best = Math.max(...ts.map(killsEq));
        ts = [pickOne(ts.filter((t) => killsEq(t) === best))];
      }
      G.winTeams = ts;
      return ts.flatMap(vivosEq);
    }
    let winners = alive();
    if (G.dayLimit && winners.length > G.target) {
      const best = Math.max(...winners.map((p) => p.kills));
      winners = [pickOne(winners.filter((p) => p.kills === best))];
    }
    return winners;
  }
  function newGame(list, cond, equipos) {
    let target = 1, dayLimit = 0;
    if (cond === 'last2') target = 2;
    else if (cond === 'last3') target = 3;
    else if (/^d\d+$/.test(cond)) dayLimit = +cond.slice(1);
    if (target >= (equipos ? equipos.length : list.length)) target = 1;
    G = {
      players: [], target, dayLimit, cond, teams: null, pactos: new Set(), rivales: new Set(), winTeams: null,
      day: 0, phase: -1, step: 'intro', ph: null, queue: [], revealing: false,
      days: [], used: new Set(), dry: 0,
      feastDay: list.length >= 6 ? 3 + rnd(2) : 0,
      arenaLeft: shuffle(POOL.arena), weapon: pickOne(ARMAS), winners: null,
    };
    G.players = list.map(makePlayer);
    if (equipos) {
      G.teams = equipos.map((ms, i) => ({ id: i, ...colorEq(i), miembros: ms.map((m) => G.players[list.indexOf(m)]) }));
      for (const t of G.teams) for (const p of t.miembros) p.team = t;
    }
  }
  // Partida completa sin pantalla (para pruebas): HG.simulate(lista, 'last1')
  function simulate(list, cond, equipos) {
    if (!SIM) return null;
    const prev = G;
    newGame(list, cond, equipos || null);
    for (;;) {
      planPhase();
      while (pull());
      if (dayOver() && gameOver()) break;
    }
    const out = { G, winners: decideWinners(), winTeams: G.winTeams };
    G = prev;
    return out;
  }

  // =====================================================================
  //  Pantalla
  // =====================================================================
  const CONDS = ['last1', 'last2', 'last3', 'd3', 'd5', 'd7'];
  // equipos: null (cada uno por su cuenta) o { n: número de equipos, elegir: si los arma el jugador }
  function start(list, cond, equipos) {
    // Solo PNDJs reales del servidor, sin repetir, y una condición válida
    if (!Array.isArray(list) || list.length < 2 || new Set(list).size !== list.length || !list.every(esMiembro) || !CONDS.includes(cond)) {
      reportar('partida con tributos falsos');
      return;
    }
    const n = equipos && Number.isInteger(equipos.n) && equipos.n >= 2 && equipos.n <= list.length ? equipos.n : 0;
    if (!n) return begin(list, cond, null);
    if (equipos.elegir) return armar(list.slice(), cond, n);
    const asig = repartirIdx(list.length, n);
    begin(list, cond, [...Array(n)].map((_, t) => list.filter((_, i) => asig[i] === t)));
  }
  function begin(list, cond, equipos) {
    stop();
    newGame(list, cond, equipos);
    renderIntro();
    show('hg');
    scrollToBox('hg');
  }

  // ---------- Elegir los equipos a mano ----------
  let armado = null; // { list, cond, n, asig: equipo de cada PNDJ, sel: PNDJ seleccionado }
  function repartirIdx(len, n) {
    const a = new Array(len);
    shuffle([...Array(len).keys()]).forEach((k, i) => { a[k] = i % n; });
    return a;
  }
  function armar(list, cond, n) {
    armado = { list, cond, n, asig: repartirIdx(list.length, n), sel: -1 };
    renderArmado();
    show('hgTeams');
    scrollToBox('hgTeams');
  }
  function renderArmado() {
    const A = armado, box = $('hgTeamList');
    box.textContent = '';
    let vacios = 0;
    for (let t = 0; t < A.n; t++) {
      const c = colorEq(t);
      const ids = A.list.map((_, i) => i).filter((i) => A.asig[i] === t);
      if (!ids.length) vacios++;
      const card = document.createElement('div'); card.className = 'hg-tm' + (A.sel >= 0 && A.asig[A.sel] !== t ? ' dest' : '');
      card.style.borderColor = c.color;
      card.onclick = (e) => { if (e.target === card || e.target.classList.contains('hg-tm-l') || e.target.classList.contains('hg-tm-e')) mover(t); };
      const head = document.createElement('button'); head.type = 'button'; head.className = 'hg-tm-h'; head.style.background = c.color;
      head.textContent = `${c.em} ${c.nombre} · ${ids.length}`;
      head.onclick = () => mover(t);
      const ul = document.createElement('div'); ul.className = 'hg-tm-l';
      for (const i of ids) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'hg-tm-p' + (A.sel === i ? ' on' : '');
        const nm = document.createElement('span'); nm.textContent = A.list[i].name;
        b.append(photo(A.list[i]), nm);
        b.onclick = () => tocar(i);
        ul.append(b);
      }
      if (!ids.length) { const e = document.createElement('p'); e.className = 'hg-tm-e'; e.textContent = 'Vacío'; ul.append(e); }
      card.append(head, ul);
      box.append(card);
    }
    $('hgTeamsGo').disabled = vacios > 0;
    $('hgTeamsMsg').textContent = vacios ? `Hay ${vacios === 1 ? 'un equipo vacío' : `${vacios} equipos vacíos`}: mueve a alguien antes de empezar.`
      : A.sel >= 0 ? `Toca el equipo al que quieres mover a ${A.list[A.sel].name}, o a otro PNDJ para intercambiarlos.`
      : 'Toca a un PNDJ y luego el equipo al que quieres moverlo (o a otro PNDJ para intercambiarlos).';
  }
  function tocar(i) {
    const A = armado;
    if (A.sel === i) A.sel = -1;
    else if (A.sel >= 0 && A.asig[A.sel] !== A.asig[i]) { [A.asig[A.sel], A.asig[i]] = [A.asig[i], A.asig[A.sel]]; A.sel = -1; }
    else A.sel = i;
    renderArmado();
  }
  function mover(t) {
    const A = armado;
    if (!A || A.sel < 0) return;
    A.asig[A.sel] = t; A.sel = -1;
    renderArmado();
  }
  function mezclar() {
    if (!armado) return;
    armado.asig = repartirIdx(armado.list.length, armado.n); armado.sel = -1;
    renderArmado();
  }
  function empezarArmado() {
    const A = armado;
    if (!A) return;
    const eq = [...Array(A.n)].map((_, t) => A.list.filter((_, i) => A.asig[i] === t));
    if (eq.some((e) => !e.length)) return renderArmado();
    armado = null;
    begin(A.list, A.cond, eq);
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
    if (p.team && !dead) f.style.borderColor = p.team.color;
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
  function cardRec(rec, live, yo) {
    const card = document.createElement('div');
    card.className = 'hg-ev' + (rec.dead.length ? ' fatal' : '') + (rec.kind !== 'ev' ? ' ' + rec.kind : '');
    if (!live) card.style.animation = 'none';
    const faces = document.createElement('div'); faces.className = 'hg-faces';
    for (const p of rec.ps) faces.append(face(p, rec.dead.includes(p)));
    const body = document.createElement('div'); body.className = 'hg-body';
    if (rec.skill) {
      const k = document.createElement('p'); k.className = 'hg-skill ' + (rec.skill[1] ? 'g' : 'b');
      k.textContent = rec.skill[0];
      body.append(k);
    }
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
      if (yo && p !== yo) continue;
      const row = document.createElement('div'); row.className = 'hg-fx';
      const f = face(p, false); f.classList.add('xs');
      row.append(f, ...c.map(chipEl));
      body.append(row);
    }
    if (yo) for (const f of faces.children) if (+f.dataset.pid === yo.i) f.classList.add('me');
    card.append(faces, body);
    return card;
  }
  function renderRec(rec, live) {
    const card = cardRec(rec, live);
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
    const parts = p.tramposo ? ['🚨'] : [];
    if (p.team) parts.push(p.team.em);
    for (const [id, l] of Object.entries(p.est)) parts.push(ESTADOS[id].em + (l > 1 ? (l >= ESTADOS[id].max ? '🔥' : '²') : ''));
    for (const [id, c] of Object.entries(p.items)) if (c) parts.push(OBJETOS[id].em + (c > 1 ? '×' + c : ''));
    if (p.allies.size) parts.push(G.teams ? '🤝' + socios(p.team).map((t) => t.em).join('') : '🤝');
    s.textContent = parts.join(' ');
    return s;
  }
  function statusCard(p) {
    const d = document.createElement('div'); d.className = 'hg-st'; d.dataset.pid = p.i; d.tabIndex = 0;
    if (p.team) d.style.borderLeft = `4px solid ${p.team.color}`;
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
    $('hgCount').textContent = `Quedan ${alive().length} de ${G.players.length}` + (G.teams ? ` · ${equiposVivos().length} equipo${equiposVivos().length === 1 ? '' : 's'}` : '');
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
    setScreen(G.teams ? 'Los equipos' : 'Los tributos',
      `${G.players.length} PNDJs entran en la arena${G.teams ? ` en ${G.teams.length} equipos` : ''}. ${condText()} ¡Que la suerte esté siempre de vuestra parte!`,
      '¡Que empiecen los Juegos! »');
    const hint = document.createElement('p'); hint.className = 'hg-hint';
    hint.textContent = 'Cada tributo lleva sus 2 rasgos buenos y 2 malos con una intensidad al azar (×0,5 a ×2). Pasa el ratón por encima (o tócalo) para ver su ficha.' +
      (G.teams ? ' Los compañeros de equipo no se atacan entre sí, y los equipos pueden pactar… o traicionarse.' : '');
    if (G.teams) {
      $('hgEvents').append(hint);
      for (const t of G.teams) {
        const h = h4(`${nomEq(t)}`); h.className = 'hg-team-h'; h.style.color = t.color;
        $('hgEvents').append(h, introBox(t.miembros));
      }
      return;
    }
    $('hgEvents').append(hint, introBox(G.players));
  }
  function introBox(list) {
    const box = document.createElement('div'); box.className = 'hg-intro';
    for (const p of list) {
      const d = document.createElement('div'); d.className = 'mini'; d.dataset.pid = p.i; d.tabIndex = 0;
      const s = document.createElement('span'); s.textContent = p.m.name;
      const t = document.createElement('span'); t.className = 'hg-traits';
      if (p.tramposo) { const e = document.createElement('i'); e.className = 'b'; e.textContent = '🚨😈'; t.append(e); }
      else for (const r of p.rasgos) {
        const e = document.createElement('i'); e.className = RASGOS[r.id].tipo; e.textContent = RASGOS[r.id].em; t.append(e);
      }
      d.append(photo(p.m), s, t); box.append(d);
      if (p.team) d.style.boxShadow = `0 0 0 2px ${p.team.color}`;
    }
    return box;
  }
  function condText() {
    if (G.teams) {
      if (G.dayLimit) return `Al final del día ${G.dayLimit} gana el equipo con más eliminaciones.`;
      if (G.target > 1) return `Ganan los ${G.target} últimos equipos en pie.`;
      return 'Solo puede quedar un equipo.';
    }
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
    if (p.tramposo) {
      const c = document.createElement('span'); c.className = 'tt-tr b';
      c.textContent = `🚨 Tramposo: tiene los ${p.rasgos.length} rasgos malos`;
      tr.append(c);
    } else for (const t of p.rasgos) {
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
    if (p.team) {
      const a = document.createElement('p'); a.className = 'tt-note tt-team'; a.style.color = p.team.color;
      const mates = p.team.miembros.filter((q) => q !== p);
      a.textContent = `${nomEq(p.team)}` + (mates.length ? ` · con ${mates.map((q) => q.m.name + (q.alive ? '' : ' ✖')).join(', ')}` : '');
      w.append(a);
      const ss = G.step === 'end' ? [] : socios(p.team);
      if (ss.length) { const b = document.createElement('p'); b.className = 'tt-note'; b.textContent = `🤝 Pacto con: ${ss.map(nomEq).join(', ')}`; w.append(b); }
    } else if (p.allies.size) {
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
    if (p && G && G.step === 'end' && el.closest('#hgEnd')) {
      verTributo(p);
      $('hgReview').scrollIntoView({ block: 'start', behavior: REDUCE ? 'auto' : 'smooth' });
      return;
    }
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
    if (G.winTeams) {
      const ts = G.winTeams;
      $('hgEndTitle').textContent = ts.length > 1
        ? `¡${listJoin(ts.map((t) => 'el ' + nomEq(t)))} ganan los Juegos del Hambre!`
        : `¡El ${nomEq(ts[0])} gana los Juegos del Hambre!`;
    } else $('hgEndTitle').textContent = winners.length > 1
      ? `¡${names.slice(0, -1).join(', ')} y ${names[names.length - 1]} ganan los Juegos del Hambre!`
      : `¡${names[0]} gana los Juegos del Hambre!`;
    const box = $('hgWinners'); box.textContent = '';
    box.classList.toggle('many', winners.length > 1);
    for (const p of winners) {
      const w = document.createElement('div'); w.className = 'hg-win';
      w.innerHTML = '<div class="aura"></div><div class="rays"></div><span class="crown" aria-hidden="true">👑</span>';
      const pol = document.createElement('span'); pol.className = 'polaroid'; pol.dataset.pid = p.i; pol.tabIndex = 0;
      if (p.team) pol.style.boxShadow = `0 0 0 3px ${p.team.color}, 0 0 30px var(--gold)`;
      const cap = document.createElement('span'); cap.className = 'cap'; cap.textContent = p.m.name;
      pol.append(photo(p.m), cap);
      const wp = document.createElement('span'); wp.className = 'weapon'; wp.textContent = G.weapon[0]; wp.title = G.weapon[1];
      w.append(pol, wp);
      box.append(w);
    }
    const days = G.day;
    $('hgStats').textContent = (GUARDIA.trampa ? '🚨 PARTIDA CON TRAMPA: no cuenta · ' : '') + `${days} día${days > 1 ? 's' : ''} en la arena · ` +
      (G.winTeams ? G.winTeams.map((t) => `${t.em} ${killsEq(t)} eliminaci${killsEq(t) === 1 ? 'ón' : 'ones'} del equipo · `).join('') : '') +
      `arma de la victoria: ${G.weapon[0]} ${G.weapon[1]} · ` +
      `rasgos: ${winners.flatMap((p) => p.tramposo ? ['🚨😈'] : p.rasgos.map((t) => RASGOS[t.id].em)).join(' ')}`;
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
    renderReview();
    show('hgEnd');
    scrollToBox('hgEnd');
  }

  // ---------- Repaso de la partida: días y la historia de cada tributo ----------
  let rvSel = null; // número de día (1…) o tributo
  function renderReview() {
    rvSel = null;
    const days = $('hgDays'); days.textContent = '';
    G.days.forEach((d, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'hg-day'; b.dataset.d = i + 1;
      b.textContent = `Día ${i + 1}` + (d.fallen.length ? ` · ${d.fallen.length}✖` : '');
      b.title = d.special || '';
      b.onclick = () => verDia(i + 1);
      days.append(b);
    });
    const who = $('hgWho'); who.textContent = '';
    const o0 = document.createElement('option'); o0.value = ''; o0.textContent = '👤 Historia de un tributo…'; who.append(o0);
    const orden = G.players.slice().sort((a, b) => (b.alive - a.alive) || (b.diedDay - a.diedDay) || a.m.name.localeCompare(b.m.name, 'es'));
    for (const p of orden) {
      const o = document.createElement('option'); o.value = p.i;
      o.textContent = `${p.team ? p.team.em + ' ' : ''}${p.m.name}${p.alive ? (G.winners.includes(p) ? ' 👑' : '') : ` (cayó el día ${p.diedDay})`}`;
      who.append(o);
    }
    who.value = '';
    const rv = $('hgRv'); rv.textContent = '';
    const h = document.createElement('p'); h.className = 'hg-hint';
    h.textContent = 'Elige un día para volver a verlo, o un tributo (también tocando su foto) para ver todo lo que le pasó.';
    rv.append(h);
    marcarRv();
  }
  function marcarRv() {
    for (const b of document.querySelectorAll('#hgDays .hg-day')) b.classList.toggle('on', +b.dataset.d === rvSel);
    $('hgWho').value = rvSel && typeof rvSel === 'object' ? String(rvSel.i) : '';
  }
  function grupos(recs) {
    const out = [];
    for (const r of recs) {
      const key = `${r.day}|${r.fase}`;
      if (!out.length || out[out.length - 1].key !== key) out.push({ key, fase: r.fase, recs: [] });
      out[out.length - 1].recs.push(r);
    }
    return out;
  }
  function verDia(n) {
    if (!G || !G.days[n - 1]) return;
    rvSel = n; marcarRv(); hideTip();
    const d = G.days[n - 1], rv = $('hgRv'); rv.textContent = '';
    for (const g of grupos(d.events)) {
      rv.append(h4(g.fase));
      for (const r of g.recs) rv.append(cardRec(r, false));
    }
    if (!d.events.length) { const p = document.createElement('p'); p.className = 'hg-none'; p.textContent = 'No pasó nada destacable.'; rv.append(p); }
    rv.append(h4(d.fallen.length ? `Cañonazos del día ${n}` : `Día ${n}: ningún cañonazo`));
    if (d.fallen.length) { const f = document.createElement('div'); f.className = 'hg-fallen'; d.fallen.forEach((p) => f.append(fallenMini(p))); rv.append(f); }
    const nav = document.createElement('div'); nav.className = 'hg-rv-nav';
    if (n > 1) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn grey'; b.textContent = `« Día ${n - 1}`; b.onclick = () => { verDia(n - 1); $('hgReview').scrollIntoView({ block: 'start', behavior: REDUCE ? 'auto' : 'smooth' }); }; nav.append(b); }
    if (n < G.days.length) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = `Día ${n + 1} »`; b.onclick = () => { verDia(n + 1); $('hgReview').scrollIntoView({ block: 'start', behavior: REDUCE ? 'auto' : 'smooth' }); }; nav.append(b); }
    rv.append(nav);
  }
  function verTributo(p) {
    if (!G || !p) return;
    rvSel = p; marcarRv(); hideTip();
    const rv = $('hgRv'); rv.textContent = '';
    const head = document.createElement('div'); head.className = 'hg-rv-head';
    head.append(tipContent(p));
    rv.append(head);
    const suyos = G.days.flatMap((d) => d.events).filter((r) => r.ps.includes(p) || r.dead.includes(p) || r.fx.some((x) => x.p === p));
    if (!suyos.length) { const n = document.createElement('p'); n.className = 'hg-none'; n.textContent = 'No le pasó nada destacable.'; rv.append(n); }
    for (const g of grupos(suyos)) {
      rv.append(h4(g.fase));
      for (const r of g.recs) rv.append(cardRec(r, false, p));
    }
    const fin = document.createElement('p'); fin.className = 'hg-rv-end';
    fin.textContent = p.alive ? (G.winners.includes(p) ? '👑 Sobrevivió y ganó los Juegos.' : '🏁 Sobrevivió hasta el final.')
      : `✖ Cayó el día ${p.diedDay} · ${cause(p)}.`;
    rv.append(fin);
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

  // ---------- Vídeo: una escena animada por cada muerte ----------
  const RAZON = {
    caida: 'Cayó al vacío', agua: 'Se ahogó', fuego: 'Murió entre las llamas', veneno: 'Envenenado',
    bestia: 'Devorado por las bestias', avispas: 'Picado por las rastrevíspulas', gas: 'Asfixiado por la niebla',
    frio: 'Murió congelado', explosion: 'Voló por los aires', trampa: 'Cayó en una trampa', hambre: 'Murió de hambre',
    herida: 'Sus heridas no sanaron', acido: 'Bajo la lluvia ácida', otro: 'Un accidente fatal',
  };
  const razon = (p) => p.by ? `Eliminado por ${p.by.map((k) => k.m.name).join(' y ')}` : RAZON[p.muerte?.tipo] || cause(p);
  const lerp = (a, b, k) => a + (b - a) * k;
  const cl01 = (v) => Math.min(Math.max(v, 0), 1);
  function fillBg(ctx, W, top, bottom) {
    const g = ctx.createLinearGradient(0, 0, 0, W);
    g.addColorStop(0, top); g.addColorStop(1, bottom);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, W);
  }
  function emo(ctx, ch, x, y, size, rot = 0, alpha = 1) {
    ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x, y); ctx.rotate(rot);
    ctx.font = `${size}px ${EMOJI}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(ch, 0, 0); ctx.restore();
  }
  function spun(ctx, img, x, y, r, rot, o = {}) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); avatar(ctx, img, 0, 0, r, o); ctx.restore();
  }
  function tint(ctx, x, y, r, color) {
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill(); ctx.restore();
  }
  function flame(ctx, x, base, w, h) {
    const g = ctx.createLinearGradient(0, base, 0, base - h);
    g.addColorStop(0, 'rgba(255,40,0,.95)'); g.addColorStop(.45, 'rgba(255,140,0,.85)'); g.addColorStop(1, 'rgba(255,235,120,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(x - w / 2, base);
    ctx.quadraticCurveTo(x - w / 2, base - h * .55, x, base - h);
    ctx.quadraticCurveTo(x + w / 2, base - h * .55, x + w / 2, base);
    ctx.closePath(); ctx.fill();
  }
  function ecg(ctx, W, U, y, k, t) {
    ctx.save(); ctx.lineWidth = 6 * U; ctx.lineJoin = 'round';
    ctx.strokeStyle = k > .85 ? '#ff3b4f' : '#5dff8a'; ctx.shadowColor = ctx.strokeStyle; ctx.shadowBlur = 14 * U;
    ctx.beginPath();
    const amp = k > .85 ? 0 : (1 - k) * 90 * U, period = W * (.28 + .3 * k);
    for (let x = 0; x <= W; x += 4) {
      const ph = ((x + t * 260 * U) % period) / period;
      const v = ph > .45 && ph < .5 ? -amp : ph >= .5 && ph < .55 ? amp * .6 : 0;
      if (x === 0) ctx.moveTo(x, y + v); else ctx.lineTo(x, y + v);
    }
    ctx.stroke(); ctx.restore();
  }

  // Cada animación dibuja de k = 0 (empieza) a k = 1 (el momento del golpe final)
  const ANIM = {
    caida(c) {
      const { ctx, W, U, k, t, v } = c;
      fillBg(ctx, W, '#7fb0e6', '#f2c38c');
      const f = cl01((k - .2) / .8), scroll = W * 2.4 * f * f;
      ctx.fillStyle = '#4a3326';
      ctx.beginPath(); ctx.moveTo(0, .36 * W - scroll); ctx.lineTo(.36 * W, .36 * W - scroll); ctx.lineTo(.42 * W, W * 4); ctx.lineTo(0, W * 4); ctx.fill();
      ctx.fillStyle = '#4f8a3a'; ctx.fillRect(0, .36 * W - scroll - 14 * U, .36 * W, 16 * U);
      ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 5 * U;
      for (let i = 0; i < 14; i++) {
        const y = .45 * W + i * .25 * W - scroll;
        ctx.beginPath(); ctx.moveTo(.04 * W, y); ctx.lineTo(.3 * W, y + .05 * W); ctx.stroke();
      }
      if (f > .05) {
        ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 4 * U;
        for (const p of c.parts.slice(0, 18)) {
          const y = ((p.y * W - t * 2600 * U * f) % W + W) % W;
          ctx.beginPath(); ctx.moveTo(.45 * W + p.x * .5 * W, y); ctx.lineTo(.45 * W + p.x * .5 * W, y + 90 * U); ctx.stroke();
        }
        ctx.restore();
      }
      const gy = lerp(1.7 * W, .9 * W, ease(cl01((f - .35) / .65)));
      ctx.fillStyle = '#3b3330'; ctx.fillRect(0, gy, W, W);
      ctx.fillStyle = '#5a504a';
      for (let i = 0; i < 9; i++) { ctx.beginPath(); ctx.ellipse(i * W / 8, gy, 70 * U, 34 * U, 0, 0, Math.PI * 2); ctx.fill(); }
      const r = .13 * W;
      const x = f ? lerp(.29 * W, .58 * W, ease(cl01(f * 1.8))) : .29 * W;
      const y = f ? lerp(.36 * W - r - 14 * U, .72 * W, ease(f)) : .36 * W - r - 14 * U;
      spun(ctx, v, x, y, r, f ? f * 7 : Math.sin(t * 14) * .12, { ring: 6 * U });
    },
    agua(c) {
      const { ctx, W, U, k, t, v } = c;
      fillBg(ctx, W, '#1c3f66', '#2f6f9a');
      const surf = .42 * W, r = .13 * W, s = cl01((k - .28) / .72);
      const x = .5 * W + Math.sin(t * 3) * 24 * U, y = lerp(surf - r * .4 + Math.sin(t * 9) * 12 * U, .86 * W, ease(s));
      spun(ctx, v, x, y, r, Math.sin(t * 5) * .2, { ring: 6 * U });
      ctx.save(); ctx.fillStyle = 'rgba(16,86,148,.74)';
      ctx.beginPath(); ctx.moveTo(0, W);
      for (let px = 0; px <= W; px += 10) ctx.lineTo(px, surf + Math.sin(px / W * 14 + t * 4) * 12 * U);
      ctx.lineTo(W, W); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = .12; ctx.fillStyle = '#fff';
      for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo((.15 + i * .22) * W, surf); ctx.lineTo((.25 + i * .22) * W, surf); ctx.lineTo((.1 + i * .22) * W, W); ctx.lineTo(i * .22 * W, W); ctx.fill(); }
      ctx.restore();
      ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 3 * U;
      for (const p of c.parts.slice(0, 16)) {
        if (s <= 0) break;
        const by = y - ((t * 220 * U * (1 + p.s) + p.y * 300 * U) % Math.max(1, y - surf));
        ctx.beginPath(); ctx.arc(x + (p.x - .5) * 140 * U, by, (4 + p.s * 9) * U, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    },
    fuego(c) {
      const { ctx, W, U, k, t, v } = c;
      fillBg(ctx, W, '#120300', '#3a0a00');
      const r = .15 * W, x = .5 * W + Math.sin(t * 30) * 3 * U * k, y = .45 * W;
      for (let i = 0; i < 24; i += 2) flame(ctx, (i + .5) / 24 * W, W, W / 10, W * (.12 + .72 * k) * (.65 + .35 * Math.sin(t * 9 + i * 1.7)));
      avatar(ctx, v, x, y, r, { ring: 6 * U });
      tint(ctx, x, y, r, `rgba(255,70,0,${.45 * k})`);
      for (let i = 1; i < 24; i += 2) flame(ctx, (i + .5) / 24 * W, W, W / 9, W * (.1 + .62 * k) * (.65 + .35 * Math.sin(t * 8 + i)));
      ctx.save(); ctx.fillStyle = '#ffb347';
      for (const p of c.parts) {
        const ey = W - ((t * 300 * U * (.5 + p.s) + p.y * W) % W);
        ctx.globalAlpha = .4 + .6 * Math.abs(Math.sin(t * 6 + p.p));
        ctx.fillRect(p.x * W + Math.sin(t * 2 + p.p) * 20 * U, ey, 5 * U, 5 * U);
      }
      ctx.restore();
    },
    pelea(c) {
      const { ctx, W, U, k, t, v, kimg } = c;
      fillBg(ctx, W, '#28452a', '#0f1f10');
      ctx.fillStyle = '#183018';
      for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.moveTo(i * .17 * W, .62 * W); ctx.lineTo(i * .17 * W + .09 * W, .18 * W + (i % 2) * .08 * W); ctx.lineTo(i * .17 * W + .18 * W, .62 * W); ctx.fill(); }
      ctx.fillStyle = '#3d2d1c'; ctx.fillRect(0, .7 * W, W, .3 * W);
      const r = .13 * W, hit = cl01((k - .78) / .22);
      const vx = .7 * W + hit * .08 * W, vy = .56 * W;
      spun(ctx, v, vx, vy, r, hit * .6, { ring: 6 * U });
      const kx = lerp(-.2 * W, .4 * W, ease(cl01(k / .62))), ky = .56 * W;
      if (k < .62) { ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 6 * U; for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(kx - r - 30 * U - i * 25 * U, ky - 60 * U + i * 40 * U); ctx.lineTo(kx - r - 130 * U - i * 25 * U, ky - 60 * U + i * 40 * U); ctx.stroke(); } ctx.restore(); }
      for (let i = 1; i < (c.p.by?.length || 0); i++) if (c.k2[i]) avatar(ctx, c.k2[i], kx - i * .16 * W, ky + .08 * W, r * .7, { ring: 4 * U, ringColor: '#ffb3c0' });
      if (kimg) avatar(ctx, kimg, kx, ky, r * .95, { ring: 6 * U, ringColor: '#ff5f7a' });
      const sw = cl01((k - .48) / .34);
      if (sw > 0) emo(ctx, c.weapon, vx - .14 * W, vy - .1 * W, 150 * U, lerp(-1.4, 1, ease(sw)));
      if (hit > 0) {
        ctx.save(); ctx.strokeStyle = '#fff6a8'; ctx.lineWidth = 8 * U; ctx.globalAlpha = 1 - hit * .5;
        for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; ctx.beginPath(); ctx.moveTo(vx - .05 * W + Math.cos(a) * 60 * U, vy + Math.sin(a) * 60 * U); ctx.lineTo(vx - .05 * W + Math.cos(a) * (110 + 120 * hit) * U, vy + Math.sin(a) * (110 + 120 * hit) * U); ctx.stroke(); }
        ctx.restore();
      }
    },
    distancia(c) {
      const { ctx, W, U, k, v, kimg } = c;
      fillBg(ctx, W, '#29435a', '#9cb6c9');
      ctx.fillStyle = '#3d5a32'; ctx.fillRect(0, .68 * W, W, .32 * W);
      const kx = .15 * W, ky = .58 * W, vx = .8 * W, vy = .58 * W, r = .13 * W;
      if (kimg) avatar(ctx, kimg, kx, ky, .09 * W, { ring: 5 * U, ringColor: '#ff5f7a' });
      emo(ctx, '🏹', kx + .1 * W, ky, 110 * U, -.3);
      const a = cl01((k - .2) / .8), hit = k >= .98;
      spun(ctx, v, vx + (hit ? 20 * U : 0), vy, r, hit ? .3 : 0, { ring: 6 * U });
      if (a > 0) {
        const x = lerp(kx + .14 * W, vx - r, a), y = ky - Math.sin(a * Math.PI) * .1 * W;
        const ang = Math.atan2(-Math.cos(a * Math.PI) * Math.PI * .1 * W, vx - r - kx - .14 * W);
        ctx.save(); ctx.setLineDash([12 * U, 14 * U]); ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = 3 * U;
        ctx.beginPath(); ctx.moveTo(kx + .14 * W, ky); ctx.quadraticCurveTo(lerp(kx + .14 * W, x, .5), y - .05 * W * (1 - a), x, y); ctx.stroke(); ctx.restore();
        ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
        ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 7 * U; ctx.beginPath(); ctx.moveTo(-130 * U, 0); ctx.lineTo(0, 0); ctx.stroke();
        ctx.fillStyle = '#ddd'; ctx.beginPath(); ctx.moveTo(18 * U, 0); ctx.lineTo(-10 * U, -12 * U); ctx.lineTo(-10 * U, 12 * U); ctx.fill();
        ctx.fillStyle = '#e8404f'; ctx.beginPath(); ctx.moveTo(-130 * U, 0); ctx.lineTo(-150 * U, -16 * U); ctx.lineTo(-110 * U, 0); ctx.lineTo(-150 * U, 16 * U); ctx.fill();
        ctx.restore();
      }
    },
    veneno(c) {
      const { ctx, W, U, k, t, v } = c;
      fillBg(ctx, W, '#1a0f24', '#2b1440');
      const r = .16 * W, x = .5 * W + Math.sin(t * 7) * 10 * U * k, y = .5 * W;
      avatar(ctx, v, x, y, r, { ring: 6 * U, ringColor: '#9dff7a' });
      tint(ctx, x, y, r, `rgba(80,210,60,${.6 * k})`);
      ctx.save(); ctx.fillStyle = 'rgba(130,255,90,.7)';
      for (const p of c.parts.slice(0, 30)) { const by = W - ((t * 200 * U * (.6 + p.s) + p.y * W) % W); ctx.beginPath(); ctx.arc(p.x * W, by, (4 + p.s * 10) * U, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
      if (k > .45) emo(ctx, '☠️', x, y - r - lerp(20, 120, cl01((k - .45) / .55)) * U, 120 * U, 0, cl01((k - .45) / .3));
      if (k < .4) emo(ctx, '🫐', x + .2 * W, lerp(.1 * W, y, k / .4), 80 * U);
    },
    bestia(c) {
      const { ctx, W, U, k, t, v } = c;
      fillBg(ctx, W, '#060d1a', '#16263d');
      ctx.fillStyle = '#f4f1d0'; ctx.beginPath(); ctx.arc(.8 * W, .18 * W, .07 * W, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#030811';
      for (let i = 0; i < 8; i++) { ctx.beginPath(); ctx.moveTo(i * .14 * W - .04 * W, W); ctx.lineTo(i * .14 * W + .04 * W, .35 * W + (i % 3) * .06 * W); ctx.lineTo(i * .14 * W + .12 * W, W); ctx.fill(); }
      const r = .14 * W, sh = Math.sin(t * 40) * 6 * U * k;
      avatar(ctx, v, .5 * W + sh, .55 * W, r, { ring: 6 * U });
      const e = ease(k);
      [[-1, .45], [-1, .72], [1, .5], [1, .74]].forEach(([side, yy], i) => {
        const x = side < 0 ? lerp(-.15 * W, .27 * W + i * .02 * W, e) : lerp(1.15 * W, .73 * W - i * .02 * W, e);
        emo(ctx, c.beast, x, yy * W + Math.sin(t * 10 + i) * 8 * U, 170 * U, side * -.15);
      });
    },
    avispas(c) {
      const { ctx, W, U, k, t, v } = c;
      fillBg(ctx, W, '#2d4a1e', '#5e7d2b');
      const x = .5 * W + Math.sin(t * 25) * 5 * U * k, y = .52 * W, r = .15 * W;
      avatar(ctx, v, x, y, r, { ring: 6 * U });
      tint(ctx, x, y, r, `rgba(255,60,60,${.35 * k})`);
      const n = 5 + Math.floor(40 * k);
      for (let i = 0; i < n; i++) {
        const p = c.parts[i % c.parts.length], a = p.p + t * (2 + p.s * 3) * (i % 2 ? 1 : -1);
        const rr = W * (.45 - .26 * k) * (.55 + .45 * p.s);
        emo(ctx, '🐝', x + Math.cos(a) * rr, y + Math.sin(a) * rr * .8, 54 * U, a);
      }
    },
    gas(c) {
      const { ctx, W, U, k, t, v } = c;
      fillBg(ctx, W, '#1e2a1a', '#33402a');
      const x = .5 * W + Math.sin(t * 22) * 6 * U * k, y = .5 * W, r = .15 * W;
      avatar(ctx, v, x, y, r, { ring: 6 * U });
      tint(ctx, x, y, r, `rgba(150,200,80,${.4 * k})`);
      for (const p of c.parts.slice(0, 16)) {
        const a = p.p, d = lerp(.75, .2 + p.s * .25, ease(k)) * W;
        const cx = .5 * W + Math.cos(a) * d, cy = .5 * W + Math.sin(a) * d, cr = W * (.12 + .2 * k);
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, cr);
        g.addColorStop(0, 'rgba(130,200,70,.55)'); g.addColorStop(1, 'rgba(130,200,70,0)');
        ctx.fillStyle = g; ctx.fillRect(cx - cr, cy - cr, cr * 2, cr * 2);
      }
    },
    frio(c) {
      const { ctx, W, U, k, t, v } = c;
      fillBg(ctx, W, '#9cc7e6', '#e8f4fb');
      const x = .5 * W + Math.sin(t * 45) * 4 * U * k, y = .52 * W, r = .15 * W;
      avatar(ctx, v, x, y, r, { ring: 6 * U, ringColor: '#dff3ff' });
      tint(ctx, x, y, r, `rgba(215,238,255,${.7 * k})`);
      ctx.save(); ctx.fillStyle = '#fff';
      for (const p of c.parts) { const sy = (p.y * W + t * 180 * U * (.5 + p.s)) % W; ctx.beginPath(); ctx.arc((p.x * W + t * 90 * U) % W, sy, (3 + p.s * 6) * U, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
      for (let i = 0; i < Math.floor(8 * k); i++) { const a = i / 8 * Math.PI * 2; emo(ctx, '❄️', x + Math.cos(a) * (r + 50 * U), y + Math.sin(a) * (r + 50 * U), 60 * U, t + i); }
    },
    explosion(c) {
      const { ctx, W, U, k, t, v } = c;
      fillBg(ctx, W, '#e0b878', '#f3dcaa');
      ctx.fillStyle = '#a07c4a'; ctx.fillRect(0, .72 * W, W, .28 * W);
      const mx = .56 * W, my = .74 * W;
      ctx.fillStyle = '#333'; ctx.beginPath(); ctx.ellipse(mx, my, 50 * U, 16 * U, 0, 0, Math.PI * 2); ctx.fill();
      if (Math.sin(t * 14) > 0) { ctx.fillStyle = '#ff2a2a'; ctx.beginPath(); ctx.arc(mx, my - 12 * U, 8 * U, 0, Math.PI * 2); ctx.fill(); }
      const r = .12 * W, e = cl01((k - .74) / .26);
      const x = lerp(.08 * W, mx, ease(cl01(k / .74))), y = .6 * W - Math.abs(Math.sin(t * 10)) * 14 * U * (1 - e) - e * .25 * W;
      spun(ctx, v, x, y, r, e * 3, { ring: 6 * U });
      if (e > 0) {
        for (const [col, f] of [['rgba(255,80,0,.85)', 1], ['rgba(255,190,0,.9)', .7], ['rgba(255,255,220,.95)', .4]]) {
          ctx.fillStyle = col; ctx.beginPath(); ctx.arc(mx, my, W * .62 * e * f, 0, Math.PI * 2); ctx.fill();
        }
        emo(ctx, '💥', mx, my - .1 * W, 260 * U * e, 0, 1 - e * .3);
      }
    },
    trampa(c) {
      const { ctx, W, U, k, t, v } = c;
      fillBg(ctx, W, '#3c5f34', '#1d321a');
      const gl = .7 * W, px = .56 * W;
      ctx.fillStyle = '#4a3420'; ctx.fillRect(0, gl, W, W - gl);
      const open = k > .55;
      const r = .12 * W, d = cl01((k - .55) / .45);
      const x = lerp(.08 * W, px, ease(cl01(k / .55)));
      const y = open ? gl - r + d * .38 * W : gl - r - Math.abs(Math.sin(t * 10)) * 14 * U;
      ctx.fillStyle = open ? '#0d0805' : '#7a5a2a';
      ctx.beginPath(); ctx.ellipse(px, gl, .16 * W, .04 * W, 0, 0, Math.PI * 2); ctx.fill();
      ctx.save();
      if (open) { ctx.beginPath(); ctx.rect(0, 0, W, gl); ctx.ellipse(px, gl, .16 * W, .04 * W, 0, 0, Math.PI * 2); ctx.rect(px - .16 * W, gl, .32 * W, W); ctx.clip(); }
      spun(ctx, v, x, y, r, open ? d * 2 : 0, { ring: 6 * U });
      ctx.restore();
      if (open) {
        ctx.fillStyle = '#ccc';
        for (let i = 0; i < 6; i++) { const sx = px - .12 * W + i * .048 * W; ctx.beginPath(); ctx.moveTo(sx, gl + .03 * W); ctx.lineTo(sx + .02 * W, gl - .03 * W * d); ctx.lineTo(sx + .04 * W, gl + .03 * W); ctx.fill(); }
      }
    },
    acido(c) {
      const { ctx, W, U, k, t, v } = c;
      fillBg(ctx, W, '#2a3310', '#6b7a1e');
      const x = .5 * W, y = .52 * W, r = .15 * W;
      avatar(ctx, v, x, y, r, { ring: 6 * U });
      tint(ctx, x, y, r, `rgba(200,240,40,${.5 * k})`);
      ctx.save(); ctx.strokeStyle = 'rgba(210,255,60,.75)'; ctx.lineWidth = 4 * U;
      for (const p of c.parts) { const ry = (p.y * W + t * 900 * U * (.7 + p.s)) % W, rx = (p.x * W + ry * .3) % W; ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx + 12 * U, ry + 40 * U); ctx.stroke(); }
      ctx.restore();
      emo(ctx, '♨️', x + r * .6, y - r * .8, 70 * U * k, 0, k);
    },
    hambre(c) { ANIM.apagarse(c, '🍽️'); },
    herida(c) { ANIM.apagarse(c, '🩸'); },
    otro(c) { ANIM.apagarse(c, '💀'); },
    apagarse(c, ch) {
      const { ctx, W, U, k, t, v } = c;
      fillBg(ctx, W, '#140a1f', '#05020a');
      const x = .5 * W, y = .46 * W, r = .17 * W;
      ctx.save(); ctx.filter = `grayscale(${k}) brightness(${1 - .45 * k})`;
      avatar(ctx, v, x, y, r, { ring: 6 * U });
      ctx.restore();
      if (ch === '🩸') {
        ctx.fillStyle = '#c4102a';
        for (const p of c.parts.slice(0, 10)) { const dy = (p.y * 300 * U + t * 300 * U) % (.4 * W); ctx.beginPath(); ctx.ellipse(x + (p.x - .5) * r * 1.4, y + r + dy, 7 * U, 12 * U, 0, 0, Math.PI * 2); ctx.fill(); }
      }
      emo(ctx, ch, x + r * .85, y - r * .85, 90 * U, Math.sin(t * 3) * .2, .3 + .7 * k);
      ecg(ctx, W, U, .82 * W, k, t);
    },
  };

  function deathScene(p, imgs, W) {
    const U = W / 1080, D = 3, TI = 1.85;
    const tipo = ANIM[p.muerte?.tipo] ? p.muerte.tipo : (p.by ? 'pelea' : 'otro');
    const txt = p.muerte?.texto || '';
    const c = {
      p, v: imgs.get(p.m.id), kimg: p.by ? imgs.get(p.by[0].m.id) : null, k2: (p.by || []).map((k) => imgs.get(k.m.id)),
      parts: Array.from({ length: 50 }, () => ({ x: Math.random(), y: Math.random(), s: Math.random(), p: Math.random() * Math.PI * 2 })),
      beast: /serpiente/i.test(txt) ? '🐍' : /oso/i.test(txt) ? '🐻' : '🐺',
      weapon: pickOne(['🔪', '🗡️', '🪓', '🔨', '⚔️']),
      W, U,
    };
    const sh = Array.from({ length: 12 }, () => [Math.random() - .5, Math.random() - .5]);
    return {
      dur: D,
      draw(ctx, t) {
        if (t < TI) {
          c.ctx = ctx; c.t = t; c.k = t / TI;
          ANIM[tipo](c);
          // Texto del evento arriba
          const lines = wrap(ctx, txt, W * .82, 32 * U).slice(0, 3);
          const a = ease(t / .3);
          ctx.save(); ctx.globalAlpha = a * .8; ctx.fillStyle = 'rgba(10,0,20,.7)';
          roundRect(ctx, W * .05, 26 * U, W * .9, (64 + lines.length * 40) * U, 18 * U); ctx.fill(); ctx.restore();
          text(ctx, p.muerte?.fase || '', W / 2, 58 * U, 26 * U, GOLD, { alpha: a, max: W * .85 });
          lines.forEach((l, i) => text(ctx, l, W / 2, (100 + i * 40) * U, 32 * U, '#fff', { alpha: a, weight: 'italic' }));
          // Justo antes del golpe, la pantalla se oscurece en rojo
          const dk = cl01((t - (TI - .3)) / .3);
          if (dk > 0) { ctx.save(); ctx.fillStyle = `rgba(70,0,6,${dk * .85})`; ctx.fillRect(0, 0, W, W); ctx.restore(); }
          return;
        }
        // Tarjeta de muerte: pantalla rojo oscuro, foto tachada y la razón
        const tc = t - TI;
        const s = tc < .35 ? (1 - tc / .35) * 16 * U : 0, j = sh[Math.floor(tc * 40) % sh.length];
        ctx.save(); ctx.translate(j[0] * s, j[1] * s);
        const g = ctx.createRadialGradient(W / 2, W * .42, 0, W / 2, W * .42, W * .78);
        g.addColorStop(0, '#6a0010'); g.addColorStop(1, '#120002');
        ctx.fillStyle = g; ctx.fillRect(-20 * U, -20 * U, W + 40 * U, W + 40 * U);
        ctx.fillStyle = '#3a0007';
        for (let i = 0; i < 12; i++) {
          const dx = (i + .5) / 12 * W, dh = (40 + (i * 37 % 90)) * U * ease(tc / .9);
          ctx.fillRect(dx - 9 * U, 0, 18 * U, dh); ctx.beginPath(); ctx.arc(dx, dh, 9 * U, 0, Math.PI * 2); ctx.fill();
        }
        const pop = back(tc / .35), r = 190 * U;
        avatar(ctx, c.v, W / 2, W * .42, r * pop, { ring: 10 * U, gray: true, ringColor: '#ff2a4f', glow: 'rgba(255,0,30,.8)' });
        cross(ctx, W / 2, W * .42, r * pop, (tc - .15) / .35);
        text(ctx, '☠ CAÍDO', W / 2, 130 * U, 66 * U, '#ff4d5e', { glow: 'rgba(255,0,30,.8)', alpha: ease(tc / .2) });
        text(ctx, p.m.name, W / 2, 735 * U, 62 * U, '#fff', { alpha: ease((tc - .1) / .3), max: W * .9 });
        text(ctx, razon(p), W / 2, 815 * U, 40 * U, '#ffc2c8', { alpha: ease((tc - .25) / .3), max: W * .9 });
        text(ctx, p.muerte?.fase || `Día ${p.diedDay}`, W / 2, 875 * U, 30 * U, '#d98a94', { alpha: ease((tc - .35) / .3), max: W * .9, weight: 'normal' });
        ctx.restore();
        if (tc < .14) { ctx.save(); ctx.fillStyle = `rgba(255,30,40,${.6 * (1 - tc / .14)})`; ctx.fillRect(0, 0, W, W); ctx.restore(); }
        if (t > D - .25) { ctx.save(); ctx.globalAlpha = (t - (D - .25)) / .25; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, W); ctx.restore(); }
      },
    };
  }
  function dayCard(W, di, d, left) {
    const U = W / 1080;
    return {
      dur: 1.6,
      draw(ctx, t) {
        bg(ctx, W, t + di * 3, true);
        const k = back(t / .45);
        text(ctx, `DÍA ${di + 1}`, W / 2, W * .42, 170 * U * k, GOLD, { glow: 'rgba(255,210,63,.6)' });
        text(ctx, `${d.fallen.length} cañonazo${d.fallen.length > 1 ? 's' : ''}` + (d.special ? ` · ${d.special}` : ''),
          W / 2, W * .58, 46 * U, PINK, { alpha: ease((t - .3) / .4), max: W * .9 });
        if (t > 1.35) { ctx.save(); ctx.globalAlpha = (t - 1.35) / .25; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, W); ctx.restore(); }
      },
    };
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
          avatar(ctx, imgs.get(p.m.id), pts[i].x, pts[i].y, pts[i].r * s, p.team ? { ring: 6 * U, ringColor: p.team.color } : { ring: 4 * U });
        });
        text(ctx, `${G.players.length} tributos${G.teams ? ` · ${G.teams.length} equipos` : ''} · ${condText().replace('.', '')}`, W / 2, 1040 * U, 28 * U, '#f1e2ff', { alpha: ease((t - 2.2) / .5), max: W * .9 });
      },
    });
    // 2. Un resumen por día
    G.days.forEach((d, di) => {
      const fallen = d.fallen;
      const left = G.players.filter((p) => !p.alive ? p.diedDay > di + 1 : true).length;
      // Las muertes ya tienen su escena: el resumen destaca una habilidad o un momento sin muertes
      const calm = d.events.filter((e) => !e.dead.length && e.kind !== 'auto');
      const skills = calm.filter((e) => e.skill);
      const hl = skills.length ? pickOne(skills) : calm.length ? pickOne(calm) : null;
      const dur = fallen.length ? Math.min(6, 3.5 + fallen.length * .2) : 4;
      if (fallen.length) {
        scenes.push(dayCard(W, di, d, left));
        for (const p of fallen) scenes.push(deathScene(p, imgs, W));
      }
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
        const titulo = G.winTeams ? (G.winTeams.length > 1 ? '¡GANAN LOS EQUIPOS!' : `¡GANA EL ${G.winTeams[0].nombre.toUpperCase()}!`)
          : n > 1 ? '¡GANADORES!' : '¡GANADOR!';
        text(ctx, titulo, W / 2, 860 * U, (G.winTeams ? 84 : 104) * U * tk, GOLD, { glow: 'rgba(255,210,63,.8)', max: W * .94 });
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
      if (time < acc + s.dur || s === scenes[scenes.length - 1]) { s.draw(ctx, Math.min(time - acc, s.dur)); break; }
      acc += s.dur;
    }
    if (GUARDIA.trampa) {
      const W = ctx.canvas.width;
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(122, 0, 16, .9)'; ctx.fillRect(0, W * .93, W, W * .07);
      ctx.fillStyle = '#fff'; ctx.font = `bold ${Math.round(W * .034)}px Verdana, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('🚨 PARTIDA CON TRAMPA · NO CUENTA 🚨', W / 2, W * .965);
      ctx.restore();
    }
  }

  async function pickCodec(W) {
    for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42002a', 'avc1.42001f']) {
      const cfg = { codec, width: W, height: W, bitrate: 4_000_000, framerate: FPS, avc: { format: 'avc' } };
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
        const rec = new MediaRecorder(canvas.captureStream(FPS), { mimeType: mime, videoBitsPerSecond: 4_000_000 });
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
    const names = listJoin(G.winners.map((p) => p.m.name));
    const quien = G.winTeams ? `${listJoin(G.winTeams.map((t) => 'El ' + nomEq(t)))} (${names})` : names;
    const text = `${quien} ganó los Juegos del Hambre de los PNDJs con ${G.weapon[0]} ${G.weapon[1]}` +
      `${GUARDIA.trampa ? ' (🚨 partida con trampa, no cuenta)' : ''}. Haz los tuyos en ${link}`;
    navigator.clipboard.writeText(text).then(() => toast('¡Resultado copiado!'), () => toast('No se pudo copiar'));
  }

  // Para revisar el vídeo: dibuja el fotograma del segundo t en un canvas
  async function preview(t, W = 540) {
    const imgs = new Map();
    await Promise.all(G.players.map(async (p) => imgs.set(p.m.id, await loadImg(stillUrl(p.m.avatar)))));
    const cv = document.createElement('canvas'); cv.width = cv.height = W;
    const scenes = buildScenes(W, imgs);
    drawAt(cv.getContext('2d'), scenes, t);
    return { canvas: cv, total: scenes.reduce((a, s) => a + s.dur, 0) };
  }

  return Object.freeze({ start, next, stop, setSpeed, exportVideo, share, simulate, preview, mezclar, empezarArmado,
           historia: (i) => { if (G && G.step === 'end') { const p = G.players[+i]; if (p) verTributo(p); else renderReview(); } },
           get speed() { return speed; }, get active() { return !!G && G.step !== 'end'; } });
})();
Object.defineProperty(globalThis, 'HG', { value: HG, enumerable: true });

$('hgNext').onclick = HG.next;
$('hgVideo').onclick = HG.exportVideo;
$('hgShare').onclick = HG.share;
$('hgQuit').onclick = () => { HG.stop(); renderStart(); scrollToBox('start'); };
$('hgAgain').onclick = () => { HG.stop(); renderStart(); scrollToBox('start'); };
for (const b of document.querySelectorAll('#hgSpeed button')) b.onclick = () => HG.setSpeed(+b.dataset.v);
$('hgWho').onchange = () => HG.historia($('hgWho').value === '' ? -1 : $('hgWho').value);
$('hgTeamsShuffle').onclick = HG.mezclar;
$('hgTeamsGo').onclick = HG.empezarArmado;
$('hgTeamsBack').onclick = () => { renderStart(); scrollToBox('start'); };
HG.setSpeed(HG.speed);
document.addEventListener('keydown', (e) => {
  if ($('hg').classList.contains('hidden')) return;
  if (e.target.closest('button, input, select, textarea')) return;
  if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') { e.preventDefault(); HG.next(); }
  else if (/^[1-5]$/.test(e.key)) HG.setSpeed(+e.key);
});
}
