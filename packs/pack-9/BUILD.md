# Pack 9 build record

Built on Windows on 2026-12-31 UTC with Node v26.15.1 and Sculta 0.5.0. The raised AC/2 and Medium Pulse Laser each add a board mesh and a studio mesh. Their attachment pads sit on the Archer's sloping roof and the muzzle clears the rear deck.

The 179 previous weapon shapes keep their indices. All 3,706 files in pack 8 are byte-identical. The new manifest lists 181 shapes and 464 unarmed bodies. MekStation stores connection points separately.

## Inputs and outputs

Use the game revision that pins this index. The [weapon sources](../../weapons/README.md) include 173 Sculta models and eight boxed launchers built around existing shapes.

| File | SHA-256 |
| --- | --- |
| `scripts/miniatures/sources.json` | `c7def3effb421f2748d96fbd5cec1d6413be4937e3c15ce4eb1b0c7c27ad3007` |
| `gallery-manifest.json` | `ec5ae0adf20d81a6a8b2c76e1887a823a09868912053d630171f0d543adfb86a` |
| `mounts-manifest.json` | `5c8273871d6de74711df6f85273a3fb930c48030a7a0c3c84d8230f0c743cdaf` |
| `weapons-manifest.json` | `6d4b3380e645da66072028ab550d950d6d6bd858e1f598d5bb5cd7928dc5b17d` |
| `index.json` | `a7ff6b345034ba0849741177d49b9a6ecaacb1604f1cc74a855fb976c3e38e99` |
| `weapons.bin.br` | `086bb2264661e2398474fd5557b43e5d73accc34128417dfb010c668831d16fd` |

The index is 849,619 bytes. The 543 format 3 bundles hold 3,710 files totaling 1,039,475,620 compressed bytes and 2,482,697,882 raw bytes. The builder reused 542 bundles from pack 8. It compressed `weapons.bin.br` (7,321,178 bytes) with Brotli in generic mode, quality 9, lgwin 22, using the raw bundle length as the size hint.

## Reproduce and verify

1. Download the prior release with `gh release download pack-8 --dir <pack-8-folder>`.
2. Run `node tools/build-pack.mjs --src <game>/public --sources <game>/scripts/miniatures/sources.json --tag pack-9 --out <empty-folder> --reuse <pack-8-folder>`.
3. Run `node tools/verify-pack.mjs <output> --index-sha256 a7ff6b345034ba0849741177d49b9a6ecaacb1604f1cc74a855fb976c3e38e99 --compare <game>/public`. All 3,710 members matched the build inputs. Use the recorded Node version to reproduce the index hash because Brotli output can vary across versions.
4. Run `node tools/check-packs.mjs` to compare the committed indexes with their manifests.
