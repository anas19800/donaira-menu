const fs=require('fs');const D=Date,f=process.env.CLOCK;let o=0,l=0;const off=()=>{const n=D.now();if(n-l>5){l=n;try{o=+fs.readFileSync(f,'utf8')||0}catch{}}return o};
global.Date=class extends D{constructor(...a){a.length?super(...a):super(D.now()+off())}static now(){return D.now()+off()}};
