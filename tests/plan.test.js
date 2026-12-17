// Budgets, recurring payments, insights and encrypted backups.
const SB=require('../logic.js');let fail=0;
const eq=(a,b,m)=>{const A=JSON.stringify(a),B=JSON.stringify(b);if(A!==B){fail++;console.log('FAIL',m,'\n  got',A,'\n  want',B)}};
const tx=(date,amt,merchant,cat,o)=>Object.assign({date,amt,dir:'out',desc:merchant.toUpperCase(),merchant,mkey:merchant.toLowerCase(),cat},o||{});

// budgets
const T={spent:9000,cats:[{cat:'Food & dining',amt:4500},{cat:'Shopping',amt:3000},{cat:'Fuel',amt:1500}]};
const bs=SB.budgetStatus(T,{'*':20000,'Food & dining':4000,'Shopping':3500,'Fuel':5000,'Travel':2000},'2026-11','2026-11-30');
eq(bs.map(b=>[b.cat,b.state,b.pct]),[['*','ok',45],['Food & dining','over',113],['Shopping','near',86],['Fuel','ok',30],['Travel','ok',0]],'budget states');
// on day 10, ₹1,500 of ₹4,000 is on pace for ₹4,500: near
eq(SB.budgetStatus({spent:1500,cats:[{cat:'Fuel',amt:1500}]},{Fuel:4000},'2026-11','2026-11-10')[0].state,'near','budget pace');
eq(SB.budgetStatus({spent:500,cats:[{cat:'Fuel',amt:500}]},{Fuel:4000,Rent:0},'2026-11','2026-11-03').map(b=>b.state),['ok'],'early month, zero budget ignored');
const hist=[tx('2026-08-05',4200,'Swiggy','Food & dining'),tx('2026-09-05',5100,'Swiggy','Food & dining'),tx('2026-10-05',4800,'Swiggy','Food & dining'),tx('2026-10-06',200,'Tea','Food & dining'),tx('2026-09-09',250,'Bus','Transport')];
eq(SB.suggestBudgets(hist,'2026-11'),{'Food & dining':5000},'suggested budgets');

// rent paid in full is not a warning; a budget only goes red once it is passed
eq(SB.budgetStatus({spent:22000,cats:[{cat:'Rent',amt:22000}]},{Rent:22000},'2026-12','2026-12-16')[0].state,'ok','fixed payment paid in full');
eq(SB.budgetStatus({spent:4000,cats:[{cat:'Fuel',amt:4000}]},{Fuel:4000},'2026-12','2026-12-31')[0].state,'near','used exactly is near, not over');
eq(SB.budgetNotes(SB.budgetStatus({spent:9000,cats:[{cat:'Groceries',amt:5858},{cat:'Transport',amt:1300},{cat:'Fuel',amt:900}]},{Groceries:4000,Transport:1500,Fuel:1000},'2026-12','2026-12-16')).map(n=>n.text),
 ['Groceries is ₹1,858 over budget','Fuel has used 90% of its budget','Transport has used 87% of its budget'],'budget notes');
// a category seen in earlier months is not "new", even if none was spent by this day before
{const X=[tx('2026-09-20',800,'Uber','Transport'),tx('2026-08-03',3000,'Shop','Shopping'),tx('2026-09-03',3000,'Shop','Shopping'),tx('2026-10-03',3000,'Shop','Shopping'),tx('2026-11-03',3000,'Shop','Shopping'),tx('2026-11-05',1300,'Uber','Transport')];
 eq(SB.insights(X,'2026-11','2026-11-10')[0].text,'Transport is ₹1,300 so far, more than usual by now','not new if seen before');}

// recurring
const L=[];
['2026-07-03','2026-08-03','2026-09-02','2026-10-03','2026-11-03'].forEach(d=>L.push(tx(d,649,'Netflix','Entertainment')));
['2026-09-01','2026-10-01','2026-11-01'].forEach(d=>L.push(tx(d,25000,'Ramesh Kumar','Rent')));
['2026-08-10','2026-09-10','2026-10-10','2026-11-10'].forEach(d=>L.push(tx(d,5000,'Groww','Investments',{desc:'ACH DR GROWW SIP'})));
L.push(tx('2026-11-04',199,'Amazon','Shopping'),tx('2026-10-04',199,'Amazon','Shopping'),tx('2026-09-04',199,'Amazon','Shopping'),tx('2026-10-20',2399,'Amazon','Shopping'),tx('2026-09-11',870,'Amazon','Shopping'));
['2026-10-02','2026-10-09','2026-10-21','2026-11-05','2026-11-06'].forEach((d,i)=>L.push(tx(d,200+i*90,'Swiggy','Food & dining')));
['2026-06-15','2026-07-15','2026-08-15'].forEach(d=>L.push(tx(d,299,'Spotify','Entertainment')));
L.push(tx('2026-11-05',5000,'Self','Transfers'),tx('2026-10-05',5000,'Self','Transfers'),tx('2026-09-05',5000,'Self','Transfers'));
const R=SB.detectRecurring(L,'2026-11-20');
eq(R.map(r=>[r.name,r.kind,r.period,r.amt,r.next,r.active]),[
 ['Ramesh Kumar','Rent','monthly',25000,'2026-12-01',true],
 ['Netflix','Subscription','monthly',649,'2026-12-03',true],
 ['Amazon','Recurring','monthly',199,'2026-12-04',true],
 ['Groww','SIP','monthly',5000,'2026-12-10',true],
 ['Spotify','Subscription','monthly',299,'2026-09-15',false]],'recurring');
