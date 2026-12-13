import {redirect} from 'next/navigation';
import Table from '../../components/table/Table';
import {getCurrentUser} from '../../lib/server/auth';
import {invitationPath, loginPath, worldPath} from '../../lib/table-routes';

export default async function TablePage({searchParams}: {
  searchParams: Promise<{world?: string | string[]; demo?: string | string[]; setup?: string | string[]; invite?: string | string[]}>;
}) {
  const params = await searchParams;
  if (typeof params.invite === 'string') redirect(invitationPath(params.invite));
  const worldId = typeof params.world === 'string' ? params.world : null;
  const setup = params.setup === '1';
  const user = await getCurrentUser();
  if (!user && worldId) redirect(loginPath(worldPath(worldId)));
  if (!user && setup) redirect(loginPath('/table?setup=1'));
  return <Table user={user ? {id: user.userId, name: user.displayName} : null}
    initialWorldId={worldId} demoOnly={params.demo === '1' && !worldId} setup={setup && !worldId}/>;
}
