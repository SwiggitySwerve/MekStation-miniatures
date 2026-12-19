# pack-2 build record

- Built: 2026-12-19, 17:31 to 17:33 UTC.
- Tool: `node tools/build-pack.mjs --tag pack-2` (format 2), Node v22.22.0 on Windows.
- Brotli: quality 9, lgwin 22, mode generic, size hint set to each raw bundle's length. Node 22's zlib produced the published bytes; another Node version may produce different `.br` bytes for the same files.
- Source: MekStation `public/miniatures/` and `public/miniature-mounts/`, with `scripts/miniatures/sources.json`.
  - `gallery-manifest.json` SHA-256 `1f20902fb6e4f4f5929b701b1f1ff3c48610c1cf5a19ef2dc5c1a22a5b166911`.
  - `mounts-manifest.json` SHA-256 `5c8273871d6de74711df6f85273a3fb930c48030a7a0c3c84d8230f0c743cdaf`.
- Result: 177 bundles holding 1,956 files. 803,690,448 bytes to download, 1,727,713,082 bytes decompressed (46.5%).
- `index.json`: 417,840 bytes, SHA-256 `beffd414195a9c6b65d90e2673602036a36ac546bf720e46204e11ea2a511e10`.

The members, their order and every bundle's decompressed bytes are identical to `pack-1`. Only the compression and the index layout differ.

To check a rebuild, compare decompressed members with `node tools/verify-pack.mjs <folder> --compare <MekStation>/public`, not the `.br` hashes.
