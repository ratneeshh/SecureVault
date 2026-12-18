import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import Logo from '../components/Logo.jsx';
import { ErrorNote } from '../components/Notice.jsx';
import { api, ApiError, formatBytes, formatDate } from '../lib/api.js';

export default function SharePage() {
  const { token } = useParams();
  const [meta, setMeta] = useState(null);
  const [gone, setGone] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api(`/s/${encodeURIComponent(token)}/meta`)
      .then(setMeta)
      .catch((e) => (e.status === 404 ? setGone(true) : setError(e.message)));
  }, [token]);

  async function download(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      let res;
      try {
        res = await fetch(`/api/s/${encodeURIComponent(token)}/download`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'SecureVault' },
          body: JSON.stringify(password ? { password } : {}),
        });
      } catch { throw new ApiError(0, 'Cannot reach the server.'); }
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        if (res.status === 404) { setGone(true); return; }
        throw new ApiError(res.status, d?.error || 'Download failed');
      }
      let blob;
      try { blob = await res.blob(); } catch {
        throw new ApiError(0, 'The download was interrupted or the stored file failed its integrity check. Nothing was saved.');
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = meta.fileName;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDone(true);
      api(`/s/${encodeURIComponent(token)}/meta`).then(setMeta).catch(() => {}); // refresh remaining count
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 py-10">
      <div className="flex items-center gap-3 mb-6"><Logo /><span className="font-display text-lg font-semibold">SecureVault</span></div>
      <div className="w-full max-w-md bg-sheet border border-rule p-6">
        {gone ? (
          <>
            <h1 className="text-xl font-semibold">This link no longer works</h1>
            <p className="text-steel mt-2">It may have expired, been revoked, or reached its download limit. Ask the sender for a new link.</p>
          </>
        ) : !meta ? (
          error ? <ErrorNote>{error}</ErrorNote> : <p className="text-steel">Checking link…</p>
        ) : (
          <form onSubmit={download}>
            <p className="text-sm text-steel">Someone shared a file with you</p>
            <h1 className="text-xl font-semibold break-all mt-1">{meta.fileName}</h1>
            <p className="text-sm text-steel mt-1">
              {formatBytes(meta.size)} · {meta.remainingDownloads} download{meta.remainingDownloads === 1 ? '' : 's'} left · link expires {formatDate(meta.expiresAt)}
            </p>
            {meta.passwordRequired && (
              <div className="mt-5">
                <label htmlFor="pw" className="label">Link password</label>
                <input id="pw" type="password" className="field" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" required />
                <p className="hint">The sender should have given you this separately.</p>
              </div>
            )}
            <ErrorNote>{error}</ErrorNote>
            {done && <p role="status" className="border-l-4 border-ok bg-paper px-3 py-2 text-sm my-3">Download started. The file was decrypted and verified before it was sent.</p>}
            <button className="btn btn-primary w-full mt-4" disabled={busy}>{busy ? 'Decrypting…' : done ? 'Download again' : 'Download'}</button>
          </form>
        )}
      </div>
      <p className="text-xs text-steel mt-4 max-w-md text-center">Files on SecureVault are encrypted at rest and each download is verified before it reaches you.</p>
    </div>
  );
}
