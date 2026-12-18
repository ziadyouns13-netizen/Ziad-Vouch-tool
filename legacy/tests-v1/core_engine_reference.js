/*CORE*/
const nk=h=>String(h==null?'':h).trim().toLowerCase().replace(/\s+/g,' ');
const nl=s=>String(s==null?'':s).trim().toLowerCase();
const pAmt=v=>{if(typeof v==='number')return isFinite(v)?v:null;if(v==null)return null;let s=String(v).trim();if(!s)return null;const neg=/^\(.*\)$/.test(s)||/^-/.test(s)||/-$/.test(s)||/\bCR\b/i.test(s);s=s.replace(/[^0-9.]/g,'');if(!s||s==='.')return null;const x=parseFloat(s);return isNaN(x)?null:(neg?-x:x)};
const toC=v=>{const x=pAmt(v);return x==null?null:Math.round(x*100)};
const c=v=>toC(v)||0;
const dayN=x=>{if(x==null||x==='')return null;let t;if(x instanceof Date)t=x.getTime();else if(typeof x==='number')t=(x-25569)*864e5;else{t=new Date(x).getTime();if(isNaN(t))return null}return Math.floor((t+432e5)/864e5)};
const fd=n=>{const d=new Date(n*864e5);return d.toISOString().slice(0,10)};
const normNum=s=>String(s==null?'':s).toUpperCase().replace(/[^A-Z0-9]/g,'').replace(/^0+(?=.)/,'');
const normName=s=>String(s==null?'':s).toLowerCase().replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ').trim();
const NUMA=['num','number','no','no.','doc no','doc no.','doc number','document number','document no','document no.','transaction number','transaction no','txn number','txn no','trans no','ref','ref no','reference','invoice','invoice number','invoice no','bill no','bill number'];
const GLA={type:['type','transaction type','txn type','trans type'],date:['date','transaction date','txn date','trans date','posting date','post date'],num:NUMA,name:['name','customer','vendor','customer name','vendor name','payee','supplier'],account:['account','acc','account name','gl account','account title'],split:['split','split account','offset account','offsetting account'],amount:['amount','transaction amount','debit/credit amount','net amount','amt'],memo:['memo','description','details','narration']};
const SMA={'sample #':['sample #','sample no.','sample no','sample number','sample id','sample','sample#'],num:NUMA,name:GLA.name,acc:['acc','account','account name','gl account'],date:GLA.date,amount:GLA.amount,type:GLA.type,split:GLA.split};
const hdrKey=(h,A)=>{const x=nk(h).replace(/[:*]/g,'');if(!x)return null;for(const k in A)if(A[k].includes(x))return k;for(const k in A)if(A[k].some(a=>a.length>=4&&x.startsWith(a+' ')))return k;return null};
function scan(wb,A){let best=null;wb.SheetNames.forEach(sn=>{const a=XLSX.utils.sheet_to_json(wb.Sheets[sn],{header:1,raw:true,defval:null});for(let i=0;i<Math.min(a.length,15);i++){const hm={},dups=[];(a[i]||[]).forEach((h,j)=>{const k=hdrKey(h,A);if(k){if(k in hm)dups.push(String(h));else hm[k]=j}});const n=Object.keys(hm).length;if(!best||n>best.n)best={sn,i,hm,dups,n,a}}});return best}
function readRows(wb,need,kind){const A=kind==='sm'||(!kind&&!need.includes('account'))?SMA:GLA,b=scan(wb,A),miss=need.filter(k=>!b||!(k in b.hm));if(miss.length)throw new Error('Missing column(s): '+miss.join(', '));
 return b.a.slice(b.i+1).map((r,j)=>{const o={_row:b.i+j+2};for(const k in b.hm)o[k]=r[b.hm[k]];return o}).filter(o=>Object.keys(o).some(k=>k!=='_row'&&o[k]!=null&&o[k]!==''))}
function subsets(pool,target,maxN,tol){tol=tol||0;const sols=[];(function go(i,left,pick){if(sols.length>=2)return;if(pick.length&&Math.abs(left)<=tol){sols.push(pick.slice());return}
 if(pick.length>=maxN)return;for(let j=i;j<pool.length;j++){if(pool[j].amt>left+tol)continue;pick.push(pool[j]);go(j+1,left-pool[j].amt,pick);pick.pop()}})(0,target,[]);return sols}
