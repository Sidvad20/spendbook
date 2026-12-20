const SB=require('../logic.js');let fail=0;
const eq=(a,b,m)=>{const A=JSON.stringify(a),B=JSON.stringify(b);if(A!==B){fail++;console.log('FAIL',m,'\n  got',A,'\n  want',B)}};
eq(['05/01/2026','5-1-26','05 Jan 2026','05-JAN-26','5Jan2026','2026-01-05','Jan 5, 2026','05.01.2026 10:22'].map(SB.parseDate),Array(8).fill('2026-01-05'),'dates');
eq([SB.parseDate('31/02/2026'),SB.parseDate('Opening'),SB.parseDate(46027)],[null,null,'2026-01-05'],'bad dates + serial');
eq(['1,23,456.78','₹ 500','250.00 Cr','250.00Dr','(120.00)','-75','12.5-','INR 1,000.00','abc',''].map(SB.parseAmount),
 [{n:123456.78,suffix:'',minus:false},{n:500,suffix:'',minus:false},{n:250,suffix:'cr',minus:false},{n:250,suffix:'dr',minus:false},{n:120,suffix:'',minus:true},{n:75,suffix:'',minus:true},{n:12.5,suffix:'',minus:true},{n:1000,suffix:'',minus:false},null,null],'amounts');
const h=['Date','Narration','Chq./Ref.No.','Value Dt','Withdrawal Amt.','Deposit Amt.','Closing Balance'];
eq(SB.mapHeader(h),{date:0,desc:1,debit:4,credit:5,amount:-1,drcr:-1,balance:6,ref:2},'hdfc header');
eq(SB.mapHeader(['Txn Date','Value Date','Description','Ref No./Cheque No.','Debit','Credit','Balance']),{date:0,desc:2,debit:4,credit:5,amount:-1,drcr:-1,balance:6,ref:3},'sbi header');
eq(SB.mapHeader(['Date','Transaction Details','Amount (in Rs.)']),{date:0,desc:1,debit:-1,credit:-1,amount:2,drcr:-1,balance:-1,ref:-1},'card header');
eq(SB.mapHeader(['Tran Date','Particulars','Amount(INR)','DR|CR','Balance(INR)']).drcr,-1,'drcr pipe unknown ok');
const rows=[['Account: 1234'],[],h,
 ['01/12/26','UPI-SWIGGY-SWIGGY@YBL-YESB0000001-412345678901-PAYMENT','0000412345678901','01/12/26','350.00','','9,650.00'],
 ['02/12/26','NEFT CR-ACME INFOTECH-SALARY DEC','','02/12/26','','50,000.00','59,650.00'],
 ['','CONTINUED TEXT','','','','',''],
 ['03/12/26','POS 512345XXXXXX1234 INDIAN OIL PETROL','','03/12/26','2,000.00','','57,650.00']];
const hi=SB.findHeader(rows);eq(hi,2,'find header');
const r=SB.rowsToTxns(rows.slice(hi+1),SB.mapHeader(rows[hi]),'auto');
eq(r.txns.map(t=>[t.date,t.amt,t.dir,t.bal]),[['2026-12-01',350,'out',9650],['2026-12-02',50000,'in',59650],['2026-12-03',2000,'out',57650]],'rows');
eq(r.txns[1].desc,'NEFT CR-ACME INFOTECH-SALARY DEC CONTINUED TEXT','continuation');
const c=SB.checkBalance(r.txns);eq([c.ok,c.bad],[2,0],'balance');
// single amount column, direction from balance, newest first
const t2=[{date:'2026-12-03',amt:100,dir:null,bal:900},{date:'2026-12-02',amt:500,dir:null,bal:1000},{date:'2026-12-01',amt:50,dir:null,bal:500}];
const c2=SB.checkBalance(t2);eq([t2.map(t=>t.dir),c2.newestFirst,c2.ok],[['out','in','out'],true,2],'balance infers direction');
eq(['UPI-SWIGGY-SWIGGY@YBL-YESB0000001-412345678901-PAYMENT','UPI/DR/412345678901/Ramesh Kumar/SBIN/ramesh.k@oksbi/Payment','POS 512345XXXXXX1234 INDIAN OIL PETROL','UPI/412345678901/DR/9876543210@ybl/HDFC'].map(d=>SB.merchantOf(d)),
 [{name:'Swiggy',key:'swiggy@ybl'},{name:'Ramesh Kumar',key:'ramesh.k@oksbi'},{name:'Indian Oil Petrol',key:'indian oil petrol'},{name:'9876543210',key:'9876543210@ybl'}],'merchant');
