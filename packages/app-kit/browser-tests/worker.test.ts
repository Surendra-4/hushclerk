import { afterEach, describe, expect, it } from 'vitest';
import { AppKitError, transfer, wrap } from '../src/index';
import type { Remote } from '../src/index';
import type { EngineApi } from './engine.worker';

const stops: (() => void)[] = [];

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

function startEngine(): { worker: Worker; engine: Remote<EngineApi> } {
  const worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
  const engine = wrap<EngineApi>(worker);
  stops.push(() => engine.terminate());
  return { worker, engine };
}

describe('worker RPC with a real worker', () => {
  it('runs the call off the page, on a file the page hands over, and reports progress', async () => {
    const { engine } = startEngine();
    const file = new File([new Uint8Array(2500).fill(3)], 'report.docx');
    const progress: [number, number][] = [];

    const sum = await engine.sum(file, (done, total) => progress.push([done, total]));

    expect(sum).toBe(7500);
    expect(progress).toEqual([
      [1000, 2500],
      [2000, 2500],
      [2500, 2500],
    ]);
    await expect(engine.hasDocument()).resolves.toBe(false);
  });

  it('moves buffers marked with transfer in both directions', async () => {
    const { engine } = startEngine();
    const bytes = new Uint8Array([1, 2, 3]);

    const reversed = await engine.reverse(transfer(bytes, [bytes.buffer]));

    expect(bytes).toHaveLength(0);
    expect([...reversed]).toEqual([3, 2, 1]);
  });

  it('rejects with the name, message and code of the error the worker threw', async () => {
    const { engine } = startEngine();

    await expect(engine.open()).rejects.toMatchObject({
      name: 'EngineError',
      message: 'The file needs a password',
      code: 'password-protected',
    });
  });

  it('rejects a running call when terminated', async () => {
    const { engine } = startEngine();
    const running = engine.forever();

    engine.terminate();

    await expect(running).rejects.toMatchObject({ name: 'AppKitError', code: 'worker-terminated' });
  });

  it('rejects running calls when the worker fails with an uncaught error', async () => {
    const { worker, engine } = startEngine();
    // Left alone the error also reaches the page, where the test runner counts it as a failure.
    worker.addEventListener('error', (event) => event.preventDefault());
    const running = engine.forever();

    await engine.failLater();

    const error: unknown = await running.catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(AppKitError);
    expect(error).toMatchObject({ code: 'worker-crashed', message: expect.stringContaining('engine bug') });
    await expect(engine.forever()).rejects.toMatchObject({ code: 'worker-crashed' });
  });

  it('rejects calls to a worker whose script cannot be loaded', async () => {
    const engine = wrap<EngineApi>(new Worker('/no-such-worker.js', { type: 'module' }));

    await expect(engine.hasDocument()).rejects.toMatchObject({ name: 'AppKitError', code: 'worker-crashed' });
  });
});
