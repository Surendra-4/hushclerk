import { afterEach, describe, expect, it, vi } from 'vitest';
import { mapConcurrent, workerCount } from '../src/index';

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const numbers = (count: number): number[] => Array.from({ length: count }, (_, index) => index);

describe('mapConcurrent', () => {
  it('returns one outcome per item in input order, whatever order the tasks finish in', async () => {
    const outcomes = await mapConcurrent(
      [30, 1, 10],
      async (ms, index) => {
        await sleep(ms);
        return `${index}:${ms}`;
      },
      { limit: 3 },
    );

    expect(outcomes).toEqual([
      { status: 'fulfilled', value: '0:30' },
      { status: 'fulfilled', value: '1:1' },
      { status: 'fulfilled', value: '2:10' },
    ]);
  });

  it('keeps as many tasks running as the limit allows, and no more', async () => {
    let running = 0;
    let peak = 0;

    await mapConcurrent(
      numbers(20),
      async () => {
        peak = Math.max(peak, ++running);
        await sleep(2);
        running--;
      },
      { limit: 3 },
    );

    expect(peak).toBe(3);
  });

  it('records an item that fails and carries on with the rest', async () => {
    const damaged = new Error('damaged');

    const outcomes = await mapConcurrent(
      ['a', 'b', 'c'],
      async (name) => {
        if (name === 'b') throw damaged;
        return name.toUpperCase();
      },
      { limit: 2 },
    );

    expect(outcomes).toEqual([
      { status: 'fulfilled', value: 'A' },
      { status: 'rejected', reason: damaged },
      { status: 'fulfilled', value: 'C' },
    ]);
  });

  it('gives every running task a slot no other running task holds', async () => {
    const held = new Set<number>();
    const used = new Set<number>();
    let clashes = 0;

    await mapConcurrent(
      numbers(24),
      async (_item, index, slot) => {
        if (held.has(slot)) clashes++;
        held.add(slot);
        used.add(slot);
        await sleep(1 + (index % 3));
        held.delete(slot);
      },
      { limit: 4 },
    );

    expect(clashes).toBe(0);
    expect([...used].sort()).toEqual([0, 1, 2, 3]);
  });

  it("starts no further tasks and rejects with the signal's reason when aborted", async () => {
    const controller = new AbortController();
    const cancelled = new Error('cancelled by the visitor');
    const started: number[] = [];

    const run = mapConcurrent(
      numbers(6),
      async (item) => {
        started.push(item);
        if (item === 1) controller.abort(cancelled);
        await sleep(5);
      },
      { limit: 2, signal: controller.signal },
    );

    await expect(run).rejects.toBe(cancelled);
    await sleep(25);
    expect(started).toEqual([0, 1]);
  });

  it('starts nothing when the signal has already been aborted', async () => {
    const task = vi.fn(async () => {});

    const run = mapConcurrent(numbers(3), task, { limit: 2, signal: AbortSignal.abort() });

    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    expect(task).not.toHaveBeenCalled();
  });

  it('runs one task at a time when the limit is below one', async () => {
    let running = 0;
    let peak = 0;

    const outcomes = await mapConcurrent(
      numbers(4),
      async (item) => {
        peak = Math.max(peak, ++running);
        await sleep(1);
        running--;
        return item;
      },
      { limit: 0 },
    );

    expect(peak).toBe(1);
    expect(outcomes).toHaveLength(4);
  });

  it('resolves with an empty list when there are no items', async () => {
    await expect(mapConcurrent([], async () => 1, { limit: 4 })).resolves.toEqual([]);
  });
});

describe('workerCount', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    [1, 1],
    [2, 1],
    [4, 3],
    [5, 4],
    [16, 4],
    [undefined, 1],
  ])('on a machine reporting %s cores, starts %s', (cores, expected) => {
    vi.stubGlobal('navigator', { hardwareConcurrency: cores });

    expect(workerCount()).toBe(expected);
  });
});
