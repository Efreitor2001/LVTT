import Image from 'next/image';
import {Box,UserRound} from 'lucide-react';
import type {PersonalToken} from '../../lib/game/personal-tokens';

export default function PersonalTokenThumbnail({token}:{token:PersonalToken}){
 return <span className="personal-token-thumbnail" aria-hidden="true">
  {token.portraitAsset
   ? <Image src={token.portraitAsset} alt="" width={56} height={56} unoptimized/>
   : token.modelAsset ? <Box size={23}/> : <UserRound size={23}/>}
 </span>;
}
