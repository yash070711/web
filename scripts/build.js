import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

await fs.rm(DIST, { recursive: true, force: true });
await fs.mkdir(DIST, { recursive: true });

for (const item of ['server.js', 'package.json', 'README.md', 'public', 'database']) {
  await fs.cp(path.join(ROOT, item), path.join(DIST, item), { recursive: true });
}

console.log(`Build complete: ${DIST}\nRun with: cd dist && node server.js`);
