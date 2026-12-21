// Spends list periods and grouping.
const SB=require('../logic.js');let fail=0;
const eq=(a,b,m)=>{const A=JSON.stringify(a),B=JSON.stringify(b);if(A!==B){fail++;console.log('FAIL',m,'\n  got',A,'\n  want',B)}};
eq(SB.periodRange('','2026-12-20'),null,'any time');
eq(SB.periodRange('2026-02','2026-12-20'),['2026-02-01','2026-02-31'],'a month');
eq(SB.periodRange('y2025','2026-12-20'),['2025-01-01','2025-12-31'],'a year');
eq(SB.periodRange('m3','2026-12-20'),['2026-10-01','2026-12-20'],'three months');
eq(SB.periodRange('m3','2026-01-05'),['2025-11-01','2026-01-05'],'three months over new year');
eq(SB.periodRange('d30','2026-03-01'),['2026-01-31','2026-03-01'],'thirty days');
eq(SB.inPeriod('2026-11-30','m3','2026-12-20'),true,'in period');
eq(SB.inPeriod('2026-09-30','m3','2026-12-20'),false,'out of period');
const t=(date,amt,merchant,cat,dir)=>({date,amt,dir:dir||'out',desc:merchant.toUpperCase(),merchant,mkey:merchant.toLowerCase(),cat});
const L=[t('2026-12-01',300,'Swiggy','Food & dining'),t('2026-12-05',200.5,'Swiggy','Food & dining'),t('2026-12-09',50,'Swiggy','Food & dining','in'),
  t('2026-12-03',2000,'Amazon','Shopping'),t('2026-11-20',90,'Tea',''),t('2026-12-10',90,'Zomato','Food & dining')];
eq(SB.groupTxns(L,'payee','big').map(g=>[g.name,g.n,g.out,g.inn,g.last]),[['Amazon',1,2000,0,'2026-12-03'],['Swiggy',3,500.5,50,'2026-12-09'],['Tea',1,90,0,'2026-11-20'],['Zomato',1,90,0,'2026-12-10']],'by payee, biggest');
eq(SB.groupTxns(L,'payee','often')[0].name,'Swiggy','most often');
eq(SB.groupTxns(L,'payee','new')[0].name,'Zomato','newest');
eq(SB.groupTxns(L,'cat','az').map(g=>[g.name,g.key,g.n]),[['Food & dining','Food & dining',4],['Shopping','Shopping',1],['Uncategorised','',1]],'by category, a to z');
if(fail){console.log(fail+' failed');process.exit(1)}console.log('view tests passed');
