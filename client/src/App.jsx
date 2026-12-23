import { useEffect, useState, createContext, useContext } from 'react';
import { Routes, Route, Link, Navigate, useNavigate } from 'react-router-dom';
import { api } from './api.js';
import Login from './pages/Login.jsx';
import DocumentList from './pages/DocumentList.jsx';
import EditorPage from './pages/EditorPage.jsx';

const SessionContext = createContext(null);
export const useSession = () => useContext(SessionContext);

export default function App() {
  const [user, setUser] = useState(undefined); // undefined = loading
  const navigate = useNavigate();

  useEffect(() => {
    api.session().then((s) => setUser(s.user)).catch(() => setUser(null));
  }, []);

  const signIn = async (userId) => {
    const { user } = await api.signIn(userId);
    setUser(user);
  };
  const signOut = async () => {
    await api.signOut();
    setUser(null);
    navigate('/');
  };

  if (user === undefined) return <div className="center muted">Loading…</div>;
  if (!user) return <Login onSignIn={signIn} />;

  return (
    <SessionContext.Provider value={{ user, signOut }}>
      <header className="topbar">
        <Link to="/" className="brand">
          <span className="brand-mark" aria-hidden>▤</span> Ajaia Docs
        </Link>
        <div className="topbar-user">
          <span className="avatar" title={user.email}>{user.name[0]}</span>
          <span className="user-name">{user.name}</span>
          <button className="btn btn-ghost" onClick={signOut}>Switch user</button>
        </div>
      </header>
      <Routes>
        <Route path="/" element={<DocumentList />} />
        <Route path="/d/:id" element={<EditorPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </SessionContext.Provider>
  );
}
