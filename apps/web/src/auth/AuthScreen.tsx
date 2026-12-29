import { useMutation } from '@tanstack/react-query';
import { CircleCheck, Eye, EyeOff } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { describeError, rejectedField } from '../format';
import { hasStatus } from '../http';
import { LanguageSwitch, t } from '../i18n';
import { login, register } from '../session';
import { ThemeSwitch } from '../theme';
import { Brand, ErrorNotice, Field } from '../ui';

type Mode = 'login' | 'register';
interface Credentials {
  email: string;
  password: string;
}

export function AuthScreen({ expired }: { expired: boolean }) {
  const [mode, setMode] = useState<Mode>('login');
  const [notice, setNotice] = useState<'expired' | 'ready' | null>(expired ? 'expired' : null);
  const [visible, setVisible] = useState(false);
  const [invalid, setInvalid] = useState({ email: false, password: false });

  const submit = useMutation({
    mutationFn: async ({ email, password }: Credentials) => {
      if (mode === 'register') {
        await register(email, password);
        // From here on the account exists, so a retry has to be a login.
        setMode('login');
        setNotice('ready');
      }
      await login(email, password);
    },
  });

  const isLogin = mode === 'login';
  const emailError = invalid.email || rejectedField(submit.error, 'email');
  const passwordError = invalid.password || rejectedField(submit.error, 'password');

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submit.isPending) return;
    const { email, password } = event.currentTarget.elements as unknown as Record<
      'email' | 'password',
      HTMLInputElement
    >;
    const wrong = {
      email: !email.validity.valid,
      password: password.value.length < (isLogin ? 1 : 10),
    };
    setInvalid(wrong);
    submit.reset();
    if (wrong.email) email.focus();
    else if (wrong.password) password.focus();
    else {
      setNotice(null);
      submit.mutate({ email: email.value.trim(), password: password.value });
    }
  }

  function switchMode() {
    setMode(isLogin ? 'register' : 'login');
    setNotice(null);
    setInvalid({ email: false, password: false });
    submit.reset();
  }

  return (
    <main className="auth">
      <div className="auth-settings">
        <LanguageSwitch />
        <ThemeSwitch />
      </div>
      <div className="auth-panel">
        <div className="auth-access">
          <Brand />
          <form onSubmit={onSubmit} noValidate aria-labelledby="auth-title">
            <h2 id="auth-title">{isLogin ? t.auth.loginTitle : t.auth.registerTitle}</h2>
            <p className="notice" role="status" hidden={!notice}>
              {notice && t.auth[notice]}
            </p>
            <Field
              id="email"
              name="email"
              label={t.auth.email}
              type="email"
              autoComplete="username"
              maxLength={254}
              required
              readOnly={submit.isPending}
              error={emailError ? t.auth.emailError : undefined}
            />
            <Field
              id="password"
              name="password"
              label={t.auth.password}
              type={visible ? 'text' : 'password'}
              action={
                <button
                  type="button"
                  className="icon"
                  aria-controls="password"
                  onClick={() => setVisible(!visible)}
                >
                  {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                  <span className="visually-hidden">
                    {visible ? t.auth.hidePassword : t.auth.showPassword}
                  </span>
                </button>
              }
              autoComplete={isLogin ? 'current-password' : 'new-password'}
              maxLength={128}
              required
              readOnly={submit.isPending}
              hint={isLogin ? undefined : t.auth.passwordRule}
              error={
                passwordError ? (isLogin ? t.auth.passwordMissing : t.auth.passwordRule) : undefined
              }
            />
            {submit.isError && <ErrorNotice>{describeFailure(submit.error, mode)}</ErrorNotice>}
            <button type="submit" className="primary" aria-disabled={submit.isPending}>
              {isLogin
                ? submit.isPending
                  ? t.auth.loggingIn
                  : t.auth.login
                : submit.isPending
                  ? t.auth.registering
                  : t.auth.register}
            </button>
          </form>
          <p>
            {isLogin ? t.auth.noAccount : t.auth.hasAccount}{' '}
            <button type="button" className="link" onClick={switchMode}>
              {isLogin ? t.auth.goToRegister : t.auth.goToLogin}
            </button>
          </p>
        </div>
        <div className="auth-aside" aria-hidden="true">
          <p>{t.auth.slogan}</p>
          <Preview />
        </div>
      </div>
    </main>
  );
}

/** One task crosses the board and ends completed: what the product does, at a glance. */
function Preview() {
  return (
    <div className="preview">
      <div className="preview-column">
        <strong>{t.tasks.columns.pending}</strong>
        <p>{t.auth.preview.contract}</p>
        <p>{t.auth.preview.supplier}</p>
      </div>
      <div className="preview-column">
        <strong>{t.tasks.columns.in_progress}</strong>
        <p>{t.auth.preview.report}</p>
      </div>
      <div className="preview-column">
        <strong>{t.tasks.columns.completed}</strong>
        <p>{t.auth.preview.access}</p>
      </div>
      <p className="preview-traveler">
        <CircleCheck />
        {t.auth.preview.proposal}
      </p>
    </div>
  );
}

function describeFailure(error: unknown, mode: Mode): string {
  if (mode === 'login' && hasStatus(error, 401)) return t.auth.mismatch;
  if (mode === 'register' && hasStatus(error, 409)) {
    return t.auth.taken;
  }
  return describeError(error);
}
