import preact from '@astrojs/preact';
import sitemap from '@astrojs/sitemap';
import type { AstroIntegration } from 'astro';
import { defineConfig } from 'astro/config';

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
  integrations: [preact(), sitemap(), devGallery],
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
