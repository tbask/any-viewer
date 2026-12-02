import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as { version: string; peerDependencies: Record<string, string> };

describe('packages', () => {
  it('the bindings have the version of the core and ask for that core', () => {
    const core = read('../package.json');
    const range = `^${core.version}`;
    for (const path of ['../packages/angular/package.json', '../packages/react/package.json']) {
      const binding = read(path);
      expect(binding.version, path).toBe(core.version);
      expect(binding.peerDependencies['any-viewer'], path).toBe(range);
    }
  });

  it('the React package re-exports the binding of the core', () => {
    for (const file of ['index.js', 'index.d.ts']) {
      expect(readFileSync(new URL(`../packages/react/${file}`, import.meta.url), 'utf8')).toContain("export * from 'any-viewer/react';");
    }
  });
});
