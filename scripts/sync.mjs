// la foto animada de jesus
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { leerMiembros } from './miembros.mjs';

const TOKEN = process.env.DISCORD_TOKEN;
const GUILD = process.env.GUILD_ID;
const ROLE = process.env.ROLE_ID || '';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'members.json');

if (!TOKEN || !GUILD) {
  console.error('Faltan DISCORD_TOKEN o GUILD_ID');
  process.exit(1);
}

const members = await leerMiembros({ token: TOKEN, guild: GUILD, role: ROLE });

await fs.mkdir(path.dirname(OUT), { recursive: true });
await fs.writeFile(OUT, JSON.stringify({ members }, null, 1));
console.log(`Guardados ${members.length} miembros${ROLE ? ' con el rol indicado' : ''}`);
