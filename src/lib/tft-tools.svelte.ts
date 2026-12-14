/**
 * What the TFT tools keep on this computer: saved boards (Team Builder) and comp lists. Both live
 * in localStorage under a versioned key (`tft-boards-v1`, `tft-lists-v1`), read through the
 * migrations in `tft-tools.ts`, so a newer app can read what an older one wrote and bad data
 * never breaks a page. Nothing here needs a sign-in.
 */
import { BOARDS_KEY, LISTS_KEY, migrateBoards, migrateLists, newId, type Board, type CompList, type SavedBoard } from './tft-tools';
import type { Route } from './state.svelte';

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
function write(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* this session only */
  }
}

export const saved = $state({ boards: migrateBoards(read(BOARDS_KEY)), lists: migrateLists(read(LISTS_KEY)) });

const keepBoards = () => write(BOARDS_KEY, { v: 1, boards: saved.boards });
const keepLists = () => write(LISTS_KEY, { v: 1, lists: saved.lists });

export function saveBoard(name: string, board: Board): SavedBoard {
  const b: SavedBoard = { id: newId(), name: name.trim() || 'Board', board: structuredClone($state.snapshot(board)), saved: Date.now() };
  saved.boards = [b, ...saved.boards];
  keepBoards();
  return b;
}
/** Overwrites a saved board's units (a name change alone passes no board). */
export function updateBoard(id: string, patch: { name?: string; board?: Board }) {
  saved.boards = saved.boards.map((b) => (b.id === id ? { ...b, name: patch.name?.trim() || b.name, board: patch.board ? structuredClone($state.snapshot(patch.board)) : b.board, saved: Date.now() } : b));
  keepBoards();
}
export function deleteBoard(id: string) {
  saved.boards = saved.boards.filter((b) => b.id !== id);
  keepBoards();
}

export function putList(l: CompList) {
  const next = structuredClone($state.snapshot(l));
  saved.lists = saved.lists.some((x) => x.id === l.id) ? saved.lists.map((x) => (x.id === l.id ? next : x)) : [...saved.lists, next];
  keepLists();
}
export function deleteList(id: string) {
  saved.lists = saved.lists.filter((l) => l.id !== id);
  keepLists();
}

/** The board the builder was left on, kept while the app runs so Back returns to it. */
export const draft = $state({ board: null as Board | null, id: null as string | null });
/** An imported board's edits belong to its history entry, not the original code in that entry. */
export const linkedDrafts = new WeakMap<Route, { patch: string; board: Board; id: string | null }>();
