import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { RESET_PASSWORD_PATH } from '../lib/passwordRecovery';

function verifyRecoveryLink() {
  const { hash, search } = window.location;
  if (!hash && !search) return null;

  const params = new URLSearchParams(hash.slice(1));
  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  window.history.replaceState(window.history.state, '', RESET_PASSWORD_PATH);

  if (!supabase || params.get('type') !== 'recovery' || params.has('error') || !accessToken || !refreshToken) {
    return Promise.resolve(null);
  }

  return supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
    .then(({ data, error }) => error || !data.session ? null : data.user)
    .catch(() => null);
}

// Read the one-time callback once, including when React remounts in development.
const recovery = verifyRecoveryLink();

const primaryAction = 'inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:bg-indigo-400';

function PasswordField({ id, label, hint }: { id: string; label: string; hint?: string }) {
  const [visible, setVisible] = useState(false);
  const VisibilityIcon = visible ? EyeOff : Eye;

  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold text-slate-900">{label}</label>
      <div className="relative mt-2">
        <input
          id={id}
          name={id}
          type={visible ? 'text' : 'password'}
          autoComplete="new-password"
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby={hint ? `${id}-hint` : undefined}
          required
          className="block h-12 w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-12 pl-3.5 text-base text-slate-950 transition-colors focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 focus:outline-none"
        />
        <button
          type="button"
          aria-label={`${visible ? '隐藏' : '显示'}${label}`}
          aria-controls={id}
          onClick={() => setVisible(!visible)}
          className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-r-xl text-slate-500 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-indigo-600"
        >
          <VisibilityIcon size={18} aria-hidden="true" />
        </button>
      </div>
      {hint && <p id={`${id}-hint`} className="mt-2 text-sm text-slate-500">{hint}</p>}
    </div>
  );
}

export default function ResetPasswordPage() {
  const [phase, setPhase] = useState<'checking' | 'request' | 'invalid' | 'ready' | 'done'>(recovery ? 'checking' : 'request');
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    document.title = '重置密码 · 交大活水';
    let active = true;
    void recovery?.then(user => {
      if (!active) return;
      setEmail(user?.email ?? '');
      setPhase(user ? 'ready' : 'invalid');
    });
    return () => { active = false; };
  }, []);

  const updatePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (phase !== 'ready' || submitting || !supabase) return;

    const form = new FormData(event.currentTarget);
    const password = String(form.get('new-password') ?? '');
    if (password.length < 6) {
      setErrorMessage('新密码至少需要 6 个字符。');
      return;
    }
    if (password !== form.get('confirm-password')) {
      setErrorMessage('两次输入的密码不一致。');
      return;
    }

    setErrorMessage('');
    setSubmitting(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (!error) {
        setPhase('done');
        // Revoke the recovery session without signing out other browser sessions.
        void supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      } else if (error.code === 'same_password') {
        setErrorMessage('新密码需要与原密码不同。');
      } else if (error.code === 'weak_password') {
        setErrorMessage('密码强度不足，请使用更长、包含多种字符的密码。');
      } else if (error.status === 401 || error.name === 'AuthSessionMissingError' || error.code === 'session_not_found' || error.code === 'refresh_token_not_found' || error.code === 'refresh_token_already_used') {
        setPhase('invalid');
      } else {
        setErrorMessage('暂时无法保存新密码，请稍后重试。');
      }
    } catch {
      setErrorMessage('暂时无法保存新密码，请稍后重试。');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] bg-slate-50 bg-[radial-gradient(ellipse_at_top,_var(--color-indigo-50),_transparent_70%)] font-sans text-slate-950">
      <header className="mx-auto flex w-full max-w-6xl px-5 pt-6 sm:px-8 sm:pt-8">
        <a href="/" className="inline-flex min-h-10 items-center gap-2.5 rounded-lg text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-600">
          <span aria-hidden="true" className="grid size-9 place-items-center rounded-xl bg-indigo-600 text-white">交</span>
          交大活水
        </a>
      </header>

      <main className="grid place-items-center px-4 pt-8 pb-14 sm:pb-24">
        <section aria-labelledby="reset-title" className="w-full max-w-md rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_20px_60px_-32px_rgba(49,46,129,0.3)] sm:p-8">
          <div className={`mb-5 grid size-12 place-items-center rounded-2xl ${phase === 'done' ? 'bg-emerald-50 text-emerald-700' : 'bg-indigo-50 text-indigo-700'}`}>
            {phase === 'done' ? <CheckCircle2 size={24} aria-hidden="true" /> : <KeyRound size={24} aria-hidden="true" />}
          </div>
          <h1 id="reset-title" className="text-2xl font-bold tracking-tight">
            {phase === 'done' ? '密码已重置' : '重置密码'}
          </h1>

          {phase === 'checking' && (
            <p role="status" className="mt-5 flex items-center gap-2 text-sm text-slate-600">
              <Loader2 size={17} className="motion-safe:animate-spin" aria-hidden="true" /> 正在验证邮件链接…
            </p>
          )}

          {phase === 'ready' && (
            <>
              <p className="mt-2 text-sm leading-6 wrap-anywhere text-slate-600">
                {email ? <>为 <strong className="font-semibold text-slate-800">{email}</strong> 设置新密码。</> : '请设置新的登录密码。'}
              </p>
              <form onSubmit={updatePassword} className="mt-6">
                <fieldset disabled={submitting} className="space-y-4">
                  <PasswordField id="new-password" label="新密码" hint="至少 6 个字符。" />
                  <PasswordField id="confirm-password" label="确认新密码" />
                  {errorMessage && (
                    <p role="alert" className="flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2.5 text-sm text-rose-800">
                      <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> {errorMessage}
                    </p>
                  )}
                  <button type="submit" className={primaryAction}>
                    {submitting ? '正在保存…' : '保存新密码'}
                  </button>
                </fieldset>
              </form>
            </>
          )}

          {(phase === 'invalid' || phase === 'request') && (
            <>
              <p role={phase === 'invalid' ? 'alert' : undefined} className="mt-2 text-sm leading-6 text-slate-600">
                {phase === 'invalid' ? '重置链接无效或已过期，请重新申请一封邮件。' : '请从重置邮件中打开链接，或申请一封新的重置邮件。'}
              </p>
              <a href="/?auth=forgot" className={`${primaryAction} mt-6`}>
                申请重置邮件 <ArrowRight size={16} aria-hidden="true" />
              </a>
            </>
          )}

          {phase === 'done' && (
            <>
              <p role="status" className="mt-2 text-sm leading-6 text-slate-600">请使用新密码登录交大活水。</p>
              <a href="/?auth=login" className={`${primaryAction} mt-6`}>
                前往登录 <ArrowRight size={16} aria-hidden="true" />
              </a>
            </>
          )}

          <div className="mt-6 border-t border-slate-100 pt-4">
            <a href="/" className="inline-flex min-h-9 items-center gap-1.5 rounded-md text-sm font-medium text-slate-600 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600">
              <ArrowLeft size={16} aria-hidden="true" /> 返回首页
            </a>
          </div>
        </section>
      </main>
    </div>
  );
}
