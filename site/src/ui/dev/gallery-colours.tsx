import { Badge, Button, Check, Chip, DataGrid, Notice, Progress, Segmented, Switch } from '..';
import type { GridColumn } from '..';
import { tools } from '../../config/tools';
import { UnlockPanelView } from '../unlock-panel';
import { customers } from './sample-data';
import type { Customer } from './sample-data';
import { Section } from './specimen';

const firstCustomers = customers.slice(0, 3);

const columns: readonly GridColumn<Customer>[] = [
  { key: 'name', header: 'Name', width: { min: 6 } },
  { key: 'city', header: 'City', width: 5 },
];

const noop = (): void => {};

/** Everything that takes the tool's colour, once for each of the five tools, to compare them side by side. */
export function ColourGallery() {
  return (
    <Section title="The five tool colours">
      <div class="kit-colours">
        {tools.map((tool) => (
          <div class="kit-colour" data-tool={tool.id} key={tool.id}>
            <h3>{tool.name}</h3>
            <div class="kit-on-accent kit-row">
              <Button variant="inverse">Choose files</Button>
            </div>
            <Button variant="primary" icon="download">
              Download
            </Button>
            <div class="kit-row">
              <Chip pressed onClick={noop}>
                Match case
              </Chip>
              <Badge tone="accent">412 matches</Badge>
            </div>
            <Switch checked onChange={noop}>
              Headers and footers
            </Switch>
            <Check checked onChange={noop}>
              Include comments
            </Check>
            <Segmented
              label={`View of ${tool.name}`}
              value="table"
              options={[
                { value: 'table', label: 'Table' },
                { value: 'chart', label: 'Chart' },
              ]}
              onChange={noop}
            />
            <Progress label="Reading files" value={12} max={97} count="12 of 97" />
            <Notice tone="info">Nothing is uploaded.</Notice>
            <div class="kit-box kit-colour-table">
              <DataGrid label={`Customers in ${tool.name}`} columns={columns} rows={firstCustomers} selected={1} />
            </div>
            <UnlockPanelView
              product={tool.id}
              title="With a paid plan"
              text="The whole job, in one go."
              onSale={{ USD: true, INR: true }}
              stored={{ license: null, expired: false, available: true }}
            />
          </div>
        ))}
      </div>
    </Section>
  );
}
