import { buildSync } from 'esbuild';
import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readFileSync } from 'node:fs';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';
import tailwindConfig from '../../../tailwind.config';
const bundle = buildSync({ entryPoints: ['tests/product/fixtures/libraryContextReview.tsx'], bundle: true, minify: true, keepNames: true, platform: 'browser', format: 'iife', write: false,
  outfile: join(tmpdir(), 'library-context-review.js'), define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_RUNTIME': '"browser"', 'process.env': '{}' } });
const appCss = postcss([tailwindcss(tailwindConfig)]).process((readFileSync('src/app/cardforgePresentation.css', 'utf8') + readFileSync('src/app/globals.css', 'utf8')).replace(/@import ['"]([^'"]+)['"];?/g, (_, path: string) => readFileSync(join('src/app', path), 'utf8')), { from: 'src/app/globals.css' });
async function mount(page: import('@playwright/test').Page, query = '') {
  const mutations: string[] = []; const errors: string[] = [];
  page.on('pageerror', error => { errors.push(error.message); console.error('LIBRARY_FIXTURE_ERROR', error.message); });
  await page.route('**/*', route => {
    if (route.request().method() !== 'GET') mutations.push(`${route.request().method()} ${route.request().url()}`);
    if (route.request().url().includes('/__library-context-proof')) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><style>*{box-sizing:border-box}body{margin:0;background:#111;color:#eee}button,input,select,textarea{font:inherit}</style></head><body></body></html>' });
    return route.abort();
  });
  await page.goto(`/__library-context-proof${query}`);
  await page.addStyleTag({ content: (await appCss).css });
  for (const file of bundle.outputFiles.filter(f => f.path.endsWith('.css'))) await page.addStyleTag({ content: file.text });
  await page.addScriptTag({ content: bundle.outputFiles.find(f => f.path.endsWith('.js'))!.text });
  return { mutations, errors };
}
test('Drive location Delete identifies only the selected provider copy', async ({ page }) => {
  const evidence = await mount(page, '?storageContentsProof=1');
  await page.getByRole('button', { name: 'Google Drive Google Drive' }).click();
  const contents = page.getByRole('region', { name: 'Google Drive project folder contents' });
  await expect(contents.getByText('Original Drive File.cardforge', { exact: true })).toBeVisible();
  await expect(contents.getByRole('button', { name: 'Move Disposable linked Set' })).toHaveCount(0);
  await contents.getByRole('button', { name: 'Delete Original Drive File.cardforge from Google Drive' }).click();
  const confirmation = page.getByRole('alertdialog');
  await expect(confirmation).toContainText('Original Drive File.cardforge');
  await expect(confirmation.getByRole('checkbox', { name: /Google Drive:.*Original Drive File/ })).not.toBeChecked();
  await expect(confirmation.getByRole('checkbox', { name: /Browser storage:.*Disposable linked Set/ })).not.toBeChecked();
  await expect(confirmation.getByRole('button', { name: 'Delete selected copies' })).toBeDisabled();
  await confirmation.getByRole('checkbox', { name: /Google Drive:.*Original Drive File/ }).check();
  await expect(confirmation.getByRole('checkbox', { name: /Browser storage:.*Disposable linked Set/ })).not.toBeChecked();
  await expect(confirmation.getByRole('button', { name: 'Delete selected copies' })).toBeEnabled();
  await confirmation.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: /Browser storage/ }).click();
  const device = page.getByRole('region', { name: 'Browser storage contents' });
  await device.getByRole('button', { name: 'Move Disposable linked Set' }).click();
  const move = page.getByRole('dialog', { name: 'Move Disposable linked Set' });
  await expect(move.getByRole('button', { name: 'Move here' })).toBeVisible();
  await expect(move.getByRole('button', { name: /Copy here|Save changes/ })).toHaveCount(0);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

test('linked Drive location offers an independent copy without a conflict first', async ({ page }) => {
  const evidence = await mount(page, '?linkedLocationProof=1');
  const dialog = page.getByRole('dialog', { name: 'Save & move Disposable linked Set' });
  await expect(dialog.getByRole('button', { name: 'Save changes' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Save as new' })).toBeVisible();
  expect(evidence.mutations).toEqual([]);
  expect(evidence.errors).toEqual([]);
});

test('linked Drive location keeps independent copy available when its baseline is unknown', async ({ page }) => {
  const evidence = await mount(page, '?linkedLocationProof=1&missingBaseline=1');
  const dialog = page.getByRole('dialog', { name: 'Save & move Disposable linked Set' });
  await expect(dialog.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Save as new' })).toBeEnabled();
  expect(evidence.mutations).toEqual([]);
  expect(evidence.errors).toEqual([]);
});
for (const mode of ['unknown', 'confirmed', 'changed'] as const) test(`Drive disconnect review ${mode} preserves provider boundary`, async ({ page }) => {
  const evidence = await mount(page, `?disconnectProof=${mode}`);
  page.on('dialog', dialog => void dialog.accept());
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click();
  const notice = page.getByRole('alert').filter({ has: page.getByRole('link', { name: 'third-party access' }) });
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: 'Check original connection' }).click();
  if (mode === 'changed') {
    await expect(notice.getByRole('status')).toContainText('newer CardForge connection');
    await expect(notice.getByRole('button', { name: 'Remove CardForge connection only' })).toHaveCount(0);
    await notice.getByRole('button', { name: 'Keep newer connection' }).click();
  } else {
    const remove = notice.getByRole('button', { name: 'Remove CardForge connection only' });
    if (mode === 'unknown') {
      await expect(notice.getByRole('status')).toContainText('cannot confirm whether Google revoked access');
      await expect(remove).toBeDisabled();
      await notice.getByRole('checkbox').check();
    } else await expect(notice.getByRole('status')).toContainText('Google confirmed');
    await remove.click();
  }
  await expect(notice).toHaveCount(0);
  const requests = await page.evaluate(() => (window as typeof window & { libraryRequests: { method: string; body?: string }[] }).libraryRequests);
  expect(requests.filter(request => request.method === 'DELETE')).toHaveLength(1);
  const removals = requests.filter(request => request.method === 'POST' && request.body?.includes('remove_connection_only'));
  expect(removals).toHaveLength(mode === 'changed' ? 0 : 1);
  if (removals.length) expect(JSON.parse(removals[0]!.body!).acknowledged).toBe(true);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});
test('Drive disconnect keep choice preserves the review and prevents another revoke', async ({ page }) => {
  await mount(page, '?disconnectProof=unknown');
  page.on('dialog', dialog => void dialog.accept());
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click();
  const notice = page.getByRole('alert').filter({ has: page.getByRole('link', { name: 'third-party access' }) });
  await notice.getByRole('button', { name: 'Check original connection' }).click();
  await notice.getByRole('button', { name: 'Keep connection', exact: true }).click();
  await expect(page.getByText('You kept the connection.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Disconnect', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Review earlier disconnect' }).click();
  await expect(notice).toBeVisible();
  const requests = await page.evaluate(() => (window as typeof window & { libraryRequests: { method: string; body?: string }[] }).libraryRequests);
  expect(requests.filter(request => request.method === 'DELETE')).toHaveLength(1);
  expect(requests.filter(request => request.body?.includes('remove_connection_only'))).toHaveLength(0);
});
for (const width of [390, 1440]) test(`@golden @preview Library exact governance, revision entry and close at ${width}px`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 900 }); const evidence = await mount(page);
  await page.getByRole('button', { name: 'Review & manage', exact: true }).click();
  await expect(page.getByLabel('Exact revision governance')).toBeVisible();
  await expect(page.getByText('Synthetic material revision one', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Newer revision must not replace selection', { exact: true })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('focused.png') });
  await info.attach('focused-selected-revision', { path: info.outputPath('focused.png'), contentType: 'image/png' });
  const panel = page.getByLabel('Exact revision governance');
  const bounds = await panel.boundingBox(); expect(bounds!.width).toBeGreaterThan(100); expect(bounds!.x).toBeGreaterThanOrEqual(0); expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width + 1);
  expect(await panel.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await page.getByRole('button', { name: 'Revise existing', exact: true }).click();
  await expect(page.getByLabel('Revision appearance preview')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit revision for review' })).toBeDisabled();
  await page.getByRole('button', { name: 'Close Pipeline tool', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Review & manage', exact: true })).toBeFocused();
  await expect(page.getByRole('textbox', { name: 'Library search' })).toHaveValue('material');
  await page.getByRole('button', { name: 'Pipeline operations', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Pipeline rules' })).toBeVisible();
  await page.getByRole('button', { name: 'Close Pipeline tool', exact: true }).click();
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});
for (const condition of ['missing', 'stale', 'historical']) test(`@golden @preview Library blocks ${condition} exact selection without substitution`, async ({ page }) => {
  const evidence = await mount(page, `?${condition}=1`);
  await page.getByRole('button', { name: 'Review & manage', exact: true }).click();
  if (condition === 'historical') {
    await page.getByRole('button', { name: 'Revise existing', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('not the current published base');
    await expect(page.getByLabel('Revision appearance preview')).toHaveCount(0);
  } else {
    await expect(page.getByRole('region', { name: 'Isolated Library composition' }).getByText(/no other revision was substituted/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Manage', exact: true })).toHaveCount(0);
  }
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

for (const mode of ['revision', 'global']) test(`@golden Library ${mode} edits require explicit discard and cancel retains edits`, async ({ page }) => {
  const evidence = await mount(page);
  if (mode === 'revision') {
    await page.getByRole('button', { name: 'Review & manage', exact: true }).click();
    await page.getByRole('button', { name: 'Revise existing', exact: true }).click();
    await page.getByRole('button', { name: 'Color #ebd39f', exact: true }).click();
    await page.getByTitle('Hex color value').fill('#123456');
    await page.getByTitle('Hex color value').press('Tab');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Submit revision for review' })).toBeEnabled();
  } else {
    await page.getByRole('button', { name: 'Pipeline operations', exact: true }).click();
    await page.getByRole('tab', { name: 'Pipeline rules' }).click();
    await page.getByRole('button', { name: 'Solo owner review' }).click();
  }
  await page.getByRole('button', { name: 'Close Pipeline tool', exact: true }).click();
  await expect(page.getByRole('alertdialog', { name: 'Unsaved changes' })).toBeVisible();
  await page.getByRole('button', { name: 'Keep editing', exact: true }).click();
  if (mode === 'revision') await expect(page.getByRole('button', { name: 'Color #123456', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close Pipeline tool', exact: true }).click();
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  await expect(page.getByRole('button', { name: mode === 'global' ? 'Pipeline operations' : 'Review & manage', exact: true })).toBeFocused();
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

test('@golden Library Template revision prepares only a separate local draft with exact base pins', async ({ page }) => {
  const evidence = await mount(page, '?template=1');
  await page.getByRole('button', { name: 'Prepare local review draft in Design' }).click();
  const draft = JSON.parse((await page.getByTestId('local-template-draft').textContent())!);
  expect(draft.id).toMatch(/^template-review-/);
  expect(draft.templateLineageId).toBe('20000000-0000-4000-8000-000000000001');
  expect(draft.templatePipelineContext.expectedBase).toMatchObject({ assetId: 'synthetic-material', parentSubmissionId: '10000000-0000-4000-8000-000000000001', baseRevisionNumber: 1 });
  expect(draft.templateRegistryStatus).toBe('draft');
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

for (const changed of [false, true]) test(`@golden Published Library checks registry publication epoch (changed=${changed})`, async ({ page }) => {
  const evidence = await mount(page, `?published=1${changed ? '&publicationChanged=1' : ''}`);
  await page.getByRole('button', { name: 'Review & manage', exact: true }).click();
  if (changed) {
    await expect(page.getByRole('region', { name: 'Isolated Library composition' }).getByText(/selected catalog publication changed/)).toBeVisible();
    await expect(page.getByLabel('Exact revision governance')).toHaveCount(0);
  } else {
    await expect(page.getByLabel('Exact revision governance')).toBeVisible();
    await page.getByRole('button', { name: 'Revise existing', exact: true }).click();
    await expect(page.getByLabel('Revision appearance preview')).toBeVisible();
  }
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

for (const stale of [false, true]) test(`@golden Focused media revision compares selected base before adoption (stale=${stale})`, async ({ page }) => {
  const evidence = await mount(page, `?media=1${stale ? '&mediaStale=1' : ''}`);
  await page.getByRole('button', { name: 'Review & manage', exact: true }).click();
  await page.getByRole('button', { name: 'Manage', exact: true }).click();
  await page.getByRole('button', { name: 'Prepare presentation revision' }).click();
  const media = page.getByRole('region', { name: 'Media presentation revision' });
  if (stale) {
    await expect(media.getByRole('alert')).toContainText('no newer base was adopted');
    await expect(page.getByLabel('Candidate tile mode')).toHaveCount(0);
  } else await expect(page.getByLabel('Candidate tile mode')).toBeVisible();
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

for (const outcome of ['success', 'uncertain', 'uncertainRetry', 'busy']) test(`@golden Style revision synthetic ${outcome} retains attempt until receipt and guards close`, async ({ page }) => {
  const evidence = await mount(page, `?submit=${outcome}`);
  await page.getByRole('button', { name: 'Review & manage', exact: true }).click();
  await page.getByRole('button', { name: 'Revise existing', exact: true }).click();
  await page.getByRole('button', { name: 'Color #ebd39f', exact: true }).click();
  await page.getByTitle('Hex color value').fill('#123456');
  await page.getByTitle('Hex color value').press('Tab'); await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Submit revision for review' }).click();
  if (outcome !== 'success') {
    if (outcome.startsWith('uncertain')) await expect(page.getByRole('alert')).toContainText('may have succeeded');
    else await expect(page.getByRole('button', { name: 'Submitting…' })).toBeDisabled();
    await page.getByRole('button', { name: 'Close Pipeline tool', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'pending or unconfirmed' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Discard changes', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Leave Library', exact: true }).evaluate((button: HTMLButtonElement) => button.click());
    await expect(page.getByRole('button', { name: 'Discard and continue', exact: true })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Revise selected published artifact' })).toBeVisible();
    if (outcome.startsWith('uncertain')) {
      await page.getByRole('button', { name: 'Check submission outcome' }).click();
      if (outcome === 'uncertainRetry') {
        await expect(page.getByRole('alert')).toContainText('does not prove');
        await page.getByRole('button', { name: 'Close Pipeline tool', exact: true }).click();
        await expect(page.getByRole('button', { name: 'Discard changes', exact: true })).toHaveCount(0);
        await page.getByRole('button', { name: 'Confirm same submission attempt' }).click();
      }
    }
    else await page.evaluate(() => (window as typeof window & { releaseStylePost: () => void }).releaseStylePost());
  }
  await expect(page.getByRole('status').filter({ hasText: 'Revision 2 submitted' })).toBeVisible();
  const requests = await page.evaluate(() => (window as typeof window & { libraryRequests: { url: string; method: string; body?: string }[] }).libraryRequests);
  const posts = requests.filter(r => r.method === 'POST'); expect(posts).toHaveLength(outcome === 'uncertainRetry' ? 2 : 1);
  if (outcome === 'uncertainRetry') expect(posts[1].body).toBe(posts[0].body);
  const attempt = JSON.parse(posts[0].body!); expect(attempt.style.appearance.material.baseColor).toBe('#123456');
  if (outcome.startsWith('uncertain')) expect(requests.some(r => r.method === 'GET' && r.url.includes(`submissionKey=${attempt.submissionKey}`))).toBe(true);
  await page.getByRole('button', { name: 'Close Pipeline tool', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Review & manage', exact: true })).toBeFocused();
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

for (const width of [390, 1440]) test(`@golden Library reviews an exact unpublished upload at ${width}px`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 900 });
  const evidence = await mount(page, '?upload=1');
  await page.getByRole('button', { name: 'Review & manage', exact: true }).click();
  const panel = page.getByLabel('Exact revision governance');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('Synthetic fresh SVG upload');
  await expect(panel).toContainText('Not yet cataloged');
  await expect(panel).toContainText('Selected revision unassigned');
  await expect(panel).not.toContainText('Newer revision must not replace selection');
  await expect(panel.getByRole('button', { name: 'Revise existing', exact: true })).toBeDisabled();
  await expect(panel).toContainText('Revision editing starts from the current published base');
  await page.screenshot({ path: info.outputPath('unpublished-upload.png'), animations: 'disabled' });
  await info.attach('exact-unpublished-upload', { path: info.outputPath('unpublished-upload.png'), contentType: 'image/png' });
  await page.getByRole('button', { name: 'Close Pipeline tool', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Review & manage', exact: true })).toBeFocused();
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

for (const width of [390, 1440]) test(`@golden Library revision discovery and exact page return at ${width}px`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 900 }); const evidence = await mount(page, '?queue=1');
  const collection = page.getByLabel('pipeline Library objects');
  await expect(collection.locator('article')).toHaveCount(14);
  await page.getByLabel('Pipeline discovery mode').selectOption('revisions');
  await expect(collection.locator('article')).toHaveCount(12);
  await expect(page.getByRole('status')).toContainText('15 matching revisions');
  const firstIds = await collection.locator('button[id^="library-object-"]').evaluateAll(nodes => nodes.map(node => node.id));
  await page.getByRole('button', { name: 'Next revisions' }).click();
  await expect(collection.locator('article')).toHaveCount(3);
  const secondIds = await collection.locator('button[id^="library-object-"]').evaluateAll(nodes => nodes.map(node => node.id));
  expect(new Set([...firstIds, ...secondIds]).size).toBe(15);
  const exact = page.locator('[id="library-object-pipeline:submission:10000000-0000-4000-8000-000000000015"]');
  await exact.dblclick();
  await expect(page.getByLabel('Exact revision governance')).toContainText('Material 15');
  await page.getByRole('button', { name: 'Close revision review' }).click();
  await expect(exact).toBeFocused();
  await expect(page.getByRole('status')).toContainText('Page 2 of 2');
  for (const query of ['Shared material', 'emerald correction', 'Candidate Author', 'synthetic-material']) {
    await page.getByRole('textbox', { name: 'Search Library' }).fill(query);
    await expect(page.getByRole('status')).toContainText('Page 1');
    await expect(collection.locator('article')).toHaveCount(query === 'Shared material' ? 2 : query === 'synthetic-material' ? 12 : 1);
  }
  await page.getByRole('textbox', { name: 'Search Library' }).fill('Shared material');
  await page.getByLabel('Revision type').selectOption('elementPresets');
  await page.getByLabel('Revision status').selectOption('publish_candidate');
  await expect(collection.locator('article')).toHaveCount(1);
  await expect(collection).toContainText('Revision 3');
  await expect(collection).toContainText('Candidate Author');
  const preview = collection.locator('[aria-label="Shared material style preview"]');
  await expect(preview).toBeVisible();
  const bounds = await preview.boundingBox(); expect(bounds!.width).toBeGreaterThan(20); expect(bounds!.height).toBeGreaterThan(20);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await info.attach('revision-queue-candidate', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  await page.getByLabel('Revision type').selectOption('icons');
  await expect(collection).toHaveCount(0);
  await page.getByLabel('Revision type').selectOption('elementPresets');
  await expect(collection.locator('article')).toHaveCount(1);
  await page.getByLabel('Revision status').selectOption('published');
  await expect(collection).toContainText('Revision 2');
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});
for (const role of ['contributor', 'signedOut']) test(`@golden Library revision inventory remains Owner-only for ${role}`, async ({ page }) => {
  const evidence = await mount(page, `?queue=1&${role}=1`);
  await expect(page.getByLabel('Pipeline discovery mode')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { libraryRequests: unknown[] }).libraryRequests)).toEqual([]);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

for (const condition of ['catalogMissing', 'catalogLoading', 'catalogFailure']) test(`@golden Library revision selection waits for publication identity: ${condition}`, async ({ page }) => {
  const evidence = await mount(page, `?queueActual=1&scope=pipeline&${condition}=1`);
  await page.getByLabel('Pipeline discovery mode').selectOption('revisions');
  await expect(page.getByLabel('pipeline Library objects')).toHaveCount(0);
  if (condition === 'catalogFailure') await expect(page.getByText(/Catalog unavailable/)).toBeVisible();
  else await expect(page.getByLabel('Pipeline discovery').getByRole('status')).toContainText('Loading revisions');
  expect(await page.evaluate(() => (window as unknown as { libraryRequests: unknown[] }).libraryRequests)).toEqual([]);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});


test('@golden actual Library keeps revision context through dirty close and clears changed-page detail', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const evidence = await mount(page, '?queueActual=1&scope=pipeline');
  await page.getByLabel('Pipeline discovery mode').selectOption('revisions');
  await page.locator('#library-global-search').fill('material');
  const collection = page.getByLabel('pipeline Library objects');
  await expect(collection.locator('article')).toHaveCount(12);
  await page.getByRole('button', { name: 'Next revisions' }).click();
  await expect(collection.locator('article')).toHaveCount(3);
  const selected = page.locator('[id="library-object-pipeline:submission:10000000-0000-4000-8000-000000000015"]');
  await selected.dblclick();
  await expect(page.getByLabel('Details for Material 15', { exact: true })).toBeVisible();
  await page.getByLabel('Revision status').selectOption('publish_candidate');
  await expect(page.getByLabel('Details for Material 15', { exact: true })).toHaveCount(0);
  await expect(collection.locator('article')).toHaveCount(1);
  await page.getByLabel('Revision status').selectOption('all');
  await page.getByRole('button', { name: 'Next revisions' }).click();
  await selected.dblclick();
  const surface = page.locator('[aria-label="CardForge Library"] main[data-scene-viewport]');
  const beforeScroll = await surface.evaluate(node => { node.scrollTop = Math.min(50, node.scrollHeight - node.clientHeight); return node.scrollTop; });
  const review = page.getByRole('button', { name: 'Review & manage', exact: true }).first();
  const reviewTrigger = await review.elementHandle();
  expect(reviewTrigger).not.toBeNull();
  await review.click();
  await expect(page.getByLabel('Exact revision governance')).toContainText('Material 15');
  await page.getByRole('button', { name: 'Manage', exact: true }).click();
  // React synchronizes textarea.defaultValue with its controlled value. The
  // wrapping label's textContent then includes the note, so an exact getByLabel
  // stops matching even while the same editor and value remain mounted.
  const decisionNote = page.getByLabel('Exact revision governance').locator('label')
    .filter({ hasText: /^\s*Decision note/ }).locator('textarea');
  await expect(decisionNote).toHaveCount(1);
  await decisionNote.fill('Local unsaved review note');
  await expect(decisionNote).toHaveValue('Local unsaved review note');
  for (const name of ['Pipeline discovery mode', 'Revision status', 'Revision type']) await expect(page.getByLabel(name, { exact: true })).toBeDisabled();
  await expect(page.locator('#library-global-search')).toHaveCount(0);
  await page.getByRole('button', { name: 'Close Pipeline tool', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toContainText('Discard unsaved changes?');
  await page.getByRole('button', { name: 'Keep editing', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(decisionNote).toHaveValue('Local unsaved review note');
  await page.getByRole('button', { name: 'Close Pipeline tool', exact: true }).click();
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  await expect(page.getByLabel('Exact revision governance')).toHaveCount(0);
  await expect(page.getByLabel('Pipeline discovery').getByRole('status')).toContainText('Page 2 of 2');
  await expect(page.getByLabel('Revision status', { exact: true })).toHaveValue('all');
  await expect(page.locator('#library-global-search')).toHaveValue('material');
  // The command-band trigger survives the tool transition. Restore that exact
  // trigger, falling back to the selected row only if the opener was removed.
  const selectedId = await selected.getAttribute('id');
  await expect.poll(() => reviewTrigger!.evaluate((trigger, fallbackId) => {
    const expected = trigger.isConnected ? trigger : document.getElementById(fallbackId!);
    return expected !== null && document.activeElement === expected;
  }, selectedId)).toBe(true);
  const focusEvidence = await reviewTrigger!.evaluate(trigger => ({
    openerConnected: trigger.isConnected,
    activeId: document.activeElement?.id,
    activeAction: document.activeElement?.getAttribute('data-environment-action'),
    activeText: document.activeElement?.textContent,
    restoredOriginalTrigger: document.activeElement === trigger,
  }));
  console.log('LIBRARY_RETURN_FOCUS', JSON.stringify(focusEvidence));
  await info.attach('actual-library-return-focus', { body: JSON.stringify(focusEvidence), contentType: 'application/json' });
  await expect.poll(() => surface.evaluate(node => node.scrollTop)).toBe(beforeScroll);
  await expect(page.getByLabel('Details for Material 15', { exact: true })).toBeVisible();
  await info.attach('actual-library-return-context', { body: await page.screenshot(), contentType: 'image/png' });
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});


for (const width of [390, 1440]) for (const missing of [false, true]) test(`@golden historical Template keeps source and publication labels (missing=${missing}) at ${width}px`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 900 });
  const evidence = await mount(page, `?queueActual=1&scope=pipeline&historyTemplate=1${missing ? '&missingHistory=1' : ''}`);
  await page.getByLabel('Pipeline discovery mode').selectOption('revisions');
  await page.getByRole('button', { name: 'Next revisions' }).click();
  await page.locator('[id="library-object-pipeline:submission:10000000-0000-4000-8000-000000000015"]').dblclick();
  const history = page.getByLabel('Pipeline review details');
  await expect(history.getByText('History', { exact: true })).toBeVisible();
  await expect(history.getByText('Live', { exact: true })).toHaveCount(0);
  const reviewAction = history.getByRole('button', { name: 'Review & manage Revision 1', exact: true });
  await reviewAction.scrollIntoViewIfNeeded();
  const geometry = await reviewAction.evaluate(button => {
    const bounds = button.getBoundingClientRect();
    const summary = [...button.closest('li')!.querySelectorAll('summary')].find(node => node.textContent === 'Trash & recovery options')!;
    const recovery = summary.getBoundingClientRect();
    const hit = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    return { action: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height },
      recovery: { x: recovery.x, y: recovery.y, width: recovery.width, height: recovery.height },
      hit: hit?.textContent, reachable: hit === button || button.contains(hit) };
  });
  await info.attach('revision-recovery-pointer-geometry', { body: JSON.stringify(geometry), contentType: 'application/json' });
  expect(geometry.reachable).toBe(true);
  const recoverySummary = reviewAction.locator('xpath=ancestor::li[1]').getByText('Trash & recovery options', { exact: true });
  await recoverySummary.click();
  await expect(reviewAction.locator('xpath=ancestor::li[1]').getByRole('button', { name: 'Inspect revision recovery' })).toBeVisible();
  await recoverySummary.click();
  await reviewAction.click();
  const review = page.getByLabel('Exact revision governance');
  await expect(review).toContainText('10000000-0000-4000-8000-000000000015');
  await expect(review.getByText('Current live catalog payload', { exact: false })).toHaveCount(0);
  await expect(review.getByText('This submission has been published. Its status does not identify the current catalog revision.')).toBeVisible();
  await expect(review.getByText('Published through automatic ranking. Current catalog availability depends on the active publication.')).toBeVisible();
  await expect(review.getByText(/Live in the shared library|Currently available through/)).toHaveCount(0);
  if (missing) {
    await expect(review.getByText('Exact selected Template source is unavailable; no current revision was substituted.').first()).toBeVisible();
    await expect(review.getByRole('button', { name: 'Open test copy in Output' })).toHaveCount(0);
  } else {
    await expect(review.getByText('Selected historical revision 1', { exact: true })).toBeVisible();
    await expect(review.getByText('Exact submitted payload', { exact: false })).toContainText('10000000-0000-4000-8000-000000000015');
    await expect(review.getByRole('button', { name: 'Open test copy in Output' })).toBeVisible();
    const colorCount = await review.evaluate(node => Array.from(node.querySelectorAll('*')).filter(e => getComputedStyle(e).backgroundColor === 'rgb(0, 255, 0)').length);
    expect(colorCount).toBeGreaterThan(0);
    expect(await review.evaluate(node => Array.from(node.querySelectorAll('*')).some(e => getComputedStyle(e).backgroundColor === 'rgb(0, 0, 255)'))).toBe(false);
  }
  await info.attach('historical-template-source', { body: await page.screenshot(), contentType: 'image/png' });
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

for (const example of [false, true]) test(`@golden exact review uses the Template ${example ? 'authored example' : 'field default'}`, async ({ page }) => {
  const evidence = await mount(page, `?queueActual=1&scope=pipeline&historyTemplate=1&reviewDefaults=1${example ? '&reviewExample=1' : ''}`);
  await page.getByLabel('Pipeline discovery mode').selectOption('revisions');
  await page.getByRole('button', { name: 'Next revisions' }).click();
  await page.locator('[id="library-object-pipeline:submission:10000000-0000-4000-8000-000000000015"]').dblclick();
  await page.getByRole('button', { name: 'Review & manage Revision 1', exact: true }).click();
  const review = page.getByLabel('Exact revision governance');
  await expect(review).toContainText('10000000-0000-4000-8000-000000000015');
  await expect(review.getByText(example ? 'Authored review example' : 'Corrected review default', { exact: true })).toBeVisible();
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

for (const mode of ['shared', 'blank', 'override'] as const) test(`@golden exact review preserves ${mode} scoped examples`, async ({ page }) => {
  const evidence = await mount(page, `?queueActual=1&scope=pipeline&historyTemplate=1&reviewDefaults=1&reviewScoped=1${mode === 'blank' ? '&reviewBlank=1' : mode === 'override' ? '&reviewScopedOverride=1' : ''}`);
  await page.getByLabel('Pipeline discovery mode').selectOption('revisions');
  await page.getByRole('button', { name: 'Next revisions' }).click();
  await page.locator('[id="library-object-pipeline:submission:10000000-0000-4000-8000-000000000015"]').dblclick();
  await page.getByRole('button', { name: 'Review & manage Revision 1', exact: true }).click();
  const review = page.getByLabel('Exact revision governance');
  await expect(review).toContainText('10000000-0000-4000-8000-000000000015');
  await expect(review.getByText('Corrected review default', { exact: true })).toHaveCount(0);
  await expect(review.getByText('Second review default', { exact: true })).toHaveCount(0);
  await expect(review.getByText('Shared review example', { exact: true })).toHaveCount(mode === 'shared' ? 2 : mode === 'override' ? 1 : 0);
  await expect(review.getByText('Scoped review example', { exact: true })).toHaveCount(mode === 'override' ? 1 : 0);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

test('Library opens a saved historical Template test copy in normal Output', async ({ page }) => {
  const evidence = await mount(page, '?queueActual=1&scope=pipeline&historyTemplate=1&templateOutput=1');
  await page.evaluate(async () => { await (window as unknown as { templateOutputReady: Promise<void> }).templateOutputReady; });
  await page.getByLabel('Pipeline discovery mode').selectOption('revisions');
  await page.getByRole('button', { name: 'Next revisions' }).click();
  await page.locator('[id="library-object-pipeline:submission:10000000-0000-4000-8000-000000000015"]').dblclick();
  await page.getByRole('button', { name: 'Review & manage Revision 1', exact: true }).click();
  await page.getByRole('button', { name: 'Open test copy in Output' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { libraryNavigations: string[] }).libraryNavigations)).not.toEqual([]);
  const result = await page.evaluate(() => {
    const w = window as unknown as { libraryNavigations: string[]; templateOutputState: () => { activeCardSet: { id: string; name: string }; storedCards: { setId: string }[] } };
    const state = w.templateOutputState();
    return { navigations: w.libraryNavigations, set: state.activeCardSet, cards: state.storedCards.filter(card => card.setId === state.activeCardSet?.id).length };
  });
  expect(result.set.name).toContain('Historical green Template');
  expect(result.cards).toBe(1);
  expect(result.navigations.at(-1)).toContain('tool=output');
  expect(result.navigations.at(-1)).toContain(encodeURIComponent(result.set.id));
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

test('Desk opens a saved Pipeline Template test copy in normal Output', async ({ page }) => {
  const evidence = await mount(page, '?deskActual=1&published=1&templateOutput=1');
  await page.evaluate(async () => { await (window as unknown as { templateOutputReady: Promise<void> }).templateOutputReady; });
  await page.getByRole('button', { name: 'Actions for Saved desk Template', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Review & manage', exact: true }).click();
  await page.getByRole('button', { name: 'Open test copy in Output' }).click();
  await expect(page.getByRole('button', { name: 'Print or save PDF' })).toBeVisible();
  const saved = await page.evaluate(() => (window as unknown as { templateOutputState: () => { activeCardSet: { name: string } } }).templateOutputState().activeCardSet?.name);
  expect(saved).toContain('submission 10000000-0000-4000-8000-000000000001');
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

test('Desk pairs a role-only back with a saved matching front in Output', async ({ page }) => {
  const evidence = await mount(page, '?deskActual=1&published=1&templateOutput=1&templateOutputBack=1');
  await page.evaluate(async () => { await (window as unknown as { templateOutputReady: Promise<void> }).templateOutputReady; });
  await page.getByRole('button', { name: 'Actions for Saved desk Template', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Review & manage', exact: true }).click();
  const open = page.getByRole('button', { name: 'Open test copy in Output' });
  await expect(open).toBeDisabled();
  await page.getByRole('button', { name: 'Matching saved front' }).click();
  await open.click();
  await expect(page.getByRole('button', { name: 'Print or save PDF' })).toBeVisible();
  await expect(page.getByText('Preview print sheets (2 pages)')).toBeVisible();
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

for (const width of [390,1440]) test(`@golden Desk exact governance preserves dirty draft and return at ${width}px`, async ({page},info)=>{
 test.setTimeout(90_000); await page.setViewportSize({width,height:900}); const evidence=await mount(page,'?deskActual=1&deskMenu=1&published=1');
 if(width<900) await page.getByLabel('Open Desk filters',{exact:true}).click();
 await page.getByRole('button',{name:'Choose Desk views',exact:true}).click();
 await page.getByRole('menuitemcheckbox',{name:'My published',exact:true}).click();
 await page.keyboard.press('Escape');
 await expect(page.locator('[data-cardforge-dropdown-content]')).toHaveCount(0);
 if(width<900) await page.getByLabel('Open Desk filters',{exact:true}).click();
 const launcher=page.getByRole('button',{name:'Actions for Synthetic material revision one',exact:true});
 if (width >= 900) {
  const tile = page.getByRole('button', { name: /^(Select|Selected) Synthetic material revision one\./ });
  // Actions are available through focus or hover; an unhovered invisible action
  // intentionally does not intercept the tile beneath it.
  await page.mouse.move(0, 0);
  await tile.focus();
  await page.keyboard.press('Tab');
  await expect(launcher).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Review & manage', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-cardforge-dropdown-content][aria-label="Actions for Synthetic material revision one"]')).toHaveCount(0);
  await page.keyboard.press('Tab');
  await page.mouse.move(0, 0);
  await tile.hover();
 }
 await launcher.click();
 await page.getByRole('menuitem',{name:'Review & manage',exact:true}).click();
 await expect(page.getByLabel('Exact revision governance')).toBeVisible();
 await page.getByRole('button',{name:'Manage',exact:true}).click();
 const note=page.getByLabel('Exact revision governance').locator('label').filter({hasText:/^\s*Decision note/}).locator('textarea');
 await note.fill('Unsaved Desk note');
 await page.evaluate(()=>history.back());
 await page.getByRole('button',{name:'Keep editing',exact:true}).click();
 await expect(page.getByRole('alertdialog')).toHaveCount(0);
 await expect(note).toHaveValue('Unsaved Desk note');
 await page.getByRole('button',{name:'Return to Desk',exact:true}).click();
 await page.getByRole('button',{name:'Keep editing',exact:true}).click();
 await expect(page.getByRole('alertdialog')).toHaveCount(0);
 await expect(note).toHaveValue('Unsaved Desk note');
 await page.screenshot({path:info.outputPath('desk-exact-governance.png')});
 await page.getByRole('button',{name:'Return to Desk',exact:true}).click();
 await page.getByRole('button',{name:'Discard',exact:true}).click();
 await expect(launcher).toBeFocused();
 expect(evidence.mutations).toEqual([]);expect(evidence.errors).toEqual([]);
});

test('@golden Desk uncertain revision survives Back and recovers its exact attempt', async ({page}) => {
 const evidence=await mount(page,'?deskActual=1&published=1&submit=uncertain');
 await page.getByRole('button',{name:'Actions for Synthetic material revision one',exact:true}).click();
 await page.getByRole('menuitem',{name:'Review & manage',exact:true}).click();
 await page.getByRole('button',{name:'Revise existing',exact:true}).click();
 await page.getByRole('button',{name:'Color #ebd39f',exact:true}).click();
 await page.getByTitle('Hex color value').fill('#123456');
 await page.getByTitle('Hex color value').press('Tab'); await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Submit revision for review'}).click();
 await expect(page.getByRole('alert')).toContainText('may have succeeded');
 await page.evaluate(()=>history.back());
 await expect(page.getByRole('alertdialog')).toContainText('Resolve this attempt before closing');
 await expect(page.getByRole('button',{name:'Discard',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Keep editing',exact:true}).click();
 await expect(page.getByRole('alertdialog')).toHaveCount(0);
 await expect(page.getByRole('region',{name:'Revise selected published artifact'})).toBeVisible();
 await page.getByRole('button',{name:'Check submission outcome'}).click();
 await expect(page.getByRole('status').filter({hasText:'Revision 2 submitted'})).toBeVisible();
 const requests=await page.evaluate(()=>(window as typeof window & {libraryRequests:{url:string;method:string;body?:string}[]}).libraryRequests);
 const posts=requests.filter(request=>request.method==='POST'); expect(posts).toHaveLength(1);
 expect(requests.some(request=>request.method==='GET' && request.url.includes(`submissionKey=${JSON.parse(posts[0].body!).submissionKey}`))).toBe(true);
 expect(evidence.mutations).toEqual([]);expect(evidence.errors).toEqual([]);
});


test('@golden Library Drive-only Trash identifies the file and can be canceled',async({page})=>{
 const evidence=await mount(page,'?queueActual=1&deskDrive=1');
 const menu=page.getByRole('button',{name:'Actions for Synthetic Drive Set.cardforge',exact:true});
 await menu.click();
 await expect(page.getByRole('menuitem',{name:'View source',exact:true})).toBeVisible();
 await page.getByRole('menuitem',{name:'Trash',exact:true}).click();
 const confirmation=page.getByRole('alertdialog');
 await expect(confirmation).toContainText('Synthetic Drive Set.cardforge');
 await expect(confirmation.getByRole('checkbox',{name:/Google Drive:.*Synthetic Drive Set\.cardforge/})).toBeChecked();
 await expect(confirmation).toContainText('moves the file to Drive Trash');
 await confirmation.getByRole('button',{name:'Cancel',exact:true}).click();
 await menu.click();
 await expect(page.getByRole('menuitem',{name:'Manage locations',exact:true})).toHaveCount(0);
 await page.getByRole('menuitem',{name:'Save & move',exact:true}).click();
 await expect(page.getByRole('dialog')).toContainText('Synthetic Drive Set.cardforge');
 await page.keyboard.press('Escape');
 await expect(menu).toBeFocused();
 await expect(page.getByText('Action could not be completed',{exact:true})).toHaveCount(0);
 expect(evidence.mutations).toEqual([]);expect(evidence.errors).toEqual([]);
});

for(const width of [390,1440]) test(`@golden global Pipeline reuses Library queue and preserves contextual governance at ${width}px`,async({page},info)=>{
 await page.setViewportSize({width,height:900});const evidence=await mount(page,'?queueActual=1&scope=pipeline&globalSettingsSave=1');
 await page.getByRole('button',{name:'Pipeline operations',exact:true}).click();
 await expect(page.getByRole('tab',{name:'Asset library',exact:true})).toHaveCount(0);
 await expect(page.getByRole('tab',{name:'Studio map',exact:true})).toBeVisible();
 await expect(page.getByRole('tab',{name:'Pipeline rules',exact:true})).toHaveAttribute('data-state','active');
 const queue=page.getByRole('button',{name:'Open Library revision queue',exact:true});await expect(queue).toBeEnabled();
 const maximum=page.locator('label').filter({hasText:/Max Contributors/}).locator('input');const before=Number(await maximum.inputValue());await maximum.fill(String(before+1));
 await expect(queue).toBeDisabled();await page.getByRole('button',{name:'Close Pipeline tool',exact:true}).click();
 await expect(page.getByRole('alertdialog')).toBeVisible();await page.getByRole('button',{name:'Keep editing',exact:true}).click();await expect(maximum).toHaveValue(String(before+1));
 await page.getByRole('button',{name:'Save Contributor program',exact:true}).click();await expect(page.getByText('Contributor program saved',{exact:true})).toBeVisible();await expect(queue).toBeEnabled();
 await queue.click();await expect(page.getByLabel('Pipeline discovery mode')).toHaveValue('revisions');await expect(page.getByLabel('Pipeline discovery mode')).toBeFocused();
 await expect(page.getByLabel('Pipeline discovery').getByRole('status')).toContainText('15 matching revisions');
 await page.getByRole('button',{name:'Next revisions'}).click();await expect(page.getByLabel('pipeline Library objects').locator('article')).toHaveCount(3);
 const row=page.locator('[id="library-object-pipeline:submission:10000000-0000-4000-8000-000000000015"]');await row.dblclick();
 await page.getByRole('button',{name:'Review & manage',exact:true}).first().click();await expect(page.getByLabel('Exact revision governance')).toContainText('Material 15');
 await page.getByRole('button',{name:'Manage',exact:true}).click();await expect(page.getByRole('button',{name:'Save control',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Refresh recovery state',exact:true})).toBeVisible();
 await page.screenshot({path:info.outputPath('contextual-governance.png')});await info.attach('contextual-governance',{path:info.outputPath('contextual-governance.png'),contentType:'image/png'});
 await page.getByRole('button',{name:'Close Pipeline tool',exact:true}).click();
 if(width<900){const details=page.getByRole('dialog',{name:'Material 15',exact:true});await expect(details).toBeVisible();await details.getByRole('button',{name:'Close',exact:true}).click();await expect(row).toBeFocused();}
 await expect(page.getByLabel('Pipeline discovery').getByRole('status')).toContainText('Page 2 of 2');
 const writes=await page.evaluate(()=>(window as typeof window&{libraryRequests:{url:string,method:string}[]}).libraryRequests.filter(r=>r.method!=='GET'));expect(writes).toEqual([expect.objectContaining({url:'/api/pipeline',method:'PUT'})]);expect(evidence.mutations).toEqual([]);expect(evidence.errors).toEqual([]);
});

for(const width of [390,1440]) test(`@golden Desk search reconciles published lineage revisions without residual objects at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:900});const evidence=await mount(page,'?deskActual=1&deskMenu=1&deskSearch=1');
 if(width<900)await page.getByLabel('Open Desk filters',{exact:true}).click();
 await page.getByRole('button',{name:'Choose Desk views',exact:true}).click();await page.getByRole('menuitemcheckbox',{name:'My published',exact:true}).click();await page.keyboard.press('Escape');
 const first=page.locator('[data-desk-set-object-id="pipeline:20000000-0000-4000-8000-000000000001"]');const bridge=page.locator('[data-desk-set-object-id="pipeline:20000000-0000-4000-8000-000000000002"]');await expect(first).toBeVisible();
 await expect(bridge).toHaveCount(1);await expect(bridge).toContainText('Revision 2');
 const original=await bridge.getAttribute('style');
 for(let repeat=0;repeat<3;repeat++){
  await page.getByPlaceholder('Search Desk work').fill('Synthetic material revision one');await expect(page.getByText('1 visible work',{exact:true})).toBeVisible();await expect(first).toBeVisible();await expect(bridge).toHaveCount(0);await expect(page.locator('[data-desk-set-object-id]')).toHaveCount(1);
  await page.getByPlaceholder('Search Desk work').fill('');await expect(bridge).toHaveCount(1);await expect(page.locator('[data-desk-set-object-id]')).toHaveCount(2);expect(await bridge.getAttribute('style')).toBe(original);
 }
 if(width<900)await page.getByLabel('Open Desk filters',{exact:true}).click();
 await bridge.getByRole('button',{name:'Actions for Unrelated Bridge Back',exact:true}).click();await page.getByRole('menuitem',{name:'Review & manage',exact:true}).click();
 await expect(page.getByLabel('Exact revision governance')).toContainText('Selected revision 2');
 await expect(page.getByLabel('Exact revision governance')).toContainText('10000000-0000-4000-8000-000000000004');
 expect(evidence.errors).toEqual([]);expect(evidence.mutations).toEqual([]);
});

for (const width of [390, 1440]) test(`@golden Campaigns search and content reachability at ${width}px`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 757 });
  const evidence = await mount(page, '?campaignActual=1');
  await page.getByRole('navigation', { name: 'Library scopes' }).getByRole('button', { name: /Campaigns/ }).click();
  const campaigns = page.getByRole('tab', { name: 'Campaigns', exact: true });
  const collection = page.locator('[data-library-surface] > section').last();
  await expect(collection).toBeVisible();
  await collection.hover();
  await page.mouse.wheel(0, 700);
  await expect.poll(() => collection.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
  await campaigns.scrollIntoViewIfNeeded();
  await campaigns.click();
  const card = page.getByRole('button', { name: /Founder Beta Introduction/ });
  await card.scrollIntoViewIfNeeded();
  await expect(card).toBeInViewport();
  await card.click();
  await page.getByLabel('Campaign name', { exact: true }).fill('Unsaved local campaign edit');
  const save = page.getByRole('button', { name: 'Save campaign', exact: true });
  await save.scrollIntoViewIfNeeded();
  await expect(save).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  const search = page.getByRole('searchbox', { name: 'Search campaigns', exact: true });
  if (width < 640 && !await page.getByRole('searchbox', { name: 'Search campaigns', exact: true }).isVisible()) await page.getByRole('button', { name: 'Search campaigns', exact: true }).click();
  await search.fill('zz-no-matching-campaign');
  await expect(card).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'No campaigns match' })).toBeVisible();
  await expect(page.getByLabel('Campaign name', { exact: true })).toHaveValue('Unsaved local campaign edit');
  await page.getByRole('button', { name: 'Clear search campaigns', exact: true }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await expect(card).toHaveCount(1);
  await expect(page.getByLabel('Campaign name', { exact: true })).toHaveValue('Unsaved local campaign edit');
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('campaigns.png') });
  await info.attach('actual-components-local-campaigns', { path: info.outputPath('campaigns.png'), contentType: 'image/png' });
  expect(evidence.errors).toEqual([]); expect(evidence.mutations).toEqual([]);
});

for (const width of [320, 390, 1440]) test(`@golden Desk second rail keeps controls reachable and state intact at ${width}px`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 844 });
  const evidence = await mount(page, '?deskActual=1&deskMenu=1&deskSearch=1');
  const toolbar = page.locator('[data-desk="overview"] [data-desk-toolbar]');
  const select = toolbar.getByRole('button', { name: 'Select multiple', exact: true });
  const search = page.getByPlaceholder('Search Desk work');
  await search.fill('material');
  if (width < 768) {
    const filters = toolbar.getByLabel('Open Desk filters', { exact: true });
    const view = toolbar.getByRole('button', { name: 'Desk view controls', exact: true });
    const add = toolbar.getByRole('button', { name: 'Add from Library', exact: true });
    const boxes = await Promise.all([filters, select, add, view].map(async control => {
      await expect(control).toBeInViewport({ ratio: 1 });
      return (await control.boundingBox())!;
    }));
    const centers = boxes.map(box => box.y + box.height / 2);
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(1);
    for (const box of boxes) { expect(box.height).toBeGreaterThanOrEqual(44); expect(box.width).toBeGreaterThanOrEqual(44); }
    expect((await toolbar.boundingBox())!.height).toBeLessThanOrEqual(60);
    await filters.click();
    const panel = page.locator('[data-mobile-desk-filters] [aria-label="Desk views and filters"]');
    await expect(panel).toBeInViewport({ ratio: 1 });
    await panel.getByRole('button', { name: 'Choose Desk views', exact: true }).click();
    await page.getByRole('menuitemcheckbox', { name: 'My published', exact: true }).click();
    await page.keyboard.press('Escape');
    await filters.click();
    await select.click();
    await expect(toolbar.getByRole('button', { name: 'Done selecting', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await view.focus(); await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Fit visible work' })).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape'); await expect(view).toBeFocused();
    await filters.click();
    await panel.getByRole('button', { name: 'Choose Desk views', exact: true }).click();
    await expect(page.getByRole('menuitemcheckbox', { name: 'My published', exact: true })).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape'); await filters.click();
    await expect(toolbar.getByRole('button', { name: 'Done selecting', exact: true })).toHaveAttribute('aria-pressed', 'true');
  } else {
    await expect(toolbar.getByRole('button', { name: 'Choose Desk views', exact: true })).toBeVisible();
    await expect(toolbar.getByRole('button', { name: 'Whole Desk', exact: true })).toBeVisible();
    await select.click();
    await expect(toolbar.getByRole('button', { name: 'Done selecting', exact: true })).toHaveAttribute('aria-pressed', 'true');
  }
  await expect(search).toHaveValue('material');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: info.outputPath('desk-second-rail.png') });
  await info.attach('native-desk-second-rail', { path: info.outputPath('desk-second-rail.png'), contentType: 'image/png' });
  expect(evidence.errors).toEqual([]); expect(evidence.mutations).toEqual([]);
});

test('@golden Desk enlarged text keeps labels and selected-work controls reachable at 320px', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 844 });
  const evidence = await mount(page, '?deskActual=1&deskMenu=1&deskSearch=1');
  const toolbar = page.locator('[data-desk="overview"] [data-desk-toolbar]');
  const filters = toolbar.getByLabel('Open Desk filters', { exact: true });
  const view = toolbar.getByRole('button', { name: 'Desk view controls', exact: true });
  await filters.click();
  const panel = page.locator('[data-mobile-desk-filters] [aria-label="Desk views and filters"]');
  await panel.getByRole('button', { name: 'Choose Desk views', exact: true }).click();
  await page.getByRole('menuitemcheckbox', { name: 'My published', exact: true }).click();
  await page.keyboard.press('Escape'); await filters.click();
  await toolbar.getByRole('button', { name: 'Select multiple', exact: true }).click();
  for (const name of ['Synthetic material revision one', 'Unrelated Bridge Back']) {
    await page.getByRole('button', { name: new RegExp(`^Select ${name}`) }).click();
  }
  const normalFont = await filters.evaluate(node => parseFloat(getComputedStyle(node).fontSize));
  // Enlarge the actual label text without doubling every unrelated rem-sized
  // header, source notice and footer in this isolated unavailable-provider fixture.
  await page.addStyleTag({ content: `[data-desk-toolbar] > button, [data-mobile-desk-filters] > summary, [aria-label="Compact Desk view controls"] button { font-size: ${normalFont * 2}px !important; }` });
  expect(await filters.evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeCloseTo(normalFont * 2, 1);
  const measurements = await Promise.all([filters, toolbar.getByRole('button', { name: 'Done selecting', exact: true }), view].map(control => control.evaluate(node => {
    const bounds = node.getBoundingClientRect();
    const range = document.createRange(); range.selectNodeContents(node);
    return { label: node.textContent, font: getComputedStyle(node).fontSize, x: bounds.x, width: bounds.width, height: bounds.height,
      text: Array.from(range.getClientRects()).filter(rect => rect.width && rect.height).map(rect => ({ x: rect.x, right: rect.right })) };
  })));
  await info.attach('enlarged-desk-measurements', { body: JSON.stringify(measurements, null, 2), contentType: 'application/json' });
  console.log('ENLARGED_DESK_MEASUREMENTS', JSON.stringify(measurements));
  await page.screenshot({ path: info.outputPath('desk-second-rail-enlarged.png') });
  for (const measurement of measurements) {
    expect(measurement.width).toBeGreaterThanOrEqual(44); expect(measurement.height).toBeGreaterThanOrEqual(44);
    expect(measurement.x).toBeGreaterThanOrEqual(0); expect(measurement.x + measurement.width).toBeLessThanOrEqual(320);
    for (const text of measurement.text) { expect(text.x).toBeGreaterThanOrEqual(measurement.x); expect(text.right).toBeLessThanOrEqual(measurement.x + measurement.width + 1); }
  }
  await view.click(); await expect(page.getByRole('menuitem', { name: 'Fit selection', exact: true })).toBeEnabled();
  await page.keyboard.press('Escape'); await expect(view).toBeFocused();
  await filters.focus(); await page.keyboard.press('Enter');
  await expect(panel).toBeInViewport({ ratio: 1 });
  await expect(panel.getByRole('button', { name: 'Organize 2 published resources', exact: true })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await toolbar.getByRole('button', { name: 'Done selecting', exact: true }).click();
  await expect(toolbar.getByRole('button', { name: 'Select multiple', exact: true })).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  expect(evidence.errors).toEqual([]); expect(evidence.mutations).toEqual([]);
});

for (const width of [320, 390, 1440]) test(`@golden Library second rail keeps full scope labels on one row at ${width}px`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 844 });
  const evidence = await mount(page, '?campaignActual=1');
  const scopes = page.getByRole('navigation', { name: 'Library scopes', exact: true });
  const boxes = [];
  for (const label of ['Personal', 'Pipeline', 'Published', 'Campaigns']) {
    const button = scopes.getByRole('button', { name: new RegExp(`^${label}`) });
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport({ ratio: 1 });
    const bounds = (await button.boundingBox())!;
    expect(bounds.height).toBeGreaterThanOrEqual(width < 768 ? 44 : 40);
    expect(await button.locator('span').evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    await button.click(); await expect(button).toHaveAttribute('aria-current', 'page');
    boxes.push(bounds);
  }
  const centers = boxes.map(box => box.y + box.height / 2);
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(1);
  expect((await scopes.boundingBox())!.height).toBeLessThanOrEqual(48);
  const campaigns = scopes.getByRole('button', { name: /^Campaigns/ });
  if (width < 640 && !await page.getByRole('searchbox', { name: 'Search campaigns', exact: true }).isVisible()) await page.getByRole('button', { name: 'Search campaigns', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search campaigns' }).fill('founder');
  await scopes.getByRole('button', { name: /^Personal/ }).focus();
  await page.keyboard.press('Enter');
  await expect(scopes.getByRole('button', { name: /^Personal/ })).toHaveAttribute('aria-current', 'page');
  await campaigns.focus(); await page.keyboard.press('Enter');
  await expect(campaigns).toHaveAttribute('aria-current', 'page');
  if (width < 640 && !await page.getByRole('searchbox', { name: 'Search campaigns', exact: true }).isVisible()) await page.getByRole('button', { name: 'Search campaigns', exact: true }).click();
  await expect(page.getByRole('searchbox', { name: 'Search campaigns' })).toHaveValue('founder');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: info.outputPath('library-second-rail.png') });
  await info.attach('native-library-second-rail', { path: info.outputPath('library-second-rail.png'), contentType: 'image/png' });
  if (width === 320) {
    await page.addStyleTag({ content: 'html { font-size: 200%; }' });
    expect(await scopes.evaluate(node => node.scrollWidth)).toBeGreaterThan(await scopes.evaluate(node => node.clientWidth));
    for (const label of ['Personal', 'Campaigns']) {
      const button = scopes.getByRole('button', { name: new RegExp(`^${label}`) });
      await button.focus(); await page.keyboard.press('Enter');
      await expect(button).toBeInViewport({ ratio: 1 });
      await expect(button).toHaveAttribute('aria-current', 'page');
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
  expect(evidence.errors).toEqual([]); expect(evidence.mutations).toEqual([]);
});

for (const width of [320, 390, 800, 1440]) test(`@golden Single shared rails and keyboard search across spaces at ${width}px`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 757 });
  const evidence = await mount(page, '?rail=desk');
  for (const space of ['desk', 'library', 'profile']) {
  if (space !== 'desk') await page.getByRole('link', { name: space === 'library' ? 'Library' : 'Profile', exact: true }).click();
  const rail = page.locator('header[data-has-search="true"]');
  if (width < 640) {
    const trigger = rail.getByRole('button', { name: `Search ${space}`, exact: true });
    const accountMenu = rail.getByRole('button', { name: space === 'profile' ? 'Account' : 'Account and notifications', exact: true });
    const controls = [trigger, accountMenu];
    if (space !== 'profile') controls.push(rail.getByRole('button', { name: 'New Set', exact: true }));
    for (const control of controls) await expect(control).toBeInViewport();
    const centers = (await Promise.all(controls.map(control => control.boundingBox()))).map(box => box!.y + box!.height / 2);
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(1);
    await page.keyboard.press('Control+k');
    const search = rail.getByRole('searchbox', { name: `Search ${space}` });
    await expect(search).toBeFocused(); await page.keyboard.type('test query');
    await rail.getByRole('button', { name: `Clear search ${space}` }).click();
    await expect(search).toHaveValue(''); await expect(search).toBeFocused();
    await page.keyboard.press('Escape'); await expect(trigger).toBeFocused();
    await accountMenu.click(); await expect(page.getByRole('button', { name: 'Profile', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    expect(await rail.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    continue;
  }
  const home = rail.getByRole('link', { name: 'Open the CardForge public site' });
  const search = rail.getByRole('searchbox', { name: `Search ${space}` });
  const account = rail.getByRole('button', { name: 'Profile', exact: true });
  for (const control of [home, search, account]) await expect(control).toBeInViewport();
  const controls = [home, search, account];
  if (space !== 'profile') controls.push(rail.getByRole('button', { name: 'New Set', exact: true }));
  else await expect(rail.getByRole('button', { name: 'New Set' })).toHaveCount(0);
  const boxes = await Promise.all(controls.map(control => control.boundingBox()));
  const centers = boxes.map(box => box!.y + box!.height / 2);
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(1);
  expect(await rail.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await page.keyboard.press('Control+k'); await expect(search).toBeFocused();
  await page.keyboard.type('test query');
  await rail.getByRole('button', { name: `Clear search ${space}` }).click();
  await expect(search).toHaveValue(''); await expect(search).toBeFocused();
  await expect(page.getByRole('button', { name: 'Open commands' })).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Actions for this context' })).toHaveCount(0);
  if (width === 320 || width === 1440) await info.attach(`native-${space}-rail-synthetic-account`, { body: await page.screenshot(), contentType: 'image/png' });
  }
  expect(evidence.errors).toEqual([]); expect(evidence.mutations).toEqual([]);
});
for (const width of [390, 1440]) test(`@golden Library uses the existing New Set flow without duplicate search or permanent Refresh at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 757 });
  const evidence = await mount(page, '?campaignActual=1');
  if (width < 640) await page.getByRole('button', { name: 'Search personal', exact: true }).click();
  await expect(page.getByRole('searchbox', { name: 'Search personal' })).toHaveCount(1);
  if (width < 640) await page.keyboard.press('Escape');
  await expect(page.getByRole('textbox', { name: 'Search Library', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Refresh/ })).toHaveCount(0);
  const create = page.getByRole('button', { name: 'New Set', exact: true });
  await create.click();
  await expect(page.getByRole('dialog', { name: 'Start a new Set' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fresh Set', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fresh Set + Design', exact: true })).toBeVisible();
  await page.keyboard.press('Escape'); await expect(create).toBeFocused();
  await page.getByRole('navigation', { name: 'Library scopes' }).getByRole('button', { name: /Campaigns/ }).click();
  await expect(page.getByRole('button', { name: /Refresh/ })).toHaveCount(0);
  expect(evidence.errors).toEqual([]); expect(evidence.mutations).toEqual([]);
});
test('@golden Contributor Campaigns shares the native Library search and clear without writes', async ({ page }) => {
  const evidence = await mount(page, '?campaignActual=1&campaignContributor=1');
  await page.getByRole('navigation', { name: 'Library scopes' }).getByRole('button', { name: /Campaigns/ }).click();
  const search = page.getByRole('searchbox', { name: 'Search campaigns' });
  await expect(page.getByRole('heading', { name: 'Printable Deck Introduction', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Search campaign packages' })).toHaveCount(0);
  await search.fill('zz-no-matching-package');
  await expect(page.getByRole('heading', { name: 'Printable Deck Introduction', exact: true })).toHaveCount(0);
  await expect(page.getByText('No packages match this queue view.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear search campaigns' }).click();
  await expect(page.getByRole('heading', { name: 'Printable Deck Introduction', exact: true })).toBeVisible();
  expect(evidence.errors).toEqual([]); expect(evidence.mutations).toEqual([]);
});

for (const design of [false, true]) test(`@golden Library native fresh Set creation retains return scope (design=${design})`, async ({ page }) => {
  const evidence = await mount(page, '?campaignActual=1');
  await page.getByRole('navigation', { name: 'Library scopes' }).getByRole('button', { name: /Campaigns/ }).click();
  await page.getByRole('searchbox', { name: 'Search campaigns' }).fill('founder');
  await page.getByRole('button', { name: 'New Set', exact: true }).click();
  await page.getByRole('button', { name: design ? 'Fresh Set + Design' : 'Fresh Set', exact: true }).click();
  const destinations = await page.evaluate(() => (window as typeof window & { libraryNavigations: string[] }).libraryNavigations);
  expect(destinations).toHaveLength(1);
  const target = new URL(destinations[0], 'https://cardforge.local');
  expect(target.pathname).toBe('/account');
  expect(target.searchParams.get('focus')).toMatch(/^set:.+/);
  expect(target.searchParams.get('tool')).toBe(design ? 'design' : null);
  const returnTo = new URL(target.searchParams.get('returnTo')!, 'https://cardforge.local');
  expect(returnTo.searchParams.get('section')).toBe('library');
  expect(returnTo.searchParams.get('scope')).toBe('campaigns');
  expect(returnTo.searchParams.get('returnContext')).toBeTruthy();
  expect(evidence.errors).toEqual([]); expect(evidence.mutations).toEqual([]);
});

for (const width of [320, 390]) test(`@golden compact account popover keeps portaled account actions reachable at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 780 });
  const evidence = await mount(page, '?rail=library&railAuth=portal');
  const trigger = page.getByRole('button', { name: 'Account and notifications', exact: true });
  await trigger.click();
  await page.getByRole('button', { name: 'Open user menu', exact: true }).click();
  const account = page.getByRole('dialog', { name: 'Account', exact: true });
  await expect(account.getByRole('button', { name: 'Manage account', exact: true })).toBeFocused();
  await page.waitForTimeout(750);
  await expect(account.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Tab');
  await expect(account.getByRole('button', { name: 'Sign out', exact: true })).toBeFocused();
  await account.getByRole('button', { name: 'Manage account', exact: true }).click();
  await expect(page.locator('body')).toHaveAttribute('data-account-action', 'manage');
  await page.keyboard.press('Escape');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.locator('main').click({ position: { x: 5, y: 5 } });
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(evidence.errors).toEqual([]); expect(evidence.mutations).toEqual([]);
});

for (const state of ['connecting', 'signed-out']) test(`@golden Real ${state} auth presentation leaves 320px rail search reachable`, async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 757 });
  const evidence = await mount(page, `?rail=library&railAuth=${state}`);
  const rail = page.locator('header[data-has-search="true"]');
  await rail.getByRole('button', { name: 'Account and notifications', exact: true }).click();
  const auth = state === 'connecting' ? page.getByRole('button', { name: 'Connecting to account sign in' }) : page.getByRole('link', { name: 'Sign in' });
  await expect(auth).toBeInViewport();
  await expect.poll(async () => (await auth.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(44);
  await expect.poll(async () => (await auth.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Escape');
  await rail.getByRole('button', { name: 'Search library', exact: true }).click();
  const search = rail.getByRole('searchbox', { name: 'Search library' });
  await search.fill('query'); await expect(search).toHaveValue('query');
  const clear = rail.getByRole('button', { name: 'Clear search library' });
  await clear.click(); await expect(search).toBeFocused();
  const searchBox = (await search.boundingBox())!; expect(searchBox.width).toBeGreaterThanOrEqual(70);
  expect(searchBox.x + searchBox.width).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  expect(await rail.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await info.attach('native-auth-state-compact-rail', { body: await page.screenshot(), contentType: 'image/png' });
  expect(evidence.errors).toEqual([]); expect(evidence.mutations).toEqual([]);
});

test('@golden Unsaved Campaign edits block New Set until explicit cancellation', async ({ page }) => {
  const evidence = await mount(page, '?campaignActual=1');
  await page.getByRole('navigation', { name: 'Library scopes' }).getByRole('button', { name: /Campaigns/ }).click();
  await page.getByRole('tab', { name: 'Campaigns', exact: true }).click();
  await page.getByRole('button', { name: /Founder Beta Introduction/ }).click();
  await page.getByLabel('Campaign name', { exact: true }).fill('Retain this campaign draft');
  const create = page.getByRole('button', { name: 'New Set', exact: true });
  await expect(create).toBeDisabled(); await expect(create).toHaveAttribute('title', 'Save or cancel campaign edits before starting a Set.');
  await expect(page.getByRole('status').filter({ hasText: 'Save or cancel campaign edits' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Start a new Set' })).toHaveCount(0);
  await expect(page.getByLabel('Campaign name', { exact: true })).toHaveValue('Retain this campaign draft');
  expect(await page.evaluate(() => (window as typeof window & { libraryNavigations: string[] }).libraryNavigations)).toEqual([]);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(create).toBeEnabled(); await create.click();
  await page.getByRole('button', { name: 'Fresh Set', exact: true }).click();
  expect(await page.evaluate(() => (window as typeof window & { libraryNavigations: string[] }).libraryNavigations)).toHaveLength(1);
  expect(evidence.errors).toEqual([]); expect(evidence.mutations).toEqual([]);
});

for (const width of [390, 1440]) test(`@golden Focused nonlocal deep-link retains exact actions after Done at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  const evidence = await mount(page, '?deskActual=1&published=1');
  const rail = page.locator('[data-desk-context-rail][data-depth="work"]');
  const opener = rail.getByRole('button', { name: 'Actions for Synthetic material revision one', exact: true });
  await opener.click();
  await expect(page.getByRole('menuitem', { name: 'Review & manage', exact: true })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Generate cards', exact: true })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Open published work', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Published work · Synthetic material revision one', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await opener.click(); await page.getByRole('menuitem', { name: 'Review & manage', exact: true }).click();
  await expect(page.getByLabel('Exact revision governance')).toContainText('Synthetic material revision one');
  await expect(page.getByLabel('Exact revision governance')).not.toContainText('Newer revision must not replace selection');
  await page.getByRole('button', { name: 'Return to Desk', exact: true }).click();
  await expect(opener).toBeFocused();
  expect(evidence.errors).toEqual([]); expect(evidence.mutations).toEqual([]);
});

test('@golden Unsaved strategy and destination drafts retain a local discard path before New Set', async ({ page }) => {
  const evidence = await mount(page, '?campaignActual=1');
  await page.getByRole('navigation', { name: 'Library scopes' }).getByRole('button', { name: /Campaigns/ }).click();
  const create = page.getByRole('button', { name: 'New Set', exact: true });
  await page.getByRole('textbox', { name: 'Current offer', exact: true }).fill('Unsaved strategy offer');
  await expect(create).toBeDisabled();
  await page.getByRole('button', { name: 'Discard strategy draft', exact: true }).click();
  await expect(create).toBeEnabled();
  await page.getByRole('tab', { name: 'Distribution', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill('Unsaved destination');
  await expect(create).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(create).toBeEnabled();
  expect(evidence.errors).toEqual([]); expect(evidence.mutations).toEqual([]);
});

for (const editing of [false, true]) test(`@golden Campaign package pristine and reverted draft preserves New Set (editing=${editing})`, async ({ page }) => {
  const evidence = await mount(page, '?campaignActual=1&campaignContributor=1&campaignComposer=1');
  await page.getByRole('navigation', { name: 'Library scopes' }).getByRole('button', { name: /Campaigns/ }).click();
  if (editing) await page.getByRole('button', { name: 'Edit', exact: true }).click();
  else await page.getByRole('button', { name: 'New campaign package', exact: true }).click();
  const create = page.getByRole('button', { name: 'New Set', exact: true });
  const title = page.getByRole('textbox', { name: /^Content title/ });
  const initial = await title.inputValue();
  await expect(create).toBeEnabled();
  await title.fill('Unsaved package title'); await expect(create).toBeDisabled();
  await expect(title).toHaveValue('Unsaved package title');
  await title.fill(initial); await expect(create).toBeEnabled();
  await page.getByRole('searchbox', { name: 'Search campaigns' }).fill('independent view change');
  await expect(create).toBeEnabled(); await expect(title).toHaveValue(initial);
  expect(evidence.errors).toEqual([]); expect(evidence.mutations).toEqual([]);
});

for (const denied of [false, true]) test(`@golden signed-in shared Trash exact Contributor controls (denied=${denied})`, async ({ page }) => {
  const evidence = await mount(page, `?queueActual=1&scope=pipeline&sharedTrashProof=1${denied ? '&sharedDenied=1' : ''}`);
  await page.getByRole('button', { name: 'Browse shared Trash' }).click();
  await expect(page.getByText('Recoverable shared card back')).toBeVisible();
  await expect(page.getByText('Shared contribution · In Trash')).toBeVisible();
  await expect(page.getByText('Recovery deadline', { exact: false })).toBeVisible();
  await expect(page.getByText('Publication history remains retained', { exact: false })).toBeVisible();
  await expect(page.getByText('private draft secret')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Manage exact revision' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Exact voting & recovery options' }).click();
  await expect(page.getByLabel('Pipeline source feedback')).toBeVisible();
  await expect(page.getByLabel('Revision recovery')).toBeVisible();
  await page.getByRole('button', { name: 'Inspect revision recovery' }).click();
  await expect(page.getByRole('button', { name: 'Restore' })).toBeDisabled();
  if (denied) {
    await expect(page.getByRole('button', { name: 'Like 2' })).toBeDisabled();
  } else {
    await page.getByRole('button', { name: 'Like 2' }).click();
    await expect.poll(() => page.evaluate(() => (window as typeof window & { libraryRequests: Array<{ url: string; method: string }> }).libraryRequests.filter(value => value.url.includes('/api/pipeline/library?scope=shared&trash=trashed')).length)).toBeGreaterThan(1);
    await expect.poll(() => page.evaluate(() => (window as typeof window & { libraryRequests: Array<{ url: string; method: string; body?: string }> }).libraryRequests.some(value => value.url.endsWith('/vote') && value.body?.includes('positive')))).toBe(true);
  }
  expect(evidence.errors).toEqual([]);
  expect(evidence.mutations.filter(value => value.includes('/lifecycle'))).toEqual([]);
});


test('@golden catalog Trash survives Owner revision filters and exact Manage handoff', async ({ page }) => {
  const evidence = await mount(page, '?queue=1&catalogTrashProof=1');
  await page.getByRole('combobox', { name: 'Pipeline discovery mode' }).selectOption('revisions');
  await expect(page.getByRole('status').filter({ hasText: '1 matching revisions' })).toBeVisible();
  await expect(page.getByText('Catalog-trashed exact icon', { exact: true })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Revision lifecycle view' }).selectOption('all');
  await expect(page.getByRole('status').filter({ hasText: '2 matching revisions' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Revision lifecycle view' }).selectOption('trashed');
  await expect(page.getByRole('status').filter({ hasText: '1 trashed revisions' })).toBeVisible();
  await page.locator('[id="library-object-pipeline:submission:10000000-0000-4000-8000-000000000001"]').dblclick();
  const panel = page.getByLabel('Exact revision governance');
  await expect(panel).toContainText('10000000-0000-4000-8000-000000000001');
  await panel.getByRole('button', { name: 'Manage', exact: true }).click();
  const recovery = panel.getByLabel('Catalog recovery');
  await recovery.getByRole('button', { name: 'Refresh recovery state' }).click();
  await expect(recovery.getByRole('button', { name: 'Restore', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => (window as unknown as { libraryRequests: {url:string;method:string}[] }).libraryRequests)).toEqual(expect.arrayContaining([
    expect.objectContaining({ url: expect.stringContaining('trash=trashed') }),
    expect.objectContaining({ url: expect.stringContaining('trash=all') }),
    expect.objectContaining({ url: '/api/pipeline/10000000-0000-4000-8000-000000000001/catalog-trash', method: 'GET' }),
  ]));
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});


test('@golden Owner catalog Restore refreshes mounted Shared Trash without losing query or page', async ({ page }) => {
  const evidence = await mount(page, '?queueActual=1&scope=pipeline&sharedTrashOwnerRestore=1');
  await page.getByRole('button', { name: 'Browse shared Trash' }).click();
  const collection = page.getByLabel('Shared Pipeline Trash');
  await collection.getByRole('textbox', { name: 'Search shared Trash' }).fill('icon');
  await expect(collection.getByRole('status')).toContainText('13 matching shared revisions');
  await collection.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(collection.getByRole('status')).toContainText('Page 2 of 2');
  await collection.getByRole('button', { name: 'Manage exact revision' }).click();
  const panel = page.getByLabel('Exact revision governance');
  await panel.getByRole('button', { name: 'Manage', exact: true }).click();
  const recovery = panel.getByLabel('Catalog recovery');
  await recovery.getByRole('button', { name: 'Refresh recovery state' }).click();
  await recovery.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Close Pipeline tool' })).toHaveCount(0);
  await expect(collection.getByText('Owner recoverable icon', { exact: true })).toHaveCount(0);
  await expect(collection.getByText('No matching shared Trash items.')).toBeVisible();
  await expect(collection.getByRole('textbox', { name: 'Search shared Trash' })).toHaveValue('icon');
  const requests = await page.evaluate(() => (window as unknown as { libraryRequests: { url:string;method:string;body?:string }[] }).libraryRequests);
  const restore = requests.findIndex(request => request.url.endsWith('/catalog-trash') && request.method === 'POST');
  expect(restore).toBeGreaterThan(-1);
  const requery = requests.slice(restore + 1).find(request => request.url.startsWith('/api/pipeline/library?scope=shared&trash=trashed'));
  expect(requery?.url).toContain('query=icon'); expect(requery?.url).toContain('page=2');
  expect(requests.filter(request => request.method === 'POST')).toHaveLength(1);
  expect(evidence.errors).toEqual([]);
});

test('@golden Owner People committed deletion clears exact identity before failed refresh and permits only retained-history deactivation', async ({ page }) => {
  const evidence = await mount(page, '?ownerPeople=committed');
  await page.getByRole('button', { name: /Synthetic person person@example.invalid Connected/ }).click();
  await page.getByRole('textbox', { name: 'Type person@example.invalid', exact: true }).fill('person@example.invalid');
  await page.getByRole('button', { name: 'Delete account', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Choose a person', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Synthetic person/ })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Type person@example.invalid', exact: true })).toHaveCount(0);
  const committedNotice = page.getByRole('listitem').filter({ hasText: 'Clerk account deleted' });
  await expect(committedNotice).toContainText('Clerk deletion is committed. Directory refresh is pending.');
  await expect(committedNotice).toContainText('retained-profile reconciliation is incomplete');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.evaluate(() => (window as typeof window & { releasePeopleRefresh: () => void }).releasePeopleRefresh());
  await expect(page.getByRole('alert')).toContainText('Synthetic directory refresh unavailable');
  await expect(committedNotice).toHaveCount(1);
  await expect(committedNotice).toContainText('Directory refresh is incomplete');
  await expect(committedNotice).not.toContainText('refresh is pending');
  // A new search exercises fresh readback, first stale then retained history.
  await page.getByRole('textbox', { name: 'Search name, email, or identity', exact: true }).fill('person');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('confirmed deleted sign-in');
  await expect(page.getByRole('button', { name: /Synthetic person/ })).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Search name, email, or identity', exact: true }).fill('synthetic');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('button', { name: /Synthetic person person@example.invalid History only/ }).click();
  await expect(page.getByRole('button', { name: 'Delete account', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Deactivate retained profile', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Retained profile deactivated' })).toBeVisible();
  const requests = await page.evaluate(() => (window as typeof window & { libraryRequests: { method: string; body?: string }[] }).libraryRequests);
  expect(requests.filter(request => request.method === 'DELETE')).toHaveLength(1);
  expect(requests.filter(request => request.method === 'PATCH').map(request => JSON.parse(request.body!))).toEqual([{ action: 'deactivate_history', userId: 'synthetic-person' }]);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});
test('@golden Owner People unconfirmed deletion keeps identity and requires fresh confirmation without replay', async ({ page }) => {
  const evidence = await mount(page, '?ownerPeople=uncertain');
  await page.getByRole('button', { name: /Synthetic person person@example.invalid Connected/ }).click();
  const confirmation = page.getByRole('textbox', { name: 'Type person@example.invalid', exact: true });
  await confirmation.fill('person@example.invalid');
  await page.getByRole('button', { name: 'Delete account', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Account deletion not confirmed' })).toContainText('do not replay automatically');
  await expect(confirmation).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Delete account', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: /Synthetic person person@example.invalid Connected/ })).toBeVisible();
  const requests = await page.evaluate(() => (window as typeof window & { libraryRequests: { method: string }[] }).libraryRequests);
  expect(requests.filter(request => request.method === 'DELETE')).toHaveLength(1);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

for (const outcome of ['partial', 'uncertain'] as const) test(`@golden Contributor draft ${outcome} receipt keeps authored form and requires readback`, async ({ page }) => {
  const evidence = await mount(page, `?contributorReceipt=${outcome}`);
  await page.getByRole('textbox', { name: 'Description', exact: true }).fill('Newer private description');
  await page.getByRole('button', { name: 'Submit for owner review', exact: true }).click();
  const status = page.getByRole('status').filter({ hasText: outcome === 'partial' ? 'Classification saved; draft not submitted' : 'Submission outcome not confirmed' });
  await expect(status).toContainText('Read the exact draft before any further write; do not replay automatically');
  await expect(status).toContainText('Semantic classification was saved');
  await expect(page.getByRole('textbox', { name: 'Description', exact: true })).toHaveValue('Newer private description');
  expect(await page.evaluate(() => (window as typeof window & { contributorRefreshes?: number }).contributorRefreshes ?? 0)).toBe(0);
  expect((await page.evaluate(() => (window as typeof window & { libraryRequests: { method: string }[] }).libraryRequests)).filter(request => request.method === 'POST')).toHaveLength(1);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});
for (const outcome of ['committed', 'submitted'] as const) test(`@golden Contributor draft ${outcome} remains committed through deferred failed Library refresh`, async ({ page }) => {
  const evidence = await mount(page, `?contributorReceipt=${outcome}`);
  await page.getByRole('button', { name: outcome === 'submitted' ? 'Submit for owner review' : 'Save Pipeline draft', exact: true }).click();
  const notice = page.getByRole('listitem').filter({ hasText: outcome === 'submitted' ? 'Draft submitted' : 'Metadata committed' });
  await expect(notice).toContainText('The exact write is committed. Library refresh is pending.');
  await page.evaluate(() => (window as typeof window & { releaseContributorRefresh: () => void }).releaseContributorRefresh());
  await expect(notice).toContainText('Library refresh is incomplete');
  await expect(notice).not.toContainText('not submitted');
  expect((await page.evaluate(() => (window as typeof window & { libraryRequests: { method: string }[] }).libraryRequests)).filter(request => request.method !== 'GET')).toHaveLength(1);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

for(const mode of ['success','readback','refreshFalse','refreshThrow','deferred','uncertain','unstructured','rejected','createUnknown','createIdentity','libraryRefresh'])test(`@golden Campaign draft ${mode} retains native outcome without replay`,async({page})=>{
 const evidence=await mount(page,`?campaignDraftReceipt=${mode}`);
 if(mode.startsWith('create')){
   await page.getByLabel('Content title').fill('Synthetic new package');await page.getByLabel('Objective').fill('Synthetic goal');await page.getByLabel('Tracking key').fill('synthetic_key');await page.getByLabel('Facebook post copy').fill('Synthetic copy');
 }else{await page.getByRole('button',{name:'Edit',exact:true}).click();await page.getByLabel('Content title').fill('Changed synthetic title');}
 const save=page.getByRole('button',{name:mode.startsWith('create')?'Create campaign draft':'Save package changes',exact:true});await expect(save).toBeEnabled();await save.click();
 if(['uncertain','unstructured','createUnknown'].includes(mode)){
   await expect(page.getByText(/Campaign outcome is unconfirmed/).first()).toBeVisible();await expect(save).toBeDisabled();
   await page.getByRole('button',{name:'Read retained Campaign state',exact:true}).click();await expect(page.getByRole('status')).toContainText('Observed retained Campaign');await expect(page.getByRole('status')).toContainText('does not prove');await expect(save).toBeDisabled();
 }else if(mode==='createIdentity'){await expect(page.getByRole('status')).toContainText('acknowledged a retained Campaign identity');await expect(page.getByLabel('Content title')).toHaveValue('Synthetic new package');await expect(save).toBeDisabled();await expect(page.getByRole('alert')).toContainText('Do not repeat Create');}
 else if(mode==='rejected'){await expect(page.getByRole('alert')).toContainText('changed elsewhere');await expect(save).toBeEnabled();await expect(page.getByLabel('Content title')).toHaveValue('Changed synthetic title');}
 else{await expect(page.getByRole('status')).toContainText('native commit confirmed');if(mode==='deferred')await page.evaluate(()=>(window as typeof window & {releaseCampaignDraftRefresh:()=>void}).releaseCampaignDraftRefresh());if(['refreshFalse','refreshThrow','deferred','libraryRefresh'].includes(mode))await expect(page.getByRole('status')).toContainText('refresh is incomplete');if(mode==='readback')await expect(page.getByRole('status')).toContainText('readback is unavailable');}
 const requests=await page.evaluate(()=>(window as typeof window & {libraryRequests:{url:string;method:string;body?:string}[]}).libraryRequests);const writes=requests.filter(r=>r.method==='POST'||r.method==='PATCH');expect(writes).toHaveLength(1);const body=JSON.parse(writes[0].body!);
 if(mode.startsWith('create')){expect(writes[0].method).toBe('POST');if(mode==='createUnknown')expect(new URL(requests.at(-1)!.url,'http://localhost').searchParams.get('idempotencyKey')).toBe(body.idempotencyKey);}else{expect(body).toMatchObject({action:'save',campaignId:'10000000-0000-4000-8000-000000000001',expectedVersion:1});}
 expect(evidence.errors).toEqual([]);expect(evidence.mutations).toEqual([]);
});

for (const mode of ['pendingUnknown','uncertain','createIdentity','dirty'] as const) test(`@golden Campaign draft navigation ${mode} preserves work until explicit discard`, async ({page}) => {
  const evidence=await mount(page,`?campaignDraftReceipt=${mode}`);
  if(mode==='createIdentity'){
    await page.getByLabel('Content title').fill('Synthetic new package');await page.getByLabel('Objective').fill('Synthetic goal');await page.getByLabel('Tracking key').fill('synthetic_key');await page.getByLabel('Facebook post copy').fill('Synthetic copy');
  }else{await page.getByRole('button',{name:'Edit',exact:true}).click();await page.getByLabel('Content title').fill('Preserved attempted title');}
  const attempted=mode==='createIdentity'?'Synthetic new package':'Preserved attempted title';
  const back=page.getByRole('button',{name:'Back to campaigns',exact:true}),close=page.getByRole('button',{name:'Close editor',exact:true});
  if(mode!=='dirty')await page.getByRole('button',{name:mode==='createIdentity'?'Create campaign draft':'Save package changes',exact:true}).click();
  if(mode==='pendingUnknown'){
    await expect(back).toBeDisabled();await expect(close).toBeDisabled();await expect(page.getByLabel('Content title')).toHaveValue(attempted);
    await page.evaluate(()=>(window as typeof window & {releaseCampaignDraftPost:()=>void}).releaseCampaignDraftPost());
  }
  if(mode==='pendingUnknown'||mode==='uncertain')await expect(page.getByText(/Campaign outcome is unconfirmed/).first()).toBeVisible();
  if(mode==='createIdentity')await expect(page.getByRole('status')).toContainText('acknowledged a retained Campaign identity');
  await expect(back).toBeEnabled();await back.click();
  const dialog=page.getByRole('alertdialog',{name:'Leave with unsaved changes?'});await expect(dialog).toBeVisible();await page.getByRole('button',{name:'Keep editing',exact:true}).click();await expect(page.getByLabel('Content title')).toHaveValue(attempted);
  await close.click();await expect(dialog).toBeVisible();if(mode!=='dirty')await expect(dialog).toContainText('does not cancel, undo or retry');await page.getByRole('button',{name:'Discard and continue',exact:true}).click();await expect(page.getByLabel('Content title')).toHaveCount(0);await expect(page.getByRole('button',{name:'New campaign package',exact:true})).toBeEnabled();
  if(mode!=='dirty'){
    await expect(page.getByRole('alert')).toContainText('Exact reference:');await page.getByRole('button',{name:'Read retained Campaign state',exact:true}).click();await expect(page.getByRole('status')).toContainText('Observed retained Campaign');
  }
  const requests=await page.evaluate(()=>(window as typeof window & {libraryRequests:{url:string;method:string;body?:string}[]}).libraryRequests);const writes=requests.filter(r=>r.method==='POST'||r.method==='PATCH');expect(writes).toHaveLength(mode==='dirty'?0:1);
  if(mode==='createIdentity'){const body=JSON.parse(writes[0].body!);expect(new URL(requests.at(-1)!.url,'http://localhost').searchParams.get('idempotencyKey')).toBe(body.idempotencyKey);}
  expect(evidence.errors).toEqual([]);expect(evidence.mutations).toEqual([]);
});

for (const mode of ['refreshFail', 'staleList', 'uncertain', 'absent', 'deferred']) test(`@golden personal index removal receipt ${mode}`, async ({ page }) => {
  await mount(page, `?personalItemProof=${mode}`);
  await expect(page.getByText('Synthetic indexed artwork', { exact: true })).toBeVisible();
  let confirmation = '';
  page.on('dialog', async dialog => { confirmation = dialog.message(); await dialog.accept(); });
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  expect(confirmation).toContain('10000000-0000-4000-8000-000000000001');
  expect(confirmation).toContain('no index Trash or Undo');
  expect(confirmation).toContain('does not restore this exact index identity');
  const deletes = () => page.evaluate(() => (window as unknown as { libraryRequests: {method:string}[] }).libraryRequests.filter(row => row.method === 'DELETE').length);
  if (mode === 'deferred') {
    await expect(page.getByRole('button', { name: 'Remove', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Read exact index entry' })).toBeDisabled();
    await page.evaluate(() => (window as unknown as { releasePersonalRemoval: () => void }).releasePersonalRemoval());
  }
  if (mode === 'uncertain' || mode === 'absent') {
    await expect(page.getByRole('button', { name: 'Remove', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Read exact index entry' }).click();
    await expect(page.getByText(mode === 'absent' ? /does not prove the attempted removal committed/ : /does not establish the earlier operation outcome/)).toBeVisible();
    expect(await deletes()).toBe(1);
    if (mode === 'uncertain') {
      await page.getByRole('button', { name: 'Allow a new removal confirmation' }).click();
      await page.getByRole('button', { name: 'Remove', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Remove', exact: true })).toBeDisabled();
      expect(await deletes()).toBe(2); // New explicit confirmation, never automatic replay.
    }
  } else {
    await expect(page.getByRole('button', { name: 'Remove', exact: true })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Google Drive asset access' }).getByRole('status').filter({ hasText: 'The exact index entry was removed; its Drive original is untouched.' })).toBeVisible();
    expect(await deletes()).toBe(1);
  }
});

test('@golden personal index present then pending/unavailable clears stale removal eligibility', async ({ page }) => {
  await mount(page, '?personalItemProof=readSequence');
  page.on('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  const read = page.getByRole('button', { name: 'Read exact index entry' });
  await read.click();
  await expect(page.getByRole('button', { name: 'Allow a new removal confirmation' })).toBeVisible();
  // Two same-turn activations must create only one pending exact read.
  await read.evaluate(button => { (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click(); });
  await expect(read).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Allow a new removal confirmation' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Remove', exact: true })).toBeDisabled();
  const requests = () => page.evaluate(() => (window as unknown as { libraryRequests: { method: string; url: string }[] }).libraryRequests);
  expect((await requests()).filter(row => row.method === 'GET' && row.url.endsWith('10000000-0000-4000-8000-000000000001'))).toHaveLength(2);
  await page.evaluate(() => (window as unknown as { releasePersonalRead: () => void }).releasePersonalRead());
  await expect(page.getByText(/Exact readback is unavailable/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Allow a new removal confirmation' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Remove', exact: true })).toBeDisabled();
  expect((await requests()).filter(row => row.method === 'DELETE')).toHaveLength(1);
});

for (const mode of ['twoAbsentAck', 'twoAbsentStale', 'twoAbsentRefreshFail', 'twoAbsentUnavailable']) test(`@golden personal index two-item continuation ${mode}`, async ({ page }) => {
  await mount(page, `?personalItemProof=${mode}`);
  const confirmations: string[] = [];
  page.on('dialog', async dialog => { confirmations.push(dialog.message()); await dialog.accept(); });
  const remove = page.getByRole('button', { name: 'Remove', exact: true });
  await expect(remove).toHaveCount(2);
  await remove.first().click();
  await expect(remove.nth(1)).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Continue with other items' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Read exact index entry' }).click();
  if (mode === 'twoAbsentUnavailable') {
    await expect(page.getByText(/Exact readback is unavailable/)).toBeVisible();
    await expect(remove.nth(1)).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Continue with other items' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Read exact index entry' }).click();
  }
  await expect(page.getByText(/does not prove the attempted removal committed/)).toBeVisible();
  await page.getByRole('button', { name: 'Continue with other items' }).click();
  await expect(remove).toHaveCount(1); await expect(remove).toBeEnabled();
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  if (mode === 'twoAbsentRefreshFail') await expect(page.getByText('Personal library unavailable', { exact: true })).toBeVisible();
  await expect(page.getByText('Synthetic indexed artwork', { exact: true })).toHaveCount(0);
  await expect(remove).toBeEnabled();
  await expect(page.getByText(/does not prove the attempted removal committed/)).toBeVisible();
  await remove.click();
  expect(confirmations).toHaveLength(2);
  expect(confirmations[1]).toContain('Second indexed artwork');
  expect(confirmations[1]).toContain('20000000-0000-4000-8000-000000000002');
  await expect(page.getByRole('button', { name: 'Read exact index entry' })).toBeEnabled();
  const requests = await page.evaluate(() => (window as unknown as { libraryRequests: { method: string; url: string }[] }).libraryRequests);
  expect(requests.filter(r => r.method === 'DELETE' && r.url.endsWith('10000000-0000-4000-8000-000000000001'))).toHaveLength(1);
  expect(requests.filter(r => r.method === 'DELETE' && r.url.endsWith('20000000-0000-4000-8000-000000000002'))).toHaveLength(1);
});

for (const mode of ['listEmpty', 'listMalformed']) test(`@golden personal index list ${mode} stays truthful`, async ({ page }) => {
  await mount(page, `?personalItemProof=${mode}`);
  if (mode === 'listEmpty') await expect(page.getByText(/No connected assets yet/)).toBeVisible();
  else {
    await expect(page.getByText('Personal library unavailable', { exact: true })).toBeVisible();
    await expect(page.getByText(/No connected assets yet/)).toHaveCount(0);
  }
  expect(await page.evaluate(() => (window as unknown as { libraryRequests: { method: string }[] }).libraryRequests.some(row => row.method !== 'GET'))).toBe(false);
});

for (const decision of ['control', 'editorial'] as const) test(`@golden committed Owner decision keeps warning after swallowed ${decision} refresh failure`, async ({ page }) => {
  const evidence = await mount(page, '?ownerDecisionReceipt=1');
  await page.getByRole('button', { name: 'Review & manage', exact: true }).click();
  await page.getByRole('button', { name: 'Manage', exact: true }).click();
  if (decision === 'editorial') await page.getByRole('combobox', { name: 'Review outcome', exact: true }).selectOption('pending');
  await page.getByRole('button', { name: decision === 'control' ? 'Save control' : 'Save editorial review', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: decision === 'control' ? 'Asset control committed' : 'Editorial review committed' })).toContainText('Refresh or activity is incomplete');
  await expect(page.getByText('The owner override and automatic recommendation are now synchronized.', { exact: true })).toHaveCount(0);
  const requests = await page.evaluate(() => (window as typeof window & { libraryRequests: { method: string; url: string }[] }).libraryRequests);
  if (decision === 'editorial') {
    const reviewRead = requests.findIndex(request => request.method === 'GET' && request.url === '/api/pipeline/10000000-0000-4000-8000-000000000001?view=editorial');
    expect(reviewRead).toBeGreaterThanOrEqual(0); expect(reviewRead).toBeLessThan(requests.findIndex(request => request.method === 'PUT'));
  }
  expect(requests.filter(request => request.method === 'PUT')).toHaveLength(1);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});
for (const receipt of ['missing', 'wrongTarget', 'inconsistent'] as const) test(`@golden Owner review ${receipt} receipt stays unconfirmed`, async ({ page }) => {
  await mount(page, `?ownerDecisionReceipt=${receipt}`);
  await page.getByRole('button', { name: 'Review & manage', exact: true }).click();
  await page.getByRole('button', { name: 'Manage', exact: true }).click();
  await page.getByRole('combobox', { name: 'Review outcome', exact: true }).selectOption('pending');
  await page.getByRole('button', { name: 'Save editorial review', exact: true }).click();
  const status = page.getByRole('status').filter({ hasText: 'Editorial review not confirmed' });
  await expect(status).toContainText('The exact decision receipt could not be confirmed.');
  await expect(status).toContainText('Read this exact revision before any further write; do not replay automatically.');
  await expect(page.getByRole('button', { name: 'Save editorial review', exact: true })).toBeVisible();
  const requests = await page.evaluate(() => (window as typeof window & { libraryRequests: { method: string }[] }).libraryRequests);
  expect(requests.filter(request => request.method === 'PUT')).toHaveLength(1);
});
for (const decision of ['control', 'editorial'] as const) test(`@golden Owner ${decision} commit preserves failed contextual refresh`, async ({ page }) => {
  await mount(page, '?ownerDecisionReceipt=callbackFalse');
  await page.getByRole('button', { name: 'Review & manage', exact: true }).click();
  await page.getByRole('button', { name: 'Manage', exact: true }).click();
  if (decision === 'editorial') await page.getByRole('combobox', { name: 'Review outcome', exact: true }).selectOption('pending');
  await page.getByRole('button', { name: decision === 'control' ? 'Save control' : 'Save editorial review', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: decision === 'control' ? 'Asset control committed' : 'Editorial review committed' })).toContainText('Refresh or activity is incomplete');
  const requests = await page.evaluate(() => (window as typeof window & { libraryRequests: { method: string }[] }).libraryRequests);
  expect(requests.filter(request => request.method === 'PUT')).toHaveLength(1);
});
test('@golden source evidence receipt preserves committed observations and audit refresh warnings', async ({ page }) => {
  const evidence = await mount(page, '?sourceEvidenceReceipt=followups');
  const trace = page.getByRole('textbox', { name: 'Technical source trace', exact: true });
  await trace.fill('Exact observed parent source');
  await page.getByRole('button', { name: 'Record source evidence', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Recording…', exact: true })).toBeVisible();
  await expect(trace).toBeDisabled();
  await page.evaluate(() => (window as typeof window & { releaseEvidencePost: () => void }).releaseEvidencePost());
  const status = page.getByRole('region', { name: 'Correction source evidence' }).getByRole('status');
  await expect(status).toContainText('Evidence version 1 committed');
  await expect(status).toContainText('Audit activity is incomplete');
  await expect(status).toContainText('Library refresh is incomplete');
  await expect(trace).toHaveValue('Exact observed parent source');
  expect((await page.evaluate(() => (window as typeof window & { libraryRequests: { method: string }[] }).libraryRequests)).filter(request => request.method === 'PUT')).toHaveLength(1);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});
test('@golden source evidence receipt unstructured failure requires readback without blind replay', async ({ page }) => {
  const evidence = await mount(page, '?sourceEvidenceReceipt=uncertain');
  await page.getByRole('textbox', { name: 'Technical source trace', exact: true }).fill('Exact observed source');
  await page.getByRole('button', { name: 'Record source evidence', exact: true }).click();
  const status = page.getByRole('region', { name: 'Correction source evidence' }).getByRole('status');
  await expect(status).toContainText('Read this exact revision/evidence before any further write');
  await expect(status).toContainText('do not replay automatically');
  await expect(status).not.toContainText('retry the same request');
  expect((await page.evaluate(() => (window as typeof window & { libraryRequests: { method: string }[] }).libraryRequests)).filter(request => request.method === 'PUT')).toHaveLength(1);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

for (const outcome of ['uncertain', 'rejected'] as const) for (const decision of ['control', 'editorial'] as const) test(`@golden Owner ${decision} decision distinguishes ${outcome} outcome without retry`, async ({ page }) => {
  const evidence = await mount(page, `?ownerDecisionReceipt=${outcome}`);
  await page.getByRole('button', { name: 'Review & manage', exact: true }).click();
  await page.getByRole('button', { name: 'Manage', exact: true }).click();
  if (decision === 'editorial') await page.getByRole('combobox', { name: 'Review outcome', exact: true }).selectOption('pending');
  await page.getByRole('button', { name: decision === 'control' ? 'Save control' : 'Save editorial review', exact: true }).click();
  const title = `${decision === 'control' ? 'Asset control' : 'Editorial review'} ${outcome === 'uncertain' ? 'not confirmed' : 'not saved'}`;
  const status = page.getByRole('status').filter({ hasText: title });
  await expect(status).toBeVisible();
  if (outcome === 'uncertain') {
    await expect(status).toContainText('Read this exact revision before any further write; do not replay automatically');
    await expect(status).not.toContainText('not saved');
  } else await expect(status).toContainText('decision rejected');
  const requests = await page.evaluate(() => (window as typeof window & { libraryRequests: { method: string; url: string }[] }).libraryRequests);
  if (decision === 'editorial') {
    const reviewRead = requests.findIndex(request => request.method === 'GET' && request.url === '/api/pipeline/10000000-0000-4000-8000-000000000001?view=editorial');
    expect(reviewRead).toBeGreaterThanOrEqual(0); expect(reviewRead).toBeLessThan(requests.findIndex(request => request.method === 'PUT'));
  }
  expect(requests.filter(request => request.method === 'PUT')).toHaveLength(1);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

for (const outcome of ['uncertain', 'unstructured', 'conflict'] as const) test(`@golden Published classification ${outcome} keeps reviewed values without replay`, async ({ page }) => {
  const evidence = await mount(page, `?classificationReceipt=${outcome}`);
  const family = page.getByRole('textbox', { name: 'Visual family / pack', exact: true });
  await family.fill('Reviewed family');
  await page.getByRole('button', { name: 'Save classification', exact: true }).click();
  const error = page.getByRole('alert');
  if (outcome === 'conflict') await expect(error).toContainText('published revision or classification changed');
  else { await expect(error).toContainText('do not replay automatically'); await expect(error).not.toContainText('Retry the same request'); }
  await expect(family).toHaveValue('Reviewed family');
  await expect(page.getByRole('button', { name: 'Reload current values', exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as typeof window & { classificationRefreshes?: number }).classificationRefreshes ?? 0)).toBe(0);
  expect((await page.evaluate(() => (window as typeof window & { libraryRequests: { method: string }[] }).libraryRequests)).filter(request => request.method === 'POST')).toHaveLength(1);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});
for (const outcome of ['committed', 'readback'] as const) test(`@golden Published classification ${outcome} preserves commit through follow-up failure`, async ({ page }) => {
  const evidence = await mount(page, `?classificationReceipt=${outcome}`);
  await page.getByRole('textbox', { name: 'Visual family / pack', exact: true }).fill('Reviewed family');
  await page.getByRole('button', { name: 'Save classification', exact: true }).click();
  const status = page.getByRole('region', { name: 'Published classification', exact: true }).getByRole('status');
  if (outcome === 'committed') {
    await expect(status).toContainText('Classification committed.'); await expect(status).toContainText('Library refresh is pending');
    await page.evaluate(() => (window as typeof window & { releaseClassificationRefresh: () => void }).releaseClassificationRefresh());
    await expect(status).toContainText('Library refresh is incomplete');
  } else await expect(status).toContainText('Exact classification readback is unavailable');
  await expect(status).toContainText('Classification committed.'); await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reload current values', exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as typeof window & { classificationCloses?: number }).classificationCloses ?? 0)).toBe(0);
  expect((await page.evaluate(() => (window as typeof window & { libraryRequests: { method: string }[] }).libraryRequests)).filter(request => request.method === 'POST')).toHaveLength(1);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});
test('@golden Published classification healthy commit retains ordinary close behavior', async ({ page }) => {
  const evidence = await mount(page, '?classificationReceipt=success');
  await page.getByRole('textbox', { name: 'Visual family / pack', exact: true }).fill('Reviewed family');
  await page.getByRole('button', { name: 'Save classification', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as typeof window & { classificationCloses?: number }).classificationCloses ?? 0)).toBe(1);
  expect(await page.evaluate(() => (window as typeof window & { classificationRefreshes?: number }).classificationRefreshes ?? 0)).toBe(1);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

test('@golden Published classification preserves committed result when actual Library refresh reports failure', async ({ page }) => {
  const evidence = await mount(page, '?classificationReceipt=libraryFailure');
  await page.getByRole('textbox', { name: 'Visual family / pack', exact: true }).fill('Reviewed family');
  await page.getByRole('button', { name: 'Save classification', exact: true }).click();
  const status = page.getByRole('region', { name: 'Published classification', exact: true }).getByRole('status');
  await expect(status).toContainText('Classification committed.');
  await expect(status).toContainText('Library refresh is incomplete');
  await expect(page.getByRole('button', { name: 'Reload current values', exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as typeof window & { classificationCloses?: number }).classificationCloses ?? 0)).toBe(0);
  expect((await page.evaluate(() => (window as typeof window & { libraryRequests: { method: string }[] }).libraryRequests)).filter(request => request.method === 'POST')).toHaveLength(1);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

for (const mode of ['success', 'activity', 'refreshFalse', 'refreshThrow', 'deferred']) test(`@golden Media presentation ${mode} preserves the confirmed receipt`, async ({ page }) => {
  const evidence = await mount(page, `?mediaReceipt=${mode}`);
  await page.getByRole('button', { name: 'Prepare presentation revision', exact: true }).click();
  await page.getByLabel('Candidate tile mode').selectOption('contain');
  await page.getByRole('button', { name: 'Create pending revision', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Revision 4 confirmed: submitted, editorial pending');
  if (mode === 'activity') await expect(page.getByRole('status')).toContainText('activity recording is incomplete');
  if (mode === 'deferred') await page.evaluate(() => (window as typeof window & { releaseMediaRefresh: () => void }).releaseMediaRefresh());
  if (['refreshFalse','refreshThrow','deferred'].includes(mode)) await expect(page.getByRole('alert')).toContainText('revision is confirmed');
  await expect(page.getByRole('button', { name: /Create pending revision|Read exact attempt receipt/ })).toHaveCount(0);
  const requests = await page.evaluate(() => (window as typeof window & { libraryRequests: { method: string }[] }).libraryRequests);
  expect(requests.filter(request => request.method === 'POST')).toHaveLength(1); expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});
for (const mode of ['uncertain', 'unstructured', 'nullReceipt', 'unavailableReceipt']) test(`@golden Media presentation ${mode} reconciles by read without another copy request`, async ({ page }) => {
  const evidence = await mount(page, `?mediaReceipt=${mode}`);
  await page.getByRole('button', { name: 'Prepare presentation revision', exact: true }).click();
  await page.getByLabel('Candidate tile mode').selectOption('contain');
  await page.getByRole('button', { name: 'Create pending revision', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('do not copy or replay automatically');
  await expect(page.getByLabel('Candidate tile mode')).toBeDisabled();
  await page.getByRole('button', { name: 'Read exact attempt receipt', exact: true }).click();
  if (['uncertain','unstructured'].includes(mode)) await expect(page.getByRole('status')).toContainText('Revision 4 recovered: submitted, editorial pending');
  else { await expect(page.getByRole('status')).toHaveCount(0); await expect(page.getByRole('alert')).toContainText(mode === 'nullReceipt' ? 'No receipt was observed' : 'outcome is unconfirmed'); }
  const requests = await page.evaluate(() => (window as typeof window & { libraryRequests: { url: string; method: string; body?: string }[] }).libraryRequests);
  const post = requests.filter(request => request.method === 'POST'); expect(post).toHaveLength(1);
  const lookup = new URL(requests.at(-1)!.url, 'http://localhost'); const saved = JSON.parse(post[0].body!);
  expect(lookup.searchParams.get('submissionKey')).toBe(saved.submissionKey); expect(JSON.parse(lookup.searchParams.get('presentation')!)).toEqual(saved.presentation);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

for (const kind of ['program','routing'] as const) for (const mode of ['success','activity','refreshFalse','refreshThrow','deferred','uncertain','unstructured']) test(`@golden Pipeline configuration ${kind} ${mode} reports native outcome truthfully`, async ({ page }) => {
  const evidence = await mount(page, `?${kind === 'program' ? 'programReceipt' : 'routingReceipt'}=${mode}`);
  const save = kind === 'program' ? page.getByRole('button', { name: 'Save Contributor program', exact: true }) : page.getByRole('button', { name: 'Save automatic', exact: true });
  await expect(save).toBeVisible(); await save.click();
  const status = page.locator('p[role="status"]');
  if (['uncertain','unstructured'].includes(mode)) {
    await expect(status).toContainText('outcome is unconfirmed'); await expect(status).toContainText('do not replay automatically');
  } else {
    await expect(status).toContainText(kind === 'program' ? 'Program rules saved; governed global rebalance acknowledged' : 'Studio placement saved for Synthetic routed icon');
    if (mode === 'activity') await expect(status).toContainText('audit activity is incomplete');
    if (mode === 'deferred') { await expect(page.getByRole('button', { name: kind === 'program' ? 'Saving Contributor program...' : 'Saving...', exact: true })).toBeDisabled(); await page.evaluate(() => (window as typeof window & { releaseConfigurationRefresh: () => void }).releaseConfigurationRefresh()); }
    if (['refreshFalse','refreshThrow','deferred'].includes(mode)) await expect(status).toContainText('refresh is incomplete');
    await expect(status).not.toContainText('not saved');
  }
  const writes = (await page.evaluate(() => (window as typeof window & { libraryRequests: { method: string }[] }).libraryRequests)).filter(request => request.method === 'PUT'); expect(writes).toHaveLength(1); expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

for (const mode of ['success','activity','refreshFalse','refreshThrow','deferred','uncertain','unstructured']) test(`@golden Owner Inbox ${mode} preserves exact committed or uncertain workflow status`, async ({ page }) => {
  const evidence = await mount(page, `?inboxReceipt=${mode}`);
  await expect(page.getByText('Synthetic Inbox workflow', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  const status = page.locator('p[role="status"]');
  if (['uncertain','unstructured'].includes(mode)) {
    await expect(status).toContainText('outcome is unconfirmed'); await expect(status).toContainText('do not replay automatically');
    await expect(page.getByText('Synthetic Inbox workflow', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(page.getByText('Synthetic Inbox workflow', { exact: true })).toHaveCount(0);
    await expect(status).toContainText('outcome is unconfirmed');
  } else {
    await expect(status).toContainText('Message closed. Status commit is confirmed');
    await expect(page.getByText('Synthetic Inbox workflow', { exact: true })).toHaveCount(0);
    if (mode === 'activity') await expect(status).toContainText('Owner activity is incomplete');
    if (mode === 'deferred') await page.evaluate(() => (window as typeof window & { releaseInboxRefresh: () => void }).releaseInboxRefresh());
    if (['refreshFalse','refreshThrow','deferred'].includes(mode)) await expect(status).toContainText('Inbox refresh is incomplete');
    await expect(status).not.toContainText('not updated');
  }
  const requests = await page.evaluate(() => (window as typeof window & { libraryRequests: { url: string; method: string; body?: string }[] }).libraryRequests);
  const writes = requests.filter(request => request.method === 'PATCH'); expect(writes).toHaveLength(1); expect(writes[0].url).toBe('/api/owner/contact-requests/1f5bd520-ff5c-4e25-bcb3-c1e828c277ab'); expect(JSON.parse(writes[0].body!)).toEqual({ status: 'closed' });
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});

for (const mode of ['success','activity','readback','uncertain','unstructured','conflict']) test(`@golden Owner Studio dependency ${mode} keeps exact reconciliation receipt`, async ({ page }) => {
  const evidence = await mount(page, `?dependencyReceipt=${mode}`);
  await page.getByLabel('Studio document ID').fill('8856f600-6c95-4835-8733-3ecb0ceb951d');
  await page.getByLabel('Expected Studio revision').fill('7');
  const reconcile = page.getByRole('button', { name: 'Reconcile exact Studio revision', exact: true });
  await reconcile.click();
  if (mode === 'conflict') { await expect(page.getByRole('alert')).toContainText('Studio revision changed'); await expect(reconcile).toBeEnabled(); }
  else if (['uncertain','unstructured'].includes(mode)) {
    await expect(page.getByText(/Outcome uncertain:/)).toBeVisible(); await expect(reconcile).toBeDisabled();
    await page.getByRole('button', { name: 'Read exact persisted dependency state', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Persisted dependency state: complete');
    await expect(page.getByRole('status')).toContainText('does not prove a previous operation committed'); await expect(reconcile).toBeDisabled();
    await expect(page.getByText(/Reconciliation acknowledged/)).toHaveCount(0);
  } else {
    await expect(page.getByText(/Reconciliation acknowledged for document/)).toBeVisible();
    if (mode === 'activity') await expect(page.locator('p[role="status"]')).toContainText('Owner activity is incomplete');
    if (mode === 'readback') await expect(page.locator('p[role="status"]')).toContainText('readback is unavailable');
    await expect(page.getByText(/is not deletion permission/).first()).toBeVisible();
  }
  const writes = (await page.evaluate(() => (window as typeof window & { libraryRequests: { method: string; body?: string }[] }).libraryRequests)).filter(request => request.method === 'POST');
  expect(writes).toHaveLength(1); expect(JSON.parse(writes[0].body!)).toEqual({ documentId: '8856f600-6c95-4835-8733-3ecb0ceb951d', expectedRevision: 7 });
  expect(evidence.errors).toEqual([]); expect(evidence.mutations).toEqual([]);
});

for(const mode of ['healthy','refresh','invalidation','unknown','unknownPartial','unknownMalformed','unknownWrongId','unknownUnavailable','unknownTimeout','unknownOpaque','rejected'])test(`@golden actual Library vote receipt ${mode} preserves exact outcome`,async({page})=>{
 await mount(page,`?queueActual=1&scope=pipeline&voteReceipt=${mode}`);
 await page.getByLabel('Pipeline discovery mode').selectOption('revisions');
 await page.getByLabel('pipeline Library objects').locator('article').first().locator('button[id^="library-object-"]').dblclick();
 const vote=page.getByRole('button',{name:/Vote up on/}).first();await expect(vote).toBeEnabled();await vote.click();
 if(mode.startsWith('unknown')){
  await expect(page.getByText('Vote not confirmed',{exact:true})).toBeVisible();
  await expect(vote).toBeDisabled();
  await page.getByRole('button',{name:'Read exact vote engagement'}).click();
  if(mode==='unknown')await expect(page.getByRole('button',{name:'Allow a new explicit vote'})).toBeVisible();
  else { await expect(page.getByText(/Exact engagement is unavailable/)).toBeVisible(); await expect(page.getByRole('button',{name:'Allow a new explicit vote'})).toHaveCount(0); await expect(vote).toBeDisabled(); }
 }else await expect(page.getByText(mode==='rejected'?'Vote rejected':'Vote recorded',{exact:true})).toBeVisible();
 if(mode==='refresh'||mode==='invalidation')await expect(page.getByRole('region',{name:'Notifications (F8)'}).getByText(/vote committed; refresh is incomplete/)).toBeVisible();
 const writes=await page.evaluate(()=>(window as unknown as {libraryRequests:{url:string;method:string}[]}).libraryRequests.filter(r=>r.method==='POST'&&r.url.endsWith('/vote')));expect(writes).toHaveLength(1);
 await expect(page.getByLabel('pipeline Library objects').locator('article').first()).toBeVisible();
});


for (const oldResult of ['success', 'failure'] as const) test(`@golden Library exact heart read wins over older collection ${oldResult}`, async ({ page }) => {
  await mount(page, `?queueActual=1&scope=pipeline&heartRace=${oldResult}`);
  await page.getByLabel('Pipeline discovery mode').selectOption('revisions');
  await page.getByLabel('pipeline Library objects').locator('article').first().locator('button[id^="library-object-"]').dblclick();
  const heart = page.getByRole('button', { name: /^Heart / }).first();
  await expect(heart).toBeEnabled();
  await heart.click();
  await expect(page.getByText('Heart not confirmed', { exact: true })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('cardforge:pipeline-engagement-changed')));
  await expect.poll(() => page.evaluate(() => Boolean((window as typeof window & { releaseHeartRead?: () => void }).releaseHeartRead))).toBe(true);
  await page.getByRole('button', { name: 'Read exact heart status' }).click();
  await page.getByRole('button', { name: 'Allow a new explicit heart action' }).click();
  await page.evaluate(() => window.dispatchEvent(new Event('cardforge:pipeline-engagement-changed')));
  await expect.poll(() => page.evaluate(() => Boolean((window as typeof window & { releaseNewHeartRead?: () => void }).releaseNewHeartRead))).toBe(true);
  await page.evaluate(() => (window as typeof window & { releaseHeartRead: () => void }).releaseHeartRead());
  await expect(page.getByRole('button', { name: /^Remove heart from / }).first()).toBeDisabled();
  await page.evaluate(() => (window as typeof window & { releaseNewHeartRead: () => void }).releaseNewHeartRead());
  await expect(page.getByRole('button', { name: /^Remove heart from / }).first()).toBeEnabled();
  await page.getByRole('button', { name: /^Remove heart from / }).first().click();
  const writes = await page.evaluate(() => (window as typeof window & { libraryRequests: { url: string; method: string; body?: string }[] }).libraryRequests.filter(entry => entry.url === '/api/pipeline/hearts' && entry.method === 'POST'));
  expect(writes).toHaveLength(2);
  expect(JSON.parse(writes[0].body!).hearted).toBe(true);
  expect(JSON.parse(writes[1].body!).hearted).toBe(false);
});

for (const state of ['Pending', 'Unavailable'] as const) test(`@golden Library committed vote retains exact state when refresh is ${state}`, async ({ page }) => {
  await mount(page, `?queueActual=1&scope=pipeline&voteReceipt=committed${state}`);
  await page.getByLabel('Pipeline discovery mode').selectOption('revisions');
  await page.getByLabel('pipeline Library objects').locator('article').first().locator('button[id^="library-object-"]').dblclick();
  const vote = page.getByRole('button', { name: /Vote up on/ }).first();
  await vote.click();
  if (state === 'Pending') {
    await expect.poll(() => page.evaluate(() => Boolean((window as typeof window & { releaseVoteRead?: () => void }).releaseVoteRead))).toBe(true);
    await expect(vote).toBeDisabled();
    for (const control of await page.getByRole('button', { name: /Vote (up|down) (on|for)/ }).all()) await expect(control).toBeDisabled();
    await page.evaluate(() => (window as typeof window & { releaseVoteRead: () => void }).releaseVoteRead());
  } else {
    await expect(page.getByText('Vote recorded', { exact: true })).toBeVisible();
    await expect(page.getByText(/Vote committed. Exact engagement is unavailable/)).toBeVisible();
    await expect(vote).toBeDisabled();
    await page.evaluate(() => { (window as typeof window & { voteReadAvailable: boolean }).voteReadAvailable = true; });
    await page.getByRole('button', { name: 'Read exact vote engagement' }).click();
    await expect(vote).toHaveAttribute('data-active', 'true');
    await expect(vote).toContainText('3');
    await page.getByRole('button', { name: 'Allow a new explicit vote' }).click();
  }
  await expect(vote).toHaveAttribute('data-active', 'true');
  await expect(vote).toContainText('3');
  await expect(vote).toBeEnabled();
  const writes = await page.evaluate(() => (window as typeof window & { libraryRequests: { url: string; method: string }[] }).libraryRequests.filter(entry => entry.method === 'POST' && entry.url.endsWith('/vote')));
  expect(writes).toHaveLength(1);
});

test('@golden Library refreshes exact displayed vote after another feedback event', async ({ page }) => {
  await mount(page, '?queueActual=1&scope=pipeline&voteReceipt=committedExternal');
  await page.getByLabel('Pipeline discovery mode').selectOption('revisions');
  await page.getByLabel('pipeline Library objects').locator('article').first().locator('button[id^="library-object-"]').dblclick();
  const up = page.getByRole('button', { name: /Vote up on/ }).first();
  const down = page.getByRole('button', { name: /Vote down on/ }).first();
  await up.click();
  await expect(up).toHaveAttribute('data-active', 'true');
  await expect(up).toContainText('3');
  await page.evaluate(() => { const proof = window as typeof window & { voteReadUnavailable: boolean; voteExternalValue: string }; proof.voteReadUnavailable = true; proof.voteExternalValue = 'negative'; window.dispatchEvent(new Event('cardforge:pipeline-engagement-changed')); });
  await expect(page.getByText('Exact vote engagement is unavailable. Read it before another vote.')).toBeVisible();
  await expect(up).toBeDisabled();
  await expect(down).toBeDisabled();
  await page.evaluate(() => { (window as typeof window & { voteReadUnavailable: boolean }).voteReadUnavailable = false; });
  await page.getByRole('button', { name: 'Retry exact vote engagement' }).click();
  await expect(down).toHaveAttribute('data-active', 'true');
  await expect(down).toContainText('2');
  await expect(up).toHaveAttribute('data-active', 'false');
  await expect(up).toBeEnabled();
});

test('@golden Pipeline notice refreshes a stale Library before opening the exact active revision', async ({page}) => {
  const evidence = await mount(page, '?queueActual=1&noticeProof=1&noticeStaleLibrary=1&noticeContributor=1');
  await page.getByRole('button',{name:/Notifications/}).click();
  await page.getByRole('button',{name:/Compare Shared material/}).click();
  await expect(page.locator('#pipeline-review-revision-10000000-0000-4000-8000-000000000002')).toHaveAttribute('aria-current','true');
  await expect(page.getByLabel('Shared Pipeline Trash')).toHaveCount(0);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});
test('@golden Pipeline notice selects the exact revision and stays read after moving a vote', async ({page}) => {
  const evidence = await mount(page, '?queueActual=1&noticeProof=1');
  await page.getByRole('button',{name:/Notifications/}).click();
  const notice = page.getByRole('button',{name:/Compare Shared material/});
  await notice.click();
  await expect(page.locator('#pipeline-review-revision-10000000-0000-4000-8000-000000000002')).toHaveAttribute('aria-current','true');
  await page.getByRole('button',{name:/Vote up on Shared material revision 2/}).click();
  await expect.poll(async () => page.evaluate(() => (window as typeof window & {libraryRequests:{method:string}[]}).libraryRequests.filter(x=>x.method==='POST').length)).toBe(1);
  await page.getByRole('button',{name:/Vote down on Shared material revision 3/}).click();
  await expect.poll(async () => page.evaluate(() => (window as typeof window & {libraryRequests:{method:string}[]}).libraryRequests.filter(x=>x.method==='POST').length)).toBe(2);
  await page.getByRole('button',{name:/Notifications/}).click();
  await expect(notice.locator('[aria-label="Unread"]')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(notice.locator('[aria-label="Unread"]')).toHaveCount(0);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});
for (const trashKind of ['noticeTrash', 'noticeCatalogTrash']) test(`@golden Pipeline notice opens the exact eligible revision in ${trashKind}`, async ({page}) => {
  const evidence = await mount(page, `?queueActual=1&noticeProof=1&${trashKind}=1`);
  await page.getByRole('button',{name:/Notifications/}).click();
  await page.getByRole('button',{name:/Compare Shared material/}).click();
  await expect(page.locator('#shared-trash-10000000-0000-4000-8000-000000000002')).toHaveAttribute('aria-current','true');
  await expect(page.getByLabel('Exact options for 10000000-0000-4000-8000-000000000002')).toBeVisible();
  await page.getByRole('button',{name:/Notifications/}).click();
  await expect(page.getByRole('button',{name:/Compare Shared material/}).locator('[aria-label="Unread"]')).toHaveCount(0);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});
test('@golden Pipeline notice refuses an unavailable exact revision', async ({page}) => {
  const evidence = await mount(page, '?queueActual=1&noticeProof=1&noticeRevoked=1');
  await page.getByRole('button',{name:/Notifications/}).click();
  await page.getByRole('button',{name:/Compare Shared material/}).click();
  await expect(page.getByText('This exact Pipeline revision is no longer available for review.',{exact:true})).toBeVisible();
  await expect(page.locator('[aria-current="true"][id^="pipeline-review-revision-"]')).toHaveCount(0);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});
test('@golden Pipeline notice reports an unavailable Library without claiming the revision was removed', async ({page}) => {
  const evidence = await mount(page, '?queueActual=1&noticeProof=1&noticeUnavailable=1');
  await page.getByRole('button',{name:/Notifications/}).click();
  await page.getByRole('button',{name:/Compare Shared material/}).click();
  await expect(page.getByText('The exact Pipeline revision could not be confirmed. Try the notice again.',{exact:true})).toBeVisible();
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});
test('@golden Pipeline notice does not infer Trash when neither projection confirms the exact revision', async ({page}) => {
  const evidence = await mount(page, '?queueActual=1&noticeProof=1&noticeMissingEverywhere=1');
  await page.getByRole('button',{name:/Notifications/}).click();
  await page.getByRole('button',{name:/Compare Shared material/}).click();
  await expect(page.getByText('The exact Pipeline revision could not be confirmed. Try the notice again.',{exact:true})).toBeVisible();
  await expect(page.getByLabel('Shared Pipeline Trash')).toHaveCount(0);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});
test('@golden Desk notice hands the exact revision to Pipeline Library', async ({page}) => {
  const evidence = await mount(page, '?deskActual=1&deskMenu=1&noticeProof=1');
  await page.getByRole('button',{name:/Notifications/}).click();
  await page.getByRole('button',{name:/Compare Shared material/}).click();
  await expect.poll(async () => page.evaluate(() => (window as typeof window & {libraryNavigations:string[]}).libraryNavigations)).toEqual(['/account?section=library&scope=pipeline&reviewSubmission=10000000-0000-4000-8000-000000000002&reviewLineage=20000000-0000-4000-8000-000000000001']);
  expect(evidence.mutations).toEqual([]); expect(evidence.errors).toEqual([]);
});