function readTB(wb){const roles={ar:new Set,uf:new Set,ap:new Set,bank:new Set,card:new Set},unk={};let n=0;
 wb.SheetNames.forEach(sn=>{let ls='';XLSX.utils.sheet_to_json(wb.Sheets[sn],{header:1,raw:true,defval:null}).forEach(r=>{if(r[0]!=null&&String(r[0]).trim())ls=String(r[0]).trim();if(!ls)return;const L=ls.toLowerCase();
  r.slice(1).forEach(v=>{if(typeof v!=='string'||!v.trim())return;n++;const x=nl(v);
   const k=/undeposited/.test(L)||/undeposited/.test(x)?'uf':/payable|creditor/.test(L)&&/account|trade|creditor/.test(L)?'ap':/receivable|debtor/.test(L)?'ar':/card/.test(L)?'card':/cash|bank/.test(L)?'bank':null;
   if(k)roles[k].add(x);else unk[ls]=1})})});
 const dflt={ar:'accounts receivable',uf:'undeposited funds',ap:'accounts payable'},miss=[];
 for(const k in dflt)if(!roles[k].size){roles[k].add(dflt[k]);miss.push(k.toUpperCase())}
 const lab={bank:'bank',card:'credit card',ar:'AR',uf:'Undeposited Funds',ap:'AP'};
 return{roles,n,sum:Object.keys(lab).map(k=>roles[k].size+' '+lab[k]).join(', '),note:miss.length?'No '+miss.join('/')+' leadsheet recognised: default account name used':''}}
const NOACC=s=>String(s==null?'':s).replace(/^\s*\d[\d.\-]*\s*[-:.]?\s*/,''),L4=s=>{const m=String(s).match(/(\d{4})\D*$/);return m?m[1]:''};
function tieAccounts(roles,glNames){const idx=glNames.map(n=>({n,a:normName(n),b:normName(NOACC(n)),l:normName(String(n).split(':').pop()),d:L4(n)}));const out={ar:new Set,uf:new Set,ap:new Set,bank:new Set,card:new Set},log=[],bad=[];let tot=0;
 for(const k in roles)roles[k].forEach(t=>{tot++;const a=normName(t),b=normName(NOACC(t)),l=normName(String(t).split(':').pop()),d=L4(t);
  const steps=[['exact',g=>g.a===a,0],['same name without the account number',g=>b&&(g.b===b||g.a===b||g.b===a),0],['sub-account name',g=>l&&(g.l===l||g.a===l||g.l===a),0],
   ['same last 4 digits',g=>d&&g.d===d&&(k==='bank'||k==='card'),1],['name contained in the other',g=>a.length>=6&&g.a.length>=6&&(g.a.includes(a)||a.includes(g.a)),1]];
  for(const [m,f,uniq] of steps){const c=idx.filter(f);if(c.length&&(!uniq||c.length===1)){c.forEach(g=>out[k].add(nl(g.n)));log.push({tb:t,role:k,gl:c.map(g=>g.n),method:m});return}}bad.push(t)});
 return{roles:out,log,bad,tot}}
