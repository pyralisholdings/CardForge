import { expect, test } from '@playwright/test';
import JSZip from 'jszip';
import { openScaleSet, seedGuestScaleWorkspace } from './helpers/projectScaleBrowser';
import { createProjectScaleFixture } from '../../fixtures/projectScale';
import { buildCardForgeProjectSnapshot, createCardForgeProjectPackageBlob } from '@/features/project/lib/projectPackageCodec';

test('Personal Library renders native local artwork and fonts and identifies missing sources', async ({ page }) => {
  test.setTimeout(120_000);
  await seedGuestScaleWorkspace(page, 100);
  await page.evaluate(async () => {
    const font = await (await fetch('/fonts/lato/Lato-Regular.ttf')).blob();
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cardforge-browser-storage', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('key-value', 'readwrite');
      const store = transaction.objectStore('key-value');
      for (const scope of ['guest', 'local']) {
        const imageId = '1'.padStart(64, '0');
        const fontId = 'f'.repeat(64);
        store.put(font, `project-content-asset:${scope}:${fontId}`);
        store.put(JSON.stringify([
          { id: 'proof-artwork', name: 'Proof artwork', kind: 'image', url: `cardforge-browser-asset://${imageId}` },
          { id: 'missing-artwork', name: 'Missing artwork', kind: 'image', url: '' },
        ]), `project-assets:${scope}:cardforge-maker-custom-images`);
        store.put(JSON.stringify([
          { id: 'proof-font', name: 'Proof font', value: 'font-personal-proof-font', mimeType: 'font/ttf', dataUrl: `cardforge-browser-asset://${fontId}`, fileSizeBytes: font.size },
        ]), `project-assets:${scope}:cardforge-maker-custom-fonts`);
      }
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    database.close();
  });
  await page.goto('/account?section=library');
  const artwork = page.getByRole('img', { name: 'Proof artwork preview', exact: true });
  await expect(artwork).toBeVisible();
  await expect.poll(() => artwork.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByLabel('Proof font font preview', { exact: true })).toBeVisible();
  await expect(page.getByText('Source missing. Restore a backup.', { exact: true })).toBeVisible();
});

