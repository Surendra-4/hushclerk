import { Badge } from './badge';
import { Icon } from './icon';

/** Beside the heading of a part of a tool that only the paid plan adds, for as long as the visitor has no licence. */
export function LockBadge() {
  return (
    <Badge>
      <Icon name="lock" size={16} />
      Paid plan
    </Badge>
  );
}
