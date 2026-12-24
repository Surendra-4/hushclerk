/**
 * Builds the site for the browser tests. Paid features need a licence key, and a key is only good
 * against the public key built into the site. So each run gets a key pair of its own: the public
 * half goes into the build, and the private half is kept beside it for `mintTestLicence`. Nothing
 * here is a real key, and nothing is committed.
 */
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { generateKeyPair } from '@odt/license/mint';
import { testKeyFile } from './licence';

const keys = await generateKeyPair();
await mkdir(dirname(testKeyFile), { recursive: true });
await writeFile(testKeyFile, JSON.stringify(keys), { mode: 0o600 });

const build = spawnSync('npm', ['run', 'build'], {
  stdio: 'inherit',
  env: { ...process.env, PUBLIC_LICENSE_PUBLIC_KEY: keys.publicKey },
});
process.exitCode = build.status ?? 1;