const cat=(desc,dir='out',rules=[])=>SB.categorise({desc,dir,merchant:''},rules).cat;
eq([cat('UPI-SWIGGY-SWIGGY@YBL'),cat('POS JIO-BP HYDERABAD'),cat('JIOMART ORDER'),cat('AIRTEL PREPAID'),cat('NETC FASTAG RECHARGE'),cat('CC PAYMENT 4XXX1234'),cat('INTEREST CREDITED','in'),cat('NEFT CR-ACME-SALARY','in'),cat('AMAZON REFUND','in'),cat('UPI FROM FRIEND','in'),cat('RANDOM SHOP'),cat('COLA SHOP'),cat('ATM WDL'),cat('UPI-RAMESH',"out",[{match:'ramesh',cat:'Rent'}])],
 ['Food & dining','Fuel','Groceries','Bills & utilities','Tolls & FASTag','Transfers','Income','Income','Shopping','','','',"Cash",'Rent'],'categories');
const ex=[{acc:'a',date:'2026-12-01',dir:'out',amt:20,desc:'TEA'}];
const fr=[{date:'2026-12-01',dir:'out',amt:20,desc:'TEA'},{date:'2026-12-01',dir:'out',amt:20,desc:'TEA'}];
eq([SB.markDuplicates('a',fr,ex),fr.map(t=>t.dup)],[1,[true,false]],'duplicates');
const tot=SB.monthTotals([{date:'2026-12-01',dir:'out',amt:300,cat:'Food & dining',merchant:'Swiggy'},{date:'2026-12-02',dir:'in',amt:50,cat:'Food & dining',merchant:'Swiggy'},{date:'2026-12-03',dir:'in',amt:1000,cat:'',merchant:'X'},{date:'2026-12-04',dir:'out',amt:5000,cat:'Transfers'},{date:'2026-12-05',dir:'out',amt:80,cat:''}],'2026-12');
eq([tot.spent,tot.income,tot.unsortedIn,tot.uncat,tot.cats],[330,0,1000,2,[{cat:'Food & dining',amt:250},{cat:'',amt:80}]],'totals: uncategorised money in is not income');
{const T=SB.monthTotals([{date:'2026-12-01',dir:'in',amt:60000,cat:'Income'},{date:'2026-12-02',dir:'in',amt:1200,cat:''},{date:'2026-12-03',dir:'in',amt:300,cat:'Shopping'},{date:'2026-12-04',dir:'out',amt:2000,cat:'Shopping'},{date:'2026-12-05',dir:'in',amt:5000,cat:'Transfers'},{date:'2026-12-06',dir:'out',amt:100,cat:'Income'}],'2026-12');
 eq([T.income,T.unsortedIn,T.spent,T.uncat],[60000,1200,1700,1],'only Income counts as income; refunds reduce spend; unsorted money in kept apart');}
// Restore checks a backup and says what it holds before anything is replaced
eq(SB.backupSummary({app:'spendbook',exportedAt:'2026-12-01T10:00:00Z',accounts:[{id:'a'}],txns:[{id:'2',date:'2026-11-20',amt:5,dir:'out'},{id:'1',date:'2026-10-02',amt:9,dir:'in'}]}),
 {ok:true,n:2,accounts:1,from:'2026-10-02',to:'2026-11-20',at:'2026-12-01T10:00:00Z'},'backup summary');
eq([SB.backupSummary(null).error,SB.backupSummary({app:'other',txns:[],accounts:[]}).error,SB.backupSummary({app:'spendbook',txns:[{id:'1',date:'1/2/26',amt:5,dir:'out'}],accounts:[]}).error,SB.backupSummary({app:'spendbook',txns:[],accounts:[]}).ok],
 ['not a backup','not a backup','damaged',true],'bad backups are refused');