test('matching back creates a new back and returns to the same Generate context', async ({ page }) => {
  test.setTimeout(120_000);
  await seedGuestScaleWorkspace(page, 100, { staleToolTemplate: true });
  await page.goto('/account');
  await openScaleSet(page, 100);
  await page.getByRole('button', { name: 'Generate', exact: true }).click();
  await page.getByRole('textbox', { name: 'Add your card list' }).fill('cardName,rules\nDraft card,Keep this input');
  await page.getByRole('button', { name: 'Change setup', exact: true }).click();
  await page.getByRole('button', { name: 'Create matching back', exact: true }).click();
  const creation = page.getByRole('dialog', { name: 'Create a card back Template', exact: true });
  await expect(creation).toBeVisible();
  await expect(creation.getByRole('combobox', { name: 'Choose card format' })).toContainText('63 × 88 mm');
  await creation.getByRole('textbox', { name: 'Template name' }).fill('Matching back proof');
  await creation.getByRole('button', { name: 'Create and open canvas' }).click();
  await expect(page.getByRole('region', { name: 'Design', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download Set', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open project', exact: true })).toHaveCount(0);
  await expect(page.getByText('Create and save a matching back, then choose whether to apply it to this set.')).toBeVisible();
  await page.getByRole('button', { name: 'Back to Generate', exact: true }).click();
  if (await page.getByRole('alertdialog').isVisible()) await page.getByRole('button', { name: 'Close Design', exact: true }).click();
  await expect(page.locator('#deck-front-template')).toContainText('Scale Fixture Template');
  await expect(page.locator('#deck-backing-template')).toContainText('Scale Fixture Back');
  await page.getByRole('button', { name: 'Continue to card data', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Add your card list' })).toHaveValue('cardName,rules\nDraft card,Keep this input');
  await page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Review & close' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('unsaved');
  await page.getByRole('button', { name: 'Keep editing', exact: true }).click();
});

test('standalone Library Template keeps drafts across cancelled close and navigation', async ({ page }) => {
  test.setTimeout(120_000);
  await seedGuestScaleWorkspace(page, 100);
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cardforge-browser-storage', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('key-value', 'readwrite');
      const store = transaction.objectStore('key-value');
      for (const scope of ['guest', 'local']) {
        const key = `project-workspace:${scope}:workspace`;
        const request = store.get(key);
        request.onsuccess = () => {
          const record = JSON.parse(request.result);
          const value = JSON.parse(record.value);
          value.state.cardSets = [];
          value.state.storedCards = [];
          value.state.activeCardSet = null;
          record.value = JSON.stringify(value);
          store.put(JSON.stringify(record), key);
        };
      }
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    database.close();
  });
  await page.goto('/account?section=library&scope=personal&tool=design&artifact=scale-template');
  await expect(page.getByRole('region', { name: 'Design Template', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download Set', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open project', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Card Setup', exact: true }).click();
  const name = page.getByLabel('Template name', { exact: true });
  await name.fill('Unsaved Library draft');
  await page.getByRole('button', { name: 'Close Design', exact: true }).first().click();
  await expect(page.getByRole('alertdialog')).toContainText('Discard unsaved changes');
  await page.getByRole('button', { name: 'Keep editing', exact: true }).click();
  await expect(name).toHaveValue('Unsaved Library draft');
  await page.getByRole('link', { name: 'Desk', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toContainText('Leave with unsaved changes');
  await page.getByRole('button', { name: 'Keep editing', exact: true }).click();
  await expect(name).toHaveValue('Unsaved Library draft');
  await page.getByRole('button', { name: 'Close Design', exact: true }).first().click();
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Design Template', exact: true })).toHaveCount(0);
  await expect(page).not.toHaveURL(/tool=design/);
  await page.goBack();
  await expect(page).not.toHaveURL(/tool=design/);
});

for (const width of [1440, 390, 320]) test(`Library opens a Set as main work and returns to its collection at ${width}px`, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(15_000);
  await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2, exportSample: true });
  await page.goto('/account?section=library', { waitUntil: 'domcontentloaded', timeout: 120_000 });
  if (width < 768) await page.getByRole('button', { name: 'Search personal' }).click();
  const search = page.getByRole('searchbox', { name: /Search personal/i });
  await search.fill('100 Card Scale Set');
  const tile = page.locator('[id^="library-object-set:"]').filter({ hasText: '100 Card Scale Set' });
  await tile.click();
  await expect(tile).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: 'Set 100 Card Scale Set', exact: true })).toHaveCount(0);
  await tile.focus(); await page.keyboard.press('Enter');
  const workspace = page.getByRole('region', { name: 'Set 100 Card Scale Set', exact: true });
  await expect(workspace).toBeVisible();
  await expect(workspace).toBeFocused();
  await expect(page.getByRole('region', { name: 'Cards in this Set' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Templates in this Set' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Templates in this Set' })).toContainText('Preview uses a card from this Set');
  const rail = page.locator('[data-environment-rail="top"]');
  const railHeight = (await rail.boundingBox())!.height;
  const template = workspace.getByRole('button', { name: /Design Template Scale Fixture Template/ });
  await template.click();
  await expect(page.getByRole('region', { name: 'Design Template', exact: true })).toBeVisible();
  await expect.poll(async () => {
    const header = await rail.boundingBox();
    const editorBar = await (width < 768 ? page.getByRole('toolbar', { name: 'Canvas controls' }) : page.locator('.cardforge-editor-topbar').first()).boundingBox();
    return Boolean(header && editorBar && editorBar.y >= header.y + header.height - 1 && Math.abs(header.height - railHeight) <= 1);
  }).toBe(true);
  if (width < 768) await expect.poll(async () => {
    const panel = await page.getByRole('region', { name: 'Design Template', exact: true }).locator(':scope > section').boundingBox();
    const main = await page.locator('main[data-scene-viewport]').boundingBox();
    return Boolean(panel && main && Math.abs(panel.y - main.y) <= 1 && Math.abs(panel.height - main.height) <= 1);
  }).toBe(true);
  if (width < 768) {
    const ready = page.getByRole('toolbar', { name: 'Canvas controls' }).getByText('Ready', { exact: true });
    await expect(ready).toBeVisible();
    await expect.poll(() => ready.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  }
  const screenshot = testInfo.outputPath('library-design-shared-rail.png');
  await page.screenshot({ path: screenshot });
  await testInfo.attach('library-design-shared-rail', { path: screenshot, contentType: 'image/png' });
  await page.getByRole('button', { name: 'Close Design', exact: true }).click();
  await expect(template).toBeFocused();
  await expect.poll(() => workspace.evaluate((node) => {
    const controls = Array.from(node.querySelectorAll<HTMLElement>('[aria-label="Set tools"] button')).map((button) => button.getBoundingClientRect());
    return controls.every((left, index) => left.left >= 0 && left.right <= window.innerWidth && controls.slice(index + 1).every((right) => (
      Math.min(left.right, right.right) - Math.max(left.left, right.left) <= 1
      || Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top) <= 1
    )));
  })).toBe(true);
  await workspace.getByRole('button', { name: 'Edit Scale Card 0001', exact: true }).click();
  const editor = page.locator('[data-artifact-edit-workspace]');
  await editor.getByRole('button', { name: 'All fields', exact: true }).click();
  await editor.getByRole('textbox', { name: /Card title|Card name/i }).first().fill('Edited in Library');
  if (width < 768) {
    await page.getByRole('navigation', { name: 'CardForge zones', exact: true }).getByRole('link', { name: 'Profile', exact: true }).click();
    await expect(page.getByRole('alertdialog')).toContainText('unsaved changes');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Keep editing', exact: true }).click();
    await expect(editor.getByRole('textbox', { name: /Card title|Card name/i }).first()).toHaveValue('Edited in Library');
  }
  await page.getByTitle('Open Locations & connections').click();
  await expect(page.getByRole('alertdialog')).toContainText('Leave with unsaved changes');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Keep editing', exact: true }).click();
  await expect(editor.getByRole('textbox', { name: /Card title|Card name/i }).first()).toHaveValue('Edited in Library');
  await editor.getByRole('button', { name: 'Save & Done', exact: true }).click();
  await expect(workspace.getByRole('button', { name: 'Edit Edited in Library', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Templates in this Set' })).toContainText('Preview uses a card from this Set');
  await page.getByTitle('Open Locations & connections').click();
  await expect(page.getByRole('region', { name: 'Locations & connections', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close locations and connections', exact: true }).click();
  const setActions = page.getByRole('button', { name: 'More Set actions', exact: true });
  await setActions.focus();
  await setActions.press('Enter');
  await page.getByRole('menuitem', { name: 'Save & move', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Save & move 100 Card Scale Set' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(setActions).toBeFocused();
  await workspace.getByRole('button', { name: 'Remove Edited in Library', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toContainText('Edited in Library');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Back to Library', exact: true }).click();
  await expect(tile).toBeFocused();
  await tile.press('Enter');
  await workspace.getByPlaceholder('Search cards').fill('Edited');
  await page.getByRole('button', { name: 'Open on Desk', exact: true }).click();
  if (width < 768) await page.getByRole('button', { name: 'Search cards in this Set' }).click();
  await expect(page.getByRole('searchbox', { name: 'Search cards in this Set', exact: true })).toBeVisible();
  if (width < 768) await page.getByRole('button', { name: 'Close search' }).click();
  if (width < 768) {
    await page.getByRole('button', { name: 'More Set actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Generate', exact: true }).click();
  } else await page.getByRole('button', { name: 'Generate', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Add your card list', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Change setup', exact: true })).toBeVisible();
  const input = page.getByRole('textbox', { name: 'Add your card list', exact: true });
  await expect.poll(() => input.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const point = document.elementFromPoint(box.left + 12, box.top + 12);
    return box.top >= 0 && box.top + 48 < window.innerHeight && (point === element || element.contains(point));
  })).toBe(true);
  await input.click();
  await expect(input).toBeFocused();
  if (width < 768) {
    await input.fill('cardName\nUnsaved draft');
    const nav = page.getByRole('navigation', { name: 'CardForge zones', exact: true });
    await expect(nav.getByRole('link', { name: 'Desk', exact: true })).toHaveAttribute('aria-current', 'page');
    await nav.getByRole('link', { name: 'Library', exact: true }).click();
    await expect(page.getByRole('alertdialog')).toContainText('unsaved changes');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Keep editing', exact: true }).click();
    await expect(input).toHaveValue('cardName\nUnsaved draft');
    await input.fill('');
  }
  await page.locator('[data-desk-context-rail][data-depth="tool"]').getByRole('button', { name: 'Done', exact: true }).click();
  if (width < 768) await page.getByRole('button', { name: 'Back to Desk', exact: true }).click();
  await page.getByRole('link', { name: 'Library', exact: true }).first().click();
  await expect(workspace).toBeVisible();
  await expect(workspace.getByPlaceholder('Search cards')).toHaveValue('Edited');
  await page.getByRole('button', { name: 'Back to Library', exact: true }).click();
  await expect(tile).toBeVisible();
  await expect(tile).toBeFocused();
  if (width < 768) await page.getByRole('button', { name: 'Search personal' }).click();
  await expect(search).toHaveValue('100 Card Scale Set');
});

test('Library keeps the scrolled collection and reaches lower cards on a phone', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 60, additionalSets: 16, setName: 'Z Illustrated Set', exportSample: true });
  await page.goto('/account?section=library', { waitUntil: 'domcontentloaded' });
  const collection = page.locator('section[aria-labelledby="library-collection-heading"]');
  const tile = page.locator('[id^="library-object-set:"]').filter({ hasText: 'Z Illustrated Set' });
  await tile.scrollIntoViewIfNeeded();
  const before = await collection.evaluate((node) => node.scrollTop);
  expect(before).toBeGreaterThan(0);
  await tile.click();
  await expect(tile).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Open Z Illustrated Set', exact: true }).click();
  const workspace = page.getByRole('region', { name: 'Set Z Illustrated Set', exact: true });
  await expect(workspace).toBeVisible();
  const bounds = await workspace.boundingBox();
  if (!bounds) throw new Error('Set workspace has no viewport');
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.wheel(0, 25_000);
  await expect.poll(() => workspace.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  const lastCard = workspace.getByRole('button', { name: 'Edit Scale Card 0060', exact: true });
  await expect(lastCard).toBeInViewport();
  await lastCard.click();
  const editor = page.locator('[data-artifact-edit-workspace]');
  await editor.getByRole('button', { name: 'All fields', exact: true }).click();
  await editor.getByRole('textbox', { name: /Card title|Card name/i }).first().fill('Edited lower card');
  await editor.getByRole('button', { name: 'Save & Done', exact: true }).click();
  await expect(workspace.getByRole('button', { name: 'Edit Edited lower card', exact: true })).toBeVisible();
  await workspace.evaluate((node) => node.scrollTo({ top: 0 }));
  await page.getByRole('button', { name: 'Back to Library', exact: true }).click();
  await expect.poll(() => collection.evaluate((node) => node.scrollTop)).toBeCloseTo(before, 0);
  await expect(tile).toBeFocused();
  await page.getByRole('button', { name: 'Quick actions', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Quick actions menu' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Desk', exact: true }).first().click();
  await expect(page.getByRole('region', { name: 'CardForge Desk' })).toBeVisible();
});

test('a later Library choice fences a delayed folder Set open', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const original = FileSystemFileHandle.prototype.getFile;
    FileSystemFileHandle.prototype.getFile = async function () {
      if (this.name === 'delayed.cardforge') {
        const state = window as unknown as { folderReadWaiting?: boolean; releaseFolderRead?: () => void };
        state.folderReadWaiting = true;
        await new Promise<void>((resolve) => { state.releaseFolderRead = resolve; });
      }
      const result = await original.call(this);
      if (this.name === 'delayed.cardforge') (window as unknown as { folderReadFinished?: boolean }).folderReadFinished = true;
      return result;
    };
  });
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2 });
  const document = createProjectScaleFixture(100);
  document.storedCards = document.storedCards.slice(0, 2);
  document.cardSets[0]!.name = 'Delayed folder Set';
  const snapshot = await buildCardForgeProjectSnapshot({ document, name: 'Delayed folder Set' });
  const bytes = Array.from(new Uint8Array(await (await createCardForgeProjectPackageBlob(snapshot)).arrayBuffer()));
  await page.evaluate(async ({ bytes, revision }) => {
    const handle = await (await navigator.storage.getDirectory()).getDirectoryHandle('delayed-library-folder', { create: true });
    const writable = await (await handle.getFileHandle('delayed.cardforge', { create: true })).createWritable();
    await writable.write(new Uint8Array(bytes)); await writable.close();
    const database = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('cardforge-browser-storage'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction('key-value', 'readwrite'); const store = tx.objectStore('key-value');
      for (const scope of ['guest', 'local']) {
        store.put(['delayed-folder-set'], `project-assets:${scope}:local-work-folder-binding-index`);
        store.put({ handle, workId: 'delayed-folder-set', workName: 'Delayed folder Set', folderName: 'delayed-library-folder', fileName: 'delayed.cardforge', sourceRevision: revision, lastSavedAt: null, packageScope: 'set', verifiedSetScope: true }, `project-assets:${scope}:local-work-folder-binding:delayed-folder-set`);
      }
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    });
    database.close();
  }, { bytes, revision: snapshot.manifest.projectRevision });
  await page.goto('/account?section=library', { waitUntil: 'domcontentloaded' });
  await page.locator('[id="library-object-local-folder-work:delayed-folder-set"]').click();
  await expect(page.getByRole('button', { name: 'Open Delayed folder Set', exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { folderReadWaiting?: boolean }).folderReadWaiting)).not.toBe(true);
  await page.getByRole('button', { name: 'Open Delayed folder Set', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { folderReadWaiting?: boolean }).folderReadWaiting)).toBe(true);
  await page.locator('[id="library-object-set:scale-set-100"]').click();
  await page.getByRole('button', { name: 'Open 100 Card Scale Set', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Set 100 Card Scale Set', exact: true })).toBeVisible();
  await page.evaluate(() => (window as unknown as { releaseFolderRead?: () => void }).releaseFolderRead?.());
  await expect.poll(() => page.evaluate(() => (window as unknown as { folderReadFinished?: boolean }).folderReadFinished)).toBe(true);
  await expect(page.getByRole('region', { name: 'Set 100 Card Scale Set', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Set Delayed folder Set', exact: true })).toHaveCount(0);
});

test('Library finds cards by the same authored name field as Desk', async ({ page }) => {
  test.setTimeout(120_000);
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2, titleField: 'Card Title' });
  await page.goto('/account?section=library');
  await page.locator('[id^="library-object-set:"]').filter({ hasText: '100 Card Scale Set' }).dblclick();
  await expect(page.getByRole('button', { name: 'Edit Scale Card 0001', exact: true })).toBeVisible();
  await page.getByPlaceholder('Search cards').fill('0002');
  await expect(page.getByRole('button', { name: 'Edit Scale Card 0002', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit Scale Card 0001', exact: true })).toHaveCount(0);
});

test('Library distinguishes Set-owned and reusable Templates with the same name', async ({ page }) => {
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2 });
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cardforge-browser-storage');
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    await Promise.all(['guest', 'local'].map((scope) => new Promise<void>((resolve, reject) => {
      const tx = db.transaction('key-value', 'readwrite');
      const store = tx.objectStore('key-value');
      const key = `project-workspace:${scope}:workspace`;
      const request = store.get(key);
      request.onsuccess = () => {
        const record = JSON.parse(request.result);
        const workspace = JSON.parse(record.value);
        const original = workspace.state.userTemplates[0];
        workspace.state.userTemplates.push({ ...original, id: 'reusable-template-proof' });
        record.value = JSON.stringify(workspace); store.put(JSON.stringify(record), key);
      };
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    })));
    db.close();
  });
  await page.goto('/account?section=library', { waitUntil: 'domcontentloaded' });
  const rows = page.locator('[id^="library-object-template:"]').filter({ hasText: 'Scale Fixture Template' });
  await expect.poll(() => rows.count()).toBeGreaterThanOrEqual(2);
  await expect(rows.filter({ hasText: 'Owned by 100 Card Scale Set' }).first()).toBeVisible();
  await expect(page.locator('[id="library-object-template:reusable-template-proof"]')).toContainText('Reusable personal Template');
});

