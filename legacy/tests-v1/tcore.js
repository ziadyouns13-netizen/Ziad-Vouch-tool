const fs=require('fs'),XLSX=require('xlsx');
const src=fs.readFileSync('core2.js','utf8').replace('/*CORE*/','');
eval(src+';global.trace=trace;global.fd=fd;global.validate=validate;global.readRows=readRows;global.readTB=readTB;global.ROUTES=ROUTES;global.normNum=normNum;global.normName=normName;global.pAmt=pAmt;global.hdrKey=hdrKey;global.GLA=GLA;global.SMA=SMA');
// ---------- synthetic GL ----------
const D=(m,d)=>new Date(Date.UTC(2025,m-1,d,0,0,0));let row=1;const GL=[];
const g=(type,dt,num,name,account,split,amount)=>GL.push({_row:++row,type,date:dt,num,name,account,split,amount,memo:''});
const BANK='Bank A -1111',CARD='Visa 2222',AR='Accounts Receivable',UF='Undeposited Funds',AP='Accounts Payable';
const invoice=(num,name,dt,amt)=>{g('Invoice',dt,num,name,AR,'Sales',amt);g('Invoice',dt,num,name,'Sales',AR,-amt)};
const payUF=(name,dt,amt)=>{g('Payment',dt,'',name,UF,AR,amt);g('Payment',dt,'',name,AR,UF,-amt)};
const depMulti=(dt,total)=>{g('Deposit',dt,'','-MULTIPLE-',UF,BANK,-total);g('Deposit',dt,'','',BANK,'-SPLIT-',total)};
const depOne=(name,dt,total)=>{g('Deposit',dt,'',name,UF,BANK,-total);g('Deposit',dt,'','',BANK,'-SPLIT-',total)};
const bill=(num,name,dt,amt,exp='Supplies')=>{g('Bill',dt,num,name,exp,AP,amt);g('Bill',dt,num,name,AP,exp,-amt)};
const billPay=(num,name,dt,amt)=>{g('Bill Pmt -Check',dt,num,name,AP,BANK,amt);g('Bill Pmt -Check',dt,num,name,BANK,AP,-amt)};
// Route 1 (+ other customer in same deposit)
invoice('I100','Cust One',D(1,5),1000);payUF('Cust One',D(1,20),1000);payUF('Cust Nine',D(1,20),500);depMulti(D(1,22),1500);
// Route 2
invoice('I200','Cust Two',D(1,6),400);g('Payment',D(1,18),'','Cust Two',AR,BANK,-400);g('Payment',D(1,18),'','Cust Two',BANK,AR,400);
// Route 3: sales receipt -> UF -> deposit
g('Sales Receipt',D(2,3),'SR300','Cust Three','Sales',UF,-250);g('Sales Receipt',D(2,3),'SR300','Cust Three',UF,'Sales',250);depOne('Cust Three',D(2,5),250);
// Route 4: sales receipt directly to bank
g('Sales Receipt',D(2,4),'SR400','Cust Four','Sales',BANK,-80);g('Sales Receipt',D(2,4),'SR400','Cust Four',BANK,'Sales',80);
// Route 5
bill('B500','Vend One',D(2,10),600);billPay('7001','Vend One',D(2,20),600);
// Route 6
g('Check',D(2,11),'8001','Vend Two','Supplies',BANK,90);g('Check',D(2,11),'8001','Vend Two',BANK,'Supplies',-90);
// Route 7
g('Credit Card Charge',D(2,12),'CC1','Vend Three','Supplies',CARD,45);g('Credit Card Charge',D(2,12),'CC1','Vend Three',CARD,'Supplies',-45);
// Route 8: bill paid by a Check-type entry coded to AP
bill('B800','Vend Four',D(3,1),300);g('Check',D(3,10),'9001','Vend Four',AP,BANK,300);g('Check',D(3,10),'9001','Vend Four',BANK,AP,-300);
// P1: two payments settle one invoice
invoice('I600','Cust Five',D(3,2),1000);payUF('Cust Five',D(3,10),400);depOne('Cust Five',D(3,12),400);payUF('Cust Five',D(3,25),600);depOne('Cust Five',D(3,27),600);
// P2: one payment settles two invoices
invoice('I700','Cust Six',D(3,3),300);invoice('I701','Cust Six',D(3,4),700);payUF('Cust Six',D(3,15),1000);depOne('Cust Six',D(3,17),1000);
// P3: partially paid invoice (400 of 1000)
invoice('I800','Cust Seven',D(3,5),1000);payUF('Cust Seven',D(3,16),400);depOne('Cust Seven',D(3,18),400);
// P4: bill paid by 300 + 700 ; two bills settled by one payment
bill('B900','Vend Five',D(3,6),1000);billPay('7101','Vend Five',D(3,20),300);billPay('7102','Vend Five',D(3,28),700);
bill('B901','Vend Six',D(3,7),200);bill('B902','Vend Six',D(3,8),300);billPay('7201','Vend Six',D(3,21),500);
// Duplicate invoice number, different dates
invoice('I900','Cust Eight',D(2,1),100);invoice('I900','Cust Eight',D(3,1),150);payUF('Cust Eight',D(2,10),100);depOne('Cust Eight',D(2,12),100);
// Ambiguity: two open invoices of 200
invoice('I1001','Cust Ten',D(1,1),200);invoice('I1002','Cust Ten',D(1,2),200);payUF('Cust Ten',D(1,10),200);depOne('Cust Ten',D(1,12),200);
// Unbalanced direct transaction
g('Check',D(4,1),'8101','Vend Seven','Supplies',BANK,120);g('Check',D(4,1),'8101','Vend Seven',BANK,'Supplies',-100);
// Tolerance: invoice 100.00, payment 100.03
invoice('I1100','Cust Eleven',D(4,2),100);payUF('Cust Eleven',D(4,10),100.03);depOne('Cust Eleven',D(4,12),100.03);
// Duplicate offset candidates (two identical bank checks same day, same number)
g('Check',D(4,5),'8200','Vend Eight','Supplies',BANK,60);g('Check',D(4,5),'8200','Vend Eight',BANK,'Supplies',-60);
// Payment in UF with no deposit
invoice('I1200','Cust Twelve',D(4,3),75);payUF('Cust Twelve',D(4,9),75);

