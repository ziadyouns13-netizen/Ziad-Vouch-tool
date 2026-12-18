const fs=require('fs'),XLSX=require('xlsx');
eval(fs.readFileSync('core2.js','utf8').replace('/*CORE*/','')+';global.validate=validate;global.trace=trace;global.readRows=readRows');
const wbOf=(aoa,name)=>{const w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet(aoa),name||'S');return w};
const show=(label,V)=>{console.log('\n##',label);V.E.forEach(x=>console.log('  ERROR:',x));V.W.forEach(x=>console.log('  WARN :',x));if(!V.E.length)console.log('  -> ready; GL rows',V.gl.length,'samples',V.sm.length)};
const tb=wbOf([['Leadsheet','Account'],['Cash and cash equivalents','Bank A'],['Accounts receivable','Accounts Receivable'],['Undeposited funds','Undeposited Funds'],['Accounts payable','Accounts Payable'],['Credit card','Visa 1']]);
const smOK=wbOf([['Sample No.','Number','Customer'],[1,'I100','Cust One']]);
// 1) Alternative header names, text amounts, invalid dates, duplicate header
const gl1=wbOf([['Transaction Type','Txn Date','Number','Customer','GL Account','Offset Account','Transaction Amount','Description','Amount'],
 ['Invoice',new Date(Date.UTC(2025,0,5)),'I100','Cust One','Accounts Receivable','Sales','1,000.00','x',5],
 ['Invoice',new Date(Date.UTC(2025,0,5)),'I100','Cust One','Sales','Accounts Receivable','(1,000.00)','x',5],
 ['Payment','not a date','','Cust One','Bank A','AR','abc','',0],
 ['','','','','Total Sales','','1000','','']]);
let V=validate({gl:gl1,sm:smOK,tb});show('Alternative headers + text amounts + bad date + unreadable amount + duplicate "Amount" header',V);
console.log('  parsed first row amount (cents):',V.gl[0].amount,'| header map worked for samples:',V.sm[0].num,V.sm[0].name,V.sm[0]['sample #']);
// 2) Missing mandatory columns
V=validate({gl:wbOf([['Type','Date','Num','Name'],['Invoice',new Date(),'1','x']]),sm:wbOf([['Sample #','Account'],[1,'Sales']]),tb});show('GL without Account/Amount, samples without Num/Name',V);
// 3) Empty worksheets
V=validate({gl:wbOf([[]]),sm:wbOf([[]]),tb:wbOf([[]])});show('Empty worksheets',V);
// 4) TB without bank + accounts not in GL
const glOK=wbOf([['Type','Date','Num','Name','Account','Split','Amount'],['Invoice',new Date(Date.UTC(2025,0,5)),'I100','Cust One','Accounts Receivable','Sales',1000]]);
V=validate({gl:glOK,sm:smOK,tb:wbOf([['Accounts receivable','Accounts Receivable'],['Cash','Bank Not In GL']])});show('TB account not in GL',V);
V=validate({gl:glOK,sm:smOK,tb:wbOf([['Revenue','Sales']])});show('TB with no bank/cash leadsheet',V);
// 5) Samples with no Sample # column and mixed docs
V=validate({gl:glOK,sm:wbOf([['Num','Name'],['I100','Cust One'],['','Cust One']]),tb});show('Samples without Sample # and an empty Num',V);
