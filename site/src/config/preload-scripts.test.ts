import { describe, expect, it } from 'vitest';
import { withImports } from './preload-scripts';

describe('the scripts a page asks for ahead', () => {
  const imports = new Map([
    ['/tool.js', ['/kit.js', '/signals.js']],
    ['/kit.js', ['/preact.js']],
    ['/signals.js', ['/preact.js']],
    ['/preact.js', ['/runtime.js']],
    // Two that need each other do not go round for ever.
    ['/runtime.js', ['/preact.js']],
  ]);

  it('are those it names and all they import, each once', () => {
    expect(withImports(['/tool.js', '/header.js'], imports)).toEqual([
      '/tool.js',
      '/header.js',
      '/kit.js',
      '/signals.js',
      '/preact.js',
      '/runtime.js',
    ]);
  });

  it('are none on a page without scripts', () => {
    expect(withImports([], imports)).toEqual([]);
  });
});
