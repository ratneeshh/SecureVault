import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { ErrorNote } from './Notice.jsx';

const EXPIRY = [
  { label: '1 hour', hours: 1 },
  { label: '24 hours', hours: 24 },
  { label: '7 days', hours: 168 },
  { label: '30 days', hours: 720 },
];

export default function ShareDialog({ file, onClose }) {
  const [hours, setHours] = useState(24);
  const [max, setMax] = useState(3);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const body = { fileId: file.id, expiresInHours: hours, maxDownloads: Number(max) };
      if (password) body.password = password;
      setResult(await api('/shares', { method: 'POST', body }));
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  async function copy() {
    try { await navigator.clipboard.writeText(result.url); setCopied(true); } catch { setError('Copy failed. Select the link and copy it manually.'); }
  }

  return (
    <div className="fixed inset-0 z-10 flex items-start justify-center overflow-y-auto bg-ink/60 p-4 pt-16" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="share-title" className="w-full max-w-md bg-sheet border border-rule p-6">
        <h2 id="share-title" className="text-xl font-semibold">Share “{file.name}”</h2>

        {!result ? (
          <form onSubmit={submit} className="mt-4 space-y-4">
            <div>
              <label htmlFor="expiry" className="label">Link expires after</label>
              <select id="expiry" className="field" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
                {EXPIRY.map((o) => <option key={o.hours} value={o.hours}>{o.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="max" className="label">Maximum downloads</label>
              <input id="max" type="number" min="1" max="100" className="field" value={max} onChange={(e) => setMax(e.target.value)} required />
            </div>
            <div>
              <label htmlFor="pw" className="label">Link password (optional)</label>
              <input id="pw" type="password" minLength={6} autoComplete="new-password" className="field" value={password} onChange={(e) => setPassword(e.target.value)} />
              <p className="hint">Share the password through a different channel than the link.</p>
            </div>
            <ErrorNote>{error}</ErrorNote>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-quiet" onClick={onClose}>Cancel</button>
              <button className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create link'}</button>
            </div>
          </form>
        ) : (
          <div className="mt-4">
            <div className="border-2 border-dashed border-ink bg-tag/25 p-4">
              <p className="font-display font-semibold">Copy this link now. It won’t be shown again.</p>
              <p className="hint !text-ink/80">Only a hash of the link is stored, so SecureVault can’t recover it for you.</p>
              <input readOnly value={result.url} onFocus={(e) => e.target.select()} aria-label="Share link" className="field mt-3 text-sm" />
              <button onClick={copy} className="btn btn-tag mt-3">{copied ? 'Copied' : 'Copy link'}</button>
            </div>
            <p className="text-sm text-steel mt-3">
              {result.maxDownloads} download{result.maxDownloads > 1 ? 's' : ''}, expires {new Date(result.expiresAt).toLocaleString()}
              {result.passwordProtected ? ', password required.' : '.'}
            </p>
            <ErrorNote>{error}</ErrorNote>
            <div className="flex justify-end mt-4"><button className="btn btn-primary" onClick={onClose}>Done</button></div>
          </div>
        )}
      </div>
    </div>
  );
}
