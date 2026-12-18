const fs=require('fs'),XLSX=require('xlsx');
eval(fs.readFileSync('core2.js','utf8').replace('/*CORE*/','')+';global.validate=validate');
const wbOf=aoa=>{const w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet(aoa),'S');return w};
const D=new Date(Date.UTC(2025,0,5));
const glNames=['Pittsfield Coop Retail -1549','Operating Checking','Chase Visa 4321','Accounts Receivable (A/R)','Undeposited Funds','Accounts Payable','Savings 7788','Petty Cash','Sales'];
const gl=wbOf([['Type','Date','Num','Name','Account','Split','Amount'],...glNames.map((a,i)=>['Invoice',D,'N'+i,'X',a,'',10])]);
const sm=wbOf([['Sample #','Num','Name'],[1,'N0','X']]);
const tb=wbOf([['Leadsheet','Account'],
 ['Cash and cash equivalents','Pittsfield Coop Retail - 1549'],['','1000 Operating Checking'],['','Banking:Savings 7788'],['','Cash Petty'],['','Mystery Bank'],
 ['Credit Card','Visa x4321'],
 ['Accounts receivable','Accounts Receivable'],['Undeposited funds','Undeposited Funds'],['Accounts payable','Accounts Payable']]);
const V=validate({gl,sm,tb});console.log('ERRORS',V.E);console.log('WARNINGS',V.W);console.log('INFO',V.I);
console.log('bank',[...V.tb.roles.bank],'\ncard',[...V.tb.roles.card],'\nar',[...V.tb.roles.ar],'\nuf',[...V.tb.roles.uf],'\nap',[...V.tb.roles.ap]);
// no bank can be tied => error
const V2=validate({gl,sm,tb:wbOf([['Cash','Totally Different Bank'],['Accounts receivable','Accounts Receivable']])});console.log('\nNo bank tied -> ERRORS:',V2.E);
