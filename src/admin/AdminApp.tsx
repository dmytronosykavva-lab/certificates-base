import { useCallback, useEffect, useState } from 'react';
import type { FC } from 'react';
import { AdminApiError, getMe, logout } from './api';
import { AdminLayout } from './components/AdminLayout';
import { AdminLogin } from './components/AdminLogin';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { AuditSection } from './sections/AuditSection';
import { DashboardSection } from './sections/DashboardSection';
import { FilesSection } from './sections/FilesSection';
import { RecordsSection } from './sections/RecordsSection';
import { SettingsSection } from './sections/SettingsSection';
import { UsersSection } from './sections/UsersSection';
import type { AdminSection, AuthenticatedAdmin } from './types';

interface AdminAppProps {
  pathname: string;
  onNavigate: (to: string) => void;
}

const SECTION_PATHS: Record<AdminSection, string> = {
  dashboard: '/admin',
  records: '/admin/records',
  files: '/admin/files',
  audit: '/admin/audit',
  users: '/admin/users',
  settings: '/admin/settings',
};

function resolveSectionFromPath(pathname: string): AdminSection {
  const clean = pathname.replace(/\/+$/, '');
  if (clean === '/admin/records') return 'records';
  if (clean === '/admin/files') return 'files';
  if (clean === '/admin/audit') return 'audit';
  if (clean === '/admin/users') return 'users';
  if (clean === '/admin/settings') return 'settings';
  return 'dashboard';
}

export const AdminApp: FC<AdminAppProps> = ({ pathname, onNavigate }) => {
  const [admin, setAdmin] = useState<AuthenticatedAdmin | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [changePwdOpen, setChangePwdOpen] = useState(false);

  // Cross-section shortcuts state
  const [recordsBatchFilter, setRecordsBatchFilter] = useState<number | ''>('');
  const [recordsDuplicatesOnly, setRecordsDuplicatesOnly] = useState(false);
  const [pendingOpenCreate, setPendingOpenCreate] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    getMe(controller.signal)
      .then((current) => {
        if (!controller.signal.aborted) {
          setAdmin(current);
          setAuthNotice(null);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setAdmin(null);
        if (err instanceof AdminApiError && err.status !== 401) {
          setAuthNotice(err.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setCheckingAuth(false);
        }
      });

    return () => controller.abort();
  }, []);

  const handleSelectSection = useCallback(
    (section: AdminSection) => {
      setPendingOpenCreate(false);
      if (section !== 'records') {
        setRecordsBatchFilter('');
        setRecordsDuplicatesOnly(false);
      }
      onNavigate(SECTION_PATHS[section]);
    },
    [onNavigate]
  );

  const handleLogout = useCallback(async () => {
    try {
      await logout();
    } catch {
      // Clear local session state regardless of network hiccup
    } finally {
      setAdmin(null);
      onNavigate('/admin/login');
    }
  }, [onNavigate]);

  const handleLoginSuccess = useCallback(
    (loggedInAdmin: AuthenticatedAdmin) => {
      setAdmin(loggedInAdmin);
      setAuthNotice(null);
      if (pathname === '/admin/login' || pathname === '/admin/login/') {
        onNavigate('/admin');
      }
    },
    [pathname, onNavigate]
  );

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm font-medium text-[#002b5c] animate-pulse">
          Перевірка авторизації...
        </div>
      </div>
    );
  }

  if (!admin) {
    return (
      <AdminLogin
        initialNotice={authNotice}
        onSuccess={handleLoginSuccess}
        onGoPublic={() => onNavigate('/')}
      />
    );
  }

  const activeSection = resolveSectionFromPath(pathname);

  return (
    <AdminLayout
      admin={admin}
      activeSection={activeSection}
      onSelectSection={handleSelectSection}
      onOpenChangePassword={() => setChangePwdOpen(true)}
      onLogout={() => void handleLogout()}
    >
      {activeSection === 'dashboard' && (
        <DashboardSection
          adminRole={admin.role}
          onNavigateSection={handleSelectSection}
          onOpenManualCreate={() => {
            setRecordsBatchFilter('');
            setRecordsDuplicatesOnly(false);
            setPendingOpenCreate(true);
            onNavigate(SECTION_PATHS.records);
          }}
          onOpenDuplicatesFilter={() => {
            setPendingOpenCreate(false);
            setRecordsBatchFilter('');
            setRecordsDuplicatesOnly(true);
            onNavigate(SECTION_PATHS.records);
          }}
        />
      )}

      {activeSection === 'records' && (
        <RecordsSection
          key={`${recordsBatchFilter}|${recordsDuplicatesOnly}`}
          adminRole={admin.role}
          initialBatchId={recordsBatchFilter}
          initialDuplicatesOnly={recordsDuplicatesOnly}
          initialOpenCreate={pendingOpenCreate}
          onConsumeOpenCreate={() => setPendingOpenCreate(false)}
        />
      )}

      {activeSection === 'files' && (
        <FilesSection
          adminRole={admin.role}
          onViewBatchRecords={(batchId) => {
            setPendingOpenCreate(false);
            setRecordsDuplicatesOnly(false);
            setRecordsBatchFilter(batchId);
            onNavigate(SECTION_PATHS.records);
          }}
        />
      )}

      {activeSection === 'audit' && <AuditSection />}

      {activeSection === 'users' && <UsersSection currentAdmin={admin} />}

      {activeSection === 'settings' && <SettingsSection adminRole={admin.role} />}

      <ChangePasswordModal
        open={changePwdOpen}
        onClose={() => setChangePwdOpen(false)}
      />
    </AdminLayout>
  );
};

export default AdminApp;