for (const width of [1440, 390]) test(`Library removes and restores the same card in its Set at ${width}px`, async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width, height: 900 });
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2, staleToolTemplate: true });
  await page.goto('/account?section=library');
  const openSet = async () => { await page.locator('[id^="library-object-set:"]').filter({ hasText: '100 Card Scale Set' }).dblclick(); };
  await openSet();
  const cards = page.getByRole('region', { name: 'Cards in this Set' });
  await cards.getByRole('button', { name: 'Remove Scale Card 0001', exact: true }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('Reusable Templates and other cards remain available');
  await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(cards.getByRole('button', { name: 'Edit Scale Card 0001', exact: true })).toBeVisible();
  await cards.getByRole('button', { name: 'Remove Scale Card 0001', exact: true }).click();
  await confirm.getByRole('button', { name: 'Remove card', exact: true }).click();
  await expect(cards).toBeFocused();
  await expect(cards.getByRole('button', { name: 'Edit Scale Card 0001', exact: true })).toHaveCount(0);
  await expect(cards.getByRole('button', { name: 'Edit Scale Card 0002', exact: true })).toBeVisible();
  const recovery = cards.getByRole('group', { name: 'Card removal recovery' });
  await expect(recovery).toContainText('Scale Card 0001');
  await expect(recovery).toContainText('This session');
  await recovery.getByRole('button', { name: /^Undo latest removal/ }).click();
  await expect(cards.getByRole('button', { name: 'Edit Scale Card 0001', exact: true })).toBeVisible();
  await expect(recovery).toHaveCount(0);
  await expect(cards).toBeFocused();
  await cards.getByRole('button', { name: 'Remove Scale Card 0001', exact: true }).click();
  await confirm.getByRole('button', { name: 'Remove card', exact: true }).click();
  await cards.getByRole('button', { name: 'Remove Scale Card 0002', exact: true }).click();
  await confirm.getByRole('button', { name: 'Remove card', exact: true }).click();
  await expect(cards.getByText('No editable cards in this Set.')).toBeVisible();
  await expect(recovery).toContainText('latest of 2 removals');
  await recovery.getByRole('button', { name: /^Undo latest removal/ }).click();
  await expect(cards.getByRole('button', { name: 'Edit Scale Card 0002', exact: true })).toBeVisible();
  await page.reload();
  await openSet();
  await expect(cards.getByRole('button', { name: 'Edit Scale Card 0001', exact: true })).toHaveCount(0);
  await expect(cards.getByRole('button', { name: 'Edit Scale Card 0002', exact: true })).toBeVisible();
  await expect(recovery).toHaveCount(0);
});

