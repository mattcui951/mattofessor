// Makes the Riot test fixture from real collected matches (which hold player data and never go in
// the repository): about 20 matches per region with every identity taken out.
//
//   node fixtures/riot/scrub.mjs <dir with kr.ndjson.gz, euw1.ndjson.gz, na1.ndjson.gz> [set.json]
//
// Writes fixtures/riot/sample.ndjson.gz (and copies set.json next to it when given). In each match
// every puuid becomes p1..p8 (the same one everywhere in that match, `metadata.participants`
// included), names, taglines, companions and missions are removed, and the match ids become fake
// ones (KR_1, EUW1_1, ...). The script then checks that no original puuid, name or match id is in
// the output and stops without writing when one is.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const PER_REGION = 20;
const here = path.dirname(fileURLToPath(import.meta.url));

export function scrubMatch(line, fakeId) {
  const m = structuredClone(line.match);
  const ids = new Map(m.info.participants.map((p, i) => [p.puuid, `p${i + 1}`]));
  m.metadata.match_id = fakeId;
  m.metadata.participants = m.metadata.participants.map((id) => ids.get(id) ?? 'p0');
  m.info.gameId = fakeId;
  m.info.matchId = fakeId;
  for (const p of m.info.participants) {
    p.puuid = ids.get(p.puuid);
    delete p.riotIdGameName;
    delete p.riotIdTagline;
    delete p.companion;
    delete p.missions;
  }
  return { region: line.region, foundVia: line.foundVia, fetchedAt: line.fetchedAt, ddPatch: line.ddPatch, match: m };
}

/** What identifies a player or a match in the inputs: the strings that must not survive. */
export function identities(lines) {
  const puuids = new Set();
  const names = new Set();
  const matchIds = new Set();
  for (const l of lines) {
    matchIds.add(l.match.metadata.match_id);
    for (const id of l.match.metadata.participants) puuids.add(id);
    for (const p of l.match.info.participants) {
      puuids.add(p.puuid);
      if ((p.riotIdGameName || '').length >= 3) names.add(p.riotIdGameName);
    }
  }
  return { puuids, names, matchIds };
}

/** The leaks in `text`: any original puuid, name (as a JSON string) or match id. */
export function leaks(text, ids) {
  const found = [];
  for (const p of ids.puuids) if (text.includes(p)) found.push('puuid');
  for (const n of ids.names) if (text.includes(JSON.stringify(n))) found.push('name');
  for (const m of ids.matchIds) if (text.includes(m)) found.push('match id');
  return found;
}

function main() {
  const dir = process.argv[2];
  if (!dir) throw new Error('usage: node fixtures/riot/scrub.mjs <dir> [set.json]');
  const all = [];
  const out = [];
  for (const region of ['kr', 'euw1', 'na1']) {
    const lines = zlib.gunzipSync(fs.readFileSync(path.join(dir, `${region}.ndjson.gz`))).toString().trim().split('\n').map((l) => JSON.parse(l));
    all.push(...lines);
    lines.slice(0, PER_REGION).forEach((l, i) => out.push(JSON.stringify(scrubMatch(l, `${region.toUpperCase()}_${i + 1}`))));
  }
  const text = out.join('\n') + '\n';
  const found = leaks(text, identities(all));
  if (found.length) throw new Error(`the scrubbed fixture still holds ${found.length} identifying strings (${[...new Set(found)].join(', ')}); not written`);
  fs.writeFileSync(path.join(here, 'sample.ndjson.gz'), zlib.gzipSync(text));
  if (process.argv[3]) fs.copyFileSync(process.argv[3], path.join(here, 'set.json'));
  console.log(`wrote ${out.length} scrubbed matches, no original puuid, name or match id in them`);
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(new URL(import.meta.url)) === fs.realpathSync(process.argv[1])) main();
