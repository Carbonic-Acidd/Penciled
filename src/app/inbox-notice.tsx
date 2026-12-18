import { Icon } from '../components/icon';
import { Toast } from '../components/toast';
import { navigate } from '../lib/router';

/**
 * "N new items in your Inbox" (or, as a reminder, "N items waiting in your Inbox"): a notification like any other,
 * in its own lane so it stacks with an Undo instead of closing it. View opens the Inbox; otherwise it times out.
 */
export function InboxNotice({ count, isNew, onClose }: { count: number; isNew: boolean; onClose: () => void }) {
  const items = count === 1 ? 'item' : 'items';
  const text = isNew ? `${count} new ${items} in your Inbox` : `${count} ${items} waiting in your Inbox`;
  return (
    <Toast lane="inbox" onClose={onClose} action={{ label: 'View', onClick: () => navigate('/review') }}>
      <span className="added"><Icon name="inbox" /><span>{text}</span></span>
    </Toast>
  );
}
