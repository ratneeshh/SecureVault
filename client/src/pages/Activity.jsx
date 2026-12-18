import { useEffect, useState } from 'react';
import { Empty, ErrorNote } from '../components/Notice.jsx';
import { api, formatDate } from '../lib/api.js';

const LABELS = {
  USER_REGISTERED: 'Account created',
  LOGIN_SUCCESS: 'Signed in',
  LOGIN_FAILED: 'Failed sign-in attempt',
  LOGOUT: 'Signed out',
  FILE_UPLOADED: 'Uploaded',
  FILE_DOWNLOADED: 'Downloaded',
  FILE_DELETED: 'Deleted',
  SHARE_CREATED: 'Created a share link for',
  SHARE_REVOKED: 'Revoked a share link for',
  SHARE_DOWNLOADED: 'Someone downloaded through a share link:',
  SHARE_BAD_PASSWORD: 'Wrong password entered on a share link for',
};
const WARN = new Set(['LOGIN_FAILED', 'SHARE_BAD_PASSWORD']);

export default function Activity() {
  const [items, setItems] = useState(null);
  const [names, setNames] = useState({});
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([api('/activity'), api('/files')])
      .then(([a, f]) => {
        setNames(Object.fromEntries(f.files.map((x) => [x.id, x.name])));
        setItems(a.items);
      })
      .catch((e) => setError(e.message));
  }, []);

  return (
    <div>
      <h1 className="text-2xl font-semibold">Activity</h1>
      <p className="text-steel mt-1">The last 100 events on your account and your files, including access through share links.</p>
      <ErrorNote>{error}</ErrorNote>
      <div className="mt-6">
        {items === null ? (
          <p className="text-steel">Loading…</p>
        ) : items.length === 0 ? (
          <Empty title="Nothing yet">Events appear here as you use SecureVault.</Empty>
        ) : (
          <ul className="divide-y divide-rule border-y border-rule">
            {items.map((i) => (
              <li key={i._id} className={`py-2.5 flex flex-wrap items-baseline gap-x-4 border-l-4 pl-3 ${WARN.has(i.action) ? 'border-tag' : 'border-transparent'}`}>
                <p className="flex-1 basis-64 min-w-0">
                  {LABELS[i.action] || i.action}
                  {i.fileId && !['LOGIN_FAILED', 'LOGIN_SUCCESS', 'LOGOUT', 'USER_REGISTERED'].includes(i.action) && (
                    <> <span className="font-medium break-all">{names[i.fileId] || 'a deleted file'}</span></>
                  )}
                </p>
                <p className="text-sm text-steel">{formatDate(i.ts)} · {i.ip}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
