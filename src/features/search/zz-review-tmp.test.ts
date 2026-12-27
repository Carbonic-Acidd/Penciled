import { it } from 'vitest';
import { findEntries } from './close-matches';
import { buildEntries, type FindData } from './find-matches';

const classes = ['MATH 2331 Linear Algebra','PHYS 1151 Physics for Engineering','CS 2500 Fundamentals of Computer Science','ENGW 1111 First-Year Writing','CHEM 1161 General Chemistry','ECON 1115 Macroeconomics','PSYC 1101 Foundations of Psychology','CS 3650 C++ Systems','HIST 1130 World History','BIOL 1113 Biology Lab']
 .map((name,i)=>({id:'c'+i,name,location: ['Richards 300','Snell Library','West Village H','Ryder 126','Hurtig 129','Dodge 070','Shillman 105','Churchill 101','Kariotis 110','Mugar 201'][i],color:'#000',start_date:'2026-09-01',end_date:'2027-04-20',class_patterns:[]}));
const titlesW = ['Problem set 1','Problem set 9: eigenvalues','Homework 4','Midterm exam','Final exam','Lab report 3','Quiz 2','Reading response','Essay draft: rhetorical analysis','Annotated bibliography','Group project proposal','Discussion post week 5','Pset #8','Finance reflection','Studio critique','Status update','Stats worksheet','Peer review','Research paper outline','Presentation slides'];
const evs = ['Barkada night','Haircut','Dentist appointment','Office hours','Study session','Club fair','Career fair','Gym','Dinner with Mom','Flight home','Volunteering at shelter','Intramural soccer','Laundry','Rent due','Birthday party','Coffee chat','Advisor meeting','Interview prep','Movie marathon','Café shift','Practice','状态 会议 中文课','Contest planning'];
const data: FindData = { classes, coursework: titlesW.map((t,i)=>({id:'w'+i,class_id:'c'+(i%10),kind:'assignment',title:t,due_at:'2027-01-20T04:59:00Z',duration_minutes:null,details:null,is_completed:false})) as any,
 events: evs.map((t,i)=>({id:'e'+i,title:t,starts_at:'2027-01-22T18:00:00Z',duration_minutes:60,repeat:'once',weekdays:[],repeat_until:null,timezone:null,color:null,location:null,notes:null,is_completed:false})), completions: [] };
const entries = buildEntries(data,{tz:'America/New_York',now:new Date('2027-01-10T12:00:00Z'),view:'month'});
const q = ['midtrem','mdterm','fianl','finl exam','chemsitry','chemis','physcis','psycholgy','libary','librray','homwork','hmework 4','esssay','bibliograhpy','presentaion','reserch','stduy','studing','statu','state','stats','plant','plane','contes','counter','course','career','carer','cafe','offce hours','intervew','dinenr','voluntering','socer','laundy','birtday','advsior','meetign','lecture','recitation','project','projct','discusion','econmics','histroy','writting','enginering','computr','calculus','practise','apointment','shelf','party','parti','marathn','report','repot','reports','quizz','quz 2','c++','c#','hw #3','#7','problem set #7','pset #7','pset 8?','exam?','(midterm)','a.','x-ray','e-mail','re: essay','mom!','100%','week 5:','lab 9','???','🎉','🎉 barkda','中文','中文课程表安排','状态会议中','e\u0301ssay drfat','barkda zebra','s','zzzz','professor','professor office','dr. smith','mid-term','home work','in class','i cant','the', 'to do'];
it('exp', () => {
  for (const query of q) {
    const r = findEntries(entries, query);
    const note = r.kind==='close' ? ' Showing “'+r.words.map(w=>w.meant??w.typed).join(' ')+'”' : '';
    console.log(JSON.stringify(query), r.kind, r.found.length, note, r.found.slice(0,6).map(e=>e.title).join(' | '));
  }
});
it('perf', () => {
  const big = Array.from({length:3000},(_,i)=>({ ...entries[i%entries.length], id:''+i, text:'weekly problem set reading notes chapter review number '+i, near:'weekly problem set reading notes chapter review number '+i }));
  const cases: Record<string,string> = {
    single1000: 'a'.repeat(1000), single5000:'problem'.repeat(700), words1000: 'lorem ipsum dolor sit amet consectetur '.repeat(26),
    realpaste1000:'porblem '+'set reading notes chapter review '.repeat(31),
    shorts2000:'zq '+'a '.repeat(1000), shorts10000:'zq '+'a '.repeat(5000), punct:'?'.repeat(5000), emoji:'🎉'.repeat(3000), cjk:'课'.repeat(3000), comb:'e'+'\u0301'.repeat(20000),
    manyDistinct: Array.from({length:200},(_,i)=>'wrd'+i).join(' '),
  };
  for (const [k,v] of Object.entries(cases)) { const t=performance.now(); const r=findEntries(big,v); console.log(k, v.length, r.kind, r.found.length, Math.round(performance.now()-t),'ms'); }
}, 120000);
