import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../components/icon';
import { announce } from '../components/toast';
import { Link } from '../lib/router';

/**
 * "New in your Inbox", bottom right: slides in, a bar runs down for 3 seconds (paused while pointed at or
 * focused), then it slides out and calls onClose.
 */
export function InboxNotice({ added, onClose }: { added: number; onClose: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const text = `${added} new ${added === 1 ? 'item' : 'items'} in your Inbox`;
  useEffect(() => announce(text), [text]);
  return createPortal(
    <div
      className={`inbox-notice${leaving ? ' leaving' : ''}`}
      onAnimationEnd={(e) => e.target === e.currentTarget && leaving && onClose()}
    >
      <Icon name="inbox" />
      <span className="inbox-notice-text">{text}</span>
      <Link to="/review" className="inbox-notice-open" onClick={() => setLeaving(true)}>Open</Link>
      <button type="button" className="inbox-notice-close" aria-label="Dismiss" onClick={() => setLeaving(true)}><Icon name="close" size={16} /></button>
      <span className="inbox-notice-bar" aria-hidden onAnimationEnd={() => setLeaving(true)} />
    </div>,
    document.body,
  );
}
