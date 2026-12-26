import type { ChartFont, ChartPalette } from './chart-draw';

/**
 * The chart's colours as the stylesheet resolves them inside `within`, where the page's tool
 * colour and the chart's own custom properties (xer.css) apply. A canvas cannot follow a custom
 * property, so each is read once through a hidden element and handed to the canvas as a value.
 */
export function readPalette(within: HTMLElement): ChartPalette {
  const probe = document.createElement('span');
  probe.hidden = true;
  // Where the system puts a page in its own few colours, these would all come out as one.
  probe.style.forcedColorAdjust = 'none';
  within.append(probe);
  const colour = (property: string): string => {
    probe.style.color = `var(${property})`;
    return getComputedStyle(probe).color;
  };
  const palette: ChartPalette = {
    ground: colour('--bg'),
    headGround: colour('--bg-soft'),
    headText: colour('--ink-2'),
    bandGround: colour('--bg-soft'),
    selectedGround: colour('--accent-soft'),
    line: colour('--line'),
    strongLine: colour('--line-strong'),
    done: colour('--xer-done'),
    rest: colour('--xer-rest'),
    restEdge: colour('--xer-rest-edge'),
    critical: colour('--xer-critical'),
    summary: colour('--xer-summary'),
    earlier: colour('--xer-earlier'),
    dataDate: colour('--xer-data-date'),
  };
  probe.remove();
  return palette;
}

/** The font the stylesheet gives the canvas, for the text of the time scale. */
export function readFont(canvas: HTMLCanvasElement): ChartFont {
  const style = getComputedStyle(canvas);
  return { family: style.fontFamily, size: Number.parseFloat(style.fontSize) };
}
