import { useMutation } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { describeError, rejectedField } from '../format';
import { hasStatus } from '../http';
import { login, register } from '../session';
import { Brand, ErrorNotice, Field } from '../ui';

type Mode = 'login' | 'register';
interface Credentials {
  email: string;
  password: string;
}

const EMAIL_ERROR = 'Escribe un correo válido, por ejemplo ana@ejemplo.com.';
const PASSWORD_RULE = 'Usa entre 10 y 128 caracteres.';

export function AuthScreen({ expired }: { expired: boolean }) {
  const [mode, setMode] = useState<Mode>('login');
  const [notice, setNotice] = useState(
    expired ? 'Tu sesión terminó. Inicia sesión de nuevo para continuar.' : '',
  );
  const [visible, setVisible] = useState(false);
  const [invalid, setInvalid] = useState({ email: false, password: false });

  const submit = useMutation({
    mutationFn: async ({ email, password }: Credentials) => {
      if (mode === 'register') {
        await register(email, password);
        // From here on the account exists, so a retry has to be a login.
        setMode('login');
        setNotice('Tu cuenta está lista.');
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
      setNotice('');
      submit.mutate({ email: email.value.trim(), password: password.value });
    }
  }

  function switchMode() {
    setMode(isLogin ? 'register' : 'login');
    setNotice('');
    setInvalid({ email: false, password: false });
    submit.reset();
  }

  return (
    <main className="auth">
      <div className="auth-brand">
        <Brand />
        <p className="auth-headline">
          Organiza tus tareas. <span>Mide tu avance.</span>
        </p>
        <Preview />
      </div>
      <div className="auth-access">
        <form onSubmit={onSubmit} noValidate aria-labelledby="auth-title">
          <h2 id="auth-title">{isLogin ? 'Inicia sesión' : 'Crea tu cuenta'}</h2>
          <p className="notice" role="status" hidden={!notice}>
            {notice}
          </p>
          <Field
            id="email"
            name="email"
            label="Correo"
            type="email"
            autoComplete="username"
            maxLength={254}
            required
            readOnly={submit.isPending}
            error={emailError ? EMAIL_ERROR : undefined}
          />
          <Field
            id="password"
            name="password"
            label="Contraseña"
            type={visible ? 'text' : 'password'}
            action={
              <button
                type="button"
                className="link"
                aria-controls="password"
                aria-pressed={visible}
                onClick={() => setVisible(!visible)}
              >
                Mostrar
              </button>
            }
            autoComplete={isLogin ? 'current-password' : 'new-password'}
            maxLength={128}
            required
            readOnly={submit.isPending}
            hint={isLogin ? undefined : PASSWORD_RULE}
            error={passwordError ? (isLogin ? 'Escribe tu contraseña.' : PASSWORD_RULE) : undefined}
          />
          {submit.isError && <ErrorNotice>{describeFailure(submit.error, mode)}</ErrorNotice>}
          <button type="submit" className="primary" aria-disabled={submit.isPending}>
            {isLogin
              ? submit.isPending
                ? 'Entrando…'
                : 'Entrar'
              : submit.isPending
                ? 'Creando cuenta…'
                : 'Crear cuenta'}
          </button>
        </form>
        <p>
          {isLogin ? '¿Aún no tienes cuenta?' : '¿Ya tienes cuenta?'}{' '}
          <button type="button" className="link" onClick={switchMode}>
            {isLogin ? 'Crea una' : 'Inicia sesión'}
          </button>
        </p>
      </div>
    </main>
  );
}

/** A picture of the board, so visitors see what they are signing in to. */
function Preview() {
  return (
    <div className="preview" aria-hidden="true">
      <div className="column column-pending">
        <strong>Pendientes</strong>
        <p>Revisar el contrato</p>
        <p>Llamar al proveedor</p>
      </div>
      <div className="column column-in_progress">
        <strong>En progreso</strong>
        <p>Preparar el informe</p>
      </div>
      <div className="column column-completed">
        <strong>Completadas</strong>
        <p>Actualizar accesos</p>
        <p>Enviar la propuesta</p>
      </div>
    </div>
  );
}

function describeFailure(error: unknown, mode: Mode): string {
  if (mode === 'login' && hasStatus(error, 401)) return 'El correo o la contraseña no coinciden.';
  if (mode === 'register' && hasStatus(error, 409)) {
    return 'Ya existe una cuenta con ese correo. Inicia sesión.';
  }
  return describeError(error);
}
