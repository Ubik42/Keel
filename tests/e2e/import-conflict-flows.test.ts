import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { _electron as electron, expect, test } from '@playwright/test';

import {
  resolveElectronExecutablePath,
  electronLaunchEnv,
} from './electron-test-helpers';

test.describe.configure({ timeout: 120_000 });

/**
 * Same-name files are renamed automatically (keep both) and never ask.
 * Same-content files still show the "内容重复" dialog with two options
 * (跳过 / 仍然导入).
 *
 * Flow: one UI import carries both conflict classes: two same-basename files
 * with different bytes and a same-content pair. Only the duplicate dialog
 * appears, and both same-name files end up in the library.
 */
test('name conflicts rename automatically; content duplicates still ask', async () => {
  const temporaryRoot = mkdtempSync(path.join(tmpdir(), 'serpent-conflict-flows-e2e-'));
  const libraryName = '冲突流程验收';
  const source = path.join(temporaryRoot, 'source');
  const sameNameDirectory = path.join(source, 'nested');
  mkdirSync(source, { recursive: true });
  mkdirSync(sameNameDirectory, { recursive: true });
  const nameConflictFile = path.join(source, '同名.png');
  const sameNameFile = path.join(sameNameDirectory, '同名.png');
  const duplicateOne = path.join(source, 'original.png');
  const duplicateTwo = path.join(source, 'copy.png');
  writeFileSync(nameConflictFile, 'first-content');
  writeFileSync(sameNameFile, 'second-content');
  writeFileSync(duplicateOne, 'duplicate-bytes');
  writeFileSync(duplicateTwo, 'duplicate-bytes');

  const applicationDirectory = process.env.KEEL_E2E_APP_DIRECTORY ?? process.cwd();
  const application = await electron.launch({
    args: [applicationDirectory],
    cwd: applicationDirectory,
    executablePath: resolveElectronExecutablePath(),
    env: electronLaunchEnv({
      KEEL_E2E: '1',
      KEEL_E2E_USER_DATA_PATH: path.join(temporaryRoot, 'user-data'),
      KEEL_E2E_CREATE_PARENT_PATH: temporaryRoot,
      KEEL_E2E_IMPORT_FILES: [
        nameConflictFile,
        sameNameFile,
        duplicateOne,
        duplicateTwo,
      ].join(path.delimiter),
    }),
  });

  try {
    const window = await application.firstWindow();
    await window.getByRole('button', { name: '创建资源库' }).click();
    await window.getByRole('textbox', { name: '名称' }).fill(libraryName);
    await window.getByRole('button', { name: '创建', exact: true }).click();
    await expect(window.getByRole('button', { name: /当前资源库/ })).toBeVisible();

    // Use the visible import action so App receives the pending conflict plan
    // and opens the same dialogs as a real user journey.
    await window.getByRole('button', { name: '导入文件', exact: true }).click();

    // --- Same-name files never open a dialog ---
    await expect(window.getByRole('dialog', { name: '同名冲突' })).toHaveCount(0);

    // --- Content duplicate still asks, with two options ---
    const duplicateDialog = window.getByRole('dialog', { name: '内容重复' });
    try {
      await expect(duplicateDialog).toBeVisible({ timeout: 30_000 });
    } catch (error) {
      const body = await window.locator('body').innerText();
      console.log('CONFLICT-DIAG', JSON.stringify({ body: body.slice(0, 500) }));
      throw error;
    }
    await expect(window.getByRole('dialog', { name: '同名冲突' })).toHaveCount(0);
    const duplicateSelect = duplicateDialog.locator('#content-duplicate-decision');
    await duplicateSelect.click();
    const duplicateMenu = window.getByRole('listbox');
    expect(await duplicateMenu.getByRole('option').allTextContents()).toEqual([
      '跳过',
      '仍然导入',
    ]);
    await duplicateMenu.getByRole('option', { name: '跳过', exact: true }).click();
    await duplicateDialog.getByRole('button', { name: '跳过并继续' }).click();
    await expect(duplicateDialog).toBeHidden({ timeout: 15_000 });

    // Both same-name files were imported; one of them under a new name.
    await expect(window.locator('.asset-card', { hasText: '同名' })).toHaveCount(2, { timeout: 15_000 });
  } finally {
    await application.close();
    rmSync(temporaryRoot, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
});
