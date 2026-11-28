# 网页快捷方式封面

把 `.url` 网页快捷方式中内嵌的封面显示为 Keel 卡片缩略图和查看器预览。

封面以 data URI 写在 `[KeelLink]` 节中：

```ini
[InternetShortcut]
URL=https://example.com/
[KeelLink]
Cover=data:image/webp;base64,...
```

受限模式插件。权限：`library.read`、`asset.read`、`content.read`、`thumbnail.provider`、`preview.provider`。
