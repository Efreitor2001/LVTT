import {getCurrentUser} from '../../lib/server/auth';
import Account from '../../components/account/Account';
export const dynamic='force-dynamic';
export default async function AccountPage({searchParams}:{searchParams:Promise<{view?:string|string[]}>}){
 const [user,{view}]=await Promise.all([getCurrentUser(),searchParams]);
 return <Account user={user?{name:user.displayName,email:user.email}:null} initialView={view==='tokens'||view==='heroes'||view==='profile'?view:'worlds'}/>;
}
