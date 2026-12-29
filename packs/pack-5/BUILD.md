# Pack 5 build record

Built on Windows on 2026-12-29 UTC with Node v26.15.1. The release adds 305 unarmed profiles and revises eight existing models. The 915 new files and 24 revised files contain only board meshes, studio meshes and previews. All other 2,373 files match pack 4 byte for byte, including all 42 weapon mounts.

The revised silhouettes are Commando, Crusader, Ostroc, Ostsol, Phoenix Hawk, Spider, Stalker and Valkyrie. The 55-ton and 60-ton Griffins use separate profiles. Some stock variants share a body despite differences in cockpit or limb details.

## Inputs

The game build used the Pack 5 recipes, part lists and procedural sources in MekStation, based on `47e4cdb31511c2d11c32ab386e747ab49b98009e`. Use the game revision that pins this index. The source hashes identify the build independently of the merge.

| Input | SHA-256 |
| --- | --- |
| `scripts/miniatures/sources.json` | `ec285322260c053af8fd76172b9dfecb5630c0a2e39ee7d5f6a9e1b4cd318ab9` |
| `gallery-manifest.json` | `4088d85c3908b7796e8bb092b9a0f0b4c723743192b58b8d94ca0939c0b38d36` |
| `mounts-manifest.json` | `5c8273871d6de74711df6f85273a3fb930c48030a7a0c3c84d8230f0c743cdaf` |
| `index.json` (768,594 bytes) | `2ee3c57250d15aa3c77e588ce2ad203c4bc45f683a55cb3d651dc1ba039ce03f` |

The 532 bundles contain 3,312 files. They occupy 1,026,848,460 bytes compressed and 2,432,785,020 bytes after decompression. Brotli used generic mode, quality 9, lgwin 22 and each uncompressed length as its size hint.

## Reproduce and verify

1. Compare the gallery manifests for packs 4 and 5 by model ID and `sourceHash`. Select the 305 new entries and eight revised ones. For each of the 311 file-based bodies, use the Sculta version and binary hash named in `parts.json`. Run `node tools/build-body.mjs <slug> --sculta <path> --check` using the stem of the model's original STL filename. Each check matched the STL and part list.
2. In the matching game checkout, run `node --import tsx scripts/miniatures/bodies/build.ts commando <out>/Commando-COM-2D.stl` and `node --import tsx scripts/miniatures/bodies/build.ts spider <out>/Spider-SDR-5V.stl`. Both matched their recipe hashes.
3. With the previous pack installed, run `node --import tsx scripts/miniatures/build.ts --models <comma-separated-ids> <path-to-bodies> <out>` in the game. Check the results with `npm run miniatures:body-cuts -- --check` and `npm run miniatures:verify`.
4. Run `node tools/build-pack.mjs --src <game>/public --sources <game>/scripts/miniatures/sources.json --tag pack-5 --out <empty-folder>` in this repository.
5. Follow the [bundle reuse procedure](../pack-3/BUILD.md#steps) with the verified pack 4 release as the old folder and pack 5 as the new folder. Of the 218 bundles with identical members, four compressed differently and reused their published bytes. Leave bundles with changed members alone.
6. Run `node tools/verify-pack.mjs <output> --index-sha256 2ee3c57250d15aa3c77e588ce2ad203c4bc45f683a55cb3d651dc1ba039ce03f --compare <game>/public`. All 3,312 members matched. Run `node tools/check-packs.mjs` to compare every committed index with its manifests.
