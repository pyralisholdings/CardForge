import { expect, test } from '@playwright/test';

import {
  installBrowserPerformanceObservers,
  seedGuestScaleWorkspace,
} from './helpers/projectScaleBrowser';

const READY_TIMEOUT = 120_000;

test.describe('Desk desktop spatial interaction', () => {
  test.describe.configure({ timeout: READY_TIMEOUT });

  test('a new Set arrives visibly without rearranging the existing Desk', async ({ page }) => {
    await seedGuestScaleWorkspace(page, 100, { additionalSets: 8, cardLimit: 0 });
    await page.goto('/account', { waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT });
    await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible({ timeout: 30_000 });
    const tiles = page.locator('[data-desk-set-object-id]');
    await expect(tiles).toHaveCount(9);
    const positions = () => tiles.evaluateAll((nodes) => Object.fromEntries(nodes.map((node) => [
      (node as HTMLElement).dataset.deskSetObjectId,
      ['--desk-x', '--desk-y', '--desk-z'].map((name) => (node as HTMLElement).style.getPropertyValue(name)),
    ])));
    const before = await positions();
    await page.getByRole('button', { name: 'New Set', exact: true }).click();
    await page.getByRole('button', { name: 'Fresh Set', exact: true }).click();
    await page.getByRole('textbox', { name: 'Set name', exact: true }).fill('Disposable arrival');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('This Set is ready for its first card', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Back to Desk', exact: true }).click();
    const arrival = page.getByRole('button', { name: /^(Select|Selected) Disposable arrival/ });
    await expect(arrival).toBeInViewport({ ratio: 0.9 });
    await expect.poll(() => arrival.evaluate((button) => {
      const tile = button.closest('[data-desk-set-object-id]')!;
      const rect = tile.getBoundingClientRect();
      return Array.from(document.querySelectorAll('[data-desk-set-object-id]')).filter((other) => other !== tile).every((other) => {
        const box = other.getBoundingClientRect();
        return rect.right <= box.left || rect.left >= box.right || rect.bottom <= box.top || rect.top >= box.bottom;
      });
    })).toBe(true);
    await expect.poll(async () => {
      const current = await positions();
      return Object.entries(before).every(([id, value]) => JSON.stringify(current[id]) === JSON.stringify(value));
    }).toBe(true);
    const after = await positions();
    await page.getByRole('button', { name: 'Fit Work', exact: true }).click();
    expect(await positions()).toEqual(after);
    await page.reload({ waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT });
    await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible();
    await expect.poll(positions).toEqual(after);
  });

  test('a crowded Desk keeps a new Set visible when saving its position fails', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 600 });
    await seedGuestScaleWorkspace(page, 100, { additionalSets: 8, cardLimit: 0 });
    await page.goto('/account', { waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT });
    await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible({ timeout: 30_000 });
    for (let index = 0; index < 8; index += 1) await page.getByRole('button', { name: 'Zoom Desk in', exact: true }).click();
    await page.evaluate(() => {
      const original = IDBObjectStore.prototype.put;
      (window as typeof window & { restorePositionPut?: () => void }).restorePositionPut = () => { IDBObjectStore.prototype.put = original; };
      IDBObjectStore.prototype.put = function (value, key) {
        if (typeof key === 'string' && key.startsWith('project-preferences:home-desk-order:positions:')) throw new DOMException('Position write failed', 'QuotaExceededError');
        return original.call(this, value, key);
      };
    });
    await page.getByRole('button', { name: 'New Set', exact: true }).click();
    await page.getByRole('button', { name: 'Fresh Set', exact: true }).click();
    await page.getByRole('textbox', { name: 'Set name', exact: true }).fill('Disposable retry');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Desk position could not be saved', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Back to Desk', exact: true }).click();
    const arrival = page.getByRole('button', { name: /^(Select|Selected) Disposable retry/ });
    await expect(arrival).toBeInViewport({ ratio: 0.9 });
    await page.evaluate(() => (window as typeof window & { restorePositionPut?: () => void }).restorePositionPut?.());
    const box = await arrival.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width / 2 + 30, box!.y + box!.height / 2 + 20, { steps: 5 });
    await page.mouse.up();
    const position = await arrival.evaluate((node) => ['--desk-x', '--desk-y'].map((name) => (node.closest('[data-desk-set-object-id]') as HTMLElement).style.getPropertyValue(name)));
    await page.reload({ waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT });
    await expect.poll(() => page.getByRole('button', { name: /^(Select|Selected) Disposable retry/ }).evaluate((node) => ['--desk-x', '--desk-y'].map((name) => (node.closest('[data-desk-set-object-id]') as HTMLElement).style.getPropertyValue(name)))).toEqual(position);
  });

  test('overlapping tile actions keep the invoking Set for Details and Trash', async ({ page }) => {
    await seedGuestScaleWorkspace(page, 100, { additionalSets: 2, cardLimit: 0 });
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('cardforge-browser-storage', 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const value = JSON.stringify({ version: 4, positions: {
        'set:scale-set-100': { x: 170, y: 0, z: 1 },
        'set:touch-companion-1': { x: 0, y: 0, z: 2 },
        'set:touch-companion-2': { x: 42, y: 0, z: 10000 },
      } });
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction('key-value', 'readwrite');
        for (const scope of ['guest', 'local']) transaction.objectStore('key-value').put(value, `project-preferences:home-desk-order:positions:${scope}`);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
      });
      db.close();
    });
    await page.goto('/account', { waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT });
    await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible({ timeout: 30_000 });
    const secondActions = page.getByRole('button', { name: 'Actions for Touch Companion Set 2' });
    const firstTile = page.locator('[data-desk-set-object-id="set:touch-companion-1"]');
    const secondTile = page.locator('[data-desk-set-object-id="set:touch-companion-2"]');
    const [firstBox, secondBox] = await Promise.all([firstTile.boundingBox(), secondTile.boundingBox()]);
    expect(firstBox!.x).toBeLessThan(secondBox!.x + secondBox!.width);
    expect(secondBox!.x).toBeLessThan(firstBox!.x + firstBox!.width);
    expect(firstBox!.y).toBeLessThan(secondBox!.y + secondBox!.height);
    expect(secondBox!.y).toBeLessThan(firstBox!.y + firstBox!.height);
    await page.mouse.move(1, 1);
    const hiddenActionHit = await secondActions.evaluate((button) => {
      const rect = button.getBoundingClientRect();
      return Boolean(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('[id^="set-info-"]'));
    });
    expect(hiddenActionHit).toBe(false);
    const first = page.getByRole('button', { name: /^(Select|Selected) Touch Companion Set 1/ });
    const originalPosition = await firstTile.evaluate((tile) => ({
      x: (tile as HTMLElement).style.getPropertyValue('--desk-x'),
      y: (tile as HTMLElement).style.getPropertyValue('--desk-y'),
      z: (tile as HTMLElement).style.getPropertyValue('--desk-z'),
    }));
    await first.click({ position: { x: 5, y: 20 } });
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => firstTile.evaluate((tile) => Number(getComputedStyle(tile).zIndex))).toBeGreaterThan(10000);
    expect(await firstTile.evaluate((tile) => ({
      x: (tile as HTMLElement).style.getPropertyValue('--desk-x'),
      y: (tile as HTMLElement).style.getPropertyValue('--desk-y'),
      z: (tile as HTMLElement).style.getPropertyValue('--desk-z'),
    }))).toEqual(originalPosition);
    await secondTile.hover();
    await secondActions.hover();
    const hitIsSecondAction = await secondActions.evaluate((button) => {
      const rect = button.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return hit === button || button.contains(hit);
    });
    expect(hitIsSecondAction).toBe(true);
    const actionBox = await secondActions.boundingBox();
    await page.mouse.click(actionBox!.x + actionBox!.width / 2, actionBox!.y + actionBox!.height / 2);
    await expect(page.getByRole('menu', { name: 'Actions for Touch Companion Set 2' }).getByText('Touch Companion Set 2', { exact: true })).toBeVisible();
    await expect(page.locator('[data-desk-set-object-id="set:touch-companion-1"] button[aria-pressed]')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('[data-desk-set-object-id="set:touch-companion-2"] button[aria-pressed]')).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('menuitem', { name: 'Trash', exact: true }).click();
    const trash = page.getByRole('alertdialog');
    await expect(trash).toContainText('Trash “Touch Companion Set 2”?');
    await trash.getByRole('button', { name: 'Cancel', exact: true }).click();
    await secondActions.click();
    await page.getByRole('menuitem', { name: 'Details', exact: true }).click();
    await expect(page.getByRole('complementary', { name: 'Details for Touch Companion Set 2' })).toBeVisible();
    await page.getByRole('button', { name: 'Close details for Touch Companion Set 2' }).click();
    await first.focus();
    await first.press('Control+Space');
    const firstPressed = page.locator('[data-desk-set-object-id="set:touch-companion-1"] button[aria-pressed]');
    const secondPressed = page.locator('[data-desk-set-object-id="set:touch-companion-2"] button[aria-pressed]');
    await expect(firstPressed).toHaveAttribute('aria-pressed', 'true');
    await expect(secondPressed).toHaveAttribute('aria-pressed', 'true');
    await secondTile.getByRole('button', { name: /^(Select|Selected) Touch Companion Set 2/ }).focus();
    await page.keyboard.press('Tab');
    await expect(secondActions).toBeFocused();
    await secondActions.press('Enter');
    await expect(page.getByRole('menu', { name: 'Actions for Touch Companion Set 2' })).toBeVisible();
    await expect(firstPressed).toHaveAttribute('aria-pressed', 'true');
    await expect(secondPressed).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await first.click({ button: 'right', position: { x: 5, y: 20 } });
    await expect(page.getByRole('menu', { name: 'Actions for Touch Companion Set 1' })).toBeVisible();
    await expect(firstPressed).toHaveAttribute('aria-pressed', 'true');
    await expect(secondPressed).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    const secondButton = secondTile.getByRole('button', { name: /^(Select|Selected) Touch Companion Set 2/ });
    const box = await secondButton.boundingBox();
    const beforeDragX = await secondTile.evaluate((tile) => (tile as HTMLElement).style.getPropertyValue('--desk-x'));
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width - 5, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width + 20, box!.y + box!.height / 2 + 15, { steps: 5 });
    await page.mouse.up();
    await expect.poll(() => secondTile.evaluate((tile) => (tile as HTMLElement).style.getPropertyValue('--desk-x'))).not.toBe(beforeDragX);
    await expect.poll(() => secondTile.evaluate((tile) => Number((tile as HTMLElement).style.getPropertyValue('--desk-z')))).toBeLessThanOrEqual(10_000);
  });

  test('@golden @preview desktop Desk uses direct grab-and-drag movement without entering Move mode', async ({ page }) => {
    await installBrowserPerformanceObservers(page);
    await seedGuestScaleWorkspace(page, 100);
    await page.goto('/account', { waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT });

    const setButton = page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ });
    const setObject = page.locator('[data-desk-set-object-id="set:scale-set-100"]');
    const viewport = page.locator('[data-desk-viewport]');

    await expect(setButton).toBeVisible();
    const workSurface = page.getByRole('region', { name: 'Open work on Desk' });
    await expect(workSurface).toHaveCSS('display', 'flex');
    await workSurface.evaluate((node) => node.setAttribute('aria-label', 'Renamed Desk work'));
    await expect(page.getByRole('region', { name: 'Renamed Desk work' })).toHaveCSS('display', 'flex');
    await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible();
    // Featured work must keep the same physical proxy footprint. The retired
    // featured-card minimum must not override a positioned Set's visual size.
    await expect.poll(() => setButton.evaluate((button) => {
      const visual = button.firstElementChild!;
      return Math.abs(Number.parseFloat(getComputedStyle(visual).minHeight)
        - Number.parseFloat(getComputedStyle(button).getPropertyValue('--desk-visual-height')));
    })).toBeLessThan(0.1);
    const previewCards = setObject.locator('[data-preview-artifact-id]');
    await expect(previewCards).toHaveCount(5);
    const previewCenters = await previewCards.evaluateAll((nodes) => nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      return rect.left + rect.width / 2;
    }));
    expect(Math.max(...previewCenters) - Math.min(...previewCenters)).toBeGreaterThan(24);
    await expect(viewport).not.toHaveAttribute('data-arrange-mode', 'true');
    await expect(page.getByRole('button', { name: /^Move$/ })).toHaveCount(0);
    await expect(setButton).toHaveAttribute('title', /Drag to move/);
    await expect.poll(() => setButton.evaluate((node) => getComputedStyle(node).cursor)).toBe('grab');

    const box = await setButton.boundingBox();
    expect(box).not.toBeNull();
    const start = { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 72, start.y + 48, { steps: 5 });
    await page.mouse.up();

    await expect.poll(async () => setObject.evaluate((node) => {
      const style = (node as HTMLElement).style;
      return {
        x: Number.parseFloat(style.getPropertyValue('--desk-x')),
        y: Number.parseFloat(style.getPropertyValue('--desk-y')),
      };
    })).toMatchObject({ x: expect.any(Number), y: expect.any(Number) });

    const after = await setObject.evaluate((node) => {
      const style = (node as HTMLElement).style;
      return {
        x: Number.parseFloat(style.getPropertyValue('--desk-x')),
        y: Number.parseFloat(style.getPropertyValue('--desk-y')),
      };
    });
    // Selection can change the viewport frame; authored millimeters times zoom
    // alone do not represent screen travel. The grabbed point must follow the
    // pointer in the real rendered scene, then its authored position persists.
    const afterBox = await setButton.boundingBox();
    expect(afterBox).not.toBeNull();
    expect(Math.abs(afterBox!.x + afterBox!.width / 2 - start.x - 72)).toBeLessThan(2);
    expect(Math.abs(afterBox!.y + afterBox!.height / 2 - start.y - 48)).toBeLessThan(2);

    await page.reload({ waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT });
    await expect.poll(() => page.locator('[data-desk-set-object-id="set:scale-set-100"]').evaluate((node) => {
      const style = (node as HTMLElement).style;
      return {
        x: Number.parseFloat(style.getPropertyValue('--desk-x')),
        y: Number.parseFloat(style.getPropertyValue('--desk-y')),
      };
    })).toEqual(after);
  });

  test('@golden Desk shell keeps the whole fitted Desk stable while selection stays object-local', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 720 });
    await seedGuestScaleWorkspace(page, 100);
    await page.goto('/account', { waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT });

    await expect(page.getByPlaceholder('Search Desk work')).toBeVisible();
    await expect(page.getByPlaceholder('Find work')).toHaveCount(0);
    await expect(page.getByText('Access', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Connections', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Security', { exact: true })).toHaveCount(0);
    await expect(page.getByText('1 visible work', { exact: true })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Creative context', exact: true })).toHaveCount(0);

    const toolbar = page.locator('[data-desk-toolbar]');
    await expect(toolbar.getByRole('button', { name: 'Zoom Desk out', exact: true })).toBeVisible();
    await expect.poll(() => toolbar.evaluate((node) => {
      const rail = node.getBoundingClientRect();
      const add = Array.from(node.querySelectorAll('button')).find((button) => button.textContent?.trim() === 'Add from Library')?.getBoundingClientRect();
      return Boolean(add && add.left >= rail.left - 1 && add.right <= rail.right + 1);
    })).toBe(true);
    await expect(page.locator('header').getByRole('button', { name: 'Zoom Desk out', exact: true })).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    const viewport = page.locator('[data-desk-viewport]');
    const setButton = page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ });
    await expect(viewport).toBeVisible();
    await expect(viewport).toHaveAttribute('data-camera-mode', 'fit-work');
    await expect(setButton).toBeInViewport({ ratio: 0.99 });

    await setButton.click();
    await expect(setButton).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-desk-context-rail][data-depth="desk"]')).toBeHidden();
    await expect(page.getByRole('navigation', { name: 'Creative context', exact: true })).toHaveCount(0);
    await expect(setButton).toBeInViewport({ ratio: 0.99 });

    const expectToolbarControlsClear = async (widths = [901, 929, 960, 1024, 1180, 1440], height = 720) => {
      for (const width of widths) {
      await page.setViewportSize({ width, height });
      await expect.poll(() => toolbar.evaluate((node) => {
        const controls = Array.from(node.querySelectorAll<HTMLElement>('button, input, summary'))
          .map((element) => ({
            name: element.getAttribute('aria-label') || element.textContent || element.tagName,
            rect: element.getBoundingClientRect(),
          }))
          .filter(({ rect }) => rect.width > 0 && rect.height > 0);
        return controls.flatMap((left, index) => controls.slice(index + 1).flatMap((right) => {
          const overlapWidth = Math.min(left.rect.right, right.rect.right) - Math.max(left.rect.left, right.rect.left);
          const overlapHeight = Math.min(left.rect.bottom, right.rect.bottom) - Math.max(left.rect.top, right.rect.top);
          return overlapWidth > 1 && overlapHeight > 1 ? [`${left.name} overlaps ${right.name}`] : [];
        }));
      })).toEqual([]);
      await toolbar.getByRole('button', { name: 'Add from Library', exact: true }).click({ trial: true });
      await setButton.click({ trial: true });
      }
    };
    await expectToolbarControlsClear();
    const enlargedLabels = await page.addStyleTag({ content: '[data-desk-toolbar] button { font-size: 18px !important; }' });
    await expectToolbarControlsClear();
    await enlargedLabels.evaluate((node) => node.parentNode?.removeChild(node));
    await toolbar.getByRole('button', { name: /^Organize / }).click();
    await expectToolbarControlsClear([901, 1024], 600);
    await toolbar.getByRole('button', { name: 'Close organize', exact: true }).click();
    await page.setViewportSize({ width: 1024, height: 720 });

    const storage = page.getByRole('button', { name: /Storage/ }).first();
    await expect(storage).toBeVisible();
    await storage.click();
    await expect(page.getByRole('region', { name: 'Storage and connections' })).toBeVisible();
    await expect(page).toHaveURL(/\/account(?:\?|$)/);
    await page.getByRole('button', { name: 'Done', exact: true }).click();
  });

  test('@golden zero-result filtering keeps the Desk camera recoverable', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 720 });
    await seedGuestScaleWorkspace(page, 100);
    await page.goto('/account', { waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT });

    const viewport = page.locator('[data-desk-viewport]');
    const search = page.getByPlaceholder('Search Desk work');
    await expect(viewport).toBeVisible();
    await search.fill('no matching work exists');
    await expect(page.getByText('No work matches this view', { exact: true })).toBeVisible();
    await expect(viewport).toHaveAttribute('data-camera-mode', 'whole');
    await expect(viewport).toHaveAttribute('data-relative-zoom', '1.00');
    await expect.poll(async () => Number(await viewport.getAttribute('data-zoom'))).toBeGreaterThan(0.1);

    await page.getByRole('button', { name: 'Show My work', exact: true }).click();
    await expect(page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ })).toBeVisible();
    await page.getByRole('button', { name: 'Fit Work', exact: true }).click();
    await expect(viewport).toHaveAttribute('data-camera-mode', 'fit-work');
    await expect(page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ })).toBeInViewport({ ratio: 0.99 });
  });

  test('@golden Desk action menu exposes truthful actions, hands off focus cleanly, and persists deletion', async ({ page }) => {
    await seedGuestScaleWorkspace(page, 100);
    await page.goto('/account', { waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT });

    const setObject = page.locator('[data-desk-set-object-id="set:scale-set-100"]');
    const actionsTrigger = page.getByRole('button', { name: 'Actions for 100 Card Scale Set' });
    await expect(setObject).toBeVisible();

    await setObject.hover();
    await actionsTrigger.click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem')).toHaveCount(9);
    await expect(menu.getByRole('menuitem', { name: 'Open Set' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Generate cards' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /^Save & move/ })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Send to Pipeline' })).toHaveCount(0);
    await expect(menu.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Output' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Details' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Review updates' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Remove from Desk' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Trash' })).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(actionsTrigger).toBeFocused();

    await actionsTrigger.click();
    await page.getByRole('menuitem', { name: 'Details' }).click();
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(page.getByRole('complementary', { name: 'Details for 100 Card Scale Set' })).toBeVisible();
    await page.getByRole('button', { name: 'Close details for 100 Card Scale Set' }).click();

    await setObject.hover();
    await actionsTrigger.click();
    await page.getByRole('menuitem', { name: 'Trash' }).click();
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(page.getByRole('alertdialog')).toContainText('Trash “100 Card Scale Set”?');
    await page.getByRole('button', { name: 'Delete selected copies' }).click();
    await expect(setObject).toHaveCount(0);

    await page.reload({ waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT });
    await expect(page.locator('[data-desk-set-object-id="set:scale-set-100"]')).toHaveCount(0);
    await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create your first Set', exact: true })).toBeVisible();
  });

  test('@golden focused Set fills narrow desktop viewport without document overflow', async ({ page }) => {
    await page.setViewportSize({ width: 929, height: 650 });
    await seedGuestScaleWorkspace(page, 100);
    await page.goto('/account', { waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT });

    await page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ }).dblclick();
    const board = page.locator('[data-desk-set-board]');
    await expect(board).toBeVisible();
    await expect(page.getByRole('searchbox', { name: 'Search cards in this Set', exact: true })).toBeVisible();
    await expect(page.getByRole('searchbox')).toHaveCount(1);
    await expect(page.getByPlaceholder('Search cards', { exact: true })).toBeHidden();
    // The retired command palette must not interrupt focused Set work.
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: 'Actions for this context' })).toHaveCount(0);
    await expect(board).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    const stage = page.locator('[data-desk-artifact-stage]');
    await expect(stage).toHaveAttribute('data-camera-mode', 'fit-work');
    const boardBox = await board.boundingBox();
    const mainBox = await page.locator('main[data-scene-viewport]').boundingBox();
    expect(boardBox).not.toBeNull();
    expect(mainBox).not.toBeNull();
    expect(boardBox!.width).toBeGreaterThan(mainBox!.width * 0.92);

    const artifact = page.locator('button[data-artifact-id="scale-card-1"]');
    const stageBeforeSelection = await stage.boundingBox();
    await artifact.click();
    await expect(artifact).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => stage.boundingBox()).toEqual(stageBeforeSelection);
    const selectionActions = page.getByRole('toolbar', { name: 'Selection actions' });
    for (const width of [768, 800, 929, 1040]) {
      await page.setViewportSize({ width, height: 650 });
      await expect.poll(() => selectionActions.locator('..').evaluate((toolbar) => {
        const outer = toolbar.getBoundingClientRect();
        const controls = Array.from(toolbar.children, (element) => element.getBoundingClientRect()).filter((rect) => rect.width > 0 && rect.height > 0);
        return controls.some((rect) => rect.left < outer.left - 1 || rect.right > outer.right + 1)
          || controls.some((left, index) => controls.slice(index + 1).some((right) => Math.min(left.right, right.right) - Math.max(left.left, right.left) > 1 && Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top) > 1));
      })).toBe(false);
    }
    await page.setViewportSize({ width: 929, height: 650 });
    const tagInput = selectionActions.getByRole('textbox', { name: 'New tag name' });
    await selectionActions.getByRole('button', { name: 'Remove', exact: true }).focus();
    for (let index = 0; index < 4 && !await tagInput.evaluate((input) => input === document.activeElement); index += 1) await page.keyboard.press('Tab');
    await expect(tagInput).toBeFocused();
    await expect.poll(async () => {
      const [bar, input] = await Promise.all([selectionActions.boundingBox(), tagInput.boundingBox()]);
      return Boolean(bar && input && input.x >= bar.x - 1 && input.x + input.width <= bar.x + bar.width + 1);
    }).toBe(true);
    await page.getByRole('button', { name: 'Clear Artifact selection', exact: true }).click();
    await expect(artifact).toHaveAttribute('aria-pressed', 'false');
    await artifact.dblclick();
    const focused = page.locator('[data-focused-artifact-workspace]');
    await expect(focused).toBeVisible();
    await expect(focused).toHaveAttribute('data-editing', 'false');
    await expect(page.locator('[data-artifact-edit-workspace]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(focused).toHaveCount(0);
    await artifact.dblclick();
    await expect(focused).toBeVisible();

    // Editing remains an explicit second step after focus settles.
    await page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.locator('[data-artifact-edit-workspace]')).toBeVisible();
  });
});

