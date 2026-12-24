import { expose, transfer } from '../src/index';

class EngineError extends Error {
  override readonly name = 'EngineError';
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const api = {
  /** Reads a file as an engine would, reporting progress every thousand bytes. */
  async sum(file: File, onProgress: (done: number, total: number) => void): Promise<number> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let sum = 0;
    for (let done = 1; done <= bytes.length; done++) {
      sum += bytes[done - 1];
      if (done % 1000 === 0 || done === bytes.length) onProgress(done, bytes.length);
    }
    return sum;
  },

  reverse(bytes: Uint8Array): Uint8Array {
    const reversed = bytes.slice().reverse();
    return transfer(reversed, [reversed.buffer]);
  },

  open(): never {
    throw new EngineError('password-protected', 'The file needs a password');
  },

  forever: (): Promise<never> => new Promise(() => {}),

  /** Throws outside any call, as a bug in a timer or an event handler would. */
  failLater(): void {
    setTimeout(() => {
      throw new Error('engine bug');
    });
  },

  hasDocument: (): boolean => 'document' in globalThis,
};

export type EngineApi = typeof api;

expose(api);
