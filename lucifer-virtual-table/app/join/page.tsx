import {redirect} from 'next/navigation';
import JoinCampaign from '../../components/account/JoinCampaign';
import {getCurrentUser} from '../../lib/server/auth';
import {invitationPath, loginPath} from '../../lib/table-routes';

export default async function JoinPage({searchParams}: {
  searchParams: Promise<{invite?: string | string[]}>;
}) {
  const {invite} = await searchParams;
  const token = typeof invite === 'string' && /^[a-z\d-]{32,100}$/i.test(invite) ? invite : null;
  if (token && !await getCurrentUser()) redirect(loginPath(invitationPath(token)));
  return <JoinCampaign token={token}/>;
}
