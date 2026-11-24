import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';
import type { KeelLibraryApi } from '../../src/shared/library-api';
import { resolveElectronExecutablePath } from './electron-test-helpers';
import { removePathWithSyncRetry } from '../../src/worker/library/windows-fs-retry';

test('tag browsing clears on folder navigation; tag tree states filter across folders and save as presets', async () => {
  test.setTimeout(90000);
  const root = mkdtempSync(path.join(tmpdir(), 'serpent-tag-pin-'));
  const directory = process.env.KEEL_E2E_APP_DIRECTORY ?? process.cwd();
  const app = await electron.launch({ executablePath: resolveElectronExecutablePath(),
    args: process.env.KEEL_E2E_ELECTRON_EXECUTABLE ? [] : [directory], cwd: directory,
    env: { ...process.env, KEEL_E2E: '1', KEEL_E2E_USER_DATA_PATH: path.join(root, 'profile'), KEEL_E2E_CREATE_PARENT_PATH: root } });
  try {
    await app.evaluate(({ dialog }, selected) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [selected] }); }, root);
    const window = await app.firstWindow();
    await window.getByRole('button', { name: '创建资源库', exact: true }).click();
    await window.getByRole('textbox', { name: '名称', exact: true }).fill('固定标签测试');
    await window.getByRole('button', { name: '创建', exact: true }).click();
    await expect(window.getByText('固定标签测试', { exact: true }).first()).toBeVisible();
    const folder = path.join(root, '固定标签测试', '目标');mkdirSync(folder);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="red"/></svg>';
    writeFileSync(path.join(folder, '带标签.svg'), svg);
    writeFileSync(path.join(folder, '普通.svg'), svg);
    const panel=window.getByRole('region',{name:'标签',exact:true});
    const tree=panel.getByRole('tree',{name:'标签',exact:true});
    await panel.getByRole('button',{name:'新建标签',exact:true}).click();
    await panel.getByRole('textbox',{name:'标签名称',exact:true}).fill('父标签');
    await panel.getByRole('button',{name:'保存',exact:true}).click();
    const parent=tree.getByRole('treeitem',{name:'父标签',exact:true});
    await parent.click({button:'right'});
    await window.getByRole('menuitem',{name:'新增子标签',exact:true}).click();
    await panel.getByRole('textbox',{name:'标签名称',exact:true}).fill('子标签');
    await panel.getByRole('button',{name:'保存',exact:true}).click();
    const child=tree.getByRole('treeitem',{name:'子标签',exact:true});
    await expect(child).toBeVisible();
    await expect(tree.locator('.tag-tree-guide')).toHaveCount(1);
    await expect.poll(async () => window.evaluate(async () => {
      const api=(globalThis as typeof globalThis & {keel:{library:KeelLibraryApi}}).keel.library;
      const open=await api.listOpen();if(!open.ok)return 0;
      const assets=await api.listAssets({libraryId:open.value[0]!.libraryId,recursive:true});
      return assets.ok ? assets.value.length : 0;
    }), {timeout:20000}).toBe(2);
    const assetId=await window.evaluate(async()=>{
      const api=(globalThis as typeof globalThis & {keel:{library:KeelLibraryApi}}).keel.library;
      const open=await api.listOpen();if(!open.ok)throw Error('No library');
      const assets=await api.listAssets({libraryId:open.value[0]!.libraryId,recursive:true});
      if(!assets.ok)throw Error('No assets');return assets.value.find(a=>a.displayName==='带标签.svg')!.assetId;
    });
    const transfer=await window.evaluateHandle(id=>{const d=new DataTransfer();d.setData('application/x-keel-managed-assets',JSON.stringify([id]));return d;},assetId);
    await child.dispatchEvent('dragover',{dataTransfer:transfer});await child.dispatchEvent('drop',{dataTransfer:transfer});
    await expect(parent.locator('.nav-count')).toHaveText('1');
    const folderRow=window.locator('.navigation-pane button.nav-row[data-nav-folder-kind="managed"][data-hover-tip="目标"]');
    const grid=window.locator('.asset-grid');
    await parent.click();
    await expect(grid.getByText('带标签.svg',{exact:true}).first()).toBeVisible();
    await expect(grid.getByText('普通.svg',{exact:true})).toHaveCount(0);
    await folderRow.click();
    await expect(grid.getByText('普通.svg',{exact:true}).first()).toBeVisible();
    await expect(parent).toHaveAttribute('aria-selected','false');
    // Include on the parent: the child inherits it without its own state.
    const includeParent=panel.getByRole('button',{name:'过滤加入此标签：父标签',exact:true});
    const includeChild=panel.getByRole('button',{name:'过滤加入此标签：子标签',exact:true});
    const excludeChild=panel.getByRole('button',{name:'过滤排除此标签：子标签',exact:true});
    await includeParent.click();
    await expect(includeParent).toHaveAttribute('aria-pressed','true');
    await expect(includeChild).toHaveAttribute('aria-pressed','false');
    await expect(includeChild).toHaveClass(/is-inherited/);
    await folderRow.click();
    await expect(grid.getByText('带标签.svg',{exact:true}).first()).toBeVisible();
    await expect(grid.getByText('普通.svg',{exact:true})).toHaveCount(0);
    // The child's own state overrides the inherited one.
    await excludeChild.click();
    await expect(excludeChild).toHaveAttribute('aria-pressed','true');
    await expect(grid.getByText('带标签.svg',{exact:true})).toHaveCount(0);
    // The filter row names every tag tree state; a collapsed parent marks hidden states.
    const treeChip=window.locator('.dimension-active-chip.is-tag-tree');
    await expect(treeChip).toContainText('+父标签');
    await expect(treeChip).toContainText('−子标签');
    await panel.getByRole('button',{name:'折叠全部标签',exact:true}).click();
    await expect(panel.locator('.tag-tree-hidden-state')).toHaveCount(1);
    await panel.getByRole('button',{name:'展开全部标签',exact:true}).click();
    await excludeChild.click();
    await expect(grid.getByText('带标签.svg',{exact:true}).first()).toBeVisible();
    await window.screenshot({path:test.info().outputPath('tag-tree-states.png')});
    // Save the tree as a preset, clear it, then switch back to the preset.
    await window.getByRole('button',{name:'标签预设',exact:true}).focus();
    const presets=window.getByRole('dialog',{name:'标签预设',exact:true});
    await presets.getByRole('textbox',{name:'预设名称',exact:true}).fill('只看父标签');
    await presets.getByRole('button',{name:'保存当前标签树为预设',exact:true}).click();
    await presets.getByRole('button',{name:'清除标签树状态',exact:true}).click();
    await expect(includeParent).toHaveAttribute('aria-pressed','false');
    await expect(grid.getByText('普通.svg',{exact:true}).first()).toBeVisible();
    await presets.getByRole('button',{name:'只看父标签',exact:true}).click();
    await expect(includeParent).toHaveAttribute('aria-pressed','true');
    await expect(grid.getByText('普通.svg',{exact:true})).toHaveCount(0);
    await window.keyboard.press('Escape');
    await panel.getByRole('button',{name:'清空标签树过滤',exact:true}).click();
    await expect(window.locator('.dimension-active-chip.is-tag-tree')).toHaveCount(0);
    await expect(presets).toHaveCount(0);
    // Common formats sit directly in the filter row.
    const png=window.locator('.dimension-format-quick').getByRole('button',{name:'png',exact:true});
    await png.click();
    await expect(png).toHaveAttribute('aria-pressed','true');
    await expect(grid.getByText('普通.svg',{exact:true})).toHaveCount(0);
    await png.click();
    await expect(grid.getByText('普通.svg',{exact:true}).first()).toBeVisible();
    // Right click excludes a format, like the tag tree's exclude.
    const svgChip=window.locator('.dimension-format-quick').getByRole('button',{name:'svg',exact:true});
    await svgChip.click({button:'right'});
    await expect(svgChip).toHaveAttribute('data-format-state','exclude');
    await expect(grid.getByText('普通.svg',{exact:true})).toHaveCount(0);
    await svgChip.click({button:'right'});
    await expect(grid.getByText('普通.svg',{exact:true}).first()).toBeVisible();
    const video=window.locator('.dimension-format-quick').getByRole('button',{name:'视频',exact:true});
    await video.click();
    await expect(video).toHaveAttribute('aria-pressed','true');
    await expect(grid.getByText('普通.svg',{exact:true})).toHaveCount(0);
    const image=window.locator('.dimension-format-quick').getByRole('button',{name:'图像',exact:true});
    await image.click();
    await expect(image).toHaveAttribute('aria-pressed','true');
    await expect(video).toHaveAttribute('aria-pressed','false');
    await expect(grid.getByText('普通.svg',{exact:true}).first()).toBeVisible();
    await window.screenshot({path:test.info().outputPath('format-quick.png')});
    await image.click();
    // Edit which formats the filter row lists.
    const quick=window.locator('.dimension-format-quick');
    await window.locator('.dimension-filter-bar').getByRole('button',{name:'格式',exact:true}).focus();
    const formatPanel=window.locator('[data-dimension-filter-popover][data-dimension="format"]');
    await formatPanel.getByRole('button',{name:'编辑外部显示',exact:true}).click();
    await formatPanel.getByRole('button',{name:'不在过滤行显示：mp4',exact:true}).click();
    await formatPanel.getByRole('button',{name:'显示在过滤行：bmp',exact:true}).click();
    await formatPanel.getByRole('button',{name:'显示在过滤行：杂项',exact:true}).click();
    await window.screenshot({path:test.info().outputPath('format-quick-edit.png')});
    await window.keyboard.press('Escape');
    await expect(quick.getByRole('button',{name:'mp4',exact:true})).toHaveCount(0);
    await expect(quick.getByRole('button',{name:'bmp',exact:true})).toBeVisible();
    await expect(quick.getByRole('button',{name:'杂项',exact:true})).toBeVisible();
    // Tag order sort: by the asset's earliest tag in the tree; untagged last.
    const order=await window.evaluate(async()=>{
      const api=(globalThis as typeof globalThis & {keel:{library:KeelLibraryApi}}).keel.library;
      const open=await api.listOpen();if(!open.ok)throw Error('No library');
      const libraryId=open.value[0]!.libraryId;
      const tags=await api.listTags({libraryId});if(!tags.ok)throw Error('No tags');
      const tagOrder=['父标签','子标签'].map(name=>tags.value.find(tag=>tag.name===name)!.tagId);
      const names=async(order:'asc'|'desc')=>{const r=await api.searchAssets({libraryId,query:null,scope:{kind:'folder',folderId:null,recursive:true},sort:{field:'tag_order',order,tagOrder}});if(!r.ok)throw Error(r.error.message);return r.value.items.map(a=>a.displayName);};
      return {asc:await names('asc'),desc:await names('desc')};
    });
    expect(order.asc).toEqual(['带标签.svg','普通.svg']);
    expect(order.desc).toEqual(['带标签.svg','普通.svg']);
  } finally {await app.close();removePathWithSyncRetry(root);}
});
