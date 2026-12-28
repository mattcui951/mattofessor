// Writes public/licenses.txt, the licence texts of everything the app ships (Settings > Licences).
// Run from anywhere: node tools/licenses.mjs. Needs npm ci done and cargo on PATH.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const kept = join(root, 'tools', 'licenses');
const TARGETS = ['x86_64-pc-windows-msvc', 'x86_64-apple-darwin', 'aarch64-apple-darwin'];
const LICENCE_NAME = /^(licen[cs]e|copying|copyright|notice|unlicense)/i;
const SOURCE_CODE = /\.(rs|js|mjs|cjs|ts|json|c|h|py)$/i;

const read = (path) => readFileSync(path, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim();
const by = (key) => (a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);

/** Every licence, copying, copyright and notice file under a package's folder. */
function licenceFiles(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).replaceAll('\\', '/'))
    .filter((path) => {
      const names = path.split('/');
      if (names.includes('node_modules') || names[0] === 'target' || SOURCE_CODE.test(path)) return false;
      return names.some((n) => LICENCE_NAME.test(n));
    })
    .sort()
    .map((path) => ({ file: path, text: read(join(dir, path)) }));
}

/** The standard texts of a licence expression's ids, for a part that ships none. */
function standard(expression) {
  const ids = [...new Set(expression.split(/\s+(?:OR|AND)\s+|\/|[()]/).map((s) => s.trim()).filter(Boolean))].sort();
  return ids.map((id) => ({ file: `standard ${id} text`, text: read(join(kept, `${id}.txt`)) }));
}

/** The packages whose code is in the built app: what the build puts in, and every dependency. */
async function npmParts() {
  const dirs = new Set();
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages;
  for (const [path, p] of Object.entries(lock)) if (path && !p.dev) dirs.add(join(root, path));
  await build({
    root,
    logLevel: 'silent',
    build: { write: false },
    plugins: [{
      name: 'shipped-packages',
      generateBundle(_, bundle) {
        for (const chunk of Object.values(bundle)) {
          const ids = chunk.type === 'chunk' ? Object.entries(chunk.modules).filter(([, m]) => m.renderedLength > 0).map(([id]) => id) : (chunk.originalFileNames ?? []);
          for (const id of ids) {
            // Helpers the build tools inject into the bundle.
            const helper = /^\0(vite|rolldown)\//.exec(id)?.[1];
            const found = helper ? `node_modules/${helper}` : /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(id.replaceAll('\\', '/'))?.[0];
            if (found) dirs.add(join(found.startsWith('node_modules') ? root : '', found));
          }
        }
      },
    }],
  });
  const parts = new Map();
  for (const dir of dirs) {
    const p = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    const repo = (typeof p.repository === 'string' ? p.repository : p.repository?.url)?.replace(/^git\+/, '').replace(/^git:\/\//, 'https://').replace(/\.git$/, '');
    const authors = [p.author, ...(p.contributors ?? [])].filter(Boolean).map((a) => (typeof a === 'string' ? a : a.name));
    const link = /^[\w.-]+\/[\w.-]+$/.test(repo ?? '') ? `https://github.com/${repo}` : repo?.startsWith('http') ? repo : (p.homepage ?? `https://www.npmjs.com/package/${p.name}`);
    parts.set(`${p.name} ${p.version}`, { name: p.name, version: p.version, licence: p.license, link, authors, files: licenceFiles(dir) });
  }
  return [...parts.values()];
}

/** Every crate reached through normal dependencies on any of the three systems. */
function crateParts() {
  const parts = new Map();
  for (const target of TARGETS) {
    const meta = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--locked', '--filter-platform', target, '--manifest-path', join(root, 'src-tauri', 'Cargo.toml')], { maxBuffer: 1 << 28, encoding: 'utf8' }));
    const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
    const packages = new Map(meta.packages.map((p) => [p.id, p]));
    const seen = new Set();
    const queue = [meta.resolve.root];
    while (queue.length) {
      const id = queue.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      for (const dep of nodes.get(id).deps) if (dep.dep_kinds.some((k) => k.kind === null)) queue.push(dep.pkg);
    }
    seen.delete(meta.resolve.root);
    for (const id of seen) {
      const p = packages.get(id);
      const link = p.repository ?? p.homepage ?? `https://crates.io/crates/${p.name}`;
      parts.set(id, { name: p.name, version: p.version, licence: p.license ?? 'see its licence file', link, authors: p.authors, dir: dirname(p.manifest_path), licenceFile: p.license_file });
    }
  }
  return [...parts.values()].map(({ dir, licenceFile, ...p }) => {
    const files = licenceFiles(dir);
    if (licenceFile && !files.some((f) => f.file === basename(licenceFile))) files.push({ file: basename(licenceFile), text: read(join(dir, licenceFile)) });
    return { ...p, dir, files };
  });
}

/** What is in the app or its installer and in neither lock file's list. */
function otherParts(crates) {
  const file = (name, as = name) => ({ file: as, text: read(join(kept, name)) });
  const sqlite = crates.find((c) => c.name === 'libsqlite3-sys');
  // SQLite's own statement, from the header libsqlite3-sys builds it with.
  const header = readFileSync(join(sqlite.dir, 'sqlite3', 'sqlite3.h'), 'utf8').replace(/\r\n?/g, '\n');
  const blessing = header.slice(header.indexOf('** The author disclaims'), header.indexOf('**********', header.indexOf('** The author disclaims'))).replace(/^\*\* ?/gm, '').trim();
  return [
    { name: `SQLite (built in by ${sqlite.name} ${sqlite.version})`, licence: 'public domain', link: 'https://sqlite.org/copyright.html', authors: [], files: [{ file: 'sqlite3.h', text: blessing }] },
    { name: 'Microsoft WebView2 loader (Windows)', licence: 'BSD-3-Clause', link: 'https://www.nuget.org/packages/Microsoft.Web.WebView2', authors: [], files: [file('webview2-LICENSE.txt', 'LICENSE.txt'), file('webview2-NOTICE.txt', 'NOTICE.txt')] },
    { name: 'NSIS installer, uninstaller and plugins (Windows)', licence: 'Zlib AND bzip2 AND CPL-1.0', link: 'https://nsis.sourceforge.io', authors: [], files: [file('nsis-COPYING.txt', 'COPYING')] },
    { name: 'nsis_tauri_utils installer plugin (Windows)', licence: 'MIT OR Apache-2.0', link: 'https://github.com/tauri-apps/nsis-tauri-utils', authors: [], files: [file('nsis-tauri-utils-LICENSE_APACHE-2.0.txt', 'LICENSE_APACHE-2.0'), file('nsis-tauri-utils-LICENSE_MIT.txt', 'LICENSE_MIT')] },
    { name: 'Rust standard library', licence: 'MIT OR Apache-2.0', link: 'https://github.com/rust-lang/rust', authors: ['The Rust Project Developers'], files: standard('MIT OR Apache-2.0') },
  ];
}

function credits() {
  const en = readFileSync(join(root, 'src', 'lib', 'locales', 'en.ts'), 'utf8');
  const riot = /'settings\.legal': '((?:\\.|[^'\\])*)'/.exec(en)[1].replace(/\\(.)/g, '$1');
  return [
    riot,
    'https://www.riotgames.com/en/legal',
    '',
    'Hextech ARAM win rates: AramHex data by czgreat, licensed CC BY-NC 4.0.',
    'https://github.com/czgreat/aramhex-data',
    'https://creativecommons.org/licenses/by-nc/4.0/',
    '',
    'Hextech ARAM champion changes: League of Legends Wiki text, licensed CC BY-SA 3.0.',
    'https://wiki.leagueoflegends.com/en-us/ARAM:_Mayhem',
    'https://creativecommons.org/licenses/by-sa/3.0/',
  ].join('\n');
}