eq(SB.parseCSV('a;b\n"x;1";2\n').slice(0,2),[['a','b'],['x;1','2']],'csv delimiter');
// PDF lines
const it=(s,x,y,w)=>({s,x,y,w:w||s.length*5,h:9});
const page=[it('Statement of account',40,800),it('Date',40,700),it('Narration',100,700),it('Withdrawal',330,704),it('Amount',330,695),it('Deposit',410,704),it('Amount',410,695),it('Balance',490,700),
 it('01/12/26',40,680),it('UPI-SWIGGY-SWIGGY@YBL-',100,680),it('350.00',345,680,30),it('9,650.00',495,680,40),
 it('412345678901',100,668),
 it('02/12/26',40,656),it('SALARY ACME',100,656),it('50,000.00',415,656,45),it('59,650.00',490,656,45),
 it('Page 1 of 1',250,60)];
const lines=SB.groupLines(page);const tbl=SB.pdfTable([lines]);
eq(tbl.header,['Date','Narration','Withdrawal Amount','Deposit Amount','Balance'],'pdf two-line header');
const pr=SB.rowsToTxns(tbl.rows,SB.mapHeader(tbl.header),'auto');
eq(pr.txns.map(t=>[t.date,t.desc,t.amt,t.dir]),[['2026-12-01','UPI-SWIGGY-SWIGGY@YBL- 412345678901',350,'out'],['2026-12-02','SALARY ACME',50000,'in']],'pdf rows');
const loose=SB.pdfLooseLines([SB.groupLines([it('15 Nov 2026',40,700),it('AMAZON PAY',120,700),it('1,299.00',400,700,40),it('16 Nov 2026',40,680),it('PAYMENT RECEIVED',120,680),it('5,000.00 Cr',400,680,50)])],'card');
eq(loose.map(t=>[t.date,t.desc,t.amt,t.dir]),[['2026-11-15','AMAZON PAY',1299,'out'],['2026-11-16','PAYMENT RECEIVED',5000,'in']],'loose card lines');
// Description wraps above and below the dated line (rows 13 apart, wrapped lines 9 apart); a short right-aligned balance misses its header
const p2=[it('Txn Date',40,700),it('Particulars',200,700),it('Debit',340,700),it('Credit',400,700),it('Balance',475,700,30),it('Br',540,700,15),
 it('Opening Balance',200,687),it('1,000.00',492,687,38),
 it('UPI/DR/111122223333/',132,674),it('01-12-2026',40,665),it('TEA STALL /SBIN/x',132,665),it('950.00',354,665,22),it('50.00',511,665,20),it('0001',540,665,15),it('tea@okaxis',132,656),
 it('UPI/CR/444455556666/',132,643),it('02-12-2026',40,634),it('A FRIEND /HDFC',132,634),it('100.00',408,634,22),it('150.00',506,634,25),it('0001',540,634,15),
 it('02-12-2026',40,621),it('ACH-CR-ACME POWER LTD-NACH- 123456',132,621),it('10.00',408,621,20),it('160.00',506,621,25),it('0001',540,621,15),
 it('03-12-2026',40,608),it('RD 1234567890',132,608),it('60.00',354,608,22),it('100.00',506,608,25),it('0001',540,608,15)];