// two steady payments are enough for a bill-like payee, not for a small unknown one
eq(SB.detectRecurring([tx('2026-10-07',3450,'Hdfc Emi','EMI & loans'),tx('2026-11-07',3450,'Hdfc Emi','EMI & loans'),tx('2026-10-08',120,'Chai Point',''),tx('2026-11-08',120,'Chai Point','')],'2026-11-20').map(r=>r.kind),['EMI'],'two-payment rule');
eq(SB.detectRecurring([tx('2026-01-31',100,'X',''),tx('2026-02-28',100,'X',''),tx('2026-03-31',100,'X','')],'2026-04-01').map(r=>r.next),['2026-04-30'],'month end');

// insights
const I=[];
for(const m of ['08','09','10']){I.push(tx('2026-'+m+'-04',3000,'Swiggy','Food & dining'),tx('2026-'+m+'-12',2000,'Dmart','Groceries'),tx('2026-'+m+'-20',1000,'Uber','Transport'))}
I.push(tx('2026-11-03',4200,'Swiggy','Food & dining'),tx('2026-11-11',2000,'Dmart','Groceries'),tx('2026-11-21',1000,'Uber','Transport'),tx('2026-11-25',9000,'Croma','Shopping'));
eq(SB.insights(I,'2026-11','2026-11-30').map(x=>x.text),['Shopping is new this month: ₹9,000','Food & dining is up 40% on your usual','Spending is up 170% on a usual month'],'insights');
// mid-month: compared with the same days of earlier months
eq(SB.insights(I,'2026-11','2026-11-05').map(x=>x.text),['Food & dining is up 40% on your usual so far','Spending is up 40% on a usual month at this point','Biggest spend: ₹4,200 at Swiggy'],'insights mid-month');
eq(SB.insights([],'2026-11','2026-11-05'),[],'no insights without data');

// merging two phones
const A={changedAt:200,accounts:[{id:'a1',name:'HDFC'}],txns:[{id:'t1',acc:'a1',cat:'Food & dining'},{id:'t2',acc:'a1',cat:''}],rules:[{id:'r1',match:'swiggy',cat:'Food & dining'}],imports:[],own:{names:['asha'],accts:[]},budgets:{Fuel:3000},hiddenRec:[],gone:['t9']};
const Bp={changedAt:100,accounts:[{id:'a1',name:'Old name'},{id:'a2',name:'Card'}],txns:[{id:'t1',acc:'a1',cat:'Shopping'},{id:'t3',acc:'a2'},{id:'t9',acc:'a1'}],rules:[{id:'r2',match:'swiggy',cat:'Shopping'},{id:'r3',match:'uber',cat:'Transport'}],imports:[],own:{names:[],accts:['1234']},budgets:{Fuel:1000,Rent:2},hiddenRec:['x|1'],gone:['t2']};
const M=SB.mergeData(A,Bp);
eq([M.accounts.map(x=>x.name),M.txns.map(t=>t.id+':'+(t.cat||'')),M.rules.map(r=>r.id),M.own,M.budgets,M.hiddenRec,M.gone.sort(),M.changedAt],
 [['HDFC','Card'],['t1:Food & dining','t3:'],['r1','r3'],{names:['asha'],accts:['1234']},{Fuel:3000},['x|1'],['t2','t9'],200],'merge');
eq(SB.mergeData(Bp,A).txns.map(t=>t.id).sort(),['t1','t3'],'merge either way');

// encrypted backup round trip
(async()=>{
  const data={app:'spendbook',txns:[{id:'a',amt:12.5}],note:'₹ ok'};
  const f=await SB.encryptBackup(data,'correct horse',1000);
  eq([f.app,f.enc,typeof f.data,JSON.stringify(f).includes('12.5')],['spendbook','aes-256-gcm','string',false],'encrypted file');
  eq(await SB.decryptBackup(JSON.parse(JSON.stringify(f)),'correct horse'),data,'decrypt');
  let err='';try{await SB.decryptBackup(f,'wrong')}catch(e){err=e.message}
  eq(err,'wrong passphrase','wrong passphrase');
  console.log(fail?fail+' failed':'all plan tests pass');
  process.exitCode=fail?1:0;
})();
