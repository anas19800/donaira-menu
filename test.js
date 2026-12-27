const {spawn}=require('node:child_process'),crypto=require('node:crypto'),assert=require('node:assert'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const push=require('./push');const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ring-'));const U='http://127.0.0.1:4111/ring/';
// 1) التشفير: نفك الرسالة كما يفكها الجوال
const ua=crypto.createECDH('prime256v1');ua.generateKeys();const auth=crypto.randomBytes(16);const sub={endpoint:'https://fcm.googleapis.com/fcm/send/x',keys:{p256dh:ua.getPublicKey().toString('base64url'),auth:auth.toString('base64url')}};
{const m=push.encrypt('طلبك جاهز',sub),salt=m.subarray(0,16),as=m.subarray(21,86),h=(i,s,f,n)=>Buffer.from(crypto.hkdfSync('sha256',i,s,f,n));
const ikm=h(ua.computeSecret(as),auth,Buffer.concat([Buffer.from('WebPush: info\0'),ua.getPublicKey(),as]),32);const d=crypto.createDecipheriv('aes-128-gcm',h(ikm,salt,'Content-Encoding: aes128gcm\0',16),h(ikm,salt,'Content-Encoding: nonce\0',12));d.setAuthTag(m.subarray(-16));
const p=Buffer.concat([d.update(m.subarray(86,-16)),d.final()]);assert.equal(p.subarray(0,-1).toString(),'طلبك جاهز');assert.equal(p.at(-1),2)}
const v=push.generateKeys();{const t=/t=([^,]+)/.exec(push.vapidHeader(sub.endpoint,v,'mailto:a@b.c'))[1].split('.');const pub=Buffer.from(v.publicKey,'base64url');const k=crypto.createPublicKey({format:'jwk',key:{kty:'EC',crv:'P-256',x:pub.subarray(1,33).toString('base64url'),y:pub.subarray(33).toString('base64url')}});assert(crypto.verify('sha256',Buffer.from(t[0]+'.'+t[1]),{key:k,dsaEncoding:'ieee-p1363'},Buffer.from(t[2],'base64url')))}
assert(push.validSub(sub));for(const e of['https://evil.com/x','http://fcm.googleapis.com/x','https://fcm.googleapis.com.evil.com/x','https://127.0.0.1/x'])assert(!push.validSub({...sub,endpoint:e}));
const boot=(x={})=>new Promise(r=>{const p=spawn('node',['server.js'],{env:{...process.env,PORT:4111,STAFF_PIN:'123456',DATA_DIR:dir,NODE_ENV:'test',...x},stdio:['ignore','pipe','inherit']});p.stdout.once('data',()=>r(p))});
let ck='';const post=async(u,b,h={})=>{const r=await fetch(U+'api/'+u,{method:'POST',headers:{'content-type':'application/json',cookie:ck,...h},body:JSON.stringify(b)});return{s:r.status,j:await r.json(),c:r.headers.get('set-cookie')}};
const first=async u=>{const a=new AbortController(),r=await fetch(U+'api/'+u,{headers:{cookie:ck},signal:a.signal});if(!r.ok){return r.status}const rd=r.body.getReader();const x=JSON.parse(Buffer.from((await rd.read()).value).toString().slice(6));a.abort();return x};
// خادم Meta وهمي
const http=require('node:http');const sent=[];let waOk=true;const meta=http.createServer((q,r)=>{let s='';q.on('data',c=>s+=c).on('end',()=>{sent.push({url:q.url,auth:q.headers.authorization,b:JSON.parse(s)});r.writeHead(waOk?200:400);r.end(waOk?JSON.stringify({messages:[{id:'wamid.'+sent.length}]}):'{"error":{"code":131047}}')})}).listen(4112);
const WA={WA_TOKEN:'tok',WA_PHONE_ID:'111',WA_NUMBER:'966500000000',WA_APP_SECRET:'sec',WA_VERIFY_TOKEN:'ver',WA_API_BASE:'http://127.0.0.1:4112'};
const hook=async(value,sig)=>{const raw=JSON.stringify({entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:'111'},...value}}]}]});const s=sig||'sha256='+crypto.createHmac('sha256','sec').update(raw).digest('hex');const r=await fetch(U+'api/wa/webhook',{method:'POST',headers:{'content-type':'application/json','x-hub-signature-256':s},body:raw});await new Promise(r=>setTimeout(r,150));return r.status};
async function waTests(){assert.equal((await fetch(U+'api/wa/webhook?hub.mode=subscribe&hub.verify_token=x&hub.challenge=9')).status,403);assert.equal(await(await fetch(U+'api/wa/webhook?hub.mode=subscribe&hub.verify_token=ver&hub.challenge=9')).text(),'9');
const d=(await post('join',{no:'300'})).j.device;const c=await first('live?d='+d);const text=new URL(c.waLink).searchParams.get('text');assert(c.waLink.startsWith('https://wa.me/966500000000?text='));
const m=(id,body)=>({messages:[{id,from:'966551112223',type:'text',text:{body}}]});assert.equal(await hook(m('a',text),'sha256=bad'),401);assert.equal(sent.length,0);
await hook(m('z','السلام عليكم، كم سعر الشاورما 300؟'));assert.equal(sent.length,0,'الرسائل العادية لا يرد عليها');
await hook(m('a',text));await hook(m('a',text));assert.equal(sent.length,1,'بلا تكرار');assert.equal(sent[0].b.to,'966551112223');assert.equal(sent[0].auth,'Bearer tok');assert.equal(sent[0].url,'/111/messages');
let o=(await first('staff/live')).find(x=>x.no==='300');assert(o.auto&&!o.phones.length);await post('staff/ready',{id:o.id});assert.equal(sent.length,2);assert(sent[1].b.text.body.includes('300 جاهز'));
await hook({statuses:[{id:'wamid.2',status:'delivered'}]});o=(await first('staff/live')).find(x=>x.no==='300');assert(o.delivered);
waOk=false;await post('staff/ready',{id:o.id});o=(await first('staff/live')).find(x=>x.no==='300');assert.deepEqual(o.phones,['966551112223'],'عند الفشل يرجع للزر اليدوي');waOk=true;
await post('staff/done',{id:o.id});await new Promise(r=>setTimeout(r,500));assert(!fs.readFileSync(path.join(dir,'orders.json'),'utf8').includes('966551112223'))}
(async()=>{let p=await boot();try{
assert.equal((await post('staff/add',{no:'1'})).s,401);assert.equal(await first('staff/live'),401);assert.equal((await post('staff/login',{pin:'000000'})).s,401);
const l=await post('staff/login',{pin:'123456'});assert.equal(l.s,200);assert(/HttpOnly; SameSite=Strict/.test(l.c));ck=l.c.split(';')[0];
assert.equal((await post('join',{no:'abc'})).s,400);assert.equal((await post('join',{no:'1'},{'content-type':'text/plain'})).s,415);
const d=(await post('join',{no:'0057'})).j.device;let b=await first('staff/live');assert.equal(b[0].no,'57');
assert.equal((await post('subscribe',{device:d,sub:{...sub,endpoint:'https://evil.com'}})).s,400);assert.equal((await post('coming',{device:d})).s,200);assert.equal((await first('staff/live'))[0].coming,false);
await post('staff/ready',{id:b[0].id});assert.equal((await first('live?d='+d)).status,'ready');await post('ack',{device:d,ring:1});await post('coming',{device:d});b=await first('staff/live');assert(b[0].delivered&&b[0].coming);
await post('staff/ready',{id:b[0].id});b=await first('staff/live');assert(!b[0].delivered,'الرنة الثانية تحتاج تأكيداً جديداً');
for(const x of['123','0412345678','+96641234567','<b>'])assert.equal((await post('phone',{device:d,phone:x})).s,400,x);
for(const[x,y]of[['0551234567','966551234567'],['٠٥٥١٢٣٤٥٦٧','966551234567'],['+966 55 123 4567','966551234567'],['00201001234567','201001234567']]){assert.equal((await post('phone',{device:d,phone:x})).s,200);assert.deepEqual((await first('staff/live'))[0].phones,[y])}
{const cv=await first('live?d='+d);assert(cv.wa&&!JSON.stringify(cv).includes('201001234567'))}
p.kill('SIGTERM');await new Promise(r=>p.once('exit',r));p=await boot();assert.equal((await first('live?d='+d)).rings,2,'الطلب يبقى بعد إعادة التشغيل');
await post('staff/done',{id:b[0].id});assert(!JSON.stringify(await first('staff/live')).includes('201001234567'));await new Promise(r=>setTimeout(r,500));assert(!fs.readFileSync(path.join(dir,'orders.json'),'utf8').includes('201001234567'),'الرقم يُحذف بعد الاستلام');
const n=(await post('join',{no:'57'})).j.device;assert.equal((await first('live?d='+n)).status,'waiting','نفس الرقم لاحقاً طلب جديد');assert.equal((await post('staff/undo',{id:b[0].id})).s,409);
assert.equal(await first('live?d=xxx'),404);assert.equal((await fetch(U+'..%2fserver.js')).status,404);
assert.equal((await fetch(U+'api/wa/webhook')).status,404,'مغلق بلا إعداد');p.kill('SIGTERM');await new Promise(r=>p.once('exit',r));p=await boot(WA);await waTests();
for(let i=0;i<6;i++)await post('staff/login',{pin:'9'});assert.equal((await post('staff/login',{pin:'123456'})).s,429);
console.log('كل الاختبارات نجحت')}finally{p.kill();meta.close()}})().catch(e=>{console.error(e);process.exit(1)});
