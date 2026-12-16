// Real browser, real stack: first admin login → forced password change → upload a scan →
// worker processes it → verification queue → user administration. Every screen visited is
// also checked with axe: no serious or critical WCAG 2.1 A/AA violations.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL;
const TEMP_PASSWORD = process.env.E2E_ADMIN_TEMP_PASSWORD;
const NEW_PASSWORD = 'E2e-Chosen-Passphrase-2026';
const SCAN = process.env.E2E_SCAN_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'scan.png');

test.skip(!ADMIN_EMAIL || !TEMP_PASSWORD, 'run via scripts/e2e.sh (bootstraps an admin)');

/** Fails on serious or critical accessibility problems, naming each rule and element. */
async function expectAccessible(page, screen) {
  // Contrast is only meaningful once dialogs and sheets have finished fading in.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const blocking = violations.filter((v) => ['serious', 'critical'].includes(v.impact));
  expect(blocking.map((v) => `${screen}: ${v.id} at ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

test('admin onboarding, intake, verification queue and user administration', async ({ page }) => {
  // 1. First sign-in with the temporary password goes to the forced password change.
  await page.goto('/login');
  await expectAccessible(page, 'sign in');
  await page.getByLabel('Email').fill(ADMIN_EMAIL);
  await page.getByLabel('Password').fill(TEMP_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/change-password$/);
  await expectAccessible(page, 'change password');
  await page.getByLabel('Temporary password').fill(TEMP_PASSWORD);
  await page.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel('Confirm new password').fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expectAccessible(page, 'home');

  // 2. Upload a scanned image on Documents and wait for the worker to finish it.
  // Unique name per run so the assertions can only match this upload.
  const scanName = `e2e-scan-${Date.now()}.png`;
  await page.goto('/documents');
  await page.locator('input[type="file"]').setInputFiles({ name: scanName, mimeType: 'image/png', buffer: fs.readFileSync(SCAN) });
  await page.getByRole('button', { name: 'Upload 1 file' }).click();
  const row = page.getByRole('row', { name: new RegExp(scanName.replace('.', '\\.')) });
  await expect(row).toBeVisible();
  await expect(row).toContainText(/to verify|Needs verification|Needs a patient|Added to record|Processed|Could not be read/, { timeout: 12 * 60 * 1000 });
  await expect(row).not.toContainText('Failed');
  await expectAccessible(page, 'documents');

  // 3. The new scan is waiting in the verification queue (read-only for admins).
  await page.goto('/verify');
  await expect(page.getByText(scanName).first()).toBeVisible();
  await expectAccessible(page, 'verify');

  // 4. Add a nurse: the temporary password is shown once.
  await page.goto('/settings/users');
  await page.getByRole('button', { name: 'Add user' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Email').fill(`e2e.nurse.${Date.now()}@example.com`);
  await dialog.getByRole('button', { name: 'Create user' }).click();
  await expect(page.getByTestId('temp-password')).toHaveText(/.{12,}/);
  await expectAccessible(page, 'temporary password');
  await page.getByRole('button', { name: 'Done' }).click();

  // 5. Deep link + reload stays inside the app.
  await page.goto('/patients');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Patients', level: 1 })).toBeVisible();
  await expectAccessible(page, 'patients');
});
