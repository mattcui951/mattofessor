import { describe, expect, it } from 'vitest';
import { analyze, canReviewMatch, clock, coachFacts, leadChange, type Timeline } from '../coach';
import type { FullGame, StaticData } from '../types';

function catalog(): StaticData {
  const rune = (id: number, name: string) => ({ id, name, icon: '' });
  const champions = Object.fromEntries([30, 50, 70, 90].map((id) => [
    id, { key: 'C' + id, name: 'Champ' + id, alias: '', tags: [] },
  ]));
  const item = (name: string) => ({
    name, gold: 100, boots: false, legendary: false, aram: false, aramLegendary: false, classes: [], desc: 'private',
  });
  return {
    version: '16.24.1', locale: 'en_US', champions, spells: {},
    trees: [
      { ...rune(8200, 'Sorcery'), slots: [[rune(8992, 'Deathfire Touch'), rune(8229, 'Arcane Comet')],
        [rune(8226, 'Manaflow Band')], [rune(8210, 'Transcendence')], [rune(8237, 'Scorch')]] },
      { ...rune(8400, 'Resolve'), slots: [[], [rune(8401, 'Shield Bash')], [rune(8473, 'Bone Plating'), rune(8429, 'Conditioning')]] },
    ],
    items: { 3100: item('Lich Bane'), 1058: item('Needlessly Large Rod'), 3340: item('Trinket') },
    shards: { 5008: 'Adaptive Force' },
  };
}

function match(): FullGame {
  // Red side, shuffled participant order. Summoner names must never become model input.
  const participants = [5, 7, 3, 9].map((id) => ({
    participantId: id, championId: id * 10, teamId: id > 5 ? 200 : 100, spell1Id: 4, spell2Id: 12,
    timeline: { lane: id === 3 || id === 7 ? 'MIDDLE' : 'TOP', role: 'SOLO' },
    stats: {
      win: id < 6, kills: id === 7 ? 1 : 3, deaths: 2, assists: 1, totalMinionsKilled: 10,
      neutralMinionsKilled: 2, totalDamageDealtToChampions: id === 7 ? 400 : 600,
    },
  }));
  return {
    gameId: 999, gameDuration: 120, queueId: 420, gameMode: 'CLASSIC', participants, teams: [],
    participantIdentities: participants.map(({ participantId }) => ({
      participantId, player: { puuid: 'private' + participantId, gameName: 'SECRET', tagLine: 'PRIVATE' },
    })),
  };
}

function timeline(): Timeline {
  const frame = (timestamp: number, gold: number) => ({
    timestamp, participantFrames: { 3: { totalGold: 800 }, 5: { totalGold: 900 }, 7: { totalGold: gold }, 9: { totalGold: 1000 } },
  });
  return { frames: [
    { ...frame(0, 500), events: [] },
    { ...frame(60002, 900), events: [
      { type: 'CHAMPION_KILL', timestamp: 49000, killerId: 3, victimId: 7, assistingParticipantIds: [5, 5, 3, 9] },
      { type: 'CHAMPION_KILL', timestamp: 35000, killerId: 5, victimId: 9 },
      { type: 'CHAMPION_KILL', timestamp: 12345, killerId: 7, victimId: 3, assistingParticipantIds: [] },
    ] },
    { ...frame(120020, 1100), events: [
      { type: 'ELITE_MONSTER_KILL', timestamp: 63000, killerId: 5, monsterType: 'DRAGON' },
      { type: 'ELITE_MONSTER_KILL', timestamp: 89000, killerId: 7, monsterType: 'BARON_NASHOR' },
      { type: 'CHAMPION_KILL', timestamp: 100000, killerId: 5, victimId: 7 },
    ] },
  ] };
}

