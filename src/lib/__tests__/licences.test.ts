import { describe, expect, it } from 'vitest';
import text from '../../../public/licenses.txt?raw';
import lock from '../../../package-lock.json';
import cargo from '../../../src-tauri/Cargo.lock?raw';

/** The "- name version | licence | link" lines of one section. */
const listed = (title: string) => {
  const body = text.split(`\n${title}\n`)[1].split(/\n-{70,}\n/)[0];
  return [...body.matchAll(/^- (\S+) (\S+) \|/gm)].map((m) => `${m[1]} ${m[2]}`);
};
const packages = Object.entries(lock.packages as Record<string, { version?: string; dev?: boolean }>).filter(([path]) => path);
const nameOf = (path: string) => path.split('node_modules/').pop()!;

describe('public/licenses.txt', () => {
  it('names only versions the lock files have (node tools/licenses.mjs after an update)', () => {
    const npm = new Set(packages.map(([path, p]) => `${nameOf(path)} ${p.version}`));
    const crates = new Set([...cargo.matchAll(/name = "([^"]+)"\r?\nversion = "([^"]+)"/g)].map((m) => `${m[1]} ${m[2]}`));
    expect(listed('NPM PACKAGES').filter((p) => !npm.has(p))).toEqual([]);
    expect(listed('RUST CRATES').length).toBeGreaterThan(300);
    expect(listed('RUST CRATES').filter((p) => !crates.has(p))).toEqual([]);
  });

  it('names every npm package in the app', () => {
    // The dependencies, and the development tools whose code the build puts into the app.
    const built = ['svelte', 'clsx', 'vite', 'rolldown'];
    const shipped = packages.filter(([path, p]) => !p.dev || built.includes(nameOf(path))).map(([path, p]) => `${nameOf(path)} ${p.version}`);
    expect(shipped.filter((p) => !listed('NPM PACKAGES').includes(p))).toEqual([]);
  });
});
