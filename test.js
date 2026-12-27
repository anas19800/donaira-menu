const {spawn}=require('node:child_process'),crypto=require('node:crypto'),assert=require('node:assert'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const push=require('./push');const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ring-'));const U='http://127.0.0.1:4111/ring/';
// 1) التشفير: نفك الرسالة كما يفكها الجوال
const ua=crypto.createECDH('prime256v1');ua.generateKeys();const auth=crypto.randomBytes(16);const sub={endpoint:'https://fcm.googleapis.com/fcm/send/x',keys:{p256dh:ua.getPublicKey().toString('base64url'),auth:auth.toString('base64url')}};
{const m=push.encrypt('طلبك جاهز',sub),salt=m.subarray(0,16),as=m.subarray(21,86),h=(i,s,f,n)=>Buffer.from(crypto.hkdfSync('sha256',i,s,f,n));
const ikm=h(ua.computeSecret(as),auth,Buffer.concat([Buffer.from('WebPush: info\0'),ua.getPublicKey(),as]),32);const d=crypto.createDecipheriv('aes-128-gcm',h(ikm,salt,'Content-Encoding: aes128gcm\0',16),h(ikm,salt,'Content-Encoding: nonce\0',12));d.setAuthTag(m.subarray(-16));
const p=Buffer.concat([d.update(m.subarray(86,-16)),d.final()]);assert.equal(p.subarray(0,-1).toString(),'طلبك جاهز');assert.equal(p.at(-1),2)}
const v=push.generateKeys();{const t=/t=([^,]+)/.exec(push.vapidHeader(sub.endpoint,v,'mailto:a@b.c'))[1].split('.');const pub=Buffer.from(v.publicKey,'base64url');const k=crypto.createPublicKey({format:'jwk',key:{kty:'EC',crv:'P-256',x:pub.subarray(1,33).toString('base64url'),y:pub.subarray(33).toString('base64url')}});assert(crypto.verify('sha256',Buffer.from(t[0]+'.'+t[1]),{key:k,dsaEncoding:'ieee-p1363'},Buffer.from(t[2],'base64url')))}
assert(push.validSub(sub));for(const e of['https://evil.com/x','http://fcm.googleapis.com/x','https://fcm.googleapis.com.evil.com/x','https://127.0.0.1/x'])assert(!push.validSub({...sub,endpoint:e}));
const boot=()=>new Promise(r=>{const p=spawn('node',['server.js'],{env:{...process.env,PORT:4111,STAFF_PIN:'123456',DATA_DIR:dir,NODE_ENV:'test'},stdio:['ignore','pipe','inherit']});p.stdout.once('data',()=>r(p))});
let ck='';const post=async(u,b,h={})=>{const r=await fetch(U+'api/'+u,{method:'POST',headers:{'content-type':'application/json',cookie:ck,...h},body:JSON.stringify(b)});return{s:r.status,j:await r.json(),c:r.headers.get('set-cookie')}};
const first=async u=>{const a=new AbortController(),r=await fetch(U+'api/'+u,{headers:{cookie:ck},signal:a.signal});if(!r.ok){return r.status}const rd=r.body.getReader();const x=JSON.parse(Buffer.from((await rd.read()).value).toString().slice(6));a.abort();return x};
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
for(let i=0;i<6;i++)await post('staff/login',{pin:'9'});assert.equal((await post('staff/login',{pin:'123456'})).s,429);
console.log('كل الاختبارات نجحت')}finally{p.kill()}})().catch(e=>{console.error(e);process.exit(1)});
