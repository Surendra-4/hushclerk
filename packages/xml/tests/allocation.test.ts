import { constants, performance, PerformanceObserver } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { createNsScanner, createScanner, type XmlScanner } from '../src/index';

/**
 * About 13 MB and 1.2 million tokens, with more distinct element names than the scanner's name
 * table starts out with room for. A scanner that made even one small string per token would
 * allocate some 20 MB over it.
 */
function largeDocument(): string {
  const row = Array.from({ length: 150 }, (_, index) => {
    const name = `w:element${index}`;
    return `<${name} w:val="${index}" other='x &amp; y'>text ${index}</${name}><w:br/>`;
  }).join('');
  return `<w:root xmlns:w="urn:w">${row.repeat(2000)}</w:root>`;
}

function tokenCount(scanner: XmlScanner): number {
  let count = 0;
  while (scanner.next()) count++;
  return count;
}

/** Whether a 'gc' performance entry is a collection of the young generation. */
function isScavenge(entry: object): boolean {
  const detail = 'detail' in entry ? entry.detail : undefined;
  return (
    typeof detail === 'object' &&
    detail !== null &&
    'kind' in detail &&
    detail.kind === constants.NODE_PERFORMANCE_GC_MINOR
  );
}

describe('scanning a large document', () => {
  const src = largeDocument();
  // Flattens the string the generator concatenated and lets the engine compile the scanners,
  // neither of which is the scanner allocating.
  tokenCount(createScanner(src));
  tokenCount(createNsScanner(src));

  it.each([
    ['createScanner', createScanner],
    ['createNsScanner', createNsScanner],
  ])('%s allocates nothing per token', async (_label, create) => {
    const scavengeTimes: number[] = [];
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (isScavenge(entry)) scavengeTimes.push(entry.startTime);
      }
    });
    observer.observe({ entryTypes: ['gc'] });

    const scanner = create(src);
    const heapBefore = process.memoryUsage().heapUsed;
    const start = performance.now();
    const tokens = tokenCount(scanner);
    const end = performance.now();
    const heapGrowth = process.memoryUsage().heapUsed - heapBefore;

    // Garbage collection entries are delivered after the fact.
    await new Promise((resolve) => setTimeout(resolve, 50));
    observer.disconnect();
    const duringScan = scavengeTimes.filter((time) => time >= start && time <= end);

    expect(tokens).toBe(1_200_002);
    // Whatever was allocated either still sits in the heap or made the young generation overflow.
    expect(duringScan).toEqual([]);
    expect(heapGrowth).toBeLessThan(1_000_000);
  });
});
