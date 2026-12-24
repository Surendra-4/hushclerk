/** UTF-16 units gathered before they are sealed into a Blob. */
const PART_LENGTH = 1 << 18;

/**
 * Gathers a long text as UTF-8 Blob parts, so it never exists as one string or one buffer.
 * A Blob copies what it is given and a browser may keep that copy outside the JavaScript heap.
 */
export class TextParts {
  private readonly sealed: Blob[] = [];
  private pending = '';

  add(text: string): void {
    this.pending += text;
    if (this.pending.length >= PART_LENGTH) this.seal();
  }

  /** Everything added so far, in order. */
  parts(): Blob[] {
    if (this.pending !== '') this.seal();
    return this.sealed;
  }

  private seal(): void {
    this.sealed.push(new Blob([this.pending]));
    this.pending = '';
  }
}
