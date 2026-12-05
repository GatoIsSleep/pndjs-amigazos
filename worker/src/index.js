// Worker de Cloudflare: guarda los campeones de cada partida y devuelve la leaderboard.
// Cada conexión (IP) solo puede sumar una vez a cada PNDJ.
// También da la lista de PNDJs leída de Discord al momento (/miembros), para que las fotos nuevas salgan enseguida.
import { leerMiembros } from '../../scripts/miembros.mjs';

const SITE = 'https://gatoissleep.github.io';
const MEMBERS_URL = `${SITE}/pndjs-amigazos/data/members.json`;
const ALLOWED = new Set([SITE, 'http://127.0.0.1:8765', 'http://localhost:8765']);

function cors(origin) {
  return {
    'Access-Control-Allow-Origin': ALLOWED.has(origin) ? origin : SITE,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

// La IP nunca se guarda tal cual: solo una huella SHA-256 con una clave secreta
async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const FRESCO = 60 * 1000; // la lista de Discord se vuelve a pedir como mucho una vez por minuto

async function desdeGitHub() {
  const r = await fetch(MEMBERS_URL, { cf: { cacheTtl: 60, cacheEverything: true } });
  if (!r.ok) throw new Error(`members.json ${r.status}`);
  return (await r.json()).members;
}

// Lista de PNDJs: la guardada en D1 si tiene menos de un minuto; si no, se lee de Discord.
// Si Discord falla, vale la última guardada; y si no hay ninguna, la copia de GitHub.
async function miembros(env) {
  const row = await env.DB.prepare('SELECT v, t FROM cache WHERE k = ?').bind('miembros').first();
  if (row && Date.now() - row.t < FRESCO) return JSON.parse(row.v);
  if (!env.DISCORD_TOKEN || !env.GUILD_ID) console.warn('Falta DISCORD_TOKEN o GUILD_ID: se usa la copia de GitHub');
  if (env.DISCORD_TOKEN && env.GUILD_ID) {
    try {
      const list = await leerMiembros({ token: env.DISCORD_TOKEN, guild: env.GUILD_ID, role: env.ROLE_ID || '' });
      console.log(`Discord: ${list.length} miembros`);
      if (list.length) {
        await env.DB.prepare('INSERT OR REPLACE INTO cache (k, v, t) VALUES (?, ?, ?)')
          .bind('miembros', JSON.stringify(list), Date.now()).run();
        return list;
      }
    } catch (e) {
      console.error(e);
    }
  }
  if (row) return JSON.parse(row.v);
  return desdeGitHub();
}

// Solo se aceptan votos para PNDJs que están en el juego
async function memberIds(env) {
  return new Set((await miembros(env)).map((m) => m.id));
}

async function top(env) {
  const { results } = await env.DB.prepare(
    `SELECT member_id AS id, COUNT(*) AS wins FROM wins
     GROUP BY member_id ORDER BY wins DESC, MIN(created_at) ASC LIMIT 20`
  ).all();
  return results;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = req.headers.get('Origin') || '';
    const h = cors(origin);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });

    try {
      if (url.pathname === '/leaderboard' && req.method === 'GET') {
        return json({ top: await top(env) }, 200, h);
      }

      if (url.pathname === '/miembros' && req.method === 'GET') {
        return json({ members: await miembros(env) }, 200, h);
      }

      if (url.pathname === '/win' && req.method === 'POST') {
        if (!ALLOWED.has(origin)) return json({ error: 'origen no permitido' }, 403, h);
        const body = await req.json().catch(() => ({}));
        const id = String(body.id || '');
        if (!/^\d{15,22}$/.test(id) || !(await memberIds(env)).has(id)) {
          return json({ error: 'PNDJ desconocido' }, 400, h);
        }
        const ip = req.headers.get('CF-Connecting-IP') || 'desconocida';
        const ipHash = await sha256(`${env.SALT}:${ip}`);
        const res = await env.DB.prepare(
          'INSERT OR IGNORE INTO wins (ip_hash, member_id, created_at) VALUES (?, ?, ?)'
        ).bind(ipHash, id, Date.now()).run();
        return json({ counted: res.meta.changes > 0, top: await top(env) }, 200, h);
      }

      return json({ error: 'no encontrado' }, 404, h);
    } catch (e) {
      console.error(e);
      return json({ error: 'error interno' }, 500, h);
    }
  },
};
