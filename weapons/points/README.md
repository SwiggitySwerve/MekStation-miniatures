# Connection points

A connection point is a place on an unarmed body where a weapon can stand, with the weapon shapes that were measured to stand well there. MekStation keeps the finished points in `src/components/gameplay/miniatureSwaps/points/`, one file per body. This folder holds what people decided, and [`scripts/miniatures/fitting/`](../../scripts/miniatures/fitting/) works out the rest from the models.

Mortars stand on a deck or face forward or aft. Their tubes must point up. The finder leaves them off side and underside points, where the deck pad would turn them sideways or upside down.

- `approved.json`: the points made for the stock weapons of 101 bodies, with the shapes a reviewer approved for each. They always stay. The other bodies have none: `find` then measures all their points, and prefers the places people chose on those 101, such as arm guns near the hand.
- `fixes/<mech>.json`: a reviewer's corrections, all optional.

```json
{
  "reject": [[-12.9, 8.9, 42.1]],
  "add": [
    {
      "location": "Left Torso",
      "face": "top",
      "origin": [-8, -8.6, 50.9],
      "normal": [0.04, -0.01, 1]
    }
  ],
  "forbid": [{ "at": [-8, -8.6, 50.9], "shapes": ["shape-id"] }],
  "prefer": [{ "at": [-8, -8.6, 50.9], "shapes": ["shape-id"] }]
}
```

- `reject`: no added point within 1.2 of this place.
- `add`: a place to try first. `face` is `front`, `top`, `bottom`, `left` or `right`. `normal` is only needed on a slope. `"rear": true` is for a rear gun. Its weapons are measured like all others, so a bad place gets none.
- `forbid`, `prefer`: shapes to leave out of the point within 0.5 of this place, or to put first for their weapon style. If a finished point already shows the preferred shape first for that style, its other shapes keep their order. Copy the place from the point's `origin`.

Lengths are body units: x is the mech's own right, y is forward and z is up. All corrections name places, because the names of added points (`left-torso-x1`) can change with each correction. Look again after a `forbid`: another point can be chosen instead.

## Give a body its weapons

Set up the [harness](../../README.md#model-tools-harness) and fetch the models. Every tool takes mech names such as `marauder`. Without a name `find` takes the 101 approved bodies, and the others all bodies with points. They work on four bodies at a time, or `--jobs`.

```sh
T=scripts/miniatures/fitting
node harness/run.mjs tool $T/find.ts  --out ../found crusader zeus
node harness/run.mjs tool $T/check.ts --from ../found
node harness/run.mjs tool $T/draw.ts  --from ../found --out ../pictures
node harness/run.mjs tool $T/draw.ts  --from ../found --out ../pictures-swaps --show swaps
node harness/run.mjs tool $T/merge.ts --from ../found --out ../for-the-game
```

Paths are relative to `app/`, which must stay clean, so keep the output outside it.

1. `find` adds the fewest points that show the weapons of all stock designs. Then it adds up to two per place for weapons a player swaps in. A body that is in the game already keeps its points, and only gets what they lack. `--keep none` starts again. New arm guns go near the hand, and chest and head guns in the middle and off the window frames.
2. `check` tries every stock design, every shape a player can pick, and 28 weapon types in place of each weapon of one design. It fails when a pick changes another weapon or runs into one. It lists weapons that are not shown.
3. `draw` makes pictures. Orange weapons stand on approved points and pink ones on added points. Look at every page. A gun must sit on armor or in a hand, belong to its location, look ahead, and leave the cockpit clear. Never shrink a gun to make it fit: add a point instead.
4. Correct what is wrong in `fixes/`, and repeat with `--keep none` for bodies that are in the game. That finds all their points anew, so look at every page again: the finder may have changed since.
5. `merge` writes the points of these bodies and the three lists that name all bodies with points. The files have the paths of MekStation's repository, so copy the folder over a checkout of it and run its formatter there. Points alone need no new model pack.

A new shape goes at the end of the list of shapes, because each point names its shapes by their place in it.
