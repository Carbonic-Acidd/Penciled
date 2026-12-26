import { useEffect, useState } from 'react';
import { packClass, payloadOf, type ShareInput, type SharedClass } from '../../../shared/class-share';
import { Icon } from '../../components/icon';
import { Modal } from '../../components/modal';
import { Toast } from '../../components/toast';
import { useSemesters } from './classes-page';

type Props = { cls: ShareInput['cls'] & { semester_id: string }; coursework: ShareInput['coursework'] };

function sharedThings({ patterns, location, teacher, teacherEmail, coursework }: SharedClass): string {
  const meetings = patterns.filter((p) => p.kind === 'meeting');
  const things = [
    meetings.length > 0 && 'meeting times',
    (location || meetings.some((p) => p.location)) && 'room',
    (teacher || teacherEmail) && 'professor',
    patterns.length > meetings.length && 'office hours',
    coursework.length > 0 && `${coursework.length} due ${coursework.length === 1 ? 'date' : 'dates'}`,
  ].filter((thing) => typeof thing === 'string');
  const last = things.pop();
  if (!last) return 'class name and dates';
  return things.length ? `${things.join(', ')} and ${last}` : last;
}

export function ShareClass(props: Props) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <>
      <button type="button" className="text-button share-class" onClick={() => (setCopied(false), setOpen(true))}>
        <Icon name="external" size={18} />Share class
      </button>
      {open && <ShareSheet {...props} onClose={() => setOpen(false)} onCopied={() => (setOpen(false), setCopied(true))} />}
      {copied && <Toast onClose={() => setCopied(false)}><span>Link copied</span></Toast>}
    </>
  );
}

function ShareSheet({ cls, coursework, onClose, onCopied }: Props & { onClose: () => void; onCopied: () => void }) {
  const { data: semesters, error: loadError } = useSemesters();
  const semester = semesters?.find((s) => s.id === cls.semester_id);
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState<'pack' | 'copy' | null>(null);
  const canShare = typeof navigator.share === 'function';
  const input = semester && { cls, semester, coursework };

  useEffect(() => {
    if (!semester) return;
    let live = true;
    packClass({ cls, semester, coursework }).then(
      (data) => live && setUrl(`${location.origin}/classes/add#${data}`),
      (error: unknown) => (console.error(error), live && setFailed('pack')),
    );
    return () => void (live = false);
  }, [cls, semester, coursework]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      onCopied();
    } catch (error) {
      console.error(error);
      setFailed('copy');
    }
  }

  async function send() {
    if (!canShare) return copy();
    try {
      await navigator.share({ title: cls.name, url });
      onClose();
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      console.error(error);
      await copy();
    }
  }

  return (
    <Modal title="Share class" onClose={onClose}>
      {input && <p>Your classmate gets the {sharedThings(payloadOf(input))}. Not your notes, progress or what’s done.</p>}
      <p className="muted">They get their own copy, so later changes on either side don’t carry over.</p>
      {failed === 'copy' && (
        <label className="share-link">Couldn’t copy it. Select the link and copy it.<input readOnly value={url} onFocus={(e) => e.target.select()} /></label>
      )}
      {(failed === 'pack' || (loadError && !semester)) && <p className="error" role="alert">Couldn’t make a link for this class. Check its dates and try again.</p>}
      <div className="sheet-actions">
        <button type="button" className="btn primary block" disabled={!url} onClick={() => void send()}>{canShare ? 'Share link' : 'Copy link'}</button>
      </div>
    </Modal>
  );
}
