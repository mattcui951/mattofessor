import type { FullGame, GameRow, StaticData } from './types';

export type Provider = 'ollama' | 'openai';
export type Report = { composition: string; runes: string; items: string; practice: string };
export type Turn = { question: string; answer: Report | string };
type Event = {
  type: 'CHAMPION_KILL' | 'ELITE_MONSTER_KILL';
  timestamp: number;
  killerId: number;
  victimId?: number;
  assistingParticipantIds?: number[] | null;
  monsterType?: string;
};
export type Timeline = {
  frames: {
    timestamp: number;
    participantFrames: Record<string, { totalGold: number }>;
    events: Event[];
  }[];
};
type Player = FullGame['participants'][number];

export function canReviewMatch(game: Pick<GameRow, 'queueId' | 'mapId' | 'mode' | 'remake'>, own: boolean) {
  return own && !game.remake && game.mapId === 11 && game.mode === 'CLASSIC'
    && [400, 420, 430, 440, 480, 490].includes(game.queueId);
}

function comparison(me: Player, enemies: Player[]) {
  // Only preselect an unambiguous comparison. The client can label several people as jungle.
  const smite = (p: Player) => p.spell1Id === 11 || p.spell2Id === 11;
  const candidates = enemies.filter((p) => {
    if (smite(me) || smite(p)) return smite(me) && smite(p);
    const lane = me.timeline?.lane;
    return lane && lane !== 'NONE' && lane === p.timeline?.lane && me.timeline?.role === p.timeline?.role;
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}

function percent(part: number, whole: number) {
  return whole > 0 ? Math.round((part * 1000) / whole) / 10 : null;
}

function patch(version?: string) {
  return version?.match(/^\d{1,2}\.\d{1,2}(?=\.|$)/)?.[0] ?? null;
}

// Whole-game damage from all sources. Missing categories must not become zeroes.
function damageMix(s: Player['stats']) {
  const values = [s.physicalDamageTaken, s.magicalDamageTaken, s.trueDamageTaken];
  if (!values.every((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0)) return null;
  const total = values[0] + values[1] + values[2];
  if (!total) return null;
  const [physical, magic, trueDamage] = values.map((v) => Math.round(v * 1000 / total) / 10);
  return { physical, magic, trueDamage };
}

/** Biggest change of lead over two consecutive minute intervals. Skip gaps and tiny swings. */
export function leadChange(points: { time: number; value: number }[]) {
  let best = 499;
  let change;
  for (let i = 2; i < points.length; i++) {
    const from = points[i - 2], mid = points[i - 1], to = points[i];
    if (Math.abs(mid.time - from.time - 60000) > 2500 || Math.abs(to.time - mid.time - 60000) > 2500) continue;
    const swing = Math.abs(to.value - from.value);
    if (from.value * to.value < 0 && swing > best) {
      change = { from, to };
      best = swing;
    }
  }
  return change;
}

export function clock(ms: number) {
  const s = Math.floor(ms / 1000);
  return [Math.floor(s / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':');
}

export function analyze(game: FullGame, puuid: string, timeline: Timeline | null, compareId?: number) {
  const pid = game.participantIdentities?.find((p) => puuid && p.player?.puuid === puuid)?.participantId;
  if (!pid) return null;
  const me = game.participants.find((p) => p.participantId === pid);
  if (!me || !game.gameDuration) return null;
  const allies = game.participants.filter((p) => p.teamId === me.teamId);
  const enemies = game.participants.filter((p) => p.teamId !== me.teamId);
  const rival = compareId === undefined ? comparison(me, enemies) : enemies.find((p) => p.participantId === compareId);
  const enemy = (id?: number) => enemies.find((p) => p.participantId === id);
  const teamSum = (key: string) => allies.reduce((sum, p) => sum + Number(p.stats[key] ?? 0), 0);
  const stat = (key: string) => Number(me.stats[key] ?? 0);
  const stats = {
    win: Boolean(me.stats.win),
    duration: clock(game.gameDuration * 1000),
    kills: stat('kills'),
    deaths: stat('deaths'),
    assists: stat('assists'),
    csPerMin: Math.round(((stat('totalMinionsKilled') + stat('neutralMinionsKilled')) * 600) / game.gameDuration) / 10,
    killParticipationPct: percent(stat('kills') + stat('assists'), teamSum('kills')),
    damageSharePct: percent(stat('totalDamageDealtToChampions'), teamSum('totalDamageDealtToChampions')),
  };

  const frames = timeline?.frames ?? [];
  const samples = frames.flatMap(({ timestamp, participantFrames }) => {
    const gold = (p: Player) => participantFrames[p.participantId]?.totalGold;
    // A missing participant is not a 0-gold participant.
    if (!enemies.length || !game.participants.every((p) => Number.isFinite(gold(p)))) return [];
    const total = (players: Player[]) => players.reduce((n, p) => n + gold(p), 0);
    return [{ timestamp, team: total(allies) - total(enemies), vsOpponent: rival ? gold(me) - gold(rival) : null }];
  }).sort((a, b) => a.timestamp - b.timestamp);

  const events = frames.flatMap((f) => f.events).sort((a, b) => a.timestamp - b.timestamp);
  const kills = events.filter((e) => e.type === 'CHAMPION_KILL');
  const objectives = events.filter((e) => e.type === 'ELITE_MONSTER_KILL' && enemy(e.killerId)
    && (e.monsterType === 'DRAGON' || e.monsterType === 'BARON_NASHOR'));
  const solo = kills.flatMap((e) => {
    const target = enemy(e.victimId);
    // An omitted assist list does not establish that a kill was unassisted.
    return e.killerId === pid && e.assistingParticipantIds?.length === 0 && target
      ? [{ timestamp: e.timestamp, champion: target.championId }] : [];
  });
  const participation = new Map<number, number>();
  const deaths = kills.filter((e) => e.victimId === pid).map((e) => {
    const killer = enemy(e.killerId);
    const assists = enemies.filter((p) => p !== killer && e.assistingParticipantIds?.includes(p.participantId));
    for (const p of killer ? [killer, ...assists] : assists) {
      participation.set(p.championId, (participation.get(p.championId) ?? 0) + 1);
    }
    const distance = (o: Event) => Math.abs(o.timestamp - e.timestamp);
    const objective = objectives.filter((o) => distance(o) <= 30000).sort((a, b) => distance(a) - distance(b))[0];
    const alliesDeadInPrior15s = kills.filter((k) => k.timestamp < e.timestamp && e.timestamp - k.timestamp <= 15000
      && k.victimId !== pid && allies.some((p) => p.participantId === k.victimId)).length;
    return {
      timestamp: e.timestamp, killer: killer?.championId ?? null, assists: assists.map((p) => p.championId),
      alliesDeadInPrior15s, objective,
    };
  });
  const frequent = [...participation].filter(([, count]) => count >= 2).sort((a, b) => b[1] - a[1])[0];
  const partial = !timeline || deaths.length !== stats.deaths || kills.filter((e) => e.killerId === pid).length !== stats.kills
    || samples.length < 2 || samples.length !== frames.length
    || samples.some((s, i) => i > 0 && s.timestamp - samples[i - 1].timestamp > 65000)
    || samples[0].timestamp > 65000 || samples[samples.length - 1].timestamp < game.gameDuration * 1000 - 65000;
  return {
    me, allies, enemies, rival, stats, samples, deaths, solo, frequent, partial, participation,
    matchPatch: patch(game.gameVersion), damageTakenPct: damageMix(me.stats),
  };
}

export type Review = NonNullable<ReturnType<typeof analyze>>;

/** The scoreboard stores item slots, not a shopping history. Slot 6 is the trinket. */
export function finalItemIds(p: Player) {
  return Array.from({ length: 6 }, (_, i) => Number(p.stats[`item${i}`])).filter((id) => id > 0);
}

/** This is the only projection sent to the coach. Never pass a participant object or raw timeline. */
export function coachFacts(r: Review, data: StaticData | null, selectedIndex?: number) {
  const selected = selectedIndex === undefined ? null : r.deaths[selectedIndex];
  const name = (id: number) => data?.champions[id]?.name || `#${id}`;
  const items = (p: Player) => finalItemIds(p).map((id) => data?.items[id]?.name || `#${id}`);
  const s = r.me.stats;
  const trees = data?.trees ?? [];
  const primary = trees.find((t) => t.id === s.perkPrimaryStyle);
  const secondary = trees.find((t) => t.id === s.perkSubStyle);
  const perks = trees.flatMap((t) => t.slots.flat());
  const perk = (slot: number) => perks.find((p) => p.id === s[`perk${slot}`])?.name;
  const dataPatch = patch(data?.version);
  const samePatch = dataPatch !== null && dataPatch === r.matchPatch;
  const keystones = primary?.slots[0] ?? [];
  return {
    champion: name(r.me.championId),
    ...r.stats,
    matchPatch: r.matchPatch,
    dataPatch,
    alliedChampions: r.allies.map((p) => name(p.championId)),
    enemies: r.enemies.map((p) => ({
      champion: name(p.championId), finalItems: items(p),
      damageToChampions: typeof p.stats.totalDamageDealtToChampions === 'number' ? p.stats.totalDamageDealtToChampions : null,
      involvedInRecordedDeaths: r.participation.get(p.championId) ?? 0,
    })),
    runes: {
      primary: primary?.name ?? null,
      keystone: perk(0) ?? null,
      primaryRunes: [1, 2, 3].map(perk).filter(Boolean),
      secondary: secondary?.name ?? null,
      secondaryRunes: [4, 5].map(perk).filter(Boolean),
      shards: [0, 1, 2].map((i) => data?.shards?.[Number(s[`statPerk${i}`])]).filter(Boolean),
      otherKeystonesInPath: samePatch && keystones.some((k) => k.id === s.perk0)
        ? keystones.filter((k) => k.id !== s.perk0).map((k) => k.name) : [],
      secondarySwaps: samePatch && secondary ? secondary.slots.slice(1).flatMap((slot) => {
        const selected = slot.find((k) => k.id === s.perk4 || k.id === s.perk5);
        return selected ? [{ selected: selected.name, alternatives: slot.filter((k) => k !== selected).map((k) => k.name) }] : [];
      }) : [],
    },
    finalItems: items(r.me),
    damageTakenPct: r.damageTakenPct,
    partialTimeline: r.partial,
    selectedDeath: selected ? clock(selected.timestamp) : null,
    comparedTo: r.rival ? name(r.rival.championId) : null,
    goldDiffs: r.samples.map((s) => ({ time: clock(s.timestamp), team: s.team, vsOpponent: s.vsOpponent })),
    deathEvents: r.deaths.map((d) => ({
      time: clock(d.timestamp),
      killer: d.killer ? name(d.killer) : null,
      assists: d.assists.map(name),
      alliesDeadInPrior15s: d.alliesDeadInPrior15s,
      enemyObjectiveWithin30s: d.objective ? [clock(d.objective.timestamp), d.objective.monsterType] : null,
    })),
    soloKills: r.solo.map((k) => [clock(k.timestamp), name(k.champion)]),
  };
}
