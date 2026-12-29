# Pack 4 build record

Built on Windows on 2026-12-29 UTC with Node v26.15.1. The gallery adds 126 original unarmed models, one board mesh, one studio mesh and one preview per model. All 2,019 files in pack 3 have their previous lengths and SHA-256 values. The 42 existing mounts are unchanged.

## Inputs

The game build used MekStation at `076ae822e533f28feb98d72baf7e1030777b9730` plus the matching `feat/pack-4-classics` converter and recipes. The hashes below identify the exact inputs independently of the merge.

| Input | SHA-256 |
| --- | --- |
| `scripts/miniatures/sources.json` | `5c954a486c81591894470effd3aee31786dd5de0ba5ebffda84544eb2a0d1f78` |
| `gallery-manifest.json` | `c3efa02ec26b6c3ebc42228e448c7e4c3b76326c10d9f49347e79cb1db08425b` |
| `mounts-manifest.json` | `5c8273871d6de74711df6f85273a3fb930c48030a7a0c3c84d8230f0c743cdaf` |
| `index.json` (531,636 bytes) | `c01337d9b3ad3ebcbe14fab4ee6ca8df9233199600c5fc5c32905172740fed0b` |

The 292 Brotli bundles contain 2,397 members. They occupy 888,539,046 bytes compressed and 1,983,299,738 bytes after decompression. The builder used generic mode, quality 9, lgwin 22 and each uncompressed length as its size hint.

## Reproduce and verify

1. For each `bodies/<slug>/armor.json`, rebuild with the Sculta version and binary hash recorded in `parts.json`. Run `node tools/build-body.mjs <slug> --sculta <path> --check`. The check matched all 126 STLs and part lists.
2. In the matching game checkout with pack 3 installed, build the 126 new IDs using `node --import tsx scripts/miniatures/build.ts --models <comma-separated-ids> <path-to-bodies>`. The new IDs are the recipes with `stockArmor`. Run `npm run miniatures:body-cuts -- --check` and `npm run miniatures:verify` against the completed game files.
3. From this repository run `node tools/build-pack.mjs --src <game>/public --sources <game>/scripts/miniatures/sources.json --tag pack-4 --out <empty-folder>`.
4. Follow the [bundle reuse procedure](../pack-3/BUILD.md#steps) with pack 3 as the old folder and pack 4 as the new folder. Verify pack 3 using its committed index before copying. Of 165 unchanged bundles, eight compressed differently on this machine and were replaced with their published bytes. The thumbnails and 31 gallery bundles gained members and 95 gallery bundles are new.
5. Run `node tools/verify-pack.mjs <output> --index-sha256 c01337d9b3ad3ebcbe14fab4ee6ca8df9233199600c5fc5c32905172740fed0b --compare <game>/public`. The local comparison matched all 2,397 files. Check the committed manifests and indexes with `node tools/check-packs.mjs`.
