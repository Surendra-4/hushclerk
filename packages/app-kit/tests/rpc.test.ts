import { afterEach, describe, expect, it } from 'vitest';
import { AppKitError, expose, neverStarted, transfer, wrap } from '../src/index';
import { fakeWorker } from './fake-worker';

class EngineError extends Error {
  override readonly name = 'EngineError';
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const stops: (() => void)[] = [];

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

function start<T extends object>(api: T) {
  const fake = fakeWorker();
  expose(api, fake.scope);
  const remote = wrap<T>(fake.worker);
  stops.push(() => remote.terminate());
  return { remote, ...fake };
}

const forever = (): Promise<void> => new Promise(() => {});

describe('worker RPC', () => {
  it('calls a worker function and resolves with what it returns', async () => {
    const { remote } = start({
      add: (a: number, b: number) => a + b,
      async describe(file: { name: string; modified: Date; bytes: Uint8Array }) {
        return `${file.name}, ${file.bytes.length} bytes, ${file.modified.toISOString()}`;
      },
    });

    await expect(remote.add(2, 3)).resolves.toBe(5);
    await expect(
      remote.describe({ name: 'a.docx', modified: new Date(0), bytes: new Uint8Array(4) }),
    ).resolves.toBe('a.docx, 4 bytes, 1970-01-01T00:00:00.000Z');
  });

  it('matches each answer to its call when they finish out of order', async () => {
    const { remote } = start({
      wait: (ms: number) => new Promise<number>((resolve) => setTimeout(resolve, ms, ms)),
    });

    await expect(Promise.all([remote.wait(40), remote.wait(1)])).resolves.toEqual([40, 1]);
  });

  it('turns a function argument into a callback the worker can call until the call settles', async () => {
    let kept: ((done: number, total: number) => void) | undefined;
    const { remote } = start({
      async count(to: number, onProgress: (done: number, total: number) => void) {
        kept = onProgress;
        for (let done = 1; done <= to; done++) {
          onProgress(done, to);
          await Promise.resolve();
        }
        return 'finished';
      },
      ping: () => 'pong',
    });
    const seen: [number, number][] = [];

    await expect(remote.count(3, (done, total) => seen.push([done, total]))).resolves.toBe('finished');
    expect(seen).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);

    kept?.(4, 3);
    await remote.ping();
    expect(seen).toHaveLength(3);
  });

  it('rejects with the name, message and code of an error thrown in the worker', async () => {
    const { remote } = start({
      open(): never {
        throw new EngineError('password-protected', 'The file needs a password');
      },
    });

    const error: unknown = await remote.open().catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({
      name: 'EngineError',
      message: 'The file needs a password',
      code: 'password-protected',
    });
  });

  it('rejects with an Error when the worker throws something else', async () => {
    const { remote } = start({
      async open(): Promise<never> {
        throw 'out of cheese';
      },
    });

    const error: unknown = await remote.open().catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ name: 'Error', message: 'out of cheese' });
    expect(error).not.toHaveProperty('code');
  });

  it('rejects a call to a function the worker does not expose', async () => {
    const fake = fakeWorker();
    expose({}, fake.scope);
    const remote = wrap<{ missing(): void }>(fake.worker);
    stops.push(() => remote.terminate());

    await expect(remote.missing()).rejects.toMatchObject({ name: 'TypeError', message: /"missing"/ });
  });

  it('moves a returned value marked with transfer instead of copying it', async () => {
    let sent: Uint8Array | undefined;
    const { remote } = start({
      read() {
        sent = new Uint8Array([1, 2, 3]);
        return transfer(sent, [sent.buffer]);
      },
    });

    await expect(remote.read()).resolves.toEqual(new Uint8Array([1, 2, 3]));
    expect(sent).toHaveLength(0);
  });

  it('moves an argument marked with transfer', async () => {
    const { remote } = start({
      sum: (bytes: Uint8Array) => bytes.reduce((total, byte) => total + byte, 0),
    });
    const bytes = new Uint8Array([1, 2, 3]);

    await expect(remote.sum(transfer(bytes, [bytes.buffer]))).resolves.toBe(6);
    expect(bytes).toHaveLength(0);
  });

  it('moves a value marked with transfer when the worker hands it to a callback', async () => {
    let sent: Uint8Array | undefined;
    const { remote } = start({
      produce(onFile: (file: { name: string; bytes: Uint8Array }) => void) {
        sent = new Uint8Array([7, 8]);
        onFile(transfer({ name: 'a.pdf', bytes: sent }, [sent.buffer]));
      },
    });
    const received: { name: string; bytes: Uint8Array }[] = [];

    await remote.produce((file) => received.push(file));

    expect(received).toEqual([{ name: 'a.pdf', bytes: new Uint8Array([7, 8]) }]);
    expect(sent).toHaveLength(0);
  });

  it('rejects a call whose argument cannot be cloned, and keeps working', async () => {
    const { remote } = start({ echo: (value: unknown) => value });

    await expect(remote.echo({ nested: () => {} })).rejects.toMatchObject({ name: 'DataCloneError' });
    await expect(remote.echo('still here')).resolves.toBe('still here');
  });

  it('rejects a call whose result cannot be cloned', async () => {
    const { remote } = start({ make: () => ({ nested: () => {} }) });

    await expect(remote.make()).rejects.toMatchObject({ name: 'DataCloneError' });
  });

  it('rejects running and later calls once terminated', async () => {
    const { remote, isTerminated } = start({ forever });
    const running = remote.forever();

    remote.terminate();

    const error: unknown = await running.catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(AppKitError);
    expect(error).toMatchObject({ name: 'AppKitError', code: 'worker-terminated' });
    await expect(remote.forever()).rejects.toMatchObject({ code: 'worker-terminated' });
    expect(isTerminated()).toBe(true);
  });

  it('stops the worker and rejects its calls when it fails with an uncaught error', async () => {
    const { remote, crash, isTerminated } = start({ forever });
    const running = remote.forever();

    crash('Uncaught RangeError: Array buffer allocation failed');

    const error: unknown = await running.catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(AppKitError);
    expect(error).toMatchObject({
      code: 'worker-crashed',
      message: 'Uncaught RangeError: Array buffer allocation failed',
    });
    await expect(remote.forever()).rejects.toMatchObject({ code: 'worker-crashed' });
    expect(isTerminated()).toBe(true);
  });

  it('tells a worker whose script did not arrive from one that died at its work', async () => {
    const [missing, dying] = [start({ forever }), start({ forever })];
    const [first, second] = [missing.remote.forever(), dying.remote.forever()];
    missing.failToLoad();
    dying.crash('Uncaught RangeError: Array buffer allocation failed');

    const [notArrived, died]: unknown[] = await Promise.all([first, second].map((call) => call.catch((reason: unknown) => reason)));
    expect(notArrived).toMatchObject({ code: 'worker-crashed' });
    expect(neverStarted(notArrived)).toBe(true);
    expect(neverStarted(died)).toBe(false);
    expect(neverStarted(new Error('something else'))).toBe(false);
  });

  it('knows a worker that has answered once as started, whatever it says at its end', async () => {
    const { remote, failToLoad } = start({ ping: () => 'pong', forever });
    expect(await remote.ping()).toBe('pong');
    const waiting = remote.forever();
    failToLoad();
    const died: unknown = await waiting.catch((reason: unknown) => reason);
    expect(died).toMatchObject({ code: 'worker-crashed' });
    expect(neverStarted(died)).toBe(false);
  });

  it('can be returned from an async function without being taken for a promise', async () => {
    const { remote } = start({ ping: () => 'pong' });

    const same = await (async () => remote)();

    await expect(same.ping()).resolves.toBe('pong');
  });
});
