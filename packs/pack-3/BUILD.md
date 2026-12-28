# pack-3 build record

- Built: 2026-12-28 on Linux, Node v22.23.5.
- Brotli: quality 9, lgwin 22, mode generic, size hint set to each raw bundle's length, as for `pack-2`.
- Source: MekStation commit `115742b560`: `public/miniatures/`, `public/miniature-mounts/` and `scripts/miniatures/sources.json`.
  - `gallery-manifest.json` SHA-256 `3c20e2cc3a77ab667cb0352d7d735c3015ddd299d83fd7e427104038484a083b`.
  - `mounts-manifest.json` SHA-256 `5c8273871d6de74711df6f85273a3fb930c48030a7a0c3c84d8230f0c743cdaf`, the same as `pack-2`.
- Result: 195 bundles holding 2,013 files. 820,493,984 bytes to download, 1,768,382,980 bytes decompressed (46.4%).
- `index.json`: 433,381 bytes, SHA-256 `3053b4562360eee122f3380c9a59c05e035bed2bbc6ab1710f2c6253c1a1ba09`.

Compared with `pack-2` there are 18 new gallery bundles, and two bundles hold other files: the thumbnails, and `gallery.centurion-cn9-a`, which now also holds `centurion-original`. The other 175 are the `pack-2` assets byte for byte.

The Awesome and Banshee bodies are not in this pack. A MekStation checkout that has their files for local tests needs them left out of the source folder.

## Steps

1. Put `miniatures/` and `miniature-mounts/` into one source folder, with no file that the manifests do not name.
2. Build:

   ```sh
   node tools/build-pack.mjs --src <source folder> --sources <MekStation>/scripts/miniatures/sources.json --tag pack-3 --out <out>
   ```

3. **Reuse the `pack-2` assets.** `build-pack.mjs` alone does not give the index hash above: under another Node version, unchanged bundles can compress to other bytes (11 did here). Save the script below as `reuse-pack2.mjs` in this repository's root and run it, so that every bundle with the same members is the published `pack-2` asset and `index.json` says so.

   ```sh
   gh release download pack-2 --dir <pack-2 folder>
   node reuse-pack2.mjs <pack-2 folder> <out>
   ```

   ```js
   // Replaces every pack-3 bundle whose members equal a pack-2 bundle with the pack-2 asset bytes.
   import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
   import { join, resolve } from 'node:path';
   import { createHash } from 'node:crypto';
   const [oldDir, newDir] = process.argv.slice(2).map((p) => resolve(p));
   const lib = await import(new URL('./tools/lib/index-file.mjs', import.meta.url));
   const load = (dir) => JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
   const before = load(oldDir), next = load(newDir);
   const old = new Map(lib.bundlesOf(before).map((b) => [b.name, b]));
   let copied = 0, same = 0;
   const all = [next.thumbnails, ...next.gallery, ...next.mounts];
   for (const b of all) {
     const prev = old.get(b.name);
     if (!prev || JSON.stringify(prev.files) !== JSON.stringify(b.files)) continue;
     same++;
     if (prev.sha256 === b.sha256) continue;
     copyFileSync(join(oldDir, b.name), join(newDir, b.name));
     b.bytes = prev.bytes;
     b.sha256 = prev.sha256;
     copied++;
   }
   const text = lib.serializeIndex(lib.validateIndex(next));
   writeFileSync(join(newDir, 'index.json'), text);
   const sum = lib.bundlesOf(next).reduce((n, b) => n + b.bytes, 0);
   console.log({ same, copied, bundles: all.length, download: sum, indexBytes: Buffer.byteLength(text), indexSha256: createHash('sha256').update(text).digest('hex') });
   ```

4. Verify against the source folder, and check the committed copies:

   ```sh
   node tools/verify-pack.mjs <out> --compare <source folder>
   node tools/check-packs.mjs
   ```
