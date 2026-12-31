# Pack 10 build record

Built on 2026-12-31 UTC. The local pack comparison and offline upgrade passed.

Pack 10 adds 103 original unarmed models for 74 existing chassis and weight profiles. Each profile gains a default body. The game selects one of 29 alternate bodies for 50 stock designs. Together the new models support 243 stock designs previously represented by fixed prints. Each model adds a board mesh, a studio mesh and a preview.

The gallery now has 1,177 models across 538 profiles and 3,625 stock designs. The weapons manifest lists 567 unarmed models. All 181 weapon shapes and 42 prepared mounts are unchanged. MekStation keeps the attachment points separately. See [credits](../../CREDITS.md) and [body licences](../../LICENSE.md#body-sources).

## Inputs and outputs

Built on Windows with Node v26.15.1. The new body records identify Sculta 0.5.0. The builder reused 468 bundles from Pack 9 and compressed 74 gallery bundles and the preview bundle with Brotli in generic mode, quality 9, lgwin 22, using each raw bundle length as the size hint.

| File | SHA-256 |
| --- | --- |
| MekStation `scripts/miniatures/sources.json` at build time | `2a9f2f5b452887467fee174a4f9c3b40a960714100adbfa3e307f5c7c8c180ec` |
| MekStation `scripts/miniatures/sources.json` after formatting | `8a26b075b62711089f67bd649ad2cae063fc77402a9c238e237f2e9adb11c4fd` |
| `gallery-manifest.json` | `ec97de87a2735ecb9022517ce8c69f1e3eca32e1dea065cfe3108b64bca04b9e` |
| `mounts-manifest.json` | `5c8273871d6de74711df6f85273a3fb930c48030a7a0c3c84d8230f0c743cdaf` |
| `weapons-manifest.json` | `d9b17515006ffe0c970ae5e5e102df7648d0868e642d7ba660f61c5827edec7a` |
| `index.json` | `67330d5470ffb6d51ea9ec62b8e796cf348ca2c7d8c19df4639f31c3ac34ae28` |
| `CREDITS.md` | `fb576c0775f9afc23a6b53f0173ea011e210cec463c625275a83f78ab78032ba` |

The formatter changed whitespace and removed leading zeros from numeric exponents. All values are identical. Running the converter with the formatted list reproduced the gallery manifest and all 103 new models.

The index is 908,728 bytes. The 543 format 3 bundles hold 4,019 files totaling 1,073,324,804 compressed bytes and 2,625,816,424 raw bytes. All files matched the game’s public assets byte for byte.

A local upgrade from Pack 9 retained all 3,710 existing files and read 75 bundles (359,786,873 bytes) to install the 309 additions. A repeat read zero bundles and wrote zero files.

## Reproduce locally

Use the game assets and source list matching the hashes above, a complete local Pack 9 and an empty output directory. Run these commands from the model repository. Brotli output can vary by Node version.

```sh
node tools/build-pack.mjs --src <game>/public --sources <game>/scripts/miniatures/sources.json --tag pack-10 --out <output> --reuse <pack-9> --concurrency 2
node tools/verify-pack.mjs <output> --index-sha256 67330d5470ffb6d51ea9ec62b8e796cf348ca2c7d8c19df4639f31c3ac34ae28 --compare <game>/public
node tools/check-packs.mjs
```

All ten local indexes matched their manifests.
