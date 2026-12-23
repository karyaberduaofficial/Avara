'use client';

import { loginSchema } from '@avara/shared-types';
import { ShieldCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiClientError, apiRequest } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFieldErrors({});
    setServerError(null);

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      const nextErrors: { email?: string; password?: string } = {};
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === 'email') nextErrors.email = issue.message;
        if (issue.path[0] === 'password') nextErrors.password = issue.message;
      }
      setFieldErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    try {
      await apiRequest('/auth/login', {
        method: 'POST',
        body: JSON.stringify(parsed.data),
      });
      router.replace('/');
    } catch (err) {
      if (err instanceof ApiClientError) {
        setServerError(err.message);
      } else {
        setServerError('Gagal masuk ke sistem. Silakan coba kembali.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-avara-navy px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-avara-border bg-white p-8 shadow-sm">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-avara-gold">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          AVARA MANAGEMENT
        </div>
        <h1 className="mt-2 text-2xl font-bold text-avara-navy">Masuk Dashboard Pengelola</h1>
        <p className="mt-1 text-sm text-gray-600">
          Gunakan akun pengelola terdaftar pada AVARA Residence. Seluruh percobaan autentikasi dicatat dalam audit log.
        </p>

        {serverError && (
          <div
            role="alert"
            className="mt-5 rounded-lg border border-[#FECDCA] bg-[#FEF3F2] px-3.5 py-2.5 text-sm text-[#B42318]"
          >
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          <div>
            <label htmlFor="email" className="block text-xs font-semibold text-gray-700">
              Email Akun
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nama@domain.id"
              className="mt-1.5 block w-full rounded-lg border border-gray-300 bg-avara-canvas px-3.5 py-2.5 text-sm text-gray-900 focus:border-avara-navy focus:bg-white focus:outline-none focus:ring-2 focus:ring-avara-navy/15"
            />
            {fieldErrors.email && (
              <p className="mt-1 text-xs text-[#B42318]">{fieldErrors.email}</p>
            )}
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-semibold text-gray-700">
              Kata Sandi
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Masukkan kata sandi"
              className="mt-1.5 block w-full rounded-lg border border-gray-300 bg-avara-canvas px-3.5 py-2.5 text-sm text-gray-900 focus:border-avara-navy focus:bg-white focus:outline-none focus:ring-2 focus:ring-avara-navy/15"
            />
            {fieldErrors.password && (
              <p className="mt-1 text-xs text-[#B42318]">{fieldErrors.password}</p>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="mt-2 flex h-12 w-full items-center justify-center rounded-lg bg-avara-navy px-4 text-sm font-semibold text-white transition hover:bg-avara-navy-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? 'Memverifikasi kredensial...' : 'Masuk ke AVARA Management'}
          </button>
        </form>
      </div>
    </div>
  );
}