const t3=SB.pdfTable([SB.groupLines(p2)]),r3=SB.rowsToTxns(t3.rows,SB.mapHeader(t3.header),'auto');
eq(r3.txns.map(t=>[t.date,t.desc,t.amt,t.bal]),[['2026-12-01','UPI/DR/111122223333/ TEA STALL /SBIN/x tea@okaxis',950,50],['2026-12-02','UPI/CR/444455556666/ A FRIEND /HDFC',100,150],['2026-12-02','ACH-CR-ACME POWER LTD-NACH- 123456',10,160],['2026-12-03','RD 1234567890',60,100]],'pdf blocks with date on any line');
eq(SB.checkBalance(r3.txns).ok,3,'blocks balance');
eq(['UPI/P2A/123456789012/XXX123456 /Top-up/AXIS BANK','ACH-CR-ACMEPOWERDIV10072026-NACH- 3194240','CreditCard Payment XX 1234 Ref#ABCDEF','TD TO For 123456789012'].map(d=>SB.merchantOf(d).name),['A/C 3456','Acmepower','Card payment','Term deposit'],'bank payee names');
eq([cat('ACH-CR-ACME POWER LTD-NACH- 1','in'),cat('RD 1234567890'),cat('CreditCard Payment XX 1234')],['Income','Investments','Transfers'],'bank categories');
eq([SB.parseAmount('.35').n,SB.parseAmount('Rs .5'),SB.parseAmount('1.')],[0.35,{n:0.5,suffix:'',minus:false},null],'leading-dot amounts');
// Your own accounts
const own=SB.findOwner(['MR. ASHA RAO KUMAR','Joint Holder:- -','Nominee Name: RAVI KUMAR','Customer ID: 12345','Statement of Account No: 912010012345678 for the period'],'Stmt_XXX5678_1.pdf');
eq(own,{names:['asha rao kumar'],accts:['5678']},'find owner from header');
eq(SB.findOwner(['Name: Asha Kumar','Account Number: 123456789'],'').accts,['6789'],'owner from spreadsheet rows');
eq(SB.findOwner(['ACME BANK LTD','Customer Name : Asha Kumar','A/c No. XXXX4321'],'').names,['asha kumar'],'labelled owner name');
const ow=(desc,merchant)=>SB.categorise({desc,dir:'out',merchant},[],own);
eq([ow('POS 512345XXXXXX5678 FUEL','Fuel').by,ow('UPI/P2A/1/ABCD/x 123456XX5678','Abcd').by],['auto',''],'card numbers are not your account');
eq([ow('UPI/P2A/123/ASHA KUMAR/HDFC/x','Asha Kumar').by,ow('UPI/P2A/123/XXX345678 /Top-up/ACME','A/C 5678').by,ow('UPI/P2M/123/ASHA STORES/x','Asha Stores').by,ow('POS ASHA RAO','Asha Rao').by,
 SB.categorise({desc:'UPI/P2A/1/ASHA/x',dir:'out',merchant:'Asha'},[{match:'asha',cat:'Rent'}],own).cat],['own','own','','','Rent'],'own transfers');
// A payee who shares only one of your names is someone else
eq([ow('UPI/P2A/1/KUMAR/x','Kumar').by,ow('UPI/P2A/1/ASHA/x','Asha').by],['',''],'one shared name is not you');
// Loose PDF lines with a one-word date keep the whole description; a foreign amount is not the rupee amount
const lo=SB.pdfLooseLines([SB.groupLines([it('05/11/2026',40,700),it('AMAZON PAY INDIA',120,700),it('1,299.00',400,700,40),
 it('06/11/2026',40,680),it('UBER TRIP USD 12.50',120,680),it('1,050.00',400,680,40)])],'card');
eq(lo.map(t=>[t.desc,t.amt,t.bal]),[['AMAZON PAY INDIA',1299,null],['UBER TRIP USD 12.50',1050,null]],'loose numeric dates and foreign amounts');
// Rules match whole words
eq([SB.categorise({desc:'POS AMAZON ORDER CARD',dir:'out',merchant:'Amazon'},[{match:'rd',cat:'Investments'}]).cat,
 SB.categorise({desc:'RD 1234567890',dir:'out',merchant:'Recurring deposit'},[{match:'rd',cat:'Rent'}]).cat,
 SB.categorise({desc:'UPI-SWIGGY-SWIGGY@YBL',dir:'out',merchant:'Swiggy'},[{match:'swiggy@ybl',cat:'Rent'}]).cat],['Shopping','Rent','Rent'],'whole-word rules');
