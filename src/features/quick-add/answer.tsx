import { useCallback, useEffect, useRef, type CSSProperties } from 'react';
import type { AnswerItem, QuickAddAnswer } from '../../../shared/quick-add';
import { Modal } from '../../components/modal';
import { announce } from '../../components/toast';
import { formatDate } from '../../lib/format';
import { navigate } from '../../lib/router';
import { useDismiss } from '../../lib/use-dismiss';

function Row({ item, onOpen }: { item: AnswerItem; onOpen: () => void }) {
  return (
    <li className={`agenda-item${item.isDone ? ' done' : ''}`} style={{ '--c': item.color ?? 'var(--accent)' } as CSSProperties}>
      <span className="edge" />
      <button type="button" className="agenda-open" onClick={onOpen}>
        <span className="agenda-time">{item.time}</span>
        <span className="what">
          <span className="title"><span className="ink">{item.title}</span>{item.isDone && <span className="sr-only">, done</span>}</span>
          {item.detail && <span className="meta">{item.detail}</span>}
        </span>
      </button>
    </li>
  );
}

export function AnswerCard({ answer, onClose }: { answer: QuickAddAnswer; onClose: () => void }) {
  const card = useRef<HTMLElement | null>(null);
  const hold = useCallback((el: HTMLElement | null) => void (card.current = el?.closest<HTMLElement>('.modal') ?? null), []);
  useDismiss(true, card, onClose);
  useEffect(() => announce(answer.summary), [answer]);
  const { heading, lead, days } = answer;
  const [first] = days;
  const head = (
    <h2 ref={hold}>
      {heading}
      {first && !first.label && !/\d{1,2}$/.test(heading) && <span className="when">{formatDate(first.date)}</span>}
    </h2>
  );
  return (
    <Modal title={heading} head={head} className="answer-card" onClose={onClose}>
      {lead && <p className="answer-lead">{lead}</p>}
      {days.map((day) => (
        <section key={day.date}>
          {day.label && <h3>{day.label}</h3>}
          <ul>
            {day.items.map((item) => <Row key={item.url} item={item} onOpen={() => (onClose(), navigate(item.url))} />)}
          </ul>
        </section>
      ))}
    </Modal>
  );
}
