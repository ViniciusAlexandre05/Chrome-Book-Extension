import { test, expect } from '@playwright/test';

// App updates (T2.7.1) against the harness's scripted updater (`?updates=fake`).
test('checks, shows what is new, installs with progress, and cancels', async ({ page }) => {
  await page.goto('/?updates=fake');
  const panel = page.getByRole('region', { name: 'App updates' });
  await expect(panel).toContainText('Version 0.2.0');

  await panel.getByRole('button', { name: 'Check for updates' }).click();
  await expect(panel.getByRole('heading', { name: 'Version 0.3.0 is available' })).toBeVisible();
  await expect(panel).toContainText('2026-12-02 · 10.0 MB');
  await expect(panel).toContainText('- one');

  await panel.getByRole('button', { name: 'Install' }).click();
  await expect(panel.getByRole('progressbar', { name: 'Download progress' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Check for updates' })).toBeDisabled();
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await expect(panel).toContainText('the next try continues');

  await panel.getByRole('button', { name: 'Install' }).click();
  await expect(panel).toContainText('Update installed.', { timeout: 5000 });
});

test('test versions switch, version list with relations, and the switch persists', async ({
  page,
}) => {
  await page.goto('/?updates=fake');
  const panel = page.getByRole('region', { name: 'App updates' });
  await panel.getByRole('button', { name: 'All versions…' }).click();
  const rows = panel.getByRole('listitem');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toContainText('Installed');
  await expect(rows.nth(2).getByRole('button', { name: 'Save to Downloads' })).toBeVisible();

  await panel.getByLabel('Show test versions').check();
  await expect(rows).toHaveCount(0); // earlier results cleared
  await panel.getByRole('button', { name: 'Check for updates' }).click();
  await expect(
    panel.getByRole('heading', { name: /0\.3\.1-test1 is available \(test\)/ }),
  ).toBeVisible();

  await page.reload();
  await expect(
    page.getByRole('region', { name: 'App updates' }).getByLabel('Show test versions'),
  ).toBeChecked();
});

test('says once what changed after an update', async ({ page }) => {
  await page.goto('/?updates=updated');
  const notice = page.getByRole('region', { name: 'Updated to 0.2.0' });
  await expect(notice).toContainText('What changed in 0.2.0');
  await notice.getByRole('button', { name: 'OK' }).click();
  await expect(notice).toHaveCount(0);
});

test('hosts without an updater show no updates section', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'App updates' })).toHaveCount(0);
});
