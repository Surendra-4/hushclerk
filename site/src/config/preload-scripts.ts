import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';

/** The scripts a page names itself: those of its islands, and its own. */
const NAMED = /(?:component-url|renderer-url|src)="(\/_astro\/[^"]+\.js)"/g;

/** Every script that `named` need before they can run, themselves included. `imports` has what each one imports. */
export function withImports(named: Iterable<string>, imports: ReadonlyMap<string, readonly string[]>): string[] {
  const all = new Set(named);
  // What is added on the way is gone through as well.
  for (const script of all) for (const needed of imports.get(script) ?? []) all.add(needed);
  return [...all];
}

/** How the hero of a page that holds a tool is marked, in ToolPage.astro. */
const TOOL = 'data-tool-hero';

/**
 * Has the page of a tool ask for all its scripts at once. Astro names the first of them in the page. What
 * that one imports a browser learns when it has come, and what those import after that, so a tool answers
 * three journeys to the host later than it could, and over a poor connection a journey takes seconds.
 *
 * They are asked for as the least pressing of what the page needs, behind its styles and its typeface: the
 * words come first. A page to read has no tool to wait for, and is left as it is.
 */
export function preloadScripts(): AstroIntegration {
  const imports = new Map<string, string[]>();
  return {
    name: 'preload-scripts',
    hooks: {
      'astro:config:setup': ({ command, updateConfig }) => {
        if (command !== 'build') return;
        updateConfig({
          vite: {
            plugins: [
              {
                name: 'note-imports',
                generateBundle: {
                  // After Vite has taken out the parts that held nothing but styles.
                  order: 'post',
                  handler: (_options, bundle) => {
                    for (const part of Object.values(bundle)) {
                      if (part.type === 'chunk') imports.set(`/${part.fileName}`, part.imports.map((name) => `/${name}`));
                    }
                  },
                },
              },
            ],
          },
        });
      },
      'astro:build:done': async ({ dir }) => {
        const root = fileURLToPath(dir);
        const pages = (await readdir(root, { recursive: true })).filter((path) => path.endsWith('.html'));
        for (const path of pages) {
          const html = await readFile(`${root}/${path}`, 'utf8');
          if (!html.includes(TOOL)) continue;
          const scripts = withImports(
            [...html.matchAll(NAMED)].map(([, script]) => script),
            imports,
          );
          const links = scripts.map((script) => `<link rel="modulepreload" fetchpriority="low" href="${script}">`).join('');
          await writeFile(`${root}/${path}`, html.replace('</head>', `${links}</head>`));
        }
      },
    },
  };
}
