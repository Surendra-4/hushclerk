import { workerCount, wrap } from '@odt/app-kit';
import type { Remote } from '@odt/app-kit';
import { startWorker } from '../../ui/start-worker';
import type { ReplaceApi } from './replace.worker';
import workerUrl from './replace.worker?worker&url';

/** One worker running the engine. */
export type Engine = Remote<ReplaceApi>;

interface Slot {
  engine: Engine;
  /** Whether the worker's code arrived. Never rejects. */
  loaded: Promise<boolean>;
}

/** How long a replacement worker gets to load before the worker it was to replace is kept instead. */
const LOAD_TIMEOUT_MS = 5000;

function start(): Slot {
  const engine = wrap<ReplaceApi>(startWorker(workerUrl));
  return {
    engine,
    loaded: engine.ready().then(
      () => true,
      () => false,
    ),
  };
}

const timedOut = (): Promise<false> => new Promise((resolve) => setTimeout(() => resolve(false), LOAD_TIMEOUT_MS));

export interface EnginePool {
  /** The workers whose code has loaded, once every worker has loaded or failed to. Empty when none could. */
  engines(): Promise<Engine[]>;
  /**
   * Stops whatever the workers are doing, by putting a new worker in each one's place. The calls
   * they were running reject with AppKitError 'worker-terminated'.
   */
  restart(): void;
  /** Starts a worker in place of one that has died and returns it. Calls made to it at once are answered when it has loaded. */
  replace(dead: Engine): Engine;
  /** Stops every worker for good. */
  stop(): void;
}

/**
 * Starts the engine's workers. They are started when the page opens and not when the first file
 * arrives, so that the tool keeps working after the visitor has gone offline to see for themselves
 * that nothing is uploaded.
 */
export function startEnginePool(): EnginePool {
  const slots = Array.from({ length: workerCount() }, start);
  let swapping: Promise<void> = Promise.resolve();

  // Offline, the worker's script may not be fetchable a second time. So a worker is stopped only
  // once its replacement has loaded; failing that it finishes the file it is on and stays.
  const swap = async (index: number): Promise<void> => {
    const fresh = start();
    if (await Promise.race([fresh.loaded, timedOut()])) {
      slots[index].engine.terminate();
      slots[index] = fresh;
    } else {
      fresh.engine.terminate();
    }
  };

  return {
    async engines() {
      await swapping;
      const loaded = await Promise.all(slots.map((slot) => slot.loaded));
      return slots.filter((_, index) => loaded[index]).map((slot) => slot.engine);
    },

    restart() {
      // One round after another, so that a second round replaces the workers the first put in.
      swapping = swapping.then(async () => {
        await Promise.all(slots.map((_, index) => swap(index)));
      });
    },

    replace(dead) {
      const index = slots.findIndex((slot) => slot.engine === dead);
      if (index < 0) return dead;
      slots[index] = start();
      return slots[index].engine;
    },

    stop() {
      for (const slot of slots) slot.engine.terminate();
    },
  };
}
