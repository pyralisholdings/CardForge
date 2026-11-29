import { buildSync } from 'esbuild';
import { expect, test } from '@playwright/test';

const bundle = buildSync({ entryPoints: ['tests/product/fixtures/pipelineUploadRecovery.tsx'], bundle: true,
  platform: 'browser', format: 'iife', write: false, define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' } });
const path = 'pipeline-owned-v1/11111111-1111-4111-8111-111111111111/source.png';
const submissionId = '22222222-2222-4222-8222-222222222222';

for (const committed of [true, false, null, 'discard', 'discard-unconfirmed', 'discard-completed', 'corrupt'] as const) test(`recovers the same upload after ${String(committed)} lost acknowledgement`, async ({ page }) => {
  let planCount = 0; let uploadCount = 0; let posts = 0; let cleanups = 0; let owned = false;
  let cleanupState: 'none' | 'committed' | 'completed' = 'none';
  const payloads: unknown[] = [];
  await page.route('**/*', async route => {
    const request = route.request(); const url = new URL(request.url());
    if (url.pathname === '/__upload-recovery') return route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' });
    if (url.pathname === '/api/pipeline/upload-plan' && request.method() === 'POST') {
      planCount++; return route.fulfill({ json: { upload: { signedUrl: 'http://localhost:9002/__signed-upload?secret=fixture', storagePath: path, fileName: 'fixture.png', fileSizeBytes: 4, mimeType: 'image/png', maxFileSizeBytes: 100 } } });
    }
    if (url.pathname === '/api/pipeline/upload-plan' && request.method() === 'DELETE') {
      cleanups++;
      if (committed === 'discard-unconfirmed') { cleanupState = 'committed'; return route.abort('failed'); }
      cleanupState = 'completed';
      return committed === 'discard-completed' ? route.abort('failed') : route.fulfill({ json: { removed: true } });
    }
    if (url.pathname === '/__signed-upload') { uploadCount++; return route.fulfill({ status: 200 }); }
    if (url.pathname === '/api/pipeline' && request.method() === 'POST') {
      expect(request.headers()['x-pipeline-contributor']).toBe('fixture-author');
      if (url.searchParams.has('lookup')) {
        if (committed === null || cleanupState === 'committed') return route.fulfill({ status: 503, json: { error: 'uncertain' } });
        return route.fulfill({ json: { receipt: cleanupState === 'completed' ? { state: 'discarded', submissionId: null } : owned ? { state: 'owned', submissionId } : { state: 'pending', submissionId: null } } });
      }
      payloads.push(request.postDataJSON()); posts++;
      if (posts === 1) { owned = committed === true; return route.abort('failed'); }
      owned = true; return route.fulfill({ status: 201, json: { submitted: true } });
    }
    return route.abort();
  });
  const boot = async (actor = 'fixture-author') => {
    await page.goto(`http://localhost:9002/__upload-recovery?actor=${actor}`);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
  };
  await boot();
  await page.getByLabel('Specialties').selectOption('general');
  await page.locator('#pipeline-asset-name').fill('Fixture icon');
  await page.getByLabel('Icon source file').setInputFiles({ name: 'fixture.png', mimeType: 'image/png', buffer: Buffer.from([1, 2, 3, 4]) });
  await page.getByLabel('Creator, sources, licenses and publication rights').fill('Original test art; publication rights held.');
  await page.getByLabel('AI assistance').selectOption('none');
  await page.getByRole('button', { name: 'Send to Forge Review' }).click();
  await expect(page.getByText('Submission outcome unconfirmed', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Saved submission attempt' })).toBeVisible();
  const saved = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('cardforge-browser-storage'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    return await new Promise<unknown>((resolve, reject) => { const request = db.transaction('key-value').objectStore('key-value').get('pipeline-upload-attempt-v1:fixture-author'); request.onsuccess = () => { db.close(); resolve(request.result); }; request.onerror = () => reject(request.error); });
  });
  expect(JSON.stringify(saved)).not.toContain('__signed-upload');
  expect(JSON.stringify(saved)).not.toContain('secret=fixture');
  expect(cleanups).toBe(0);
  if (committed === 'corrupt') {
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('cardforge-browser-storage'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction('key-value', 'readwrite'); const store = transaction.objectStore('key-value');
        const request = store.get('pipeline-upload-attempt-v1:fixture-author');
        request.onsuccess = () => { const attempt = request.result; attempt.payload.name = 'Changed snapshot'; store.put(attempt, 'pipeline-upload-attempt-v1:fixture-author'); };
        transaction.oncomplete = () => { db.close(); resolve(); }; transaction.onerror = () => reject(transaction.error);
      });
    });
    await boot();
    await expect(page.getByRole('alert')).toContainText('cannot be read safely');
    await expect(page.getByRole('button', { name: 'Send to Forge Review' })).toBeDisabled();
    expect(posts).toBe(1); expect(cleanups).toBe(0); return;
  }
  await boot('another-actor');
  await expect(page.getByRole('region', { name: 'Saved submission attempt' })).toHaveCount(0);
  await boot();
  await page.getByRole('button', { name: 'Check submission outcome' }).click();
  if (committed === null) {
    await expect(page.getByRole('alert')).toContainText('still unconfirmed');
    await expect(page.getByRole('button', { name: 'Retry original submission' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Send to Forge Review' })).toBeDisabled();
    expect(planCount).toBe(1); expect(uploadCount).toBe(1); expect(cleanups).toBe(0); expect(posts).toBe(1);
    return;
  }
  if (committed === 'discard' || committed === 'discard-unconfirmed' || committed === 'discard-completed') {
    await page.getByRole('button', { name: 'Discard pending upload' }).click();
    if (committed === 'discard') await expect(page.getByRole('region', { name: 'Saved submission attempt' })).toHaveCount(0);
    else {
      await expect(page.getByRole('region', { name: 'Saved submission attempt' })).toBeVisible();
      await expect(page.getByRole('alert')).toContainText('cleanup could not be confirmed');
      await expect(page.getByRole('button', { name: 'Discard pending upload' })).toHaveCount(0);
      await boot();
      await page.getByRole('button', { name: 'Check submission outcome' }).click();
      if (committed === 'discard-completed') {
        await expect(page.getByText('Pending upload discarded', { exact: true })).toBeVisible();
        await expect(page.getByRole('region', { name: 'Saved submission attempt' })).toHaveCount(0);
      } else {
        await expect(page.getByRole('alert')).toContainText('still unconfirmed');
        await expect(page.getByRole('region', { name: 'Saved submission attempt' })).toBeVisible();
      }
    }
    expect(cleanups).toBe(1); expect(posts).toBe(1); expect(planCount).toBe(1);
    return;
  }
  if (!committed) await page.getByRole('button', { name: 'Retry original submission' }).click();
  await expect(page.getByRole('region', { name: 'Saved submission attempt' })).toContainText(submissionId);
  expect(planCount).toBe(1); expect(uploadCount).toBe(1); expect(cleanups).toBe(0);
  expect(posts).toBe(committed ? 1 : 2);
  if (!committed) expect(payloads[1]).toEqual(payloads[0]);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Saved submission attempt' })).toHaveCount(0);
});

for (const missing of ['locks', 'indexedDB'] as const) test(`explains unavailable ${missing} before uploading`, async ({ page }) => {
  let plans = 0;
  await page.addInitScript((feature) => {
    if (feature === 'locks') Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
    else Object.defineProperty(window, 'indexedDB', { value: undefined, configurable: true });
  }, missing);
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/__upload-recovery') return route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' });
    if (url.pathname === '/api/pipeline/upload-plan') plans++;
    return route.abort();
  });
  await page.goto('http://localhost:9002/__upload-recovery');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await expect(page.getByRole('alert').filter({ hasText: 'Safe submission recovery' })).toContainText('browser storage and cross-tab locking');
  await expect(page.getByRole('button', { name: 'Send to Forge Review' })).toBeDisabled();
  expect(plans).toBe(0);
});

