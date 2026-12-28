import pg from 'pg';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import {createServer} from 'node:net';
const ci=process.env.GITHUB_ACTIONS==='true';
if(!ci)process.loadEnvFile('.env.local');
const url=new URL(process.env.DATABASE_URL);
const owner=ci?'vtt_test':'lvt_app';
if(url.hostname!=='127.0.0.1'||url.port!==(ci?'5432':'55432')||url.pathname!==(ci?'/lucifer_vtt_test':'/lucifer_vtt')||url.username!==owner)throw Error('Unexpected test DB');
const sets={
 campaign:['floors-region.spec.ts','--grep','private notebooks|two sessions with|hero library|last potion|counterspell and opportunity|fighter spends'],
 maps:['floors-region.spec.ts','--grep-invert','private notebooks|two sessions with|hero library|last potion|counterspell and opportunity|fighter spends'],
 room:['room-features.spec.ts','realtime.spec.ts','reliable-room.spec.ts','personal-tokens.spec.ts'],
 optimization:['table-optimization.spec.ts','table-performance.spec.ts','board.spec.ts','layout.spec.ts'],
 table:['--grep-invert','(floors-region|room-features|realtime|reliable-room|personal-tokens|table-optimization|table-performance|board|layout)\\.spec\\.ts'],
 api:null,
 mail:null
};
const requested=process.argv.slice(2);
for(const key of requested)if(!Object.hasOwn(sets,key))throw Error('Unknown test group '+key);
for(const [key,args] of Object.entries(sets)){
 if(requested.length&&!requested.includes(key))continue;
 console.log('Testing '+key);
 try{await isolated(key,args);}
 catch(error){console.error(error.message);process.exitCode=1;}
}
// Use a new local database for each set. Production rate limits also apply in tests.
async function isolated(key,args){
 const host='127.0.0.1',network=createServer().listen(0,host);
 await once(network,'listening');
 const port=network.address().port;
 await new Promise(resolve=>network.close(resolve));
 const dbName='vtt_spec_'+randomUUID().replaceAll('-','');
 const admin=new pg.Client(ci?{connectionString:url.href}:{
  host,port:55432,user:'lvt_cluster',password:JSON.parse(readFileSync('var/postgres-credentials.json','utf8')).cluster,database:'postgres'
 });
 const target=new URL(url);
 target.pathname='/'+dbName;
 const env={...process.env,DATABASE_URL:target.href,VTT_TEST_URL:'http://'+host+':'+port,PORT:String(port),HOSTNAME:host,AUTH_SECURE_COOKIE:'false'};
 const launch=(...args)=>spawn(process.execPath,args,{env,windowsHide:true,stdio:'inherit'});
 async function run(...args){
  const [code]=await once(launch(...args),'exit');
  if(code!==0)throw Error(args[0]+' exited '+code);
 }
 let created=false,server;
 await admin.connect();
 try{
  await admin.query('CREATE DATABASE '+dbName+' OWNER '+owner);
  created=true;
  await run('scripts/migrate.mjs');
  if(key==='mail'){
   env.VTT_TEST_DATABASE_URL=target.href;
   await run('tests/account-mail.integration.mjs');
   return;
  }
  server=launch('.next/standalone/server.js');
  const start=Date.now();
  for(;;){
   if(server.exitCode!==null||Date.now()-start>45000)throw Error('Local build unavailable');
   if(await fetch(env.VTT_TEST_URL+'/api/health').then(r=>r.ok).catch(()=>false))break;
   await wait(600);
  }
  if(args)await run('node_modules/@playwright/test/cli.js','test','--timeout=90000','--output','outputs/verify-'+key,...args);
  else {
   await run('tests/server.integration.mjs');
   await run('tests/catalog.integration.mjs');
  }
 }finally{
  if(server&&server.exitCode===null){const exited=once(server,'exit');server.kill();await exited;}
  if(created){await admin.query('DROP DATABASE '+dbName+' WITH (FORCE)');console.log('Temporary test database removed.');}
  await admin.end();
 }
}
