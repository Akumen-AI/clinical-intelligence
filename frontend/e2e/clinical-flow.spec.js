// Real browser, real stack: first admin login → forced password change → upload a scan →
// worker processes it → review queue → user administration.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL;
const TEMP_PASSWORD = process.env.E2E_ADMIN_TEMP_PASSWORD;
const NEW_PASSWORD = 'E2e-Chosen-Passphrase-2026';
const SCAN = process.env.E2E_SCAN_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'scan.png');

test.skip(!ADMIN_EMAIL || !TEMP_PASSWORD, 'run via scripts/e2e.sh (bootstraps an admin)');

test('admin onboarding, intake, review and user administration', async ({ page }) => {
  // 1. First login with the temporary password lands on the forced password change.
  await page.goto('/login');
  await page.getByLabel('Email').fill(ADMIN_EMAIL);
  await page.getByLabel('Password').fill(TEMP_PASSWORD);
  await page.getByRole('button', { name: /sign in|log in|login/i }).click();
  await expect(page).toHaveURL(/\/change-password$/);
  const pw = page.locator('input[type="password"]');
  await pw.nth(0).fill(TEMP_PASSWORD);
  await pw.nth(1).fill(NEW_PASSWORD);
  await pw.nth(2).fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page).not.toHaveURL(/change-password/);

  // 2. Upload a scanned image on the intake page and wait for the worker to finish it.
  // Unique name per run so the assertions can only match this upload.
  const scanName = `e2e-scan-${Date.now()}.png`;
  await page.goto('/documents');
  await page.locator('input[type="file"]').setInputFiles({ name: scanName, mimeType: 'image/png', buffer: fs.readFileSync(SCAN) });
  await page.getByRole('button', { name: /Validate & Upload 1 File/ }).click();
  const row = page.getByRole('row', { name: new RegExp(scanName.replace('.', '\\.')) });
  await expect(row).toBeVisible();
  await expect(row).toContainText(/Extracted|Unlinked|Needs Manual Review|Failed/, { timeout: 12 * 60 * 1000 });
  await expect(row).not.toContainText('Failed');

  // 3. The unlinked scan is waiting in the review queue.
  await page.goto('/verify');
  await expect(page.getByText(scanName)).toBeVisible();

  // 4. Create a nurse: the temporary password is shown once.
  await page.goto('/settings/users');
  await page.getByLabel('New user email').fill(`e2e.nurse.${Date.now()}@example.com`);
  await page.getByRole('button', { name: /create user/i }).click();
  await expect(page.getByTestId('temp-password')).toHaveText(/.{12,}/);

  // 5. Deep link + reload stays inside the SPA.
  await page.goto('/patients');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Patient Directory' })).toBeVisible();
});
