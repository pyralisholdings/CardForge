import { devices, expect, test } from '@playwright/test';
import sharp from 'sharp';

import { openScaleSet, seedGuestScaleWorkspace } from './helpers/projectScaleBrowser';
import { createProjectScaleFixture } from '../../fixtures/projectScale';

const pixel7 = devices['Pixel 7'];
const pixel7Context = {
  userAgent: pixel7.userAgent,
  viewport: pixel7.viewport,
  deviceScaleFactor: pixel7.deviceScaleFactor,
  isMobile: pixel7.isMobile,
  hasTouch: pixel7.hasTouch,
};

for (const mobile of [false, true]) {
  test.describe(`Desk tool context on ${mobile ? 'mobile' : 'desktop'}`, () => {
    test.use(mobile ? pixel7Context : { viewport: { width: 1440, height: 900 } });

    test('@golden @preview selects a spatial Template before opening Design', async ({ page }) => {
      test.setTimeout(120_000);
      await seedGuestScaleWorkspace(page, 100, { cardLimit: 2 });
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      await openScaleSet(page, 100);
      const stage = page.locator('[data-set-spatial-stage]');
      const template = stage.locator('[data-set-template]').first();
      const artifact = stage.locator('button[data-artifact-id]').first();
      const design = page.getByRole('region', { name: 'Design', exact: true });
      await artifact.click();
      await expect(artifact).toHaveAttribute('aria-pressed', 'true');
      const before = await template.boundingBox();
      if (mobile) await template.tap(); else await template.click();
      await expect(template).toHaveAttribute('aria-pressed', 'true');
      await expect(artifact).toHaveAttribute('aria-pressed', 'true');
      await expect(design).toHaveCount(0);
      expect(await template.boundingBox()).toEqual(before);
      await page.getByRole('button', { name: 'Open in Design', exact: true }).click();
      await expect(design).toBeVisible();
      const done = page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Done', exact: true });
      await done.click();
      await expect(design).toHaveCount(0);
      await template.press('Space');
      await expect(template).toHaveAttribute('aria-pressed', 'true');
      await expect(design).toHaveCount(0);
      await template.press('Enter');
      await expect(design).toBeVisible();
      await done.click();
      await expect(design).toHaveCount(0);
      if (mobile) {
        await template.tap();
        await template.tap();
      } else await template.dblclick();
      await expect(design).toBeVisible();
    });

    test('@golden @preview moves Templates independently and remembers their placement', async ({ page, context }) => {
      test.setTimeout(120_000);
      await seedGuestScaleWorkspace(page, 100, { cardLimit: 2, omitSetOrganization: true });
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      await openScaleSet(page, 100);
      const stage = page.locator('[data-set-spatial-stage]');
      const template = stage.locator('[data-set-template]').first();
      await expect(template).toBeVisible();
      await expect(page.getByRole('button', { name: /^Templates ·/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Updates for 100 Card Scale Set', exact: true })).toBeVisible();
      const position = () => template.evaluate(node => ({ x: node.style.left, y: node.style.top }));
      const artifactPositions = () => stage.locator('button[data-artifact-id]').evaluateAll(nodes => nodes.map(node => ({
        x: (node.parentElement as HTMLElement).style.left,
        y: (node.parentElement as HTMLElement).style.top,
      })));
      const arrangement = async () => {
        await page.locator('[data-set-organization-trigger]').click();
        const value = await page.getByRole('combobox', { name: 'Arrange cards' }).innerText();
        await page.locator('[data-set-organization-trigger]').click();
        return value;
      };
      const assertArtifactOrganizationUnchanged = async () => {
        expect(await artifactPositions()).toEqual(artifacts);
        expect(await arrangement()).toBe('Arrange: Freeform');
      };
      const before = await position();
      const artifacts = await artifactPositions();
      expect(await arrangement()).toBe('Arrange: Freeform');
      const cdp = mobile ? await context.newCDPSession(page) : null;
      const startMove = async () => {
        const rect = (await template.boundingBox())!;
        const start = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        if (cdp) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...start, id: 1 }] });
          await expect(template).toHaveAttribute('data-spatial-held', 'true');
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x + 60, y: start.y + 20, id: 1 }] });
        } else {
          await page.mouse.move(start.x, start.y);
          await page.mouse.down();
          await page.mouse.move(start.x + 60, start.y + 20, { steps: 5 });
        }
      };
      await startMove();
      if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      else await page.mouse.up();
      const moved = await position();
      expect(moved).not.toEqual(before);
      await assertArtifactOrganizationUnchanged();
      await expect(stage.locator('[data-artifact-id][aria-pressed="true"]')).toHaveCount(0);
      await expect(page.getByRole('region', { name: 'Design', exact: true })).toHaveCount(0);
      await page.getByRole('button', { name: 'Undo spatial move', exact: true }).click();
      expect(await position()).toEqual(before);
      await assertArtifactOrganizationUnchanged();
      await page.getByRole('button', { name: 'Redo spatial move', exact: true }).click();
      expect(await position()).toEqual(moved);

      await startMove();
      if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      else {
        await page.keyboard.press('Escape');
        await page.mouse.up();
      }
      expect(await position()).toEqual(moved);
      await expect(page.getByRole('region', { name: 'Design', exact: true })).toHaveCount(0);
      await template.focus();
      await template.press('Enter');
      await expect(page.getByRole('region', { name: 'Design', exact: true })).toBeVisible();
      await page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Done', exact: true }).click();
      await expect(page.getByRole('region', { name: 'Design', exact: true })).toHaveCount(0);
      expect(await position()).toEqual(moved);
      await page.getByRole('button', { name: 'Back to Desk', exact: true }).click();
      await page.reload({ waitUntil: 'domcontentloaded' });
      await openScaleSet(page, 100);
      expect(await position()).toEqual(moved);
      await assertArtifactOrganizationUnchanged();
      await template.focus();
      await template.press('ArrowRight');
      expect(await position()).not.toEqual(moved);
      if (cdp) await cdp.detach();
    });

    if (!mobile) {
      test('@golden @preview prunes deleted Template placement from spatial history', async ({ page }) => {
        test.setTimeout(120_000);
        await seedGuestScaleWorkspace(page, 100, { cardLimit: 0, preparedTemplatePair: true });
        await page.goto('/account', { waitUntil: 'domcontentloaded' });
        await openScaleSet(page, 100);
        const stage = page.locator('[data-set-spatial-stage]');
        const templateA = stage.getByRole('button', { name: 'Select Template Prepared Template A, prepared for this Set', exact: true });
        const templateB = stage.getByRole('button', { name: 'Select Template Prepared Template B, prepared for this Set', exact: true });
        await expect(templateA).toBeVisible();
        await expect(templateB).toBeVisible();
        const position = (template: typeof templateA) => template.evaluate(node => ({ x: node.style.left, y: node.style.top }));
        const dragTemplate = async (template: typeof templateA) => {
          const rect = (await template.boundingBox())!;
          const start = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
          await page.mouse.move(start.x, start.y);
          await page.mouse.down();
          await page.mouse.move(start.x + 54, start.y + 18, { steps: 4 });
          await page.mouse.up();
        };
        const beforeA = await position(templateA);
        const beforeB = await position(templateB);
        await dragTemplate(templateA);
        const movedA = await position(templateA);
        expect(movedA).not.toEqual(beforeA);
        await dragTemplate(templateB);
        const movedB = await position(templateB);
        expect(movedB).not.toEqual(beforeB);

        await templateA.dblclick();
        await expect(page.getByRole('region', { name: 'Design', exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'Delete selected template' }).click();
        const deleteDialog = page.getByRole('alertdialog');
        await expect(deleteDialog.getByRole('heading', { name: 'Delete this Template?' })).toBeVisible();
        await deleteDialog.getByRole('button', { name: 'Delete Template', exact: true }).click();
        await page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Done', exact: true }).click();

        await expect(templateA).toHaveCount(0);
        await expect(templateB).toBeVisible();
        await page.getByRole('button', { name: 'Undo spatial move', exact: true }).click();
        expect(await position(templateB)).toEqual(beforeB);
        await expect(templateA).toHaveCount(0);
        await page.getByRole('button', { name: 'Redo spatial move', exact: true }).click();
        expect(await position(templateB)).toEqual(movedB);
        await expect(templateA).toHaveCount(0);

        await page.getByRole('button', { name: 'Back to Desk', exact: true }).click();
        await page.reload({ waitUntil: 'domcontentloaded' });
        await openScaleSet(page, 100);
        await expect(templateA).toHaveCount(0);
        await expect(templateB).toBeVisible();
        expect(await position(templateB)).toEqual(movedB);
      });

      test('@golden @preview preserves saved field organization after a Template move and card restoration', async ({ page }) => {
        test.setTimeout(120_000);
        await seedGuestScaleWorkspace(page, 100, {
          cardLimit: 2,
          organizationPatch: { groupBy: 'field', groupField: 'cost', sort: 'field-value', sortField: 'cost' },
        });
        await page.goto('/account', { waitUntil: 'domcontentloaded' });
        await openScaleSet(page, 100);
        const stage = page.locator('[data-set-spatial-stage]');
        const template = stage.locator('[data-set-template]').first();
        const organizationTrigger = page.locator('[data-set-organization-trigger]');
        const expectFieldOrganization = async () => {
          await organizationTrigger.click();
          await expect(page.getByRole('combobox', { name: 'Group cards' })).toContainText('Group: field');
          await expect(page.getByRole('combobox', { name: 'Field used for groups' })).toContainText('Cost');
          await expect(page.getByRole('combobox', { name: 'Sort cards' })).toContainText('Sort by field');
          await expect(page.getByRole('combobox', { name: 'Field used for sorting' })).toContainText('Cost');
          await organizationTrigger.click();
        };
        const expectProjectedFallback = async () => {
          await organizationTrigger.click();
          await expect(page.getByRole('combobox', { name: 'Group cards' })).toContainText('No groups');
          await expect(page.getByRole('combobox', { name: 'Sort cards' })).toContainText('Manual order');
          await expect(page.getByRole('combobox', { name: 'Field used for groups' })).toHaveCount(0);
          await expect(page.getByRole('combobox', { name: 'Field used for sorting' })).toHaveCount(0);
          await organizationTrigger.click();
        };
        await expect(template).toBeVisible();
        await expectFieldOrganization();

        const search = page.getByRole('searchbox', { name: 'Search cards in this Set', exact: true });
        await search.fill('Scale Card 0002');
        await organizationTrigger.click();
        await page.getByRole('button', { name: 'Select shown', exact: true }).click();
        await page.keyboard.press('Escape');
        const actions = page.getByRole('toolbar', { name: 'Selection actions', exact: true });
        await actions.getByRole('button', { name: 'Remove', exact: true }).click();
        await page.getByRole('alertdialog').getByRole('button', { name: 'Remove card', exact: true }).click();
        await search.fill('');
        await expect(stage.locator('button[data-artifact-id]')).toHaveCount(1);
        await expectProjectedFallback();

        const before = await template.evaluate(node => ({ x: node.style.left, y: node.style.top }));
        const rect = (await template.boundingBox())!;
        const start = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        await page.mouse.move(start.x + 54, start.y + 18, { steps: 4 });
        await page.mouse.up();
        expect(await template.evaluate(node => ({ x: node.style.left, y: node.style.top }))).not.toEqual(before);
        await expectProjectedFallback();

        await page.getByRole('group', { name: 'Card removal recovery', exact: true })
          .getByRole('button', { name: /^Undo latest removal/ }).click();
        await expect(stage.locator('button[data-artifact-id]')).toHaveCount(2);
        await expectFieldOrganization();
      });
    }

    test('@golden @preview holds empty space to select Artifacts without moving work', async ({ page, context }) => {
      test.setTimeout(120_000);
      await seedGuestScaleWorkspace(page, 100, { cardLimit: 2 });
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      await openScaleSet(page, 100);
      const stage = page.locator('[data-set-spatial-stage]');
      const cards = stage.locator('button[data-artifact-id]');
      await expect(cards).toHaveCount(2);
      await expect(stage.locator('[data-set-template]')).toBeVisible();
      const geometry = () => stage.evaluate(node => ({
        camera: ['data-camera-x', 'data-camera-y', 'data-zoom'].map(key => node.getAttribute(key)),
        cards: Array.from(node.querySelectorAll<HTMLElement>('button[data-artifact-id]')).map(card => ({
          id: card.dataset.artifactId, left: card.style.left, top: card.style.top,
        })),
      }));
      const before = await geometry();
      const field = (await stage.boundingBox())!;
      const boxes = await cards.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()));
      const start = { x: Math.max(field.x + 8, Math.min(...boxes.map(box => box.x)) - 30), y: Math.max(field.y + 8, Math.min(...boxes.map(box => box.y)) - 30) };
      const end = { x: Math.min(field.x + field.width - 8, Math.max(...boxes.map(box => box.right)) + 8), y: Math.min(field.y + field.height - 8, Math.max(...boxes.map(box => box.bottom)) + 8) };
      expect(await page.evaluate(point => Boolean(document.elementFromPoint(point.x, point.y)?.closest('button, input')), start)).toBe(false);
      const cdp = mobile ? await context.newCDPSession(page) : null;
      const down = async () => {
        if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...start, id: 1 }] });
        else { await page.mouse.move(start.x, start.y); await page.mouse.down(); }
      };
      const move = async () => {
        if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...end, id: 1 }] });
        else await page.mouse.move(end.x, end.y, { steps: 5 });
      };
      const up = async () => {
        if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        else await page.mouse.up();
      };
      await down();
      if (cdp) await expect(stage).toHaveAttribute('data-spatial-held', 'true');
      else await page.waitForTimeout(450);
      await move();
      await expect(stage.locator('[data-artifact-marquee]')).toBeVisible();
      await up();
      await expect(stage.locator('button[data-artifact-id][aria-pressed="true"]')).toHaveCount(2);
      await expect(stage.locator('[data-artifact-marquee]')).toHaveCount(0);
      expect(await geometry()).toEqual(before);

      // Releasing a hold without drawing must not clear the existing selection.
      await down();
      await page.waitForTimeout(450);
      await up();
      await expect(stage.locator('button[data-artifact-id][aria-pressed="true"]')).toHaveCount(2);
      if (cdp) {
        await down();
        await page.waitForTimeout(450);
        await move();
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
        await expect(stage.locator('[data-artifact-marquee]')).toHaveCount(0);
        await expect(stage.locator('button[data-artifact-id][aria-pressed="true"]')).toHaveCount(2);
        expect(await geometry()).toEqual(before);
        await cdp.detach();
      } else {
        await page.getByRole('button', { name: 'Fit Work', exact: true }).focus();
        await down();
        await page.waitForTimeout(450);
        await page.mouse.move(start.x + 12, start.y + 12, { steps: 3 });
        await expect(stage.locator('[data-artifact-marquee]')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(stage).toBeVisible();
        await expect(stage.locator('[data-artifact-marquee]')).toHaveCount(0);
        await page.mouse.up();
        await expect(stage.locator('button[data-artifact-id][aria-pressed="true"]')).toHaveCount(2);
        expect(await geometry()).toEqual(before);
      }
    });

    test('@golden @preview returns Updates focus to the originating Desk and Library controls', async ({ page }) => {
      test.setTimeout(120_000);
      await seedGuestScaleWorkspace(page, 100, { cardLimit: 1 });
      if (!mobile) await page.setViewportSize({ width: 1024, height: 500 });
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible();
      const actions = page.getByRole('button', { name: 'Actions for 100 Card Scale Set', exact: true });
      const set = page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ });
      if (mobile) await actions.click();
      else {
        await set.hover();
        await page.mouse.down({ button: 'right' });
        await expect(page.getByRole('menu')).toBeVisible();
        await page.mouse.up({ button: 'right' });
        await expect(page.getByRole('menu')).toBeVisible();
        await expect(page.locator('[data-set-object][data-presentation="focused"]')).toHaveCount(0);
      }
      await page.getByRole('menuitem', { name: 'Review updates', exact: true }).click();
      const updates = page.getByRole('dialog', { name: 'Updates · 100 Card Scale Set', exact: true });
      await expect(updates).toBeVisible();
      await updates.getByRole('button', { name: 'Review decisions', exact: true }).click();
      await page.keyboard.press('Escape');
      await expect(actions).toBeFocused();

      await set.click();
      await set.press('Enter');
      const fieldTemplate = page.locator('[data-desk-artifact-stage] [data-set-template]').first();
      await expect(fieldTemplate).toBeVisible();
      const templateBox = await fieldTemplate.boundingBox();
      const artifactBox = await page.locator('[data-desk-artifact-stage] button[data-artifact-id]').first().boundingBox();
      expect(templateBox!.width).toBeGreaterThan(artifactBox!.width * 1.25);
      const railUpdates = page.getByRole('button', { name: 'Updates for 100 Card Scale Set', exact: true });
      await railUpdates.click();
      await expect(updates).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(railUpdates).toBeFocused();

      await page.goto('/account?section=library', { waitUntil: 'domcontentloaded' });
      await actions.click();
      await page.getByRole('menuitem', { name: 'Review updates', exact: true }).click();
      await expect(updates).toBeVisible();
      await updates.getByRole('button', { name: 'Review decisions', exact: true }).click();
      await page.keyboard.press('Escape');
      await expect(actions).toBeFocused();

      await page.locator('[id^="library-object-set:"]').filter({ hasText: '100 Card Scale Set' }).dblclick();
      const libraryTemplate = page.getByRole('region', { name: 'Templates in this Set', exact: true }).getByRole('button', { name: /^Design Template Scale Fixture Template,/ });
      await expect(libraryTemplate).toBeVisible();
      await libraryTemplate.click();
      await page.getByRole('button', { name: 'Close Design', exact: true }).click();
      await expect(libraryTemplate).toBeFocused();
    });

    test('@golden @preview creates, designs, generates, edits and reopens a fresh Set without seeded cards', async ({ page }, testInfo) => {
      test.setTimeout(180_000);
      page.setDefaultTimeout(15_000);
      if (!mobile) await page.setViewportSize({ width: 1180, height: 757 });
      await seedGuestScaleWorkspace(page, 100, { emptyDesk: true, exportSample: true, publicTemplate: true, unreadableFolderIndex: !mobile });
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible();
      await expect(page.locator('[data-set-object]')).toHaveCount(0);
      await page.getByRole('button', { name: 'Create your first Set', exact: true }).click();
      await page.getByRole('button', { name: 'Fresh Set', exact: true }).click();
      await page.getByRole('textbox', { name: 'Set name', exact: true }).fill('Creator loop Set');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByText('This Set is ready for its first card', { exact: true })).toBeVisible();

      await page.getByRole('button', { name: 'Design', exact: true }).click();
      const design = page.getByRole('region', { name: 'Design', exact: true });
      await expect(design.getByRole('region', { name: 'Template canvas', exact: true })).toBeVisible();
      if (mobile) await design.getByRole('button', { name: 'Open editor menu', exact: true }).click();
      await design.getByRole('button', { name: 'Card Setup', exact: true }).click();
      await design.getByRole('textbox', { name: 'Template name', exact: true }).fill('Creator loop Template');
      if (mobile) await design.getByRole('button', { name: 'Close library', exact: true }).click();
      await design.getByRole('button', { name: mobile ? 'Save a personal Template copy' : 'Save copy', exact: true }).click();
      // Saving forks the public source. The same tool must keep the saved
      // personal copy selected instead of replaying its original entry target.
      if (mobile) await expect(design.getByRole('toolbar', { name: 'Canvas controls' })).toContainText('Creator loop Template Variant');
      else await expect(design.getByRole('textbox', { name: 'Template name', exact: true })).toHaveValue('Creator loop Template Variant');
      const rail = page.locator('[data-desk-context-rail]');
      await rail.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(design).toHaveCount(0);
      const preparedTemplate = page.locator('[data-desk-artifact-stage]').getByRole('button', { name: /^Select Template Creator loop Template Variant,/ });
      await expect(preparedTemplate).toBeVisible();
      await expect(page.locator('[data-desk-artifact-stage] [data-artifact-id]')).toHaveCount(0);
      if (mobile) await preparedTemplate.tap(); else await preparedTemplate.click();
      await expect(design).toHaveCount(0);
      await page.getByRole('button', { name: 'Open in Design', exact: true }).click();
      if (mobile) await expect(design.getByRole('toolbar', { name: 'Canvas controls' })).toContainText('Creator loop Template Variant');
      else {
        await design.getByRole('button', { name: 'Card Setup', exact: true }).click();
        await expect(design.getByRole('textbox', { name: 'Template name', exact: true })).toHaveValue('Creator loop Template Variant');
      }
      await rail.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(design).toHaveCount(0);

      await expect(page.getByRole('group', { name: 'Selected Template actions', exact: true })
        .getByRole('button', { name: 'Open in Design', exact: true })).toBeFocused();

      const openTool = async (name: 'Generate' | 'Output') => {
        if (mobile) {
          await rail.getByRole('button', { name: 'More Set actions', exact: true }).click();
          await page.getByRole('menuitem', { name, exact: true }).click();
        } else await rail.getByRole('button', { name, exact: true }).click();
      };
      await openTool('Generate');
      await page.getByRole('button', { name: 'Change setup', exact: true }).click();
      await expect(page.locator('#deck-front-template')).toContainText('Creator loop Template Variant');
      await page.getByRole('button', { name: 'Continue to card data', exact: true }).click();
      const artwork = new URL('/brand/cardforge-studio/brand-mark.svg', page.url()).href;
      const data = page.getByLabel('Add your card list', { exact: true });
      await data.fill(`cardName,artwork\nFirst card,${artwork}`);
      await expect(page.getByText('CardForge is ready to make 1 card.', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Add Cards to Set', exact: true }).click();
      await expect(page.getByText(/1 card added to Creator loop Set/)).toBeVisible();
      await page.getByRole('button', { name: 'Add another batch', exact: true }).click();
      await data.fill(`cardName,artwork\nSecond card,${artwork}\nThird card,${artwork}\nFourth card,${artwork}`);
      await expect(page.getByText('CardForge is ready to make 3 cards.', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Add Cards to Set', exact: true }).click();
      await expect(page.getByText(/3 cards added to Creator loop Set/)).toBeVisible();
      await page.getByRole('button', { name: 'View cards on Desk', exact: true }).click();
      await page.getByRole('button', { name: 'Clear Artifact selection', exact: true }).click();
      await expect(page.getByRole('toolbar', { name: 'Selection actions', exact: true })).toHaveCount(0);
      await page.getByRole('button', { name: 'Clear all', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Ordered Artifact navigator · 4', exact: true })).toBeVisible();

      if (!mobile) {
        const sourceSummary = page.locator('summary').filter({ hasText: /^One work source needs attention$/ });
        const organize = page.getByRole('button', { name: 'Organize · 4 cards', exact: true });
        for (const width of [770, 390]) {
          await page.setViewportSize({ width, height: 757 });
          await expect(sourceSummary).toBeInViewport({ ratio: 1 });
          for (const expanded of [false, true]) {
            if (expanded) {
              await sourceSummary.click();
              await expect(page.getByText('The saved folder index is unreadable. Existing folder links were left unchanged.', { exact: true })).toBeVisible();
            }
            // Both source states reserve layout space, rather than covering the
            // focused Set's controls while the document itself still fits.
            const noticeBottom = await sourceSummary.evaluate((summary) => summary.closest('details')!.getBoundingClientRect().bottom);
            const control = await organize.boundingBox();
            expect(control!.y).toBeGreaterThanOrEqual(noticeBottom);
            await expect.poll(() => organize.evaluate((button) => {
              const rect = button.getBoundingClientRect();
              const target = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
              return target === button || button.contains(target);
            })).toBe(true);
            await testInfo.attach(`source-recovery-${width}-${expanded ? 'expanded' : 'collapsed'}`, {
              body: await page.screenshot(), contentType: 'image/png',
            });
          }
          await organize.click();
          await expect(page.getByRole('combobox', { name: 'Arrange cards', exact: true })).toBeVisible();
          await page.keyboard.press('Escape');
          await sourceSummary.click();
        }
        await page.setViewportSize({ width: 1180, height: 757 });
      }
      await page.getByRole('button', { name: 'Organize · 4 cards', exact: true }).click();
      await page.getByRole('combobox', { name: 'Arrange cards', exact: true }).click();
      await page.getByRole('option', { name: 'Arrange as grid', exact: true }).click();
      await page.getByRole('button', { name: 'Organize · 4 cards', exact: true }).click();
      await page.getByRole('button', { name: 'Fit Work', exact: true }).click();
      // The complete interactive tile, including title/subtitle, belongs inside
      // Fit Work. Camera controls must not cover any of that authored work.
      await expect.poll(() => page.locator('[data-desk-artifact-stage]').evaluate((stage) => {
        const bounds = stage.getBoundingClientRect();
        const controls = stage.parentElement!.querySelector('[data-set-view-controls]')!.getBoundingClientRect();
        return Array.from(stage.querySelectorAll<HTMLButtonElement>('button[data-artifact-id]')).flatMap((button) => {
          const rect = button.getBoundingClientRect();
          const tile = button.parentElement!.getBoundingClientRect();
          const inside = rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1
            && rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1;
          const modeled = rect.right <= tile.right + 1 && rect.bottom <= tile.bottom + 1;
          const obscured = Math.min(rect.right, controls.right) > Math.max(rect.left, controls.left)
            && Math.min(rect.bottom, controls.bottom) > Math.max(rect.top, controls.top);
          return inside && modeled && !obscured ? [] : [button.getAttribute('aria-label')];
        });
      })).toEqual([]);

      const first = page.getByRole('button', { name: 'First card. Creator loop Template Variant', exact: true });
      await first.focus();
      await first.press('Enter');
      await rail.getByRole('button', { name: 'Edit', exact: true }).click();
      const editor = page.locator('[data-artifact-edit-workspace]');
      await editor.getByRole('button', { name: 'All fields', exact: true }).click();
      await editor.getByRole('textbox', { name: /Card title|Card name/i }).first().fill('First card revised');
      await editor.getByRole('button', { name: 'Save & Done', exact: true }).click();
      await expect(editor).toHaveCount(0);
      await page.getByRole('button', { name: 'Back to Set', exact: true }).click();
      await openTool('Output');
      const output = page.getByRole('region', { name: 'Output Creator loop Set', exact: true });
      await expect(output).toBeVisible();
      await choosePngLayout(page, 'Individual images'); await expect(output.getByRole('button', { name: /^Download PNG set/ })).toBeVisible();
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(output).toBeVisible();
      await rail.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(output).toHaveCount(0);
      await expect(page).not.toHaveURL(/[?&]tool=output/);
      await expect(page.getByRole('button', { name: 'First card revised. Creator loop Template Variant', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Ordered Artifact navigator · 4', exact: true })).toBeVisible();

      await openTool('Generate');
      await data.fill(`cardName,artwork\nUncommitted card,${artwork}`);
      await rail.getByRole('button', { name: 'Review & close', exact: true }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Close Generate', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Ordered Artifact navigator · 4', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Uncommitted card. Creator loop Template Variant', exact: true })).toHaveCount(0);
    });

    test('@preview protects an edited card and opens Output without mounting another editor', async ({ page }) => {
      test.setTimeout(120_000);
      await seedGuestScaleWorkspace(page, 100);
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible();
      const search = page.locator('[data-environment-search]');
      const overviewSearch = await search.boundingBox();
      await openScaleSet(page, 100);
      const setSearch = await search.boundingBox();
      expect(overviewSearch).not.toBeNull();
      expect(setSearch).not.toBeNull();
      expect(Math.abs(overviewSearch!.x - setSearch!.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(overviewSearch!.width - setSearch!.width)).toBeLessThanOrEqual(1);
      const firstCard = page.getByRole('button', { name: 'Scale Card 0001. Scale Fixture Template', exact: true });
      await firstCard.click();
      await expect(firstCard).toHaveAttribute('aria-pressed', 'true');
      await firstCard.press('Enter');
      const focusedCard = page.locator('[data-focused-artifact-workspace] button[data-focused="true"][data-artifact-id="scale-card-1"]');
      await expect(focusedCard).toHaveAccessibleDescription(/Press Enter or Space to edit this card/);
      await focusedCard.press('Enter');
      const editor = page.locator('[data-artifact-edit-workspace]');
      await expect(editor.getByText('Editing card', { exact: true })).toBeVisible();
      const openFields = async () => {
        await editor.getByRole('button', { name: 'All fields', exact: true }).click();
      };
      await openFields();
      const artwork = editor.getByRole('textbox', { name: /Artwork \(Image URL or Upload\)/ });
      const original = await artwork.inputValue();
      await artwork.fill('https://example.com/draft.png');
      if (!mobile) {
        await page.getByRole('link', { name: 'Open the CardForge public site', exact: true }).first().click();
        await expect(page.getByRole('alertdialog')).toContainText('Discard unsaved card changes?');
        await page.getByRole('alertdialog').getByRole('button', { name: 'Keep editing', exact: true }).click();
        await expect(artwork).toHaveValue('https://example.com/draft.png');
      }
      await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(page.getByRole('alertdialog')).toContainText('Discard unsaved card changes?');
      await expect(page.getByRole('alertdialog')).toContainText('Scale Card 0001');
      await page.getByRole('alertdialog').getByRole('button', { name: 'Keep editing', exact: true }).click();
      await expect(artwork).toHaveValue('https://example.com/draft.png');
      await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
      await page.keyboard.press('Escape');
      await expect(artwork).toHaveValue('https://example.com/draft.png');
      await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Discard changes', exact: true }).click();
      await focusedCard.press('Space');
      await openFields();
      await expect(artwork).toHaveValue(original);
      await editor.getByRole('button', { name: 'Done', exact: true }).click();
      await page.getByRole('button', { name: 'Back to Set', exact: true }).click();
      if (mobile) {
        await page.getByRole('button', { name: 'More Set actions', exact: true }).click();
        await expect(page.getByRole('menuitem', { name: 'Save & move', exact: true })).toBeVisible();
        await page.keyboard.press('Escape');
      } else await expect(page.getByRole('button', { name: 'Save & move', exact: true })).toBeVisible();
      if (mobile) {
        await page.getByRole('button', { name: 'More Set actions', exact: true }).click();
        await page.getByRole('menuitem', { name: 'Output', exact: true }).click();
      } else await page.getByRole('button', { name: 'Output', exact: true }).click();
      await expect(page.getByRole('region', { name: 'Output 100 Card Scale Set', exact: true })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Template canvas', exact: true })).toHaveCount(0);
      await expect(artwork).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Remove all cards', exact: true })).toHaveCount(0);
    });

    test('@preview discarded edit ignores an image upload that finishes in a later session', async ({ page }) => {
      test.setTimeout(120_000);
      await seedGuestScaleWorkspace(page, 100);
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      await openScaleSet(page, 100);
      await page.getByRole('button', { name: 'Scale Card 0001. Scale Fixture Template', exact: true }).press('Enter');
      await page.getByRole('button', { name: 'Edit', exact: true }).click();
      const editor = page.locator('[data-artifact-edit-workspace]');
      const openFields = async () => {
        await editor.getByRole('button', { name: 'All fields', exact: true }).click();
      };
      await openFields();
      const artwork = editor.getByRole('textbox', { name: /Artwork \(Image URL or Upload\)/ });
      const original = await artwork.inputValue();
      await page.evaluate(() => {
        const native = window.createImageBitmap.bind(window);
        const gate = new Promise<void>((resolve) => { (window as unknown as { releaseUpload: () => void }).releaseUpload = resolve; });
        const read = FileReader.prototype.readAsDataURL;
        FileReader.prototype.readAsDataURL = function (blob) {
          this.addEventListener('loadend', () => { (window as unknown as { uploadReadFinished: boolean }).uploadReadFinished = true; }, { once: true });
          return read.call(this, blob);
        };
        window.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
          (window as unknown as { uploadStarted: boolean }).uploadStarted = true;
          await gate;
          return native(...args);
        }) as typeof createImageBitmap;
      });
      await editor.locator('input[type="file"]').first().setInputFiles({
        name: 'one.png', mimeType: 'image/png',
        buffer: await sharp({ create: { width: 2, height: 2, channels: 4, background: '#f80' } }).png().toBuffer(),
      });
      await expect.poll(() => page.evaluate(() => (window as unknown as { uploadStarted?: boolean }).uploadStarted)).toBe(true);
      await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
      await page.getByRole('button', { name: 'Edit', exact: true }).click();
      await openFields();
      await page.evaluate(() => (window as unknown as { releaseUpload: () => void }).releaseUpload());
      await expect.poll(() => page.evaluate(() => (window as unknown as { uploadReadFinished?: boolean }).uploadReadFinished)).toBe(true);
      await expect(artwork).toHaveValue(original);
    });

    test('@golden opens the Set template and back instead of stale tool selections', async ({ page }) => {
      test.setTimeout(120_000);
      await seedGuestScaleWorkspace(page, 100, { staleToolTemplate: true });
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      await openScaleSet(page, 100);
      await page.getByRole('button', { name: 'Design', exact: true }).click();
      const design = page.getByRole('region', { name: 'Design', exact: true });
      await expect(design).toBeVisible();
      const actionsTrigger = page.getByRole('button', { name: 'Quick actions', exact: true });
      await actionsTrigger.click();
      const activeActions = page.getByRole('dialog', { name: 'Quick actions menu' });
      await expect(activeActions).toContainText('Design actions');
      await expect(activeActions.getByRole('button', { name: 'Grid', exact: true })).toBeVisible();
      await expect(activeActions.getByRole('region', { name: 'Touch quick actions' })).toHaveCount(0);
      await actionsTrigger.click();
      const spatialPlane = page.locator('[data-desk-plane]');
      await expect(spatialPlane).toBeVisible();
      await expect(spatialPlane).not.toHaveAttribute('data-scene-hidden', 'true');
      await expect(page.locator('[data-desk-tool-surface][data-scene-visible="true"]')).toBeVisible();
      if (mobile) await expect(design.getByRole('toolbar', { name: 'Canvas controls' })).toContainText('Scale Fixture Template');
      else {
        await page.getByRole('button', { name: 'Card Setup', exact: true }).click();
        await expect(page.getByLabel('Template name', { exact: true })).toHaveValue('Scale Fixture Template');
      }
      const rail = page.locator('[data-desk-context-rail][data-depth="tool"]');
      await rail.getByRole('button', { name: 'Done', exact: true }).click();

      if (mobile) {
        await page.getByRole('button', { name: 'More Set actions', exact: true }).click();
        await page.getByRole('menuitem', { name: 'Generate', exact: true }).click();
      } else await page.getByRole('button', { name: 'Generate', exact: true }).click();
      await page.getByRole('button', { name: 'Change setup', exact: true }).click();
      await expect(page.locator('#deck-front-template')).toContainText('Scale Fixture Template');
      await expect(page.locator('#deck-backing-template')).toContainText('Scale Fixture Back');
      await expect(page.getByRole('button', { name: 'Close Generate', exact: true, includeHidden: true })).toHaveCount(0);
      await rail.getByRole('button', { name: 'Done', exact: true }).focus();
      await expect(rail.getByRole('button', { name: 'Done', exact: true })).toBeFocused();

      await page.getByRole('button', { name: 'Edit selected back', exact: true }).click();
      await expect(design).toBeVisible();
      if (mobile) await expect(design.getByRole('toolbar', { name: 'Canvas controls' })).toContainText('Scale Fixture Back');
      else {
        await page.getByRole('button', { name: 'Card Setup', exact: true }).click();
        await expect(page.getByLabel('Template name', { exact: true })).toHaveValue('Scale Fixture Back');
      }
    });

    test('@golden keeps Artifact-scoped Design provisional until Save', async ({ page }, testInfo) => {
      test.setTimeout(120_000);
      await seedGuestScaleWorkspace(page, 100, { staleToolTemplate: true });
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      await openScaleSet(page, 100);
      const stage = page.locator('[data-set-spatial-stage]');
      await page.getByRole('button', { name: 'Fit Work', exact: true }).click();
      const frontTemplate = stage.getByRole('button', { name: 'Select Template Scale Fixture Template, used by 100 Artifacts', exact: true });
      const backTemplate = stage.getByRole('button', { name: 'Select back Template Scale Fixture Back, used by 100 Artifacts', exact: true });
      const frontTemplateId = await frontTemplate.getAttribute('data-set-template');
      const backTemplateId = await backTemplate.getAttribute('data-set-template');
      expect(frontTemplateId).toBeTruthy();
      expect(backTemplateId).toBeTruthy();
      await expect(frontTemplate).toHaveCSS('border-top-style', 'solid');
      const frontAccent = await frontTemplate.evaluate((node) => getComputedStyle(node).borderTopColor);
      const backAccent = await backTemplate.evaluate((node) => getComputedStyle(node).borderTopColor);
      const visual = page.locator('[data-scene-slot="scale-card-1"][data-scene-slot-depth="board"][data-scene-inline-board="true"]');
      await expect(visual.locator('[data-artifact-template-border]')).toHaveCSS('border-top-style', 'dashed');
      await expect(visual.locator('[data-artifact-template-border]')).toHaveCSS('border-top-color', frontAccent);
      await expect(page.locator('[data-scene-depth="board"][data-scene-moving="true"]')).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath('set-template-identity.png') });
      await backTemplate.click();
      await page.getByRole('button', { name: 'Open in Design', exact: true }).click();
      const templateStudio = page.getByRole('region', { name: 'Design', exact: true });
      if (mobile) await expect(templateStudio.getByRole('toolbar', { name: 'Canvas controls' })).toContainText('Scale Fixture Back');
      else {
        await templateStudio.getByRole('button', { name: 'Card Setup', exact: true }).click();
        await expect(page.getByLabel('Template name', { exact: true })).toHaveValue('Scale Fixture Back');
      }
      await page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Done', exact: true }).click();

      const firstCard = page.locator('button[data-artifact-id="scale-card-1"]');
      if (mobile) {
        // Low-zoom touch acquisition is covered by spatial-gestures. This golden owns
        // Artifact-scoped tool context, so use the deterministic keyboard selection path.
        await firstCard.focus();
        await firstCard.press(' ');
      } else await firstCard.click();
      await expect(firstCard).toHaveAttribute('aria-pressed', 'true');
      await firstCard.focus();
      await firstCard.press('Enter');
      const rail = page.locator('[data-desk-context-rail]');
      await rail.getByRole('button', { name: 'Edit', exact: true }).click();
      const editor = page.locator('[data-artifact-edit-workspace]');
      const openAllFields = async () => {
        await editor.getByRole('button', { name: 'All fields', exact: true }).click();
      };
      await openAllFields();
      const artwork = editor.getByRole('textbox', { name: /Artwork/ }).first();
      await artwork.fill('/brand/cardforge-studio/brand-mark.svg');
      await editor.getByRole('button', { name: 'Save & Design Template', exact: true }).first().click();
      const design = page.getByRole('region', { name: 'Design', exact: true });
      await expect(design).toBeVisible();
      const expectTemplate = async (name: string) => {
        if (mobile) await expect(design.getByRole('toolbar', { name: 'Canvas controls' })).toContainText(name);
        else {
          await design.getByRole('button', { name: 'Card Setup', exact: true }).click();
          await expect(page.getByLabel('Template name', { exact: true })).toHaveValue(name);
        }
      };
      await expectTemplate('Scale Fixture Template');
      await rail.getByRole('button', { name: 'Done', exact: true }).click();
      await rail.getByRole('button', { name: 'Edit', exact: true }).click();
      await openAllFields();
      await expect(artwork).toHaveValue('/brand/cardforge-studio/brand-mark.svg');
      await editor.getByRole('button', { name: 'Cancel', exact: true }).click();

      const focusedWorkspace = page.locator('[data-focused-artifact-workspace]');
      const focusedVisual = focusedWorkspace.locator('[data-scene-slot="scale-card-1"][data-scene-slot-depth="focus"][data-scene-inline-settled="focus"]');
      await focusedWorkspace.getByRole('button', { name: /^Show back of/ }).click();
      await expect(focusedVisual.locator('[data-artifact-template-border]')).toHaveCSS('border-top-color', backAccent);
      if (mobile) {
        await rail.getByRole('button', { name: 'More Artifact actions', exact: true }).click();
        await page.getByRole('menuitem', { name: 'Design Template', exact: true }).click();
      } else await rail.getByRole('button', { name: 'Design', exact: true }).click();
      await expectTemplate('Scale Fixture Back');
      await rail.getByRole('button', { name: 'Done', exact: true }).click();

      await page.getByRole('button', { name: 'Back to Set', exact: true }).click();
      if (mobile) {
        await page.getByRole('button', { name: 'Clear Artifact selection', exact: true }).click();
      }
      await expect(page.getByRole('button', { name: /^Templates ·/ })).toHaveCount(0);
      const restoredTemplates = stage.locator('[data-set-template]');
      await expect(restoredTemplates).toHaveCount(2);
      const restoredTemplateIds = await restoredTemplates.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-set-template')));
      expect(restoredTemplateIds).toEqual(expect.arrayContaining([frontTemplateId, backTemplateId]));
      await expect(stage.getByRole('button', { name: 'Select back Template Scale Fixture Back, used by 100 Artifacts', exact: true })).toBeVisible();
      await expect(restoredTemplates.filter({ hasText: /Copy of Scale Fixture Back|Variant/ })).toHaveCount(0);

      const secondCard = page.locator('button[data-artifact-id="scale-card-2"]');
      await secondCard.click();
      await expect(secondCard).toHaveAttribute('aria-pressed', 'true');
      await secondCard.press('Enter');
      await rail.getByRole('button', { name: 'Edit', exact: true }).click();
      await expect(editor).toBeVisible();
      await expect(editor).not.toContainText('Copy of');
    });
  });
}

for (const unavailableSource of [false, true]) {
  test(`@golden recovers an absent deep-linked Set without opening another Set's tool${unavailableSource ? ' while retaining source failure' : ''}`, async ({ page }) => {
    await seedGuestScaleWorkspace(page, 100, { unreadableFolderIndex: unavailableSource });
    await page.goto('/account?focus=set%3Amissing-set&tool=generate', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible();
    await expect(page.locator('[data-set-object]')).toHaveCount(1);
    await expect(page.locator('#deck-front-template')).toHaveCount(0);
    await expect(page).toHaveURL(/\/account$/u);
    await expect(page.getByText(unavailableSource ? 'Requested work could not be opened' : 'Work not found in this workspace', { exact: true })).toBeVisible();
    if (unavailableSource) {
      await page.locator('summary').filter({ hasText: /^One work source needs attention$/u }).click();
      await expect(page.getByText('The saved folder index is unreadable. Existing folder links were left unchanged.', { exact: true })).toBeVisible();
    }
    await openScaleSet(page, 100);
    await expect(page.getByRole('button', { name: 'Ordered Artifact navigator · 100', exact: true })).toBeVisible();
  });
}


async function chooseOutputFile(page: import('@playwright/test').Page, name: 'PNG' | 'PDF' | 'JPEG') {
  const control = page.getByRole('combobox', { name: 'File type', exact: true });
  if ((await control.textContent())?.trim() !== name) {
    await control.click();
    await page.getByRole('option', { name, exact: true }).click();
  }
}
async function choosePngLayout(page: import('@playwright/test').Page, name: 'Individual images' | 'Print images with bleed' | 'Spritesheets' | 'Tabletop Simulator') {
  await chooseOutputFile(page, 'PNG');
  const control = page.getByRole('combobox', { name: 'Layout', exact: true });
  if ((await control.textContent())?.trim() !== name) {
    await control.click();
    await page.getByRole('option', { name, exact: true }).click();
  }
}

test('@golden waits for catalog Templates before opening a deep-linked Generate tool', async ({ page }) => {
  test.setTimeout(120_000);
  await seedGuestScaleWorkspace(page, 100, { staleToolTemplate: true, catalogToolTemplates: true });
  const front = createProjectScaleFixture(100).userTemplates[0]!;
  const back = { ...front, id: 'scale-back', name: 'Scale Fixture Back', templateUsage: 'back-preset' };
  let releaseCatalog!: () => void;
  let catalogRequested!: () => void;
  const catalogReady = new Promise<void>((resolve) => { releaseCatalog = resolve; });
  const requestStarted = new Promise<void>((resolve) => { catalogRequested = resolve; });
  await page.route('**/api/catalog/studio-bootstrap', async (route) => {
    catalogRequested();
    await catalogReady;
    await route.fulfill({ json: {
      templates: { defaults: [front, back], userTemplates: [] },
      styles: { styles: [] },
      studioDefaults: { defaultTemplateId: front.id },
    } });
  });
  await page.goto('/account?focus=set%3Ascale-set-100&tool=generate', { waitUntil: 'domcontentloaded' });
  await requestStarted;
  const setup = page.getByRole('button', { name: /Card setup/ });
  await expect(setup).toHaveCount(0);
  releaseCatalog();
  await expect(setup).toBeVisible({ timeout: 30_000 });
  await setup.click();
  await expect(page.locator('#deck-front-template')).toContainText('Scale Fixture Template');
  await expect(page.locator('#deck-backing-template')).toContainText('Scale Fixture Back');
});

for (const mobile of [false, true]) {
  test.describe(`Selection scope hardening on ${mobile ? 'mobile' : 'desktop'}`, () => {
    test.use(mobile ? { viewport: devices['Pixel 7'].viewport, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });

    test('@golden exposes selection-scoped Edit without making Organize the action gateway', async ({ page }) => {
      test.setTimeout(120_000);
      await seedGuestScaleWorkspace(page, 100, { cardLimit: 3 });
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      await openScaleSet(page, 100);

      const quickActionsTrigger = page.getByRole('button', { name: 'Quick actions', exact: true });
      await quickActionsTrigger.click();
      const quickActions = page.getByRole('dialog', { name: 'Quick actions menu' });
      await expect(quickActions.getByRole('region', { name: 'Touch quick actions' })).toBeVisible();
      await expect(quickActions.getByRole('region', { name: 'Desktop quick actions' })).toBeVisible();
      await quickActionsTrigger.click();
      await expect(quickActions).toBeHidden();

      if (mobile) {
        await page.getByRole('button', { name: /^Organize ·/ }).click();
        await page.getByRole('button', { name: 'Select shown', exact: true }).click();
        await page.keyboard.press('Escape');
      } else {
        await page.locator('button[data-artifact-id="scale-card-1"]').click();
        await page.locator('button[data-artifact-id="scale-card-2"]').click({ modifiers: ['Control'] });
      }

      const selectionActions = page.getByRole('toolbar', { name: 'Selection actions', exact: true });
      await expect(selectionActions).toBeVisible();
      await expect(selectionActions.getByRole('button', { name: 'Edit selected', exact: true })).toBeVisible();
      await expect(page.getByRole('dialog', { name: /Organize/i })).toHaveCount(0);
    });
  });
}

test('@golden refuses mixed-Template direct edits instead of guessing field compatibility', async ({ page }) => {
  test.setTimeout(120_000);
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2, mixedTemplates: true });
  await page.goto('/account', { waitUntil: 'domcontentloaded' });
  await openScaleSet(page, 100);
  await page.locator('button[data-artifact-id="scale-card-1"]').click();
  await page.locator('button[data-artifact-id="scale-card-2"]').click({ modifiers: ['Control'] });

  const selectionActions = page.getByRole('toolbar', { name: 'Selection actions', exact: true });
  await selectionActions.getByRole('button', { name: 'Edit selected', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Edit 2 selected Artifacts', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Edit one design group at a time', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Update from data', exact: true })).toHaveCount(0);
});

test('@golden surfaces derived Needs Work and clears it after repairing required values', async ({ page }) => {
  test.setTimeout(120_000);
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2, needsWorkFixture: true });
  await page.goto('/account', { waitUntil: 'domcontentloaded' });
  await openScaleSet(page, 100);

  const needsWork = page.getByRole('button', { name: 'Needs work · 2', exact: true });
  await expect(needsWork).toBeVisible();
  await needsWork.click();
  const selectionActions = page.getByRole('toolbar', { name: 'Selection actions', exact: true });
  await expect(selectionActions).toContainText('2 Artifacts selected');
  await selectionActions.getByRole('button', { name: 'Edit selected', exact: true }).click();

  const editor = page.getByRole('region', { name: 'Edit 2 selected Artifacts', exact: true });
  await expect(editor).toBeVisible();
  await editor.getByLabel('Required Fixture', { exact: true }).fill('Ready');
  await editor.getByRole('button', { name: 'Apply to 2', exact: true }).click();
  await page.locator('[data-desk-context-rail][data-depth="tool"]').getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Needs work ·/ })).toHaveCount(0);
});

