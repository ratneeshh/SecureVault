import { useCallback, useEffect, useState } from 'react';
import { Empty, ErrorNote } from '../components/Notice.jsx';
import { api, formatDate } from '../lib/api.js';

function statusOf(s) {
  if (s.revoked) return { label: 'Revoked', cls: 'text-steel' };
  if (new Date(s.expiresAt) <= new Date()) return { label: 'Expired', cls: 'text-steel' };
  if (s.downloadCount >= s.maxDownloads) return { label: 'Download limit reached', cls: 'text-steel' };
  return { label: 'Active', cls: 'text-ok', active: true };
}

export default function Shares() {
  const [shares, setShares] = useState(null);
  const [names, setNames] = useState({});
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [s, f] = await Promise.all([api('/shares'), api('/files')]);
      setNames(Object.fromEntries(f.files.map((x) => [x.id, x.name])));
      setShares(s.shares);
    } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function revoke(id) {
    try { await api(`/shares/${id}`, { method: 'DELETE' }); await load(); } catch (e) { setError(e.message); }
  }

  return (
    <div>
      <h1 className="text-2xl font-semibold">Share links</h1>
      <p className="text-steel mt-1">Revoking a link stops future downloads. It can’t take back a copy someone already downloaded.</p>
      <ErrorNote>{error}</ErrorNote>
      <div className="mt-6">
        {shares === null ? (
          <p className="text-steel">Loading…</p>
        ) : shares.length === 0 ? (
          <Empty title="No share links yet">Open Files and choose Share on a file to create one.</Empty>
        ) : (
          <ul className="divide-y divide-rule border-y border-rule">
            {shares.map((s) => {
              const st = statusOf(s);
              return (
                <li key={s.id} className="py-3 flex flex-wrap items-center gap-x-6 gap-y-2">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="font-medium break-all">{names[s.fileId] || 'Deleted file'}</p>
                    <p className="text-sm text-steel">
                      {s.downloadCount} of {s.maxDownloads} downloads · expires {formatDate(s.expiresAt)}
                      {s.passwordProtected ? ' · password protected' : ''}
                    </p>
                  </div>
                  <span className={`text-sm font-semibold ${st.cls}`}>{st.label}</span>
                  {st.active && <button className="btn btn-danger btn-sm" onClick={() => revoke(s.id)}>Revoke</button>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
