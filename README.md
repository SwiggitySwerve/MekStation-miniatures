# MekStation miniatures

This repository publishes the 3D miniature files that [MekStation](https://github.com/SwiggitySwerve/MekStation) shows for its units. MekStation is an unofficial, fan-made BattleTech tool.

The miniatures are fan art. They include original MekStation bodies and weapons and adaptations of community prints. Each adaptation retains its source terms. This project is not affiliated with the holders of the BattleTech trademarks. See [LICENSE.md](LICENSE.md) for the licences and the trademark notice, and [CREDITS.md](CREDITS.md) for the creators.

MekStation downloads the binary glTF models and WebP previews separately to keep the game repository and installer small. Pack 11 contains 3,388 GLB files (2,917.2 MB) and 1,513 WebP files (23.8 MB).

The GLB and WebP files are release assets. Git contains the model sources and built body STLs described in [Bodies](#bodies), and the sources of the [weapon shapes](weapons/README.md).

## What is in a release

| Release | Format | Download | Use |
| --- | --- | --- | --- |
| `pack-11` | 3, Brotli | 1,136 MB | Current |
| `pack-10` | 3, Brotli | 1,073 MB | Kept for MekStation versions that pin it |
| `pack-9` | 3, Brotli | 1,039 MB | Kept for MekStation versions that pin it |
| `pack-8` | 3, Brotli | 1,039 MB | Kept for MekStation versions that pin it |
| `pack-7` | 3, Brotli | 1,039 MB | Kept for MekStation versions that pin it |
| `pack-6` | 2, Brotli | 1,032 MB | Kept for MekStation versions that pin it |
| `pack-5` | 2, Brotli | 1,027 MB | Kept for MekStation versions that pin it |
| `pack-4` | 2, Brotli | 889 MB | Kept for MekStation versions that pin it |
| `pack-3` | 2, Brotli | 822 MB | Kept for MekStation versions that pin it |
| `pack-2` | 2, Brotli | 804 MB | Kept for MekStation versions that pin it |
| `pack-1` | 1, plain | 1,728 MB | Kept for MekStation versions that pin it |

`pack-1` and `pack-2` hold the same 1,956 files. `pack-3` holds 2,019: those, and a board model, a studio model and a preview for each of 21 new gallery models (20 bodies modelled by MekStation, and the Cicada adaptation). `pack-4` preserves all 2,019 files and adds 126 original unarmed bodies with two mesh levels and a preview each. The 2,397 files cover 757 gallery models and 42 existing weapon mounts.

`pack-5` adds 305 unarmed bodies and revises eight silhouettes. Its 1,062 gallery models include 452 unarmed body profiles covering 3,316 stock designs. Some variants share a body despite differences in cockpit or limb details. All 42 existing weapon mounts remain available.

`pack-6` adds 12 unarmed industrial bodies and revises 18 silhouettes. Its 1,074 gallery models include 464 unarmed body profiles covering 3,382 stock designs. The 42 weapon mounts are unchanged.

`pack-7` adds 164 weapon shapes for the unarmed bodies, each as a board and a studio mesh without a preview. The files of `pack-6` are all unchanged, so a reader that has them downloads one bundle of 6.6 MB.

`pack-8` adds 15 shapes for six Arrow IV launchers, five artillery guns, two Mech Mortars and two Small Pulse Lasers. It keeps the first 164 shapes in order and lists all 464 unarmed bodies. A complete `pack-7` installation needs only one updated bundle, `weapons.bin.br` (7.2 MB).

`pack-9` adds a raised AC/2 and a Medium Pulse Laser turret for the rear head mount on the Archer ARC-6S and ARC-7S. The barrels clear the rear deck. All 179 earlier shapes keep their indices. A complete `pack-8` installation needs only the updated weapons bundle (7.32 MB).

[Pack 10](packs/pack-10/BUILD.md) adds swappable bodies for the 74 remaining gallery profiles with fixed prints. It covers 243 stock designs. Each profile gets a shared body, and 50 designs use one of 29 alternate arm or cockpit layouts. Existing adapted models remain selectable by name. The 309 new files replace no earlier files. A complete Pack 9 installation needs 75 bundles (359.8 MB).

[Pack 11](packs/pack-11/BUILD.md) adds 294 original bodies for 638 more Workshop designs. The 216 new chassis and weight profiles include 78 alternate layouts used by 122 designs. Across all 4,263 stock designs, 172 designs use alternate layouts. MekStation stores weapon placements separately. Players can choose alternate housings at some points. Some earlier models and replacement weapons have limited clearance and can overlap nearby parts. Land-Air Mechs appear in walking form. A complete Pack 10 installation keeps all 4,019 files and downloads 217 bundles (81.5 MB) to add 882 files.

Check the [published releases](https://github.com/SwiggitySwerve/MekStation-miniatures/releases) for available downloads. A build record can appear here before its upload finishes. MekStation selects the compatible pack using its pin.

- `thumbnails.bin.br`: every gallery `<id>.webp` in manifest order, then every mount `<id>.webp`. Fetch it first; the previews let the app show every model before the meshes arrive.
- `gallery.<referenceId>.bin.br`: one per gallery profile (754). For each model in manifest order, `<id>.board.glb` then `<id>.studio.glb`. All models and alternate layouts for the same profile share a bundle.
- `mounts.<baseId>.bin.br`: one per prepared weapon-mount base (3 today), with the same member order.
- `weapons.bin.br` (format 3): for each weapon shape in manifest order, `<id>.board.glb` then `<id>.studio.glb`.
- `index.json`, `gallery-manifest.json`, `mounts-manifest.json`, `weapons-manifest.json` (format 3) and `CREDITS.md`, uncompressed. The manifests are byte-for-byte copies of MekStation's at the release. MekStation keeps the connection points in `src/components/gameplay/miniatureSwaps/points/` and may change them without a new pack; the shapes and their files stay the same.

A raw bundle is its member files joined end to end in index order, with no header and no padding. From format 2 on, each asset is the Brotli stream of the raw bundle. `index.json` is grouped the same way as the assets:

```json
{
  "version": 3,
  "tag": "pack-11",
  "encoding": "br",
  "thumbnails": { "name": "thumbnails.bin.br", "bytes": 0, "sha256": "...", "rawBytes": 0, "files": [] },
  "gallery": [{ "referenceId": "antlion-lk-3d", "name": "gallery.antlion-lk-3d.bin.br", "bytes": 0, "sha256": "...", "rawBytes": 0, "files": [] }],
  "mounts": [{ "baseId": "panther-alley-cat-1", "name": "mounts.panther-alley-cat-1.bin.br", "bytes": 0, "sha256": "...", "rawBytes": 0, "files": [] }],
  "weapons": { "name": "weapons.bin.br", "bytes": 0, "sha256": "...", "rawBytes": 0, "files": [] }
}
```

`bytes` and `sha256` describe the downloaded asset. `rawBytes` is its decompressed length, the sum of its members. Each entry in `files` is `{ "path", "bytes", "sha256" }`, with `path` relative to MekStation's `public/`. The objects carry exactly these keys; adding a key means a new format version.

A reader:

1. Downloads `thumbnails.bin.br` first, then the other bundles a few at a time. Four parallel downloads ran about four times faster than one at a time.
2. Checks each asset's `bytes` and `sha256`.
3. Decompresses it with the output capped at `rawBytes`, for example `zlib.brotliDecompressSync(buf, { maxOutputLength: rawBytes })` in Node, and checks the length.
4. Cuts the result by member `bytes` and checks each member's `sha256`.

Decompress in Node or Electron's main process. A browser's `DecompressionStream` does not reliably accept Brotli, so do not build a browser-only reader for these formats.

Format 2 (`pack-2` to `pack-6`) is the same without `weapons`.

Format 1 (`pack-1`) is the same without compression: assets are `gallery-<referenceId>.bin`, `mounts-<baseId>.bin` and `thumbnails.bin`, and `index.json` has one `bundles` list in that order, without `encoding` or `rawBytes`.

## How MekStation uses it

MekStation keeps a small pin: a release tag and the SHA-256 of `index.json`. A fetch command downloads the bundles named in the index, checks the hashes and writes the files into `public/miniatures/`, `public/miniature-mounts/` and `public/miniature-weapons/`.

Download URLs have this form:

```
https://github.com/SwiggitySwerve/MekStation-miniatures/releases/download/<tag>/<asset name>
```

Old releases stay, so older MekStation versions keep working.

## Check a download

By hand, hash each downloaded bundle and compare the result with its `sha256` in `index.json`:

```sh
sha256sum *.bin.br
certutil -hashfile <file> SHA256   # Windows
```

With the verify tool, pass a local folder or a base URL:

```sh
node tools/verify-pack.mjs https://github.com/SwiggitySwerve/MekStation-miniatures/releases/download/pack-11 --index-sha256 231356ef66f3e2a98364f39b3512046d73ddbc4ae2b932bfc4b5c0ed0ffcbeab
```

The tool reads every format. It first checks that `index.json` is exactly what the manifest copies describe. It then reads every bundle, checks its size and SHA-256, decompresses it within `rawBytes`, cuts it into members and checks every member. A failed download is retried three times. Options:

- `--index-sha256 <hex>` refuses an `index.json` with a different hash, for example the one in MekStation's pin.
- `--extract <dir>` writes every member file out.
- `--compare <dir>` compares every member with the file at the same path under that folder, for example MekStation's `public/`.

## Repository layout

- The build tool generates [CREDITS.md](CREDITS.md) from the source records. Pack 11 includes 860 MekStation models from 860 sources, 653 adaptations from 185 other sources and 181 MekStation weapon shapes.
- `bodies/<mech>/` holds a body and the instructions for rebuilding it. See [Bodies](#bodies).
- `weapons/` holds the source of each weapon shape. See its [README](weapons/README.md).
- `weapons/points/`: the approved places on each body where weapons stand. See its [README](weapons/points/README.md).
- `scripts/miniatures/fitting/`: finds, checks and draws those places.
- `tools/build-body.mjs`: builds and checks a body.
- `packs/<tag>/`: the committed `index.json` and the manifest copies of each release, so git records what it contains. See the [build record for pack 11](packs/pack-11/BUILD.md) for the inputs, settings and verification steps. Bundles are never committed.
- `tools/check-packs.mjs`: checks every committed `packs/<tag>/index.json` against its manifest copies.
- `tools/build-pack.mjs`: builds a pack.
- `tools/verify-pack.mjs`: checks a pack.
- `tools/lib/`: the bundle plan, the `index.json` format and the credits generator shared by both tools.
- `test/`: `node:test` tests for the tools, using small made-up files.
- `harness/`: runs the model tools and their tests against a MekStation checkout. See [Model tools harness](#model-tools-harness).
- `app.pin`: the full SHA of that MekStation commit.
- `package.json`, `package-lock.json`, `jest.config.js`, `tsconfig.json`: the harness's configuration.
- `.github/workflows/test.yml`: runs the tests and the harness on every push and pull request.
- `.github/workflows/hosted-model-tests.yml`: runs MekStation's slow model tests on GitHub's machines. See [Hosted model tests](#hosted-model-tests).

## Bodies

Each folder in `bodies/` holds an original MekStation model or an adaptation of a credited print. The files used for both kinds of body are listed below.

- `*.sculta`: the shape, as scripts for [Sculta](https://github.com/wrong-nebula/sculta), a separate modelling program under GPL-3.0. It is only used as a tool: neither the program nor its code is in this repository.
- `<mech>.stl`: the built body, one binary STL with every part one after the other. It faces +Y, stands on z 0 and is 100 high.
- `parts.json`: the SHA-256 of the STL, the version and SHA-256 of the Sculta program that built it, and the name and triangle count of every part in order.

Some bodies include `build.json` with a positive `weldDistance` in source units. Before scaling, the builder replaces a corner with the first earlier corner in the same part closer than that distance. It drops collapsed triangles and pairs that fold flat against an edge of the solid. This removes slivers along narrow bevels without joining parts that must move separately. Bodies without this setting retain the original corners.

An original body with concave faces can also set `"triangulation": "quality"` alongside `weldDistance`. This clips convex ears from each polygon before welding. After welding, it can swap the shared diagonal of two nearly coplanar triangles to widen a thin bevel face. It keeps the boundary vertices fixed. Omitting the option preserves the original triangle fans. Print adaptations control their own triangulation in the assembly script.

For an original body assembled from separate binary STL parts, set `"assembly": "stl-parts"` alongside `weldDistance`. The builder rounds each coordinate to a 32-bit float before scaling and sorts the parts by filename, including the `.stl` suffix. This reproduces the intermediate files in memory. With no assembly option, the builder keeps the scene order and scales the original coordinates. Print adaptations use their assembly script.

For 443 original bodies in `pack-6`, `"library": "armor"` in `build.json` loads the shared [Sculta definitions](library/armor/) in filename order before each scene. These bodies also carry `armor.json`. It pins `parts.json`, the scale, the fixed solids, the reduction budgets for the frame and both armor plates, and the section cuts that let the game show damage. A change to the body or the reduction plan requires a matching update to the game's source hashes. Only the stock closed plates are in this release.

Install Sculta yourself, change a script, then build:

```sh
node tools/build-body.mjs valkyrie --sculta <path to the program>
node tools/build-body.mjs valkyrie --sculta <path to the program> --check
```

`--check` rebuilds the body in memory and compares it with the committed STL and part list. Ordinary tests check every STL against its part list. They do not require Sculta, Python or the original prints.

MekStation paints the body by part name. For the 294 new Pack 11 bodies, the converter reads `parts.json` next to the STL and checks it against `partsHash` in `armor.json`. The game keeps its own copies of some older part lists. Its tests read the STL from the folder named in `MEKSTATION_MINIATURE_BODIES`, for example `<this repository>/bodies`. The hosted model tests set it themselves.

### Rebuild an adapted body

An adapted body also has `adaptation.json` and `assemble.py`. The JSON records the author, source link, licence, changes and SHA-256 of each required input. `parts.json` carries the same information to MekStation. The assembly script combines the verified print geometry with the new Sculta parts. The original print files stay on your machine.

For the [Cicada](bodies/cicada/), use the five model STLs in the walking version of [JediMaveriC’s Cicada 3M for Battletech](https://makerworld.com/en/models/2116719). The base and connectors are unused. Put the extracted files together in a local folder. Their names can differ. The builder selects them by content and stops if any required hash is missing.

The verified build used Python 3.11.15 with NumPy 1.26.4, SciPy 1.17.1, trimesh 5.2.6 and fast-simplification 0.2.0. Use the Sculta version and binary hash in [parts.json](bodies/cicada/parts.json).

```sh
node tools/build-body.mjs cicada --sculta <program> --source <local-print-folder> --python <python-executable> --check
```

Leave out `--check` to write a new STL and part list after editing the recipe. Keep the [credits and licence](LICENSE.md#body-sources) with the result.

## Make a new pack

The source data comes from a MekStation checkout: `public/miniatures/`, `public/miniature-mounts/`, `public/miniature-weapons/` and `scripts/miniatures/sources.json`.

1. Build with a new tag into an empty folder:

   ```sh
   node tools/build-pack.mjs --src <dir holding the three model folders> --sources <path to sources.json> --tag pack-12 --out <empty output dir> --reuse <folder with pack-11>
   ```

   The build refuses to run if any file on disk disagrees with its manifest size or SHA-256. It writes the bundles, `index.json`, the manifest copies and `CREDITS.md` into `--out`. Format 3 is the default; `--format 2` and `--format 1` write the older layouts.

   `--reuse` takes a folder with a published pack, for example from `gh release download pack-11`. Every bundle with the same name and members keeps its published bytes.

   Brotli output can change between Node versions, so the same files may compress to different bytes on another machine. Compare a rebuild by its decompressed members (`verify-pack.mjs --compare`), never by `.br` hashes, and record the Node version and settings the build prints in `packs/<tag>/BUILD.md`.
2. Verify the output against MekStation's `public/` folder. Every member must be identical, and the check fails if `public/` holds a file the pack lacks:

   ```sh
   node tools/verify-pack.mjs <out> --compare <MekStation>/public
   ```

3. Copy `index.json` and the manifests into `packs/<tag>/`, write its `BUILD.md`, and copy `CREDITS.md` to the repository root. Run `node tools/check-packs.mjs`.
4. Commit and merge to `main`. The tag must hold this pack's `LICENSE.md`, which MekStation's desktop build reads.
5. Run `gh release create <tag> --target <merge commit>` and upload every file in the output folder.
6. Verify again against the release URL, with `--index-sha256` set to the hash of the committed `index.json`.
7. Update MekStation's pin to the new tag and hash.

Never replace the assets of a published release. Make a new tag instead, so existing pins stay valid.

## Run the tests

```sh
node --test "test/*.test.mjs"
```

This needs Node 22 or later. There is nothing to install: the pack tools and their tests use only Node built-ins. A GitHub Actions workflow runs the tests.

## Model tools harness

The weapon fitting tools are in `scripts/miniatures/fitting/`. MekStation's other model tools are due to move here, to the same `scripts/miniatures/` paths. They compile against MekStation's source, which is not copied: the harness reads it from a MekStation checkout in `app/`, at the commit in `app.pin`. `app/` is ignored by git. TypeScript, Jest and tool runs all read the `@/` folders, fallbacks included, from `app/tsconfig.json`, so code that moves inside MekStation needs only a new pin.

Two roots are kept apart. This repository is the tools root: test files, Jest, its configuration and every package come from it. `app/` is the app root: tools and tests run with it as the working directory, because they read `public/...` from there.

Set it up with Node 22.12 or later:

```sh
git clone https://github.com/SwiggitySwerve/MekStation app
git -C app checkout --detach "$(cat app.pin)"
npm ci
```

A Git worktree of an existing MekStation clone works too. A link to a checkout elsewhere does not: app code would load packages from beside it. Either way, `app/` must be at exactly the pin, have no uncommitted or untracked files, and have no `node_modules` of its own, so that only one copy of each package is loaded. The harness stops with a message otherwise.

```sh
node harness/run.mjs check   # app/, package versions, and what may be published
node harness/run.mjs fetch   # MekStation's fetcher: the released pack into app/public/
node harness/run.mjs test    # Jest on the tests of this repository
node harness/run.mjs tool harness/selftest/packSummary.ts
node --test "harness/*.test.mjs"
node node_modules/typescript7/bin/tsc -p tsconfig.json
```

To move to a newer MekStation, check its commit out in `app/` and run `repin`. It writes `app.pin`, takes MekStation's version of every package named in `package.json`, and cuts `package-lock.json` out of MekStation's lockfile. It downloads nothing. A package MekStation has dropped stops it with a message.

```sh
git -C app fetch origin && git -C app checkout --detach origin/main
node harness/repin.mjs && npm ci
```

`test` takes test files and, after `--`, Jest options. `--require-models` makes a missing model file or a skipped test fail the run. A run also fails when a test file ran no test, as the model tests do before `fetch`.

`check` fails when a tracked or new file is a print file or archive (`stl`, `3mf`, `obj`, `step`, `zip`, `7z`, `rar`; only a body's own `bodies/<mech>/<mech>.stl` is allowed), a `glb` or `webp`, holds a path into a user's home folder, or lies under `app/`. It also fails when a package version in `package.json` or `package-lock.json` differs from the pinned MekStation's, or a package in `package.json` has no lockfile entry. When you change the pin, make both files match it again.

Until the tools move here, `--proof-app-tools` runs the copies still inside `app/scripts/miniatures`, to prove the harness. Paths are then relative to `app/`:

```sh
node harness/run.mjs tool --proof-app-tools scripts/miniatures/mounts/hardpoints.ts --check
node harness/run.mjs test --proof-app-tools scripts/miniatures/__tests__/mountContract.test.ts
```

Without that flag, Jest ignores every test under `app/`.

## Licence

The models are not under MekStation's GPL. Each keeps its source's licence, as set out in [LICENSE.md](LICENSE.md) and [CREDITS.md](CREDITS.md). MekStation's own bodies and weapon shapes, those in `bodies/` and `weapons/` and those generated by [MekStation's body scripts](https://github.com/SwiggitySwerve/MekStation/tree/main/scripts/miniatures/bodies), are licensed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). The tools, tests, harness and configuration files are GPL-3.0-or-later.

MechWarrior, BattleMech, 'Mech, and AeroTech are registered trademarks of The Topps Company, Inc. The BattleTech name for electronic games is a trademark of Microsoft Corporation. This project is an unofficial, fan-created tool and is not affiliated with, endorsed by, or licensed by Microsoft Corporation, The Topps Company, Inc., or Catalyst Game Labs. The full notice is in [LICENSE.md](LICENSE.md).

## Hosted model tests

The model tests rebuild whole bodies and take hours of processor time. This runs them for any pushed MekStation commit on GitHub's machines, by default on 16 at once, which is also the most. That leaves 4 of the account's 20 jobs free:

```sh
gh workflow run hosted-model-tests.yml -f ref=<full MekStation SHA> -f files="galleryDervish* galleryHipTops"
```

`files` takes test names, names with `*`, or the groups `all`, `gallery` and `pr`. A name that matches nothing fails the run. The run passes only if every chosen file ran with the model pack present and no test failed or was skipped. Its last job prints one `RESULT hosted head=<sha> rc=0 ...` line and keeps it as the artifact `hosted-result`.

The files run with the Jest configuration in `harness/fast/`. It is MekStation's own, except that model tests without a document get a Node environment whose global object is an ordinary one. Jest's default makes every use of a name such as `Math` slow, and mesh code uses them constantly: a typical gallery file runs about twice as fast this way. A model test that needs a document fails there; add its name to `BROWSER` in `harness/fast/jest.config.cjs`. One difference to know: `window` is missing and `fetch` is Node's own, so code that chooses by `typeof window` takes its server path here and its browser path in MekStation's checks. It also works on your own computer, from any MekStation checkout:

```sh
node node_modules/jest/bin/jest.js --config <this repository>/harness/fast/jest.config.cjs --coverage=false --runTestsByPath scripts/miniatures/__tests__/<name>.test.ts
```

`harness/hosted-seconds.json` holds how long each file took with this configuration, only to share the work out evenly. An outdated number costs time, never a result. `harness/hosted-times.mjs` renews them from finished runs; its first lines say how.

So that one long file does not hold up the run, `harness/hosted-split.json` names files whose tests several machines share, with the recorded seconds of each test. Every part loads the whole file and skips the tests of the other parts. The run fails unless all parts list the same tests in the same order, no two have the same name, and each test ran in exactly one part. Add a file only if its tests don't depend on each other: each must pass without the others running first, and none may check something that the others collected. The run can't notice the second case.

Installed packages are cached by `package.json`, `package-lock.json` and Node version. The model pack is downloaded each time: restoring its 960 MB from a cache was no faster.