function validate(wbs){const E=[],W=[],I=[];let gl=[],sm=[],tb=null,accts=new Set,glNames=[];
 try{const b=scan(wbs.gl,GLA);if(!b||b.a.every(r=>!r||r.every(v=>v==null)))E.push('General Ledger: the worksheet is empty.');else{
  const miss=['type','date','account','amount'].filter(k=>!(k in b.hm));
  if(miss.length)E.push('General Ledger: missing mandatory column(s): '+miss.join(', ')+'. Headers found: '+(b.a[b.i]||[]).filter(Boolean).join(', '));
  ['num','name','split'].filter(k=>!(k in b.hm)).forEach(k=>W.push('General Ledger: recommended column "'+k+'" not found, so matching will be weaker.'));
  if(b.dups.length)W.push('General Ledger: duplicate headers (the first one is used): '+b.dups.join(', '));
  if(!miss.length){gl=readRows(wbs.gl,['type','date','account','amount'],'gl');const bd=[],ba=[];let tx=0;
   gl.forEach(r=>{const t=r.type!=null&&String(r.type).trim()!=='';if(!t&&(r.date==null||r.date===''))return;if(dayN(r.date)==null)bd.push(r._row);if(typeof r.amount==='string'){if(pAmt(r.amount)==null)ba.push(r._row);else tx++}else if(r.amount==null||r.amount==='')ba.push(r._row)});
   if(bd.length)W.push('General Ledger: '+bd.length+' row(s) with an invalid date are excluded from tracing (e.g. rows '+bd.slice(0,5).join(', ')+').');
   if(ba.length)W.push('General Ledger: '+ba.length+' row(s) with a missing or unreadable amount are excluded (e.g. rows '+ba.slice(0,5).join(', ')+').');
   if(tx)W.push('General Ledger: '+tx+' amount(s) were stored as text and have been converted to numbers.');
   gl.forEach(r=>{if(r.account&&!accts.has(nl(r.account))){accts.add(nl(r.account));glNames.push(String(r.account).trim())}});I.push('General Ledger: '+gl.length+' rows read from sheet "'+b.sn+'".')}}}catch(e){E.push('General Ledger: '+e.message)}
 try{const b=scan(wbs.sm,SMA);if(!b||b.a.every(r=>!r||r.every(v=>v==null)))E.push('Samples: the worksheet is empty.');else{
  const miss=['num','name'].filter(k=>!(k in b.hm));if(miss.length)E.push('Samples: missing mandatory column(s): '+miss.join(', ')+'. Headers found: '+(b.a[b.i]||[]).filter(Boolean).join(', '));
  if(!('sample #' in b.hm))W.push('Samples: no "Sample #" column: each row is treated as its own sample.');
  ['acc','date','amount'].filter(k=>!(k in b.hm)).forEach(k=>W.push('Samples: column "'+k+'" not found (only needed for samples booked directly, without an invoice or bill).'));
  if(b.dups.length)W.push('Samples: duplicate headers (the first one is used): '+b.dups.join(', '));
  if(!miss.length){sm=readRows(wbs.sm,['num','name'],'sm');if(!('sample #' in b.hm))sm.forEach((r,i)=>{r['sample #']=i+1});
   const be=sm.filter(r=>r.num==null||String(r.num).trim()===''||r.name==null||String(r.name).trim()==='');if(be.length)W.push('Samples: '+be.length+' row(s) have an empty Num or Name and cannot be matched (rows '+be.slice(0,5).map(r=>r._row).join(', ')+').');
   const ids={};sm.forEach(r=>{const k=r['sample #'],d=normNum(r.num)+'|'+normName(r.name);(ids[k]=ids[k]||new Set).add(d)});const mix=Object.keys(ids).filter(k=>ids[k].size>1);if(mix.length)W.push('Samples: sample # '+mix.slice(0,5).join(', ')+' contains lines for different documents; only the first document is traced.');
   if(!sm.length)E.push('Samples: no sample rows found.');else I.push('Samples: '+sm.length+' line(s) read.')}}}catch(e){E.push('Samples: '+e.message)}
 try{tb=readTB(wbs.tb);if(!tb.n)E.push('Trial balance: no account names found. Put the leadsheet in column A and the GL account names in column B (and further columns).');else{
  if(!tb.roles.bank.size)E.push('Trial balance: no bank/cash accounts found. Put the bank account names next to the cash leadsheet.');
  if(tb.note)W.push('Trial balance: '+tb.note+'.');
  if(glNames.length){const T=tieAccounts(tb.roles,glNames);tb.roles=T.roles;tb.tie=T;const ok=T.tot-T.bad.length;
   I.push('Trial balance tied to the GL: '+ok+' of '+T.tot+' account name(s) matched ('+Object.keys(T.roles).map(k=>T.roles[k].size+' '+({bank:'bank',card:'credit card',ar:'AR',uf:'Undeposited Funds',ap:'AP'})[k]).join(', ')+').');
   const fz=T.log.filter(x=>x.method!=='exact');if(fz.length)I.push('Matched by a looser rule (please glance at these): '+fz.slice(0,6).map(x=>'"'+x.tb+'" → "'+x.gl.join(' / ')+'" ('+x.method+')').join('; ')+(fz.length>6?'; and '+(fz.length-6)+' more':'')+'.');
   if(T.bad.length)W.push('Trial balance: '+T.bad.length+' account name(s) could not be tied to any GL account and are ignored: '+T.bad.slice(0,8).join('; ')+(T.bad.length>8?'...':'')+'. Check their spelling against the GL.');
   if(!T.roles.bank.size)E.push('Trial balance: none of the bank/cash accounts could be tied to an account in the GL. Check that the account names in the trial balance (column B) match the GL.')}
  if(!glNames.length)I.push('Trial balance accounts read: '+tb.sum+'.')}}catch(e){E.push('Trial balance: '+e.message)}
 return{E,W,I,gl,sm,tb}}
