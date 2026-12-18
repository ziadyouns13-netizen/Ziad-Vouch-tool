const fs=require('fs'),{JSDOM,ResourceLoader}=require('jsdom'),XLSX=require('xlsx');
const LIBS=['node_modules/xlsx/dist/xlsx.full.min.js','node_modules/exceljs/dist/exceljs.min.js'];
const html=fs.readFileSync('tool.html','utf8').replace(/<script src="[^"]*"><\/script>\n?/g,'');
(async()=>{
 const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'http://localhost/'});const w=dom.window,d=w.document;LIBS.forEach(f=>w.eval(fs.readFileSync(f,'utf8')));
 const errs=[];w.addEventListener('error',e=>errs.push(e.message));
 await new Promise(r=>setTimeout(r,500));
 console.log('removed inputs present?',['ta','ts','wd'].map(i=>!!d.getElementById(i)).join(','),'| settings row labels:',[...d.querySelectorAll('.glass .row')[0].querySelectorAll('label')].map(l=>l.textContent).join(' / '));console.log('libs loaded:',typeof w.XLSX,typeof w.pdfjsLib,typeof w.ExcelJS,'| page errors so far:',errs);
 const file=(p,n)=>new w.File([fs.readFileSync(p)],n);
 const setFile=(id,f)=>{const i=d.getElementById(id);Object.defineProperty(i,'files',{value:[f],configurable:true});i.dispatchEvent(new w.Event('change'))};
 const wait=async(fn,ms=20000)=>{const t=Date.now();while(Date.now()-t<ms){if(fn())return true;await new Promise(r=>setTimeout(r,100))}return false};
 // 1) X buttons visibility
 const xs=[...d.querySelectorAll('.xb[data-for]')];console.log('x buttons on inputs:',xs.length,'| visible before upload:',xs.filter(b=>b.style.visibility==='visible').length);
 setFile('gf',file('/mnt/user-data/uploads/GL_2025.xlsx','GL_2025.xlsx'));setFile('sf',file('/mnt/user-data/uploads/New_samples.xlsx','New_samples.xlsx'));
 console.log('after 2 uploads, visible x:',xs.filter(b=>b.style.visibility==='visible').length);
 setFile('tf',file('/mnt/user-data/outputs/Trial_Balance_filled.xlsx','tb.xlsx'));
 console.log('validation appeared:',await wait(()=>/Validation report/.test(d.getElementById('vrep').textContent)));
 console.log('REPORT:',d.getElementById('vrep').textContent.replace(/\s+/g,' ').slice(0,420));
 console.log('account mapping panel present?',!!d.getElementById('mapbox'),'| mapping text present?',/Account mapping/.test(d.body.textContent));
 // 2) run
 d.getElementById('run').click();console.log('table appeared:',await wait(()=>d.querySelector('#out table')));
 console.log('MSG:',d.getElementById('msg').textContent);
 console.log('badges:',[...d.querySelectorAll('.sumrow .badge')].map(b=>b.textContent).join(' | '));
 console.log('routes used:',[...d.querySelectorAll('.rt.on b')].map(b=>b.textContent).join(' | '));
 const rows=[...d.querySelectorAll('#out table tr')].slice(1).map(tr=>[...tr.children].slice(0,6).map(td=>td.textContent.replace(/\s+/g,' ').slice(0,38)).join(' | '));console.log(rows.join('\n'));
 // 3) workbook content
 const bytes=w.eval('bytes');const wb=XLSX.read(bytes,{type:'array'});console.log('sheets:',wb.SheetNames.join(', '));
 const sm=XLSX.utils.sheet_to_json(wb.Sheets['Summary'],{header:1});console.log('SUMMARY header:',sm[0].join(' | '));console.log('SUMMARY row 6:',sm[6].map(x=>String(x).slice(0,40)).join(' | '));
 const s6=XLSX.utils.sheet_to_json(wb.Sheets['Sample 6'],{header:1}).filter(r=>r.length);console.log('--- Sample 6 sheet');s6.forEach(r=>console.log(r.map(x=>String(x).slice(0,60)).join(' | ')));
 // 4) remove X works
 xs[0].click();console.log('after clicking x on GL: input has file?',d.getElementById('gf').files?d.getElementById('gf').files.length:'(cleared)','| report cleared:',d.getElementById('vrep').textContent==='','| table cleared:',!d.querySelector('#out table'));
 // 5) pdf chips
 const pf=d.getElementById('pf');Object.defineProperty(pf,'files',{value:[file('/mnt/user-data/uploads/20260529-statements-0965-.pdf','a.pdf'),file('/mnt/user-data/uploads/General_Jan-Sep_2025_-_Nov_12_2025_-_1-24_PM.pdf','b.pdf')],configurable:true});pf.dispatchEvent(new w.Event('change'));
 console.log('pdf chips:',d.querySelectorAll('#pfl .chip').length);d.querySelector('#pfl .chip .xb').click();console.log('after removing first chip:',[...d.querySelectorAll('#pfl .chip')].map(c=>c.textContent.trim()));
 console.log('page errors:',errs);process.exit(0)})().catch(e=>{console.log('ERR',e.stack);process.exit(1)});
