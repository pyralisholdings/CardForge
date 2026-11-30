import { devices, expect, test, type Locator } from '@playwright/test';

import { seedGuestScaleWorkspace } from './helpers/projectScaleBrowser';

test.use({ ...devices['Pixel 7'] });

const expectTouchTarget = async (control: Locator) => {
  await expect(control).toBeInViewport({ ratio: 1 });
  const bounds = await control.boundingBox();
  expect(bounds?.width).toBeGreaterThanOrEqual(44);
  expect(bounds?.height).toBeGreaterThanOrEqual(44);
};

test('@golden keeps compact Library filters readable and saved views usable', async ({ page }) => {
  test.setTimeout(120_000);
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 4 });
  await page.goto('/account?section=library&scope=personal', { waitUntil: 'domcontentloaded', timeout: 120_000 });
  const toolbar = page.getByRole('group', { name: 'Library toolbar' });
  const toggle = toolbar.getByRole('button', { name: /^Filters & views/ });
  const source = page.getByRole('button', { name: 'Filter Library by source' });
  const kind = page.getByRole('button', { name: 'Filter Library by object kind' });
  const sort = toolbar.getByRole('combobox', { name: 'Sort library' });
  await page.setViewportSize({ width: 320, height: 400 });
  await toggle.scrollIntoViewIfNeeded();
  const collection = page.locator('[aria-labelledby="library-collection-heading"]');
  const collectionScroll = await collection.evaluate((node) => node.scrollTop);
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(source).toBeFocused();
  expect(await collection.evaluate((node) => node.scrollTop)).toBe(collectionScroll);
  const compactReset = page.getByRole('button', { name: 'Reset', exact: true });
  await compactReset.focus();
  await compactReset.scrollIntoViewIfNeeded();
  await expect(compactReset).toBeVisible();
  const resetBounds = (await compactReset.boundingBox())!;
  expect(resetBounds.width).toBeGreaterThanOrEqual(44);
  expect(resetBounds.height).toBeGreaterThanOrEqual(44);
  expect(resetBounds.y).toBeGreaterThanOrEqual(-1);
  expect(resetBounds.y + resetBounds.height).toBeLessThanOrEqual(401);
  expect(await compactReset.evaluate((button) => {
    const bounds = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2));
  })).toBe(true);
  expect(await collection.evaluate((node) => node.scrollTop)).toBe(collectionScroll);
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
  await toggle.tap();
  await page.keyboard.press('Escape');
  await sort.focus();
  await expect(page.locator('[role="dialog"][aria-label="Library filters and views"]')).toHaveCount(0);
  await expect(sort).toBeFocused();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await toggle.scrollIntoViewIfNeeded();
    await expectTouchTarget(toggle);
    expect(await toggle.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await expectTouchTarget(sort);
    expect(await sort.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await test.info().attach(`compact-library-closed-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
    const setTile = page.locator('[id="library-object-set:scale-set-100"]');
    const collectionPosition = (await setTile.boundingBox())!.y;
    await toggle.tap();
    // Filtering should not displace the collection the creator is browsing.
    expect(Math.abs((await setTile.boundingBox())!.y - collectionPosition)).toBeLessThanOrEqual(1);
    for (const [control, label] of [[source, 'Source'], [kind, 'Kind']] as const) {
      await control.scrollIntoViewIfNeeded();
      await expectTouchTarget(control);
      const visibleLabel = control.locator('span:visible').first();
      await expect(visibleLabel).toHaveText(label);
      expect(await visibleLabel.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    }
    const updates = page.getByRole('button', { name: 'Filter by Update review', exact: true });
    for (const control of [updates, page.getByRole('button', { name: 'Save view', exact: true }), page.getByRole('button', { name: 'Reset', exact: true })]) {
      await control.scrollIntoViewIfNeeded();
      await expectTouchTarget(control);
      expect(await control.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    }
    const type = page.getByRole('button', { name: 'Filter Library by descriptive type' });
    if (await type.count()) {
      const typeBounds = await type.boundingBox(); const updatesBounds = await updates.boundingBox();
      expect(updatesBounds!.y).toBeGreaterThanOrEqual(typeBounds!.y + typeBounds!.height - 1);
    }
    await test.info().attach(`compact-library-filters-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
    await toggle.tap();
  }
  await page.setViewportSize({ width: 320, height: 844 });
  await sort.click();
  await page.getByRole('option', { name: 'Updates first', exact: true }).click();
  const sortLabel = sort.locator(':scope > span').first();
  await expect(sortLabel).toHaveText('Sort: Updates first');
  expect(await sortLabel.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await sort.click();
  await page.getByRole('option', { name: 'Recently updated', exact: true }).click();
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await source.click();
  await page.getByRole('menuitemcheckbox', { name: /Browser storage/ }).click();
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAccessibleName('Filters & views, 1 active');
  expect(await toggle.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.getByRole('button', { name: 'Save view', exact: true }).click();
  await page.getByRole('textbox', { name: 'Name this Library view' }).fill('Compact sources');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Name this Library view' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(toggle).toHaveAccessibleName('Filters & views');
  await page.getByRole('button', { name: 'Apply a saved Library view' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Compact sources', exact: true }).click();
  await expect(toggle).toHaveAccessibleName('Filters & views, 1 active');
  await source.click();
  await expect(page.getByRole('menuitemcheckbox', { name: /Browser storage/ })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await toggle.tap();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.locator('[id="library-object-set:scale-set-100"]').tap();
    await page.getByRole('button', { name: 'Open 100 Card Scale Set', exact: true }).tap();
    await expect(page.getByRole('region', { name: 'Set 100 Card Scale Set' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to Library', exact: true }).tap();
    await expect(page.locator('[id="library-object-set:scale-set-100"]')).toBeVisible();
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(toggle).toBeHidden();
  await expect(source).toBeVisible();
  await expect(sort).toBeVisible();
});

test.describe('mobile Desk controls', () => {
  test.describe.configure({ timeout: 120_000 });

  test('uses the same keyboard and focus reach for both shell rails', async ({ page }) => {
    const setName = `A long illustrated Set title ${'for a compact creative workspace '.repeat(8)}`.trim();
    await seedGuestScaleWorkspace(page, 100, { cardLimit: 4, setName });
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    page.setDefaultTimeout(15_000);
    const set = page.getByRole('button', { name: /^(Select|Selected) A long illustrated Set title/ });
    await set.tap(); await set.press('Enter');
    await page.evaluate(() => { document.documentElement.style.fontSize = '24px'; });
    const swipeLeft = async (rail: Locator) => {
      const bounds = await rail.boundingBox();
      if (!bounds) throw new Error('Control rail has no viewport');
      const client = await page.context().newCDPSession(page);
      const y = bounds.y + bounds.height / 2;
      await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bounds.x + bounds.width - 20, y }] });
      await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: bounds.x + 20, y }] });
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await client.detach();
      // Let the native momentum from the swipe finish before the next tap.
      await rail.evaluate((node) => new Promise<void>((resolve, reject) => {
        let last = node.scrollLeft;
        let stableSince = performance.now();
        const deadline = stableSince + 3000;
        const check = (now: number) => {
          if (node.scrollLeft !== last) { last = node.scrollLeft; stableSince = now; }
          if (now - stableSince >= 150) resolve();
          else if (now >= deadline) reject(new Error('Rail did not settle after swipe'));
          else requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      }));
    };
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const top = page.locator('[data-environment-rail="top"]');
      const bottom = page.locator('[data-environment-rail="bottom"]');
      await expect.poll(() => top.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1);
      for (const rail of [top, bottom]) {
        await expect(rail).toBeVisible();
        await expect.poll(() => rail.evaluate((node) => getComputedStyle(node).overflowX)).toBe('auto');
        const overflow = await rail.evaluate((node) => { node.scrollLeft = 0; return node.scrollWidth - node.clientWidth; });
        await rail.focus();
        await page.keyboard.press('ArrowRight');
        await expect(rail).toBeFocused();
        if (overflow > 1) await expect.poll(() => rail.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
        if (await rail.getAttribute('data-environment-rail') === 'bottom') {
          expect(overflow).toBeGreaterThan(0);
          await rail.evaluate((node) => { node.scrollLeft = 0; });
          await swipeLeft(rail);
          await expect.poll(() => rail.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
        }
      }
      const search = page.getByRole('searchbox', { name: 'Search cards in this Set', exact: true });
      const heading = page.locator('[data-desk-context-rail] strong').last();
      await expect(heading).toBeVisible();
      await expect.poll(() => heading.evaluate((node) => node.scrollHeight <= node.clientHeight + 2)).toBe(true);
      const workspace = page.locator('#desk-world-viewport');
      await expect(workspace).toBeVisible();
      expect((await workspace.boundingBox())?.height ?? 0).toBeGreaterThan(200);
      await page.getByRole('button', { name: 'Search cards in this Set', exact: true }).tap();
      await expect(page.locator('[data-environment-search]')).toHaveAttribute('data-open', 'true');
      await search.fill('abcd');
      await search.press('ArrowLeft');
      expect(await search.evaluate((input: HTMLInputElement) => input.selectionStart)).toBe(3);
      await page.getByRole('button', { name: 'Quick actions', exact: true }).focus();
      await expect(page.getByRole('button', { name: 'Quick actions', exact: true })).toBeInViewport();
      await expect.poll(() => page.getByRole('button', { name: 'Quick actions', exact: true }).evaluate((node) => {
        const rail = node.closest('[data-environment-rail]')!;
        const item = node.getBoundingClientRect(); const bounds = rail.getBoundingClientRect();
        return item.left >= bounds.left - 1 && item.right <= bounds.right + 1;
      })).toBe(true);
      await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog', { name: 'Quick actions menu' })).toBeVisible();
      await page.keyboard.press('Escape');
      await search.fill('');
      await page.getByRole('button', { name: 'Close search', exact: true }).tap();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    }
    await page.getByRole('button', { name: 'Back to Desk', exact: true }).click();
    await page.getByRole('link', { name: 'Library', exact: true }).first().click();
    await page.locator('[id="library-object-set:scale-set-100"]').tap();
    await page.getByRole('button', { name: `Open ${setName}`, exact: true }).tap();
    await expect(page.getByRole('region', { name: `Set ${setName}` })).toBeVisible();
    const bottom = page.locator('[data-environment-rail="bottom"]');
    const overflow = await bottom.evaluate((node) => { node.scrollLeft = 0; return node.scrollWidth - node.clientWidth; });
    expect(overflow).toBeGreaterThan(0);
    await swipeLeft(bottom);
    await expect.poll(() => bottom.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Quick actions', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Quick actions menu' })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('@golden keeps focused Set search visible and touchable on mobile', async ({ page }) => {
    await seedGuestScaleWorkspace(page, 100, { cardLimit: 4 });
    await page.goto('/account', { waitUntil: 'domcontentloaded', timeout: 120_000 });
    const set = page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ });
    await set.tap();
    await set.press('Enter');
    const search = page.getByRole('searchbox', { name: 'Search cards in this Set', exact: true });
    for (const width of [320, 390, 767]) {
      await page.setViewportSize({ width, height: 844 });
      if (width < 640) {
        const trigger = page.getByRole('button', { name: 'Search cards in this Set', exact: true });
        await expectTouchTarget(trigger);
        await trigger.tap();
      }
      await expectTouchTarget(search);
      await expect(page.getByRole('searchbox')).toHaveCount(1);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      if (width < 640) await page.getByRole('button', { name: 'Close search', exact: true }).tap();
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Search cards in this Set', exact: true }).tap();
    await search.fill('0001');
    const cards = page.locator('[data-desk-artifact-stage] [data-artifact-id]');
    await expect(cards).toHaveCount(1);
    await expect(cards).toHaveAttribute('data-artifact-id', 'scale-card-1');
    const clear = page.getByRole('button', { name: 'Clear search cards in this set', exact: true });
    await expectTouchTarget(clear);
    await clear.tap();
    await expect(search).toBeFocused();
    await expect(cards).toHaveCount(4);
  });

  test('@golden keeps Desk filtering in a compact, touchable disclosure', async ({ page }) => {
    await seedGuestScaleWorkspace(page, 100);
    await page.goto('/account', { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await expect(page.locator('[aria-label="CardForge Desk"] > [data-presentation-mode]')).toHaveAttribute('data-presentation-mode', 'browse');

    const toolbar = page.locator('[data-desk="overview"] [data-desk-toolbar]');
    const filters = page.locator('[data-mobile-desk-filters]');
    await expect(filters).toBeVisible();
    await expectTouchTarget(filters.locator('summary'));
    const toolbarBounds = await toolbar.boundingBox();
    expect(toolbarBounds?.height).toBeLessThanOrEqual(60);
    await page.getByRole('button', { name: /^Select 100 Card Scale Set/ }).tap();
    await filters.locator('summary').tap();
    await expect(filters).toHaveAttribute('open', '');
    await expect(page.getByRole('button', { name: 'Choose Desk views' })).toBeVisible();
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const panel = filters.locator('[aria-label="Desk views and filters"]');
      await expect(panel).toBeInViewport({ ratio: 1 });
      const bounds = await panel.boundingBox();
      expect(bounds?.x).toBeGreaterThanOrEqual(0);
      expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(width);
      await expect(panel.getByRole('button', { name: 'Choose Desk views' })).toBeInViewport({ ratio: 1 });
      const saveView = panel.getByRole('button', { name: 'Save view', exact: true });
      await expect(saveView).toBeInViewport({ ratio: 1 });
      await saveView.tap();
      await expect(panel.getByRole('textbox', { name: 'Name this Desk view' })).toBeInViewport({ ratio: 1 });
      await panel.getByRole('button', { name: 'Cancel', exact: true }).tap();
    }
    const panel = filters.locator('[aria-label="Desk views and filters"]');
    await panel.getByRole('button', { name: 'Organize Set', exact: true }).tap();
    await expect(panel.getByLabel('Organize selected work')).toBeInViewport({ ratio: 1 });
    await expect(panel.getByRole('combobox', { name: 'Choose a supported or reusable type' })).toBeInViewport({ ratio: 1 });
    const typeSelect = panel.getByRole('combobox', { name: 'Choose a supported or reusable type' });
    await typeSelect.tap();
    const typeOptions = page.locator('[data-cardforge-select-content][role="listbox"]');
    await expect(typeOptions).toBeVisible();
    await typeOptions.getByRole('option').first().tap();
    await expect(filters).toHaveAttribute('open', '');

    await test.info().attach('compact-desk-filters', { body: await page.screenshot(), contentType: 'image/png' });
  });

  test('commits an owned Filters Select and dismisses Filters on outside interaction', async ({ page }) => {
    await seedGuestScaleWorkspace(page, 100);
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    const set = page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ });
    await set.tap();
    const filters = page.locator('[data-mobile-desk-filters]');
    await filters.locator('summary').tap();
    const panel = filters.locator('[aria-label="Desk views and filters"]');
    await panel.getByRole('button', { name: 'Organize Set', exact: true }).tap();
    await panel.getByRole('combobox', { name: 'Choose a supported or reusable type' }).tap();
    const options = page.locator('[data-cardforge-select-content][role="listbox"]');
    await options.getByRole('option', { name: 'Playing deck', exact: true }).tap();
    await expect(options).toHaveCount(0);
    await expect(filters).toHaveAttribute('open', '');
    await expect(set).toContainText('Playing deck');
    await test.info().attach('owned-filter-selection', { body: await page.screenshot(), contentType: 'image/png' });
    // The expanded panel covers the Set tile; use the exposed toolbar search
    // field to prove genuine outside dismissal without forcing an obscured tap.
    await page.getByRole('button', { name: 'Search Desk work', exact: true }).tap();
    await expect(filters).not.toHaveAttribute('open', '');
    await expect(set).toContainText('Playing deck');
  });

  test('releases a settled scene frame when its inline board owner is disconnected', async ({ page }) => {
    await seedGuestScaleWorkspace(page, 100);
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    const set = page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ });
    await set.click();
    await set.press('Enter');
    const owner = page.locator('[data-scene-slot="scale-card-1"][data-scene-inline-board="true"]');
    await expect(owner).toBeVisible();
    const frame = page.locator('[data-scene-artifact="scale-card-1"]');
    await expect(frame).toHaveCount(1);
    // Model real owner disconnection without creating a test-only scene API.
    await owner.evaluate((node) => {
      node.remove();
      window.dispatchEvent(new Event('resize'));
    });
    await expect(frame).toHaveCount(0);
  });

  test('commits and dismisses a normal non-modal Select', async ({ page }) => {
    await seedGuestScaleWorkspace(page, 100);
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    const set = page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ });
    await set.tap();
    await set.press('Enter');
    await page.getByRole('button', { name: /^Organize/ }).tap();
    const arrangement = page.getByRole('combobox', { name: 'Arrange cards' });
    await arrangement.tap();
    await page.getByRole('option', { name: 'Arrange as grid', exact: true }).tap();
    await expect(arrangement).toContainText('Arrange: Grid');
    await arrangement.tap();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(arrangement).toContainText('Arrange: Grid');
    await expect(page.getByRole('button', { name: 'Back to Desk', exact: true })).toBeVisible();
  });

  test('commits New Card Design Selects above the modal by touch', async ({ page }) => {
    await seedGuestScaleWorkspace(page, 100);
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    const set = page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ });
    await set.tap();
    await set.press('Enter');
    await page.getByRole('button', { name: 'Design', exact: true }).tap();
    await page.getByRole('button', { name: 'Open editor menu', exact: true }).tap();
    await page.getByRole('button', { name: 'Create new front design', exact: true }).tap();
    const dialog = page.getByRole('dialog', { name: 'Create a Template', exact: true });
    await expect(dialog).toBeVisible();
    const options = page.locator('[data-cardforge-select-content][role="listbox"]');
    for (const [label, option, expected] of [
      ['View measurements', 'Inches', 'Inches'],
      ['Choose card format', 'Tarot', 'Tarot'],
      ['Choose starting point', 'Blank canvas', 'Blank canvas'],
    ]) {
      const trigger = dialog.getByRole('combobox', { name: label, exact: true });
      await trigger.tap();
      await expect(options).toBeVisible();
      await test.info().attach(`modal-select-${label}`, { body: await page.screenshot(), contentType: 'image/png' });
      await options.getByRole('option', { name: option, exact: label !== 'Choose card format' }).tap();
      await expect(options).toHaveCount(0);
      await expect(trigger).toContainText(expected);
      await expect(dialog).toBeVisible();
    }
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).tap();
    await expect(dialog).toBeHidden();
  });

  test('@golden opens, selects, and dismisses shared dropdown controls by touch', async ({ page }) => {
    await seedGuestScaleWorkspace(page, 100);
    await page.goto('/account', { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await expect(page.locator('[aria-label="CardForge Desk"] > [data-presentation-mode]')).toHaveAttribute('data-presentation-mode', 'browse');

    const setButton = page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ });
    await setButton.tap();
    await setButton.press('Enter');
    await expect(page.getByRole('button', { name: 'Back to Desk' })).toBeVisible();
    await expect(page.locator('[aria-label="CardForge Desk"] > [data-presentation-mode]')).toHaveAttribute('data-presentation-mode', 'focus');

    const arrangement = page.getByRole('combobox', { name: 'Arrange cards' });
    await page.getByRole('button', { name: /^Organize/ }).tap();
    await arrangement.tap();
    await expect(page.getByRole('option', { name: 'Arrange as grid', exact: true })).toBeVisible();
    await page.getByRole('option', { name: 'Arrange as grid', exact: true }).tap();
    await expect(arrangement).toContainText('Arrange: Grid');

    await arrangement.tap();
    await expect(page.getByRole('option', { name: 'Arrange as stacks', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('option', { name: 'Arrange as stacks', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Back to Desk' })).toBeVisible();
    await expect(page.locator('[data-desk-context-rail][data-depth="set"]')).toBeVisible();

    const moreActions = page.getByRole('button', { name: 'More Set actions' });
    await expect(moreActions).toBeVisible();
    await moreActions.tap();
    await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Rename' }).tap();
    const name = page.getByLabel('Set name');
    await expect(name).toBeFocused();
    await name.fill('Uncommitted name');
    await name.press('Escape');
    await expect(name).toHaveCount(0);
    const rail = page.locator('[data-desk-context-rail][data-depth="set"]');
    await expect(rail).toContainText('100 Card Scale Set');
    await expect(moreActions).toBeFocused();

    await moreActions.tap();
    await page.getByRole('menuitem', { name: 'Rename' }).tap();
    const longName = 'Autumn festival illustrated card collection with a deliberately long Set name';
    await name.fill(longName);
    await name.press('Enter');
    await expect(rail).toContainText(longName);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      for (const label of ['Back to Desk', 'Design', 'More Set actions']) {
        await expectTouchTarget(rail.getByRole('button', { name: label, exact: true }));
      }
      await expect(rail.getByRole('button', { name: 'Generate', exact: true })).toBeHidden();
      await expect(rail.getByRole('button', { name: 'Output', exact: true })).toBeHidden();
      await moreActions.tap();
      await expectTouchTarget(page.getByRole('menuitem', { name: 'Generate', exact: true }));
      await expectTouchTarget(page.getByRole('menuitem', { name: 'Output', exact: true }));
      await page.keyboard.press('Escape');
      await test.info().attach(`first-use-set-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
    }
    await rail.getByRole('button', { name: 'Back to Desk', exact: true }).tap({ position: { x: 3, y: 3 } });
    await expect(page.locator('[data-desk="overview"]')).toBeVisible();
    await expect(page.getByRole('button', { name: `Selected ${longName}. Drag to move; press Enter to open.` })).toBeFocused();
  });

  test('@golden keeps Generate bounded as a mobile Task while preserving Desk context', async ({ page }) => {
    await seedGuestScaleWorkspace(page, 100);
    await page.goto('/account', { waitUntil: 'domcontentloaded', timeout: 120_000 });
    const setButton = page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ });
    await setButton.tap();
    await setButton.press('Enter');
    await page.getByRole('button', { name: 'More Set actions', exact: true }).tap();
    await page.getByRole('menuitem', { name: 'Generate', exact: true }).tap();

    const tool = page.getByRole('region', { name: 'Generate into 100 Card Scale Set' });
    await expect(tool).toBeVisible();
    await expect(page.getByRole('searchbox', { name: 'Search cards in this Set', exact: true })).toHaveCount(0);
    await expect(tool).toHaveAttribute('data-presentation', 'sheet');
    await expect(page.locator('[aria-label="CardForge Desk"] > [data-presentation-mode]')).toHaveAttribute('data-presentation-mode', 'task');
    await expect(page.locator('[data-desk-context-rail][data-depth="tool"]')).toContainText('Generate');
    const doneLabel = page.locator('[data-desk-context-rail][data-depth="tool"] [data-tool-close] span');
    await expect.poll(async () => (await doneLabel.boundingBox())?.width ?? 0).toBeGreaterThan(10);
    await expect(page.locator('[data-scene-artifact="scale-card-1"]')).toHaveAttribute('data-scene-depth', 'board');
    const mobileNav = page.getByRole('navigation', { name: 'CardForge zones', exact: true });
    await expect(mobileNav).toBeVisible();
    await expect(mobileNav.getByRole('link', { name: 'Desk', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect.poll(async () => {
      const [toolPanel, primary, nav] = await Promise.all([
        tool.locator('section').first().boundingBox(),
        page.locator('main[data-scroll="contained"]').boundingBox(),
        mobileNav.boundingBox(),
      ]);
      if (!toolPanel || !primary || !nav) return false;
      return Math.abs(toolPanel.y - primary.y) <= 1
        && Math.abs(toolPanel.height - primary.height) <= 1
        && toolPanel.y + toolPanel.height <= nav.y + 1;
    }).toBe(true);

    await page.locator('[data-desk-context-rail][data-depth="tool"]').getByRole('button', { name: 'Done' }).tap();
    await expect(tool).toHaveCount(0);
    await expect(page.locator('[data-desk-context-rail][data-depth="set"]')).toBeVisible();
    const setSearch = page.getByRole('button', { name: 'Search cards in this Set', exact: true });
    await expectTouchTarget(setSearch);
    await setSearch.tap();
    await expect(page.getByRole('searchbox', { name: 'Search cards in this Set', exact: true })).toBeFocused();
    await page.getByRole('button', { name: 'Close search', exact: true }).tap();
    await page.locator('[data-desk-context-rail]').getByRole('button', { name: 'More Set actions', exact: true }).tap();
    await page.getByRole('menuitem', { name: 'Output', exact: true }).tap();
    await expect(page.getByRole('region', { name: 'Output Set', exact: true })).toBeVisible();
    const done = page.locator('[data-desk-context-rail][data-depth="tool"]').getByRole('button', { name: 'Done', exact: true });
    await expectTouchTarget(done);
    await done.tap();
    await page.getByRole('button', { name: 'Back to Desk', exact: true }).tap();
    await expect(page.locator('[data-desk="overview"]')).toBeVisible();
    await expect(page.locator('[data-desk-tool-surface]')).toHaveCount(0);

    await setButton.press('Enter');
    const visual = page.locator('[data-scene-artifact="scale-card-1"]');
    const original = await visual.elementHandle();
    await page.locator('button[data-artifact-id="scale-card-1"]').focus();
    await page.keyboard.press('Enter');
    await expect(visual).toHaveAttribute('data-scene-depth', 'focus');
    await expect(page.locator('[aria-label="CardForge Desk"] > [data-presentation-mode]')).toHaveAttribute('data-presentation-mode', 'focus');
    await expectTouchTarget(page.getByRole('button', { name: 'Back to Set', exact: true }));
    const home = page.getByRole('button', { name: 'Return to Desk', exact: true });
    await expectTouchTarget(home);
    await test.info().attach('first-use-artifact-navigation', { body: await page.screenshot(), contentType: 'image/png' });
    await page.getByRole('button', { name: 'Edit', exact: true }).tap();
    await expect(page.locator('[aria-label="CardForge Desk"] > [data-presentation-mode]')).toHaveAttribute('data-presentation-mode', 'edit');
    await page.getByRole('button', { name: 'Done', exact: true }).press('Enter');
    await expect(page.locator('[aria-label="CardForge Desk"] > [data-presentation-mode]')).toHaveAttribute('data-presentation-mode', 'focus');
    await home.tap();
    await expect(visual).toHaveAttribute('data-scene-depth', 'stack');
    expect(await original!.evaluate((node) => node.isConnected)).toBe(true);
    await original!.dispose();
  });

  test('@golden preserves unsaved Design recovery from the context rail', async ({ page }) => {
    await seedGuestScaleWorkspace(page, 100);
    await page.goto('/account', { waitUntil: 'domcontentloaded', timeout: 120_000 });
    const setButton = page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ });
    await setButton.tap();
    await setButton.press('Enter');
    await page.getByRole('button', { name: 'Design', exact: true }).tap();
    const canvas = page.getByRole('region', { name: 'Template canvas' });
    const stage = page.locator('[data-cardforge-stage]');
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await expect.poll(async () => (await canvas.boundingBox())!.width / width).toBeGreaterThan(0.72);
      const [card, bounds] = await Promise.all([canvas.boundingBox(), stage.boundingBox()]);
      expect(card!.x).toBeGreaterThanOrEqual(bounds!.x);
      expect(card!.x + card!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width);
      expect(card!.y + card!.height).toBeLessThanOrEqual(bounds!.y + bounds!.height);
    }
    await expect(page.locator('[data-desk-plane] [data-set-view-controls]')).toBeHidden();
    await expect(page.locator('[data-desk-plane]').getByRole('button', { name: /^Organize/ })).toHaveCount(0);

    const editorTools = page.getByRole('button', { name: 'Open editor tools', exact: true });
    await editorTools.tap();
    const toolsSheet = page.getByRole('dialog', { name: 'Editor tools', exact: true });
    const close = toolsSheet.getByRole('button', { name: 'Close', exact: true });
    await expect(close).toBeVisible();
    const closeBounds = await close.boundingBox();
    expect(closeBounds?.width).toBeGreaterThanOrEqual(44);
    expect(closeBounds?.height).toBeGreaterThanOrEqual(44);
    const iconBounds = await close.locator('svg').boundingBox();
    expect(iconBounds?.width).toBeLessThanOrEqual(24);
    expect(iconBounds?.height).toBeLessThanOrEqual(24);
    await close.tap({ position: { x: 3, y: 3 } });
    await expect(toolsSheet).toBeHidden();
    await expect(editorTools).toBeFocused();
    await editorTools.tap();
    await toolsSheet.getByRole('button', { name: 'Zoom in', exact: true }).tap();
    await expect(stage).toHaveAttribute('data-auto-fit', 'false');
    await editorTools.tap();
    await toolsSheet.getByRole('button', { name: 'Fit', exact: true }).tap();
    await expect(stage).toHaveAttribute('data-auto-fit', 'true');

    const editableElement = page.locator('[data-cardforge-editor-overlay]').first();
    await expect(editableElement).toBeVisible();
    await editableElement.tap();
    await canvas.focus();
    await canvas.press('ArrowRight');

    const rail = page.locator('[data-desk-context-rail][data-depth="tool"]');
    await expect(rail).toContainText('Unsaved changes');
    await rail.getByRole('button', { name: 'Review & close' }).tap();
    await expect(page.getByRole('alertdialog', { name: 'Close Design with unsaved changes?' })).toBeVisible();
    await page.getByRole('button', { name: 'Keep editing' }).tap();
    await expect(page.getByRole('region', { name: 'Design', exact: true })).toBeVisible();
    await page.setViewportSize({ width: 320, height: 844 });
    const reviewClose = rail.getByRole('button', { name: 'Review & close', exact: true });
    await expectTouchTarget(reviewClose);
    await test.info().attach('first-use-dirty-design-320', { body: await page.screenshot(), contentType: 'image/png' });
    await reviewClose.tap();
    const confirmation = page.getByRole('alertdialog', { name: 'Close Design with unsaved changes?' });
    await expect(confirmation).toBeVisible();
    await confirmation.getByRole('button', { name: 'Keep editing', exact: true }).tap();
    await expect(rail).toContainText('Unsaved changes');
    await reviewClose.tap();
    await confirmation.getByRole('button', { name: 'Close Design', exact: true }).tap();
    await page.getByRole('button', { name: 'Back to Desk', exact: true }).tap();
    await expect(page.locator('[data-desk="overview"]')).toBeVisible();
    await expect(page.locator('[data-desk-tool-surface]')).toHaveCount(0);
    await expect(setButton).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('desktop Desk return', () => {
  test.use({ viewport: { width: 1200, height: 900 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1, userAgent: devices['Desktop Chrome'].userAgent });
  test.setTimeout(120_000);

  test('@golden keeps the Desk camera, search, selection, and artifact node when its zone link is activated', async ({ page }) => {
    await seedGuestScaleWorkspace(page, 100);
    await page.goto('/account', { waitUntil: 'domcontentloaded', timeout: 120_000 });
    const search = page.getByRole('searchbox', { name: 'Search Desk work', exact: true });
    await search.fill('100');
    await page.getByRole('button', { name: 'Zoom Desk in', exact: true }).click();
    const viewport = page.locator('[data-desk-viewport]');
    const camera = await viewport.evaluate((element) => ({
      x: element.getAttribute('data-camera-x'),
      y: element.getAttribute('data-camera-y'),
      zoom: element.getAttribute('data-zoom'),
      mode: element.getAttribute('data-camera-mode'),
    }));
    const visual = page.locator('[data-scene-artifact="scale-card-1"]');
    const original = await visual.elementHandle();
    const set = page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ });
    await set.click();
    await set.press('Enter');
    await expect(page.locator('[data-desk-context-rail][data-depth="set"]')).toBeVisible();
    await page.getByRole('navigation', { name: 'Environment zones', exact: true }).getByRole('link', { name: 'Desk', exact: true }).click();
    await expect(page.locator('[data-desk="overview"]')).toBeVisible();
    await expect(search).toHaveValue('100');
    await expect(set).toHaveAttribute('aria-pressed', 'true');
    await expect(set).toBeFocused();
    await expect.poll(() => viewport.evaluate((element) => ({
      x: element.getAttribute('data-camera-x'),
      y: element.getAttribute('data-camera-y'),
      zoom: element.getAttribute('data-zoom'),
      mode: element.getAttribute('data-camera-mode'),
    }))).toEqual(camera);
    expect(await original!.evaluate((node) => node.isConnected)).toBe(true);
    await original!.dispose();
    await test.info().attach('first-use-desktop-return', { body: await page.screenshot(), contentType: 'image/png' });
  });
});

test('@golden keeps compact shared search usable and preserves its query', async ({ page }) => {
  test.setTimeout(120_000);
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 4 });
  await page.goto('/account?section=library&scope=personal', { waitUntil: 'domcontentloaded' });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const trigger = page.getByRole('button', { name: 'Search personal', exact: true });
    const field = page.getByRole('searchbox', { name: 'Search personal', exact: true });
    await expectTouchTarget(trigger);
    await trigger.tap();
    await expect(field).toBeFocused();
    expect((await field.boundingBox())!.width).toBeGreaterThan(200);
    await field.fill('100 Card');
    await expect(page.locator('[id="library-object-set:scale-set-100"]')).toBeVisible();
    await test.info().attach(`compact-search-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
    await page.getByRole('button', { name: 'Clear search personal' }).focus();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(page.locator('#library-global-search')).toHaveAttribute('aria-hidden', 'true');
    await page.keyboard.press('Tab');
    await expect(page.locator('#library-global-search')).not.toBeFocused();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).toHaveAttribute('data-has-value', 'true');
    await trigger.press('Enter');
    await expect(field).toHaveValue('100 Card');
    const close = page.getByRole('button', { name: 'Close search' });
    await close.focus();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !document.activeElement?.closest('[data-environment-search]'))).toBe(true);
    await close.tap();
    await expect(trigger).toBeFocused();
  }
  await page.getByRole('button', { name: 'Search personal', exact: true }).tap();
  await page.getByRole('navigation', { name: 'CardForge zones', exact: true }).getByRole('link', { name: 'Desk', exact: true }).tap();
  const deskTrigger = page.getByRole('button', { name: 'Search Desk work', exact: true });
  const deskField = page.getByRole('searchbox', { name: 'Search Desk work', exact: true });
  await expectTouchTarget(deskTrigger);
  await deskTrigger.focus();
  await page.keyboard.press('Enter');
  await expect(deskField).toBeFocused();
  await deskField.fill('100 Card');
  await expect(page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(deskTrigger).toBeFocused();
  await page.keyboard.press('Control+k');
  await expect(deskField).toBeFocused();
  await expect(deskField).toHaveValue('100 Card');
  await page.getByRole('navigation', { name: 'CardForge zones', exact: true }).getByRole('link', { name: 'Profile', exact: true }).tap();
  const profileTrigger = page.getByRole('button', { name: 'Search Profile utilities', exact: true });
  await expectTouchTarget(profileTrigger);
  await profileTrigger.tap();
  const profileSearch = page.getByRole('searchbox', { name: 'Search Profile utilities', exact: true });
  await expect(profileSearch).toBeFocused();
  await profileSearch.fill('storage');
  await page.keyboard.press('Escape');
  await expect(profileTrigger).toBeFocused();
  await profileTrigger.press('Enter');
  await expect(profileSearch).toHaveValue('storage');
  await page.getByRole('navigation', { name: 'CardForge zones', exact: true }).getByRole('link', { name: 'Library', exact: true }).tap();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole('searchbox', { name: 'Search personal', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Search personal', exact: true })).toBeHidden();
});
