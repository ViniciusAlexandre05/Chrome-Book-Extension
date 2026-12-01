import { test, expect, type Page } from '@playwright/test';

// App updates (T2.7.1) and the update log (T2.7.2) against the harness's scripted updater
// (`?updates=fake`).
const openUpdates = async (page: Page) => {
  await page.getByRole('button', { name: 'Updates' }).click();
  return page.getByRole('dialog', { name: 'Updates' });
};

test('checks, shows the log before installing, installs with progress, and cancels', async ({
  page,
}) => {
  await page.goto('/?updates=fake');
  const win = await openUpdates(page);
  await expect(win).toContainText('Version 0.2.0');

  await win.getByRole('button', { name: 'Check for updates' }).click();
  await expect(win.getByRole('heading', { name: 'Version 0.3.0 is available' })).toBeVisible();
  await expect(win).toContainText('2026-12-02 · 10.0 MB');
  await expect(page.getByRole('button', { name: /Updates.*update available/ })).toBeVisible();

  // Install first shows that version's log; Not now goes back without downloading.
  await win.getByRole('button', { name: 'What’s new and install…' }).click();
  const log = page.getByRole('dialog', { name: 'Version 0.3.0' });
  await expect(log.getByRole('region', { name: 'Significant changes' })).toContainText(
    'Update log window',
  );
  await expect(log.getByRole('region', { name: 'Minor changes' })).toContainText('Small fix');
  await log.getByRole('button', { name: 'Not now' }).click();
  await expect(win.getByRole('progressbar')).toHaveCount(0);

  await win.getByRole('button', { name: 'What’s new and install…' }).click();
  await page
    .getByRole('dialog', { name: 'Version 0.3.0' })
    .getByRole('button', { name: 'Install' })
    .click();
  await expect(win.getByRole('progressbar', { name: 'Download progress' })).toBeVisible();
  await expect(win.getByRole('button', { name: 'Check for updates' })).toBeDisabled();
  await win.getByRole('button', { name: 'Cancel' }).click();
  await expect(win).toContainText('the next try continues');

  await page.keyboard.press('Escape');
  await expect(win).toHaveCount(0);
});

test('test versions switch, version list with relations, and the switch persists', async ({
  page,
}) => {
  await page.goto('/?updates=fake');
  const win = await openUpdates(page);
  await win.getByRole('button', { name: 'All versions…' }).click();
  const rows = win.getByRole('listitem');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toContainText('Installed');
  await expect(rows.nth(2).getByRole('button', { name: 'Save to Downloads' })).toBeVisible();

  await win.getByLabel('Show test versions').check();
  await expect(rows).toHaveCount(0); // earlier results cleared
  await win.getByRole('button', { name: 'Check for updates' }).click();
  await expect(
    win.getByRole('heading', { name: /0\.3\.1-test1 is available \(test\)/ }),
  ).toBeVisible();

  await page.reload();
  await expect((await openUpdates(page)).getByLabel('Show test versions')).toBeChecked();
});

test('the Update log tab lists released versions, offline, with the installed one marked', async ({
  page,
}) => {
  await page.goto('/?updates=updated');
  await page
    .getByRole('dialog', { name: 'Updated to 0.3.0' })
    .getByRole('button', { name: 'OK' })
    .click();
  const win = page.getByRole('dialog', { name: 'Updates' });
  await win.getByRole('tab', { name: 'Update log' }).click();
  await expect(win.getByRole('heading', { name: /^Version / })).toHaveText([
    'Version 0.3.0installed',
    'Version 0.2.1',
    'Version 0.2.0',
  ]);
  // A section written before the split is one plain list.
  await expect(win.getByRole('region', { name: 'Changes', exact: true })).toContainText(
    'In-app updates',
  );
});

test('the log never lists versions newer than the installed one', async ({ page }) => {
  await page.goto('/?updates=fake');
  const win = await openUpdates(page);
  await win.getByRole('tab', { name: 'Update log' }).click();
  await expect(win.getByRole('heading', { name: /^Version / })).toHaveText([
    'Version 0.2.0installed',
  ]);
});

test('after an update, the window opens once with every version since the old one', async ({
  page,
}) => {
  await page.goto('/?updates=updated');
  const win = page.getByRole('dialog', { name: 'Updated to 0.3.0' });
  await expect(win).toContainText('What changed since 0.2.0');
  await expect(win.getByRole('heading', { name: /^Version / })).toHaveText([
    'Version 0.3.0',
    'Version 0.2.1',
  ]);
  await win.getByRole('button', { name: 'OK' }).click();
  await expect(win).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Updates' })).toBeVisible();
});

test('the start screen has Appearance; hosts without an updater have no Updates button', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Updates' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Appearance' }).click();
  const menu = page.getByRole('dialog', { name: 'Appearance' });
  await expect(menu.getByText('Theme')).toBeVisible();
  // Book-only controls stay in the book's menu.
  await expect(menu.getByText('Original colors for this book')).toHaveCount(0);
  await menu.getByRole('radio', { name: 'Night' }).check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', /night/);
});
