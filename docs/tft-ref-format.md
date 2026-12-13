# TFT reference file format (`<patch>/ref/<lang>.json`)

What every unit, trait, item and augment of the current set does, with its numbers, in one
language. Built by `tools/tft/ref.mjs`, published on the `tft` branch, listed in `index.json`,
read by the app for hover cards and the detail pages. Schema 1.

## Sources

- Chinese text and all numbers: Tencent's static TFT data
  (`https://game.gtimg.cn/images/lol/act/img/tft/js/{chess,race,job,equip,hex}.js`), the same
  files `tools/tft/cn.mjs` reads. It is the game's own Chinese text with the numbers filled in.
- Names in every language: Data Dragon (`tft-champion`, `tft-trait`, `tft-item`, `tft-augments`)
  for the data's version in that locale.
- Augment descriptions in every language: Data Dragon `tft-augments.json` (`description`), the
  official text. Tencent's `hex.js` `description` for zh.
- Item base stats (AD, AP, attack speed, health, armor, magic resist, mana, crit...): Riot's
  client data through CommunityDragon (`https://raw.communitydragon.org/<patch>/cdragon/tft/en_us.json`,
  `items[]`, the standard item whose `apiName` is the id with `DA_` replaced by `TFT_Item_`,
  `effects`; `TFT_Item_Component_X` also as `TFT_Item_X`, the patch's folder, else `latest`). Only
  plain stat keys are kept (`AD AP AS Health Armor MagicResist ManaRegen CritChance`). Missing match:
  no stats, no guess. CommunityDragon does not publish omnivamp, damage reduction, range or
  crit damage for items in a form that can be told from a variable of the item's text, so items
  never carry `omnivamp`, `dr`, `range` or `critDamage` (those keys exist for units, and for
  future sources); the same effects are in the item's text.
- Unit, trait and item descriptions in the other languages: Mattofessor's translations of the
  Chinese text, kept as a translation memory in `tools/tft/ref-i18n/<lang>.json` (see below).

## Languages

File names: `en`, `es`, `fr`, `ja`, `ko`, `ru`, `zh`, `zh_tw` (the app's `zh-TW` is `zh_tw`).
Data Dragon locales: en_US, es_ES, fr_FR, ja_JP, ko_KR, ru_RU, zh_CN, zh_TW.

## Shape

```jsonc
{
  "schema": 1,
  "patch": "16.24",
  "set": 19,
  "lang": "en",
  "ddVersion": "16.24.1",
  "fetchedAt": "2026-12-13T22:00:00.000Z",
  "staticVersion": "16.24",          // Tencent's chess.js version
  "translated": true,                // false for zh (Tencent's own text)
  "missing": 0,                      // texts with no translation yet (shown in Chinese)
  "units": {
    "DA_Graves19": {
      "name": "Graves",              // Data Dragon, this locale
      "cost": 4,
      "traits": ["DA_OceanSong19", "DA_Renegade19"],
      "role": "Physical fighter",    // Tencent chessRole, translated; may be ""
      "stats": {                      // numbers only; arrays are 1/2/3 stars
        "hp": [1100, 1980, 3564],
        "ad": [85, 128, 191],
        "armor": 60, "mr": 60,
        "as": 0.6, "range": 2,
        "mana": [0, 30],             // start, max
        "crit": 25, "critDamage": 140
      },
      "ability": {
        "name": "End of the Line",
        "text": "...",               // markup, see below; numbers per star as 47/70/360
        "icon": "https://game.gtimg.cn/images/lol/act/img/tft/original-image/t_graves19_spellicon.png"
      }
    }
  },
  "traits": {
    "DA_Arcanist19": {
      "name": "Arcanist",
      "kind": "class",               // origin (race.js) | class (job.js) | unique (_UniqueTrait or one step)
      "text": "...",                 // the trait's description
      "breakpoints": [ { "count": 2, "style": "bronze", "text": "..." } ]
    }
  },
  "items": {
    "DA_GuinsoosRageblade": {
      "name": "Guinsoo's Rageblade",
      "kind": "item",                // component | item | radiant | emblem | artifact | support | unique (as set.json)
      "recipe": ["DA_Component_RecurveBow", "DA_Component_NeedlesslyLargeRod"],
      "stats": { "as": 10, "ap": 10 },  // may be {}
      "text": "..."
    }
  },
  "augments": {
    "DA_AdvancedLoan": { "name": "Advanced Loan", "tier": "silver", "text": "..." }
  }
}
```

Every id is a Data Dragon id. Units are the set's (costs 1-5 and the set's special units),
traits all of race.js + job.js, items all of equip.js with `isShow` 1, augments all of hex.js
with `isShow` 1, each only when Data Dragon knows its id (a unit also needs `hero_EN_name`):
the others are skipped and counted in the build's report (`skipped`: Set 19's instruments and
other event units, emblems and duplicators Data Dragon lacks, "blind box" style augments).
Keys within each section are sorted by id (units by cost, then id).

### Stat units

