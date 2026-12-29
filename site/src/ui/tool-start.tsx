import { createContext } from 'preact';
import type { ComponentChildren } from 'preact';
import { useCallback, useContext, useEffect, useRef, useState } from 'preact/hooks';
import { lateFocus, type MayFocus } from './late-focus';
import { ProblemNotice } from './problem-notice';
import { SAMPLE_NOT_FETCHED } from './sample';

/** What becomes of a sample, as the drop panel tells the start it stands in. */
export type SampleStep =
  /** It was asked for: nothing is said until something is known. */
  | 'asked'
  | 'failed'
  | 'given-up'
  /** Files are in, the sample's or the visitor's own: what there is to say is the tool's again. */
  | 'files-in';

const TellStart = createContext<(step: SampleStep) => void>(() => {});

/** For the drop panel, to say how a sample is getting on. Outside a start nobody listens. */
export const useTellStart = (): ((step: SampleStep) => void) => useContext(TellStart);

const SayAtStart = createContext<(sentence: string) => void>(() => {});

/** For the panel that reads a file, to have a sentence read out. The start says it, because it is there before the panel is. */
export const useSayAtStart = (): ((sentence: string) => void) => useContext(SayAtStart);

/** The room the page leaves over whatever it brings to the top of the window: scroll-padding-top in base.css, in pixels. */
const ROOM_ABOVE = 16;

export interface ToolStartProps {
  /** True while the drop panel waits for a file; false while one is read or asks for something. */
  waiting: boolean;
  /** True when it takes the place of a workspace that the visitor left with "Start over". */
  returning?: boolean;
  /** Why the last file did not open, where there is something to say. It stands over the panel. */
  notice?: ComponentChildren;
  /** The panel. */
  children: ComponentChildren;
}

/** A tool before a file is open: its panel, and over it why the last file, or the sample, did not open. */
export function ToolStart({ waiting, returning = false, notice, children }: ToolStartProps) {
  const start = useRef<HTMLDivElement>(null);
  const before = useRef(waiting && !returning);
  const [sample, setSample] = useState<SampleStep>('files-in');
  const [said, setSaid] = useState('');
  /** Whether the focus may still be given back to this panel: from the latest thing that was asked of it. */
  const mayFocus = useRef<MayFocus | null>(null);
  mayFocus.current ??= lateFocus();

  const tell = useCallback((step: SampleStep): void => {
    if (step === 'asked') {
      mayFocus.current = lateFocus();
      // What comes in the panel's place is kept as tall, so that the page under it does not jump.
      const panel = start.current?.querySelector<HTMLElement>('.dropzone');
      if (panel) start.current?.style.setProperty('--panel-height', `${panel.offsetHeight}px`);
    }
    // What was said is taken back, so that the same words are heard again when they are true again.
    if (step === 'failed' || step === 'given-up') setSaid('');
    setSample(step);
  }, []);

  // Back at the start after a file was given up or did not open, or the work was: the button that adds one is where to go on.
  useEffect(() => {
    if (waiting) start.current?.style.removeProperty('--panel-height');
    // Files have been handed over: from here on the visitor may go elsewhere while they are read.
    if (!waiting && before.current) mayFocus.current = lateFocus();
    if (waiting && !before.current) {
      // Not from somebody who has gone elsewhere on the page meanwhile.
      if (mayFocus.current?.(start.current)) start.current?.querySelector<HTMLElement>('.dropzone button')?.focus();
      setSaid('');
    }
    before.current = waiting;
  }, [waiting]);

  // After a sample was given up or did not come, that is the button that was pressed.
  useEffect(() => {
    const block = start.current;
    if (block === null || (sample !== 'failed' && sample !== 'given-up')) return;
    block.style.removeProperty('--panel-height');
    const failed = sample === 'failed';
    // Giving it up was a press on this panel. One that did not come leaves whoever has gone on where they are.
    if (!failed || mayFocus.current?.(block)) block.querySelector<HTMLElement>('[data-sample]')?.focus({ preventScroll: failed });
    // The notice and the button are shown together where the window has room for both, and otherwise the notice is.
    if (failed) block.scrollIntoView({ block: block.offsetHeight + ROOM_ABOVE <= innerHeight ? 'nearest' : 'start' });
  }, [sample]);

  return (
    <div ref={start} class="tool-start">
      <p class="sr-only" role="status">
        {said}
      </p>
      {sample === 'failed' ? <ProblemNotice problem={SAMPLE_NOT_FETCHED} /> : sample === 'files-in' && notice}
      <SayAtStart.Provider value={setSaid}>
        <TellStart.Provider value={tell}>{children}</TellStart.Provider>
      </SayAtStart.Provider>
    </div>
  );
}
