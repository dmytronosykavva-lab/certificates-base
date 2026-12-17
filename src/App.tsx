import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { PublicRegistry } from './components/PublicRegistry';

const AdminApp = lazy(() => import('./admin/AdminApp'));

function isAdminPath(pathname: string): boolean {
  return pathname === '/admin' || pathname.startsWith('/admin/');
}

function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const handlePopState = () => {
      setPathname(window.location.pathname);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = useCallback((to: string) => {
    if (to === window.location.pathname + window.location.search) return;
    window.history.pushState({}, '', to);
    setPathname(window.location.pathname);
  }, []);

  if (isAdminPath(pathname)) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
            <div className="text-sm font-medium text-[#002b5c] animate-pulse">
              Завантаження адміністративної панелі...
            </div>
          </div>
        }
      >
        <AdminApp pathname={pathname} onNavigate={navigate} />
      </Suspense>
    );
  }

  return <PublicRegistry />;
}

export default App;
