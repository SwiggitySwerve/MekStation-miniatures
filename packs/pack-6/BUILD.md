# Pack 6 build record

Built on Windows on 2026-12-29 UTC with Node v26.15.1. The release adds 12 unarmed industrial profiles and revises 18 existing models. The 36 new files and 54 revised files contain only board meshes, studio meshes and previews. All other 3,258 files match pack 5 byte for byte, including all 42 weapon mounts.

The new profiles are Buster, Carbine, Crosscut, Dig King, Harvester Ant, Heavy Lifter, Inquisitor, Lumberjack, Powerman, Quasit, Scavenger and Uni. No matching full-body artwork was found for them, so their proportions are not checked against a drawing.

The revised silhouettes are Commando, Crusader, Daishi, Dragonfly, Fenris, Firestarter, Griffin (60 tons), Javelin, Koshi, Loki, Man O' War, Ostroc, Shadow Hawk, Thunderbolt, Uller, Valkyrie, Wasp and Wolverine.

## Inputs

Use the game revision that pins this index. The source hashes identify the build independently of the merge. `sources.json` was reformatted after the build with no change to its data.

| Input | SHA-256 |
| --- | --- |
| `scripts/miniatures/sources.json` | `2ff1ce2a285a73694ef8909f932b527c31a096b5b059c0055f098df100378284` |
| `gallery-manifest.json` | `ec5ae0adf20d81a6a8b2c76e1887a823a09868912053d630171f0d543adfb86a` |
| `mounts-manifest.json` | `5c8273871d6de74711df6f85273a3fb930c48030a7a0c3c84d8230f0c743cdaf` |
| `index.json` (778,265 bytes) | `62cc185c02122d7ec9fc95c568d62bed9b94f9bd4f295d60738f1691caad681c` |

The 542 bundles contain 3,348 files. They occupy 1,032,154,442 bytes compressed and 2,450,982,598 bytes after decompression. Brotli used generic mode, quality 9, lgwin 22 and each uncompressed length as its size hint.

## Reproduce and verify

1. For the 12 new and 17 of the 18 revised bodies, run `node tools/build-body.mjs <slug> --sculta <path> --check`, with the Sculta version and binary hash named in `parts.json`. Every STL and part list matched. The Commando is built in the game with `node --import tsx scripts/miniatures/bodies/build.ts commando <out>/Commando-COM-2D.stl`.
2. With pack 5 installed, run `node --import tsx scripts/miniatures/build.ts --models <comma-separated-ids> <path-to-bodies> <out>` in the game. Check the results with `npm run miniatures:body-cuts -- --check` and `npm run miniatures:verify`.
3. Run `node tools/build-pack.mjs --src <game>/public --sources <game>/scripts/miniatures/sources.json --tag pack-6 --out <empty-folder>` in this repository.
4. Follow the [bundle reuse procedure](../pack-3/BUILD.md#steps) with the published pack 5 as the old folder and pack 6 as the new folder. Of the 511 bundles with identical members, four compressed differently and reused their published bytes.
5. Run `node tools/verify-pack.mjs <output> --index-sha256 62cc185c02122d7ec9fc95c568d62bed9b94f9bd4f295d60738f1691caad681c --compare <game>/public`. All 3,348 members matched. Run `node tools/check-packs.mjs` to compare every committed index with its manifests.
