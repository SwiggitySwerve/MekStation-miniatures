# Weapon shapes

MekStation draws a design's weapons on its unarmed bodies. Each weapon is a model of its own, and a weapon type has several shapes, so that a gun on an arm can look different from one on a shoulder. `pack-7` holds 164 of them.

- `<id>.sculta` is the source of the shape `<id>`: a script for [Sculta](https://github.com/wrong-nebula/sculta) 0.5.0, read after the shared definitions in [`library/armor/`](../library/armor/) in filename order. +Y points to the viewer, Z is up, and the back of the weapon lies near Y 0. An output's name starts with its paint: `armor_`, `trim_`, `metal_`, `dark_`, `glass_` or `glow_`.
- `housings.json` lists the eight boxed launchers. Such a shape has no source of its own: it is the launcher `face` with a plain housing `depth` units deep and a short neck behind it.
- `new.json` lists shapes that are in no pack yet, with their `id`, `name`, `style` and `contacts`. The game's manifest has the same facts for the released ones.

`sourceHash` in a pack's `weapons-manifest.json` is the SHA-256 of the source file. A test compares the two, so a changed source needs a new pack. The hash does not cover the shared definitions: a change there can alter a shape as well. For a boxed launcher it is the hash of its finished parts.

[`points/`](points/README.md) holds the places on each body where weapons stand, and says how to give a body its weapons.

## Build the models

You need Sculta 0.5.0 and the released pack (`node harness/run.mjs fetch`).

```sh
# Every shape in the game must come out exactly as it is there. About 20 seconds.
node harness/run.mjs tool scripts/miniatures/weapons/build.ts --sculta path/to/sculta --check
# Write the two models of some shapes, and shapes.json with their rows for the game's manifest.
node harness/run.mjs tool scripts/miniatures/weapons/build.ts --sculta path/to/sculta --out DIR ID...
```

`studio` has every triangle of the source. `board` keeps the smallest share, from 22 percent up, that leaves every part whole.

A contact is a place where the weapon touches the armor: its `back`, or its `bottom`, `left` or `right` if it can also lie on a deck or hang on a side. The builder refuses a contact with no face of the weapon within half a unit.

To add a shape:

1. Write `<id>.sculta`. Each output must be one closed solid.
2. Add its row to `new.json`, and build it with `--out`.
3. Look at both models on a body. The builder cannot tell whether a weapon looks right.
4. When a pack with the shape is out and the game lists it, remove the row from `new.json`.

The shapes are MekStation's own work under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). See [LICENSE.md](../LICENSE.md#weapon-shapes).