// One amount column and no balance: a signed column means plain amounts are money in; otherwise the guess is reported
const one={date:0,desc:1,amount:2,debit:-1,credit:-1,drcr:-1,balance:-1,ref:-1};
const sg=SB.rowsToTxns([['01/12/2026','SALARY','50000'],['02/12/2026','SWIGGY','-300']],one,'auto').txns,sgc=SB.checkBalance(sg);
eq([sg.map(t=>t.dir),sgc.guessed,'neg' in sg[0]],[['in','out'],0,false],'signed column without balance');
const ug=SB.rowsToTxns([['01/12/2026','SALARY','50000'],['02/12/2026','SWIGGY','300']],one,'auto').txns;
eq([SB.checkBalance(ug).guessed,ug.map(t=>t.dir)],[2,['out','out']],'unsigned column without balance is flagged');
eq([cat('UPI AUTOPAY NETFLIX'),cat('HDFC CC AUTOPAY'),cat('METRO CASH AND CARRY'),cat('HYDERABAD METRO RAIL')],['Entertainment','Transfers','Groceries','Transport'],'autopay and metro');
// Pages after the statement summary are not read, until a new table starts
const pg1=[it('Date',40,700),it('Narration',100,700),it('Debit',330,700),it('Credit',410,700),it('Balance',490,700),
 it('01/12/26',40,680),it('TEA',100,680),it('10.00',345,680,30),it('90.00',495,680,30),
 it('02/12/26',40,668),it('COFFEE',100,668),it('20.00',345,668,30),it('70.00',495,668,30),
 it('Statement Summary',40,600)];
const pg2=[it('05/01/27',40,700),it('LATE FEE FROM THIS DATE',100,700),it('500.00',345,700,30)];
eq(SB.pdfTable([SB.groupLines(pg1),SB.groupLines(pg2)]).rows.filter(r=>SB.parseDate(r[0])).length,2,'nothing read after the summary');
// One-word payees that match part of your name are offered, not assumed
eq(SB.ownHints([{desc:'UPI/P2A/1/KUMAR/x',dir:'out',merchant:'Kumar'},{desc:'UPI/P2A/2/KUMAR/x',dir:'in',merchant:'Kumar'},{desc:'UPI/P2M/3/KUMAR/x',dir:'out',merchant:'Kumar'},{desc:'POS KUMAR',dir:'out',merchant:'Kumar'},{desc:'UPI/P2A/4/RAVI/x',dir:'out',merchant:'Ravi'}],own),[{word:'kumar',n:2}],'own hints');
eq(SB.categorise({desc:'UPI/P2A/1/KUMAR/x',dir:'out',merchant:'Kumar'},[],{names:own.names.concat('kumar'),accts:[]}).by,'own','a confirmed one-word name');
// Sync keeps the latest edit of each item, and removals of your names
{const acc={id:'a1',name:'Bank'},t=(id,cat,u)=>({id,acc:'a1',date:'2026-12-01',amt:100,dir:'out',desc:'X',cat,u});
 const A={accounts:[acc],txns:[t('t1','Rent',1000),t('t2','',1)],rules:[{id:'r1',match:'x',cat:'Rent',u:5}],own:{names:['me x'],accts:[]},ownLog:{'n:me x':{on:false,u:900}},changedAt:1000};
 const B={accounts:[acc],txns:[t('t1','',1),t('t2','Food & dining',1500),t('t3','',1500)],rules:[{id:'r2',match:'x',cat:'Food & dining',u:7},{id:'r3',match:'y',cat:'Rent',u:1}],own:{names:['me x','other'],accts:[]},changedAt:2000};
 const m=SB.mergeData(A,B),c=id=>m.txns.find(x=>x.id===id).cat;
 eq([c('t1'),c('t2'),m.txns.length,m.rules.map(r=>r.id),m.own.names],['Rent','Food & dining',3,['r2','r3'],['other']],'merge by item time');
 eq(SB.mergeData(B,A).txns.find(x=>x.id==='t1').cat,'Rent','merge either way');
 const C={...B,own:{names:['me x'],accts:[]},ownLog:{'n:me x':{on:true,u:950}}};eq(SB.mergeData(A,C).own.names,['me x'],'re-added name wins');}

