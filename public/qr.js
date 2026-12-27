// مولّد QR صغير: بايتات، تصحيح أخطاء M، الإصدارات 1 إلى 6 (حتى 106 بايت)
(function(g){
const T=[null,[10,[16]],[16,[28]],[26,[44]],[18,[32,32]],[24,[43,43]],[16,[27,27,27,27]]];
const EXP=[],LOG=[];for(let i=0,x=1;i<255;i++){EXP[i]=x;LOG[x]=i;x<<=1;if(x&256)x^=285}
const mul=(a,b)=>a&&b?EXP[(LOG[a]+LOG[b])%255]:0;
function ecc(d,n){let p=[1];for(let i=0;i<n;i++){const q=Array(p.length+1).fill(0);p.forEach((c,j)=>{q[j]^=c;q[j+1]^=mul(c,EXP[i])});p=q}
 const r=[...d,...Array(n).fill(0)];for(let i=0;i<d.length;i++){const f=r[i];if(f)p.forEach((c,j)=>r[i+j]^=mul(c,f))}return r.slice(d.length)}
function matrix(text){const by=[...new TextEncoder().encode(text)];let v=1;const cap=v=>T[v][1].reduce((a,b)=>a+b);
 while(v<7&&by.length+2>cap(v))v++;if(v>6)throw new Error('long');
 const bits=[];const put=(x,n)=>{for(let i=n-1;i>=0;i--)bits.push(x>>i&1)};put(4,4);put(by.length,8);by.forEach(b=>put(b,8));
 const C=cap(v)*8;put(0,Math.min(4,C-bits.length));while(bits.length%8)bits.push(0);for(let i=0;bits.length<C;i++)put(i%2?17:236,8);
 const cw=[];for(let i=0;i<C;i+=8)cw.push(parseInt(bits.slice(i,i+8).join(''),2));
 let o=0;const B=T[v][1].map(n=>cw.slice(o,o+=n)),K=B.map(b=>ecc(b,T[v][0])),out=[];
 for(let i=0;i<B[0].length;i++)B.forEach(b=>out.push(b[i]));for(let i=0;i<T[v][0];i++)K.forEach(k=>out.push(k[i]));
 const s=17+4*v,m=Array.from({length:s},()=>Array(s).fill(0)),f=Array.from({length:s},()=>Array(s).fill(false));
 const set=(r,c,x)=>{if(r>=0&&c>=0&&r<s&&c<s){m[r][c]=x?1:0;f[r][c]=true}};
 for(const[R,C]of[[3,3],[3,s-4],[s-4,3]])for(let r=-4;r<=4;r++)for(let c=-4;c<=4;c++){const d=Math.max(Math.abs(r),Math.abs(c));set(R+r,C+c,d!==2&&d!==4)}
 for(let i=8;i<s-8;i++){set(6,i,i%2===0);set(i,6,i%2===0)}
 if(v>1){const p=s-7;for(let r=-2;r<=2;r++)for(let c=-2;c<=2;c++)set(p+r,p+c,Math.max(Math.abs(r),Math.abs(c))!==1)}
 const fmt=k=>{let d=k,r=d;for(let i=0;i<10;i++)r=r<<1^(r>>9)*0x537;const x=(d<<10|r)^0x5412,b=i=>x>>i&1;
  for(let i=0;i<=5;i++)set(i,8,b(i));set(7,8,b(6));set(8,8,b(7));set(8,7,b(8));for(let i=9;i<15;i++)set(8,14-i,b(i));
  for(let i=0;i<8;i++)set(8,s-1-i,b(i));for(let i=8;i<15;i++)set(s-15+i,8,b(i));set(s-8,8,1)};
 fmt(0);const db=out.flatMap(b=>[7,6,5,4,3,2,1,0].map(i=>b>>i&1));let n=0,up=true;
 for(let c=s-1;c>0;c-=2){if(c===6)c--;for(let i=0;i<s;i++){const r=up?s-1-i:i;for(const q of[c,c-1])if(!f[r][q])m[r][q]=db[n++]||0}up=!up}
 const M=[(r,c)=>(r+c)%2,r=>r%2,(r,c)=>c%3,(r,c)=>(r+c)%3,(r,c)=>((r>>1)+(c/3|0))%2,(r,c)=>r*c%2+r*c%3,(r,c)=>(r*c%2+r*c%3)%2,(r,c)=>((r+c)%2+r*c%3)%2];
 const flip=k=>{for(let r=0;r<s;r++)for(let c=0;c<s;c++)if(!f[r][c]&&M[k](r,c)===0)m[r][c]^=1};
 const score=()=>{let p=0;for(const g of[m,m[0].map((_,c)=>m.map(r=>r[c]))])for(const r of g){const l=r.join('');for(const x of l.match(/0{5,}|1{5,}/g)||[])p+=x.length-2;for(let i=0;i+11<=s;i++){const w=l.slice(i,i+11);if(w==='10111010000'||w==='00001011101')p+=40}}
  for(let r=1;r<s;r++)for(let c=1;c<s;c++)if(m[r][c]===m[r-1][c]&&m[r][c]===m[r][c-1]&&m[r][c]===m[r-1][c-1])p+=3;
  return p+10*Math.floor(Math.abs(m.flat().reduce((a,b)=>a+b)*20/(s*s)-10))};
 let best=0,bs=1/0;for(let k=0;k<8;k++){fmt(k);flip(k);const x=score();if(x<bs){bs=x;best=k}flip(k)}fmt(best);flip(best);return m}
function svg(text){const m=matrix(text),s=m.length+8;let d='';m.forEach((r,y)=>r.forEach((x,c)=>{if(x)d+=`M${c+4} ${y+4}h1v1h-1z`}));
 return`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${s}v${s}H0z"/><path fill="#000" d="${d}"/></svg>`}
const api={matrix,svg};if(typeof module!=='undefined')module.exports=api;else g.QR=api})(this);
