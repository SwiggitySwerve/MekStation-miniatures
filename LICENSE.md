# Licensing

## Models

The model files in this project's releases (binary glTF `.glb` files and `.webp` previews) are not covered by the GPL or any other licence that applies to MekStation. The GPL and MekStation's other terms do not apply to them.

Each model keeps the licence of its source. The source licences for the released packs are listed in [CREDITS.md](CREDITS.md), together with the title, author, listing link, model ids and any note. Packs 1 and 2 cover 184 sources by 26 authors and 652 models: 610 gallery models and 42 weapon-mount models. Pack 3 covers 203 sources by 28 authors and 671 models: 629 gallery models and 42 weapon-mount models.

### Body sources

MekStation’s original bodies in `bodies/` are licensed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Credit them as “MekStation” with a link to this repository.

Adapted bodies retain their source terms and credits. The linked source records describe the changes and identify the required inputs. The original downloads are not distributed here.

- **Cicada CDA-2A** uses [Cicada 3M for Battletech by JediMaveriC](https://makerworld.com/en/models/2116719). The listing credits olve3dtlac with the original design and reports written permission for JediMaveriC’s adaptation. It lists BY-NC-SA without a version. MekStation joined the hull, removed print connectors and weapons, reposed the legs and rebuilt details including the shields, windows and laser seats. [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) applies to MekStation’s changes. See the [source record](bodies/cicada/adaptation.json).

- **Awesome AWS-8Q** uses portions of the [Awesome AWS-9Q by BroncoEndoSteed](https://makerworld.com/en/models/1917958). The source is credited under CC BY-NC with no version specified. MekStation retained and reshaped the calf, sole, waist ring and rear hatch. Both original arms, credited to Thunderhead_Studio, are excluded. MekStation built new arms, head, hull, hips and guards, changed the stance, removed the weapons and simplified the body for tabletop use. [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) applies to MekStation’s changes. See the [source record](bodies/awesome/adaptation.json).

- **Banshee BNC-3E** uses [Banshee (BNC-3E) for Battletech by BroncoEndoSteed](https://makerworld.com/en/models/2449074). The listing specifies BY-NC-SA without a version. MekStation omitted the base and original hands, removed the weapons, separated the armor, reposed the limbs and built new forearms, fists, face, vents and weapon seats. [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) applies to MekStation’s changes. See the [source record](bodies/banshee/adaptation.json).

A creator's license does not determine rights to an underlying design.

## Changes made

The manifests of the released packs describe the changes to the adapted models.

> MekStation adaptation. Print bases removed where present. Reoriented, scaled, simplified, split for posing, shaded, painted and converted to binary glTF with a rendered preview. Each adaptation retains the source terms.

## Licences in use

Model counts include gallery and weapon-mount models. Pack-1 and pack-2 hold the same models.

| Licence | Sources, packs 1 and 2 | Models, packs 1 and 2 | Sources, pack 3 | Models, pack 3 |
| --- | --- | --- | --- | --- |
| [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) | 147 | 599 | 166 | 618 |
| [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 22 | 28 | 22 | 28 |
| [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) | 7 | 11 | 7 | 11 |
| [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) | 7 | 13 | 7 | 13 |
| [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 1 | 1 | 1 | 1 |

The 19 sources that pack 3 adds are 18 bodies modelled by MekStation and the Cicada. For the Cicada, CC BY-NC-SA 4.0 covers MekStation's changes only.

### CC BY-NC-SA 4.0

- Credit the creator, link the licence and indicate that the model was changed.
- Use it for non-commercial purposes only.
- Share adaptations under the same licence or a compatible one.

### CC BY 4.0

- Credit the creator, link the licence and indicate that the model was changed.

### CC BY-SA 3.0

- Credit the creator, link the licence and indicate that the model was changed.
- Share adaptations under the same licence or a compatible one.

### CC BY-NC 4.0

- Credit the creator, link the licence and indicate that the model was changed.
- Use it for non-commercial purposes only.

### CC0 1.0

- No conditions. Credit is still listed in CREDITS.md.

Where a pack mixes licences, use only the models whose terms fit your use. Preserve any attribution, noncommercial and share-alike obligations. The full licence texts at the links above are the authority.

## Tooling

The scripts in `tools/`, the tests in `test/`, the harness in `harness/` and the GitHub Actions workflow are licensed under GPL-3.0-or-later, like MekStation's code. So are the configuration files: `app.pin`, `package.json`, `package-lock.json`, `jest.config.js`, `tsconfig.json`, `.gitignore` and `.gitattributes`. They are separate from the models and do not change the model licences.

The `app/` folder that the harness uses is a separate MekStation checkout. It is not part of this repository and keeps MekStation's own licence terms. The npm packages that `npm ci` installs keep their own licences.

## BattleTech intellectual property

MechWarrior, BattleMech, 'Mech, and AeroTech are registered trademarks of The Topps Company, Inc. All Rights Reserved.

Catalyst Game Labs and the Catalyst Game Labs logo are trademarks of InMediaRes Productions, LLC.

The BattleTech name for electronic games is a trademark of Microsoft Corporation.

This project was created under Microsoft's "Game Content Usage Rules" for electronic BattleTech games, and is not endorsed by or affiliated with Microsoft.

This project is an unofficial, fan-created tool and is not affiliated with, endorsed by, or licensed by Microsoft Corporation, The Topps Company, Inc., or Catalyst Game Labs.
