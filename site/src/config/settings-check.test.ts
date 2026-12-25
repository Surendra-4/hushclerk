import { generateKeyPair } from '@odt/license/mint';
import type { AstroIntegration } from 'astro';
import { describe, expect, it } from 'vitest';
import config from '../../astro.config';

interface SettingsPlugin {
  configResolved: (resolved: { env: Record<string, unknown> }) => void;
}

/** What the config of the site itself adds to Vite for `command` to check the settings with. */
function pluginsFor(command: 'build' | 'dev'): SettingsPlugin[] {
  const integrations = (config.integrations ?? []).flat().filter((one): one is AstroIntegration => Boolean(one));
  const setUp = integrations.find(({ name }) => name === 'settings-check')?.hooks['astro:config:setup'];
  if (setUp === undefined) throw new Error('No integration in astro.config.ts checks the settings of a build');

  const plugins: SettingsPlugin[] = [];
  const updateConfig = (update: { vite: { plugins: SettingsPlugin[] } }): void => void plugins.push(...update.vite.plugins);
  // Astro hands the hook much more, of which this one uses nothing.
  void setUp({ command, updateConfig } as unknown as Parameters<typeof setUp>[0]);
  return plugins;
}

describe('the settings of a build', () => {
  it('are checked by the config itself, so that a private key stops the build before anything is written', async () => {
    const { publicKey, privateKey } = await generateKeyPair();
    const build = (key: string) => (): void => {
      for (const plugin of pluginsFor('build')) plugin.configResolved({ env: { PUBLIC_LICENSE_PUBLIC_KEY: key } });
    };

    expect(build(privateKey)).toThrow('PUBLIC_LICENSE_PUBLIC_KEY holds a private key');
    expect(build(publicKey)).not.toThrow();
  });

  it('are left alone while developing', () => {
    expect(pluginsFor('dev')).toEqual([]);
  });
});
