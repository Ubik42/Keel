# 本地开发约定

- 本仓库基于 dolag233/Serpent（MIT），2026-11-21 起独立开发，不再合并上游，正在改名为 Keel（元数据目录 `.keel`）。长期任务入口为 GOAL.md，计划与进度记录在 docs/进度.md。默认直接在 main 分支开发，推送只在用户要求时进行；upstream 只作参考。
- 工程固定在 D:\Manage\_tools\Keel（2026-11-21 由 Serpent 目录改名）。开发版使用独立配置目录，图形启动入口为 Start-Keel.exe，命令行入口保留 Start-Keel.cmd。
- 新建资源库默认 storageLayout=root，用户可以选择 assets。没有 storage-layout.json 的旧库按 Assets 模式打开。现有库的布局不自动转换。
- useExistingFolder=true 时，在所选现有目录中创建根目录资源库。只创建 .keel；已有元数据时拒绝覆盖；初始化失败只清理本次创建的元数据。
- 标签名只要求同一父标签下唯一（不区分大小写，schema v67 去掉了全库唯一约束）；tag.create/rename/移动/合并检查同级重名，findOrCreateTagByName 优先取顶层同名标签。过滤栏的"标签"条件仍按名称匹配，同名标签会一起命中。
- 标签层级保存在 tag_hierarchy，父标签筛选通过 includeDescendants 的递归 SQL 包含后代。调整层级沿用 tag.create/tag.rename 的可撤销事务；不得拼接标签路径改写原名，也不得形成循环。
- .keel 和 .keelignore 是保留路径（旧库的 .serpent 与 .serpentignore 同样保留，打开时迁移）。扫描、目录监听、导入、移动与恢复必须保护数据库、缓存和忽略配置。
- 路径改动需要覆盖导入、扫描、监听、回收站恢复及文件夹/ZIP 导出。旧版测试显式选择 assets，新布局由 root-library-layout 测试覆盖。
- 界面使用简体中文，沿用现有组件和样式。说明简洁，先讲行为和影响。
- 用户真实资源库只用于明确授权的操作。开发和测试使用隔离目录。

- 标签外观保存在 tag_appearance（迁移 62），沿用 tag.create/tag.rename 的可撤销事务。新标签缺省随机赋予颜色与图标。
- 界面缩放使用 preload webFrame.setZoomFactor，范围 75%–200%，保存于独立配置；字体大小单独控制。

- Windows 本机可写库创建或打开时自动设置便携的资源库图标。保留旧 desktop.ini 备份及其他节；更新 Billfish 的隐藏系统 desktop.ini 必须使用 r+ 打开，避免 CREATE_ALWAYS 失败。根目录使用 System 属性，避免新增 ReadOnly 属性影响目录删除。
- 原位接管 Billfish 目录时保留 .bf，并从素材扫描中排除。

- 手机照片更新工具在 tools/phone-photo-sync，目标库为 D:\Pictures\日常记录（独立的“手机同步”库已于 2026-11-23 迁入并删除）。更新只读手机，状态保存在库 .keel/phone-sync；设备对象 ID 按连接重取，内容按 SHA-256 去重，历史及本地改动版本保留；曾在库中、后被删除的内容（objects 有记录但找不到文件）下次更新跳过，只有 --reimport-deleted 才重新导入。新内容经本机 API（keel-import.mjs）导入 `年/月` 并打“来自手机”标签，不在独立进程内直接打开资源库。同时按手机原路径打来源子标签（source-tags.mjs）：来自手机 › 相机拍摄 / 手机截图 › <App>截图（截图名末尾是包名 md5）/ 应用保存 › <App>保存 / 手机下载；手机相册 › X相册 只是附加标签，相册内文件的主来源按文件名判断；已有文件用 tag-sources.mjs 按路径对应表补打。
- 链接目录支持路径规则 ** 作为全部路径；先排除全部再包含具体文件，引用共享原图。链接扫描跳过 .keel、.serpent、.bf 和保留元数据。
- 标签浏览默认包含子标签；工作区标题左侧的"包含子标签"开关按资源库+标签记住"仅此标签"（localStorage keel.tag-descendants.v1），与"包含子文件夹"开关对称。
- 标签树普通点击属于标签浏览；切换文件夹时移除该浏览标签条件。行尾"加入/排除"两个按钮设置跨文件夹的标签树过滤状态（按资源库存 localStorage keel.tag-tree-states.v1，不进工作区快照）。只保存用户显式设置的状态；子标签继承由 Worker 的 tag_states 过滤条件经 tag_hierarchy 递归计算，不得把继承状态写回子标签。有加入时需命中任一有效加入标签，有效排除优先。过滤行的"标签预设"保存与切换整棵树的状态。标签树状态必须在过滤条件栏显示为"标签树"条件（可一键清空，"全部清除"也清空）；标题行有清空按钮；折叠的父标签下藏有状态时显示标记。排序"标签顺序"（tag_order）按素材在标签树顺序中最靠前的标签排列，渲染端随排序传 tagOrder，无标签排最后。过滤行第二行显示格式分组与扩展名按钮，列哪些由"格式"面板的"编辑外部显示"逐项用图钉切换（localStorage keel.format-quick.v1）。格式按钮单击加入、右键排除；formatFilter 中 `-` 前缀的 token 表示排除（format-token-states.ts），旧的 excludeFormatFilter 标志在下次点按时改写为 `-` token。
- 每轮代码改动提交后自动运行 `npm run package` 更新 out/Keel-win32-x64，不询问。
- 托管目录重命名、移动前必须取消在途和待执行的对账扫描，防止异步旧路径快照在完成操作后重建旧目录索引；保留整目录 rename 与数据库失败时的回退。
- 自动任务独立于标签：迁移 63 的 automatic_tasks 保存触发、查询、目录范围、动作和状态；标签不承载任务配置。首个动作 add-tags 只补加关联，禁止将暂停/删除任务解释为移除已有标签。
- 合集与智能合集已删除（PD ①）。旧表与迁移 63/64 保留，只供 legacy_group_migrations 一次性迁移读取：普通合集转标签及层级，智能合集转暂停任务。不得反复迁移用户已删除的转换结果。Eagle 导入把 Eagle 文件夹转成层级标签。
- 自动任务先收集稳定的匹配 ID 再分批写入，避免打标改变条件后漏页；每批检查配置与库会话仍有效，长后台任务让出调度给交互/修改。
- 自动任务列表位于文件夹下方，日常显示用途和开关。2026-11-21 起改为方向：自动任务将改名为"规则"，只有脚本一种形态，由 AI 编写；列表分组与排序即优先级，点开规则查看触发历史；取消可视化参数配置窗口（见 docs/进度.md 3.5，PR 阶段实施；实施前保持现状）。
- 迁移 64 的 automatic_task_layout 保存任务和分组的顺序；折叠是界面偏好。解散分组保留所有任务，拖动整理不得改任务规则、开关或既有标签。

