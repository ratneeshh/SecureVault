import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import Logo from '../components/Logo.jsx';
import { ErrorNote } from '../components/Notice.jsx';
import { useAuth } from '../lib/auth.jsx';

// What the server really stores: a "SVLT" header followed by AES-256-GCM ciphertext.
const DUMP = ["00000000  53 56 4c 54 01 00 01 00 00 d6 69 85 a8 bd ea 3d  |SVLT......i....=|","00000010  f4 e0 4a 02 ab 69 ad 47 bf b9 30 70 e8 89 24 d8  |..J..i.G..0p..$.|","00000020  1b a6 f9 7b 2b 95 a5 41 76 c9 d9 a7 46 54 55 2f  |...{+..Av...FTU/|","00000030  a9 d8 d1 7c 4b 52 36 ee 3e ed bb d2 50 de 97 33  |...|KR6.....P..3|","00000040  f6 60 ba 66 89 02 9c ea 02 ac 11 e1 0c 44 2b 64  |...f.........D+d|","00000050  b1 23 6d 89 44 6c cd 51 e6 7a 2a 62 09 b3 7d dd  |.#m.Dl.Q.z*b..}.|","00000060  54 6f fd e8 60 eb 18 53 3d b0 07 71 e7 1f 0d 2c  |To.....S=..q...,|","00000070  d6 84 d1 75 af 4d 35 a8 5c 12 eb d6 b5 9e a5 77  |...u.M5........w|","00000080  f9 80 39 3c 3e 61 b5 bf 60 33 20 56 71 93 f3 2c  |..9..a...3 Vq..,|","00000090  ea b8 a7 ec fa a8 7a 23 09 17 04 d7 1d 9a 0c 01  |......z#........|","000000a0  a6 24 24 b2 30 be ab 33 0e 43 76 36 6b 84 62 b4  |.$$.0..3.Cv6k.b.|","000000b0  10 87 5e 42 74 94 58 d5 f7 c8 87 31 e9           |..^Bt.X....1.|"];

export default function AuthPage({ mode }) {
  const isLogin = mode === 'login';
  const { user, login, register } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      if (isLogin) await login(email, password);
      else await register(name, email, password);
      navigate('/');
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[1.1fr_1fr]">
      <section aria-labelledby="dump-title" className="hidden lg:flex flex-col justify-between bg-ink text-sheet p-12 overflow-hidden">
        <div className="flex items-center gap-3"><Logo size={32} /><span className="font-display text-xl font-semibold">SecureVault</span></div>
        <div>
          <h2 id="dump-title" className="text-3xl font-semibold max-w-md leading-tight">This is what the server stores for your file.</h2>
          <p className="mt-3 max-w-md text-sheet/70">Every file is encrypted in chunks before it touches the disk. Without the key, which lives outside the database, it is noise.</p>
          <pre aria-hidden="true" className="mt-8 text-[0.72rem] leading-5 text-tag/90 select-none overflow-hidden font-mono">{DUMP.join('\n')}</pre>
        </div>
        <p className="text-sm text-sheet/60">Links expire, cap their downloads, and can be revoked.</p>
      </section>

      <main className="flex items-center justify-center px-6 py-12">
        <form onSubmit={submit} className="w-full max-w-sm">
          <div className="lg:hidden flex items-center gap-3 mb-8"><Logo /><span className="font-display text-lg font-semibold">SecureVault</span></div>
          <h1 className="text-2xl font-semibold">{isLogin ? 'Sign in' : 'Create your account'}</h1>
          <div className="mt-6 space-y-4">
            {!isLogin && (
              <div>
                <label htmlFor="name" className="label">Name</label>
                <input id="name" className="field" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoComplete="name" />
              </div>
            )}
            <div>
              <label htmlFor="email" className="label">Email</label>
              <input id="email" type="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
            </div>
            <div>
              <label htmlFor="password" className="label">Password</label>
              <input id="password" type="password" className="field" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={isLogin ? 1 : 10} autoComplete={isLogin ? 'current-password' : 'new-password'} />
              {!isLogin && <p className="hint">At least 10 characters. There is no password recovery in this version.</p>}
            </div>
          </div>
          <ErrorNote>{error}</ErrorNote>
          <button className="btn btn-primary w-full mt-4" disabled={busy}>{busy ? 'Please wait…' : isLogin ? 'Sign in' : 'Create account'}</button>
          <p className="text-sm text-steel mt-5">
            {isLogin ? 'New here? ' : 'Already have an account? '}
            <Link className="underline text-ink" to={isLogin ? '/register' : '/login'}>{isLogin ? 'Create an account' : 'Sign in'}</Link>
          </p>
        </form>
      </main>
    </div>
  );
}
