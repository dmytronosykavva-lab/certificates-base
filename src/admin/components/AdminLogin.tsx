import { useState } from 'react';
import type { FC, FormEvent } from 'react';
import { AdminApiError, login } from '../api';
import type { AuthenticatedAdmin } from '../types';

interface AdminLoginProps {
  onSuccess: (admin: AuthenticatedAdmin) => void;
  onGoPublic: () => void;
  initialNotice?: string | null;
}

export const AdminLogin: FC<AdminLoginProps> = ({
  onSuccess,
  onGoPublic,
  initialNotice,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialNotice ?? null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      setErrorMsg('Введіть логін та пароль адміністратора.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const admin = await login(cleanUser, password);
      onSuccess(admin);
    } catch (err) {
      if (err instanceof AdminApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Не вдалося виконати вхід. Спробуйте ще раз.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="bg-[#002b5c] px-6 py-6 text-white flex items-center gap-4">
          <img
            src="/logoofuniversity.jpg"
            alt="ХНУ імені В. Н. Каразіна"
            className="h-14 w-auto object-contain rounded-xs shrink-0"
          />
          <div>
            <p className="text-[11px] uppercase tracking-wider text-slate-300 font-medium">
              ХНУ імені В. Н. Каразіна
            </p>
            <h1 className="text-lg font-bold tracking-tight mt-0.5 font-heading">
              Панель керування реєстром
            </h1>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700"
            >
              {errorMsg}
            </div>
          )}

          <div>
            <label
              htmlFor="admin-login-username"
              className="block text-sm font-semibold text-slate-700 mb-1.5"
            >
              Логін
            </label>
            <input
              id="admin-login-username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={submitting}
              placeholder="admin"
              className="block w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#002b5c] focus:ring-4 focus:ring-[#002b5c]/10"
            />
          </div>

          <div>
            <label
              htmlFor="admin-login-password"
              className="block text-sm font-semibold text-slate-700 mb-1.5"
            >
              Пароль
            </label>
            <div className="relative">
              <input
                id="admin-login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={submitting}
                placeholder="••••••••••••"
                className="block w-full px-3.5 py-2.5 pr-20 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#002b5c] focus:ring-4 focus:ring-[#002b5c]/10"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute inset-y-0 right-0 px-3 text-xs font-medium text-slate-500 hover:text-[#002b5c] cursor-pointer"
              >
                {showPassword ? 'Сховати' : 'Показати'}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-lg bg-[#002b5c] hover:bg-[#002b5c]/90 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            {submitting ? 'Виконується вхід...' : 'Увійти до панелі'}
          </button>

          <div className="pt-3 border-t border-slate-100 text-center">
            <button
              type="button"
              onClick={onGoPublic}
              className="text-xs font-medium text-slate-600 hover:text-[#002b5c] hover:underline cursor-pointer"
            >
              ← Повернутися до публічного реєстру
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
