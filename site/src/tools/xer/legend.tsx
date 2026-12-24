import { comparison, markCritical } from './store';

/** Under the chart: what each mark stands for, and what P6's two marks after a date mean. */
export function Legend() {
  return (
    <ul class="xer-legend" aria-label="What the chart shows">
      <li>
        <span class="xer-key" data-mark="done" />
        Done
      </li>
      <li>
        <span class="xer-key" data-mark="rest" />
        Still to do
      </li>
      {markCritical.value && (
        <li>
          <span class="xer-key" data-mark="critical" />
          Critical, still to do
        </li>
      )}
      <li>
        <span class="xer-key" data-mark="milestone" />
        Milestone
      </li>
      <li>
        <span class="xer-key" data-mark="band" />
        WBS band
      </li>
      <li>
        <span class="xer-key" data-mark="data-date" />
        Data date
      </li>
      {comparison.value.kind === 'done' && (
        <li>
          <span class="xer-key" data-mark="earlier" />
          Earlier version
        </li>
      )}
      <li class="xer-legend-note">A after a date: actual. * after a date: held by a constraint.</li>
    </ul>
  );
}