const ROUTES=['','Invoice > AR > Undeposited Funds > Bank','Invoice > AR > Bank','Direct revenue > Undeposited Funds > Bank','Direct revenue > Bank','Bill > AP > Bill payment > Bank','Direct expense > Bank','Direct expense > Credit card','Bill > AP > other payment entry (check / card) > Bank'];
function trace(glRows,smpRows,cfg){
 const isR=k=>a=>cfg.roles[k].has(nl(a)),isAR=isR('ar'),isUF=isR('uf'),isAP=isR('ap'),isBank=isR('bank'),isCard=isR('card');
 const tolA=0;
 const eq=(a,b)=>Math.abs(Math.abs(a)-Math.abs(b))<=tolA,ex=(a,b)=>Math.abs(a)===Math.abs(b);
 const R=glRows.map(r=>({row:r._row,type:String(r.type==null?'':r.type).trim(),day:dayN(r.date),num:r.num==null?'':String(r.num).trim(),name:String(r.name==null?'':r.name).trim(),memo:r.memo||'',acct:String(r.account==null?'':r.account).trim(),split:String(r.split==null?'':r.split).trim(),amt:toC(r.amount)})).filter(r=>r.day!=null&&r.amt!=null);
 R.forEach(r=>{r.n_=normNum(r.num);r.m_=normName(r.name)});
 const AR=R.filter(r=>isAR(r.acct)),AP=R.filter(r=>isAP(r.acct)),UF=R.filter(r=>isUF(r.acct));
 const UFP=UF.filter(r=>r.type===cfg.pt),UFD=UF.filter(r=>r.type==='Deposit'&&r.amt<0).sort((a,b)=>a.day-b.day||a.row-b.row);
 const fl=(res,l,t,p)=>{res.lv.add(l);res.pen+=p||0;res.flags.push((l==='M'?'MULTIPLE: ':l==='R'?'REVIEW: ':'')+t)},cr=(res,t)=>{if(!res.crit.includes(t))res.crit.push(t)};
 const base=(id,lines,path)=>{const l=lines[0];return{id,num:String(l.num==null?'':l.num).trim(),nm:String(l.name==null?'':l.name).trim(),n_:normNum(l.num),m_:normName(l.name),lines,flags:[],lv:new Set,ok:false,path,crit:[],rows:new Set,pen:0,allocated:0,remaining:null,legs:[],inv:[]}};
 const depFor=up=>{const cands=[];
  UFD.forEach(d=>{const T=-d.amt;if(T<up.amt)return;if(T===up.amt){if(d.m_===up.m_)cands.push({dep:d,comp:[],sc:Math.abs(d.day-up.day),multi:false});return}
   const lim=Math.max(d.day,up.day)+3,pool=UFP.filter(r=>r!==up&&r.day<=lim).sort((a,b)=>Math.abs(a.day-d.day)-Math.abs(b.day-d.day)||a.row-b.row).slice(0,25);
   const sols=subsets(pool,T-up.amt,5,0);sols.forEach(s=>{const ds=s.map(x=>x.day).concat(up.day),sp=Math.max(...ds)-Math.min(...ds);cands.push({dep:d,comp:s,sc:sp+Math.abs(d.day-up.day)+(d.day<up.day?5:0),multi:sols.length>1})})});
  if(!cands.length)return null;cands.sort((a,b)=>a.sc-b.sc);const b=cands[0],alt=cands.filter(x=>x!==b&&x.sc<=b.sc+3);
  return{dep:b.dep,comp:b.comp,multi:b.multi||alt.length>0,approx:false,alt:alt.length}};
 const lagMsg=(g,comp)=>g<0?['R','The deposit is dated '+(-g)+' day(s) BEFORE the payment it contains: check the dates',10]:(g>21&&comp.length)?['R','The deposit was found only by an amount combination, '+g+' days after the payment was received: confirm that these payments belong to this deposit',20]:g>0?['I','The payment was deposited '+g+' day(s) after it was received',0]:null;
 const bankOfDep=dep=>R.filter(r=>r.type==='Deposit'&&nl(r.acct)===nl(dep.split)&&r.day===dep.day&&Math.abs(r.amt+dep.amt)<=tolA);
 // ---- allocation engine (integer cents; a payment amount can never be allocated twice) ----
 function allocate(docs,pays){docs.forEach(d=>{d.rem=d.tot;d.al=[]});pays.forEach(y=>{y.rem=y.amt});const allocs=[];
  const give=(y,d,a,basis,cands,set,amb)=>{a=Math.min(a,y.rem,d.rem);if(a<=0)return;y.rem-=a;d.rem-=a;const al={pay:y.p,doc:d,amt:a,basis,cands,set,amb,approx:false};d.al.push(al);allocs.push(al)};
  const op=y=>docs.filter(d=>d.rem>0&&d.day<=y.p.day);
  pays.forEach(y=>{if(y.rem<=0)return;const o=op(y),one=o.filter(d=>eq(d.rem,y.rem));
   if(one.length){const d=one[0],yr=y.rem,dr=d.rem;give(y,d,Math.min(dr,yr),'exact',one.length);d.al[d.al.length-1].approx=dr!==yr;if(y.rem>0&&y.rem<=tolA)y.rem=0;return}
   let set=null,amb=false;let s=0;for(let i=0;i<Math.min(o.length,6);i++){s+=o[i].rem;if(Math.abs(s-y.rem)<=tolA&&i>0){set=o.slice(0,i+1);break}}
   if(!set&&o.length>1){const sl=subsets(o.slice(0,12).map(d=>({d,amt:d.rem})),y.rem,5,tolA);if(sl.length){set=sl[0].map(x=>x.d);amb=sl.length>1}}
   if(set){const names=set.map(d=>d.num);set.forEach(d=>give(y,d,d.rem,'one payment settles several documents',1,names,amb));if(y.rem>0&&y.rem<=tolA)y.rem=0}});
  docs.forEach(d=>{if(d.rem<=0)return;const pool=pays.filter(y=>y.rem===y.amt&&y.p.day>=d.day).map(y=>({y,amt:y.rem}));if(pool.length<2)return;const sl=subsets(pool.slice(0,14),d.rem,4,tolA);
   if(sl.length&&sl[0].length>1){sl[0].forEach(x=>give(x.y,d,x.y.rem,'several payments add up to the document',1,null,sl.length>1));if(d.rem>0&&d.rem<=tolA)d.rem=0}});
  const unal=[];pays.forEach(y=>{if(y.rem<=0)return;const o=op(y),tot=o.reduce((t,d)=>t+d.rem,0);if(!o.length||y.rem>tot+tolA){unal.push(y);return}
   let left=y.rem;for(const d of o){if(left<=0)break;const a=Math.min(left,d.rem);give(y,d,a,'partial payment, allocated oldest-first (inferred)',o.length);left-=a}});
  return{docs,allocs,unal,pays}}
 const arC={},apC={};
 const arAlloc=m_=>arC[m_]||(arC[m_]=(()=>{const g={};AR.filter(r=>r.m_===m_&&r.type===cfg.it).forEach(r=>{const k=r.n_+'@'+r.day;(g[k]=g[k]||{n_:r.n_,num:r.num,row:r.row,day:r.day,tot:0,rows:[]});g[k].tot+=r.amt;g[k].rows.push(r.row)});
  const docs=Object.values(g).filter(d=>d.tot>0).sort((a,b)=>a.day-b.day||a.row-b.row),pays=AR.filter(r=>r.m_===m_&&r.type===cfg.pt&&r.amt<0).sort((a,b)=>a.day-b.day||a.row-b.row).map(p=>({p,amt:-p.amt}));return allocate(docs,pays)})());
 const bs=(()=>{const s=AP.filter(r=>r.type===cfg.bt).reduce((t,r)=>t+r.amt,0);return s>0?1:-1})();
 const apAlloc=(m_,alt)=>{const key=m_+(alt?'#':'');return apC[key]||(apC[key]=(()=>{const g={};AP.filter(r=>r.m_===m_&&(alt?r.type!==cfg.bpt:r.type===cfg.bt)&&r.amt*bs>0).forEach(r=>{const k=r.n_+'@'+r.day;(g[k]=g[k]||{n_:r.n_,num:r.num,row:r.row,day:r.day,tot:0,rows:[]});g[k].tot+=r.amt*bs;g[k].rows.push(r.row)});
  const docs=Object.values(g).sort((a,b)=>a.day-b.day||a.row-b.row),pays=AP.filter(r=>r.m_===m_&&r.amt*bs<0&&!(alt&&r.type!==cfg.bpt&&r.amt*bs>0)).sort((a,b)=>a.day-b.day||a.row-b.row).map(p=>({p,amt:-p.amt*bs}));return allocate(docs,pays)})())};
 const usedUF=new Set,legC={};
 const legAR=p=>{if(legC[p.row])return legC[p.row];const L={p,fl:[],ok:false,rows:[p.row],route:1};legC[p.row]=L;
  const ups=UFP.filter(r=>r.m_===p.m_&&r.day===p.day&&eq(r.amt,p.amt)&&!usedUF.has(r.row));
  if(!ups.length){const bks=R.filter(x=>x.type===cfg.pt&&x.m_===p.m_&&x.day===p.day&&eq(x.amt,p.amt)&&isBank(x.acct));
   if(bks.length){L.bank=bks[0];L.ok=true;L.route=2;L.rows.push(bks[0].row);if(bks.length>1)L.fl.push(['M','Several identical bank rows for this customer payment on '+fd(p.day),20]);return L}
   L.missing='Payment in Undeposited Funds or in a bank account';L.fl.push(['E','Payment of '+(Math.abs(p.amt)/100).toFixed(2)+' on '+fd(p.day)+' (GL row '+p.row+') not found in Undeposited Funds or directly in a bank account',0]);return L}
  const up=ups[0];usedUF.add(up.row);L.up=up;L.rows.push(up.row);if(ups.length>1)L.fl.push(['M',ups.length+' identical Undeposited Funds payments for this customer, day and amount',15]);
  if(!ex(up.amt,p.amt))L.fl.push(['R','Undeposited Funds amount differs from the AR payment (within tolerance)',30]);
  const f=depFor(up);if(!f){L.missing='Deposit from Undeposited Funds';L.fl.push(['E','No Undeposited Funds deposit equals this payment or a combination of payments that includes it (all deposit dates were searched)',0]);return L}
  L.dep=f.dep;L.comp=f.comp;L.rows.push(f.dep.row);{const lm=lagMsg(f.dep.day-up.day,f.comp);if(lm)L.fl.push(lm)}if(f.multi)L.fl.push(['M','More than one combination of payments fits the deposit total',25]);if(f.approx)L.fl.push(['R','Deposit total agrees to the payments only within the amount tolerance',30]);
  const bks=bankOfDep(f.dep);if(!bks.length){L.missing='Bank row of the deposit';L.fl.push(['E','Deposit found in Undeposited Funds but its bank row was not found',0]);return L}
  if(bks.length>1)L.fl.push(['M',bks.length+' identical bank deposit rows on '+fd(f.dep.day),20]);L.bank=bks[0];L.ok=true;L.rows.push(bks[0].row);return L};
 const legAP=p=>{if(legC[p.row])return legC[p.row];const L={p,fl:[],ok:false,rows:[p.row],route:p.type===cfg.bpt?5:8};legC[p.row]=L;
  let bk=R.filter(x=>x.type===p.type&&(isBank(x.acct)||isCard(x.acct))&&x.day===p.day&&Math.abs(x.amt+p.amt)<=tolA&&(!p.n_||x.n_===p.n_));if(!bk.length)bk=R.filter(x=>x.type===p.type&&(isBank(x.acct)||isCard(x.acct))&&x.day===p.day&&Math.abs(x.amt+p.amt)<=tolA);
  if(!bk.length){L.missing='Bank or card entry of the payment';L.fl.push([/credit|journal|memo/i.test(p.type)?'R':'E',/credit|journal|memo/i.test(p.type)?'Payment row is a '+p.type+' (non-cash): no bank transaction exists':'No bank/card entry found for the payment of '+(Math.abs(p.amt)/100).toFixed(2)+' on '+fd(p.day)+' (GL row '+p.row+')',0]);return L}
  if(bk.length>1)L.fl.push(['M',bk.length+' possible bank entries for this payment',20]);L.bank=bk[0];L.ok=true;L.card=isCard(bk[0].acct);L.rows.push(bk[0].row);return L};
 const docFlags=(res,d,party,legFn,kind)=>{
  res.doc=d;res.total=d.tot;d.rows.forEach(r=>res.rows.add(r));cr(res,'Document no. and name (normalised)');
  const al=d.al;res.allocs=al;res.allocated=al.reduce((t,a)=>t+a.amt,0);res.remaining=d.tot-res.allocated;
  if(!al.length){res.missing=kind==='ar'?'AR payment':'Bill payment';fl(res,'E','No '+(kind==='ar'?'AR payment':'bill payment')+' found that settles this '+(kind==='ar'?'invoice':'bill')+' (unpaid, or paid with an amount that cannot be allocated)',0);return false}
  cr(res,'Payment on or after the document date');cr(res,'Amount agrees (exact'+(tolA?', tolerance '+(tolA/100).toFixed(2):'')+')');
  const seen=new Set;al.forEach(a=>{const k=a.basis+a.pay.row;if(seen.has(k))return;seen.add(k);
   if(a.basis==='exact'){cr(res,'Single payment equals the open balance');if(a.cands>1)fl(res,'M',a.cands+' open documents of this '+(kind==='ar'?'customer':'vendor')+' had the same balance when the payment of '+fd(a.pay.day)+' (GL row '+a.pay.row+') arrived; the oldest was used',25);
    else{const alts=party.pays.filter(y=>y.p.row!==a.pay.row&&eq(y.amt,Math.abs(a.pay.amt))&&y.p.day>=d.day);if(alts.length)fl(res,'M',alts.length+' other payment(s) of the same amount exist after the document date (GL rows '+alts.slice(0,5).map(y=>y.p.row).join(', ')+'); the payment of '+fd(a.pay.day)+' (GL row '+a.pay.row+') was chosen as the oldest, which cannot be proven without a payment reference',25)}if(a.approx)fl(res,'R','Payment equals the document only within the amount tolerance',30)}
   else if(a.basis.startsWith('one payment')){cr(res,'One payment equals the sum of several open documents');fl(res,a.amb?'M':'I','Payment of '+fd(a.pay.day)+' (GL row '+a.pay.row+') settles documents '+a.set.join(', ')+(a.amb?'; more than one combination fits':''),a.amb?25:5)}
   else if(a.basis.startsWith('several')){cr(res,'Several payments add up exactly to the document');fl(res,a.amb?'M':'I','Document is settled by several payments that add up exactly'+(a.amb?'; more than one combination fits':''),a.amb?25:8)}
   else{cr(res,'FIFO allocation (inferred)');fl(res,'R','Payment of '+fd(a.pay.day)+' (GL row '+a.pay.row+') was allocated oldest-first without a payment reference: allocation is inferred',35)}});
  const last=Math.max(...al.map(a=>a.pay.day)),un=party.unal.filter(y=>y.p.day>=d.day&&y.p.day<=last);if(un.length)fl(res,'R',un.length+' payment(s) of this '+(kind==='ar'?'customer':'vendor')+' ('+un.map(y=>y.p.row).join(', ')+') exceed the open balance and were not allocated (may include prior-period documents)',15);
  const pays=[...new Map(al.map(a=>[a.pay.row,a.pay])).values()].sort((a,b)=>a.day-b.day||a.row-b.row);
  res.legs=pays.map(p=>{const L=legFn(p);const mine=al.filter(a=>a.pay.row===p.row),tot=party.allocs.filter(a=>a.pay.row===p.row).reduce((t,a)=>t+a.amt,0);return Object.assign({},L,{alloc:mine.reduce((t,a)=>t+a.amt,0),payAlloc:tot,basis:mine[0].basis})});
  res.legs.forEach(L=>{L.rows.forEach(r=>res.rows.add(r));L.fl.forEach(f=>fl(res,f[0],f[1],f[2]))});
  return true};
 const revS=(id,lines,res)=>{const party=arAlloc(res.m_),docs=party.docs.filter(d=>d.n_===res.n_);
  res.inv=R.filter(r=>r.type===cfg.it&&r.n_===res.n_&&r.m_===res.m_);
  if(!docs.length){res.nf=1;fl(res,'E','Document not found in GL (check Num / Name / type)');const alt=R.find(r=>r.type===cfg.it&&r.n_===res.n_&&isAR(r.acct));if(alt)fl(res,'E','A document with this number exists under a different name: "'+alt.name+'"');return res}
  let d=docs[0];if(docs.length>1)fl(res,'M','Duplicate document number: '+docs.length+' documents share '+res.num+' for this customer (GL rows '+docs.map(x=>x.row).join(', ')+'); the first was used',25);
  res.inv=res.inv.filter(r=>r.day===d.day);res.total=d.tot;
  if(!docFlags(res,d,party,legAR,'ar'))return res;
  const L=res.legs[0];res.arp=L.p;if(L.up)res.up=L.up;if(L.dep){res.dep=L.dep;res.comp=L.comp}if(L.bank){res.bank=L.bank;res.ok=true}res.path=L.up?'rev':'revbank';res.route=L.route;return res};
 const apS=(id,lines,res,alt)=>{const party=apAlloc(res.m_,alt),docs=party.docs.filter(d=>d.n_===res.n_);res.path=alt?'ap2':'ap';
  res.inv=R.filter(r=>(alt?r.type!==cfg.bpt:r.type===cfg.bt)&&r.n_===res.n_&&r.m_===res.m_);
  if(!docs.length){res.nf=1;fl(res,'E','Bill not found in GL (check Num / Name / bill type / AP account)');return res}
  let d=docs[0];if(docs.length>1)fl(res,'M','Duplicate document number: '+docs.length+' bills share '+res.num+' for this vendor (GL rows '+docs.map(x=>x.row).join(', ')+'); the first was used',25);
  res.inv=res.inv.filter(r=>r.day===d.day);res.total=d.tot*bs;
  if(!docFlags(res,d,party,legAP,'ap'))return res;
  const L=res.legs[0];res.arp=L.p;if(L.bank){res.bank=L.bank;res.ok=true;res.card=L.card}res.route=L.route;if(L.route===8)res.path='ap2';return res};
 const dirS=(id,lines,res)=>{const l=lines[0];
  if(!l.acc||l.amount==null||l.amount===''){res.nf=1;fl(res,'E','This sample is not an invoice or bill in the GL, so the Acc and Amount columns are needed in the samples file to trace it as a direct entry');return res}
  const sa=toC(l.amount)||0;let cand=R.filter(r=>r.n_===res.n_&&r.m_===res.m_&&nk(r.acct)===nk(l.acc)&&eq(r.amt,sa));const dd=dayN(l.date);if(dd!=null&&cand.length>1){const c2=cand.filter(r=>r.day===dd);if(c2.length)cand=c2}
  if(!cand.length){res.nf=1;fl(res,'E','Sample row not found in GL (check Num, Name, Acc, Amount)');return res}
  if(cand.length>1)fl(res,'M','The sample matches '+cand.length+' GL rows (GL rows '+cand.map(r=>r.row).join(', ')+'); the first was used',25);
  const s=cand[0];cr(res,'Number, name, account and amount of the sample row');res.rows.add(s.row);
  const dup=new Set(R.filter(r=>r.type===s.type&&r.n_===s.n_&&s.n_!==''&&r.m_===s.m_&&r.acct===s.acct).map(r=>r.day));if(dup.size>1&&dd==null)fl(res,'M','Transaction number '+s.num+' is used on '+dup.size+' different dates',20);
  res.inv=R.filter(r=>r.type===s.type&&r.day===s.day&&r.m_===s.m_&&r.n_===s.n_);res.total=s.amt;res.srow=s;cr(res,'Offsetting rows of the same transaction (type, date, name, number)');
  const bal=res.inv.reduce((t,r)=>t+r.amt,0);if(bal!==0)fl(res,'R','Rows of this transaction (same type, date, name and number) do not sum to zero: difference '+(bal/100).toFixed(2)+'; several transactions may share these references',40);
  const o0=res.inv.filter(r=>r!==s&&r.acct!==s.acct),o1=o0.filter(r=>isBank(r.acct)||isCard(r.acct)||isUF(r.acct)||isAR(r.acct)||isAP(r.acct)),o=o1.length?o1:o0;
  const ex1=o.filter(r=>Math.abs(r.amt+s.amt)<=tolA&&(!l.split||nk(r.acct)===nk(l.split))),ex2=ex1.length?ex1:o.filter(r=>Math.abs(r.amt+s.amt)<=tolA);
  let b;if(ex2.length){b=ex2[0];if(ex2.length>1&&new Set(ex2.map(r=>r.acct)).size>1)fl(res,'M','Several possible offsetting entries ('+ex2.map(r=>r.acct+' row '+r.row).join('; ')+'); the first was used',25)}
  else if(o1.length===1){b=o1[0];fl(res,'I','The offsetting bank/card row ('+(b.amt/100).toFixed(2)+') differs from the sample line because the transaction has several lines',5)}
  else if(o1.length>1){b=o1[0];fl(res,'M',o1.length+' possible offsetting entries and none equals the sample amount; the first was used',30)}
  else if(o.length){b=o[0];fl(res,'R','No bank, card, AR or AP row found among the offsetting entries; the first offsetting row was used',40)}
  if(!b){res.missing='Offsetting entry';fl(res,'E','Offsetting bank/card row not found');return res}
  res.bank=b;res.rows.add(b.row);
  if(isAR(b.acct)||isAP(b.acct)){if(isAP(b.acct)){res.delegate='ap';return res}res.missing='Payment of the invoice';fl(res,'E','Offsetting row is '+b.acct+' (not paid directly): use the invoice route');return res}
  if(isUF(b.acct)){const f=depFor(b);if(!f){res.missing='Deposit from Undeposited Funds';fl(res,'E','Booked to Undeposited Funds but no deposit matches');return res}res.up=b;res.comp=f.comp;res.dep=f.dep;res.rows.add(f.dep.row);{const lm=lagMsg(f.dep.day-b.day,f.comp);if(lm)fl(res,lm[0],lm[1],lm[2])}cr(res,'Deposit total equals the payments in Undeposited Funds');if(f.multi)fl(res,'M','More than one combination of payments fits the deposit total',25);if(f.approx)fl(res,'R','Deposit total agrees only within the amount tolerance',30);
   const bks=bankOfDep(f.dep);if(!bks.length){res.missing='Bank row of the deposit';fl(res,'E','Deposit found but bank row not found');return res}if(bks.length>1)fl(res,'M',bks.length+' identical bank deposit rows',20);res.bank=bks[0];res.rows.add(bks[0].row);res.path='revuf';res.route=3;res.ok=true;res.allocated=Math.abs(s.amt);res.remaining=0;return res}
  res.card=s.type==='Credit Card Charge'||isCard(b.acct);res.route=cfg.mt==='rev'?4:(res.card?7:6);res.ok=true;res.allocated=Math.abs(s.amt);res.remaining=0;return res};
 const finish=res=>{res.inv=res.inv||[];if(res.remaining==null)res.remaining=Math.abs(res.total||0);
  const legsOk=!res.legs.length||res.legs.every(l=>l.ok);let s;
  if(res.nf||(!res.ok&&res.allocated===0))s='Unmatched';else if(!res.ok||res.remaining>0||!legsOk)s='Partially Matched';else if(res.lv.has('M'))s='Multiple Possible Matches';else if(res.lv.has('R'))s='Needs Review';else s='Matched';
  res.status=s;const untr=res.legs.filter(l=>!l.ok).reduce((t,l)=>t+l.alloc,0);
  res.unm=s==='Matched'||s==='Needs Review'||s==='Multiple Possible Matches'?0:(res.remaining>0?res.remaining:(untr||Math.abs(res.total||0)));
  const sc=s==='Unmatched'?0:Math.max(0,100-res.pen-(s==='Partially Matched'?20:0));res.score=sc;res.conf=s==='Unmatched'?'None':sc>=90?'High':sc>=65?'Medium':'Low';
  if(!res.route)res.route=res.path==='rev'?1:res.path==='revbank'?2:res.path==='revuf'?3:res.path==='ap'?5:res.path==='ap2'?8:cfg.mt==='rev'?4:(res.card?7:6);
  if(res.remaining>0&&!res.missing&&res.allocated>0)res.missing='Payment for the remaining balance';
  if(res.nf)res.route=0;
  res.explain=res.flags.length?res.flags.join('; '):(s==='Matched'?'All steps traced with exact amounts':'');res.rowsTxt=[...res.rows].sort((a,b)=>a-b).join(', ');return res};
 const groups={};smpRows.forEach((s,i)=>{const k=s['sample #']==null||s['sample #']===''?'r'+(s._row||i+1):s['sample #'];(groups[k]=groups[k]||[]).push(s)});
 return Object.entries(groups).map(([id,lines])=>{const mk=p=>base(id,lines,p),m_=normName(lines[0].name),n_=normNum(lines[0].num);let r=null;
  if(cfg.mt==='exp'){if(apAlloc(m_,false).docs.some(d=>d.n_===n_))r=apS(id,lines,mk('ap'),false);else if(apAlloc(m_,true).docs.some(d=>d.n_===n_))r=apS(id,lines,mk('ap2'),true);
   if(!r||!r.ok){const d=dirS(id,lines,mk('dir'));if(d.delegate==='ap'){const r2=apS(id,lines,mk('ap2'),true);if(r2.ok||!r)r=r2}else if(d.ok||!r)r=d}}
  else{if(arAlloc(m_).docs.some(d=>d.n_===n_))r=revS(id,lines,mk('rev'));if(!r||!r.ok){const d=dirS(id,lines,mk('dir'));if(d.ok||!r)r=d}}
  return finish(r)})}
