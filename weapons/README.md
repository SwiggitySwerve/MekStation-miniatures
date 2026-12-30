# Weapon shapes

MekStation draws a design's weapons on its unarmed bodies. Each weapon is a model of its own, and a weapon type has several shapes, so that a gun on an arm can look different from one on a shoulder. `pack-7` holds 164 of them.

- `<id>.sculta` is the source of the shape `<id>`: a script for [Sculta](https://github.com/wrong-nebula/sculta) 0.5.0, read after the shared definitions in [`library/armor/`](../library/armor/) in filename order. +Y points to the viewer, Z is up, and the back of the weapon lies near Y 0. An output's name starts with its paint: `armor_`, `trim_`, `metal_`, `dark_`, `glass_` or `glow_`.
- `housings.json` lists the eight boxed launchers. Such a shape has no source of its own: it is the named launcher face with a plain housing and a short neck behind it.

`sourceHash` in a pack's `weapons-manifest.json` is the SHA-256 of the source file. A test compares the two, so a changed source needs a new pack. The hash does not cover the shared definitions: a change there can alter a shape as well. For a boxed launcher it is the hash of its finished parts.

[`points/`](points/README.md) holds the places on each body where weapons stand, and says how to give a body its weapons. The tools that turn a source into the two GLB files are not in this repository yet.

The shapes are MekStation's own work under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). See [LICENSE.md](../LICENSE.md#weapon-shapes).
