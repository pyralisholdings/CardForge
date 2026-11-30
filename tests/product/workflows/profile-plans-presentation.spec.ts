import { expect, test } from '@playwright/test';

for (const width of [1280, 390]) {
  test(`Profile and plans present saving and plan choices at ${width}px`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/account?section=profile', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('profile-snapshot')).toContainText('In this browser, or in a location you choose');
    const saving = page.getByText('Google Drive autosave settings', { exact: true });
    await saving.click();
    await expect(page.getByLabel('Save after edits stop for')).toBeVisible();
    const locations = page.getByRole('button', { name: 'Open Locations' });
    await locations.click();
    await expect(page.getByRole('region', { name: 'Locations & connections', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Close profile tool' }).click();
    await expect(locations).toBeFocused();

    for (const label of ['Email & identity', 'Sign-in & security']) {
      const opener = page.getByRole('button', { name: new RegExp(label) });
      await opener.click();
      await expect(page.getByRole('region', { name: 'Manage your account', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Close profile tool' }).click();
      await expect(opener).toBeFocused();
      await expect(page).not.toHaveURL(/utility=/);
    }

    await page.goto('/plans', { waitUntil: 'domcontentloaded' });
    const free = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Free', exact: true }) });
    await expect(free).toContainText('Free PNG, PDF, ZIP, and Tabletop Simulator downloads include the CardForge watermark');
    const more = free.getByText('More about Free', { exact: true });
    await more.click();
    await expect(free.getByText('30 current beta ChatGPT actions target')).toBeVisible();
  });
}

test('Profile Locations retains simulated Drive returns and sign-in origin', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [status, expected] of [['google-drive-connected', 'Google Drive connected'], ['google-drive-error', 'Google Drive could not be connected']] as const) {
    await page.goto(`/account?section=profile&utility=storage&storage=${status}&message=Disposable+cancel`, { waitUntil: 'networkidle' });
    const locations = page.getByRole('region', { name: 'Locations & connections', exact: true });
    await expect(locations).toBeVisible();
    await expect(locations.getByRole('status').filter({ hasText: expected })).toBeVisible();
    if (status === 'google-drive-error') await expect(locations).toContainText('Disposable cancel');
    await locations.getByRole('button', { name: /Google Drive/ }).first().click();
    const signIn = locations.getByRole('link', { name: 'Sign in to connect', exact: true }).first();
    const href = await signIn.getAttribute('href');
    expect(new URL(href!, 'https://cardforge.invalid').searchParams.get('redirect_url')).toBe('/account?section=profile&utility=storage');
  }
  await page.goto('/account?storage=google-drive-error&message=Disposable+cancel', { waitUntil: 'networkidle' });
  const libraryLocations = page.getByRole('region', { name: 'Locations & connections', exact: true });
  await expect(libraryLocations).toBeVisible();
  await expect(libraryLocations.getByRole('status').filter({ hasText: 'Google Drive could not be connected' })).toContainText('Disposable cancel');
  await expect(page.getByRole('region', { name: 'CardForge Library' })).toBeVisible();
  await libraryLocations.getByRole('button', { name: /Google Drive/ }).first().click();
  const fallback = await libraryLocations.getByRole('link', { name: 'Sign in to connect', exact: true }).first().getAttribute('href');
  expect(new URL(fallback!, 'https://cardforge.invalid').searchParams.get('redirect_url')).toBe('/account?section=library&tool=locations');
});
