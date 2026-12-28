import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

let folder: string;
/** Without what git tells to its hooks, which would take these commits to the repository of the app. */
const outside = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
const env = { ...outside, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@localhost', ...args], { cwd: folder, env, stdio: 'pipe' });
const commit = () => git('commit', '--allow-empty', '-m', 'test');
const version = (root = folder) => execFileSync(join(root, 'packaging/version.sh'), { env, encoding: 'utf8', stdio: 'pipe' }).trim();

function writeCode(root: string): void {
    mkdirSync(join(root, 'packaging'), { recursive: true });
    cpSync(new URL('../packaging/version.sh', import.meta.url), join(root, 'packaging/version.sh'));
    writeFileSync(join(root, 'package.json'), '{\n  "name": "zsa-helper",\n  "version": "0.1.0",\n  "private": true\n}\n');
}

beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'zsa-helper-version-'));
    writeCode(folder);
});
afterEach(() => rmSync(folder, { recursive: true }));

it('grows with each commit, before and after the release', () => {
    git('init');
    commit();
    expect(version()).toBe('0.1.0~dev1');
    commit();
    expect(version()).toBe('0.1.0~dev2');
    git('tag', 'v0.1.0');
    expect(version()).toBe('0.1.0');
    commit();
    expect(version()).toBe('0.1.0+dev3');
});

it('fails with git, instead of telling the one of the release', () => {
    git('init');
    commit();
    writeFileSync(join(folder, '.git/HEAD'), 'broken');
    expect(() => version()).toThrow();
});

it('is the one of the release without its history, also inside another repository', () => {
    expect(version()).toBe('0.1.0');
    git('init');
    commit();
    const inside = join(folder, 'inside');
    writeCode(inside);
    expect(version(inside)).toBe('0.1.0');
});
