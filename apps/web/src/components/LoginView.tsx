import { useEffect, useState } from 'react';
import { AlertCircle, Github, MessageSquareCode, ShieldCheck } from 'lucide-react';
import type { OAuthProvider } from '@wa-gateway/shared';
import { API_BASE_URL, apiFetch } from '../lib/api';

interface LoginViewProps {
  initialError?: string;
}

export default function LoginView({ initialError = '' }: LoginViewProps) {
  const [providers, setProviders] = useState<OAuthProvider[]>([]);
  const [loadingProviders, setLoadingProviders] = useState(true);
  const [error, setError] = useState(initialError);

  useEffect(() => {
    setError(initialError);
  }, [initialError]);

  useEffect(() => {
    apiFetch<{ providers: OAuthProvider[] }>('/admin/auth/providers')
      .then((res) => setProviders(res.providers || []))
      .catch((err) =>
        setError(
          err instanceof Error ? err.message : 'Could not reach API server',
        ),
      )
      .finally(() => setLoadingProviders(false));
  }, []);

  const handleOAuthLogin = (provider: OAuthProvider) => {
    window.location.href = `${API_BASE_URL}/admin/auth/oauth/${provider}`;
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-8 shadow-2xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <MessageSquareCode className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">WA Gateway</h1>
            <p className="text-xs text-slate-400">
              Multi-Session WhatsApp API Control Plane
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-5 px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {loadingProviders ? (
          <div className="py-8 text-center text-xs text-slate-400">
            Checking configured OAuth providers...
          </div>
        ) : providers.length === 0 ? (
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs space-y-2">
            <p className="font-semibold">No OAuth providers configured</p>
            <p className="text-amber-200/80 leading-relaxed">
              Set <code className="text-amber-100">GITHUB_CLIENT_ID</code> /{' '}
              <code className="text-amber-100">GITHUB_CLIENT_SECRET</code> and/or{' '}
              <code className="text-amber-100">GOOGLE_CLIENT_ID</code> /{' '}
              <code className="text-amber-100">GOOGLE_CLIENT_SECRET</code> along
              with <code className="text-amber-100">OAUTH_SUPER_ADMIN_EMAILS</code>{' '}
              in your <code className="text-amber-100">.env</code> file, then
              restart the API.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {providers.includes('github') && (
              <button
                type="button"
                onClick={() => handleOAuthLogin('github')}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
              >
                <Github className="w-4 h-4" />
                Continue with GitHub
              </button>
            )}

            {providers.includes('google') && (
              <button
                type="button"
                onClick={() => handleOAuthLogin('google')}
                className="w-full py-2.5 px-4 rounded-xl bg-white hover:bg-slate-100 text-slate-900 font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.29v3.1A12 12 0 0 0 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.29a12 12 0 0 0 0 10.8l3.99-3.1z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.94 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.6l3.99 3.1c.95-2.84 3.6-4.95 6.72-4.95z"
                  />
                </svg>
                Continue with Google
              </button>
            )}
          </div>
        )}

        <div className="mt-6 pt-5 border-t border-slate-800 flex items-center justify-center gap-2 text-[11px] text-slate-500">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
          <span>Access restricted to allowlisted developer accounts</span>
        </div>
      </div>
    </div>
  );
}
