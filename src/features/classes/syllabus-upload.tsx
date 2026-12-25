import { useState, type ChangeEvent } from 'react';
import type { SyllabusResult } from '../../../shared/syllabus';
import { MAX_SYLLABUS_BYTES, SYLLABUS_TOO_BIG } from '../../../shared/syllabus-size';
import { Icon } from '../../components/icon';
import { ReadingPage } from '../../components/reading-page';
import { api } from '../../lib/api';
import { notifyDataChanged } from '../../lib/data-events';
import { Link } from '../../lib/router';
import { storage } from '../../lib/storage';
import { supabase } from '../../lib/supabase';

/** Upload a syllabus PDF to the class's private folder, then have the server read it into the review list. */
export function SyllabusUpload({ classId, current, onUploaded }: { classId: string; current?: string | null; onUploaded: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type !== 'application/pdf') return setMessage('Please choose a PDF.');
    if (file.size > MAX_SYLLABUS_BYTES) return setMessage(SYLLABUS_TOO_BIG);
    setBusy(true);
    setMessage('Uploading…');
    try {
      const { data } = await supabase.auth.getUser();
      const folder = `${data.user!.id}/${classId}`;
      const name = file.name.replace(/[^\w.-]+/g, '_');
      const path = current === `${folder}/${name}` ? `${folder}/${Date.now()}/${name}` : `${folder}/${name}`;
      const files = storage.from('syllabi');
      const attach = async () => {
        const saved = await supabase.from('classes').update({ syllabus_path: path }).eq('id', classId);
        if (saved.error) throw saved.error;
        if (current) await files.remove([current]);
        onUploaded();
      };
      const up = await files.upload(path, file, { upsert: true, contentType: 'application/pdf' });
      if (up.error) throw up.error;
      if (!current) await attach();
      setMessage('Reading the syllabus…');
      const r = await api<SyllabusResult>('/api/syllabus', { classId, path }).catch(async (err: unknown) => {
        if (current) await files.remove([path]);
        throw err;
      });
      if (current) await attach();
      const parts = [`${r.exams} exam${r.exams === 1 ? '' : 's'}`, `${r.coursework} other due date${r.coursework === 1 ? '' : 's'}`, `${r.officeHours} office-hours time${r.officeHours === 1 ? '' : 's'}`, r.contact ? 'teacher contact' : null].filter(Boolean);
      setMessage(`Found ${parts.join(', ')}.${r.duplicates ? ` ${r.duplicates} look like Canvas duplicates.` : ''}${r.skipped ? ` ${r.skipped} were already in review.` : ''}`);
      notifyDataChanged();
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="syllabus-upload">
      <label className="btn small file-button">
        <Icon name="up" size={16} />
        {current ? 'Replace syllabus' : 'Upload syllabus'}
        <input type="file" className="sr-only" accept="application/pdf" disabled={busy} onChange={upload} />
      </label>
      {message && (
        <p role="status" className={`small muted${busy ? ' syllabus-reading' : ''}`}>
          {busy && <ReadingPage />}
          {message} {message.startsWith('Found') && <Link to="/review">Open Inbox</Link>}
        </p>
      )}
    </div>
  );
}