for (const refreshFailure of [false, true]) test(`recovers a media correction after its draft response is lost with refresh failure ${refreshFailure}`, async ({ page }) => {
  let attemptId = ''; let uploads = 0; let creates = 0; let owned = false;
  await page.route('**/*', async route => {
    const request = route.request(); const url = new URL(request.url());
    if (url.pathname === '/__upload-recovery') return route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' });
    if (url.pathname === '/__private-correction-upload') { uploads++; return route.fulfill({ status: 200 }); }
    if (attemptId && url.pathname === `/api/pipeline/${attemptId}` && request.method() === 'POST') return route.fulfill({ json: { submissionId: attemptId, submitted: true, warnings: [] } });
    if (url.pathname === '/api/pipeline/33333333-3333-4333-8333-333333333333/correction') {
      expect(request.headers()['x-pipeline-contributor']).toBe('fixture-author');
      const body = request.postDataJSON();
      if (body.action === 'read') return route.fulfill({ json: { receipt: owned ? { state: 'owned', submissionId: attemptId } : { state: attemptId ? 'pending' : 'absent', submissionId: null } } });
      if (body.action === 'prepare') {
        attemptId = body.attemptId;
        expect(body.fileSha256).toMatch(/^[a-f0-9]{64}$/u);
        return route.fulfill({ json: { upload: { signedUrl: 'http://localhost:9002/__private-correction-upload?secret=fixture', storagePath: `pipeline-revision-v1/${attemptId}/source.png`, lineageId: '44444444-4444-4444-8444-444444444444', objectExists: false } } });
      }
      if (body.action === 'create') { creates++; owned = true; return route.abort('failed'); }
      if (body.action === 'open') return route.fulfill({ json: { draft: { submissionId: attemptId, contributorId: 'fixture-author', lineageId: '44444444-4444-4444-8444-444444444444', revisionNumber: 2, assetType: 'icons', status: 'draft', metadata: { name: 'Exact correction' }, canSaveMetadata: true, canFinalize: false, unavailableReason: null } } });
    }
    return route.abort();
  });
  const boot = async (recovery = false) => {
    await page.goto(`http://localhost:9002/__upload-recovery?correction=1${recovery ? '&recovery=1' : ''}${refreshFailure ? '&refreshFailure=1' : ''}`);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
  };
  await boot();
  await page.getByLabel('Corrected source file').setInputFiles({ name: 'proof.png', mimeType: 'image/png', buffer: Buffer.from([1, 2, 3, 4]) });
  await page.getByRole('button', { name: 'Create correction draft' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  const saved = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const req = indexedDB.open('cardforge-browser-storage'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
    return await new Promise<unknown>((resolve, reject) => { const req = db.transaction('key-value').objectStore('key-value').get('pipeline-correction-attempt-v1:fixture-author'); req.onsuccess = () => { db.close(); resolve(req.result); }; req.onerror = () => reject(req.error); });
  });
  expect(JSON.stringify(saved)).not.toContain('__private-correction-upload');
  await boot(true);
  await page.getByRole('button', { name: 'Continue correction' }).click();
  await expect(page.getByRole('region', { name: 'Exact correction draft' })).toContainText('Exact correction');
  await expect(page.getByRole('link', { name: 'Open the exact corrected source' })).toHaveAttribute('href', `/api/pipeline/${attemptId}/source`);
  if (refreshFailure) {
    await page.getByRole('button', { name: 'Submit correction for review' }).click();
    await expect(page.getByText('The exact correction was submitted, but the view could not refresh. Reopen it before another action.')).toBeVisible();
  }
  expect(uploads).toBe(1); expect(creates).toBe(1);
});

test('observes an uploaded correction after its upload response is lost', async ({ page }) => {
  let attemptId = ''; let uploads = 0; let creates = 0; let uploaded = false;
  await page.route('**/*', async route => {
    const request = route.request(); const url = new URL(request.url());
    if (url.pathname === '/__upload-recovery') return route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' });
    if (url.pathname === '/__private-correction-upload') { uploads++; uploaded = true; return route.abort('failed'); }
    if (url.pathname === '/api/pipeline/33333333-3333-4333-8333-333333333333/correction') {
      const body = request.postDataJSON();
      if (body.action === 'read') return route.fulfill({ json: { receipt: { state: uploaded ? 'uploaded' : attemptId ? 'pending' : 'absent', submissionId: null } } });
      if (body.action === 'prepare') { attemptId = body.attemptId; return route.fulfill({ json: { upload: { signedUrl: 'http://localhost:9002/__private-correction-upload?secret=fixture', storagePath: `pipeline-revision-v1/${attemptId}/source.png`, lineageId: '44444444-4444-4444-8444-444444444444', objectExists: false } } }); }
      if (body.action === 'create') { creates++; return route.fulfill({ json: { submissionId: attemptId } }); }
      if (body.action === 'open') return route.fulfill({ json: { draft: { submissionId: attemptId, contributorId: 'fixture-author', lineageId: '44444444-4444-4444-8444-444444444444', revisionNumber: 2, assetType: 'icons', status: 'draft', metadata: { name: 'Exact correction' }, canSaveMetadata: true, canFinalize: false, unavailableReason: null } } });
    }
    return route.abort();
  });
  const boot = async (recovery = false) => {
    await page.goto(`http://localhost:9002/__upload-recovery?correction=1${recovery ? '&recovery=1' : ''}`);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
  };
  await boot();
  await page.getByLabel('Corrected source file').setInputFiles({ name: 'proof.png', mimeType: 'image/png', buffer: Buffer.from([1, 2, 3, 4]) });
  await page.getByRole('button', { name: 'Create correction draft' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await boot(true);
  await page.getByRole('button', { name: 'Continue correction' }).click();
  await expect(page.getByRole('region', { name: 'Exact correction draft' })).toContainText('Exact correction');
  expect(uploads).toBe(1); expect(creates).toBe(1);
});

test('returns a superseded correction to the latest authored review without losing the selected file', async ({ page }) => {
  const oldParent = '33333333-3333-4333-8333-333333333333';
  const latest = '55555555-5555-4555-8555-555555555555';
  let fenceCount = 0; let uploadCount = 0; let nextAttempt = '';
  await page.route('**/*', async route => {
    const request = route.request(); const url = new URL(request.url());
    if (url.pathname === '/__upload-recovery') return route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' });
    if (url.pathname === `/api/pipeline/${oldParent}/correction`) {
      const body = request.postDataJSON();
      if (body.action === 'read') return route.fulfill({ json: { receipt: { state: 'absent', submissionId: null } } });
      if (body.action === 'prepare') return route.fulfill({ status: 409, json: { error: { code: 'pipeline_media_conflict', message: 'This reviewed base has changed.' } } });
      if (body.action === 'fence') { fenceCount++; return route.fulfill({ json: { receipt: { state: 'discarded', submissionId: null } } }); }
      if (body.action === 'current') return route.fulfill({ json: { current: { id: latest, name: 'Newer icon', status: 'submitted', revision_number: 3, source_storage_bucket: null, author_resubmission_parent_id: oldParent, hasNewerRevision: false, publishedRevision: { id: oldParent, name: 'Published icon', revisionNumber: 1 } } } });
    }
    if (url.pathname === `/api/pipeline/${latest}/feedback`) return route.fulfill({ json: { submissionId: latest, lineageId: '44444444-4444-4444-8444-444444444444', revisionNumber: 3, reviewStatus: 'revise', authorNote: 'Use the new base', reviewedAt: '2026-01-01T00:00:00.000Z', revisionBase: null, mediaRevisionBase: { parentSubmissionId: latest, reviewedAt: '2026-01-01T00:00:00.000Z', parentContentVersion: '0123456789abcdef0123456789abcdef' } } });
    if (url.pathname === `/api/pipeline/${latest}/correction`) {
      const body = request.postDataJSON();
      if (body.action === 'read') return route.fulfill({ json: { receipt: { state: 'absent', submissionId: null } } });
      if (body.action === 'prepare') { nextAttempt = body.attemptId; return route.fulfill({ json: { upload: { signedUrl: 'http://localhost:9002/__private-correction-upload', storagePath: `pipeline-revision-v1/${nextAttempt}/source.png`, lineageId: '44444444-4444-4444-8444-444444444444', objectExists: false } } }); }
      if (body.action === 'create') return route.fulfill({ json: { submissionId: nextAttempt } });
      if (body.action === 'open') return route.fulfill({ json: { draft: { submissionId: nextAttempt, contributorId: 'fixture-author', lineageId: '44444444-4444-4444-8444-444444444444', revisionNumber: 4, assetType: 'icons', status: 'draft', metadata: { name: 'Newer icon' }, canSaveMetadata: true, canFinalize: false, unavailableReason: null } } });
    }
    if (url.pathname === '/__private-correction-upload') { uploadCount++; return route.fulfill({ status: 200 }); }
    return route.abort();
  });
  await page.goto('http://localhost:9002/__upload-recovery?correction=1');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const input = page.getByLabel('Corrected source file');
  await input.setInputFiles({ name: 'proof.png', mimeType: 'image/png', buffer: Buffer.from([1, 2, 3, 4]) });
  await page.getByRole('button', { name: 'Create correction draft' }).click();
  await expect(page.getByRole('alert')).toContainText('reviewed base has changed');
  await page.getByRole('button', { name: 'Return to latest revision' }).click();
  await expect(page.getByRole('region', { name: 'Latest authored revision' })).toContainText('Newer icon · revision 3');
  await expect(page.getByText('Use the new base')).toBeVisible();
  await expect(page.getByText('Currently published: Published icon · revision 1.')).toBeVisible();
  await page.getByRole('button', { name: 'Continue from this review' }).click();
  expect(await input.evaluate((element: HTMLInputElement) => element.files?.[0]?.name)).toBe('proof.png');
  await page.getByRole('button', { name: 'Create correction draft' }).click();
  await expect(page.getByRole('region', { name: 'Exact correction draft' })).toContainText('Newer icon');
  expect(fenceCount).toBe(1); expect(uploadCount).toBe(1);
});

test('a saved correction stays private when its base changes before resubmission', async ({ page }) => {
  const parent = '33333333-3333-4333-8333-333333333333';
  let attemptId = ''; let owned = false; let uploads = 0;
  await page.route('**/*', async route => {
    const request = route.request(); const url = new URL(request.url());
    if (url.pathname === '/__upload-recovery') return route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' });
    if (url.pathname === '/__private-correction-upload') { uploads++; return route.fulfill({ status: 200 }); }
    if (url.pathname === `/api/pipeline/${attemptId}` && request.method() === 'POST') return route.fulfill({ status: 409, json: { error: { code: 'pipeline_media_conflict', message: 'This reviewed base has changed.' } } });
    if (url.pathname === `/api/pipeline/${attemptId}/feedback`) return route.fulfill({ json: { submissionId: attemptId, lineageId: '44444444-4444-4444-8444-444444444444', revisionNumber: 2, reviewStatus: 'pending', authorNote: null, reviewedAt: null, revisionBase: null } });
    if (url.pathname === `/api/pipeline/${parent}/correction`) {
      const body = request.postDataJSON();
      if (body.action === 'read') return route.fulfill({ json: { receipt: owned ? { state: 'owned', submissionId: attemptId } : { state: 'absent', submissionId: null } } });
      if (body.action === 'prepare') { attemptId = body.attemptId; return route.fulfill({ json: { upload: { signedUrl: 'http://localhost:9002/__private-correction-upload', storagePath: `pipeline-revision-v1/${attemptId}/source.png`, lineageId: '44444444-4444-4444-8444-444444444444', objectExists: false } } }); }
      if (body.action === 'create') { owned = true; return route.fulfill({ json: { submissionId: attemptId } }); }
      if (body.action === 'open') return route.fulfill({ json: { draft: { submissionId: attemptId, contributorId: 'fixture-author', lineageId: '44444444-4444-4444-8444-444444444444', revisionNumber: 2, assetType: 'icons', status: 'draft', metadata: { name: 'Private correction' }, canSaveMetadata: true, canFinalize: false, unavailableReason: null } } });
      if (body.action === 'current') return route.fulfill({ json: { current: { id: attemptId, name: 'Private correction', status: 'draft', revision_number: 2, source_storage_bucket: 'cardforge-pipeline-correction-sources', author_resubmission_parent_id: parent, hasNewerRevision: true, publishedRevision: { id: parent, name: 'Published icon', revisionNumber: 1 } } } });
    }
    return route.abort();
  });
  await page.goto('http://localhost:9002/__upload-recovery?correction=1');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.getByLabel('Corrected source file').setInputFiles({ name: 'proof.png', mimeType: 'image/png', buffer: Buffer.from([1, 2, 3, 4]) });
  await page.getByRole('button', { name: 'Create correction draft' }).click();
  await page.getByRole('button', { name: 'Submit correction for review' }).click();
  await expect(page.getByText('This reviewed base has changed.')).toBeVisible();
  await page.getByRole('button', { name: 'Read latest revision' }).click();
  await expect(page.getByRole('region', { name: 'Latest authored revision' })).toContainText('A newer revision exists');
  await expect(page.getByText('Your correction remains a private draft.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit correction for review' })).toBeDisabled();
  expect(uploads).toBe(1);
});

for (const loseReply of [false, true]) test(`cancel a correction without claiming Storage cleanup, lost reply ${loseReply}`, async ({ page }) => {
  const parent = '33333333-3333-4333-8333-333333333333';
  let attemptId = ''; let cancelled = false; let cancelCalls = 0; let uploads = 0;
  await page.route('**/*', async route => {
    const request = route.request(); const url = new URL(request.url());
    if (url.pathname === '/__upload-recovery') return route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' });
    if (url.pathname === '/__private-correction-upload') { uploads++; return route.abort('failed'); }
    if (url.pathname === `/api/pipeline/${parent}/correction`) {
      const body = request.postDataJSON();
      if (body.action === 'read' || body.action === 'fence') return route.fulfill({ json: { receipt: { state: body.attemptId !== attemptId ? 'absent' : cancelled ? 'cancelled' : 'pending', submissionId: null } } });
      if (body.action === 'prepare') { attemptId = body.attemptId; cancelled = false; return route.fulfill({ json: { upload: { signedUrl: 'http://localhost:9002/__private-correction-upload', storagePath: `pipeline-revision-v1/${attemptId}/source.png`, lineageId: '44444444-4444-4444-8444-444444444444', objectExists: false } } }); }
      if (body.action === 'discard') { cancelCalls++; cancelled = true; return loseReply ? route.abort('failed') : route.fulfill({ json: { cancelled: true, cleanupPending: true } }); }
    }
    return route.abort();
  });
  await page.goto('http://localhost:9002/__upload-recovery?correction=1');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.getByLabel('Corrected source file').setInputFiles({ name: 'proof.png', mimeType: 'image/png', buffer: Buffer.from([1, 2, 3, 4]) });
  await page.getByRole('button', { name: 'Create correction draft' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel correction' }).click();
  if (loseReply) {
    await expect(page.getByRole('alert')).toBeVisible();
    await page.getByRole('button', { name: 'Continue correction' }).click();
  }
  await expect(page.getByText('Correction cancelled.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create correction draft' })).toBeVisible();
  const firstAttempt = attemptId;
  await page.getByLabel('Corrected source file').setInputFiles({ name: 'next.png', mimeType: 'image/png', buffer: Buffer.from([5, 6, 7, 8]) });
  await page.getByRole('button', { name: 'Create correction draft' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  expect(attemptId).not.toBe(firstAttempt); expect(cancelCalls).toBe(1); expect(uploads).toBe(2);
});

test('can cancel while the correction upload is in progress', async ({ page }) => {
  const parent = '33333333-3333-4333-8333-333333333333';
  let attemptId = ''; let cancelCalls = 0; let uploadStarted = false;
  await page.route('**/*', async route => {
    const request = route.request(); const url = new URL(request.url());
    if (url.pathname === '/__upload-recovery') return route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' });
    if (url.pathname === '/__private-correction-upload') { uploadStarted = true; await new Promise(resolve => setTimeout(resolve, 3000)); return route.abort().catch(() => undefined); }
    if (url.pathname === `/api/pipeline/${parent}/correction`) {
      const body = request.postDataJSON();
      if (body.action === 'read' || body.action === 'fence') return route.fulfill({ json: { receipt: { state: attemptId ? 'pending' : 'absent', submissionId: null } } });
      if (body.action === 'prepare') { attemptId = body.attemptId; return route.fulfill({ json: { upload: { signedUrl: 'http://localhost:9002/__private-correction-upload', storagePath: `pipeline-revision-v1/${attemptId}/source.png`, lineageId: '44444444-4444-4444-8444-444444444444', objectExists: false } } }); }
      if (body.action === 'discard') { cancelCalls++; return route.fulfill({ json: { cancelled: true, cleanupPending: true } }); }
    }
    return route.abort();
  });
  await page.goto('http://localhost:9002/__upload-recovery?correction=1');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.getByLabel('Corrected source file').setInputFiles({ name: 'proof.png', mimeType: 'image/png', buffer: Buffer.from([1, 2, 3, 4]) });
  await page.getByRole('button', { name: 'Create correction draft' }).click();
  await expect.poll(() => uploadStarted).toBe(true);
  await expect(page.getByRole('button', { name: 'Cancel correction' })).toBeEnabled();
  await page.getByRole('button', { name: 'Cancel correction' }).click();
  await expect(page.getByText('Correction cancelled.')).toBeVisible({ timeout: 2000 });
  expect(cancelCalls).toBe(1);
});
