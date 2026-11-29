import { expect, test } from '@playwright/test';

for (const width of [1280, 390]) {
  test(`Profile and plans present saving and plan choices at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/account?section=profile', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('profile-snapshot')).toContainText('In this browser, or in a location you choose');
    const saving = page.getByText('Google Drive autosave settings', { exact: true });
    await saving.click();
    await expect(page.getByLabel('Save after edits stop for')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open Locations' })).toHaveAttribute('href', '/account?section=library&tool=locations');

    await page.goto('/plans', { waitUntil: 'domcontentloaded' });
    const free = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Free', exact: true }) });
    await expect(free).toContainText('Free PNG, PDF, ZIP, and Tabletop Simulator downloads include the CardForge watermark');
    const more = free.getByText('More about Free', { exact: true });
    await more.click();
    await expect(free.getByText('30 current beta ChatGPT actions target')).toBeVisible();
  });
}
