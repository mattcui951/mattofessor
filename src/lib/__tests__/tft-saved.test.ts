import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOARDS_KEY, emptyBoard, LISTS_KEY, newList } from '../tft-tools';

/** localStorage whose reads and writes can be made to fail. */
const disk = new Map<string, string>();
let failRead = false;
let failWrite = false;
const open = async () => {
  vi.resetModules();
  return import('../tft-tools.svelte');
};
const names = (key: string, kind: 'boards' | 'lists') => JSON.parse(disk.get(key)!)[kind].map((x: { name: string }) => x.name);

beforeEach(() => {
  disk.clear();
  failRead = failWrite = false;
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => {
      if (failRead) throw new Error('read');
      return disk.get(k) ?? null;
    },
    setItem: (k: string, v: string) => {
      if (failWrite) throw new Error('quota');
      disk.set(k, v);
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('saved boards and lists', () => {
  it('a failed write changes nothing in memory and says so', async () => {
    const s = await open();
    const b = s.saveBoard('A', emptyBoard(16));
    const l = newList('L');
    expect(b).toBeTruthy();
    expect(s.putList(l)).toBe(true);
    failWrite = true;
    expect(s.saveBoard('B', emptyBoard(16))).toBeNull();
    expect(s.updateBoard(b!.id, { name: 'C' })).toBe(false);
    expect(s.deleteBoard(b!.id)).toBe(false);
    expect(s.putList({ ...l, name: 'M' })).toBe(false);
    expect(s.putList(newList('N'))).toBe(false);
    expect(s.deleteList(l.id)).toBe(false);
    expect(s.saved.boards.map((x) => x.name)).toEqual(['A']);
    expect(s.saved.lists.map((x) => x.name)).toEqual(['L']);
    failWrite = false;
    expect(s.saveBoard('B', emptyBoard(16))).toBeTruthy();
    expect(names(BOARDS_KEY, 'boards')).toEqual(['B', 'A']);
  });

  it('a failed read is not an empty collection: it is read again before the next write', async () => {
    const first = await open();
    first.saveBoard('A', emptyBoard(16));
    first.putList(newList('L'));
    failRead = true;
    const s = await open();
    expect(s.saved.unread).toEqual({ boards: true, lists: true });
    expect(s.saveBoard('B', emptyBoard(16))).toBeNull();
    expect(s.putList(newList('M'))).toBe(false);
    expect(names(BOARDS_KEY, 'boards')).toEqual(['A']);
    expect(names(LISTS_KEY, 'lists')).toEqual(['L']);
    failRead = false;
    expect(s.saveBoard('B', emptyBoard(16))).toBeTruthy();
    expect(s.putList(newList('M'))).toBe(true);
    expect(names(BOARDS_KEY, 'boards')).toEqual(['B', 'A']);
    expect(names(LISTS_KEY, 'lists')).toEqual(['L', 'M']);
    expect(s.saved.unread).toEqual({ boards: false, lists: false });
  });

  it('a value that cannot be parsed is copied to .bak once, before the first write', async () => {
    disk.set(BOARDS_KEY, '{broken');
    const s = await open();
    expect(s.saved.unread.boards).toBe(false);
    expect(s.saved.boards).toEqual([]);
    failWrite = true;
    expect(s.saveBoard('A', emptyBoard(16))).toBeNull();
    expect(disk.get(BOARDS_KEY)).toBe('{broken');
    failWrite = false;
    expect(s.saveBoard('A', emptyBoard(16))).toBeTruthy();
    expect(disk.get(`${BOARDS_KEY}.bak`)).toBe('{broken');
    expect(names(BOARDS_KEY, 'boards')).toEqual(['A']);
    disk.set(BOARDS_KEY, '{again');
    (await open()).saveBoard('B', emptyBoard(16));
    expect(disk.get(`${BOARDS_KEY}.bak`)).toBe('{broken');
  });

  it.each(['{"v":9,"items":[1]}', '{"v":1,"boards":{"a":1}}', '"text"', '7'])('JSON in no known form is copied to .bak too: %s', async (raw) => {
    disk.set(BOARDS_KEY, raw);
    disk.set(LISTS_KEY, raw);
    const s = await open();
    expect(s.saveBoard('A', emptyBoard(16))).toBeTruthy();
    expect(s.putList(newList('L'))).toBe(true);
    expect(disk.get(`${BOARDS_KEY}.bak`)).toBe(raw);
    expect(disk.get(`${LISTS_KEY}.bak`)).toBe(raw);
  });

  it.each(['', 'null', '[]', '{"v":1,"boards":[],"lists":[]}'])('nothing to lose, so no .bak: %j', async (raw) => {
    disk.set(BOARDS_KEY, raw);
    disk.set(LISTS_KEY, raw);
    const s = await open();
    expect(s.saveBoard('A', emptyBoard(16))).toBeTruthy();
    expect(s.putList(newList('L'))).toBe(true);
    expect([...disk.keys()].filter((k) => k.endsWith('.bak'))).toEqual([]);
  });

  it('a board that reading drops is kept in .bak before the next write', async () => {
    (await open()).saveBoard('A', emptyBoard(16));
    const raw = disk.get(BOARDS_KEY)!.replace('"boards":[', '"boards":[{"name":"damaged"},');
    disk.set(BOARDS_KEY, raw);
    const s = await open();
    expect(s.saved.boards.map((x) => x.name)).toEqual(['A']);
    s.saveBoard('B', emptyBoard(16));
    expect(disk.get(`${BOARDS_KEY}.bak`)).toBe(raw);
    expect(names(BOARDS_KEY, 'boards')).toEqual(['B', 'A']);
  });

  it('a list that reading drops is kept in .bak, a sound collection is not', async () => {
    const s = await open();
    s.putList(newList('L'));
    s.putList(newList('M'));
    expect(disk.has(`${LISTS_KEY}.bak`)).toBe(false);
    const raw = disk.get(LISTS_KEY)!.replace('"lists":[', '"lists":[{"name":"damaged"},');
    disk.set(LISTS_KEY, raw);
    (await open()).putList(newList('N'));
    expect(disk.get(`${LISTS_KEY}.bak`)).toBe(raw);
    expect(names(LISTS_KEY, 'lists')).toEqual(['L', 'M', 'N']);
  });
});
