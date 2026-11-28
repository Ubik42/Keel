# Link Shortcut Covers

Shows the cover embedded in Windows internet shortcuts (`.url`) as the Keel card thumbnail and viewer preview.

The cover is a data URI in a `[KeelLink]` section:

```ini
[InternetShortcut]
URL=https://example.com/
[KeelLink]
Cover=data:image/webp;base64,...
```

Restricted plugin. Permissions: `library.read`, `asset.read`, `content.read`, `thumbnail.provider`, `preview.provider`.
