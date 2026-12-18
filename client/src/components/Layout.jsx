import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import Logo from './Logo.jsx';

const links = [
  { to: '/', label: 'Files', end: true },
  { to: '/shares', label: 'Share links' },
  { to: '/activity', label: 'Activity' },
];

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const signOut = async () => { await logout(); navigate('/login'); };

  const linkClass = ({ isActive }) =>
    `block px-4 py-2 text-[0.95rem] font-medium border-l-4 ${
      isActive ? 'border-tag bg-sheet text-ink' : 'border-transparent text-steel hover:text-ink'
    }`;

  return (
    <div className="min-h-screen md:flex">
      <aside className="md:w-60 md:shrink-0 md:min-h-screen border-b md:border-b-0 md:border-r border-rule bg-paper">
        <div className="flex items-center gap-3 px-4 py-4">
          <Logo />
          <span className="font-display text-lg font-semibold">SecureVault</span>
        </div>
        <nav aria-label="Main" className="flex md:block md:mt-2">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end} className={linkClass}>{l.label}</NavLink>
          ))}
        </nav>
        <div className="hidden md:block mt-auto px-4 pt-10">
          <p className="text-sm text-steel break-all">{user.email}</p>
          <button onClick={signOut} className="btn btn-quiet btn-sm mt-2">Sign out</button>
        </div>
      </aside>
      <main className="flex-1 min-w-0 px-4 py-6 md:px-10 md:py-10 max-w-5xl">
        <div className="md:hidden flex items-center justify-between mb-4 text-sm">
          <span className="text-steel break-all">{user.email}</span>
          <button onClick={signOut} className="btn btn-quiet btn-sm">Sign out</button>
        </div>
        <Outlet />
      </main>
    </div>
  );
}
