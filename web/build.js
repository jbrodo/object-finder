import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { isPublicKey } from './domain.js';

const base = process.env.PUBLIC_SUPABASE_URL;
const key = process.env.PUBLIC_SUPABASE_ANON_KEY;
let url;
try { url = new URL(base); } catch { throw new Error('Imposta PUBLIC_SUPABASE_URL.'); }
if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
  throw new Error('PUBLIC_SUPABASE_URL deve essere un URL HTTPS senza percorso.');
}
if (!isPublicKey(key)) throw new Error('Imposta PUBLIC_SUPABASE_ANON_KEY con una chiave pubblica.');
await mkdir('dist', { recursive: true });
for (const file of ['index.html', 'style.css', 'app.js', 'domain.js', 'review.js', 'review-domain.js', 'permissions.js', 'members.js', 'inventory-analytics.js', 'buildings.js', 'map.js', 'objects.js', 'site-model.js', 'xlsx.js', 'xlsx-import.js']) await copyFile(file, `dist/${file}`);
await mkdir('dist/vendor/leaflet', { recursive: true }); await mkdir('dist/fonts', { recursive: true });
for (const file of ['roboto-latin.woff2', 'roboto-latin-ext.woff2']) await copyFile(`fonts/${file}`, `dist/fonts/${file}`);
for (const file of ['leaflet-src.esm.js', 'leaflet.css', 'LICENSE']) await copyFile(`vendor/leaflet/${file}`, `dist/vendor/leaflet/${file}`);
await writeFile('dist/config.js', `export const supabaseUrl = ${JSON.stringify(url.origin)};\nexport const supabaseAnonKey = ${JSON.stringify(key)};\n`);
console.log('Web app preparata in web/dist.');
