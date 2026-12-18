import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import { AuthProvider, useAuth } from './lib/auth.jsx';
import Activity from './pages/Activity.jsx';
import AuthPage from './pages/AuthPage.jsx';
import Files from './pages/Files.jsx';
import SharePage from './pages/SharePage.jsx';
import Shares from './pages/Shares.jsx';

function Protected({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <p className="p-8 text-steel">Loading…</p>;
  return user ? children : <Navigate to="/login" replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/s/:token" element={<SharePage />} />
        <Route element={<Protected><Layout /></Protected>}>
          <Route index element={<Files />} />
          <Route path="shares" element={<Shares />} />
          <Route path="activity" element={<Activity />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