| key | unit | where | example |
| --- | --- | --- | --- |
| `hp` | flat | unit (array per star), item | `[1100, 1980, 3564]`, item `150` |
| `ad` | unit: flat base attack damage per star; item: percent | unit, item | unit `[85, 128, 191]`, item `35` (+35% AD) |
| `ap` | percent | item | `10` (Needlessly Large Rod: "+10% Ability Power" in the game's text) |
| `as` | unit: attacks per second (flat); item: percent | unit `0.6`, item `10` (+10%) |
| `armor`, `mr` | flat | unit, item | `60`, `20` |
| `mana` | unit: `[start, max]`; item: flat mana regen | unit `[0, 30]`, item `1` |
| `range` | flat (hexes) | unit | `2` |
| `crit` | percent (chance) | unit, item | `25`, `35` |
| `critDamage` | percent (the total, 140 = x1.4) | unit | `140` |
| `omnivamp`, `dr` | percent | reserved, never published for items now | |

On items Riot stores AD as a
fraction (`0.35`) and the file publishes `35`: a percent, like the game's own "+35% Attack Damage".
AP on items is a percent in this set as well (Riot's `AP: 10` is the rod's "+10% Ability Power"),
unlike older sets where it was flat. Health, armor, magic resist and mana regen are flat numbers.

## Text markup

The app's `src/lib/richtext.ts` parses it (never HTML in the page). Allowed:

- `<br>` line break, `<br><br>` paragraph.
- `%i:scaleAP%`-style stat icons as in the game, kept verbatim: `scaleAP scaleAD scaleAS scaleHealth
  scaleArmor scaleMR scaleMana scaleCrit scaleRange scaleDA scaleDR scaleSV star` (damage amp,
  damage reduction, omnivamp (SV), and a star). An icon the app does not draw stays in the text as
  `%i:name%` (the app drops it).
- `<tftbold>Name</tftbold>` for a highlighted keyword (Tencent writes 【Name】). A bold word that is
  exactly a stat's abbreviation (`AD AP AS HP MR`, 【护甲】, 【魔抗】, 【暴击】) becomes the stat's icon
  instead (`scaleAD scaleAP scaleAS scaleHealth scaleArmor scaleMR scaleCrit`).
- `<row>...</row>` wrappers from Tencent's trait levels are removed; each breakpoint has its own text.
- Nothing else: other tags are stripped with their inner text kept (colour and `<TFTCurveTable>`
  markers vanish), entities decoded, whitespace collapsed, more than two `<br>` in a row cut to two.

### Trait text

Tencent writes most traits' `introduce` twice in a row, in two wordings (its own and the client's
original). The file keeps the first wording: the paragraphs are split where the two halves are most
alike (bigram similarity) and only the first half is kept when they are alike enough (0.2); when
they are not, all paragraphs are kept (a trait that really has two paragraphs stays whole). A
breakpoint's text is its `level` row without `(N)` and `<row>`, cut the same way. A trait with one
step whose row repeats the whole text has `""` as the step's text. `kind` is `unique` for a
`_UniqueTrait` id or a trait with a single step, else `origin` (race.js) or `class` (job.js).
`style` comes from `race_color_list` / `job_color_list` (`bronze silver gold prismatic unique`,
`bronze` when unknown).

### Items with one text

Tencent's item text is sometimes a copied row. A build checks it: two items (not emblems,
components or radiant versions) with exactly the same text, whose CommunityDragon texts differ,
log `::warning::items share one effect text: <ids>` and are published anyway. On 2026-12-13
Infinity Edge and Jeweled Gauntlet share "Gain Precision" and CommunityDragon's texts for both are
the same too, so it is genuine (their stats differ, and the app shows those). No warning.

## Translation memory (`tools/tft/ref-i18n/<lang>.json`)

```jsonc
{ "<sha1 of the template>": { "zh": "接下来的⟦0⟧次攻击获得⟦1⟧%攻击速度…", "t": "The next ⟦0⟧ attacks gain ⟦1⟧% Attack Speed…" } }
```

A template is the Chinese text with every number group (`47/70/360`, `125`, `0.5`) replaced by
`⟦0⟧`, `⟦1⟧`... in order, so a balance patch reuses the translation and only the numbers change,
and every name of a unit, trait, item or augment replaced by `⟪0⟫`, `⟪1⟫`... (numbered per
occurrence), so that the same sentence about two different traits is one template (all emblems are
one). A name is recognized inside `<tftbold>` (any length) or bare (3+ characters, and not
"真实伤害" (true damage), which is also a trait). The key is the sha1 of the template. A
translation keeps every `⟦n⟧`, `⟪n⟫`, `%i:...%`, `<tftbold>`, `</tftbold>` and `<br>` exactly as often
as the source (a multiset, any order), has no other tag and no em dash: `checkTranslation` in
`ref.mjs`, run by the tests on every entry. When a text is filled, `⟦n⟧` becomes the number group and
`⟪n⟫` the Data Dragon name of the Chinese name in that language. In Korean and Japanese, write the
name as a noun that takes no particle (`<tftbold>⟪0⟫</tftbold> 챔피언`).

A template with no valid entry is "missing": the file keeps the Chinese text for it (numbers and
names filled) and counts every such text in `missing`. The build prints
`::warning::TFT reference texts without a translation: ...` and never fails because of it.

```
node ref.mjs --out <dir>            build the eight files of the current patch into <dir>/<patch>/ref
node ref.mjs --missing <lang>       the missing templates of <lang> as { sha1: { zh } } on stdout
node ref.mjs --all-missing <dir>    the same for every language, into <dir>/<lang>.json
```

After a patch with a missing count: run `--all-missing`, add each `{ zh, t }` to
`ref-i18n/<lang>.json` under its key (keep the official terms of that language's client), run
`node --test` in `tools/tft` and commit.

## Publishing

`build.mjs` builds the files after `set.json` and writes them to `<patch>/ref/<lang>.json`.
`index.json` lists them on the patch entry: `"ref": { "en": { "file": "16.24/ref/en.json", "missing": 0 }, ... }`
(older patches keep their entries). A failure building them is logged as a `::warning::` and the
Chinese statistics still publish; the same patch's files from the previous run stay. The files take part in the
"did anything change" comparison.
