'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Flame, ShieldCheck } from 'lucide-react';
import { loginDestination } from '../../lib/login-return';

type View = 'login' | 'register' | 'request-reset' | 'reset-password' | 'verify-email' | 'resend-verification';
type AuthResponse = { error?: string; verificationRequired?: boolean; emailSent?: boolean };

const labels: Record<View, {title: string; summary: string; submit: string}> = {
  login: {title: 'С возвращением.', summary: 'Войдите, чтобы продолжить кампанию.', submit: 'Войти'},
  register: {title: 'Создание аккаунта', summary: 'Создайте аккаунт, чтобы сохранять кампании и играть вместе.', submit: 'Создать аккаунт'},
  'request-reset': {title: 'Восстановление доступа', summary: 'Укажите почту, с которой вы регистрировались.', submit: 'Отправить ссылку'},
  'reset-password': {title: 'Новый пароль', summary: 'После сброса потребуется заново войти на всех устройствах.', submit: 'Сохранить новый пароль'},
  'verify-email': {title: 'Подтверждение почты', summary: 'Подтвердите адрес, чтобы войти в аккаунт.', submit: 'Подтвердить почту'},
  'resend-verification': {title: 'Подтвердите почту', summary: 'После подтверждения войдите в этой вкладке, чтобы продолжить с того же места.', submit: 'Отправить письмо повторно'},
};

export default function LoginForm({returnTo, verificationToken, resetToken, mailEnabled}: {
  returnTo: string | null; verificationToken: string | null; resetToken: string | null; mailEnabled: boolean;
}) {
  const [view, setView] = useState<View>(verificationToken ? 'verify-email' : resetToken ? 'reset-password' : 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  function switchView(next: View, message = '') {
    setView(next);
    setPassword('');
    setError('');
    setNotice(message);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    let payload: Record<string, unknown>;
    switch (view) {
      case 'register': payload = {email, password, name}; break;
      case 'login': payload = {email, password}; break;
      case 'reset-password': payload = {token: resetToken, password}; break;
      case 'verify-email': payload = {token: verificationToken}; break;
      default: payload = {email};
    }
    try {
      const response = await fetch('/api/auth/' + view, {
        method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload),
      });
      const data = await response.json() as AuthResponse;
      if (!response.ok) throw new Error(data.error || 'Не удалось выполнить запрос. Попробуйте позже.');
      if (data.verificationRequired) {
        const message = data.emailSent === true ? 'Письмо для подтверждения отправлено.'
          : data.emailSent === false ? 'Аккаунт создан. Отправьте письмо для подтверждения повторно.' : '';
        switchView('resend-verification', message);
      } else if (view === 'login' || view === 'register') {
        window.location.assign(loginDestination(returnTo, window.location.origin));
      } else if (view === 'verify-email') {
        switchView('login', 'Почта подтверждена. Теперь можно войти.');
      } else if (view === 'reset-password') {
        switchView('login', 'Пароль сохранён. Войдите с новым паролем.');
      } else {
        setNotice('Если для этого адреса доступна отправка, письмо придёт на указанную почту.');
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось выполнить запрос. Попробуйте позже.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <Link className="auth-back" href="/"><ArrowLeft size={16}/>На главную</Link>
      <div className="auth-intro">
        <span className="brand-mark"><Flame size={34}/></span>
        <span className="eyebrow">LUCIFER VIRTUAL TABLE</span>
        <h1>В каждой истории<br/>есть место для вас.</h1>
        <p>Ваши миры и персонажи.<br/>Ваша компания. Ваши правила.</p>
        <span className="auth-rune">✧</span>
        <div><ShieldCheck size={18}/>Кампании доступны только их участникам</div>
      </div>
      <main className="auth-form-wrap">
        <form onSubmit={submit}>
          <span className="eyebrow">ВАШ ЛИЧНЫЙ КАБИНЕТ</span>
          <h2>{labels[view].title}</h2>
          <p>{view === 'login' && returnTo?.startsWith('/join?') ? 'Войдите, чтобы сразу присоединиться к приглашённой кампании.' : labels[view].summary}</p>
          {view === 'register' && <label>Имя за столом<input autoComplete="nickname" required maxLength={60} value={name} onChange={event => setName(event.target.value)}/></label>}
          {view !== 'verify-email' && view !== 'reset-password' && (
            <label>Электронная почта<input type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com"/></label>
          )}
          {(view === 'login' || view === 'register' || view === 'reset-password') && (
            <label>{view === 'reset-password' ? 'Новый пароль' : 'Пароль'}
              <input type="password" autoComplete={view === 'login' ? 'current-password' : 'new-password'} required
                minLength={view === 'login' ? 1 : 12} maxLength={128} value={password} onChange={event => setPassword(event.target.value)}/>
            </label>
          )}
          {error && <p role="alert" className="form-error">{error}</p>}
          {notice && <p className="auth-notice" role="status">{notice}</p>}
          <button className="primary full" disabled={busy}>{busy ? 'Подождите…' : labels[view].submit}<ArrowRight size={17}/></button>
          <div className="auth-switch">
            {view === 'login' ? <>
              <button type="button" disabled={busy} onClick={() => switchView('register')}>Зарегистрироваться</button>
              {mailEnabled && <button type="button" disabled={busy} onClick={() => switchView('request-reset')}>Забыли пароль?</button>}
            </> : <button type="button" disabled={busy} onClick={() => switchView('login')}>Войти</button>}
          </div>
        </form>
      </main>
    </div>
  );
}
