// la foto animada del wbnazo de jesus
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TOKEN = process.env.DISCORD_TOKEN;
const GUILD = process.env.GUILD_ID;
const ROLE = process.env.ROLE_ID || ''; 

// malditas multicuentas
const EXCLUDE = new Set([
  '678344927997853742',  // Sapphire
  '1500635475189436496', // GatoBot
  '467487801613746227',  // kam
  '963508879008870420',  // Yoti
]);
// Usuarios que salen aunque no estén en el servidor (mavie)
const EXTRA = [
  '1245218932890140726',
];
const API = 'https://discord.com/api/v10';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'members.json');

if (!TOKEN || !GUILD) {
  console.error('Faltan DISCORD_TOKEN o GUILD_ID');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(p) {
  for (;;) {
    const r = await fetch(API + p, {
      headers: { Authorization: `Bot ${TOKEN}`, 'User-Agent': 'DiscordBot (a-quien-prefieres, 1.0)' },
    });
    if (r.status === 429) {
      const j = await r.json().catch(() => ({}));
      await sleep(((j.retry_after ?? 1) + 0.25) * 1000);
      continue;
    }
    if (!r.ok) throw new Error(`Discord API ${r.status} en ${p}: ${await r.text()}`);
    return r.json();
  }
}

async function fetchMembers() {
  const all = [];
  let after = '0';
  for (;;) {
    const batch = await api(`/guilds/${GUILD}/members?limit=1000&after=${after}`);
    all.push(...batch);
    if (batch.length < 1000) break;
    after = batch[batch.length - 1].user.id;
  }
  return all;
}

const file = (hash) => `${hash}.${hash.startsWith('a_') ? 'gif' : 'webp'}?size=256`;

function avatarOf(m) {
  const id = m.user.id;
  if (m.avatar) return `https://cdn.discordapp.com/guilds/${GUILD}/users/${id}/avatars/${file(m.avatar)}`;
  if (m.user.avatar) return `https://cdn.discordapp.com/avatars/${id}/${file(m.user.avatar)}`;
  return `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(id) >> 22n) % 6n)}.png`;
}

const members = (await fetchMembers())
  .filter((m) => !ROLE || m.roles.includes(ROLE))
  .filter((m) => !EXCLUDE.has(m.user.id))
  .map((m) => ({
    id: m.user.id,
    name: m.nick || m.user.global_name || m.user.username,
    username: m.user.username,
    avatar: avatarOf(m),
  }));

for (const id of EXTRA) {
  if (members.some((m) => m.id === id)) continue;
  try {
    const user = await api(`/users/${id}`);
    members.push({ id, name: user.global_name || user.username, username: user.username, avatar: avatarOf({ user }) });
  } catch (e) {
    console.warn(`No se pudo leer el usuario extra ${id}: ${e.message}`);
  }
}
members.sort((a, b) => a.name.localeCompare(b.name, 'es'));

await fs.mkdir(path.dirname(OUT), { recursive: true });
await fs.writeFile(OUT, JSON.stringify({ members }, null, 1));
console.log(`Guardados ${members.length} miembros${ROLE ? ' con el rol indicado' : ''}`);
