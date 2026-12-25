import { LicenceForm } from './licence-form';
import type { LicenceFormProps } from './licence-form';
import './kit.css';

/** The pricing page's place to enter or remove a licence key and see what is active. */
export function LicencePanel({ rows }: Pick<LicenceFormProps, 'rows'>) {
  return (
    <div class="panel">
      <LicenceForm rows={rows} />
    </div>
  );
}
