import preact from '@astrojs/preact';
import sitemap from '@astrojs/sitemap';
import type { AstroIntegration } from 'astro';
import { defineConfig } from 'astro/config';
import { checkCheckout } from './src/config/checkout-check';
import { checkPageViews } from './src/config/page-views-check';
import { preloadScripts } from './src/config/preload-scripts';
import { checkSiteVerification } from './src/config/site-verification';
import { offers, refunds } from './src/content/pricing';
import { updatedOn } from './src/content/updated';

/**
 * Stops a build with settings the site cannot stand behind before anything is written. A build that
 * stopped later would leave what it was given, a private key too, among the files in dist.
 */
const settingsCheck: AstroIntegration = {
  name: 'settings-check',
  hooks: {
    'astro:config:setup': ({ command, updateConfig }) => {
      if (command !== 'build') return;
      const { ALLOW_PROVISIONAL_PRICES_ON_SALE, SITE_URL, VERCEL } = process.env;
      // Vercel sets VERCEL in its own builds. What is built there goes on the web, where the placeholder
      // below would tell search engines that every page is a copy of one on a site that does not exist.
      if (VERCEL && !SITE_URL) {
        throw new Error('SITE_URL is not set. Set it to the public address of the site, such as https://hushclerk.example.');
      }
      updateConfig({
        vite: {
          plugins: [
            {
              name: 'settings-check',
              // `env` holds every PUBLIC_ setting, from the environment and from .env files, as the pages get them.
              configResolved: ({ env }) => {
                checkPageViews(env);
                checkSiteVerification(env);
                checkCheckout({ ...env, ALLOW_PROVISIONAL_PRICES_ON_SALE, VERCEL }, offers, refunds);
              },
            },
          ],
        },
      });
    },
  },
};

/** Serves the component gallery at /dev/kit/ while developing. A production build has no such route. */
const devGallery: AstroIntegration = {
  name: 'dev-gallery',
  hooks: {
    'astro:config:setup': ({ command, injectRoute }) => {
      if (command === 'dev') injectRoute({ pattern: '/dev/kit/', entrypoint: './src/ui/dev/gallery.astro' });
    },
  },
};

export default defineConfig({
  // An empty SITE_URL, as a build system passes for a variable nobody set, counts as unset.
  site: process.env.SITE_URL || 'https://hushclerk.example',
  output: 'static',
  trailingSlash: 'always',
  integrations: [
    settingsCheck,
    preact(),
    sitemap({ serialize: (page) => ({ ...page, lastmod: updatedOn(new URL(page.url).pathname) }) }),
    preloadScripts(),
    devGallery,
  ],
  devToolbar: { enabled: false },
  // The default highlighter, Shiki, colours code with inline styles, which the policy below refuses.
  markdown: { syntaxHighlight: false },
  security: {
    // The privacy promise, held by the browser: a page talks to its own origin and to nothing else.
    // Astro adds the hashes of the inline scripts and styles it emits, in production builds only.
    csp: {
      directives: [
        "default-src 'self'",
        "img-src 'self' data: blob:",
        "font-src 'self'",
        "connect-src 'self'",
        "worker-src 'self' blob:",
        // No page is ever shown inside another. A mail message is, in a frame, but as text handed to
        // it (srcdoc), which this does not govern. It stops a frame from being led anywhere else.
        "frame-src 'none'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'none'",
      ],
      // 'wasm-unsafe-eval' permits compiling WebAssembly and nothing else that eval covers.
      scriptDirective: { resources: ["'self'", "'wasm-unsafe-eval'"] },
      styleDirective: { resources: ["'self'"] },
    },
  },
  vite: {
    // The preview and the browser tests each expect their own port: fail rather than take the next one.
    server: { strictPort: true },
    preview: { strictPort: true },
    // Workers start as modules, so build them as modules: the default format, a plain script,
    // fails the build on top-level await, which dev accepts.
    worker: { format: 'es' },
  },
});
