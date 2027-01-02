# Pack 11 build record

Built on 2027-01-01 UTC with Node v26.15.1 on Windows. The new bodies use Sculta 0.5.0.

Pack 11 adds 294 original bodies for 638 stock designs. Each of 216 new chassis and weight profiles has a default body. The game uses 78 additional layouts for 122 of those designs. Each new body contributes a board mesh, a studio mesh and a preview. Land-Air Mechs use walking form.

The full gallery covers 4,263 stock designs across 754 profiles, with 1,471 gallery models and 861 unarmed bodies. The 42 prepared mounts and 181 weapon shapes keep their earlier files. The game stores weapon placements separately and keeps the earlier placements unchanged. See [credits](../../CREDITS.md) and [body licences](../../LICENSE.md#body-sources).

## Inputs and outputs

The builder reused 542 bundles from Pack 10. It compressed the 216 new gallery bundles and the combined preview bundle with Brotli in generic mode, quality 9 and lgwin 22, using each uncompressed length as the size hint. Limiting simultaneous preview reads keeps the file count within the worker limit.

| File | SHA-256 |
| --- | --- |
| MekStation `scripts/miniatures/sources.json` at build time | `3a0f38365110325feae7ab328b468256af34dc9ddcd90406aa839cea16648751` |
| MekStation `scripts/miniatures/sources.json` after formatting | `12c28511b5dca2263a97434aafa089a082be0c839d086cd865631ddbb25e40f9` |
| `gallery-manifest.json` | `9fc9d881f01dfd7922e671d3d0d9dd64905d2d63e94ae128c51bc085cf75732e` |
| `mounts-manifest.json` | `5c8273871d6de74711df6f85273a3fb930c48030a7a0c3c84d8230f0c743cdaf` |
| `weapons-manifest.json` | `63cc7b39dbf788f562dc694143fdfbf44c60d663c20fede6461d5afe5edeff8e` |
| `index.json` | `231356ef66f3e2a98364f39b3512046d73ddbc4ae2b932bfc4b5c0ed0ffcbeab` |
| `CREDITS.md` | `da7f1c14a6dbe5bcc46b01952c8b4d241348d7cc78ac1eac40a68cda7491c69c` |

The game formatter preserved all catalog values and their order. The converter reproduced all 294 additions from the formatted catalog. The release manifests match the game's public copies byte for byte.

The index is 1,136,428 bytes. The 759 format 3 bundles hold 4,901 files totaling 1,135,547,703 compressed bytes and 2,941,038,872 raw bytes. The verifier extracted and compared every member. A local upgrade from Pack 10 kept all 4,019 earlier files and read 217 bundles (81,450,876 bytes) to install 882 new files. Repeating the fetch transferred no bundles and wrote no files.

## Reproduce locally

Use the matching game assets and source list, a local copy of Pack 10 and an empty output directory. Run the commands from the model repository. Node versions can produce different compressed bytes.

```sh
node tools/build-pack.mjs --src <game>/public --sources <game>/scripts/miniatures/sources.json --tag pack-11 --out <output> --reuse <pack-10> --concurrency 2
node tools/verify-pack.mjs <output> --compare <game>/public
node tools/check-packs.mjs
```

For a copy downloaded from the release, check the published index hash as well. Replace the path placeholders with your local directories before running these commands.

```sh
node tools/verify-pack.mjs <download> --index-sha256 231356ef66f3e2a98364f39b3512046d73ddbc4ae2b932bfc4b5c0ed0ffcbeab --compare <game>/public
```
