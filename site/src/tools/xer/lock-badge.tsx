import { Badge } from '../../ui/badge';
import { Icon } from '../../ui/icon';

/** Beside the heading of a part of the tool that the paid plan adds, for as long as the visitor has no licence. */
export function LockBadge() {
  return (
    <Badge>
      <Icon name="lock" size={16} />
      Paid plan
    </Badge>
  );
}
