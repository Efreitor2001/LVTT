export type PersonalToken = {
 id:string;
 name:string;
 portraitAsset:string|null;
 modelAsset:string|null;
 modelHeight:number|null;
};

export const tokenAssetKinds = ['portrait','model'] as const;
export type TokenAssetKind = (typeof tokenAssetKinds)[number];
