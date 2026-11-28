// Install a local plugin folder into a Keel profile without the UI: install
// (user scope), trust, and enable it for the named libraries — the same
// PluginPackageManager calls the Settings → Plugins screen makes.
//
// Keel must not be running (it owns the same state files). Run it under the
// packaged Electron so the recorded ABI matches the app:
//
//   $env:ELECTRON_RUN_AS_NODE=1
//   & out\Keel-win32-x64\Keel.exe tools\keel-plugins\install-local.mjs <插件目录> [资源库名…]
//   & out\Keel-win32-x64\Keel.exe tools\keel-plugins\install-local.mjs --uninstall <插件 ID>
//
// The profile defaults to the development profile .local-profile
// (override with KEEL_USER_DATA_PATH).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJiti } from 'jiti';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const jiti = createJiti(import.meta.url);
const { PluginPackageManager } = await jiti.import(path.join(repo, 'src/main/plugins/plugin-package-manager.ts'));
const { loadOrCreatePluginDeviceId } = await jiti.import(path.join(repo, 'src/main/plugins/plugin-device-identity.ts'));
const { currentPluginCompatibilityPlatform } = await jiti.import(path.join(repo, 'src/main/plugins/plugin-platform.ts'));
const { PLUGIN_API_VERSION } = await jiti.import(path.join(repo, 'src/plugins/plugin-manifest.ts'));

const [directoryArg, ...libraryNames] = process.argv.slice(2);
if (!directoryArg) {
  console.error('用法：install-local.mjs <插件目录> [资源库名…]  或  install-local.mjs --uninstall <插件 ID>');
  process.exit(1);
}
const userDataDirectory = process.env.KEEL_USER_DATA_PATH ?? path.join(repo, '.local-profile');
const keelVersion = JSON.parse(readFileSync(path.join(repo, 'package.json'), 'utf8')).version;

const manager = new PluginPackageManager({
  userDataDirectory,
  deviceId: await loadOrCreatePluginDeviceId(userDataDirectory),
  keelVersion,
  pluginApiVersion: PLUGIN_API_VERSION,
  ...currentPluginCompatibilityPlatform(),
  nodeAbi: Number(process.versions.modules),
});

if (directoryArg === '--uninstall') {
  const pluginId = libraryNames[0];
  const installed = await manager.listInstalled({ scope: 'user', integrity: 'metadata' });
  const versions = installed
    .map((entry) => entry.package?.lock ?? entry.lock)
    .filter((lock) => lock?.pluginId === pluginId)
    .map((lock) => lock.version);
  for (const version of versions) {
    await manager.uninstall({ scope: 'user', pluginId, version });
    console.log(`已卸载：${pluginId} ${version}`);
  }
  if (versions.length === 0) console.log(`未安装：${pluginId}`);
  process.exit(0);
}

const directory = path.resolve(directoryArg);
const result = await manager.installFromDirectory({
  directory,
  scope: 'user',
  source: { kind: 'local-directory', fingerprint: `local:${createHash('sha256').update(directory).digest('hex')}` },
});
const pluginPackage = result.package;
console.log(`${result.alreadyInstalled ? '已安装' : '安装'}：${pluginPackage.lock.pluginId} ${pluginPackage.lock.version}`);
await manager.recordTrust({ package: pluginPackage, decision: 'trusted' });
console.log('已信任');

if (libraryNames.length > 0) {
  const recent = JSON.parse(readFileSync(path.join(userDataDirectory, 'recent-library.json'), 'utf8'));
  const entries = (Array.isArray(recent) ? recent : recent.libraries ?? recent.entries ?? []);
  for (const name of libraryNames) {
    const entry = entries.find((candidate) => (candidate.name ?? candidate.displayName) === name);
    if (!entry?.libraryId) {
      console.error(`找不到资源库：${name}`);
      process.exitCode = 1;
      continue;
    }
    await manager.chooseResolution({
      libraryId: entry.libraryId,
      pluginId: pluginPackage.lock.pluginId,
      selection: 'use-global',
      packageHash: pluginPackage.lock.packageHash,
    });
    console.log(`已在「${name}」启用`);
  }
}