for (const width of [390, 1280]) test(`returns to the same Desk after a Library edit at ${width}px`, async ({ page }) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(15_000);
  await page.setViewportSize({ width, height: 800 });
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2, additionalSets: 1 });
  await page.addInitScript(() => {
    const replaceState = window.history.replaceState.bind(window.history);
    window.history.replaceState = (state, unused, url) => {
      const target = window as typeof window & { deskHistoryUrls?: string[] };
      (target.deskHistoryUrls ??= []).push(url == null ? '' : String(url));
      replaceState(state, unused, url);
    };
  });
  await page.goto('/account', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => { (window as typeof window & { deskHistoryUrls?: string[] }).deskHistoryUrls = []; });
  const set = page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ });
  await set.click();
  await expect(set).toHaveAttribute('aria-pressed', 'true');
  if (width < 768) {
    await page.getByRole('button', { name: 'Quick actions', exact: true }).click();
    await page.getByRole('button', { name: 'Fit Selection', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Quick actions menu', includeHidden: true })).toHaveCount(0);
    await page.waitForTimeout(350); // Let the existing camera motion finish before recording its settled view.
  } else await page.getByRole('button', { name: 'Zoom Desk in', exact: true }).click();
  expect(await page.evaluate(() => (window as typeof window & { deskHistoryUrls?: string[] }).deskHistoryUrls?.filter(Boolean) ?? [])).toEqual([]);
  const viewport = page.locator('[data-desk-viewport]');
  const camera = () => viewport.evaluate((element) => ({
    x: element.getAttribute('data-camera-x'), y: element.getAttribute('data-camera-y'),
    zoom: element.getAttribute('data-zoom'), mode: element.getAttribute('data-camera-mode'),
  }));
  const before = await camera();
  await page.evaluate(() => {
    const target = window as typeof window & { deskReturnWaits: string[] };
    target.deskReturnWaits = [];
    new MutationObserver((records) => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node.nodeType === 1 && ((node as Element).tagName === 'MAIN' || Boolean((node as Element).querySelector('main')))
          && node.textContent?.includes('Restoring the workspace saved for this account')) target.deskReturnWaits.push('restore');
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
  await page.getByRole('link', { name: 'Library', exact: true }).first().click();
  await expect(page.locator('[data-library-surface]')).toBeVisible();
  const tile = page.locator('[id="library-object-set:scale-set-100"]');
  await tile.click();
  await tile.press('Enter');
  const workspace = page.getByRole('region', { name: 'Set 100 Card Scale Set' });
  await workspace.getByRole('button', { name: 'Edit Scale Card 0001', exact: true }).click();
  const editor = page.locator('[data-artifact-edit-workspace]');
  await editor.getByRole('button', { name: 'All fields' }).click();
  await editor.getByRole('textbox', { name: 'Artwork (Image URL or Upload)' }).fill('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2ZxQAAAAASUVORK5CYII=');
  await editor.getByRole('button', { name: 'Save & Done' }).click();
  await expect(workspace.getByRole('button', { name: 'Edit Scale Card 0001' })).toBeVisible();
  await page.getByRole('link', { name: 'Desk', exact: true }).first().click();
  await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible({ timeout: 60_000 });
  await expect(set).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(camera).toEqual(before);
  await expect(set).toBeFocused();
  expect(await page.evaluate(() => (window as typeof window & { deskReturnWaits: string[] }).deskReturnWaits)).toEqual([]);
});

test('Fit Selection with reduced motion keeps Library navigation and Desk return usable', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2, additionalSets: 1 });
  await page.goto('/account', { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible({ timeout: 60_000 });
  const set = page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ });
  await set.click();
  await page.getByRole('button', { name: 'Quick actions', exact: true }).click();
  await page.getByRole('button', { name: 'Fit Selection', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Library', exact: true }).first().click();
  await expect(page.locator('[data-library-surface]')).toBeVisible();
  await page.getByRole('link', { name: 'Desk', exact: true }).first().click();
  await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible({ timeout: 60_000 });
  await expect(set).toHaveAttribute('aria-pressed', 'true');
  const viewport = page.locator('[data-desk-viewport]');
  await expect(viewport).toHaveAttribute('data-camera-mode', 'fit-selection');
  const zoom = await viewport.getAttribute('data-zoom');
  await page.waitForTimeout(500);
  await expect(viewport).toHaveAttribute('data-zoom', zoom!);
});

test('does not restore a Desk view after an unseen newer workspace', async ({ page, context }) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(15_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2 });
  await page.goto('/account', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible({ timeout: 60_000 });
  const set = page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ });
  await set.click();
  await expect(set).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('link', { name: 'Library', exact: true }).first().click();
  await expect(page.locator('[data-library-surface]')).toBeVisible();

  // Simulate an unseen second-tab commit without sending a BroadcastChannel event.
  const other = await context.newPage();
  await other.goto('/robots.txt');
  await other.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cardforge-browser-storage');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('key-value', 'readwrite');
      const store = transaction.objectStore('key-value');
      const key = 'project-workspace:local:workspace';
      const request = store.get(key);
      request.onsuccess = () => {
        const record = JSON.parse(request.result);
        if (record.cardforgeWorkspaceRecord !== 1) throw new Error('Expected a versioned disposable workspace.');
        record.revision += 1;
        record.writerId = 'disposable-other-tab';
        store.put(JSON.stringify(record), key);
      };
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    database.close();
  });
  await page.getByRole('link', { name: 'Desk', exact: true }).first().click();
  await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible({ timeout: 60_000 });
  await expect(set).toHaveAttribute('aria-pressed', 'false');
  await other.close();
});
