import {readFileSync} from 'node:fs';
if (process.env.AUTH_REQUIRE_EMAIL_VERIFICATION === 'true') {
 const source = process.env.SMTP_URL_FILE ? readFileSync(process.env.SMTP_URL_FILE, 'utf8') : process.env.SMTP_URL;
 const smtp = URL.parse(source?.trim() ?? '');
 if (!process.env.PUBLIC_APP_URL || !process.env.SMTP_FROM || !smtp || !['smtp:', 'smtps:'].includes(smtp.protocol)) {
  throw new Error('Email verification requires PUBLIC_APP_URL, SMTP_FROM and a valid SMTP URL.');
 }
}
if(!process.env.DATABASE_URL&&process.env.DATABASE_PASSWORD_FILE){
 const password=readFileSync(process.env.DATABASE_PASSWORD_FILE,'utf8').trim();
 if(!password)throw new Error('Empty database password file');
 const host=process.env.DATABASE_HOST??'db',port=process.env.DATABASE_PORT??'5432',name=process.env.DATABASE_NAME??'lucifer_vtt',user=process.env.DATABASE_USER??'lvt_app';
 process.env.DATABASE_URL='postgresql://'+encodeURIComponent(user)+':'+encodeURIComponent(password)+'@'+host+':'+port+'/'+encodeURIComponent(name);
}
await import('./migrate.mjs');
await import('../server.js');
