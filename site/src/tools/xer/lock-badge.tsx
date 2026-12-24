import { Badge } from '../../ui/badge';
import { Icon } from '../../ui/icon';

/** Beside the heading of a part of the tool that needs a licence, for as long as the visitor has none. */
export function LockBadge() {
  return (
    <Badge>
      <Icon name="lock" size={16} />
      Needs a licence
    </Badge>
  );
}
