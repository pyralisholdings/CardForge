import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { buildPluginArchive } from './plugin-package-core.mjs';

if (process.argv.length > 3 || process.argv[2]?.startsWith('--')) throw new Error('Usage: node scripts/package-cardforge-contributor-plugin.mjs [output-directory]');
const result = await buildPluginArchive('contributor', 'production');
const dir = path.resolve(process.cwd(), process.argv[2] || 'dist/plugins');
await mkdir(dir, { recursive: true });
const target = path.join(dir, result.filename);
await writeFile(target, result.bytes);
process.stdout.write(target + '\n');
