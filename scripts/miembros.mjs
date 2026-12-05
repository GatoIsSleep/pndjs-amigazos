// Lista de PNDJs leída de Discord. La usan el workflow (sync.mjs) y el Worker de Cloudflare (/miembros).

// malditas multicuentas
export const EXCLUDE = new Set([
  '678344927997853742',  // Sapphire
  '1500635475189436496', // GatoBot
  '467487801613746227',  // kam
  '963508879008870420',  // Yoti
]);
// Usuarios que salen aunque no estén en el servidor (mavie)
export const EXTRA = [
  '1245218932890140726',
];
const API = 'https://discord.com/api/v10';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const file = (hash) => `${hash}.${hash.startsWith('a_') ? 'gif' : 'webp'}?size=256`;

export async function leerMiembros({ token, guild, role = '' }) {
  async function api(p) {
    for (let i = 0; ; i++) {
      const r = await fetch(API + p, {
        headers: { Authorization: `Bot ${token}`, 'User-Agent': 'DiscordBot (a-quien-prefieres, 1.0)' },
      });
      if (r.status === 429 && i < 3) {
        const j = await r.json().catch(() => ({}));
        await sleep(((j.retry_after ?? 1) + 0.25) * 1000);
        continue;
      }
      if (!r.ok) throw new Error(`Discord API ${r.status} en ${p}: ${await r.text()}`);
      return r.json();
    }
  }

  function avatarOf(m) {
    const id = m.user.id;
    if (m.avatar) return `https://cdn.discordapp.com/guilds/${guild}/users/${id}/avatars/${file(m.avatar)}`;
    if (m.user.avatar) return `https://cdn.discordapp.com/avatars/${id}/${file(m.user.avatar)}`;
    return `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(id) >> 22n) % 6n)}.png`;
  }

  const all = [];
  for (let after = '0'; ;) {
    const batch = await api(`/guilds/${guild}/members?limit=1000&after=${after}`);
    all.push(...batch);
    if (batch.length < 1000) break;
    after = batch[batch.length - 1].user.id;
  }

  const members = all
    .filter((m) => !role || m.roles.includes(role))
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
  return members.sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
