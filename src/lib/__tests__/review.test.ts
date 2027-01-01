import { describe, expect, it } from 'vitest';
import { analyze, canReviewMatch, clock, finalItemIds, leadChange, runeNames, type Timeline } from '../review';
import type { FullGame, StaticData } from '../types';

function catalog(): StaticData {
  const rune = (id: number, name: string) => ({ id, name, icon: '' });
  const champions = Object.fromEntries([30, 50, 70, 90].map((id) => [
    id, { key: 'C' + id, name: 'Champ' + id, alias: '', tags: [] },
  ]));
  const item = (name: string) => ({
    name, gold: 100, boots: false, legendary: false, aram: false, aramLegendary: false, classes: [], desc: '',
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
  // Red side, shuffled participant order.
  const participants = [5, 7, 3, 9].map((id) => ({
    participantId: id, championId: id * 10, teamId: id > 5 ? 200 : 100, spell1Id: 4, spell2Id: 12,
    stats: {
      win: id < 6, kills: id === 7 ? 1 : 3, deaths: 2, assists: 1, totalMinionsKilled: 10,
      neutralMinionsKilled: 2, totalDamageDealtToChampions: id === 7 ? 400 : 600,
    },
  }));
  return {
    gameId: 999, gameDuration: 120, queueId: 420, gameMode: 'CLASSIC', participants, teams: [],
    participantIdentities: participants.map(({ participantId }) => ({
      participantId, player: { puuid: 'private' + participantId, gameName: 'Player', tagLine: 'EUW' },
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
    const row = { queueId: 420, mapId: 11, remake: false };
    for (const queueId of [400, 420, 430, 440, 480, 490]) expect(canReviewMatch({ ...row, queueId }, true)).toBe(true);
    expect(canReviewMatch(row, false)).toBe(false);
    expect(canReviewMatch({ ...row, remake: true }, true)).toBe(false);
    expect(canReviewMatch({ ...row, queueId: 0 }, true)).toBe(false);
    expect(canReviewMatch({ ...row, queueId: 450 }, true)).toBe(false);
    expect(canReviewMatch({ ...row, mapId: 12 }, true)).toBe(false);
  });

  it('uses participant identities, own team and minute timestamps for gold and statistics', () => {
    const r = analyze(match(), 'private7', timeline())!;
    expect(r.partial).toBe(false);
    expect(r.stats).toMatchObject({ kills: 1, deaths: 2, assists: 1, csPerMin: 6, killParticipationPct: 50, damageSharePct: 40 });
    expect(r.rival).toBeUndefined();
    expect(r.samples.map((s) => [s.team, s.vsOpponent])).toEqual([[-200, null], [200, null], [400, null]]);
    expect(analyze(match(), 'private7', timeline(), 3)!.samples.map((s) => s.vsOpponent)).toEqual([-300, 100, 300]);
    expect(analyze(match(), 'private7', timeline(), 5)!.samples[1].vsOpponent).toBe(0);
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
    expect(r.deaths).toEqual([]);
    const tl = timeline();
    delete tl.frames[1].participantFrames['3'];
    expect(analyze(g, 'private7', tl)!.samples).toHaveLength(2);
    expect(analyze(g, 'private7', tl)!.partial).toBe(true);
    tl.frames[2].events = [];
    expect(analyze(g, 'private7', tl)!.deaths).toHaveLength(1);
  });

  it('does not invent a death or a percentage for a scoreless team', () => {
    const g = match();
    for (const p of g.participants) {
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

  it('marks a timeline with a skipped minute as partial and keeps the rest', () => {
    const tl = timeline();
    tl.frames.splice(1, 1);
    const r = analyze(match(), 'private7', tl)!;
    expect(r.partial).toBe(true);
    expect(r.samples).toHaveLength(2);
    expect(r.deaths).toHaveLength(1);
    // The first or last frame leaves no gap between the others.
    expect(analyze(match(), 'private7', { ...timeline(), skipped: true })!.partial).toBe(true);
  });

  it('calls a timeline partial for each thing that can be missing', () => {
    const partial = (edit: (g: FullGame, tl: Timeline) => void) => {
      const g = match();
      for (const p of g.participants) Object.assign(p.stats, { kills: 0, deaths: 0 });
      const tl = timeline();
      tl.frames.forEach((f) => f.events = []);
      edit(g, tl);
      return analyze(g, 'private7', tl)!.partial;
    };
    expect(partial(() => {})).toBe(false);
    expect(partial((g) => g.participants[1].stats.deaths = 1)).toBe(true);
    expect(partial((g) => g.participants[1].stats.kills = 1)).toBe(true);
    expect(partial((_, tl) => tl.frames.splice(1, 1))).toBe(true); // a gap
    expect(partial((g) => g.gameDuration = 300)).toBe(true); // ends early
    expect(partial((_, tl) => tl.frames.forEach((f) => f.timestamp += 70000))).toBe(true); // starts late
    expect(partial((_, tl) => tl.frames.push({ timestamp: 121000, participantFrames: {}, events: [] }))).toBe(true);
  });

  it('keeps to the time windows around a death, and the nearest enemy objective', () => {
    const kill = (timestamp: number, killerId: number, victimId: number, assistingParticipantIds: number[] = []) =>
      ({ type: 'CHAMPION_KILL' as const, timestamp, killerId, victimId, assistingParticipantIds });
    const dragon = (timestamp: number) => ({ type: 'ELITE_MONSTER_KILL' as const, timestamp, killerId: 5, monsterType: 'DRAGON' });
    const tl = timeline();
    // Of the other deaths only the ally's at 35000 counts: not one too early, one after, or an enemy's.
    tl.frames[1].events = [kill(50000, 3, 7), kill(50100, 5, 9), kill(49000, 9, 5), kill(35000, 5, 9), kill(34999, 5, 9),
      dragon(20000), dragon(60000)];
    tl.frames[2].events = [kill(100000, 0, 7, [5]), dragon(70000)];
    const r = analyze(match(), 'private7', tl)!;
    expect(r.deaths[0]).toMatchObject({ killer: 30, alliesDeadInPrior15s: 1, objective: { timestamp: 60000 } });
    expect(r.deaths[1]).toMatchObject({ killer: null, assists: [50], objective: { timestamp: 70000 } });
    expect(r.solo).toEqual([]); // the others' unassisted kills are not yours
    expect(r.frequent).toBeUndefined();
  });

  it('tells a death without a champion kill from one whose killer could not be read', () => {
    const tl = timeline();
    const kill = tl.frames[2].events[2];
    kill.killerId = 0;
    expect(analyze(match(), 'private7', tl)!.deaths[1]).toMatchObject({ killer: null, uncredited: true });
    delete kill.killerId;
    expect(analyze(match(), 'private7', tl)!.deaths[1]).toMatchObject({ killer: null, uncredited: false });
  });

  it('runs the chart to the end of the game, or to a later sample or death', () => {
    const g = match();
    expect(analyze(g, 'private7', timeline())!.end).toBe(120020);
    const tl = timeline();
    tl.frames[2].events[2].timestamp = 125000;
    expect(analyze(g, 'private7', tl)!.end).toBe(125000);
    g.gameDuration = 170;
    expect(analyze(g, 'private7', tl)!.end).toBe(170000);
  });

  it('names the chosen runes, the final slots without the trinket, and the damage split', () => {
    const game = match();
    const me = game.participants[1];
    Object.assign(me.stats, {
      perkPrimaryStyle: 8200, perkSubStyle: 8400, perk0: 8992, perk1: 8226, perk2: 8210, perk3: 8237,
      perk4: 8473, perk5: 9999, statPerk0: 5008, statPerk1: 5008,
      item0: 3100, item1: 0, item4: 1058, item6: 3340,
      physicalDamageTaken: 15581, magicalDamageTaken: 4476, trueDamageTaken: 1062,
    });
    expect(runeNames(me, catalog())).toEqual({
      primary: 'Sorcery', primaryRunes: ['Deathfire Touch', 'Manaflow Band', 'Transcendence', 'Scorch'],
      secondary: 'Resolve', secondaryRunes: ['Bone Plating'], shards: ['Adaptive Force', 'Adaptive Force'],
    });
    expect(runeNames(me, null)).toEqual({ primary: null, primaryRunes: [], secondary: null, secondaryRunes: [], shards: [] });
    expect(finalItemIds(me)).toEqual([3100, 1058]);
    expect(analyze(game, 'private7', null)!.damageTakenPct).toEqual({ physical: 73.8, magic: 21.2, trueDamage: 5 });
    delete me.stats.trueDamageTaken;
    expect(analyze(game, 'private7', null)!.damageTakenPct).toBeNull();
  });

  it('only flags substantial changes of lead across two minute samples', () => {
    const points = [300, 1349, -429, -2712, -5000].map((value, i) => ({ time: (16 + i) * 60003, value }));
    expect(leadChange(points)).toEqual({ from: points[1], to: points[3] });
    expect(leadChange([points[1], { ...points[2], time: points[1].time + 1 }, points[3]])).toBeUndefined();
    expect(leadChange([points[1], points[2], points[4]])).toBeUndefined();
    expect(leadChange(points.slice(2))).toBeUndefined();
    const at = (...values: number[]) => values.map((value, i) => ({ time: i * 60000, value }));
    expect(leadChange(at(-249, 0, 250))).toBeUndefined();
    expect(leadChange(at(-250, 0, 250))).toBeDefined();
    const big = at(-2000, 0, 2000, 100, -100);
    expect(leadChange(big)).toEqual({ from: big[0], to: big[2] });
  });
});