test('@golden Generate validates later rows, accepts an ignored column, and retains revision Undo', async ({ page }) => {
  test.setTimeout(120_000);
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2, needsWorkFixture: true });
  await page.goto('/account', { waitUntil: 'domcontentloaded' });
  await openScaleSet(page, 100);
  await page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Generate', exact: true }).click();
  const input = page.getByLabel('Add your card list', { exact: true });
  const add = page.getByRole('button', { name: 'Add Cards to Set', exact: true });
  const rows = Array.from({ length: 26 }, (_, index) => `${index === 25 ? '' : 'A'},note`);
  await input.fill(['requiredFixture,Production Notes', ...rows].join('\n'));
  await page.getByRole('button', { name: 'Review data', exact: true }).click();
  const review = page.getByRole('dialog', { name: 'We found something to fix' });
  await expect(review).toContainText('Row 27: Missing value for requiredFixture');
  await review.getByRole('combobox', { name: 'Match column Production Notes to a card field' }).click();
  await page.getByRole('option', { name: 'Ignore', exact: true }).click();
  await review.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(add).toBeDisabled();
  await input.fill('requiredFixture,Production Notes\nA,note');
  await page.getByRole('button', { name: 'Review data', exact: true }).click();
  await review.getByRole('combobox', { name: 'Match column Production Notes to a card field' }).click();
  await page.getByRole('option', { name: 'Ignore', exact: true }).click();
  await review.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(add).toBeEnabled();
  await add.click();
  await expect(page.getByText('1 card added to 100 Card Scale Set', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add another batch', exact: true }).click();
  await page.getByRole('button', { name: 'Revise existing', exact: true }).click();
  await input.fill('CardForge ID,requiredFixture\nscale-card-1,Revised');
  await page.getByRole('button', { name: 'Review data', exact: true }).click();
  await review.getByRole('combobox', { name: 'Match column CardForge ID to a card field' }).click();
  await page.getByRole('option', { name: 'Ignore', exact: true }).click();
  await review.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Preview Revision', exact: true }).click();
  await expect(page.getByText(/1 matched · 0 unmatched · 0 ambiguous · final count 3/)).toBeVisible();
  const preserved = page.getByText('Fields preserved', { exact: true }).locator('..');
  await expect(preserved).toContainText('artwork');
  await expect(preserved).toContainText('cardName');
  await page.getByRole('button', { name: 'Commit revision', exact: true }).click();
  await expect(page.getByText('1 card revised without changing the Set count.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Undo revision', exact: true }).click();
  await expect(page.getByText('1 revision undone', { exact: true })).toBeVisible();
});

