# Pack 8 build record

Built on Windows on 2026-12-31 UTC with Node v26.15.1. Pack 8 adds six Arrow IV launchers, five artillery guns, two Mech Mortars and two Small Pulse Lasers. Each of the 15 new shapes has a board mesh and a studio mesh, adding 30 GLB files.

The first 164 shapes keep their indices and all 3,676 files from pack 7 are byte-identical. The weapon manifest lists 464 unarmed bodies. MekStation stores their connection points separately.

## Inputs

Use the MekStation revision that pins this index. The [weapon sources](../../weapons/README.md) provide 171 models for Sculta 0.5.0 and eight boxed launchers built around existing shapes.

| File | SHA-256 |
| --- | --- |
| `scripts/miniatures/sources.json` | `c7def3effb421f2748d96fbd5cec1d6413be4937e3c15ce4eb1b0c7c27ad3007` |
| `gallery-manifest.json` | `ec5ae0adf20d81a6a8b2c76e1887a823a09868912053d630171f0d543adfb86a` |
| `mounts-manifest.json` | `5c8273871d6de74711df6f85273a3fb930c48030a7a0c3c84d8230f0c743cdaf` |
| `weapons-manifest.json` | `88958e8e618d95d79e46765da86398e63bf0fef46860420e8a7240d079ac57cf` |
| `index.json` | `5892968833c2f7e2663f92acefb06ed234b086f3156273a43c9f8c33ced97dcc` |
| `weapons.bin.br` | `1c862bbf564ccf58d9b0ee7b253bab9303d09596c399c3a486a12187e3cd3fcd` |

The index is 848,861 bytes. Its 543 format 3 bundles contain 3,706 files, totaling 1,039,396,556 compressed bytes and 2,482,339,354 raw bytes. The builder reused 542 bundles from pack 7 and compressed `weapons.bin.br` (7,242,114 bytes) with Brotli in generic mode, quality 9, lgwin 22, using the raw bundle length as the size hint.

## Reproduce and verify

1. Download the prior release with `gh release download pack-7 --dir <pack-7-folder>`.
2. Run `node tools/build-pack.mjs --src <game>/public --sources <game>/scripts/miniatures/sources.json --tag pack-8 --out <empty-folder> --reuse <pack-7-folder>`.
3. Run `node tools/verify-pack.mjs <output> --index-sha256 5892968833c2f7e2663f92acefb06ed234b086f3156273a43c9f8c33ced97dcc --compare <game>/public`. All 3,706 members matched the build inputs. Brotli output can vary between Node versions, so use the recorded Node version to reproduce the index hash.
4. Run `node tools/check-packs.mjs` to compare the committed indexes with their manifests.