// duplicates: reworded rows, rows added by hand, the same statement under a second account name
{const E=[{id:'e1',acc:'a',date:'2026-12-05',dir:'out',amt:649,desc:'UPI-SWIGGY-swiggy@icici-412345678901',imp:'i1',seq:1},
  {id:'e2',acc:'a',date:'2026-12-06',dir:'out',amt:300,desc:'Vegetables',manual:true,imp:'',seq:2},
  {id:'e3',acc:'b',date:'2026-12-07',dir:'out',amt:999,desc:'POS NETFLIX.COM MUMBAI',imp:'i2',seq:3},
  {id:'e4',acc:'a',date:'2026-12-08',dir:'out',amt:20,desc:'TEA',imp:'i1',seq:4}];
 const F=[{date:'2026-12-05',dir:'out',amt:649,desc:'UPI/SWIGGY/swiggy@icici/Payment from Phone'},
  {date:'2026-12-06',dir:'out',amt:300,desc:'UPI-RAMESH VEG STALL'},
  {date:'2026-12-07',dir:'out',amt:999,desc:'POS 4123XXXXXX1234 NETFLIX.COM MUMBAI'},
  {date:'2026-12-08',dir:'out',amt:20,desc:'TEA'},
  {date:'2026-12-09',dir:'out',amt:649,desc:'UPI-ZOMATO-zomato@hdfc'},
  {date:'2026-12-05',dir:'out',amt:649,desc:'UPI-ZOMATO-zomato@hdfc'}];
 eq([SB.markDuplicates('a',F,E),F.map(t=>t.dupKind)],[4,['like','hand','other','same','','']],'duplicate kinds');
 eq([SB.sameDesc('UPI-RAMESH-ramesh@ybl','UPI-SURESH-suresh@ybl'),SB.sameDesc('NEFT HDFC0001234 RAMESH','NEFT HDFC0001234 SURESH')],[false,false],'different payees are not alike');
 const T=[{id:'a1',acc:'a',date:'2026-12-01',dir:'out',amt:20,desc:'TEA',imp:'i1',seq:1},{id:'a2',acc:'a',date:'2026-12-01',dir:'out',amt:20,desc:'TEA',imp:'i1',seq:2},
  {id:'a3',acc:'a',date:'2026-12-01',dir:'out',amt:20,desc:'TEA STALL',imp:'i2',seq:3},{id:'b1',acc:'b',date:'2026-12-02',dir:'out',amt:649,desc:'NETFLIX',imp:'i3',seq:4},
  {id:'b2',acc:'c',date:'2026-12-02',dir:'out',amt:649,desc:'POS NETFLIX.COM',imp:'i4',seq:5},{id:'m1',acc:'a',date:'2026-12-02',dir:'out',amt:649,desc:'netflix',manual:true,seq:6}];
 eq(SB.findDuplicates(T),[{id:'a3',of:'a1'},{id:'b2',of:'b1'}],'find saved duplicates');}
eq(['POS NETFLIX.COM MUMBAI','POS BIGBASKET BANGALORE','AMAZON SELLER SERVICES BANGALORE','ZOMATO GURGAON','POS 4123XX AMAZON.IN'].map(d=>SB.merchantOf(d).name),['Netflix','Bigbasket','Amazon','Zomato','Amazon'],'payee names without city or web address');
// December 2026 Axis and card statements
eq(['ZOMATOCYBS','PhonePe TGSPDCL electricity bill incl fee 66.71','UPI/P2M/ATRIA CONVERGENCE T'].map(d=>SB.merchantOf(d)),[{name:'Zomato',key:'zomato'},{name:'Tgspdcl Electricity',key:'tgspdcl electricity'},{name:'Atria Convergence',key:'atria convergence'}],'gateway suffix, wallet prefix and fee note left out of payee');
eq(['ZOMATOCYBS','UPI/P2M/ATRIA CONVERGENCE T','UPI/P2M/Bharat Connect Util','UPI/P2M/Indian Railways UTS','UPI/P2M/District Movies','UPI/P2M/104691386876/APPLE MED/HDFC BANK/Executio//P2V/'].map(d=>cat(d)),['Food & dining','Bills & utilities','Bills & utilities','Travel','Entertainment','Entertainment'],'december payees sorted');
{const own={names:['vadlamani siddhartha sagar'],accts:[]},t=d=>{const x={desc:d,dir:'out'};x.merchant=SB.merchantOf(d).name;return SB.categorise(x,[],own).cat};
 eq([t('UPI/P2A/VADLAMANI SIDDHARTH'),t('UPI/P2A/VADLAMANI SID'),t('UPI/P2A/RAVI SIDDH')],['Transfers','',''],'own name cut short by the bank');}
{const own={names:['vadlamani siddhartha sagar'],accts:[]},t=d=>{const x={desc:d,dir:'out'};x.merchant=SB.merchantOf(d).name;return SB.categorise(x,[],own).cat};
 eq([t('UPI/P2A/335/SIDDHARTHA SAGAR VAD/UPI/State Bank Of India'),t('NEFT/MB/AXOMB40226206525/Vadlamani Siddhartha Saga/STATE BANK OF INDIA/'),t('UPI/P2A/1/vadlamanisiddhartha- 1/Top-up/Axis Bank Ltd.'),t('UPI/P2A/1/VADLAMANI LAKSHMI KAL/UPI/HDFC BANK LTD'),t('UPI/P2A/1/RAVI KUMAR VAD/UPI/SBI')],
  ['Transfers','Transfers','Transfers','',''],'own name cut short or glued');
 eq([t('MBB-RD/9190/VADLAMANI SIDDHARTHA SAGAR'),t('MOB-TD/9190/VADLAMANI SIDDHARTHA SAGAR')],['Investments','Investments'],'deposits opened from the app');}