test('Library recovery keeps an unnamed card’s Set-relative label', async ({ page }) => {
  test.setTimeout(120_000);
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2, additionalSets: 1 });
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cardforge-browser-storage', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await Promise.all(['guest', 'local'].map((scope) => new Promise<void>((resolve, reject) => {
      const tx = db.transaction('key-value', 'readwrite');
      const store = tx.objectStore('key-value');
      const key = `project-workspace:${scope}:workspace`;
      const request = store.get(key);
      request.onsuccess = () => {
        const record = JSON.parse(request.result);
        const workspace = JSON.parse(record.value);
        const card = workspace.state.storedCards[1];
        card.setId = 'touch-companion-1';
        card.setName = 'Touch Companion Set 1';
        delete card.data.cardName;
        workspace.state.storedCards.splice(1, 0, { ...card, uniqueId: 'missing-front-card', templateId: 'missing-front-template' });
        record.value = JSON.stringify(workspace);
        store.put(JSON.stringify(record), key);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    })));
    db.close();
  });
  await page.goto('/account?section=library');
  await page.locator('[id^="library-object-set:"]').filter({ hasText: 'Touch Companion Set 1' }).dblclick();
  const cards = page.getByRole('region', { name: 'Cards in this Set' });
  await cards.getByRole('button', { name: 'Remove Card 1', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove card', exact: true }).click();
  const recovery = cards.getByRole('group', { name: 'Card removal recovery' });
  await expect(recovery).toContainText('Removed 1 card from Touch Companion Set 1: Card 1.');
  await recovery.getByRole('button', { name: /^Undo latest removal/ }).click();
  await expect(cards.getByRole('button', { name: 'Edit Card 1', exact: true })).toBeVisible();
});

