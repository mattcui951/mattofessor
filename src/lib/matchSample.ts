/** The made-up game and player the Match layout preview draws; nothing here is fetched. */
import type { GameRow, MyScore, PlayerCard, Slot } from './types';

const champ = { championId: 103, games: 64, wins: 38, kills: 7.2, deaths: 4.1, assists: 8.6, masteryLevel: 7, masteryPoints: 412_000 };
const card: PlayerCard = {
  summoner: { puuid: 'sample', gameName: 'Faker', tagLine: 'KR1', level: 812, icon: 1, summonerId: 0 },
  ranked: { solo: { queue: 'solo', tier: 'DIAMOND', division: 'II', lp: 54, wins: 121, losses: 98 }, flex: null, seasonPeak: { tier: 'MASTER', division: 'I' }, prevPeak: null, prevEnd: null, exact: true },
  games: 20,
  wins: 12,
  kills: 7,
  deaths: 4,
  assists: 9,
  recent: [1, 1, 0, 1, 0, 0, 1, 1, 0, 1].map((win, i) => ({ gameId: i + 1, championId: [103, 134, 61, 103, 238][i % 5], kills: 4 + ((i * 3) % 9), deaths: 2 + (i % 5), assists: 5 + ((i * 5) % 11), win: !!win, remake: false, queueId: 420, created: Date.now() - (i + 1) * 5_400_000, placement: 0 })),
  champ,
  topChamps: [champ],
  roles: [{ role: 'mid', games: 17 }],
  tags: [{ key: 'oneTrick', tone: 'info', arg: 103 }, { key: 'winStreak', tone: 'pos', arg: 5 }, { key: 'farmer', tone: '' }],
  lastGame: null,
  smurf: false,
  fresh: true,
};

export const sampleSlot: Slot = { puuid: 'sample', championId: 103, position: 'middle', spells: [4, 14], me: false, name: 'Faker#KR1', status: 'ready', error: null, card };

export const sampleGame: GameRow = {
  gameId: 1, created: Date.now() - 7_200_000, duration: 1874, queueId: 420, mapId: 11, mode: 'CLASSIC', championId: 103, teamId: 100,
  win: true, remake: false, kills: 11, deaths: 2, assists: 9, cs: 236, gold: 14_200, damage: 28_400, taken: 15_200, vision: 24, champLevel: 17,
  items: [6655, 3020, 4645, 3089, 3157, 3135, 3363], spells: [4, 14], perks: [8112], perkPrimary: 8100, perkSub: 8200, lane: 'MIDDLE', placement: 0, augments: [], largestMultikill: 3,
};

export const samplePerf: MyScore = { gameId: 1, score: 9.1, badge: 'mvp', place: 1, players: 10 };