test('@golden shared Actions follows Desk, Library, Design and Profile', async ({ page }) => {
  test.setTimeout(120_000);
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2 });
  await page.goto('/account', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible({ timeout: 45_000 });
  await openScaleSet(page, 100);
  const trigger = page.getByRole('button', { name: 'Quick actions', exact: true });
  const menu = page.getByRole('dialog', { name: 'Quick actions menu' });
  await trigger.click();
  await expect(menu.getByRole('region', { name: 'Touch quick actions' })).toBeVisible();
  await trigger.click();
  await page.getByRole('button', { name: 'Design', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Design', exact: true })).toBeVisible();
  await trigger.click();
  await expect(menu).toContainText('Design actions');
  await expect(menu.getByRole('region', { name: 'Touch quick actions' })).toHaveCount(0);
  const grid = menu.getByRole('button', { name: 'Grid', exact: true });
  const gridBefore = await grid.getAttribute('aria-pressed');
  await grid.click();
  await trigger.click();
  await expect(menu.getByRole('button', { name: 'Grid', exact: true })).toHaveAttribute('aria-pressed', gridBefore === 'true' ? 'false' : 'true');
  await trigger.click();
  await page.getByRole('button', { name: 'Card Setup', exact: true }).click();
  const name = page.getByLabel('Template name', { exact: true });
  await name.fill('Typing');
  await name.press('g');
  await page.evaluate(() => { (window as unknown as { checkedKeys: boolean[] }).checkedKeys = []; window.addEventListener('keydown', (event) => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') (window as unknown as { checkedKeys: boolean[] }).checkedKeys.push(event.defaultPrevented); }); });
  await name.press('Control+z');
  expect(await page.evaluate(() => (window as unknown as { checkedKeys: boolean[] }).checkedKeys)).toEqual([false]);
  await page.getByLabel('Template canvas', { exact: true }).focus();
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command Palette' });
  await expect(palette).toBeVisible();
  await palette.evaluate((element) => { element.tabIndex = -1; element.focus(); });
  await page.keyboard.press('g');
  await page.keyboard.press('Escape');
  await expect(palette).toHaveCount(0);
  await trigger.click();
  await expect(menu.getByRole('button', { name: 'Grid', exact: true })).toHaveAttribute('aria-pressed', gridBefore === 'true' ? 'false' : 'true');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await trigger.click();
  await page.getByRole('button', { name: 'Review & close', exact: true }).click();
  const discard = page.getByRole('alertdialog');
  await expect(discard).toContainText('unsaved changes');
  await discard.getByRole('button', { name: 'Close Design', exact: true }).click();
  await page.goto('/account?section=library&scope=personal', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Actions for 100 Card Scale Set', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Details', exact: true }).click();
  await trigger.click();
  await expect(menu).toContainText('Library actions');
  await menu.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('searchbox', { name: /Search personal/i })).toBeFocused();
  await page.getByRole('button', { name: 'Open Set in Library', exact: true }).click();
  await page.getByRole('button', { name: /Design Template Scale Fixture Template/ }).click();
  await trigger.click();
  await expect(menu).toContainText('Design actions');
  await expect(menu.getByRole('button', { name: 'Grid', exact: true })).toBeVisible();
  await expect(menu.getByRole('region', { name: 'Touch quick actions' })).toHaveCount(0);
  await page.goto('/account?section=profile', { waitUntil: 'networkidle' });
  await trigger.click();
  await expect(menu).toContainText('Profile actions');
  await expect(menu.getByRole('region', { name: 'Touch quick actions' })).toHaveCount(0);
});

test('@golden Desk and Library save and reset their own search views', async ({ page }) => {
  test.setTimeout(120_000);
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2 });
  await page.goto('/account');
  await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible({ timeout: 45_000 });
  const deskSearch = page.getByRole('searchbox', { name: 'Search Desk work' });
  await deskSearch.fill('100 Card Scale Set');
  const deskUpdates = page.getByRole('button', { name: 'Filter by Update review' });
  await deskUpdates.click();
  await page.getByRole('button', { name: 'Save view', exact: true }).click();
  await page.locator('input[aria-label="Name this Desk view"]:visible').fill('My Desk search');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('input[aria-label="Name this Desk view"]:visible')).toHaveCount(0);
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(deskSearch).toHaveValue('');
  await expect(deskUpdates).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Apply a saved Desk view' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'My Desk search' }).click();
  await expect(deskSearch).toHaveValue('100 Card Scale Set');
  await expect(deskUpdates).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Save view', exact: true }).click();
  await page.locator('input[aria-label="Name this Desk view"]:visible').fill('Desk filters only');
  await page.locator('label:visible').filter({ hasText: 'Include search' }).locator('input').uncheck();
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    (window as typeof window & { restoreViewPut?: () => void }).restoreViewPut = () => { IDBObjectStore.prototype.put = original; };
    IDBObjectStore.prototype.put = function (value, key) {
      if (typeof key === 'string' && key.startsWith('project-preferences:desk-view-preferences:')) throw new DOMException('Simulated write failure', 'QuotaExceededError');
      return original.call(this, value, key);
    };
  });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Could not save this view' })).toBeVisible();
  await expect(page.locator('input[aria-label="Name this Desk view"]:visible')).toHaveValue('Desk filters only');
  await page.evaluate(() => (window as typeof window & { restoreViewPut?: () => void }).restoreViewPut?.());
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('input[aria-label="Name this Desk view"]:visible')).toHaveCount(0);
  await deskSearch.fill('Other search');
  await page.getByRole('button', { name: 'Apply a saved Desk view' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Desk filters only' }).click();
  await expect(deskSearch).toHaveValue('Other search');
  await page.goto('/account?section=library&scope=personal', { waitUntil: 'networkidle' });
  const librarySearch = page.getByRole('searchbox', { name: 'Search personal' });
  await librarySearch.fill('100 Card Scale Set');
  const libraryUpdates = page.getByRole('button', { name: 'Filter by Update review' });
  await libraryUpdates.click();
  await page.getByRole('button', { name: 'Save view', exact: true }).click();
  await page.getByLabel('Name this Library view').fill('My Library search');
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    (window as typeof window & { restoreViewPut?: () => void }).restoreViewPut = () => { IDBObjectStore.prototype.put = original; };
    IDBObjectStore.prototype.put = function (value, key) {
      if (typeof key === 'string' && key.startsWith('project-preferences:library-views:')) throw new DOMException('Simulated write failure', 'QuotaExceededError');
      return original.call(this, value, key);
    };
  });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Could not save this view' })).toBeVisible();
  await expect(page.getByLabel('Name this Library view')).toHaveValue('My Library search');
  await page.evaluate(() => (window as typeof window & { restoreViewPut?: () => void }).restoreViewPut?.());
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByLabel('Name this Library view')).toHaveCount(0);
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(librarySearch).toHaveValue('');
  await expect(libraryUpdates).toHaveAttribute('aria-pressed', 'false');
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Apply a saved Library view' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'My Library search' }).click();
  await expect(librarySearch).toHaveValue('100 Card Scale Set');
  await expect(libraryUpdates).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Save view', exact: true }).click();
  await page.getByLabel('Name this Library view').fill('Library filters only');
  await page.getByLabel('Include search').uncheck();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByLabel('Name this Library view')).toHaveCount(0);
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await librarySearch.fill('Another search');
  await page.getByRole('button', { name: 'Apply a saved Library view' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Library filters only' }).click();
  await expect(librarySearch).toHaveValue('Another search');
  await expect(libraryUpdates).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/account', { waitUntil: 'networkidle' });
  await expect(deskSearch).toHaveValue('Other search');
  await page.getByRole('button', { name: 'Apply a saved Desk view' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'My Desk search' }).click();
  await expect(deskSearch).toHaveValue('100 Card Scale Set');
  await page.goto('/account?section=library&scope=personal', { waitUntil: 'networkidle' });
  await expect(librarySearch).toHaveValue('Another search');
  await expect(libraryUpdates).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Save view', exact: true }).click();
  await page.getByLabel('Name this Library view').fill('My Library search');
  await page.getByRole('button', { name: /^Pipeline\s/ }).click();
  await expect(page.getByLabel('Name this Library view')).toHaveCount(0);
  await page.getByRole('button', { name: /^Personal\s/ }).click();
  await page.getByRole('button', { name: 'Apply a saved Library view' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'My Library search' }).click();
  await expect(librarySearch).toHaveValue('100 Card Scale Set');
});

test('@golden Desk search remains usable when view preferences cannot be read', async ({ page }) => {
  await seedGuestScaleWorkspace(page, 100, { cardLimit: 2 });
  await page.addInitScript(() => {
    const original = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      if (typeof key === 'string' && key.startsWith('project-preferences:desk-view-preferences:')) throw new DOMException('Simulated read failure', 'UnknownError');
      return original.call(this, key);
    };
  });
  await page.goto('/account');
  const search = page.getByRole('searchbox', { name: 'Search Desk work' });
  await search.fill('100 Card Scale Set');
  await expect(search).toHaveValue('100 Card Scale Set');
  await expect(page.getByRole('button', { name: /^Select 100 Card Scale Set/ })).toBeVisible();
});
