# Pack 7 build record

Built on Windows on 2026-12-30 UTC with Node v26.15.1. The release adds 164 weapon shapes for the unarmed bodies: 328 GLB files in one new bundle, `weapons.bin.br`. All 3,348 files and all 542 bundles of pack 6 are unchanged, byte for byte.

This is the first pack in format 3. It differs from format 2 only by the key `weapons` in `index.json` and the file `weapons-manifest.json`.

156 shapes are built from the files in [`weapons/`](../../weapons/). The other eight are boxed launchers made around eight of those shapes.

## Inputs

Use the game revision that pins this index.

| Input | SHA-256 |
| --- | --- |
| `scripts/miniatures/sources.json` | `c7def3effb421f2748d96fbd5cec1d6413be4937e3c15ce4eb1b0c7c27ad3007` |
| `gallery-manifest.json` | `ec5ae0adf20d81a6a8b2c76e1887a823a09868912053d630171f0d543adfb86a` |
| `mounts-manifest.json` | `5c8273871d6de74711df6f85273a3fb930c48030a7a0c3c84d8230f0c743cdaf` |
| `weapons-manifest.json` | `029aa6fd243f769aea1fc315109e2020fa5560b46f1d06b050121d99253198f4` |
| `index.json` (843,119 bytes) | `ad2256c34b164e0c9e0df79b9ddc2076be4072348489187f08c52d60094040aa` |

The 543 bundles contain 3,676 files. They occupy 1,038,719,359 bytes compressed and 2,479,378,350 bytes after decompression. Brotli used generic mode, quality 9, lgwin 22 and each uncompressed length as its size hint.

## Reproduce and verify

1. Download pack 6 with `gh release download pack-6 --dir <pack-6 folder>`.
2. Run `node tools/build-pack.mjs --src <game>/public --sources <game>/scripts/miniatures/sources.json --tag pack-7 --out <empty-folder> --reuse <pack-6 folder>`. All 542 bundles of pack 6 keep their published bytes.
3. Run `node tools/verify-pack.mjs <output> --index-sha256 ad2256c34b164e0c9e0df79b9ddc2076be4072348489187f08c52d60094040aa --compare <game>/public`. All 3,676 members matched. Run `node tools/check-packs.mjs` to compare every committed index with its manifests.
