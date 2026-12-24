import type { ComponentChildren } from 'preact';

export interface SectionProps {
  title: string;
  children: ComponentChildren;
}

/** One part of the gallery: a family of components under a heading. */
export function Section({ title, children }: SectionProps) {
  return (
    <section class="kit-section">
      <div class="container" data-width="wide">
        <h2>{title}</h2>
        {children}
      </div>
    </section>
  );
}

export interface SpecimenProps {
  title: string;
  /** How to use what is shown, for the people who build the tools. */
  note?: string;
  children: ComponentChildren;
}

/** One component, or one state of it, with its name. */
export function Specimen({ title, note, children }: SpecimenProps) {
  return (
    <div class="kit-specimen">
      <h3>{title}</h3>
      {note !== undefined && <p class="kit-note">{note}</p>}
      {children}
    </div>
  );
}
