import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const checkOnly = process.argv.includes('--check');
const productRoot = join(root, 'tests', 'product');
const infrastructureRoot = join(root, 'tests', 'infrastructure');

const walk = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
  const path = join(directory, entry.name);
  return entry.isDirectory() ? walk(path) : [path];
});

export const isTestDeclaration = (path) => /\.(?:test|spec)\.tsx?$/u.test(path);
const testFiles = (directory) => walk(directory).filter(isTestDeclaration);

const countDeclaredChecks = (source) => (
  source.match(/\b(?:it|test)(?:\.each(?:<[^>]+>)?\([^;]*?\))?\s*\(/gs)?.length ?? 0
);

const productDomains = [
  ['Billing & entitlements', /billing|entitlement|creator-pass|plan-management/],
  ['Identity & access', /account|auth|clerk|contributor|owner-access|server-cardforge-user|abuse-protection|openai-apps-challenge/],
  ['Desk, creation & rendering', /studio|desk|template|canvas|card|generator|generation|layer|element|focused-artifact|set-workspace|surface-return|text-|rich-text|artifact-contract|generated-gallery|creator-interaction|action-runtime/],
  ['Storage & projects', /project|browser-storage|workspace-revision|work-locations|library|zip-export|draft-retention|google-drive/],
  ['MCP & plugin', /mcp|plugin/],
  ['Pipeline & publication', /pipeline|roadmap|showcase|asset-registry|native-meta|new-template/],
  ['Public site & operations', /public|site-|sitemap|legal|business-identity|founder|marketing|analytics|email|social-share|structured-data/],
  ['Shared product boundaries', /.*/],
];

// File reads are allowed for binary fixtures or when the file itself is the public,
// legal, security, or repository contract under test. This explicit inventory keeps
// ordinary component/helper composition pins from quietly returning.
const sourceReaderContracts = [
  ['tests/product/workflows/website-updates.spec.ts', 'canonical application CSS compiled for actual release notes and Owner editor browser behavior; no implementation source-text assertions'],
  ['tests/product/workflows/managed-raster-authoring.spec.ts', 'canonical CSS and fonts for integrated Template editor/picker browser proof; no source-text assertions'],
  ['tests/product/workflows/library-context-review.spec.ts', 'canonical application CSS compiled by existing PostCSS/Tailwind for real component visual proof; no source-text assertions'],
  ['tests/product/workflows/saved-source-preview.spec.ts', 'canonical native source specimen and existing brand watermark browser pixels; no source-text assertions'],
  ['tests/product/workflows/studio-controls.spec.ts', 'canonical application CSS and bundled fonts for real Studio controls and exported pixel proof; no source-text assertions'],
  ['tests/product/workflows/style-review-render.spec.ts', 'canonical application CSS and bundled fonts for real component visual proof; no source-text assertions'],
  ['tests/product/workflows/library-template-identity.spec.ts', 'canonical application CSS compiled by existing PostCSS/Tailwind for real component visual proof; no source-text assertions'],
  ['tests/infrastructure/agent-efficiency.test.ts', 'repository command and routing contract'],
  ['tests/infrastructure/legacy-server-table-grants.test.ts', 'cross-migration least-privilege contract'],
  ['tests/infrastructure/pipeline-retention-batch-selection.test.ts', 'native SQL bounded-selection safety and liveness deployment contract; not database runtime proof'],
  ['tests/infrastructure/repository-security.test.ts', 'repository security and secret-hygiene contract'],
  ['tests/product/unit/api-validation.test.ts', 'published asset-metadata artifacts'],
  ['tests/product/unit/cardforge-plugin.test.ts', 'published plugin and submission artifacts'],
  ['tests/product/unit/cardforge-owner-plugin.test.ts', 'published Owner plugin package, endpoint separation, and manifest artifacts'],
  ['tests/product/unit/cardforge-preview-plugin.test.ts', 'derived private plugin artifacts, endpoint/credential isolation, deterministic archives and production immutability'],
  ['tests/product/unit/clerk-config.test.ts', 'Clerk middleware security configuration'],
  ['tests/product/unit/element-recipe-catalog.test.ts', 'published recipe catalog artifacts'],
  ['tests/product/unit/showcase-templates.test.ts', 'published showcase Template artifacts'],
  ['tests/product/unit/catalog-modernization.test.ts', 'published bootstrap classification, Template and portable Set artifacts'],
  ['tests/product/unit/pipeline-upload-submission.test.ts', 'binary font fixtures for behavioral upload validation; no implementation source reads'],
  ['tests/product/unit/bundled-font-provenance.test.ts', 'original bundled font binary and OFL notice identity evidence; no implementation source reads'],
  ['tests/product/unit/verified-font-candidates.test.ts', 'original local font/OFL fixtures for source verifier behavior; no implementation source reads'],
  ['tests/product/workflows/template-canvas-handoff.spec.ts', 'published official starter Set and Template assets used by the native package builder and browser installation flow'],
  ['tests/product/workflows/output-handoff.spec.ts', 'native synthetic browser handoff and downloaded PDF bytes; no implementation source-text assertions'],
  ['tests/product/workflows/output-artifacts.spec.ts', 'actual browser-downloaded PNG, ZIP, PDF and Tabletop output bytes; no implementation source reads'],
  ['tests/product/workflows/browser-workspace-recovery.spec.ts', 'native browser recovery downloads and verified package artwork; no implementation source reads'],
];

// This is a source-input inventory for the existing DI analyzer, not a second
// assertion extractor or redundancy evaluator. A definition is never execution.
export const collectVerificationSources = ({ root, ref = 'HEAD' }) => {
  const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  const revision = git('rev-parse', '--verify', `${ref}^{commit}`).toString().trim();
  const tree = git('rev-parse', `${revision}^{tree}`).toString().trim();
  const paths = git('ls-tree', '-r', '--name-only', '-z', revision).toString().split('\0').filter(Boolean).sort();
  const executionOwners = new Set([
    'package.json', 'vitest.config.ts', 'vitest.infrastructure.config.ts', 'vitest.setup.ts',
    'playwright.config.ts', 'playwright.hosted.config.ts',
  ]);
  const kindOf = (path) => {
    if (path.startsWith('tests/') && isTestDeclaration(path)) return 'test-declaration';
    if (path.startsWith('supabase/tests/') && path.endsWith('.sql')) return 'native-sql';
    if (path.startsWith('tests/') && path !== 'tests/README.md') return 'fixture-helper';
    if (/^\.github\/workflows\/[^/]+\.ya?ml$/u.test(path)) return 'workflow';
    // Scripted health, migration, contention, routing and artifact checks are
    // inputs too. Their semantics/execution ownership remain DI's responsibility.
    if (path.startsWith('scripts/')) return 'script-source';
    if (executionOwners.has(path)) return 'execution-owner';
    return null;
  };
  const laneOf = (path) => path.startsWith('tests/product/unit/') ? 'unit'
    : path.startsWith('tests/product/workflows/') ? 'browser'
      : path.startsWith('tests/product/hosted-smoke/') ? 'hosted'
        : path.startsWith('tests/infrastructure/') ? 'infrastructure' : null;
  const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const sources = paths.flatMap((path) => {
    const kind = kindOf(path);
    if (!kind) return [];
    const bytes = git('show', `${revision}:${path}`);
    const text = bytes.toString('utf8');
    const isText = !bytes.includes(0) && Buffer.from(text).equals(bytes);
    return [{
      sourceId: `repo:${path}`, path, kind, lane: kind === 'test-declaration' ? laneOf(path) : null,
      sha256: hash(bytes), byteLength: bytes.length,
      location: isText ? { startLine: 1, endLine: text.split(/\r?\n/u).length } : null,
      representation: isText ? 'utf8-source' : 'binary-fixture',
      evidence: 'source-definition-only',
      sourceReaderRationale: new Map(sourceReaderContracts).get(path) ?? null,
    }];
  });
  const count = (kind, lane) => sources.filter(source => source.kind === kind && (!lane || source.lane === lane)).length;
  const inventory = {
    version: 1,
    repositoryRevision: revision, repositoryTree: tree,
    collectorSha256: hash(readFileSync(new URL(import.meta.url))),
    scope: { roots: ['.github/workflows', 'scripts', 'supabase/tests', 'tests'], executionOwners: [...executionOwners].sort() },
    counts: { declarationFiles: count('test-declaration'), unit: count('test-declaration', 'unit'),
      browser: count('test-declaration', 'browser'), infrastructure: count('test-declaration', 'infrastructure'),
      hosted: count('test-declaration', 'hosted'), nativeSql: count('native-sql'),
      fixturesAndHelpers: count('fixture-helper'), workflows: count('workflow'), scriptSources: count('script-source'), executionOwners: count('execution-owner') },
    sources,
    interpretation: {
      claimsAndAssertions: 'Owned by the canonical DI analyzer; not inferred from names, file counts, matchers or lanes.',
      execution: 'Not observed by this source inventory. Runner configuration, fixtures and source-reader rationales are inputs, not execution receipts.',
      redundancy: 'Not evaluated. No deletion, equivalence or replacement eligibility follows from inventory membership.',
      sourceReaderRationales: 'Existing file-level classifications; they do not classify every assertion in a mixed file.',
    },
  };
  return { ...inventory, inventorySha256: hash(JSON.stringify(inventory)) };
};

const summarize = (files, classify) => {
  const rows = new Map();
  for (const path of files) {
    const source = readFileSync(path, 'utf8');
    const key = classify(path);
    const current = rows.get(key) ?? { files: 0, checks: 0, lines: 0 };
    current.files += 1;
    current.checks += countDeclaredChecks(source);
    current.lines += source.split(/\r?\n/).length;
    rows.set(key, current);
  }
  return rows;
};

const classifyProduct = (path) => {
  const name = relative(productRoot, path).replaceAll('\\', '/').toLowerCase();
  if (name.startsWith('workflows/')) return 'Browser workflows';
  if (name.startsWith('hosted-smoke/')) return 'Hosted smoke';
  return productDomains.find(([, pattern]) => pattern.test(name))?.[0] ?? 'Shared product boundaries';
};

const main = () => {
if (process.argv.includes('--json')) {
  const refIndex = process.argv.indexOf('--ref');
  if (refIndex >= 0 && !process.argv[refIndex + 1]) throw new Error('--ref requires a Git revision.');
  console.log(JSON.stringify(collectVerificationSources({ root, ref: refIndex < 0 ? 'HEAD' : process.argv[refIndex + 1] }), null, 2));
  return;
}
const allFiles = [...testFiles(productRoot), ...testFiles(infrastructureRoot)];

if (!checkOnly) {
  const product = summarize(testFiles(productRoot), classifyProduct);
  const infrastructure = summarize(testFiles(infrastructureRoot), () => 'Infrastructure guardrails');
  const rows = [...product, ...infrastructure];
  const totals = rows.reduce((sum, [, row]) => ({
    files: sum.files + row.files,
    checks: sum.checks + row.checks,
    lines: sum.lines + row.lines,
  }), { files: 0, checks: 0, lines: 0 });

  const width = Math.max(...rows.map(([name]) => name.length), 'Lane / domain'.length);
  console.log(`${'Lane / domain'.padEnd(width)}  Files  Checks  Lines`);
  console.log(`${'-'.repeat(width)}  -----  ------  -----`);
  for (const [name, row] of rows) {
    console.log(`${name.padEnd(width)}  ${String(row.files).padStart(5)}  ${String(row.checks).padStart(6)}  ${String(row.lines).padStart(5)}`);
  }
  console.log(`${'-'.repeat(width)}  -----  ------  -----`);
  console.log(`${'Total'.padEnd(width)}  ${String(totals.files).padStart(5)}  ${String(totals.checks).padStart(6)}  ${String(totals.lines).padStart(5)}`);
  console.log('\nChecks are declared test blocks; parameterized rows may expand to more runtime tests.');
}

const sourceReadingFiles = allFiles
  .filter((path) => /\breadFile(?:Sync)?\s*\(/u.test(readFileSync(path, 'utf8')))
  .map((path) => relative(root, path).replaceAll('\\', '/'))
  .sort();
const classifications = new Map(sourceReaderContracts);
const unclassified = sourceReadingFiles.filter((path) => !classifications.has(path));
const staleClassifications = sourceReaderContracts.filter(([path]) => !sourceReadingFiles.includes(path));

if (!checkOnly) {
  console.log(`\nSource-reading contract files (${sourceReadingFiles.length})`);
  for (const path of sourceReadingFiles) {
    console.log(`- ${path}: ${classifications.get(path) ?? 'UNCLASSIFIED'}`);
  }
}

if (unclassified.length > 0 || staleClassifications.length > 0) {
  if (unclassified.length > 0) console.error(`\nUnclassified source-reading tests: ${unclassified.join(', ')}`);
  if (staleClassifications.length > 0) {
    console.error(`Stale source-reader classifications: ${staleClassifications.map(([path]) => path).join(', ')}`);
  }
  process.exitCode = 1;
} else if (checkOnly) {
  console.log(`Test inventory passed (${allFiles.length} files; ${sourceReadingFiles.length} classified source readers).`);
}
};

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main();