test('a Library removal can be undone from Desk in the same browser session', async ({ page }) => {
  test.setTimeout(120_000);
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2 });
  await page.goto('/account?section=library');
  await page.locator('[id^="library-object-set:"]').filter({ hasText: '100 Card Scale Set' }).dblclick();
  await page.getByRole('button', { name: 'Remove Scale Card 0001', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove card', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Card removal recovery' })).toContainText('Scale Card 0001');
  await page.getByRole('link', { name: 'Desk', exact: true }).first().click();
  await openScaleSet(page, 100);
  const recovery = page.getByRole('group', { name: 'Card removal recovery' });
  await expect(recovery).toContainText('Scale Card 0001');
  await recovery.getByRole('button', { name: /^Undo latest removal/ }).click();
  await expect(page.locator('button[data-artifact-id="scale-card-1"]')).toBeVisible();
  await expect(page.locator('button[data-artifact-id="scale-card-2"]')).toBeVisible();
});

for (const width of [1440, 390]) test(`Library edits the same card and retains the Set after reload at ${width}px`, async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width, height: 900 });
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2, exportSample: true });
  await page.goto('/account?section=library');
  const openSet = async () => { await page.locator('[id^="library-object-set:"]').filter({ hasText: '100 Card Scale Set' }).dblclick(); };
  await openSet();
  if (width === 1440) {
    await page.getByRole('button', { name: 'More Set actions', exact: true }).click();
    const downloading = page.waitForEvent('download');
    await page.getByRole('menuitem', { name: 'Download Set', exact: true }).click();
    const file = await downloading;
    const chunks: Buffer[] = [];
    for await (const chunk of await file.createReadStream()) chunks.push(Buffer.from(chunk));
    const archive = await JSZip.loadAsync(Buffer.concat(chunks));
    const manifest = JSON.parse(await archive.file('cardforge-project.json')!.async('string'));
    expect(manifest.project.cardSets.map((set: { id: string }) => set.id)).toEqual(['scale-set-100']);
    expect(manifest.project.artifacts).toHaveLength(2);
  }
  const readWorkspaces = () => page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cardforge-browser-storage');
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    const records = await Promise.all(['guest', 'local'].map((scope) => new Promise<string>((resolve, reject) => {
      const request = database.transaction('key-value').objectStore('key-value').get(`project-workspace:${scope}:workspace`);
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    })));
    database.close();
    return records.map((record) => JSON.parse(JSON.parse(record).value).state);
  });
  // Startup can normalize Template identities; capture the actual workspace baseline.
  await page.waitForTimeout(500);
  const before = await readWorkspaces();
  await page.getByRole('button', { name: 'Edit Scale Card 0001', exact: true }).click();
  const editor = page.locator('[data-artifact-edit-workspace]');
  await expect(editor.getByRole('button', { name: 'All fields', exact: true })).toHaveCount(1);
  await editor.getByRole('button', { name: 'All fields', exact: true }).click();
  const title = editor.getByRole('textbox', { name: /Card title|Card name/i }).first();
  await title.fill('Revised in Library');
  await page.getByRole('button', { name: 'Close card editor', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toContainText('Discard unsaved card changes?');
  await expect(page.getByRole('alertdialog')).toContainText('Scale Card 0001');
  await page.getByRole('button', { name: 'Keep editing', exact: true }).click();
  await expect(title).toHaveValue('Revised in Library');
  await page.getByRole('button', { name: 'Close card editor', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard changes', exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit Scale Card 0001', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Edit Scale Card 0001', exact: true }).click();
  await editor.getByRole('button', { name: 'All fields', exact: true }).click();
  await title.fill('Revised in Library');
  await editor.getByRole('button', { name: 'Save & Done', exact: true }).click();
  await expect(page).toHaveURL(/section=library/);
  await expect(page.getByRole('button', { name: 'Edit Revised in Library', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit Scale Card 0002', exact: true })).toBeVisible();
  await page.reload();
  await openSet();
  await expect(page.getByRole('button', { name: 'Edit Revised in Library', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit Scale Card 0002', exact: true })).toBeVisible();
  const workspaces = await readWorkspaces();
  const scope = workspaces.findIndex((state) => state.storedCards.some((card: { data: { cardName?: string } }) => card.data.cardName === 'Revised in Library'));
  expect(scope).toBeGreaterThanOrEqual(0);
  const saved = workspaces[scope];
  expect(saved.storedCards).toHaveLength(2);
  expect(saved.storedCards[0]).toMatchObject({ uniqueId: 'scale-card-1', setId: 'scale-set-100', templateId: before[scope].storedCards[0].templateId, data: { cardName: 'Revised in Library', artwork: `cardforge-browser-asset://${'1'.padStart(64, '0')}` } });
  expect(saved.storedCards[1]).toMatchObject({ uniqueId: 'scale-card-2', setId: 'scale-set-100', templateId: before[scope].storedCards[1].templateId, data: { cardName: 'Scale Card 0002', artwork: `cardforge-browser-asset://${'2'.padStart(64, '0')}` } });
});

test('Library Save & Design keeps focus in Design after saving the card', async ({ page }) => {
  test.setTimeout(120_000);
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2, exportSample: true });
  await page.goto('/account?section=library');
  await page.locator('[id^="library-object-set:"]').filter({ hasText: '100 Card Scale Set' }).dblclick();
  await page.getByRole('button', { name: 'Edit Scale Card 0001', exact: true }).click();
  const editor = page.locator('[data-artifact-edit-workspace]');
  await editor.getByRole('button', { name: 'All fields', exact: true }).click();
  await editor.getByRole('textbox', { name: /Card title|Card name/i }).first().fill('Card before Design');
  await editor.getByRole('button', { name: 'Save & Design Template', exact: true }).first().click();
  const design = page.getByRole('region', { name: 'Design Template', exact: true });
  await expect(design).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).not.toBe('library-edit-card-scale-card-1');
  await expect(page.getByRole('button', { name: 'Close Design', exact: true })).toBeFocused();
  await page.goBack();
  await expect(design).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit Card before Design', exact: true }).click();
  await editor.getByRole('button', { name: 'Design Template', exact: true }).first().click();
  await expect(design).toBeVisible();
  await page.goBack();
  await expect(design).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit Card before Design', exact: true })).toBeVisible();
});

test('Library card Save & Done leaves Back at the originating Desk', async ({ page }) => {
  test.setTimeout(120_000);
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2, exportSample: true });
  await page.goto('/account');
  await page.getByRole('link', { name: 'Library', exact: true }).first().click();
  await page.locator('[id^="library-object-set:"]').filter({ hasText: '100 Card Scale Set' }).dblclick();
  await page.getByRole('button', { name: 'Edit Scale Card 0001', exact: true }).click();
  const editor = page.locator('[data-artifact-edit-workspace]');
  await editor.getByRole('button', { name: 'All fields', exact: true }).click();
  await editor.getByRole('textbox', { name: /Card title|Card name/i }).first().fill('Saved before Back');
  await editor.getByRole('button', { name: 'Save & Done', exact: true }).click();
  await expect(editor).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole('region', { name: 'CardForge Desk' })).toBeVisible();
});

test('Library opens an already-local Set on Desk while an unrelated source is still loading', async ({ page }) => {
  test.setTimeout(120_000);
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2 });
  let releaseCatalog!: () => void;
  let catalogStarted!: () => void;
  const catalogRequested = new Promise<void>((resolve) => { catalogStarted = resolve; });
  const catalogHeld = new Promise<void>((resolve) => { releaseCatalog = resolve; });
  await page.route('**/api/catalog/studio-bootstrap', async (route) => {
    catalogStarted();
    await catalogHeld;
    await route.continue();
  });
  try {
    await page.goto('/account?section=library', { waitUntil: 'domcontentloaded' });
    await page.locator('[id^="library-object-set:"]').filter({ hasText: '100 Card Scale Set' }).dblclick();
    await catalogRequested;
    await page.getByRole('button', { name: 'Open on Desk', exact: true }).click();
    await expect(page.getByRole('searchbox', { name: 'Search cards in this Set', exact: true })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Scale Card 0001. Scale Fixture Template', exact: true }).click();
    await page.getByRole('button', { name: 'Edit selected', exact: true }).click();
    const artwork = page.getByRole('textbox', { name: 'Artwork (Image URL or Upload)', exact: true });
    await expect(artwork).toBeEditable();
    await artwork.fill('');
    await expect(artwork).toHaveValue('');
  } finally {
    releaseCatalog();
  }
});


test('a local Set waits for its required published Template before becoming ready', async ({ page }) => {
  test.setTimeout(120_000);
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2, publicTemplate: true });
  let releaseCatalog!: () => void;
  let catalogStarted!: () => void;
  const catalogRequested = new Promise<void>((resolve) => { catalogStarted = resolve; });
  const catalogHeld = new Promise<void>((resolve) => { releaseCatalog = resolve; });
  await page.route('**/api/catalog/studio-bootstrap', async (route) => {
    catalogStarted();
    await catalogHeld;
    await route.fallback();
  });
  try {
    await page.goto('/account?section=library', { waitUntil: 'domcontentloaded' });
    await page.locator('[id^="library-object-set:"]').filter({ hasText: '100 Card Scale Set' }).dblclick();
    await catalogRequested;
    await page.getByRole('button', { name: 'Open on Desk', exact: true }).click();
    await expect(page.getByRole('status', { name: 'Preparing CardForge Desk' })).toBeVisible();
    await expect(page.locator('[data-desk-arrival-phase="ready"]')).toHaveCount(0);
    releaseCatalog();
    await expect(page.getByRole('button', { name: 'Scale Card 0001. Scale Fixture Template', exact: true })).toBeVisible({ timeout: 30_000 });
  } finally {
    releaseCatalog();
  }
});
