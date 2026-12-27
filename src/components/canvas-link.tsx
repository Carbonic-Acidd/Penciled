import type { FormEvent, ReactNode } from 'react';

export function CanvasSteps() {
  return (
    <ol className="canvas-steps">
      <li><span className="setup-step-n" aria-hidden>1</span><span>In Canvas, open <strong>Calendar</strong>.</span></li>
      <li><span className="setup-step-n" aria-hidden>2</span><span>At the bottom of the page, choose <strong>Calendar Feed</strong> and copy the link.</span></li>
      <li><span className="setup-step-n" aria-hidden>3</span><span>Paste it here.</span></li>
    </ol>
  );
}

export function FeedPrivacy() {
  return <p className="pref-sub feed-note">The link doesn’t expire. Keep it private: anyone with it can see your Canvas calendar.</p>;
}

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (url: string) => void;
  busy: boolean;
  action: string;
  label?: string;
  error?: string;
  autoFocus?: boolean;
  placeholder?: string;
  children?: ReactNode;
};

export function CanvasLinkForm({ value, onChange, onSubmit, busy, action, label = 'Calendar Feed link', error, autoFocus, placeholder = 'https://….instructure.com/feeds/calendars/user_….ics', children }: Props) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!busy) onSubmit(value);
  };
  return (
    <form className="feed-form" onSubmit={submit}>
      <label className="feed-label" htmlFor="canvas-feed">{label}</label>
      <div className="feed-form-row">
        <input id="canvas-feed" type="password" name="canvas-feed" autoComplete="off" spellCheck={false} autoFocus={autoFocus} placeholder={placeholder} aria-invalid={!!error} aria-describedby={error ? 'canvas-feed-error' : undefined} value={value} onChange={(e) => onChange(e.target.value)} />
        <button type="submit" className="btn primary small" disabled={busy || value.trim().length < 20}>{action}</button>
      </div>
      {error && <p className="error" id="canvas-feed-error" role="alert">{error}</p>}
      {children}
    </form>
  );
}
