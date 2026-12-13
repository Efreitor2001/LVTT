import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import {randomBytes} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,writeFileSync,appendFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
async function main(){
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
mkdirSync('var',{recursive:true});
const secretsPath='var/postgres-credentials.json';
const credentials=existsSync(secretsPath)?JSON.parse(readFileSync(secretsPath,'utf8')):{cluster:randomBytes(32).toString('hex'),app:randomBytes(32).toString('hex')};
if(!existsSync(secretsPath))writeFileSync(secretsPath,JSON.stringify(credentials),{mode:0o600});
const databaseDir=resolve('var/postgres'),database=new EmbeddedPostgres({databaseDir,user:'lvt_cluster',password:credentials.cluster,port:55432,persistent:true,authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1','-c','max_connections=40'],onLog:message=>appendFileSync('var/postgres.log',String(message)+'\n'),onError:message=>appendFileSync('var/postgres.log',String(message)+'\n')});
async function stopCluster(){
 if(!existsSync(databaseDir+'/postmaster.pid'))return;
 const platform=process.platform==='win32'?'windows':process.platform;
 const {pg_ctl:pgCtl}=await import('@embedded-postgres/'+platform+'-'+process.arch);
 const code=await new Promise((resolve,reject)=>{
  const child=spawn(pgCtl,['stop','-D',databaseDir,'-m','fast','-w','-t','30'],{stdio:'inherit',windowsHide:true});
  child.once('error',reject);child.once('exit',resolve);
 });
 if(code!==0&&existsSync(databaseDir+'/postmaster.pid'))throw new Error('Could not stop local PostgreSQL. See var/postgres.log.');
 // embedded-postgres would otherwise force-kill the already stopped process.
 database.process=undefined;
}
if(process.argv.includes('--stop')){
 if(existsSync(databaseDir+'/postmaster.pid'))await stopCluster();
 console.log('Local PostgreSQL stopped. Data preserved.');return;
}
let stopped=false,keepAlive;
function finish(code){clearInterval(keepAlive);process.exitCode=code;if(process.connected)process.disconnect();}
async function stop(){if(stopped)return;stopped=true;try{await stopCluster();finish(0);}catch(error){console.error(error.message);await database.stop();finish(1);}}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
// Node's child.kill('SIGTERM') forcibly terminates Windows children. IPC lets
// the parent request a real PostgreSQL shutdown before exiting instead.
process.on('message',message=>{if(message?.type==='stop')void stop();});
if(process.send)process.on('disconnect',()=>{void stop();});
if(!existsSync(databaseDir+'/PG_VERSION'))await database.initialise();
if(stopped)return;
await database.start();
database.process.once('exit',code=>{database.process=undefined;if(!stopped)finish(code??1);});
if(stopped){await stopCluster();return;}
const client=new pg.Client({host:'127.0.0.1',port:55432,user:'lvt_cluster',password:credentials.cluster,database:'postgres'});await client.connect();
if(!(await client.query("SELECT 1 FROM pg_roles WHERE rolname='lvt_app'")).rows.length)await client.query("CREATE ROLE lvt_app WITH LOGIN PASSWORD '"+credentials.app+"' NOSUPERUSER NOCREATEDB NOCREATEROLE");
if(!(await client.query("SELECT 1 FROM pg_database WHERE datname='lucifer_vtt'")).rows.length)await client.query('CREATE DATABASE lucifer_vtt OWNER lvt_app');
const version=(await client.query('SHOW server_version')).rows[0].server_version;await client.end();
if(!existsSync('.env.local'))writeFileSync('.env.local','DATABASE_URL=postgresql://lvt_app:'+credentials.app+'@127.0.0.1:55432/lucifer_vtt\nAUTH_SECURE_COOKIE=false\n',{mode:0o600});
console.log('PostgreSQL '+version+' ready: 127.0.0.1:55432 / lucifer_vtt. Credentials are local and ignored by Git.');
if(!stopped)keepAlive=setInterval(()=>{},60000);
}
await main();
