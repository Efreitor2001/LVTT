'use client';

import Link from 'next/link';
import {useEffect, useState} from 'react';
import Brand from '../Brand';
import {ArrowLeft, Ticket} from 'lucide-react';
import {invitationPath, loginPath, worldPath} from '../../lib/table-routes';

export default function JoinCampaign({token}: {token: string | null}) {
  const [error, setError] = useState(token ? '' : 'Ссылка приглашения недействительна.');

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    async function join(code: string) {
      try {
        const response = await fetch('/api/join', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({token: code}),
          signal: controller.signal,
        });
        if (response.status === 401) {
          location.replace(loginPath(invitationPath(code)));
          return;
        }
        const result = await response.json() as {id?: string; error?: string};
        if (!response.ok || !result.id) throw new Error(result.error ?? 'Не удалось открыть кампанию.');
        location.replace(worldPath(result.id));
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Не удалось открыть кампанию.');
      }
    }
    void join(token);
    return () => controller.abort();
  }, [token]);

  return <div className="auth-page">
    <header className="auth-nav"><Brand/><Link className="auth-back" href="/"><ArrowLeft size={16}/>На главную</Link></header>
    <main className="auth-form-wrap join-status">
      <Ticket size={36} color="var(--action)" aria-hidden="true"/>
      <h1>{error ? 'Приглашение в кампанию' : 'Открываем кампанию…'}</h1>
      {error && <>
        <p role="alert">{error}</p>
        <Link className="primary" href="/account">Мои кампании</Link>
      </>}
    </main>
  </div>;
}