eq(SB.categorise({desc:'ZOMATOCYBS',dir:'out',merchant:''},[{match:'zomatocybs',cat:'Groceries'}]).cat,'Groceries','old rule on glued name still applies');
// Payees still unsorted in the Apr–Dec 2026 Axis statement
eq(['UPI/P2M/456955355469/VENKATARAMANA RESTAU /UPI/Yes Bank Ltd','UPI/P2M/627027765114/BURRITO RESTAURANTS P/Pay To/YesBank_Yespay','UPI/P2M/966271732495/TAAZA TIFFINS /UPI/IDFC FIRST BANK LTD',
 'UPI/P2M/940803951036/OM SAI SUPER MARKET /UPI/YES BANK LIMITED YBS','UPI/P2M/514635694539/GUJARAT CO- OPERATIVE /Paymen/YES BANK LIMITED YB','UPI/P2M/648143265223/CONFIRM TICKET ONLINE/UPI/AXIS BANK',
 'UPI/P2M/437159265103/Southern Power Distri/Paymen/Yes Bank Ltd','UPI/P2M/223136911875/Google Pl/AXIS BANK/MandateE//P2V/','UPI/P2M/812922580096/DISTRICT MOVIE TICKET/UPIInt/HDFC BANK LTD',
 'UPI/P2M/436747731801/IndianClearingCorpora/ Payvia/ICICI Bank','UPI/P2M/436875183619/NEXTBILLION TECHNOLOG/Paid b/YesBank_Yespay','UPI/P2M/969980670306/VISHAL MEGA MART /Paymen/AXIS BANK'].map(d=>cat(d)),
 ['Food & dining','Food & dining','Food & dining','Groceries','Groceries','Travel','Bills & utilities','Entertainment','Entertainment','Investments','Investments','Shopping'],'cut-short payee names sorted');
eq([cat('UPI/P2A/701402930926/GOOGLE IN/UTIB/UPI/','in'),cat('UPI/P2M/1/RESTORE CLINIC/UPI'),cat('UPI/P2M/1/ab*/UPI')],['Income','Health',''],'google pay rewards; a cut-short word only matches its start');
{const own={names:['vadlamani siddhartha sagar'],accts:[]},t=d=>{const x={desc:d,dir:'out'};x.merchant=SB.merchantOf(d).name;return SB.categorise(x,[],own).cat};
 eq([t('UPI/P2A/617816850249/vadlamanisiddhartha@o/ Top-up/AXIS BANK'),t('UPI/P2A/1/sagarkumar@ybl/x'),t('UPI/P2A/1/siddharthasagar@okhdfc/x')],['Transfers','','Transfers'],'your own UPI handle');}
console.log(fail?fail+' failed':'all unit tests pass');
process.exitCode=fail?1:0;
