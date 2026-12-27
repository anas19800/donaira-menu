// حلقة 30 يوماً كاملة + محاولات اختراق. الساعة تُقدَّم بملف CLOCK
const {spawn}=require('node:child_process'),assert=require('node:assert'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'loop-')),CLOCK=path.join(dir,'clock'),pre=path.join(__dirname,'test-clock.js'),U='http://127.0.0.1:4133/ring/';let days=0,p;
const go=async n=>{days=n;fs.writeFileSync(CLOCK,String(n*864e5));await new Promise(r=>setTimeout(r,12))};fs.writeFileSync(CLOCK,'0');
const boot=()=>new Promise(r=>{p=spawn('node',['-r',pre,'server.js'],{cwd:__dirname,env:{...process.env,CLOCK,PORT:4133,NODE_ENV:'production',STAFF_PIN:'482915',ADMIN_PIN:'admin-secret-9',DATA_DIR:dir},stdio:['ignore','pipe','inherit']});p.stdout.once('data',()=>r())});
const kill=()=>new Promise(r=>{p.once('exit',r);p.kill('SIGKILL')});
const call=async(u,b,h={},method)=>{const r=await fetch(U+'api/'+u,{method:method||(b===undefined?'GET':'POST'),headers:{'content-type':'application/json',...h},body:b===undefined?undefined:typeof b==='string'?b:JSON.stringify(b)});const x=await r.text();let j;try{j=JSON.parse(x)}catch{j=x}return{s:r.status,j,c:r.headers.getSetCookie().map(x=>x.split(';')[0]).join('; '),raw:r.headers.getSetCookie()}};
let n=0;const ok=(c,m)=>{assert(c,m);n++;console.log('✓',m)};
(async()=>{await boot();try{
let staff={cookie:(await call('staff/login',{pin:'482915'})).c},adm={cookie:(await call('admin/login',{pin:'admin-secret-9'})).c};
const st=(await call('admin/all',undefined,adm)).j.settings;st.passport.on=true;st.passport.until='2027-02-06';st.plans[0].on=true;await call('admin/settings',st,adm);
const C=(u,b)=>call('cashier/'+u,b,staff);
console.log('\n— الحلقة الكاملة —');
let m=(await C('register',{name:'سعد',phone:'0551112233',consent:true})).j;ok(m.code.length===6,'الكاشير سجل زبونًا جديدًا');
m=(await C('sell',{q:m.code,key:'rocket',invoice:'5001'})).j;ok(m.subs[0].left===30,'باع الاشتراك: باقي 30');
const link=(await C('recover',{q:m.code})).j.url,mh={'x-member':link.split('#t=')[1]};await call('club/pin',{pin:'7391'},mh);ok((await call('club/me',undefined,mh)).j.subs[0].left===30,'الزبون يشوف 30 في جواله');
const code=m.code;let okDays=0;
for(let d=0;d<30;d++){await go(d);if(d===29)staff.cookie=(await call('staff/login',{pin:'482915'},staff)).c;
 const r=await C('use',{q:d%2?code:'0551112233'});assert.equal(r.s,200,'يوم '+(d+1)+' '+JSON.stringify(r.j));const left=(await call('club/me',undefined,mh)).j.subs[0]?.left??0;assert.equal(left,29-d);
 assert.equal((await C('use',{q:code})).s,409);if(d===12){await kill();await boot()}okDays++}
ok(okDays===30,'30 يومًا: صاروخ واحد كل يوم، والثاني في نفس اليوم مرفوض، وانقطاع مفاجئ للخادم يوم 13 لم يغيّر الرصيد');
await go(30);staff.cookie=(await call('staff/login',{pin:'482915'},staff)).c;adm.cookie=(await call('admin/login',{pin:'admin-secret-9'})).c;
ok((await C('use',{q:code})).s===409,'الصاروخ 31 مرفوض');ok((await call('admin/person',{code},adm)).j.allSubs[0].state==='used','الأدمن يعرض: خلص');
ok((await C('sell',{q:code,key:'rocket',invoice:'5001'})).s===409,'نفس الفاتورة لا تُباع مرتين');
await C('sell',{q:code,key:'rocket',invoice:'5002'});await go(30+44);staff.cookie=(await call('staff/login',{pin:'482915'})).c;ok((await C('use',{q:code})).s===200,'جدد الاشتراك، ويعمل حتى يوم 44');await go(30+45.1);ok((await C('use',{q:code})).s===409,'بعد 45 يومًا ينتهي');
adm.cookie=(await call('admin/login',{pin:'admin-secret-9'})).c;await call('admin/person/extend',{code,id:(await call('admin/person',{code},adm)).j.allSubs[0].id,days:7},adm);ok((await C('use',{q:code})).s===200,'المدير مدّد 7 أيام وعاد يعمل');
{const P=(await call('admin/people',undefined,adm)).j;ok(P.sales.length===2&&P.sales[0].invoice==='5002'&&P.stats.soldSar===600,'الأدمن: فاتورتان، 600 ريال')}
console.log('\n— محاولات الاختراق —');
await go(76);staff.cookie=(await call('staff/login',{pin:'482915'})).c;adm.cookie=(await call('admin/login',{pin:'admin-secret-9'})).c;
const cust=(await call('club/login',{phone:'0551112233',pin:'7391'}));const cu={cookie:cust.c,'x-member':cust.j.token};
const money=['cashier/find','cashier/register','cashier/sell','cashier/use','cashier/stamp','cashier/reward','cashier/undo','cashier/recover'],boss=['admin/settings','admin/key','admin/key/delete','admin/person','admin/person/extend','admin/person/cancel','admin/person/delete'],B={q:code,code,key:'rocket',invoice:'X',name:'x',phone:'0550000000',consent:true};
const snap=()=>JSON.stringify(JSON.parse(fs.readFileSync(path.join(dir,'club.json'))).members.map(x=>[x.code,x.subs,x.rewards,x.stamps]));let s0=snap();
const fut=String(Date.now()+9e12),bad=[{},cu,{cookie:`ring_staff=${fut}.AAAA; ring_admin=${fut}.AAAA`},{cookie:`ring_staff=${fut}.${/ring_staff=\d+\.([\w-]+)/.exec(staff.cookie)[1]}`},{authorization:'Bearer dnr_'+'a'.repeat(32)},{'x-forwarded-for':'127.0.0.1','x-real-ip':'127.0.0.1'}];
let t=0;for(const h of bad)for(const u of [...money,...boss]){assert.equal((await call(u,B,h)).s,401,u);t++}ok(snap()===s0,`${t} طلبًا مزورًا على كل أوامر الرصيد والإدارة: كلها مرفوضة`);
for(const u of boss)assert.equal((await call(u,B,staff)).s,401);for(const u of['admin/all','admin/people','admin/people.csv','admin/ledger.csv']){assert.equal((await call(u,undefined,staff)).s,401);assert.equal((await call(u,undefined,cu)).s,401)}ok(true,'الكاشير والزبون لا يفتحان الإدارة ولا قائمة الأرقام');
for(const b of[{pin:'8352',subs:[{total:999}],name:'x',verified:true},'{"__proto__":{"verified":true},"pin":"8352","constructor":{"prototype":{"on":true}}}'])await call('club/pin',b,cu);ok(snap()===s0,'الزبون لا يقدر يحقن رصيدًا من جواله');
for(const u of['cashier/sell','admin/settings','staff/ready'])assert.equal((await call(u,JSON.stringify(B),{...staff,...{cookie:staff.cookie+'; '+adm.cookie},'content-type':'text/plain'})).s,415);ok(true,'موقع آخر لا يقدر يرسل أوامر بجلسة الموظف');
ok([...(await call('staff/login',{pin:'482915'})).raw].every(x=>/HttpOnly; SameSite=Strict; Secure/.test(x)),'كوكيز الدخول محمية: لا تُقرأ من الصفحة، ومشفرة، ومن موقعنا فقط');
{const j=(await call('club/join',{name:'محتال',phone:'0557778899',pin:'2580',consent:true})).j;ok((await C('find',{q:'0557778899'})).s===200&&(await C('sell',{q:j.member.code,key:'rocket',invoice:'7001'})).s===409,'محتال سجّل برقم غيره: البيع مرفوض بدون مسح الكود');
 const nu=(await C('recover',{q:'0557778899'})).j.url.split('#t=')[1];await C('sell',{q:j.member.code,key:'rocket',invoice:'7001'});ok((await call('club/me',undefined,{'x-member':j.token})).s===401&&(await call('club/me',undefined,{'x-member':nu})).j.subs[0].left===30&&(await call('club/login',{phone:'0557778899',pin:'2580'})).s===401,'صاحب الرقم الحقيقي استرجع جوازه، والمحتال خرج');
 const r=await Promise.all(Array.from({length:40},()=>C('use',{q:j.member.code})));ok(r.filter(x=>x.s===200).length===1,'40 ضغطة في نفس اللحظة: نقصت حبة واحدة فقط');
 const w=await Promise.all(Array.from({length:20},()=>C('sell',{q:j.member.code,key:'rocket',invoice:'7002'})));ok(w.filter(x=>x.s===200).length===1,'20 بيعًا بنفس الفاتورة معًا: نجح واحد');
 await C('undo',{q:j.member.code});ok((await C('undo',{q:j.member.code})).s===200&&(await C('use',{q:j.member.code})).s===200,'التراجع يرجع عملية واحدة كل مرة بدون رصيد زائد');assert.equal((await C('find',{q:j.member.code})).j.subs.reduce((a,x)=>a+x.left,0),29)}
{let last,i=0;for(;i<25;i++){last=(await call('club/login',{phone:'0551112233',pin:String(5000+i)},{'x-forwarded-for':'9.9.9.'+i})).s;if(last===429)break}ok(i===5,'تخمين الرمز السري للزبون من عناوين مختلفة: يقفل بعد 5');await go(76.02);for(let k=0;k<5;k++)await call('club/login',{phone:'0551112233',pin:'0009'},{'x-forwarded-for':'8.8.8.'+k});await go(76.05);ok((await call('club/login',{phone:'0551112233',pin:'8352'})).s===429,'وبعد 10 محاولات يقفل 24 ساعة')}
const dev={cookie:staff.cookie};{let i=0;for(;i<200;i++)if((await call('staff/login',{pin:String(100000+i)},{'x-forwarded-for':`7.7.${i}.1`})).s===429)break;ok(i===20,'تخمين رمز الموظفين من 200 عنوان مزور: يقفل بعد 20');ok((await call('staff/login',{pin:'482915'},dev)).s===200,'وجهاز الكاشير المعروف يبقى يدخل عادي أثناء الهجوم')}
{let i=0;for(;i<200;i++)if((await call('admin/login',{pin:'wrong-'+i},{'x-forwarded-for':`6.6.${i}.1`})).s===429)break;ok(i===20,'وتخمين رمز الإدارة نفس الشيء')}
for(const u of['..%2fserver.js','%2e%2e/club.json','club.json','data/club.json','vapid.json','.git/config','constructor','__proto__'])assert.equal((await fetch(U+u)).status,404,u);ok(true,'ملفات الخادم والبيانات لا تُفتح من الرابط');
{const f=fs.readFileSync(path.join(dir,'club.json'),'utf8');ok(!f.includes('7391')&&!f.includes(cust.j.token)&&!f.includes(mh['x-member']),'الرموز السرية محفوظة مشفرة')}
{await kill();p=null;const k=spawn('node',['-r',pre,'server.js'],{cwd:__dirname,env:{...process.env,CLOCK,PORT:4133,NODE_ENV:'production',STAFF_PIN:'111222',ADMIN_PIN:'admin-secret-9',DATA_DIR:dir},stdio:['ignore','pipe','inherit']});p=k;await new Promise(r=>k.stdout.once('data',r));ok((await call('cashier/find',{q:code},staff)).s===401,'تغيير رمز الموظفين يُخرج كل الأجهزة فورًا')}
console.log(`\nنجحت كل الفحوصات: ${n}`)}finally{p?.kill()}})().catch(e=>{console.error('✗',e.message);process.exit(1)});