describe('post-game review', () => {
  it('only offers reviews for personal, non-remake Rift normal and ranked games', () => {
    const row = { queueId: 420, mode: 'CLASSIC', mapId: 11, remake: false };
    expect(canReviewMatch(row, true)).toBe(true);
    expect(canReviewMatch(row, false)).toBe(false);
    expect(canReviewMatch({ ...row, remake: true }, true)).toBe(false);
    expect(canReviewMatch({ ...row, queueId: 0 }, true)).toBe(false);
    expect(canReviewMatch({ ...row, mode: 'ARAM', mapId: 12 }, true)).toBe(false);
  });

  it('uses participant identities, own team and minute timestamps for gold and statistics', () => {
    const r = analyze(match(), 'private7', timeline())!;
    expect(r.partial).toBe(false);
    expect(r.stats).toMatchObject({ kills: 1, deaths: 2, assists: 1, csPerMin: 6, killParticipationPct: 50, damageSharePct: 40 });
    expect(r.rival?.championId).toBe(30);
    expect(r.samples.map((s) => [s.team, s.vsOpponent])).toEqual([[-200, -300], [200, 100], [400, 300]]);
    expect(analyze(match(), 'private7', timeline(), 5)!.samples[1].vsOpponent).toBe(0);
    const team = coachFacts(analyze(match(), 'private7', timeline(), 0)!, catalog());
    expect(team.comparedTo).toBeNull();
    expect(team.goldDiffs.every((s) => s.vsOpponent === null)).toBe(true);
    expect(analyze(match(), 'private7', timeline(), 9)!.rival).toBeUndefined();
    expect(analyze(match(), 'missing', timeline())).toBeNull();
    expect(clock(59999)).toBe('00:59');
  });

  it('does not report a solo kill when the assist list is unavailable', () => {
    const tl = timeline();
    const kill = tl.frames[1].events[2];
    kill.assistingParticipantIds = null;
    expect(analyze(match(), 'private7', tl)!.solo).toEqual([]);
    delete kill.assistingParticipantIds;
    expect(analyze(match(), 'private7', tl)!.solo).toEqual([]);
    tl.frames[1].events.pop();
    expect(analyze(match(), 'private7', tl)!.partial).toBe(true);
  });

  it('counts unique enemy participants, prior allied deaths and nearby enemy objectives across frame boundaries', () => {
    const r = analyze(match(), 'private7', timeline())!;
    expect(r.frequent).toEqual([50, 2]);
    expect(r.deaths[0]).toMatchObject({ killer: 30, assists: [50], alliesDeadInPrior15s: 1, objective: { timestamp: 63000 } });
    expect(r.deaths[1]).toMatchObject({ killer: 50, assists: [], alliesDeadInPrior15s: 0, objective: undefined });
    expect(r.solo).toEqual([{ timestamp: 12345, champion: 30 }]);
  });

  it('keeps final stats without a timeline and marks missing samples or deaths as partial', () => {
    const g = match();
    const r = analyze(g, 'private7', null)!;
    expect(r.stats.deaths).toBe(2);
    expect(r.partial).toBe(true);
    expect(coachFacts(r, null, 0)).toMatchObject({ partialTimeline: true, selectedDeath: null });
    expect(r.deaths).toEqual([]);
    const tl = timeline();
    delete tl.frames[1].participantFrames['3'];
    expect(analyze(g, 'private7', tl)!.samples).toHaveLength(2);
    expect(analyze(g, 'private7', tl)!.partial).toBe(true);
    tl.frames[2].events = [];
    expect(analyze(g, 'private7', tl)!.deaths).toHaveLength(1);
  });

  it('does not invent a matchup, a death or a percentage for a scoreless team', () => {
    const g = match();
    for (const p of g.participants) {
      p.timeline = undefined;
      p.stats = { deaths: 0, kills: 0 };
    }
    const tl = timeline();
    tl.frames.forEach((f) => f.events = []);
    const r = analyze(g, 'private7', tl)!;
    expect(r.stats.killParticipationPct).toBeNull();
    expect(r.stats.damageSharePct).toBeNull();
    expect(r.partial).toBe(false);
    expect(r.frequent).toBeUndefined();
    expect(r.samples[0].vsOpponent).toBeNull();
  });

  it('only sends champion names, summary statistics and selected evidence', () => {
    const facts = coachFacts(analyze(match(), 'private7', timeline())!, catalog(), 0);
    expect(facts.selectedDeath).toBe('00:49');
    expect(facts.deathEvents[0]).toEqual({
      time: '00:49', killer: 'Champ30', assists: ['Champ50'], alliesDeadInPrior15s: 1, enemyObjectiveWithin30s: ['01:03', 'DRAGON'],
    });
    expect(facts.soloKills).toEqual([['00:12', 'Champ30']]);
    expect(JSON.stringify(facts)).not.toMatch(/private|secret|gameId|puuid|participant|tagLine|gameName/i);
  });

  it('grounds build advice in both teams, selected runes, final slots and all-source damage taken', () => {
    const game = match();
    game.gameVersion = '16.24.846.9498';
    const me = game.participants[1];
    Object.assign(me.stats, {
      perkPrimaryStyle: 8200, perkSubStyle: 8400, perk0: 8992, perk1: 8226, perk2: 8210, perk3: 8237,
      perk4: 8473, perk5: 8401, statPerk0: 5008, statPerk1: 5008, perk0Var1: 1234567,
      item0: 3100, item1: 0, item4: 1058, item6: 3340,
      physicalDamageTaken: 15581, magicalDamageTaken: 4476, trueDamageTaken: 1062,
    });
    game.participants[0].stats.item2 = 1058;
    const facts = coachFacts(analyze(game, 'private7', timeline(), 5)!, catalog());
    expect(facts).toMatchObject({
      matchPatch: '16.24', dataPatch: '16.24', comparedTo: 'Champ50',
      alliedChampions: ['Champ70', 'Champ90'],
      enemies: [
        { champion: 'Champ50', finalItems: ['Needlessly Large Rod'], damageToChampions: 600, involvedInRecordedDeaths: 2 },
        { champion: 'Champ30', finalItems: [], involvedInRecordedDeaths: 1 },
      ],
      runes: {
        primary: 'Sorcery', keystone: 'Deathfire Touch', primaryRunes: ['Manaflow Band', 'Transcendence', 'Scorch'],
        secondary: 'Resolve', secondaryRunes: ['Bone Plating', 'Shield Bash'], shards: ['Adaptive Force', 'Adaptive Force'],
        otherKeystonesInPath: ['Arcane Comet'],
      },
      finalItems: ['Lich Bane', 'Needlessly Large Rod'],
      damageTakenPct: { physical: 73.8, magic: 21.2, trueDamage: 5 },
    });
    expect(JSON.stringify(facts)).not.toMatch(/private|secret|trinket|1234567|gameId|puuid|participant|tagLine|gameName/i);
  });

  it('skips unavailable choices and patch-dependent alternatives without losing final stats', () => {
    const game = match();
    game.gameVersion = '16.23.1';
    const s = game.participants[1].stats;
    Object.assign(s, { perkPrimaryStyle: 8200, perk0: 8992, perkSubStyle: 8400, perk4: 9999, item1: 3100, physicalDamageTaken: 200 });
    const review = analyze(game, 'private7', null)!;
    expect(coachFacts(review, catalog())).toMatchObject({
      partialTimeline: true, finalItems: ['Lich Bane'], damageTakenPct: null,
      runes: { keystone: 'Deathfire Touch', otherKeystonesInPath: [], secondaryRunes: [], secondarySwaps: [], shards: [] },
    });
    expect(coachFacts(review, null)).toMatchObject({
      dataPatch: null, finalItems: ['#3100'], runes: { keystone: null, primary: null, otherKeystonesInPath: [] },
    });
  });

  it('keeps build evidence and same-row rune swaps when there are no deaths to inspect', () => {
    const g = match();
    g.gameVersion = '16.24.846.9498';
    Object.assign(g.participants[1].stats, { win: true, deaths: 0, perkSubStyle: 8400, perk4: 8429, item2: 3100 });
    const tl = timeline();
    tl.frames.forEach((f) => f.events = []);
    const facts = coachFacts(analyze(g, 'private7', tl)!, catalog(), 0);
    expect(facts).toMatchObject({
      win: true, deaths: 0, selectedDeath: null, deathEvents: [], finalItems: ['Lich Bane'],
      runes: { secondaryRunes: ['Conditioning'], secondarySwaps: [{ selected: 'Conditioning', alternatives: ['Bone Plating'] }] },
    });
    expect(facts.enemies.every((e) => e.involvedInRecordedDeaths === 0)).toBe(true);
    g.gameVersion = '16.23.1';
    expect(coachFacts(analyze(g, 'private7', tl)!, catalog()).runes.secondarySwaps).toEqual([]);
  });

  it('only flags substantial changes of lead across two minute samples', () => {
    const points = [300, 1349, -429, -2712, -5000].map((value, i) => ({ time: (16 + i) * 60003, value }));
    expect(leadChange(points)).toEqual({ from: points[1], to: points[3] });
    expect(leadChange([points[1], { ...points[2], time: points[1].time + 1 }, points[3]])).toBeUndefined();
    expect(leadChange([points[1], points[2], points[4]])).toBeUndefined();
    expect(leadChange(points.slice(2))).toBeUndefined();
  });
});
