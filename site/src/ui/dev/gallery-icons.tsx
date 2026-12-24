import { Icon } from '..';
import type { IconName } from '..';
import { icons } from '../icons';
import { Section, Specimen } from './specimen';

const names = Object.keys(icons).filter((name): name is IconName => name in icons);

/** Every icon the site has, by the name `Icon` takes. */
export function IconGallery() {
  return (
    <Section title="Icons">
      <Specimen
        title="Every icon"
        note="From src/ui/icons.ts. An icon is decoration beside words; a button that shows only an icon is given a label. A new one is added to that file in the same style: a 24-unit grid, line only, round caps."
      >
        <ul class="kit-icons">
          {names.map((name) => (
            <li key={name}>
              <Icon name={name} />
              {name}
            </li>
          ))}
        </ul>
      </Specimen>
      <Specimen title="Sizes">
        <div class="kit-row">
          <Icon name="files" size={16} />
          <Icon name="files" />
          <Icon name="files" size={24} />
          <Icon name="files" size={32} />
        </div>
      </Specimen>
    </Section>
  );
}
