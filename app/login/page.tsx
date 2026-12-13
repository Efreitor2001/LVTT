import LoginForm from '../../components/account/LoginForm';
import { hasAccountMail } from '../../lib/server/auth-settings';

export const dynamic = 'force-dynamic';

export default async function LoginPage({searchParams}: {
  searchParams: Promise<{returnTo?: string | string[]; verify?: string | string[]; reset?: string | string[]}>;
}) {
  const params = await searchParams;
  return (
    <LoginForm
      returnTo={typeof params.returnTo === 'string' ? params.returnTo : null}
      verificationToken={typeof params.verify === 'string' ? params.verify : null}
      resetToken={typeof params.reset === 'string' ? params.reset : null}
      mailEnabled={hasAccountMail()}
    />
  );
}
