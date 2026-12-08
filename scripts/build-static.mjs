import { cp, lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = path.resolve(root, 'dist');
const local = process.argv.includes('--local');
const output = local ? path.join(dist, 'public') : dist;
const overrides = local ? {} : { disableLocalWebSocket: true, staticHosting: true };
const url = process.env.SUPABASE_URL?.trim();
const anonKey = process.env.SUPABASE_ANON_KEY?.trim();
const serverKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

function keyRole(key) {
  try {
    return JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8')).role;
  } catch {
    return null;
  }
}

if (!local && process.env.VERCEL === '1') {
  // Vercel supplies these to the API functions at runtime. A static build must
  // not require a server secret just to copy public files into dist/.
  if (!url || !serverKey) {
    console.warn('Order and staff APIs require SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel environment variables.');
  }
}
if (url) {
  const project = URL.canParse(url) && new URL(url);
  if (!project || project.protocol !== 'https:' || project.href !== project.origin + '/') {
    throw new Error('SUPABASE_URL must be the HTTPS project root, without credentials, query or path.');
  }
}
if (serverKey) {
  if (serverKey === anonKey || (!serverKey.startsWith('sb_secret_') && keyRole(serverKey) !== 'service_role')) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY must be a separate Supabase secret or service-role key.');
  }
}
if (url) overrides.supabaseUrl = url;
if (anonKey) {
  if (!anonKey.startsWith('sb_publishable_') && keyRole(anonKey) !== 'anon') {
    throw new Error('SUPABASE_ANON_KEY must be an anon or publishable key, never a service key.');
  }
  overrides.supabaseAnonKey = anonKey;
}
// Only remove this project's generated output, never source directories.
if (path.dirname(dist) !== path.resolve(root) || path.basename(dist) !== 'dist') {
  throw new Error('Unexpected static output directory');
}
const existing = await lstat(dist).catch(error => {
  if (error.code !== 'ENOENT') throw error;
});
if (existing && !existing.isDirectory()) throw new Error('Build output must be a directory, not a link or file.');
await rm(dist, { recursive: true, force: true });
await mkdir(output, { recursive: true });

// Explicit allowlist: no PHP, server bundles, SQL, .env, or customer data.
const files = [
  'index.html', 'KKEOPI.html', 'products.html', 'about.html',
  'gallery.html', 'kkeopisecretportal.html', 'order-status.html',
  'KKEOPI.css', 'products.css', 'about.css', 'gallery.css',
  'KKEOPI.js', 'products.js', 'config.js', 'assets',
];
for (const file of files) {
  await cp(path.join(root, file), path.join(output, file), { recursive: true });
}

const configPath = path.join(output, 'config.js');
const source = await readFile(configPath, 'utf8');
await writeFile(configPath, source + '\nObject.assign(window.KKEOPI_CONFIG, ' + JSON.stringify(overrides) + ');\n');
console.log(`Static storefront ready in ${path.relative(root, output)}.`);
