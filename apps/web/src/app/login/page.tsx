'use client';

import { loginSchema } from '@avara/shared-types';
import { ArrowRight, Building2, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { SmartImage } from '@/components/smart-image';
import { ApiClientError, apiRequest } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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
        setServerError('Gagal masuk ke sistem. Silakan periksa koneksi dan coba kembali.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid min-h-screen bg-avara-canvas lg:grid-cols-12">
      {/* Left Architectural Showcase Panel */}
      <section className="relative flex flex-col justify-between overflow-hidden bg-avara-navy-deep lg:col-span-7">
        <SmartImage
          src="/images/hero-residence.jpg"
          alt="Interior apartemen modern AVARA Residence"
          priority
          className="absolute inset-0 h-full w-full object-cover object-center opacity-75"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-avara-navy-deep via-avara-navy/70 to-avara-navy-deep/45" />

        <div className="relative z-10 flex items-center justify-between px-6 pt-6 sm:px-10 sm:pt-9">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-avara-gold-accent/40 bg-avara-navy/80 text-avara-gold-accent backdrop-blur-sm">
              <Building2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="text-xs font-bold tracking-[0.22em] text-avara-gold-bg">AVARA</div>
              <div className="text-[11px] font-medium text-slate-300">Smart Building Ecosystem</div>
            </div>
          </div>
          <span className="hidden rounded-full border border-white/15 bg-avara-navy/70 px-3 py-1 font-mono text-[11px] text-avara-gold-bg backdrop-blur-sm sm:inline-flex">
            AVARA Residence · WIB
          </span>
        </div>

        <div className="relative z-10 max-w-xl px-6 pb-8 pt-16 sm:px-10 sm:pb-12 lg:pt-0">
          <div className="inline-flex items-center gap-2 rounded-full border border-avara-gold-accent/30 bg-avara-navy/75 px-3 py-1 text-[11px] font-semibold tracking-wider text-avara-gold-bg backdrop-blur-sm">
            <ShieldCheck className="h-3.5 w-3.5 text-avara-gold-accent" aria-hidden="true" />
            BUILDING MANAGEMENT PORTAL
          </div>
          <h1 className="mt-4 text-2xl font-bold leading-tight tracking-tight text-white sm:text-4xl">
            Kendali Operasional Hunian Modern dalam Satu Ekosistem Terpadu
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-200/90 sm:text-base">
            Kelola okupansi unit, akses pintu pintar, perangkat IoT, paket, reservasi fasilitas,
            hingga tata kelola privasi CCTV dengan isolasi izin berbasis role yang teraudit penuh.
          </p>

          <dl className="mt-7 hidden grid-cols-3 gap-4 border-t border-white/15 pt-6 sm:grid">
            <div>
              <dt className="text-[11px] uppercase tracking-wider text-avara-gold-accent">Keamanan</dt>
              <dd className="mt-1 text-sm font-semibold text-white">Argon2id &amp; RBAC</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-wider text-avara-gold-accent">Privasi Unit</dt>
              <dd className="mt-1 text-sm font-semibold text-white">5-Layer Scope</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-wider text-avara-gold-accent">Jejak Audit</dt>
              <dd className="mt-1 text-sm font-semibold text-white">Append-Only Log</dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Right Operational Sign-In Panel */}
      <main className="flex flex-col justify-center px-5 py-10 sm:px-10 lg:col-span-5 lg:px-14">
        <div className="mx-auto w-full max-w-md">
          <div className="avara-surface p-7 sm:p-9">
            <div className="flex items-center gap-2 text-[11px] font-bold tracking-[0.18em] text-avara-gold">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              OTENTIKASI PENGELOLA
            </div>
            <h2 className="mt-2.5 text-2xl font-bold tracking-tight text-avara-navy">
              Masuk ke AVARA Management
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-avara-muted">
              Masukkan kredensial staf atau pengelola terdaftar. Setiap percobaan masuk dicatat pada
              audit log gedung.
            </p>

            {serverError && (
              <div
                role="alert"
                className="mt-5 rounded-inner border border-[#FBCAC5] bg-[#FEF3F2] px-4 py-3 text-xs font-medium leading-relaxed text-avara-coral"
              >
                {serverError}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-5" noValidate>
              <div>
                <label htmlFor="email" className="block text-xs font-semibold text-avara-navy">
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
                  placeholder="manager@avara-demo.id"
                  aria-invalid={Boolean(fieldErrors.email)}
                  className="avara-input mt-1.5 block h-12 w-full px-4 text-sm"
                />
                {fieldErrors.email && (
                  <p className="mt-1.5 text-xs font-medium text-avara-coral">{fieldErrors.email}</p>
                )}
              </div>

              <div>
                <label htmlFor="password" className="block text-xs font-semibold text-avara-navy">
                  Kata Sandi
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan kata sandi"
                    aria-invalid={Boolean(fieldErrors.password)}
                    className="avara-input block h-12 w-full pl-4 pr-11 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    className="absolute inset-y-0 right-1 my-auto inline-flex h-10 w-10 items-center justify-center rounded-lg text-avara-muted transition hover:text-avara-navy"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p className="mt-1.5 text-xs font-medium text-avara-coral">
                    {fieldErrors.password}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-inner bg-avara-navy px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-avara-navy-hover active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span>{submitting ? 'Memverifikasi kredensial...' : 'Masuk ke Dashboard'}</span>
                {!submitting && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
              </button>
            </form>

            <div className="mt-6 border-t border-avara-border pt-4 text-center text-[11px] leading-relaxed text-avara-muted">
              Akses otomatis disesuaikan menurut role: Super Admin, Building Manager, Security,
              Receptionist, atau Technician.
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