- 标签新增、子标签新增及重命名在树内对应层级编辑；标签与文件夹搜索常驻标题行。图片删除区域使用分隔线，避免将“删除”分组标题显示成不可点击的操作。

- 图片拖到标签支持正式版 Windows 原生 Files 拖动：仅在内部拖动会话中解析库内资产；外部文件不得误认成当前选择。标签源使用 copyMove，同时支持树内移动与向图片添加标签；反向落点仅作用于该图片。加入/排除按钮使用 aria-pressed，继承态用虚线样式。
- 样式只引用 workbench/ui/tokens.css 的 token：字号 `--ui-font-size-<px>`、圆角 `--ui-radius-<px>`、黑白透明 `--ui-black-aN`/`--ui-white-aN`；主题差异写成按主题取值的 token，不写 `[data-theme] .组件` 覆盖。`npm run lint` 含 Stylelint（`lint:css`）。
- 悬浮球（Windows，src/main/window/floating-ball.ts）：拖入文件或左键双击（先取剪贴板中复制的文件，再取剪贴板图片）后，由主窗口按常规导入流程放入系统日期的 `年/月` 文件夹（current-month-folder.ts：复用根目录的 2026/2026年 与其下 11/11月，缺少时创建，月份补零）；冲突等决定会打开主窗口。文件路径只留在 preload，渲染端按 requestId 导入。显示状态与位置存在 userData 的 floating-ball.json，托盘菜单可开关；E2E 中不创建。在标签视图中拖入或粘贴外部文件（未指定文件夹时）同样放入当月 `年/月` 文件夹，并打上正在浏览的标签。
- 导入重名冲突一律自动重命名（keep-both），不弹窗，也不再采用记住的覆盖/跳过；只有内容重复仍会询问（可记住）。暂停在冲突上的标签视图导入经 import-tag-intents 按 importId 在冲突处理后补打标签。
- Windows 关闭窗口默认隐藏到托盘（startup-preferences closeToTray 缺省 true），设置中可改为直接退出。
- 本机 API（docs/manual/mcp/local-api.md）：MCP 工具经命名管道/Unix 域套接字提供，随 MCP 服务启停，复用同一会话层、启动器凭据和网关。客户端 tools/keel-api/keel-api.mjs 零依赖；批量操作优先用它写脚本，不逐条调用 MCP 工具。
- 网页快捷方式：`.url`/`.webloc` 在用户未指定打开方式时双击交给系统（浏览器）。`.url` 封面为内置能力（src/worker/media/web-shortcut-cover.ts）：读取 `[KeelLink] Cover=data:image/...;base64,...` 经 provider 缩略图路径写入；无封面时写终态 failed 缩略图，避免后台补齐反复入队。卡片说明行可选"作者"（asset_metadata.author，浏览/搜索行携带 author）。本地插件可用 tools/keel-plugins/install-local.mjs 在 Keel 关闭时安装/信任/启用或 --uninstall。
- 插件会话的 QuickJS CPU 预算按会话时长给（运行时累计计时，200ms 默认值会让插件几次调用后永久中断）；typescript 是运行时依赖（插件宿主与脚本沙箱用它解析代码）。
- 本机 API：管道连接关闭即结束其会话执行（否则 32 个活动执行名额会被占满）。客户端 keel-api.mjs 只按 LF 分行，不能用 node:readline（它把 U+2028/2029 当换行，会截断 JSON）。
- 资源库「链接收藏」（D:\Manage\数据库\链接收藏）、「书库」（D:\Manage\数据库\书库，Obsidian 书目，双击经 obsidian:// 打开笔记）与「音乐库」（D:\Manage\数据库\音乐库，Panthesia 曲目，双击经 .panthesia 关联直接进入练习）由 D:\Manage\_tools\link-collections 的同步脚本镜像维护，只读；不要在其中手动整理。
