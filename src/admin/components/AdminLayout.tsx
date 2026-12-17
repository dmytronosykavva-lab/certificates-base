import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import type { AdminSection, AuthenticatedAdmin } from '../types';

interface AdminLayoutProps {
  admin: AuthenticatedAdmin;
  activeSection: AdminSection;
  onSelectSection: (section: AdminSection) => void;
  onOpenChangePassword: () => void;
  onLogout: () => void;
  children: ReactNode;
}

interface NavItem {
  id: AdminSection;
  label: string;
  superadminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Огляд (Дашборд)' },
  { id: 'records', label: 'Записи реєстру' },
  { id: 'files', label: 'Файли реєстрів' },
  { id: 'audit', label: 'Журнал аудиту' },
  { id: 'users', label: 'Адміністратори', superadminOnly: true },
  { id: 'settings', label: 'Налаштування та бекап' },
];

export const AdminLayout: FC<AdminLayoutProps> = ({
  admin,
  activeSection,
  onSelectSection,
  onOpenChangePassword,
  onLogout,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const visibleNav = NAV_ITEMS.filter(
    (item) => !item.superadminOnly || admin.role === 'superadmin'
  );

  const handleNavClick = (section: AdminSection) => {
    onSelectSection(section);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top corporate header bar */}
      <header className="sticky top-0 z-30 bg-[#002b5c] text-white border-b border-[#002b5c] shadow-xs">
        <div className="px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label="Відкрити меню навігації"
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d={mobileMenuOpen ? 'M6 18L18 6M6 6l12 12' : 'M4 6h16M4 12h16M4 18h16'}
                />
              </svg>
            </button>

            <img
              src="/logoofuniversity.jpg"
              alt="ХНУ"
              className="h-9 w-auto object-contain rounded-xs shrink-0"
            />
            <div className="min-w-0">
              <div className="text-sm sm:text-base font-bold tracking-wide truncate font-heading">
                Каразінський університет • Адміністрування реєстру
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="hidden md:flex flex-col items-end text-right mr-1">
              <span className="text-xs font-semibold text-white leading-tight">
                {admin.fullName}
              </span>
              <span className="text-[11px] text-slate-300 leading-tight">
                {admin.role === 'superadmin' ? 'Суперадміністратор' : 'Модератор'} (@{admin.username})
              </span>
            </div>

            <button
              type="button"
              onClick={onOpenChangePassword}
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-medium text-white transition-colors cursor-pointer"
            >
              Змінити пароль
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="px-3 py-1.5 rounded-lg bg-white text-[#002b5c] hover:bg-slate-100 text-xs font-semibold transition-colors cursor-pointer"
            >
              Вийти
            </button>
          </div>
        </div>
      </header>

      <div className="flex-1 flex relative">
        {/* Mobile drawer backdrop */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-20 bg-slate-900/50 lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
          />
        )}

        {/* Sidebar navigation */}
        <aside
          className={`fixed lg:static inset-y-0 left-0 top-16 lg:top-0 z-20 w-64 shrink-0 bg-white border-r border-slate-200 flex flex-col justify-between transition-transform duration-200 ${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
          }`}
        >
          <div className="p-4 space-y-1">
            <div className="md:hidden pb-3 mb-3 border-b border-slate-200 px-2">
              <div className="text-sm font-semibold text-slate-900">{admin.fullName}</div>
              <div className="text-xs text-slate-500">
                {admin.role === 'superadmin' ? 'Суперадміністратор' : 'Модератор'} (@{admin.username})
              </div>
            </div>

            <p className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Розділи керування
            </p>
            <nav className="space-y-1">
              {visibleNav.map((item) => {
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#002b5c] text-white font-semibold'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-[#002b5c]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="p-4 border-t border-slate-200">
            <a
              href={`${window.location.origin}/`}
              target="_blank"
              rel="noopener noreferrer"
              className="block w-full text-center px-3 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:border-[#002b5c] hover:text-[#002b5c] transition-colors"
            >
              Відкрити публічний реєстр ↗
            </a>
          </div>
        </aside>

        {/* Main workspace */}
        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
