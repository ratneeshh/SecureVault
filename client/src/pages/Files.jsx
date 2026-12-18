import { useCallback, useEffect, useRef, useState } from 'react';
import { Empty, ErrorNote } from '../components/Notice.jsx';
import ShareDialog from '../components/ShareDialog.jsx';
import { api, formatBytes, formatDate, uploadFile } from '../lib/api.js';

export default function Files() {
  const [files, setFiles] = useState(null);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(null);
  const [uploadName, setUploadName] = useState('');
  const [dragging, setDragging] = useState(false);
  const [sharing, setSharing] = useState(null);
  const [confirmId, setConfirmId] = useState(null);
  const input = useRef(null);

  const load = useCallback(
    () => api('/files').then((d) => setFiles(d.files)).catch((e) => setError(e.message)),
    [],
  );
  useEffect(() => { load(); }, [load]);

  async function handleFiles(list) {
    setError('');
    for (const file of Array.from(list || [])) {
      setUploadName(file.name); setProgress(0);
      try { await uploadFile(file, setProgress); } catch (e) { setError(`${file.name}: ${e.message}`); }
    }
    setProgress(null);
    if (input.current) input.current.value = '';
    await load();
  }

  async function remove(id) {
    try { await api(`/files/${id}`, { method: 'DELETE' }); setConfirmId(null); await load(); } catch (e) { setError(e.message); }
  }

  const uploading = progress !== null;

  return (
    <div>
      <h1 className="text-2xl font-semibold">Files</h1>
      <p className="text-steel mt-1">Files are encrypted on upload. Only you can download them, unless you create a share link.</p>

      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); handleFiles(e.dataTransfer.files); }}
        className={`mt-6 border-2 border-dashed px-5 py-6 flex flex-wrap items-center justify-between gap-3 ${dragging ? 'border-ink bg-tag/25' : 'border-rule'}`}
      >
        <div>
          {uploading ? (
            <>
              <p className="font-medium break-all">{progress < 1 ? `Uploading ${uploadName}… ${Math.round(progress * 100)}%` : `Encrypting and storing ${uploadName}…`}</p>
              <div className="mt-2 h-1.5 w-64 max-w-full bg-rule" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin="0" aria-valuemax="100">
                <div className="h-full bg-ink" style={{ width: `${progress * 100}%` }} />
              </div>
            </>
          ) : (
            <p className="font-medium">Drop files here to encrypt and upload them</p>
          )}
        </div>
        <label className={`btn btn-primary ${uploading ? 'opacity-50 pointer-events-none' : 'cursor-pointer'}`}>
          Choose files
          <input ref={input} type="file" multiple className="sr-only" disabled={uploading} onChange={(e) => handleFiles(e.target.files)} />
        </label>
      </div>

      <ErrorNote>{error}</ErrorNote>

      <div className="mt-8">
        {files === null ? (
          <p className="text-steel">Loading…</p>
        ) : files.length === 0 ? (
          <Empty title="No files yet">Upload a file to see it here.</Empty>
        ) : (
          <ul className="divide-y divide-rule border-y border-rule">
            {files.map((f) => (
              <li key={f.id} className="py-3 flex flex-wrap items-center gap-x-6 gap-y-2">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-medium break-all">{f.name}</p>
                  <p className="text-sm text-steel">{formatBytes(f.size)} · uploaded {formatDate(f.createdAt)}</p>
                </div>
                <div className="flex items-center gap-2">
                  {confirmId === f.id ? (
                    <>
                      <span className="text-sm">Delete permanently?</span>
                      <button className="btn btn-danger btn-sm" onClick={() => remove(f.id)}>Delete</button>
                      <button className="btn btn-quiet btn-sm" onClick={() => setConfirmId(null)}>Keep</button>
                    </>
                  ) : (
                    <>
                      <a className="btn btn-quiet btn-sm" href={`/api/files/${f.id}/download`}>Download</a>
                      <button className="btn btn-tag btn-sm" onClick={() => setSharing(f)}>Share</button>
                      <button className="btn btn-quiet btn-sm" onClick={() => setConfirmId(f.id)}>Delete</button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {sharing && <ShareDialog file={sharing} onClose={() => setSharing(null)} />}
    </div>
  );
}