// Deposit 120 days after the payment (beyond any fixed window)
invoice('I1300','Cust Thirteen',D(5,1),500);payUF('Cust Thirteen',D(5,10),500);depOne('Cust Thirteen',new Date(Date.UTC(2025,8,7)),500);
// Deposit dated 3 days BEFORE the payment (date anomaly)
invoice('I1400','Cust Fourteen',D(6,1),640);payUF('Cust Fourteen',D(6,10),640);depOne('Cust Fourteen',D(6,7),640);
// Multi-payment deposit made 75 days after
invoice('I1500','Cust Fifteen',D(5,2),321);payUF('Cust Fifteen',D(5,12),321);payUF('Cust Sixteen',D(5,13),179);depMulti(new Date(Date.UTC(2025,6,26)),500);
const roles={ar:new Set([nlx(AR)]),uf:new Set([nlx(UF)]),ap:new Set([nlx(AP)]),bank:new Set([nlx(BANK)]),card:new Set([nlx(CARD)])};function nlx(s){return s.toLowerCase()}
const base={roles,it:'Invoice',pt:'Payment',bt:'Bill',bpt:'Bill Pmt -Check'};
const S=(id,num,name,extra)=>Object.assign({'sample #':id,num,name},extra||{});
let pass=0,fail=0;const T=(label,res,exp)=>{const bad=Object.keys(exp).filter(k=>{const v=k==='route'?res.route:k==='status'?res.status:k==='legs'?res.legs.length:k==='remaining'?res.remaining/100:k==='allocated'?res.allocated/100:k==='ok'?res.ok:res[k];return v!==exp[k]});
 if(bad.length){fail++;console.log('FAIL',label,'|',bad.map(k=>k+': got '+(k==='route'?res.route:k==='status'?res.status:k==='legs'?res.legs.length:k==='remaining'?res.remaining/100:k==='allocated'?res.allocated/100:res[k])+' expected '+exp[k]).join('; '),'|',res.flags.join(' ; ').slice(0,200))}else{pass++;console.log('pass',label,'->',res.status,'route',res.route,'conf',res.conf)}};
