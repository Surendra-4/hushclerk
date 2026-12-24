import type { PackageReader, PartJob, Relationship } from '../core/contract';
import { partUnreadable } from '../core/issues';
import { NS_OFFICE_RELATIONSHIPS } from '../core/namespaces';
import type { FileIssue, OfficeKind } from '../types';

/** The type URI of a relationship the OOXML standard defines: 'header', 'slide', 'chart'. */
export function relationshipType(name: string): string {
  return `${NS_OFFICE_RELATIONSHIPS}/${name}`;
}

/**
 * Keeps the first job for each part. A part walked twice would have its matches reported twice,
 * and the second walk would see what the first had already rewritten.
 */
export function oncePerPart(jobs: readonly PartJob[]): PartJob[] {
  const planned = new Set<string>();
  return jobs.filter(({ part }) => {
    if (planned.has(part)) return false;
    planned.add(part);
    return true;
  });
}

/**
 * Reads a package while a plan is drawn up, without letting one damaged part cost the whole file.
 * A planner that throws makes the engine give the file up; the text of a document whose slide
 * master or one relationships part is corrupt is still worth changing everywhere else.
 */
export class PlanReader {
  /** What could not be read and will not come to light any other way. */
  readonly issues: FileIssue[] = [];
  private readonly reported = new Set<string>();

  constructor(
    private readonly pkg: PackageReader,
    private readonly kind: OfficeKind,
  ) {}

  /** The part the package names as its main document; undefined when it names none. */
  async mainPart(): Promise<string | undefined> {
    return (await this.related('', relationshipType('officeDocument')))[0];
  }

  /** The parts `part` relates to by `type`, each once, in the order its relationships list them. */
  async related(part: string, type: string): Promise<string[]> {
    const targets = new Set<string>();
    for (const rel of (await this.relationships(part)).values()) {
      if (rel.type === type) targets.add(rel.target);
    }
    return [...targets];
  }

  /**
   * The relationships of `part` that lead to a part of the package, by relationship id, in the
   * order they are listed. One that points outside the package, or at nothing in it, is left out.
   *
   * There are none when the relationships part cannot be read. That is reported here, once: no
   * job runs on a relationships part, so nothing else would say that whatever hangs off `part`
   * was left out.
   */
  async relationships(part: string): Promise<Map<string, Relationship>> {
    const byId = new Map<string, Relationship>();
    try {
      for (const rel of await this.pkg.relationships(part)) {
        if (!rel.external && this.pkg.parts.includes(rel.target)) byId.set(rel.id, rel);
      }
    } catch {
      const folder = part.slice(0, part.lastIndexOf('/') + 1);
      const rels = `${folder}_rels/${part.slice(folder.length)}.rels`;
      if (!this.reported.has(rels)) {
        this.reported.add(rels);
        this.issues.push(partUnreadable(rels, this.kind));
      }
    }
    return byId;
  }

  /**
   * The source of a part that is read to plan others: a slide master for its layouts, a diagram's
   * data for its drawing. Undefined when it cannot be read; the part's own job then fails and
   * the engine reports it, so nothing is added here.
   */
  async xml(part: string): Promise<string | undefined> {
    try {
      return await this.pkg.xml(part);
    } catch {
      return undefined;
    }
  }
}