const npm = (await npmParts()).sort(by((p) => `${p.name} ${p.version}`));
const crates = crateParts().sort(by((p) => `${p.name} ${p.version}`));
const others = otherParts(crates);
const app = { name: 'Mattofessor', licence: 'Mattofessor licence', link: 'https://github.com/mattcui951/mattofessor', authors: [], files: [{ file: 'LICENSE', text: read(join(root, 'LICENSE')) }] };

/** Identical texts appear once: text -> the parts that use it. */
const texts = new Map();
function list(part) {
  const label = part.version ? `${part.name} ${part.version}` : part.name;
  const missing = !part.files.length;
  const files = missing ? standard(part.licence) : part.files;
  for (const f of files) {
    if (!texts.has(f.text)) texts.set(f.text, []);
    texts.get(f.text).push(`${label} (${f.file})`);
  }
  const lines = [`- ${label} | ${part.licence} | ${part.link}`];
  if (missing) lines.push(`  Ships no licence file; the standard text of its licence id applies. Authors: ${part.authors.join(', ') || 'not listed by the package'}.`);
  if (/MPL-2\.0/.test(part.licence)) lines.push(`  MPL-2.0: its source code is available at ${part.link}`);
  return lines.join('\n');
}

const rule = '-'.repeat(78);
const section = (title, body) => `${rule}\n${title}\n${rule}\n\n${body}`;
const out = [
  'Mattofessor: licences',
  section('CREDITS', credits()),
  section('MATTOFESSOR', list(app)),
  section('NPM PACKAGES', npm.map(list).join('\n')),
  section('RUST CRATES', crates.map(list).join('\n')),
  section('OTHER PARTS', others.map(list).join('\n')),
  section('LICENCE TEXTS', [...texts].map(([text, users]) => `${rule}\nUsed by:\n${users.map((u) => `  ${u}`).join('\n')}\n\n${text}`).join('\n\n')),
].join('\n\n') + '\n';

writeFileSync(join(root, 'public', 'licenses.txt'), out);
const bare = [...npm, ...crates].filter((p) => !p.files.length).map((p) => `${p.name} ${p.version}`);
console.log(`public/licenses.txt: ${Buffer.byteLength(out)} bytes, ${npm.length} npm packages, ${crates.length} crates, ${texts.size} texts`);
console.log(`no licence file (${bare.length}): ${bare.join(', ')}`);
