/**
 * What the TFT tools keep on this computer: saved boards (Team Builder) and comp lists. Both live
 * in localStorage under a versioned key (`tft-boards-v1`, `tft-lists-v1`), read through the
 * migrations in `tft-tools.ts`, so a newer app can read what an older one wrote and bad data
 * never breaks a page. Nothing here needs a sign-in.
 */
import { BOARDS_KEY, LISTS_KEY, migrateBoards, migrateLists, newId, storedItems, type Board, type CompList, type SavedBoard } from './tft-tools';
import type { Route } from './state.svelte';

type Kept = { boards: SavedBoard[]; lists: CompList[] };
const KEYS = { boards: BOARDS_KEY, lists: LISTS_KEY };
const MIGRATE: { [K in keyof Kept]: (raw: unknown) => Kept[K] } = { boards: migrateBoards, lists: migrateLists };

/** Undefined when the text is not JSON. */
function parse(raw: string | null): unknown {
  try {
    return JSON.parse(raw ?? 'null');
  } catch {
    return undefined;
  }
}
/** Null when the storage could not be read, which is not the same as an empty collection. */
function read<K extends keyof Kept>(kind: K): Kept[K] | null {
  try {
    return MIGRATE[kind](parse(localStorage.getItem(KEYS[kind])));
  } catch {
    return null;
  }
}

const boards = read('boards');
const lists = read('lists');
/** `unread`: the storage could not be read, so the empty collection here says nothing. */
export const saved = $state({ boards: boards ?? [], lists: lists ?? [], unread: { boards: !boards, lists: !lists } });

/** Stores a changed collection, and only then shows it. False when it could not be stored. */
function keep<K extends keyof Kept>(kind: K, change: (now: Kept[K]) => Kept[K]): boolean {
  if (saved.unread[kind]) {
    const now = read(kind);
    if (!now) return false;
    (saved as Kept)[kind] = now;
    saved.unread[kind] = false;
  }
  const next = change(saved[kind] as Kept[K]);
  const key = KEYS[kind];
  try {
    const raw = localStorage.getItem(key);
    const old = parse(raw);
    // Text that is no such collection, or has entries that reading drops, is kept aside before it is written over.
    if (raw && old !== null && storedItems(old, kind)?.length !== MIGRATE[kind](old).length && localStorage.getItem(`${key}.bak`) === null) localStorage.setItem(`${key}.bak`, raw);
    localStorage.setItem(key, JSON.stringify({ v: 1, [kind]: next }));
  } catch {
    return false;
  }
  (saved as Kept)[kind] = next;
  return true;
}

/** Null when the board could not be stored. */
export function saveBoard(name: string, board: Board): SavedBoard | null {
  const b: SavedBoard = { id: newId(), name: name.trim() || 'Board', board: structuredClone($state.snapshot(board)), saved: Date.now() };
  return keep('boards', (now) => [b, ...now]) ? b : null;
}
/** Overwrites a saved board's units (a name change alone passes no board). */
export function updateBoard(id: string, patch: { name?: string; board?: Board }): boolean {
  return keep('boards', (now) => now.map((b) => (b.id === id ? { ...b, name: patch.name?.trim() || b.name, board: patch.board ? structuredClone($state.snapshot(patch.board)) : b.board, saved: Date.now() } : b)));
}
export function deleteBoard(id: string): boolean {
  return keep('boards', (now) => now.filter((b) => b.id !== id));
}

export function putList(l: CompList): boolean {
  const next = structuredClone($state.snapshot(l));
  return keep('lists', (now) => (now.some((x) => x.id === l.id) ? now.map((x) => (x.id === l.id ? next : x)) : [...now, next]));
}
export function deleteList(id: string): boolean {
  return keep('lists', (now) => now.filter((l) => l.id !== id));
}

/** The board the builder was left on, kept while the app runs so Back returns to it. */
export const draft = $state({ board: null as Board | null, id: null as string | null });
/** An imported board's edits belong to its history entry, not the original code in that entry. */
export const linkedDrafts = new WeakMap<Route, { patch: string; board: Board; id: string | null }>();
