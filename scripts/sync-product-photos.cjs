// Read the published catalog from either uploader. Keep full-size and thumbnail
// URLs immutable so a replacement can be published while old pages are cached.
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const sharp = require('sharp');

const root = path.resolve(__dirname, '..');
const imagesDir = path.join(root, 'assets/images/products');
const manifestPath = path.join(__dirname, 'photo-cache.json');
const catalogPath = path.join(root, 'assets/js/catalog.js');
const publicPath = '/storage/v1/object/public/';

function sourceKey(source, project) {
  if (typeof source !== 'string') return null;
  const prefix = project + publicPath;
  if (source.startsWith(prefix)) return source.slice(prefix.length);
  // The shop app uploads JPEGs to its own Supabase project, then copies
  // their public URLs into the storefront's published product rows.
  if (/^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/item-images\/items\/[a-z0-9-]+\.jpg$/.test(source)) return source;
  return null;
}

async function optimize(source, previous, directory = imagesDir) {
  const cached = previous && (await Promise.all(['.o.webp', '.o.sm.webp'].map(ext =>
    fs.access(path.join(directory, previous.file + ext)).then(() => true, () => false)))).every(Boolean);
  const options = { redirect: 'error', signal: AbortSignal.timeout(45000) };
  const response = await fetch(source, {
    ...options, headers: cached && previous.etag ? { 'If-None-Match': previous.etag } : {},
  });
  if (response.status === 304 && cached) return previous;
  if (!response.ok) throw new Error('HTTP ' + response.status);

  const input = Buffer.from(await response.arrayBuffer());
  const file = createHash('sha256').update(input).digest('hex').slice(0, 32);
  const etag = response.headers.get('etag');
  if (cached && previous.file === file) return { ...previous, etag };
  const widths = [];
  for (const [size, quality, suffix] of [[1350, 80, '.o.webp'], [800, 76, '.o.sm.webp']]) {
    const { data, info } = await sharp(input, { animated: true })
      .autoOrient().resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true })
      .webp({ quality }).toBuffer({ resolveWithObject: true });
    await fs.writeFile(path.join(directory, file + suffix), data);
    widths.push(info.width);
  }
  return { file, full: widths[0], small: widths[1], etag };
}

async function publishedSources(project, key) {
  const sources = new Set();
  for (let offset = 0; ; offset += 500) {
    const url = new URL('/rest/v1/products', project);
    url.search = new URLSearchParams({ select: 'images,image_colors', active: 'is.true', order: 'id.asc', limit: 500, offset });
    const response = await fetch(url, { headers: { apikey: key }, signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error('Catalog HTTP ' + response.status);
    const rows = await response.json();
    if (!Array.isArray(rows) || (!offset && !rows.length)) throw new Error('Missing public catalog');
    for (const row of rows) for (const source of [...(row.images || []), ...(row.image_colors || []).map(tag => tag?.back).filter(Boolean)]) {
      if (sourceKey(source, project)) sources.add(source);
      else console.warn('Skipping photo outside supported public Storage paths.');
    }
    if (rows.length < 500) return [...sources].sort();
  }
}

async function main() {
  const config = await fs.readFile(path.join(root, 'assets/js/supabase-config.js'), 'utf8');
  const project = config.match(/url:\s*'([^']+)'/)[1];
  const key = config.match(/anonKey:\s*'([^']+)'/)[1];
  const saved = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  const sources = await publishedSources(project, key);
  const next = {};
  await fs.mkdir(imagesDir, { recursive: true });
  for (const source of sources) {
    const object = sourceKey(source, project);
    try {
      next[object] = await optimize(source, saved[object]);
    } catch (error) {
      // A broken upload should not hold up other products. Retry it next run.
      console.warn('Could not refresh ' + object + ': ' + error.message);
      if (saved[object]) next[object] = saved[object];
    }
  }
  const lines = Object.entries(next).map(([object, p]) =>
    '    ' + JSON.stringify([object, p.file, p.small, p.full]) + ',');
  const start = '    // BEGIN generated product photos';
  const end = '    // END generated product photos';
  const original = await fs.readFile(catalogPath, 'utf8');
  const a = original.indexOf(start), b = original.indexOf(end);
  if (a < 0 || b <= a) throw new Error('Missing photo map in catalog.js');
  await fs.writeFile(catalogPath, original.slice(0, a) + [start, ...lines, ''].join('\n') + original.slice(b));
  await fs.writeFile(manifestPath, JSON.stringify(next, null, 2) + '\n');
  console.log('Mapped ' + Object.keys(next).length + ' of ' + sources.length + ' published product photos.');
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { optimize, sourceKey };
