import { LicenceForm } from './licence-form';
import './kit.css';

/** The pricing page's place to enter or remove a licence key and see what is active. */
export function LicencePanel() {
  return (
    <div class="panel licence-panel">
      <h3>Your licence key</h3>
      <LicenceForm />
    </div>
  );
}