const run=(mt,smp,extra)=>trace(GL,smp,Object.assign({mt},base,extra||{}));
let r;
r=run('rev',[S(1,'I100','Cust One')])[0];T('Route 1 invoice>AR>UF>bank',r,{route:1,status:'Matched',ok:true});
r=run('rev',[S(2,'I200','Cust Two')])[0];T('Route 2 invoice>AR>bank',r,{route:2,status:'Matched',ok:true});
r=run('rev',[S(3,'SR300','Cust Three',{acc:'Sales',amount:250})])[0];T('Route 3 direct revenue>UF>bank',r,{route:3,status:'Matched',ok:true});
r=run('rev',[S(4,'SR400','Cust Four',{acc:'Sales',amount:80})])[0];T('Route 4 direct revenue>bank',r,{route:4,status:'Matched',ok:true});
r=run('exp',[S(5,'B500','Vend One')])[0];T('Route 5 bill>AP>bill payment>bank',r,{route:5,status:'Matched',ok:true});
r=run('exp',[S(6,'8001','Vend Two',{acc:'Supplies',amount:90})])[0];T('Route 6 direct expense>bank',r,{route:6,status:'Matched',ok:true});
r=run('exp',[S(7,'CC1','Vend Three',{acc:'Supplies',amount:45})])[0];T('Route 7 direct expense>credit card',r,{route:7,status:'Matched',ok:true,card:true});
r=run('exp',[S(8,'B800','Vend Four')])[0];T('Route 8 bill>AP>other payment entry>bank',r,{route:8,status:'Matched',ok:true});
r=run('rev',[S(9,'I600','Cust Five')])[0];T('Multiple payments settle one invoice',r,{status:'Matched',legs:2,remaining:0,allocated:1000});
const two=run('rev',[S(10,'I700','Cust Six'),S(11,'I701','Cust Six')]);T('One payment settles 2 invoices (I700)',two[0],{status:'Matched',legs:1,allocated:300});T('One payment settles 2 invoices (I701)',two[1],{status:'Matched',allocated:700});
r=run('rev',[S(12,'I800','Cust Seven')])[0];T('Partially paid invoice',r,{status:'Partially Matched',remaining:600,allocated:400});
r=run('exp',[S(13,'B900','Vend Five')])[0];T('Multiple payments settle one bill',r,{status:'Matched',legs:2,remaining:0});
const bb=run('exp',[S(14,'B901','Vend Six'),S(15,'B902','Vend Six')]);T('One payment settles 2 bills (B901)',bb[0],{status:'Matched',legs:1});T('One payment settles 2 bills (B902)',bb[1],{status:'Matched'});
r=run('rev',[S(16,'I900','Cust Eight')])[0];T('Duplicate invoice numbers',r,{status:'Multiple Possible Matches'});
const amb=run('rev',[S(17,'I1001','Cust Ten'),S(18,'I1002','Cust Ten')]);T('Two open invoices same amount: I1001',amb[0],{status:'Multiple Possible Matches'});T('Two open invoices same amount: I1002 (unpaid)',amb[1],{status:'Unmatched'});
r=run('exp',[S(19,'8101','Vend Seven',{acc:'Supplies',amount:120})])[0];T('Unbalanced transaction',r,{status:'Needs Review'});
r=run('rev',[S(20,'I1100','Cust Eleven')])[0];T('Approximate amount, tolerance 0 => no match',r,{status:'Unmatched'});
r=run('rev',[S(22,'I1200','Cust Twelve')])[0];T('Payment without deposit',r,{status:'Partially Matched'});
r=run('rev',[S(23,'NOPE','Nobody')])[0];T('Not found',r,{status:'Unmatched'});
r=run('rev',[S(24,'i-0100','cust  one')])[0];T('Normalised num/name (i-0100 vs I100 should NOT match)',r,{status:'Unmatched'});
r=run('rev',[S(25,'i100','CUST-ONE')])[0];T('Normalised num/name (i100, CUST-ONE matches)',r,{status:'Matched',route:1});
r=run('rev',[S(26,'I100','Cust Two')])[0];T('Same number, wrong customer is not matched',r,{status:'Unmatched'});
r=run('rev',[S(30,'I1300','Cust Thirteen')])[0];T('Deposit 120 days after payment is still found',r,{status:'Matched',ok:true});console.log('    note:',r.explain);
r=run('rev',[S(31,'I1400','Cust Fourteen')])[0];T('Deposit dated before payment => Needs Review',r,{status:'Needs Review',ok:true});
r=run('rev',[S(32,'I1500','Cust Fifteen')])[0];T('Multi-payment deposit 75 days later is found (flagged for review)',r,{status:'Needs Review',ok:true});
console.log('\nPASS',pass,'FAIL',fail);
global.GLX=GL;
