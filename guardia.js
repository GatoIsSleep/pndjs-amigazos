// Antitrampas. Se carga antes que cualquier otro script de la página.
//  1. Sella los datos del juego (rasgos, asignaciones, eventos…): no se pueden cambiar y cualquier
//     intento desde la consola se detecta. Si el intento es sobre los rasgos de un PNDJ, ese PNDJ queda
//     castigado con todos los rasgos malos.
//  2. Bloquea las funciones del navegador (Math.random, prototipos del DOM, fetch…) para que no se
//     puedan sustituir desde la consola.
//  3. Vigila la página: cualquier cambio hecho desde Inspeccionar o desde la consola se deshace al momento.
//     Solo el código de la propia página puede cambiar lo que se ve.
// Tras la primera trampa aparece un aviso, la partida queda marcada y el castigo se recuerda 24 h.
// Nada de esto es perfecto (quien reescriba los archivos en su ordenador puede saltárselo), pero evita
// los cambios desde la consola y desde Inspeccionar.
'use strict';
const GUARDIA = (() => {
  const DOM = typeof document !== 'undefined';
  const CLAVE = 'pndj-trampa';
  const DURA = 24 * 3600 * 1000;
  const { freeze, defineProperty, getOwnPropertyDescriptor, getOwnPropertyNames, isFrozen } = Object;
  const ownKeys = Reflect.ownKeys, apply = Reflect.apply;

  // ---------- Registro de trampas ----------
  let trampa = false, handler = null, conectado = false, avisos = 0;
  const castigados = new Set();
  const pendientes = [];
  try {
    const d = JSON.parse(localStorage.getItem(CLAVE) || 'null');
    if (d && Date.now() - d.t < DURA) { trampa = true; for (const id of d.ids || []) castigados.add(String(id)); }
  } catch { /* sin almacenamiento */ }
  function guardar() {
    try { localStorage.setItem(CLAVE, JSON.stringify({ t: Date.now(), ids: [...castigados] })); } catch { /* nada */ }
  }
  function avisar(motivo, info = {}) {
    const primera = !trampa;
    trampa = true;
    if (avisos++ < 20) try { console.warn('🚨 Antitrampas:', motivo, info.detalle || ''); } catch { /* nada */ }
    let ids = (info.ids || []).map(String);
    if (handler) { try { ids = ids.concat(handler(motivo, info) || []); } catch { /* nada */ } }
    else pendientes.push([motivo, info]);
    for (const id of ids) castigados.add(id);
    guardar();
    if (DOM) cartel(primera);
  }

  // ---------- 1. Datos sellados ----------
  // Copia congelada envuelta en un Proxy: leer funciona igual; escribir no hace nada y cuenta como trampa.
  const sellados = new WeakSet();
  function sellar(v, raiz = 'datos', ruta = []) {
    if (v === null || typeof v !== 'object' || sellados.has(v)) return v;
    for (const k of ownKeys(v)) {
      const d = getOwnPropertyDescriptor(v, k);
      if (d && 'value' in d && d.value && typeof d.value === 'object') v[k] = sellar(d.value, raiz, [...ruta, String(k)]);
      else if (d && typeof d.value === 'function') freeze(d.value);
    }
    freeze(v);
    const intento = (k) => {
      const r = [...ruta, String(k)];
      avisar(`intento de cambiar ${raiz}.${r.join('.')}`, { ids: raiz === 'ASIGNACIONES' ? [r[0]] : [] });
      return false;
    };
    const p = new Proxy(v, {
      set: (t, k) => intento(k),
      defineProperty: (t, k) => intento(k),
      deleteProperty: (t, k) => intento(k),
      setPrototypeOf: () => intento('__proto__'),
    });
    sellados.add(p);
    return p;
  }

  // ---------- 2. Funciones del navegador bloqueadas ----------
  // Math: cada función se lee normal, pero intentar sustituirla (p. ej. Math.random) es trampa.
  for (const k of getOwnPropertyNames(Math)) {
    const d = getOwnPropertyDescriptor(Math, k);
    if (typeof d.value !== 'function' || !d.configurable) continue;
    const f = d.value;
    defineProperty(Math, k, { get: () => f, set: () => avisar(`intento de cambiar Math.${k}`), enumerable: false, configurable: false });
  }
  const congelar = (o) => { try { if (o && !isFrozen(o)) freeze(o); } catch { /* nada */ } };
  for (const o of [Math, JSON, Reflect, Object, Array, Array.prototype, Function.prototype, String, String.prototype,
    Number, Number.prototype, Boolean.prototype, Symbol, Symbol.prototype, Map.prototype, Set.prototype,
    WeakMap.prototype, WeakSet.prototype, Promise, Promise.prototype, RegExp.prototype, Date, Date.prototype]) congelar(o);
  try { Object.preventExtensions(Object.prototype); } catch { /* nada */ }

  // ---------- 3. Vigilancia de la página ----------
  let cartel = () => {};
  if (DOM) {
    const g = globalThis;
    // La pila de llamadas decide quién puede tocar la página: que no se pueda falsear.
    try {
      defineProperty(Error, 'stackTraceLimit', { value: 10, writable: false, configurable: false });
      defineProperty(Error, 'prepareStackTrace', { value: undefined, writable: false, configurable: false });
    } catch { /* otros navegadores */ }
    const BASE = location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '');
    const YO = BASE + 'guardia.js';
    const P = (n) => g[n] && g[n].prototype;
    const isConnected = getOwnPropertyDescriptor(Node.prototype, 'isConnected').get;
    const parentOf = getOwnPropertyDescriptor(Node.prototype, 'parentNode').get;
    const O = {
      insertBefore: Node.prototype.insertBefore, removeChild: Node.prototype.removeChild,
      appendChild: Node.prototype.appendChild, setAttribute: Element.prototype.setAttribute,
      removeAttribute: Element.prototype.removeAttribute, contains: Node.prototype.contains,
      setData: getOwnPropertyDescriptor(CharacterData.prototype, 'data').set,
      getData: getOwnPropertyDescriptor(CharacterData.prototype, 'data').get,
      createElement: Document.prototype.createElement,
      setText: getOwnPropertyDescriptor(Node.prototype, 'textContent').set,
      getText: getOwnPropertyDescriptor(Node.prototype, 'textContent').get,
      closest: Element.prototype.closest, matches: Element.prototype.matches,
      tagName: getOwnPropertyDescriptor(Element.prototype, 'tagName').get,
      shadowRoot: getOwnPropertyDescriptor(Element.prototype, 'shadowRoot').get,
    };
    const MO = MutationObserver;
    const stackOf = () => new Error().stack || '';
    // Ubicación de una línea de la pila (la última "url:línea:col" de la línea; Chrome, Firefox y Safari)
    const LOC = /([^\s()@]+):\d+:\d+\)?\s*$/;
    function confiable() {
      const lines = stackOf().split('\n');
      for (const l of lines) {
        const m = l.match(LOC);
        if (!m) continue;
        if (m[1] === YO || m[1].startsWith(YO + '?')) continue;       // nuestras propias envolturas
        return m[1].startsWith(BASE);     // primer código ajeno a guardia.js: ¿es de la página?
      }
      return false;
    }

    // Raíces vigiladas: todo lo que hay en <head> y <body> salvo lo que añadan extensiones del navegador
    const ajenos = new WeakSet();
    let mo = null, prof = 0;
    const drenar = () => { if (mo) mo.takeRecords(); };
    function ejecutar(f, self, args) {
      if (mo) procesar(mo.takeRecords());   // cambios ajenos pendientes de esta misma tarea
      prof++;
      try { return apply(f, self, args); } finally { prof--; if (!prof) drenar(); }
    }
    const nodoConectado = (x) => { try { return apply(isConnected, x, []); } catch { return null; } };
    const ownerEl = getOwnPropertyDescriptor(Attr.prototype, 'ownerElement').get;
    function puerta(self) {
      try { const o = apply(ownerEl, self, []); if (o) self = o; } catch { /* no es un atributo */ }
      const c = nodoConectado(self);
      if (c === false) return true;         // nodos sueltos (aún no están en la página): sin control
      if (prof) return true;
      return confiable();
    }
    function bloqueado(self, que) {
      avisar(`cambio bloqueado (${que})`, { node: nodoConectado(self) === null ? null : self });
    }
    function envolverMetodo(proto, k) {
      const d = getOwnPropertyDescriptor(proto, k);
      if (!d || typeof d.value !== 'function' || !d.configurable) return;
      const f = d.value;
      const w = { [k](...a) { if (!puerta(this)) return bloqueado(this, k); return ejecutar(f, this, a); } }[k];
      defineProperty(proto, k, { value: w, writable: false, enumerable: d.enumerable, configurable: false });
    }
    function envolverSetters(proto) {
      for (const k of ownKeys(proto)) {
        const d = getOwnPropertyDescriptor(proto, k);
        if (!d || !d.set || !d.configurable || typeof k !== 'string') continue;
        const s = d.set;
        defineProperty(proto, k, {
          get: d.get, enumerable: d.enumerable, configurable: false,
          set: { [k](v) { if (!puerta(this)) return bloqueado(this, k); ejecutar(s, this, [v]); } }[k],
        });
      }
    }
    const METODOS = {
      Node: ['appendChild', 'insertBefore', 'removeChild', 'replaceChild', 'normalize'],
      Element: ['append', 'prepend', 'before', 'after', 'replaceWith', 'remove', 'replaceChildren', 'insertAdjacentElement',
        'insertAdjacentHTML', 'insertAdjacentText', 'setAttribute', 'setAttributeNS', 'removeAttribute', 'removeAttributeNS',
        'toggleAttribute', 'setAttributeNode', 'setAttributeNodeNS', 'removeAttributeNode', 'attachShadow', 'setHTMLUnsafe', 'setHTML'],
      CharacterData: ['appendData', 'insertData', 'deleteData', 'replaceData', 'before', 'after', 'replaceWith', 'remove'],
      Text: ['splitText'],
      Document: ['append', 'prepend', 'replaceChildren', 'execCommand', 'write', 'writeln', 'open', 'close'],
      DocumentFragment: ['append', 'prepend', 'replaceChildren'],
      Range: ['insertNode', 'deleteContents', 'extractContents', 'surroundContents'],
      DOMTokenList: ['add', 'remove', 'toggle', 'replace'],
      CSSStyleDeclaration: ['setProperty', 'removeProperty'],
      CSSStyleSheet: ['insertRule', 'deleteRule', 'addRule', 'removeRule', 'replace', 'replaceSync'],
      CSSGroupingRule: ['insertRule', 'deleteRule'],
      NamedNodeMap: ['setNamedItem', 'setNamedItemNS', 'removeNamedItem', 'removeNamedItemNS'],
      HTMLSelectElement: ['add', 'remove'],
    };
    for (const [n, ks] of Object.entries(METODOS)) { const p = P(n); if (p) for (const k of ks) envolverMetodo(p, k); }
    // Todas las propiedades que se pueden escribir de las interfaces del DOM y de estilos
    const DOMI = /^(Node|Element|CharacterData|Text|Comment|Attr|Document|HTMLDocument|DocumentFragment|ShadowRoot|DOMTokenList|CSSStyleDeclaration|CSS2Properties|CSSStyleProperties|CSSStyleSheet|StyleSheet|CSS\w*Rule|HTML\w*Element|SVG\w*Element|MathMLElement)$/;
    const interfaces = getOwnPropertyNames(g).filter((n) => DOMI.test(n) && typeof g[n] === 'function' && g[n].prototype);
    for (const n of interfaces) envolverSetters(g[n].prototype);
    // …y que nadie pueda sustituir los métodos del DOM ni las funciones globales (fetch, setTimeout…)
    for (const n of [...interfaces, 'EventTarget', 'Range', 'Selection', 'NamedNodeMap', 'MutationObserver', 'Response', 'Request',
      'Headers', 'Storage', 'URL', 'Image', 'Event', 'Blob', 'FileReader']) { congelar(P(n)); }
    for (const k of getOwnPropertyNames(g)) {
      const d = getOwnPropertyDescriptor(g, k);
      if (d && d.configurable && typeof d.value === 'function') {
        try { defineProperty(g, k, { value: d.value, writable: false, enumerable: d.enumerable, configurable: false }); } catch { /* nada */ }
      }
    }

    // Deshacer cambios que no vienen de la página
    const esRaiz = (n) => n === document.documentElement || n === document.head || n === document.body;
    function protegido(n) {
      for (let x = n; x; x = apply(parentOf, x, [])) {
        if (ajenos.has(x)) return false;
        if (x === document.head || x === document.body) return true;
        if (x === document.documentElement) return false;
      }
      return false;
    }
    // Lo que añade una extensión (sin texto visible o con su propio shadow DOM) se respeta; el texto, no.
    function pareceExtension(n) {
      if (n.nodeType === 3) return !apply(O.getData, n, []).trim();
      if (n.nodeType !== 1) return true;
      const tag = apply(O.tagName, n, []);
      if (tag.includes('-') || apply(O.shadowRoot, n, []) || /^(SCRIPT|STYLE|LINK|META|IFRAME)$/.test(tag)) return true;
      return !(apply(O.getText, n, []) || '').trim();
    }
    function procesar(recs) {
      if (!recs || !recs.length) return;
      const malos = [];
      for (const r of recs) {
        const t = r.target;
        // En <head> solo importan los estilos de la página (las extensiones tocan iconos, metas, etc.)
        if (t !== document.head && apply(O.contains, document.head, [t]) && !(t.nodeType === 1 ? apply(O.closest, t, ['style']) : apply(parentOf, t, []) && apply(O.closest, apply(parentOf, t, []), ['style']))) continue;
        if (r.type === 'attributes') {
          if (r.attributeName === 'style' || r.attributeName.startsWith('data-') || esRaiz(t) || !protegido(t)) continue;
          malos.push(r);
        } else if (r.type === 'characterData') {
          if (protegido(t)) malos.push(r);
        } else if (t === document.head || t === document.documentElement) {
          continue;
        } else if (esRaiz(t)) {
          // Hijos directos de <html>, <head> y <body>: las extensiones añaden cosas aquí
          const quita = [...r.removedNodes].some((n) => !ajenos.has(n));
          const pone = [...r.addedNodes].filter((n) => !pareceExtension(n));
          for (const n of r.addedNodes) if (pareceExtension(n)) ajenos.add(n);
          if (quita || pone.length) malos.push(r);
        } else if (protegido(t)) malos.push(r);
      }
      if (!malos.length) return;
      prof++;
      try {
        for (let i = malos.length - 1; i >= 0; i--) {
          const r = malos[i], t = r.target;
          try {
            if (r.type === 'characterData') apply(O.setData, t, [r.oldValue ?? '']);
            else if (r.type === 'attributes') {
              if (r.oldValue === null) apply(O.removeAttribute, t, [r.attributeName]);
              else apply(O.setAttribute, t, [r.attributeName, r.oldValue]);
            } else {
              for (const n of r.addedNodes) {
                if (ajenos.has(n)) continue;
                if (apply(parentOf, n, []) === t) apply(O.removeChild, t, [n]);
              }
              const ref = r.nextSibling && apply(parentOf, r.nextSibling, []) === t ? r.nextSibling : null;
              for (const n of r.removedNodes) {
                if (ajenos.has(n)) continue;
                apply(O.insertBefore, t, [n, ref]);
              }
            }
          } catch { /* nodo que ya no existe */ }
        }
      } finally { prof--; drenar(); }
      const r0 = malos[0], tn = r0.target;
      const desc = (n) => n ? (n.nodeType === 1 ? apply(O.tagName, n, []) + (n.id ? '#' + n.id : '') + (n.className ? '.' + String(n.className).split(' ')[0] : '') : '#' + n.nodeName) : '';
      avisar('cambio desde Inspeccionar', { node: tn, detalle: `${r0.type} ${r0.attributeName || ''} en ${desc(tn)} (dentro de ${desc(tn.parentNode)})` +
        ` +${[...r0.addedNodes].map(desc)} -${[...r0.removedNodes].map(desc)}` });
    }
    // Se empieza a vigilar cuando el navegador termina de leer la página (lo que añade al leerla es legítimo)
    const vigilar = () => {
      if (mo) return;
      mo = new MO(procesar);
      mo.observe(document.documentElement, {
        subtree: true, childList: true, characterData: true, characterDataOldValue: true, attributes: true, attributeOldValue: true,
      });
    };
    if (document.readyState === 'loading') addEventListener('DOMContentLoaded', vigilar, { once: true }); else vigilar();

    // Aviso fijo arriba (lo crea la propia guardia con las funciones originales)
    let caja = null;
    cartel = (primera) => {
      if (caja || !document.body) { if (!document.body && primera) addEventListener('DOMContentLoaded', () => cartel(false)); return; }
      prof++;
      try {
        caja = apply(O.createElement, document, ['div']);
        apply(O.setAttribute, caja, ['id', 'trampaAviso']);
        apply(O.setAttribute, caja, ['role', 'alert']);
        apply(O.setAttribute, caja, ['style', 'position:fixed;left:0;right:0;top:0;z-index:99999;padding:10px 14px;' +
          'background:#7a0010;color:#fff;font:bold 14px/1.4 Verdana,sans-serif;text-align:center;' +
          'box-shadow:0 4px 18px rgba(0,0,0,.6);border-bottom:2px solid #ff3b4a;pointer-events:none']);
        apply(O.setText, caja, ['🚨 Trampa detectada. Los cambios en la página están bloqueados y esta partida queda marcada.']);
        apply(O.appendChild, document.body, [caja]);
      } finally { prof--; drenar(); }
    };
    if (trampa) addEventListener('DOMContentLoaded', () => cartel(true));

    // ---------- 4. Inspeccionar abierto: la página se cierra ----------
    // Con las herramientas de desarrollo abiertas, `debugger` detiene el código (y se nota por el tiempo que pasa
    // parado) y la consola tarda mucho más en preparar una tabla grande. Cualquiera de las dos cierra la página.
    // El `debugger` se crea nuevo cada vez para que «Never pause here» no sirva.
    const ahora = performance.now.bind(performance), espera = setTimeout, Fn = Function;
    const { table, log, clear } = console;
    const filas = Array.from({ length: 60 }, (_, i) => { const o = {}; for (let j = 0; j < 60; j++) o['c' + j] = i * j; return o; });
    let cerrada = false;
    function cerrar(por) {
      if (cerrada) return;
      cerrada = true;
      try { mo && mo.disconnect(); } catch { /* nada */ }
      try { localStorage.setItem('pndj-inspeccionar', JSON.stringify({ t: Date.now(), por })); } catch { /* nada */ }
      try { close(); } catch { /* solo funciona en pestañas abiertas por script */ }
      location.replace('about:blank');
    }
    function consolaAbierta() {
      const a = ahora(); apply(table, console, [filas]);
      const b = ahora(); apply(log, console, [filas]);
      const c = ahora(); apply(clear, console, []);
      return b - a > Math.max(40 * (c - b), 15);
    }
    let nCons = 0;
    function comprobar() {
      if (cerrada) return;
      const t = ahora();
      Fn('debugger')();
      if (ahora() - t > 150) return cerrar('debugger');
      // Dos lecturas seguidas para no confundir un tirón del ordenador con la consola abierta
      nCons = consolaAbierta() ? nCons + 1 : 0;
      if (nCons >= 2) return cerrar('consola');
      espera(comprobar, 700);
    }
    comprobar();
  }

  return freeze({
    sellar,
    get trampa() { return trampa; },
    castigado: (id) => castigados.has(String(id)),
    // El juego se conecta una sola vez al cargar: recibe los avisos y puede informar de trampas propias.
    conectar(fn) {
      if (conectado) { avisar('intento de reconectar la guardia'); throw new Error('Ya conectado'); }
      conectado = true; handler = fn;
      for (const [m, i] of pendientes.splice(0)) { const ids = handler(m, i) || []; for (const id of ids) castigados.add(String(id)); }
      if (castigados.size) guardar();
      return freeze((motivo, info) => avisar(motivo, info));
    },
  });
})();
