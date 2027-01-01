/**
 * Profiles kept for the whole session and saved on disk by the backend, one per account.
 *
 * Opening a profile shows what is saved right away (finished games never change), then refreshes
 * in the background when the data is older than five minutes: new games are added to the top,
 * games already shown keep their rows, and only new games get scored. The profile on screen and
 * the signed-in account are refreshed every five minutes, and the signed-in account after each game.
 */
import { api } from './api';
import { forget } from './cache';
import { app, errorText, inGame } from './state.svelte';
import type { MyScore, Profile } from './types';

export const STALE_MS = 5 * 60_000;

export type ProfileEntry = {
  profile: Profile | null;
  scores: Record<number, MyScore>;
  scoring: boolean;
  refreshing: boolean;
  /** The last refresh failed (the saved data, if any, is still shown). */
  error: string | null;
  /** The saved copy was looked up (so "nothing saved" is known). */
  checked: boolean;
  /** Only the quick first look is shown (rank, mastery); the games are still loading. */
  partial: boolean;
};

export const profiles = $state({
  byId: {} as Record<string, ProfileEntry>,
  /** The last signed-in account, known from the saved data before the client connects. */
  lastMe: '',
  /** The profile on screen, for the background refresh. */
  viewing: '',
  /** Looking up who is signed in (nothing known or saved about it yet). */
  findingMe: false,
  /** Why that lookup failed. */
  meError: null as string | null,
});

/** "Clear saved player data": nothing of it stays in the interface, so every page loads again. */
export function forgetPlayers() {
  profiles.byId = {};
  profiles.lastMe = '';
  profiles.viewing = '';
  profiles.meError = null;
  forget('game:');
  forget('timeline:');
  forget('scores:');
  if (!inGame()) app.ingame = null;
}

/** The signed-in account (or the last one, while the client is closed). */
export function meId(): string {
  return app.me?.puuid ?? profiles.lastMe;
}

function entry(id: string): ProfileEntry {
  profiles.byId[id] ??= { profile: null, scores: {}, scoring: false, refreshing: false, error: null, checked: false, partial: false };
  return profiles.byId[id];
}

/** After a try where the client did not answer for the games (common right after a game). */
const RETRY_MS = 30_000;

/** Due for a refresh: old, or the client did not answer for the games last time and that was a
 * while ago (the minute timer asks again; the backend also follows a game that just ended). */
function stale(e: ProfileEntry): boolean {
  if (!e.profile) return true;
  const age = Date.now() - e.profile.updatedAt;
  return age > STALE_MS || (e.profile.historySaved && age > RETRY_MS);
}

/** Show a profile: the saved copy at once, then a background refresh if it is old. */
export async function openProfile(puuid: string | undefined) {
  let id = puuid || meId();
  if (!id) {
    // Nothing known yet about who is signed in: the backend remembers the last account.
    const saved = await api.profileSaved(null).catch(() => null);
    if (!saved) return findMe();
    id = saved.card.summoner.puuid;
    profiles.lastMe = id;
    const e = entry(id);
    e.profile ??= saved;
    e.checked = true;
  }
  profiles.viewing = id;
  const e = entry(id);
  if (!e.checked) {
    e.checked = true;
    const saved = await api.profileSaved(id).catch(() => null);
    if (saved && !e.profile) e.profile = saved;
  }
  scoreMissing(id);
  if (!e.profile) quickLook(id);
  if (stale(e)) refresh(id);
}

/** The signed-in account, when nothing about it is known or saved: the client tells. */
export async function findMe() {
  if (profiles.findingMe || !app.connected) return;
  profiles.findingMe = true;
  profiles.meError = null;
  try {
    const fresh = await api.profile();
    const id = fresh.card.summoner.puuid;
    profiles.lastMe = id;
    const e = entry(id);
    e.checked = true;
    merge(e, fresh);
    e.error = null;
    profiles.viewing = id;
    scoreMissing(id);
  } catch (err) {
    profiles.meError = errorText(err);
  } finally {
    profiles.findingMe = false;
  }
}

/** A player never looked up: their rank and mastery while the games load. */
async function quickLook(id: string) {
  const e = entry(id);
  if (!app.connected) return;
  try {
    const quick = await api.profileQuick(id);
    if (!e.profile) {
      e.profile = quick;
      e.partial = true;
    }
  } catch {
    /* the full lookup reports the error */
  }
}

/** Fetch the latest from the client; does nothing while a refresh of this profile runs. */
export async function refresh(id: string) {
  const e = entry(id);
  if (e.refreshing || !app.connected) return;
  e.refreshing = true;
  try {
    const fresh = await api.profile(id);
    if (fresh.isMe) profiles.lastMe = fresh.card.summoner.puuid;
    merge(e, fresh);
    e.partial = false;
    e.error = null;
  } catch (err) {
    e.error = errorText(err);
  } finally {
    e.refreshing = false;
  }
  scoreMissing(id);
}

/** New data in place: rows of games already shown are kept as they are (they never change). */
function merge(e: ProfileEntry, fresh: Profile) {
  const old = new Map((e.profile?.history ?? []).map((g) => [g.gameId, g]));
  fresh.history = fresh.history.map((g) => old.get(g.gameId) ?? g);
  e.profile = fresh;
}

/** Scores for games that have none yet, a few at a time, newest first. */
async function scoreMissing(id: string) {
  const e = entry(id);
  if (e.scoring || !e.profile) return;
  e.scoring = true;
  try {
    // Stops when the saved data was cleared: asking on would save the games again.
    while (profiles.byId[id] === e) {
      const p = e.profile;
      const todo = p.history.filter((g) => !g.remake && !(g.gameId in e.scores)).map((g) => g.gameId).slice(0, 5);
      if (!todo.length) break;
      const got = await api.playerScores(p.card.summoner.puuid, todo);
      for (const s of got) e.scores[s.gameId] = s;
      // Games without a score (e.g. not retrievable) are not asked for again this session.
      for (const g of todo) if (!(g in e.scores)) e.scores[g] = { gameId: g, score: NaN, badge: '', place: 0, players: 0 };
    }
  } catch {
    /* client gone: scores come with the next refresh */
  } finally {
    e.scoring = false;
  }
}

/** A real score (placeholders for games without one are left out). */
export function scoreOf(e: ProfileEntry | undefined, gameId: number): MyScore | undefined {
  const s = e?.scores[gameId];
  return s && !Number.isNaN(s.score) ? s : undefined;
}

let timer: ReturnType<typeof setInterval> | undefined;

/** Background refresh of the profile on screen and the signed-in account (once per app start). */
export function startAutoRefresh() {
  if (timer) return;
  timer = setInterval(() => {
    for (const id of new Set([profiles.viewing, meId()])) {
      const e = id ? profiles.byId[id] : undefined;
      if (e && stale(e)) refresh(id);
    }
  }, 60_000);
}

/** A game just ended: the signed-in account has a new game. */
export function gameEnded() {
  const id = meId();
  if (id) refresh(id);
}
