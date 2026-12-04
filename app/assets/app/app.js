const $=(s,r=document)=>r.querySelector(s);
const $$=(s,r=document)=>[...r.querySelectorAll(s)];

/* ---------- 假数据 ---------- */
const T=[
 {id:1,g:'over',title:'有机化学第三章作业',sub:'学习通提交，本周三 23:59 前交 PDF',src:'微信 · 周二 20:14',snip:'请于本周三晚23:59前提交',due:'11/18 23:59',rel:'已逾期 2 天',age:'2 天 6 小时',tv:'交',
  checks:['命名「班级-姓名-学号」','第 3/5/8/11 题全做','拍照合成一个 PDF']},
 {id:2,g:'over',title:'英语 U校园 Unit 4',sub:'周四 12:00 前做完，听说 + 读写两部分',src:'QQ · 周一 09:02',snip:'周四前完成单元测试',due:'11/19 12:00',rel:'已逾期 1 天',age:'1 天 11 小时',tv:'做完'},
 {id:3,g:'today',title:'数据结构大作业',sub:'周五前写需求分析和概要设计，整理成 PDF 上传',src:'微信 · 今天 08:40',snip:'设计文档周五交',due:'今天 23:59',rel:'还剩 37 分钟',added:'今天',tv:'交',
  checks:['命名「组号-数据结构大作业」','含系统目标、功能模块、数据流、ER图','导出 PDF 发课程群'],
  kids:[{t:'画出 ER 图',at:'18:00',done:1},{t:'写需求分析章节',at:'21:00',done:0},{t:'整理成 PDF 上传',at:'23:40',done:0}]},
 {id:4,g:'today',title:'体育打卡截图发给体委',sub:'今天 20:00 前私聊发给体委，截图直接发',src:'微信 · 今天 10:12',snip:'今天内收齐',due:'今天 20:00',rel:'还剩 4 小时',added:'今天',tv:'发',to:'体育打卡截图',
  checks:['截图带日期、姓名、有效里程','私聊发给体委，不发群里']},
 {id:5,g:'tomorrow',title:'高数第四章习题 4-2',sub:'明晚 23:59 前拍照上传雨课堂',src:'微信 · 昨天 21:03',snip:'明晚23:59截止',due:'明天 23:59',rel:'还剩 1 天',tv:'做'},
 {id:6,g:'tomorrow',title:'实验室安全考试',sub:'明天 18:00 前在教务系统在线考完',src:'邮箱 · 昨天 16:20',snip:'请于11月21日前完成',due:'明天 18:00',rel:'还剩 1 天',tv:'考完',
  checks:['80 分以上才算过','两次机会，别一次用完','入口：教务系统 → 考试中心']},
 {id:7,g:'week',title:'毛概小组展示 PPT',sub:'下周三课上展示，负责第 2 部分',src:'QQ · 11/17',snip:'下周三课堂展示',due:'11/25 14:00',rel:'还剩 5 天',tv:'做'},
 {id:8,g:'week',title:'图书馆借书到期归还',sub:'11/22 17:00 前还到图书馆，书是《深入理解计算机系统》',src:'微信 · 11/16',snip:'到期日11月22日',due:'11/22 17:00',rel:'还剩 2 天',tv:'还',to:'《深入理解计算机系统》',
  checks:['书带上','还到总馆一楼自助还书机']},
 {id:9,g:'later',title:'英语四级报名缴费',sub:'12 月 1 日前在教务系统缴费',src:'微信 · 11/15',snip:'12月1日前缴费',due:'12/01 23:59',rel:'还剩 11 天',tv:'缴',to:'四级报名费'},
 {id:11,g:'over',title:'大学物理实验报告',sub:'11/16 9:00 前手写交到实验楼 B302 门口资料箱，含原始数据表、误差分析、思考题，不收电子版',src:'QQ · 11/13',snip:'11月16日前交，过期不再收',due:'11/16 09:00',rel:'已逾期 4 天',age:'4 天 2 小时',tv:'交',
  checks:['手写，不收电子版','含原始数据表、误差分析、思考题','交到实验楼 B302 门口资料箱']},
 {id:10,g:'none',title:'找导师聊一次选题',sub:'',src:'',snip:'',due:'无截止时间',rel:'入库 2 天',tv:'找',to:'导师聊选题'},
 {id:12,g:'week',title:'形势与政策 心得体会 800 字',sub:'11 月 25 日前学习通提交，手写拍照也算',src:'微信 · 11/18',snip:'11月25日前提交',due:'11/25 20:00',rel:'还剩 5 天',tv:'写',to:'形势与政策心得 800 字'},
 {id:13,g:'week',title:'体测预约（选 11/25 下午场）',sub:'11 月 25 日预约截止，带学生证去体育馆 2 楼',src:'微信',snip:'11月25日预约截止',due:'11/25 23:59',rel:'还剩 5 天',tv:'约',to:'体测（11/25 下午场）'}
];
const ORIGINALS={
 1:`@所有人
有机化学第三章作业已经在学习通发布，请于本周三晚23:59前提交。
要求：完成课后第3、5、8、11题，写出主要推导过程，拍照或扫描成一个PDF上传。
文件命名：班级-姓名-学号。
提交入口到点会自动关闭，不接受“忘交了”的私信，特殊情况提前联系学委。`,
 2:`【大学英语课程通知】
U校园 Unit 4 已开放，听说和读写两部分都要完成，周四中午12:00前做完。
系统只统计“已完成”的单元，视频看完但没点提交不算。
另外，下节课抽查本单元词汇，请大家提前复习。`,
 3:`各位同学：
数据结构大作业第一阶段是需求分析 + 概要设计文档，设计文档周五交。
需要包含系统目标、功能模块、数据流说明和ER图，不要求写详细代码。
以小组为单位提交一份PDF，命名“组号-数据结构大作业”，发到课程群文件。
第二阶段安排下周再通知。`,
 4:`体育委员通知：
今天的校园跑打卡截图请在20:00前私聊发给我，今天内收齐。
截图要能看见日期、姓名和有效里程，不要用以前的截图。
没完成的同学也回复一下原因，我好统一登记。`,
 5:`高数作业提醒：
第四章习题4-2的第1、3、6、8题，明晚23:59截止。
请把解题过程拍照上传雨课堂，只写答案没有过程分。
图片要清晰，方向转正；不要压缩成Word，也不用私发给我。`,
 6:`主题：实验室安全准入考试通知

各位同学：
实验室安全考试已开放，请于11月21日18:00前登录教务系统完成。
考试限时45分钟，80分合格，每人有两次机会。
未完成者下周不得进入实验室。考试入口：教务系统 → 考试中心 → 实验室安全准入。`,
 7:`毛概小组展示分工：
第1部分：背景与问题提出——小林
第2部分：案例和数据分析——你
第3部分：结论与建议——小周
下周三课堂展示，每组控制在8分钟内。
你负责的PPT大概做3页，周日晚先把初稿发群里，大家一起过一遍。`,
 8:`图书馆借阅提醒：
你借阅的《深入理解计算机系统》将于11月22日17:00到期，请及时归还或续借。
续借可在图书馆公众号办理；逾期后会产生停借记录。
还书地点：总馆一楼自助还书机。`,
 9:`@全体成员
2026年下半年英语四级报名缴费已经开放，12月1日前完成，逾期视为放弃报名。
请登录教务系统核对姓名、身份证号和照片后再付款，缴费成功才算报名完成。
有任何信息错误先别付款，联系辅导员修改。`,
 11:`物理实验中心通知：
本学期第 2 次实验报告（示波器的使用）请在 11 月 16 日 9:00 前交到实验楼 B302 门口的资料箱。
要求手写，包含原始数据表、误差分析和思考题，不接受电子版。
逾期交来的不再批改，最后一次实验课会点名核对。`
};
/* 待处理/离线队列已移除：这里保留空数组，避免老代码引用时报错 */
let PENDING=[];
/* 备忘：只留个记录 —— 不进今天、不提醒、可搜。存满 30 天沉底，但不删 */
const KEEP_BASE=Date.now(),KEEP_TTL=30*864e5;
let keepSeq=100,keepEditId=null,keepQ='';
let KEEP=[
 {id:'k1',title:'心理健康课期中考试范围',src:'微信',at:KEEP_BASE-2*864e5,
  snip:'第 1–6 章，选择 20 题 + 简答 4 题，考试带学生证。老师说不会划重点。',
  raw:`【课程群】@所有人
期中考试范围：第 1–6 章，题型为选择 20 题 + 简答 4 题。
考试当天带学生证，不许带小抄。老师说不会划重点，别问了。`},
 {id:'k2',title:'图书馆 11/25 起 22:00 闭馆',src:'微信',at:KEEP_BASE-4*864e5,
  snip:'11/25 起闭馆时间提前到 22:00，二楼自习区照常到 23:00。',
  raw:`图书馆通知
因冬季作息调整，11 月 25 日起闭馆时间由 23:00 提前至 22:00。
二楼自习区照常开放至 23:00，请合理安排。`},
 {id:'k3',title:'校园网 11/23 凌晨维护断网',src:'微信',at:KEEP_BASE-1*864e5,
  snip:'11/23 01:00–04:00 断网，别卡着这个点交作业。',
  raw:`【网络中心】
11 月 23 日 01:00–04:00 校园网升级，期间有线、无线全部中断。
请提前保存，不要卡在这个时间段提交作业。`},
 {id:'k4',title:'转专业政策说明会（自愿）',src:'浏览器',at:KEEP_BASE-9*864e5,
  snip:'11/26 19:00 线上说明会，想转的自己去听，不签到、不算考勤。',
  raw:`关于召开转专业政策说明会的通知
时间：11 月 26 日 19:00，线上会议。
内容：转专业条件、名额、时间节点。自愿参加，不签到。`},
 {id:'k5',title:'校园卡补办流程变了',src:'微信',at:KEEP_BASE-41*864e5,
  snip:'补办改到行政楼 2 楼 12 号窗口，带身份证，当天可取。',
  raw:`【后勤处】
即日起校园卡补办窗口调整至行政楼 2 楼 12 号，携带身份证，当天可取。
原图书馆一楼窗口不再办理。`}
];
/* 待确认：勾掉只说明做完了，不说明对方收到了。交给谁 / 渠道 / 截图 全是选填，3 天没动静自动归档 */
const CONF_TTL=3;
const CONF_CH=['在线提交','纸质','群文件','当面','发消息'];
let confSeq=100;
let CONF=[
 {id:'c1',title:'交物理实验报告',src:'微信',due:'今天 17:30',doneAt:'今天 11:20',waited:0,state:'wait',
  to:'李老师',ch:'纸质',shot:'报告第6次_提交.jpg',shotSrc:'',
  note:'放在实验楼 B302 讲台左边那摞，她下课一起收'},
 {id:'c2',title:'高数第三章作业',src:'微信',due:'昨天 23:59',doneAt:'昨天 22:41',waited:1,state:'wait',
  to:'',ch:'',shot:'',shotSrc:'',note:''},
 {id:'c3',title:'回复辅导员登记表',src:'微信',due:'今天 12:00',doneAt:'今天 09:05',waited:0,state:'ok',
  to:'王老师',ch:'在线提交',shot:'',shotSrc:'',note:''},
 {id:'c4',title:'英语 Unit 3 测试',src:'QQ',due:'昨天 18:00',doneAt:'昨天 18:02',waited:1,state:'back',
  to:'U校园',ch:'在线提交',shot:'',shotSrc:'',
  note:'系统里显示「未提交」，但我这边确实做完了 —— 可能是最后那个提交按钮没点'}
];
const keepDays=at=>Math.max(0,Math.floor((KEEP_BASE-at)/864e5));const keepAgo=at=>{const d=keepDays(at);return d<=0?'今天':d===1?'昨天':d<30?`${d} 天前`:`${Math.floor(d/30)} 个月前`};
const keepTitle=raw=>{
  const line=(raw||'').split('\n').map(x=>x.replace(/^[【\[].*?[】\]]/,'').replace(/^@所有人/,'').trim()).find(x=>x.length>6);
  if(!line)return '一条备忘的通知';
  const cut=line.split(/[，。；：,;:]/)[0].replace(/[「」“”"']/g,'');
  return (cut.length>18?cut.slice(0,18)+'…':cut)||'一条备忘的通知';
};
const GROUPS=[['over','已逾期'],['today','今天'],['tomorrow','明天'],['week','本周'],['later','以后'],['none','没有截止时间']];
/* 「现在最该做」的候选：逾期不超过 3 天（≤72h）的任务 + 所有未完成且有截止时间的任务 */
const FOCUS_MAX_OVER_H=72;
const overHours=t=>{const a=t.age||'',d=/(\d+)\s*天/.exec(a),h=/(\d+)\s*小时/.exec(a);return (d?+d[1]*24:0)+(h?+h[1]:0)};
/* 截止时间统一转成时间戳排序；文本只用于显示 */
const DAY0=(()=>{const d=new Date();d.setHours(0,0,0,0);return +d})();
const dueMs=t=>{const s=(t.due||'').trim();
  if(!s||s.startsWith('无'))return Infinity;
  let m=/^(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})$/.exec(s);
  if(m)return Date.parse(`2026-${String(+m[1]).padStart(2,'0')}-${String(+m[2]).padStart(2,'0')}T${String(+m[3]).padStart(2,'0')}:${m[4]}:00`);
  m=/^(今天|明天)\s+(\d{1,2}):(\d{2})$/.exec(s);
  if(m)return DAY0+(m[1]==='明天'?864e5:0)+ +m[2]*36e5 + +m[3]*6e4;
  return Infinity};
const isStale=t=>t.g==='over'&&overHours(t)>FOCUS_MAX_OVER_H;
/* 只有一种顺序：按截止时间从早到晚。逾期的截止时间本来就在过去，自然排在最前面；
   没写截止时间的排最后。分组的标题条只是给分组视图用，不参与排序 */
/* 任务自带完整 dueMs（ISO）；退回文本解析只用于原型假数据 / 没落库的草稿。
   排序必须用完整时间，不能只比「今天 18:00 / 明天 08:00」的时分。 */
const fullDueMs=t=>Number.isFinite(t&&t.dueMs)?t.dueMs:dueMs(t);
const byDue=(a,b)=>fullDueMs(a)-fullDueMs(b);
const overTotal=()=>{const o=live().filter(t=>t.g==='over').sort((a,b)=>overHours(b)-overHours(a));return o.length?o[0].age:'—'};

/* 每日盘点：唯一数据源。窗口、右栏预告都读它，不再各拼各的字符串。
   「欠账」= 已经没有任何下一次提醒的任务：逾期的 + 没写截止时间的。 */
function digestPlan(){
  const L=live();
  const overs=L.filter(t=>t.g==='over').sort((a,b)=>overHours(b)-overHours(a));
  const noDue=L.filter(t=>t.g==='none');
  const owed=[...overs,...noDue];
  const overRows=overs.slice(0,5);
  const fresh=L.filter(t=>t.added==='今天');
  const tmr=L.filter(t=>t.g==='tomorrow').sort(byDue);
  return {
    date:`${new Date().getMonth()+1} 月 ${new Date().getDate()} 日`,
    owedN:owed.length, overN:overs.length, noDueN:noDue.length,
    oldest:overs.length?overs[0].age:'',
    overRows, moreOver:Math.max(0,overs.length-overRows.length), noDue,
    fresh, freshN:fresh.length, pendingN:PENDING.length,
    tmrN:tmr.length, tmr:tmr[0]||null,
    quiet:owed.length===0&&fresh.length===0
  };
}

const S={view:'today',q:'',health:'ok',dnd:false,dndUntil:0,digestAt:'22:00',done:new Set(),gone:new Set(),
  /* 回收站：删掉的任务先来这里，30 天后才真清。预置两条，方便看效果 */
  trash:[],sup:new Map(),expandOver:false,filter:'all',addChase:'def',chaseOn:true,chaseMin:60,chaseCustom:false,
  /* 提交前核对勾了几个：键是 任务 id + 第几项，只存本地，不改任务状态 */
  chk:new Set()};
/* 追杀时刻：全局默认 = 截止前 N 分钟硬拦；记一条里可选其它档 */
const CHASE_MIN={def:60,h3:180,d1:1440},CHASE_PRESET=[30,60,120,180,1440];
const pad2=n=>String(n).padStart(2,'0');
const fmtAt=ms=>{const d=new Date(ms);return `${d.getMonth()+1}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`};
const chaseMinText=m=>m>=1440&&m%1440===0?`${m/1440} 天`:(m%60===0?`${m/60} 小时`:`${m} 分`);
const chaseMinFull=m=>m>=1440&&m%1440===0?`${m/1440} 天`:m>=120?`${Math.round(m/60*10)/10} 小时`:`${m} 分钟`;
/* 盘点时刻是晚上还是白天：决定文案说「今晚」还是「每天」 */
const dgNight=()=>{const h=+S.digestAt.split(':')[0];return h>=18||h<4};
/* 勿扰：原型的「现在」固定为 23:22，结束时刻按这个推，保证顶栏、右栏、设置三处一致 */
S.dndFor=3;S.dndCustom=false;
const CLOCK_MIN=(()=>{const d=new Date();return d.getHours()*60+d.getMinutes()})(),DND_PRESET=[1,2,3,4,8];
const dndUntil=()=>{
  if(S.dnd&&S.dndUntil>0){
    const d=new Date(S.dndUntil);
    return pad2(d.getHours())+':'+pad2(d.getMinutes());
  }
  const m=(CLOCK_MIN+Math.round((+S.dndFor||3)*60))%(24*60);
  return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')};
/* 自动提醒：全局开关 + 四档可改 */
S.autoRemind=true;S.autoCustom=false;
S.autoTiers=[{n:3,u:'天',at:'16:30'},{n:1,u:'天',at:'16:30'},{n:6,u:'小时',at:'16:30'},{n:3,u:'小时',at:'16:30'}];
const AUTO_DEFAULT=JSON.stringify(S.autoTiers),CN={1:'一',2:'两',3:'三',4:'四',5:'五',6:'六',7:'七',8:'八',9:'九',10:'十'};
const tierLabel=t=>t.u==='天'?`${CN[t.n]||t.n}天前 ${t.at}`:`${t.n} 小时前`;
const tierMin=t=>t.u==='天'?t.n*1440+(+t.at.split(':')[0]*60+ +t.at.split(':')[1]):t.n*60;
let curDrawerId=null,curDrawerKid=null;
/* AI / 监督的异步结果，抽屉重绘后还能接着显示 */
S.supInfo=new Map();S.ai={};S.aiOpen=new Set();
const MINI={'今晚 22:00':'今天 22:00','明天中午':'明天 12:00','明晚 23:59':'明天 23:59','周日 23:59':'11/22 23:59'};
/* 撞车预警：排期难的不是单件事，是几件撞在同一天。设截止时间时顺带数一眼 */
function crashFor(ms){
  if(!ms||!isFinite(ms))return null;
  const d=new Date(ms);
  const same=live().filter(t=>{
    const m=dueMs(t);if(!isFinite(m))return false;
    const x=new Date(m);
    return x.getFullYear()===d.getFullYear()&&x.getMonth()===d.getMonth()&&x.getDate()===d.getDate();
  });
  return {day:d,n:same.length,items:same};
}
function crashHTML(ms){
  const h=crashFor(ms);if(!h)return '';
  const dd=`${h.day.getMonth()+1} 月 ${h.day.getDate()} 日`;
  if(!h.n)return `<div class="crash on">${dd}还是空的，放这天不挤。</div>`;
  if(h.n===1)return `<div class="crash on">${dd}已有 1 件到期：${escapeHTML(h.items[0].title)}。还不算挤。</div>`;
  const early=new Date(h.day.getTime()-864e5);
  return `<div class="crash on hot"><span><b>${dd}已经有 ${h.n} 件到期了</b>，这是第 ${h.n+1} 件：${h.items.map(t=>escapeHTML(t.title)).join(' · ')}</span>
    <button type="button" data-crash-early="${early.getTime()}">提前到 ${early.getMonth()+1} 月 ${early.getDate()} 日</button></div>`;
}
function setDueField(field,ms){
  const d=new Date(ms);
  field.value=`${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/* ---------- 子任务：每一步自己是一张任务卡（自己的截止、自己的提醒、自己的详情页） ---------- */
const hm2m=s=>{const p=String(s||'0:0').split(':');return (+p[0]||0)*60+(+p[1]||0)};
const m2hm=m=>{const v=((m%1440)+1440)%1440;return String(Math.floor(v/60)).padStart(2,'0')+':'+String(v%60).padStart(2,'0')};
const durText=m=>{
  if(m<60)return m+' 分钟';
  if(m<1440){const h=Math.floor(m/60),r=m%60;return r?h+' 小时 '+r+' 分':h+' 小时'}
  const d=Math.floor(m/1440),h=Math.floor((m%1440)/60);
  return h?d+' 天 '+h+' 小时':d+' 天';
};
/** 子任务也有完整 dueMs；旧数据只有 HH:MM，才退回今天 */
const kidDueMs=k=>Number.isFinite(k&&k.dueMs)?k.dueMs:(k&&k.at?DAY0+hm2m(k.at)*60000:Infinity);
const kidWhen=k=>{const ms=kidDueMs(k);return Number.isFinite(ms)?fmtAt(ms):(k&&k.at?k.at:'—')};
function kidState(k){
  if(k.skip)return{cls:'skip',note:'跳过了 · 不再催这一步'};
  const due=kidDueMs(k);
  if(k.done)return{cls:'done',note:kidWhen(k)+' 前勾掉了'};
  if(!Number.isFinite(due))return{cls:'wait',note:'没写截止时间'};
  const d=Date.now()-due; // 正=已逾期
  if(d>0)return{cls:'late',note:'本该 '+kidWhen(k)+' 勾掉 · 拖了 '+durText(Math.round(d/60000))};
  if(-d<=3600e3)return{cls:'soon',note:'还有 '+durText(Math.round(-d/60000))+' · '+kidWhen(k)+' 前勾掉'};
  return{cls:'wait',note:kidWhen(k)+' 前勾掉 · 还有 '+durText(Math.round(-d/60000))};
}
const KID_TIERS=[{lead:60,label:'提前一小时'},{lead:10,label:'提前十分钟'},{lead:0,label:'到点'}];
function kidTierRows(k){
  const due=kidDueMs(k), now=Date.now();
  if(!Number.isFinite(due))return [];
  return KID_TIERS.map(x=>{const at=due-x.lead*60000;return{hm:fmtAt(at),label:x.label,passed:now>=at}});
}
const activeKids=t=>(t.kids||[]).filter(k=>!k.skip);
function recomputeDone(t){
  const a=activeKids(t);
  if(a.length&&a.every(k=>k.done)){S.done.add(t.id);return true}
  S.done.delete(t.id);return false;
}
S.kidCur={};                    /* 点开过哪一步，列表里就标成「现在做这段」 */
function curKidIdx(t,kids){
  const f=S.kidCur[t.id];
  if(f!=null&&kids[f]&&!kids[f].done&&!kids[f].skip)return f;
  return kids.findIndex(k=>!k.done&&!k.skip);
}
/* 监督：只记一个人名 + 一个邮箱。大任务一套，小任务可单独一套（只作用到那一步） */
const supKey=(t,ki)=>ki==null?String(t.id):t.id+':'+ki;
const mailOK=v=>/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
function refreshSup(){
  paintRail();
  if($('#drawer').classList.contains('on')&&curDrawerId!=null)openDrawer(curDrawerId,null,curDrawerKid);
}

/* ---------- 工具 ---------- */
const live=()=>T.filter(t=>!S.done.has(t.id)&&!S.gone.has(t.id));
const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
/* 内容里的那句读法：{...} 是主谓宾，渲染成加粗；没有这句话就不占位 */
let toastTimer=null,undoFn=null;
/* 撤销：6 秒后自动消失，不做常驻；下一次操作覆盖上一次。纯提示只闪一下 */
let undoBarTimer=null,undoNow=null;
function showUndo(msg,fn){
  undoNow=fn||null;
  $('#undoMsg').textContent=msg;
  $('#undoBar').classList.add('on');
  clearTimeout(undoBarTimer);
  undoBarTimer=setTimeout(()=>{$('#undoBar').classList.remove('on');undoNow=null},6000);
}
function clearUndo(){clearTimeout(undoBarTimer);undoNow=null;$('#undoBar').classList.remove('on')}
$('#undoGo').onclick=()=>{const fn=undoNow;clearUndo();if(fn)fn()};
function toast(msg,undo){
  if(undo){clearTimeout(toastTimer);$('#toast').classList.remove('on');showUndo(msg,undo);return}
  clearUndo();   /* 单一底栏：新信息提示出现时收起撤销条，避免两条底栏叠在一起 */
  $('#toastMsg').textContent=msg;
  undoFn=null;
  $('#toastUndo').style.display='none';
  $('#toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>$('#toast').classList.remove('on'),8000);
}
$('#toastUndo').onclick=()=>{if(undoFn)undoFn();$('#toast').classList.remove('on');clearTimeout(toastTimer)};

/* ===== 温和提醒：右下角轻提示面板（不是整页、不是模态，不拦人） =====
   数据直接取后端算好的 remind_plan：
   · 只认「未发、非追杀、时间在未来」的节点，一条取最早那个；
   · 多条节点落在 10 分钟内 → 合并到最早节点，同一面板弹出；
   · 面板内按「截止时间」从上到下排；
   · 勾选只做绿色加粗（便于排先后），不回写任何提醒节点。 */
const SR_MERGE_MS = 10 * 60e3;

const srDay = (ms) => {
  const d = new Date(ms), n = new Date();
  const t = pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  const same = (x, y) => x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
  if (same(d, n)) return "今天 " + t;
  if (same(d, new Date(n.getTime() + 864e5))) return "明天 " + t;
  if (same(d, new Date(n.getTime() + 2 * 864e5))) return "后天 " + t;
  return (d.getMonth() + 1) + "/" + pad2(d.getDate()) + " " + t;
};

/** 每条任务挑出下一个要响的温和节点 */
function srPlanItems() {
  const now = Date.now();
  const out = [];
  for (const t of T) {
    const ms = (t.remindPlan || [])
      .filter((n) => n && !n.sent && n.kind !== "chase")
      .map((n) => Date.parse(n.at))
      .filter((x) => isFinite(x) && x > now);
    if (!ms.length) continue;
    const nodeMs = Math.min(...ms);
    out.push({
      id: t.id,
      title: t.title,
      due: t.due || "",
      rel: t.rel || "",
      dueMs: Number.isFinite(t.dueMs) ? t.dueMs : Infinity,
      nodeMs,
    });
  }
  return out.sort((x, y) => x.nodeMs - y.nodeMs);
}

/** 10 分钟内的节点并成一批，锚点取最早那个 */
function srBuildGroups(items) {
  const groups = [];
  for (const it of items) {
    const g = groups[groups.length - 1];
    if (g && it.nodeMs <= g.anchor + SR_MERGE_MS) g.items.push(it);
    else groups.push({ anchor: it.nodeMs, items: [it] });
  }
  groups.forEach((g) => g.items.sort((x, y) => x.dueMs - y.dueMs));
  return groups;
}

const SR_PICKED = new Set();
let srGroup = null;
let srOnlyOne = false;

function srRender(g) {
  const box = $("#softrem");
  if (!box) return;
  srGroup = g;
  const items = srOnlyOne ? g.items.slice(0, 1) : g.items;
  const merged = items.length > 1;
  const rows = items.map((x) => {
    const on = SR_PICKED.has(x.id);
    return '<div class="sr-row' + (on ? " picked" : "") + '">'
      + '<span class="sr-check" data-sr="' + x.id + '" role="checkbox" tabindex="0" aria-checked="' + on + '" aria-label="勾选"><i></i></span>'
      + '<div class="sr-body" data-sr-open="' + x.id + '" role="button" tabindex="0" aria-label="打开 ' + escapeHTML(x.title) + '">'
      + '<div class="sr-name">' + escapeHTML(x.title) + '</div>'
      + '<div class="sr-kv"><span class="sr-lab">下一提醒节点：</span><b>' + escapeHTML(srDay(x.nodeMs)) + "</b></div>"
      + '<div class="sr-kv"><span class="sr-lab">截止时间：</span><b>' + escapeHTML(x.due) + "</b>"
      + (x.rel ? ' · <b>' + escapeHTML(x.rel) + "</b>" : "") + "</div>"
      + "</div></div>";
  }).join("");
  const picked = items.filter((x) => SR_PICKED.has(x.id)).length;
  box.innerHTML =
    '<div class="sr-hd"><span class="sr-ico">🔔</span><h4>温和提醒</h4>'
    + '<span class="sr-meta"><b>' + escapeHTML(srDay(g.anchor)) + "</b><br>" + items.length + " 件</span>"
    + '<button class="sr-x" type="button" data-sr-x aria-label="关掉">×</button></div>'
    + (merged ? '<div class="sr-merge">这 ' + items.length + " 条的提醒节点都落在 10 分钟内，已合并到最早的 <b>" + escapeHTML(srDay(g.anchor)) + "</b> 一起弹出 · 点标题看详情。</div>" : "")
    + '<div class="sr-list">' + rows + "</div>"
    + '<div class="sr-ft"><span>已勾 <b class="num">' + picked + "</b> / " + items.length + " · 勾选只排先后</span>"
    + (srOnlyOne
        ? '<button class="sr-swap" type="button" data-sr-multi>看合并组</button>'
        : merged ? '<button class="sr-swap" type="button" data-sr-single>看单条</button>' : "")
    + '<button class="sr-ok" type="button" data-sr-ok>知道了</button></div>';
}

function srShow(idx) {
  const box = $("#softrem");
  if (!box) return;
  const items = srPlanItems();
  if (!items.length) {
    const hasAny = T.some((t) => (t.remindPlan || []).some((n) => n && n.kind !== "chase"));
    srOnlyOne = false;
    srGroup = null;
    box.innerHTML =
      '<div class="sr-hd"><span class="sr-ico">🔔</span><h4>温和提醒</h4>'
      + '<span class="sr-meta"><b>眼下没响</b></span>'
      + '<button class="sr-x" type="button" data-sr-x aria-label="关掉">×</button></div>'
      + '<div class="sr-empty">眼下没有待响的温和提醒。'
      + (hasAny ? "手上这些任务的下一个节点都已经响过了，等到下一个节点会自动弹。" : "记一条带截止时间的任务，到点这里就会响。")
      + "</div>"
      + '<div class="sr-ft"><span>到点会自动弹，不用守着</span><button class="sr-ok" type="button" data-sr-ok>知道了</button></div>';
    box.classList.remove("on");
    void box.offsetWidth;
    box.classList.add("on");
    return;
  }
  const groups = srBuildGroups(items);
  srOnlyOne = false;
  srRender(groups[Math.min(idx, groups.length - 1)]);
  box.classList.remove("on");
  void box.offsetWidth;
  box.classList.add("on");
}

function srOpenDetail(id) {
  if (id == null) return;
  openDrawer(Number(id), null, null);
  $("#softrem").classList.remove("on");
}

document.addEventListener("click", (e) => {
  if (e.target.closest("#srTrigger")) { srShow(0); return; }
  if (e.target.closest("[data-sr-x]") || e.target.closest("[data-sr-ok]")) { $("#softrem").classList.remove("on"); return; }
  if (e.target.closest("[data-sr-single]")) { srOnlyOne = true; if (srGroup) srRender(srGroup); return; }
  if (e.target.closest("[data-sr-multi]")) { srOnlyOne = false; if (srGroup) srRender(srGroup); return; }
  const pick = e.target.closest("[data-sr]");
  if (pick) {
    const n = Number(pick.getAttribute("data-sr"));
    if (SR_PICKED.has(n)) SR_PICKED.delete(n); else SR_PICKED.add(n);
    if (srGroup) srRender(srGroup);
    return;
  }
  const open = e.target.closest("[data-sr-open]");
  if (open) { srOpenDetail(open.getAttribute("data-sr-open")); return; }
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const open = e.target.closest && e.target.closest("[data-sr-open]");
  if (open) { e.preventDefault(); srOpenDetail(open.getAttribute("data-sr-open")); return; }
});

/* 卡片标题 = 动词 + 对象（动词由后端从原文的「事」里抽，抽不到就退回纯名词短语） */
const headHTML=t=>t.tv?`<b>${escapeHTML(t.tv)}</b> ${escapeHTML(t.to||t.title)}`:escapeHTML(t.title);

function aiLabel(t){
  if(t.g==='over'||t.g==='none')return{cls:'ai due',txt:'⏰ 补个时间'};
  if(t.kids)return null;
  return{cls:'ai',txt:'✦ 帮我动手'};
}

/* 「提交前核对」：从原文抽的 2~3 个客观项；勾选状态存本地（key 用 uuid，数字 id 每次刷新会变） */
const chkKey=(id,i)=>id+':'+i;
const chkLeft=t=>(t.checks||[]).filter((_,i)=>!S.chk.has(chkKey(t.uid,i))).length;
function loadChk(){
  try{const o=JSON.parse(localStorage.getItem('ddg_chk')||'{}');S.chk=new Set(Object.keys(o))}catch{}
}
function saveChk(){
  try{const o={};S.chk.forEach(k=>o[k]=1);localStorage.setItem('ddg_chk',JSON.stringify(o))}catch{}
}
function clearChk(uid){
  let hit=false;
  for(const k of [...S.chk]) if(String(k).startsWith(String(uid)+':')){S.chk.delete(k);hit=true}
  if(hit)saveChk();
}
function checkBlockHTML(t){
  if(!t.checks||!t.checks.length)return '';
  const left=chkLeft(t);
  return `<div class="d-sec" id="d-check" data-tone="warn">
     <div class="sec-h"><span class="ico">☐</span><h4>提交前核对</h4>
       <span class="smeta${left?' warn':''}" id="d-chk-count">${left?`还有 ${left} 项没核对`:'都核对过了'}</span></div>
     <div class="sec-b"><div class="chk-list">
       ${t.checks.map((c,i)=>{const on=S.chk.has(chkKey(t.uid,i));
         return `<label class="chk${on?' on':''}"><input type="checkbox" data-chk="${t.uid}" data-ci="${i}"${on?' checked':''}><span>${escapeHTML(c)}</span></label>`}).join('')}
     </div></div>
   </div>`;
}

/* 点「完成」时问一句：这些都对了吗？取消就保持未完成 */
let chkAskResolve=null,chkAskTask=null;
function askChecks(t){
  return new Promise(res=>{
    chkAskResolve=res;chkAskTask=t;
    const list=$('#chkAskList');
    if(list){
      list.innerHTML=(t.checks||[]).map((c,i)=>{
        const on=S.chk.has(chkKey(t.uid,i));
        return `<label class="chk${on?' on':''}"><input type="checkbox" data-ask="${i}"${on?' checked':''}><span>${escapeHTML(c)}</span></label>`;
      }).join('');
    }
    $('#chkAskModal').classList.add('on');
  });
}
function closeChkAsk(ok){
  $('#chkAskModal').classList.remove('on');
  const r=chkAskResolve;chkAskResolve=null;chkAskTask=null;
  if(r)r(!!ok);
}
/* 核对都勾完之后再问一句：这条要不要记进「待确认」，等对方确认收到了 */
function askToConf(t){
  return new Promise(res=>{
    const m=$('#askModal');
    if(!m)return res(false);
    $('#askTitle').textContent='是否设为「待确认」？';
    $('#askBody').textContent=`「${t&&t.title?t.title:'这条'}」已完成。要记进「待确认」，等对方确认收到了吗？`;
    m.classList.add('on');
    let done=false;
    const fin=v=>{
      if(done)return;done=true;
      m.classList.remove('on');
      document.removeEventListener('keydown',onKey);
      res(!!v);
    };
    const onKey=e=>{if(e.key==='Escape'){e.preventDefault();fin(false)}};
    document.addEventListener('keydown',onKey);
    $('#askYes').onclick=()=>fin(true);
    $('#askNo').onclick=()=>fin(false);
    m.onclick=e=>{if(e.target===m)fin(false)};
    requestAnimationFrame(()=>{const y=$('#askYes');if(y)y.focus()});
  });
}
document.addEventListener('click',e=>{
  if(e.target.id==='chkAskOk'){e.preventDefault();closeChkAsk(true)}
  else if(e.target.id==='chkAskCancel'){e.preventDefault();closeChkAsk(false)}
});
document.addEventListener('change',e=>{
  const i=e.target.dataset&&e.target.dataset.ask;
  if(i==null||!chkAskTask)return;
  const key=chkKey(chkAskTask.uid,Number(i));
  if(e.target.checked)S.chk.add(key);else S.chk.delete(key);
  saveChk();
});

loadChk();

/* ---------- 追杀时刻（每条任务自己的那份） ----------
 * 设置里的那个是全局默认；这条设过就带 custom，永远优先于默认。
 * 三种状态：跟随全局 / 单独设定 / 这条不追杀。
 */
function chaseNodeOf(t){
  return ((t&&t.remindPlan)||[]).find(n=>n&&n.kind==='chase')||null;
}
function chaseStateOf(t){
  const n=chaseNodeOf(t);
  if(!n)return{state:'default',minutes:S.chaseMin,at:null,custom:false,disabled:false};
  if(n.disabled)return{state:'off',minutes:+n.minutes||S.chaseMin,at:null,custom:!!n.custom,disabled:true};
  return{state:n.custom?'custom':'default',minutes:+n.minutes||S.chaseMin,at:n.at||null,custom:!!n.custom,disabled:false};
}
function chaseAbsText(at){
  if(!at)return'';
  const ms=Date.parse(at);if(!isFinite(ms))return'';
  const d=new Date(ms);
  return`${d.getMonth()+1}-${d.getDate()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
/* 「提前两小时」「30 分钟」「一天前」——这些不用走后端，本地就能换算成分钟 */
const HAN_N={零:0,〇:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9};
function hanNumLocal(s){
  const t=String(s||'').trim();
  if(!t)return NaN;
  if(/^\d+$/.test(t))return +t;
  if(t==='十')return 10;
  const m=t.match(/^([一二两三四五六七八九])?十([一二三四五六七八九])?$/);
  if(m)return(m[1]?HAN_N[m[1]]:1)*10+(m[2]?HAN_N[m[2]]:0);
  if(t.length===1&&HAN_N[t]!==undefined)return HAN_N[t];
  return NaN;
}
function chaseRelMinutes(raw){
  const s=String(raw||'').replace(/\s+/g,'');
  const m=s.match(/^(?:提前|截止前|到期前)?(半|[0-9零〇一二两三四五六七八九十]+)(?:个)?(小时|钟头|分钟|分|天)(?:之前|以前|前)?$/);
  if(!m)return null;
  const n=m[1]==='半'?0.5:hanNumLocal(m[1]);
  if(!isFinite(n)||n<=0)return null;
  const u=m[2];
  const mins=u==='天'?n*1440:(u==='小时'||u==='钟头')?n*60:n;
  const r=Math.round(mins);
  return r>=5&&r<=10080?r:null;
}
function chaseBlockHTML(t,opt){
  opt=opt||{};
  if(opt.big){
    return `<div class="d-sec" id="d-chase" data-tone="violet">
      <div class="sec-h"><span class="ico">◉</span><h4>追杀时刻</h4><span class="smeta">归小步骤</span></div>
      <div class="sec-b">
        <div class="dtime-big num">每一步自己的</div>
        <div class="hintline" style="margin:0">点进上面的某一步，在那里设它的追杀时刻。</div>
      </div>
    </div>`;
  }
  const s=chaseStateOf(t);
  const head=s.state==='off'?'这条不追杀'
    :s.state==='custom'?'单独设定 · 优先于默认'
    :'跟随全局默认';
  const big=s.state==='off'?'已关闭'
    :s.minutes?`截止前 ${chaseMinText(s.minutes)}`:'跟着全局';
  const sub=s.state==='off'?'到点不弹，温和提醒照旧'
    :(s.at?`会在 ${chaseAbsText(s.at)} 弹一次`:'');
  return `<div class="d-sec" id="d-chase" data-tone="violet">
    <div class="sec-h"><span class="ico">◉</span><h4>追杀时刻</h4><span class="smeta">${head}</span></div>
    <div class="sec-b">
      <div class="dtime-big num">${big}</div>
      ${sub?`<div class="chase-sub">${sub}</div>`:''}
      ${whenFieldHTML({id:'chaseWhen',mode:'chase',ph:'说一句：提前两小时 / 今晚十点',attrs:`data-when-act="chase" data-when-target="${t.uid||t.id}"`})}
      <div class="two" style="margin-top:8px">
        <button class="wide mini" type="button" data-chase-reset="${t.uid||t.id}">恢复跟随默认</button>
        <button class="wide mini" type="button" data-chase-off="${t.uid||t.id}">${s.state==='off'?'重新打开':'这条不追杀'}</button>
      </div>
    </div>
  </div>`;
}

/* ---------- 卡片 ---------- */
const TCOLOR=['c-blue','c-apricot'];
function rowHTML(t,idx){
  const kids=t.kids||[];
  const active=activeKids(t);
  const doneN=active.filter(k=>k.done).length;
  const colorCls=TCOLOR[(idx==null?Math.abs(Number(t.id)||0):idx)%TCOLOR.length];
  const sub=kids.length?`<div class="subs">
    <div class="sub-head"><span class="lab2">小任务</span><b class="num">${doneN}/${active.length}</b>
      <span class="bar"><i style="width:${active.length?Math.round(doneN/active.length*100):0}%"></i></span></div>
    ${kids.map((k,i)=>`<div class="subrow${k.done?' done':''}${k.skip?' skip':''}${(!k.done&&!k.skip&&i===curKidIdx(t,kids))?' now':''}" data-kid-detail="${t.id}" data-ki="${i}">
      ${k.skip?'<span class="stick skipd">↺</span>':`<button class="stick" data-kid="${t.id}" data-ki="${i}" aria-label="勾掉这一段">${k.done?'✓':''}</button>`}
      <span class="st">${escapeHTML(k.t)}</span><span class="sd num">${k.skip?'跳过':kidWhen(k)}</span></div>`).join('')}</div>`:'';
  return `<div class="row ${colorCls} ${t.g==='over'?'over':t.g==='today'?'tod':''}" data-id="${t.id}" tabindex="0" role="button" aria-label="${escapeHTML(t.title)}">
    <button class="tick" data-tick="${t.id}" title="标记完成" aria-label="标记完成"></button>
    <div class="rmain">
      <div class="rtitle">${headHTML(t)}</div>
      ${sub}
    </div>
    <div class="rwhen"><div class="rdue num">${escapeHTML(t.due)}</div><div class="rrel num">${escapeHTML(t.rel)}</div></div>
  </div>`;
}

/* ---------- 今天 ---------- */
function focusHTML(t,kind){
  const over=t.g==='over';
  const kids=t.kids||[];
  const nextKid=kids.find(k=>!k.done&&!k.skip);
  return `<div class="focus" data-id="${t.id}" data-g="${t.g}">
    <h2>${headHTML(t)}</h2>
    <div class="ftime">
      <b class="num">${over?'已逾期 '+t.age:'还剩 '+t.rel.replace('还剩 ','')}</b>
      <span>${t.due} 截止${kids.length?` · 已拆 ${kids.length} 段，勾完 ${kids.filter(k=>k.done).length} 段${nextKid?` · 下一段 ${kidWhen(nextKid)}`:''}`:''}</span>
    </div>
    <div class="facts">
      ${over
        ?`<button class="pri" data-tick="${t.id}">✓ 完成</button>
          <button data-ai="${t.id}" data-jump="due">修改时间</button>
          <button data-del="${t.id}">删除</button>`
        :`<button class="pri" data-kid-next="${t.id}">${nextKid?`✓ 勾掉「${escapeHTML(nextKid.t)}」`:'✓ 完成'}</button>
          <button data-ai="${t.id}" data-jump="due">修改时间</button>`}
    </div>
  </div>`;
}

function paintToday(m){
  const L=live();
  const overs=L.filter(t=>t.g==='over');
  const todays=L.filter(t=>t.g==='today');
  /* 焦点两条同时显示：① 逾期 ≤3 天里最该补的一件 ② 未完成里离截止最近的一件 */
  const staleOver=overs.filter(isStale);
  const freshOver=overs.filter(t=>!isStale(t)).sort(byDue);
  const focusOver=freshOver[0]||null;
  const focusNext=L.filter(t=>t.g!=='over'&&t.g!=='none').sort(byDue)[0]||null;
  const focusCards=[[focusOver,'over'],[focusNext,'next']].filter(([t])=>t);
  const restOver=overs.filter(t=>t!==focusOver).sort(byDue);
  const restToday=todays.filter(t=>t!==focusNext).sort(byDue);
  const tmr=L.filter(t=>t.g==='tomorrow');
  const none=L.filter(t=>t.g==='none');
  const anyOver=overs.length>0;

  const staleNote=staleOver.length?`拖过 3 天的 ${staleOver.length} 件不占手，${S.digestAt} 一起点名。`:'';
  let say;
  if(!focusCards.length) say=anyOver?`🪳 手上只剩拖过 3 天的 ${overs.length} 件，${dgNight()?'今晚':'每天'} ${S.digestAt} 一起点名。`:'今天没有欠着的事。';
  else if(focusOver&&focusNext) say=`🪳 先补「${focusOver.title}」（逾期 ${focusOver.age}），接着「${focusNext.title}」（${focusNext.rel}）。${staleNote}`;
  else if(focusOver) say=`🪳 先补「${focusOver.title}」，已经逾期 ${focusOver.age}。${staleNote||'其余都还来得及。'}`;
  else say=`🪳 现在最近的是「${focusNext.title}」，${focusNext.rel}。${staleNote}`;

  const shownOver=S.expandOver?restOver:restOver.slice(0,3);

  m.innerHTML=`
   <div class="vhead"><h1>今天 <span>${(()=>{const d=new Date();return (d.getMonth()+1)+"月"+d.getDate()+"日 周"+"日一二三四五六"[d.getDay()]})()}</span></h1>
    </div>

   ${HABITS.length?`<div class="strip">
     <span class="lab amber">周期任务</span>
     ${HABITS.map(h=>`<span>${escapeHTML(h.name)} ${h.time}</span>`).join('<span class="dot">·</span>')}
     <span class="dot">·</span><span>已做 ${HABITS.filter(h=>h.done).length}/${HABITS.length}</span>
     <button data-go="habit">去做 →</button>
   </div>`:''}

   ${focusCards.length>1?`<div class="focusRow">${focusCards.map(([t,k])=>focusHTML(t,k)).join('')}</div>`
     :focusCards.map(([t,k])=>focusHTML(t,k)).join('')}

   ${restOver.length?`<div class="gtitle red">${focusOver?`还有 <span class="n">${restOver.length}</span> 件逾期`:`已逾期 <span class="n">${restOver.length}</span> 件`}
     ${restOver.length>3?`<span class="gmeta"><button data-expand="1">${S.expandOver?'收起':'全部展开'}</button></span>`:''}</div>${shownOver.map(rowHTML).join('')}`:''}

   ${restToday.length?`<div class="gtitle amber">${focusNext&&focusNext.g==='today'?'今天其余':'今天还有'}<span class="n">${restToday.length}</span></div>${restToday.map(rowHTML).join('')}`:''}

   ${none.length?`<div class="hintfoot">另有 ${none.length} 件没写截止时间 · <a href="#" data-go="timeline">去任务看</a></div>`:''}

   ${focusCards.length||L.length?'':'<div class="nextline"><span>空着。复制一条群通知试试，或者点右上角「＋ 记一条」。</span></div>'}`;
}

/* ---------- 全部任务 ---------- */
function paintTimeline(m){
  const L=live();
  const flat=S.filter==='all';
  const shown=flat?[]:GROUPS.filter(([k])=>k===S.filter);
  m.innerHTML=`
   <div class="vhead"><h1>任务</h1></div>
   <div class="seg">
     <button class="${S.filter==='all'?'on':''}" data-f="all">全部<b class="num">${L.length}</b></button>
     ${GROUPS.map(([k,l])=>{const n=L.filter(t=>t.g===k).length;
       return `<button class="${S.filter===k?'on':''}" data-f="${k}" ${n?'':'disabled'}>${l}<b class="num">${n}</b></button>`}).join('')}
   </div>
   ${flat
     ? (L.length?`<div class="gtitle">全部<span class="n">${L.length}</span></div>
        ${L.slice().sort(byDue).map(rowHTML).join('')}`:'')
     : shown.map(([k,l])=>{
     const items=L.filter(t=>t.g===k).sort(byDue);if(!items.length)return '';
     const head=k==='over'
       ?`<span class="gmeta">最久 ${overTotal()} · ${dgNight()?'每晚':'每天'} ${S.digestAt} 点名，不逐个弹</span>`
       :k==='none'?`<span class="gmeta">不排自动提醒</span>`:'';
     return `<div class="gtitle ${k==='over'?'red':k==='today'?'amber':''}">${l}<span class="n">${items.length}</span>${head}</div>
       ${items.map(rowHTML).join('')}`;
   }).join('')}
   ${L.length?'':'<div class="nextline"><span>空着。</span></div>'}`;
}

/* ---------- 备忘：只留记录，不进今天、不提醒 ---------- */
function keepRowHTML(k){
  const editing=keepEditId===k.id;
  return `<div class="keep-row${editing?' editing':''}" data-keep-item="${k.id}">
    <div class="keep-head"><b class="keep-t">${escapeHTML(k.title)}</b>
      <span class="keep-meta">${escapeHTML(k.src)} · ${keepAgo(k.at)}收到</span></div>
    <div class="keep-snip">${escapeHTML(k.snip)}</div>
    ${editing?`<div class="keep-edit">
      <label class="flabel" for="k-title-${k.id}">任务名称</label>
      <input class="field" id="k-title-${k.id}" data-keep-title="${k.id}" value="${escapeHTML(k.title)}">
      <label class="flabel gap">截止时间 <b>（不填就先进「没有截止时间」）</b></label>
      ${whenFieldHTML({id:`k-due-${k.id}`,mode:'due',ph:'说一句：明晚八点 / 周五 17:30',attrs:`data-keep-due="${k.id}"`})}
      <div class="keep-acts" style="margin-top:12px">
        <button class="pri" data-keep-save="${k.id}">变成任务</button>
        <button data-keep-cancel>取消</button>
      </div>
    </div>`:`<div class="keep-acts">
      <button data-keep-task="${k.id}">变成任务</button>
      <button data-keep-origin="${k.id}">看原文</button>
      <button class="kdel" data-keep-del="${k.id}">删掉</button>
    </div>`}
  </div>`;
}

function paintKeep(m){
  const q=keepQ.trim().toLowerCase();
  const matched=q?KEEP.filter(k=>(k.title+k.snip+k.src).toLowerCase().includes(q)):KEEP;
  const recent=matched.filter(k=>KEEP_BASE-k.at<KEEP_TTL);
  const old=matched.filter(k=>KEEP_BASE-k.at>=KEEP_TTL);
  m.innerHTML=`<div class="vhead">
    <div class="vhead-row"><h1>备忘<span>${KEEP.length} 条 · 不进今天</span></h1>
      <button class="pri" data-keep-add>＋ 记一条</button></div>
  </div>
    <div class="keep-filter"><input class="field" id="keepQ" data-keep-q placeholder="搜备忘：考试范围、闭馆、补办…" value="${escapeHTML(keepQ)}" aria-label="搜索备忘的内容"></div>
    ${KEEP.length?'':`<div class="nextline"><span>空的。收到、但不用动手的通知，点右上角「＋ 记一条」放这儿，或从「待处理」里点「留着备忘」。</span></div>`}
    ${q&&!matched.length?`<div class="nextline"><span>「${escapeHTML(keepQ)}」没搜到。换个词，或者它可能已经变成任务了。</span></div>`:''}
    ${recent.length?`<div class="gtitle" style="margin-bottom:9px">最近 30 天<span class="n">${recent.length}</span></div>`+recent.map(keepRowHTML).join(''):''}
    ${old.length?`<details class="keep-old"><summary>更早的 ${old.length} 条已经沉底，搜得到 <b>展开</b></summary>${old.map(keepRowHTML).join('')}</details>`:''}
    `;
}
function openKeepAdd(){
  $('#keepAddText').value='';$('#keepAddParsed').innerHTML='';
  $('#keepAddModal').classList.add('on');
  setTimeout(()=>$('#keepAddText').focus(),40);
}
function paintKeepAddParsed(){
  const el=$('#keepAddParsed');if(!el)return;
  const v=$('#keepAddText').value.trim();
  if(!v){el.innerHTML='';return}
  const title=keepTitle(v);
  el.innerHTML=`<span class="pchip">标题<b>${escapeHTML(title)}</b></span>`
    +`<span class="pchip">记为备忘<b>不进今天 · 不提醒</b></span>`;
}
function submitKeep(){
  const raw=$('#keepAddText').value.trim();
  if(!raw){toast('写一句要留底的内容就行：图书馆 11/25 起 22:00 闭馆');$('#keepAddText').focus();return}
  const rec={id:'k'+(++keepSeq),title:keepTitle(raw),src:'手动记的',
    snip:raw.replace(/\s+/g,' ').trim().slice(0,64),raw,at:KEEP_BASE};
  KEEP.unshift(rec);
  $('#keepAddModal').classList.remove('on');
  if(S.view!=='keep')S.view='keep';
  paint();paintRail();
  toast(`已记进备忘「${rec.title}」· 不进今天，也不提醒`,
    ()=>{const i=KEEP.indexOf(rec);if(i>=0)KEEP.splice(i,1);paint();paintRail()});
}
$('#keepAddText').addEventListener('input',paintKeepAddParsed);
$('#keepAddOk').onclick=submitKeep;
$('#keepAddCancel').onclick=()=>$('#keepAddModal').classList.remove('on');
$('#keepAddModal').addEventListener('click',e=>{if(e.target===e.currentTarget)$('#keepAddModal').classList.remove('on')});

/* ---------- 待确认：勾完 ≠ 交到了 ---------- */
let curConfId=null,confDraft={ch:'',shot:'',shotSrc:''},DELIVER=[];
function shotBlock(c){
  return c.shot
    ?`<div class="shot-have">${c.shotSrc?`<img src="${c.shotSrc}" alt="提交截图">`:`<i>截图</i>`}<b>${escapeHTML(c.shot)}</b>
       <button class="shot-x" type="button" data-cf-shot-del="${c.id}" aria-label="移除这张截图">×</button></div>`
    :`<label class="shot-drop" for="cf-file-${c.id}">＋ 贴一张</label>
      <input class="hide" type="file" accept="image/*" id="cf-file-${c.id}" data-cf-file="${c.id}" aria-label="选一张提交截图">`;
}
/* 列表行：只放能一眼判断的三样 —— 标题、交给谁 + 渠道、等多久 */
function confItemHTML(c){
  const tag={wait:['wait','等你确认'],ok:['ok','对方收到了'],back:['back','被退回了']}[c.state];
  const line=`${escapeHTML(c.doneAt)} · 已等 ${c.waited} 天`;
  return `<div class="cf-item ${c.state}" data-cf-open="${c.id}" role="button" tabindex="0" aria-label="${escapeHTML(c.title)}，${tag[1]}">
    <span class="cf-dot"></span>
    <div class="cf-main"><b>${escapeHTML(c.title)}</b><span class="cf-line">${line}</span></div>
    <span class="cf-tag ${tag[0]}">${tag[1]}</span>
    <span class="cf-arrow">›</span>
  </div>`;
}
/* 详情页：字段移到这里，列表上不再铺输入框 */
function confDrawerHTML(c){
  const tag={wait:['amber','等你确认'],ok:['brand','对方收到了'],back:['red','被退回了']}[c.state];
  const left=Math.max(0,CONF_TTL-c.waited);
  const actions=c.state==='wait'
    ?`<button class="pri" data-cf-ok="${c.id}">对方收到了</button><button data-cf-back="${c.id}">被退回了</button>`
    :c.state==='back'
      ?`<button class="pri" data-cf-again="${c.id}">再交一次</button>`
      :`<button data-cf-undo="${c.id}">撤回待确认</button>`;
  return `<div class="d-hero">
    <div class="d-eyebrow">待确认<span class="dotline"></span><span>勾掉之后这一段</span></div>
    <h2 class="d-title">${escapeHTML(c.title)}</h2>
    <div class="d-tags">
      <span class="tg ${tag[0]}">${tag[1]}</span>
      <span class="tg grey">原截止 ${escapeHTML(c.due)}</span>
      <span class="tg grey">${escapeHTML(c.doneAt)}勾掉</span>
      ${c.state==='wait'&&left?`<span class="tg grey">再过 ${left} 天自动归档</span>`:''}
    </div>
    ${c.state==='back'?`<div class="nextline" style="margin-top:12px"><span>对方没收到 —— 这件事已经放回「今天」，原截止时间没改，不用重新记一遍。</span></div>`:''}
  </div>

  <div class="d-sec" data-tone="amber">
    <div class="sec-h"><span class="ico">⇥</span><h4>交付</h4></div>
    <div class="sec-b">
      <label class="flabel" for="cf-to-${c.id}">交给谁</label>
      <input class="field" id="cf-to-${c.id}" data-cf-to="${c.id}" value="${escapeHTML(c.to)}" placeholder="老师 / 班委 / 助教（可不填）">
      <label class="flabel gap" for="cf-ch-${c.id}">怎么交</label>
      <input class="field" id="cf-ch-${c.id}" data-cf-ch-in="${c.id}" value="${escapeHTML(c.ch)}" placeholder="说一句：在线提交 / 纸质 / 群文件（可不填）">
      <div class="flabel gap">截图为证</div>
      ${shotBlock(c)}
      <label class="flabel gap" for="cf-note-${c.id}">备注 <b>· 可不填</b></label>
      <textarea class="field" id="cf-note-${c.id}" rows="2" data-cf-note="${c.id}" placeholder="放哪、什么要求——归不进上面各框的留这儿">${escapeHTML(c.note)}</textarea>
      <div class="cf-save-row"><span class="cf-saved" id="cf-saved-${c.id}">✓ 已记下</span></div>
      <label class="flabel gap" for="cf-add-${c.id}">补一句 <b>· 说人话，系统自动归到上面的框</b></label>
      <div class="when">
        <input class="field when-in" id="cf-add-${c.id}" data-cf-add="${c.id}" type="text" placeholder="交给谁、怎么交、什么要求" autocomplete="off">
        <button class="when-go" type="button" data-cf-add-go="${c.id}">记下</button>
      </div>
    </div>
  </div>

  <div class="d-sec" data-tone="brand">
    <div class="sec-h"><span class="ico">✓</span><h4>结果</h4></div>
    <div class="sec-b">
      <div style="display:flex;gap:8px;flex-wrap:wrap">${actions}</div>
    </div>
  </div>`;
}
function applyCfAdd(c, text){
  text = String(text||'').trim();
  if(!text) return;
  let rest = text;
  const chRules = [['在线提交',['在线提交','学习通','雨课堂']],['纸质',['纸质','打印']],['群文件',['群文件']],['当面',['当面']],['发消息',['发消息','私聊']]];
  for(const [v, keys] of chRules){
    const hit = keys.find(k=>rest.includes(k));
    if(hit){ c.ch=v; rest = rest.split(hit).join(''); break; }
  }
  const m=/(?:交给|发给)([^，。；、\s]{1,8})/.exec(text);
  if(m){ c.to=m[1]; rest = rest.split(m[0]).join(''); }
  rest = rest.replace(/^[，。；、\s]+/,'').replace(/[，。；、\s]+$/,'').trim();
  if(rest) c.note = (c.note ? c.note + '\n' : '') + rest;
}
document.addEventListener('click',e=>{
  const go=e.target.closest('[data-cf-add-go]');
  if(!go)return;
  e.stopPropagation();
  const c=CONF.find(x=>x.id===go.dataset.cfAddGo);
  if(!c)return;
  const inp=$('#cf-add-'+c.id);
  applyCfAdd(c, inp?inp.value:'');
  if(inp)inp.value='';
  refreshConfDrawer(false);
});
document.addEventListener('keydown',e=>{
  if(e.key!=='Enter')return;
  const inp=e.target.closest('[data-cf-add]');
  if(!inp)return;
  e.preventDefault();
  const c=CONF.find(x=>x.id===inp.dataset.cfAdd);
  if(!c)return;
  applyCfAdd(c, inp.value);
  inp.value='';
  refreshConfDrawer(false);
});
function openConfDrawer(id){
  const c=CONF.find(x=>x.id===id);if(!c)return;
  curConfId=id;curDrawerId=null;curDrawerKid=null;
  const d=$('#drawer');
  d.innerHTML=`<button class="d-x" id="dX" aria-label="关闭">×</button>`+confDrawerHTML(c);
  d.classList.add('on');$('#mask').classList.add('on');d.scrollTop=0;
  $('#dX').onclick=closeDrawer;
}
function refreshConfDrawer(keepTop){
  if(curConfId==null)return;
  const c=CONF.find(x=>x.id===curConfId);
  if(!c){closeDrawer();paint();return}
  const d=$('#drawer');const top=keepTop===false?0:d.scrollTop;
  d.innerHTML=`<button class="d-x" id="dX" aria-label="关闭">×</button>`+confDrawerHTML(c);
  d.scrollTop=top;$('#dX').onclick=closeDrawer;
}
/* 完成后的一条询问：交给谁了？点个渠道就记进去，不点也没关系 */
function queueDeliver(t){
  if(DELIVER.some(x=>x.id===t.id))return;
  DELIVER.push({id:t.id,title:t.title,due:t.due||'无截止时间'});
  paintDeliver();
}
function paintDeliver(){
  const bar=$('#deliverBar');
  if(!DELIVER.length){bar.classList.remove('on');bar.innerHTML='';document.body.classList.remove('has-deliver');return}
  const cur=DELIVER[0];
  bar.innerHTML=`<div class="dv-t">已完成 <b>${escapeHTML(cur.title)}</b>${DELIVER.length>1?`，另有 ${DELIVER.length-1} 件待定`:''}<br>
      是否记入「待确认」？</div>
    <div class="dv-ch">
      <button class="pri" type="button" data-dv-yes>是</button>
      <button class="dv-no" type="button" data-dv-skip>否</button>
      <button class="dv-fix" type="button" data-dv-undo="${cur.id}">点错了</button></div>`;
  bar.classList.add('on');document.body.classList.add('has-deliver');
}
/* 手动记一笔：一句话说清，AI 拆成 什么事/交给谁/怎么交/备注 */
function parseConfSay(raw){
  const text=String(raw||'').trim();
  if(!text)return null;
  let rest=text;
  const out={title:'',to:'',ch:'',note:''};
  const chRules=[['在线提交',['在线提交','学习通','雨课堂']],['纸质',['纸质','打印']],['群文件',['群文件']],['当面',['当面']],['发消息',['发消息','私聊']]];
  for(const [v,keys] of chRules){const hit=keys.find(k=>rest.includes(k));if(hit){out.ch=v;rest=rest.split(hit).join('');break;}}
  const tm=/(?:交给|发给|给)([^，,。；;、\s]{1,10})/.exec(text);
  if(tm){out.to=tm[1];rest=rest.split(tm[0]).join('');}
  rest=rest.replace(/[，,；;、]+/g,' ').replace(/\s+/g,' ').trim();
  rest=rest.replace(/^(?:已经)?(?:交了|提交了|报了|交|提交|完成了|完成|做了|做)+/,'').trim();
  const segs=rest.split(' ').filter(Boolean);
  out.title=(segs.shift()||text);
  out.note=segs.join(' ').trim();
  return out;
}
function paintConfAddParsed(){
  const el=$('#cfAddParsed');if(!el)return;
  const v=$('#cfAddSay').value.trim();
  if(!v){el.innerHTML='';return}
  const r=parseConfSay(v);
  if(!r||!r.title){el.innerHTML=`<span class="pchip miss">没听懂 · 试试「交了物理实验报告，交给李老师，纸质」</span>`;return}
  let html=`<span class="pchip">什么事<b>${escapeHTML(r.title)}</b></span>`;
  if(r.to)html+=`<span class="pchip">交给谁<b>${escapeHTML(r.to)}</b></span>`;
  if(r.ch)html+=`<span class="pchip">怎么交<b>${escapeHTML(r.ch)}</b></span>`;
  if(r.note)html+=`<span class="pchip">备注<b>${escapeHTML(r.note)}</b></span>`;
  el.innerHTML=html;
}
function paintConfAddShot(){
  const el=$('#cfAddShot');if(!el)return;
  el.innerHTML=confDraft.shot
    ?`<div class="shot-have">${confDraft.shotSrc?`<img src="${confDraft.shotSrc}" alt="提交截图">`:`<i>截图</i>`}<b>${escapeHTML(confDraft.shot)}</b>
       <button class="shot-x" type="button" data-cfadd-shotdel aria-label="移除这张截图">×</button></div>`
    :`<label class="shot-drop" for="cfAddFile">＋ 贴一张截图</label>`;
}
function openConfAdd(){
  confDraft={ch:'',shot:'',shotSrc:''};
  $('#cfAddSay').value='';$('#cfAddParsed').innerHTML='';
  paintConfAddShot();
  $('#confAddModal').classList.add('on');setTimeout(()=>$('#cfAddSay').focus(),40);
}
async function submitConfAdd(){
  const raw=$('#cfAddSay').value.trim();
  if(!raw){toast('说一句就行：交了物理实验报告，交给李老师，纸质');$('#cfAddSay').focus();return}
  const r=parseConfSay(raw);
  if(!r||!r.title){toast('没听懂，试试「交了物理实验报告，交给李老师，纸质」');return}
  const rec={id:'c'+(++confSeq),title:r.title,src:'手动记的',due:'没记',doneAt:'刚刚',waited:0,state:'wait',
    to:r.to||'',ch:r.ch||'',shot:confDraft.shot,shotSrc:confDraft.shotSrc,note:r.note||''};
  CONF.unshift(rec);
  $('#confAddModal').classList.remove('on');
  if(S.view!=='confirm')S.view='confirm';
  paint();paintRail();
  try{
    const saved=await window.DDG.post('/api/conf',{
      title:rec.title,due:rec.due,to:rec.to,ch:rec.ch,note:rec.note,
      shot:rec.shot,shotSrc:rec.shotSrc,src:rec.src,doneAt:rec.doneAt,
    });
    if(saved&&saved.item&&saved.item.id)rec.id=saved.item.id;
    if(saved&&saved.item&&saved.item.createdAt)rec.createdAt=saved.item.createdAt;
  }catch(e){
    CONF.splice(CONF.indexOf(rec),1);paint();paintRail();
    toast('没存上：'+e.message);
    return;
  }
  toast(`已记下「${r.title}」`,()=>{
    CONF.splice(CONF.indexOf(rec),1);paint();paintRail();
    window.DDG.post('/api/conf',{del:rec.id}).catch(()=>{});
  });
}
function paintConfirm(m){
  const wait=CONF.filter(c=>c.state==='wait'),back=CONF.filter(c=>c.state==='back'),ok=CONF.filter(c=>c.state==='ok');
  const avg=CONF.length?(CONF.reduce((a,c)=>a+c.waited,0)/CONF.length).toFixed(1):'0';
  m.innerHTML=`<div class="vhead">
    <div class="vhead-row"><h1>待确认<span>${wait.length} 条还在等</span></h1>
      <button class="pri" data-conf-add>＋ 记一笔</button></div>
    </div>
    <div class="recap">
      <span class="lab">现在</span>
      <span>等你确认 <b>${wait.length}</b></span>
      <span>对方收到 <b>${ok.length}</b></span>
      <span>被退回 <b>${back.length}</b></span>
      <span>平均确认 <b>${avg}</b> 天</span>
    </div>
    ${back.length?`<div class="gtitle red">被退回了<span class="n">${back.length}</span></div>`+back.map(confItemHTML).join(''):''}
    ${wait.length?`<div class="gtitle amber">等你确认<span class="n">${wait.length}</span></div>`+wait.map(confItemHTML).join(''):''}
    ${ok.length?`<details class="keep-old"><summary>应该没事了 ${ok.length} 条 · <b>展开</b></summary>${ok.map(confItemHTML).join('')}</details>`:''}
    ${CONF.length?'':`<div class="nextline"><span>空着。点右上角「＋ 记一笔」，或者勾掉一件已经交出去的任务，都会先落到这儿。</span></div>`}
    `;
}

/* ---------- 习惯 ---------- */
let habSeq=10;
let HABITS=[
  {id:'h1', name:'背 30 个单词', period:'每天', time:'21:30', weekday:'', streak:6, done:false},
  {id:'h2', name:'跑步 2 公里', period:'每天', time:'18:00', weekday:'', streak:0, done:false},
  {id:'h3', name:'交实验报告', period:'每周', time:'17:00', weekday:'五', streak:3, done:false},
  {id:'h4', name:'整理错题本', period:'每周', time:'20:00', weekday:'', streak:1, done:false},
];
/* 一句话记一条习惯：从口语里读「频率（每天/每周X）+ 几点 + 做什么」，读不出就明说没听懂 */
function parseHabit(raw){
  const s=String(raw||'').replace(/\s+/g,'').trim();
  if(!s)return null;
  let period='每天',weekday='',time='',name=s,m;
  if(m=/(?:每|逢)(?:周|星期|礼拜)([一二三四五六日天])/.exec(s)){
    period='每周';weekday=m[1];name=s.replace(m[0],'');
  }else if(/(?:每|逢)(?:周|星期|礼拜)/.test(s)){
    period='每周';name=s.replace(/(?:每|逢)(?:周|星期|礼拜)/,'');
  }else{
    period='每天';name=s.replace(/每(天|日)/,'');
  }
  let h=null,mi=0,tm;
  if(tm=/(\d{1,2})\s*[:：点时]\s*(\d{1,2})?/.exec(s)){h=+tm[1];mi=tm[2]?+tm[2]:0;name=name.replace(tm[0],'');}
  else if(tm=/([一二两三四五六七八九十]+)\s*点\s*(半|[一二三四五六七八九十]+)?\s*分?/.exec(s)){
    h=cnNum(tm[1]);mi=!tm[2]?0:tm[2]==='半'?30:cnNum(tm[2]);name=name.replace(tm[0],'');
  }
  if(h!=null){
    if(h<12&&/下午|晚上|傍晚|夜/.test(s))h+=12;
    if(h===12&&/凌晨/.test(s))h=0;
    if(h>=0&&h<=23&&mi>=0&&mi<=59)time=pad2(h)+':'+pad2(mi);
  }
  name=name.replace(/^(?:早上|上午|中午|下午|晚上|傍晚|凌晨|夜里|每天|每日|天天|每|逢|的|个|点|分|半|钟)+/g,'').replace(/\s+/g,'').trim();
  if(!name)name=s;
  return {name,period,weekday,time,ok:!!name};
}
function habitMeta(x){
  const t=x.time?(' '+x.time):'';
  if(x.period==='每天')return `每天${t} · ${x.streak?`连续 <b>${x.streak}</b> 天`:'从今天开始'}`;
  return `每周${x.weekday||''}${t} · ${x.streak?`连续 <b>${x.streak}</b> 周`:'从本周开始'}`;
}
function habitBtn(x){
  if(x.period==='每天')return x.done?'今天已打卡 ✓':'今天做了';
  return x.done?'本周已打卡 ✓':'本周打卡';
}
function habitCardHTML(x){
  const dots=Array.from({length:7},(_,i)=>`<i class="${i<Math.min(x.streak,7)?'on':''}"></i>`).join('');
  return `<div class="habit">
    <div class="ht"><div class="htt">${escapeHTML(x.name)}</div><div class="hm">${habitMeta(x)}</div></div>
    <div class="dots" aria-hidden="true">${dots}</div>
    <button class="hchk" data-habit-check="${x.id}">${habitBtn(x)}</button>
  </div>`;
}
function paintHabit(m){
  const day=HABITS.filter(x=>x.period==='每天');
  const week=HABITS.filter(x=>x.period==='每周');
  const col=list=>list.map(habitCardHTML).join('')||`<div class="hintfoot" style="margin:2px 0 0">这一栏还没有，点右上角「＋ 记一条」加一个。</div>`;
  const body=HABITS.length
    ? `<div class="hcols"><div><div class="gtitle amber">每天<span class="n">${day.length}</span></div>${col(day)}</div><div><div class="gtitle">每周<span class="n">${week.length}</span></div>${col(week)}</div></div>`
    : `<div class="nextline"><span>还没有习惯。点右上角「＋ 记一条」，说一句「每天早上七点跑步」就行。</span></div>`;
  m.innerHTML=`<div class="vhead"><div class="vhead-row"><h1>习惯<span>每天 ${day.length} · 每周 ${week.length}</span></h1>
      <button class="pri" data-habit-add>＋ 记一条</button></div></div>${body}`;
}
function openHabitAdd(){
  $('#habitAddSay').value='';$('#habitAddParsed').innerHTML='';
  $('#habitAddModal').classList.add('on');
  setTimeout(()=>$('#habitAddSay').focus(),40);
}
function paintHabitParsed(){
  const el=$('#habitAddParsed');if(!el)return;
  const v=$('#habitAddSay').value.trim();
  if(!v){el.innerHTML='';return}
  const r=parseHabit(v);
  const meta=r.period==='每天'?`每天 ${r.time||'—'}`:`每周${r.weekday||''} ${r.time||'—'}`;
  el.innerHTML=`<span class="pchip">习惯<b>${escapeHTML(r.name)}</b></span>`
    +`<span class="pchip">频率<b>${escapeHTML(meta)}</b></span>`;
}
function submitHabit(){
  const raw=$('#habitAddSay').value.trim();
  if(!raw){toast('说一句就行：每天早上七点跑步');$('#habitAddSay').focus();return}
  const r=parseHabit(raw);
  if(!r||!r.name){toast('没听懂，试试「每天早上七点跑步」「每周五交实验报告」');return}
  const rec={id:'h'+(++habSeq),name:r.name,period:r.period,time:r.time,weekday:r.weekday,streak:0,done:false};
  HABITS.push(rec);
  $('#habitAddModal').classList.remove('on');
  S.view='habit';paint();paintRail();
  toast(`记下了习惯「${r.name}」· ${r.period}${r.time?' '+r.time:''}`,
    ()=>{const i=HABITS.indexOf(rec);if(i>=0)HABITS.splice(i,1);paint();paintRail()});
}
function toggleHabit(id){
  const x=HABITS.find(h=>h.id===id);if(!x)return;
  x.done=!x.done;
  x.streak=Math.max(0,x.streak+(x.done?1:-1));
  paint();paintRail();
  if(x.done)toast(`「${x.name}」打卡成功 · 连续 ${x.streak} ${x.period==='每天'?'天':'周'}`);
}
$('#habitAddSay').addEventListener('input',paintHabitParsed);
$('#habitAddSay').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();submitHabit()}});
$('#habitAddOk').onclick=()=>submitHabit();
$('#habitAddCancel').onclick=()=>$('#habitAddModal').classList.remove('on');
$('#habitAddModal').addEventListener('click',e=>{if(e.target===e.currentTarget)$('#habitAddModal').classList.remove('on')});
document.addEventListener('click',e=>{
  if(e.target.closest('[data-habit-add]')){openHabitAdd();return}
  const hc=e.target.closest('[data-habit-check]');
  if(hc){toggleHabit(hc.getAttribute('data-habit-check'));return}
});

/* ---------- 已完成 ---------- */
const DONELIST=[['交物理实验报告','今天 11:20'],['回复辅导员登记表','今天 09:05'],['高数第三章作业','昨天 22:41'],['英语 Unit 3 测试','昨天 18:02'],['打印实验数据','11/18 15:30'],['借实验楼钥匙','11/18 10:12']];
function paintDone(m){
  const d=(t,w,id)=>`<div class="drow"><span class="ck">✓</span><span class="dt">${t}</span><span class="dw num">${w}</span>${id!=null?`<button title="撤回成待办" aria-label="撤回" data-undone="${id}">↺</button>`:''}</div>`;
  m.innerHTML=`<div class="vhead"><h1>已完成</h1></div>
   <div class="recap">
     <span class="lab">本周复盘</span>
     <span>完成 <b>${window.DDG?window.DDG.stats.n:DONELIST.length}</b> 件</span>
     <span>平均提前 <b>${window.DDG&&window.DDG.stats.early!=null?window.DDG.stats.early:'—'}</b> 小时</span>
   </div>
   <div class="pane"><h3>最近 50 条<button id="purgeDone" style="color:var(--faint)">清除全部</button></h3>
   ${DONELIST.map(([t,w,id])=>d(t,w,id)).join('')}</div>`;
  const p=$('#purgeDone');
  if(p){let armed=false;
    p.onclick=()=>{
      if(!armed){armed=true;p.textContent='确认清除？再点一次';p.style.color='var(--red)';
        setTimeout(()=>{if(armed){armed=false;p.textContent='清除全部';p.style.color='var(--faint)'}},4000);return}
      armed=false;p.textContent='清除全部';p.style.color='var(--faint)';fetch('/api/purge-done',{method:'POST'}).then(r=>r.json()).then(()=>DDG.reload()).catch(e=>toast(e.message));
    };}
}

/* ---------- 回收站 ---------- */
function trashAgo(at){
  if(!at)return '时间未知';
  const m=Math.floor((T_NOW-at)/6e4);
  if(m<1)return '刚刚';
  if(m<60)return m+' 分钟前';
  const h=Math.floor(m/60);
  if(h<24)return h+' 小时前';
  return Math.floor(h/24)+' 天前';
}
function paintTrash(m){
  const rows=S.trash.slice().sort((a,b)=>b.at-a.at).map(({t,at})=>{
    const left=at?Math.max(0,30-Math.floor((T_NOW-at)/864e5)):null;
    return `<div class="trow">
      <div class="tmain"><b>${escapeHTML(t.title)}</b>
        <span class="tmeta">${trashAgo(at)}删的 · ${left==null?'删除时间未知':`还剩 ${left} 天`}</span></div>
      <button data-restore="${t.id}">恢复</button></div>`;
  }).join('');
  m.innerHTML=`<div class="vhead"><h1>回收站</h1></div>
   ${rows?`<div class="pane"><h3>${S.trash.length} 条 · 留 30 天<button id="purgeTrash" style="color:var(--faint)">一键清除</button></h3>${rows}</div>`
   :`<div class="nextline"><span>空着。删掉的任务会先来这里，30 天后自动清掉。</span></div>`}`;
  const p=$('#purgeTrash');
  if(p){
    let armed=false;
    p.onclick=()=>{
      if(!armed){
        armed=true;p.textContent='确认清除？再点一次';p.style.color='var(--red)';
        setTimeout(()=>{if(armed){armed=false;p.textContent='一键清除';p.style.color='var(--faint)'}},4000);
        return;
      }
      armed=false;p.disabled=true;p.textContent='清除中…';
      fetch('/api/purge-trash',{method:'POST'})
        .then(r=>r.json())
        .then(r=>{if(!r.ok)throw new Error(r.message||'清除失败');return DDG.reload()})
        .then(()=>toast('回收站已清空'))
        .catch(e=>{p.disabled=false;p.textContent='一键清除';p.style.color='var(--faint)';toast(e.message)});
    };
  }
}

/* ---------- 搜索结果 ---------- */
function paintSearch(m){
  const q=S.q.trim().toLowerCase();
  const hit=T.filter(t=>!S.gone.has(t.id)&&(t.title+t.sub+t.src+t.snip).toLowerCase().includes(q));
  const kept=KEEP.filter(k=>(k.title+k.snip+k.src+k.raw).toLowerCase().includes(q));
  const n=hit.length+kept.length;
  m.innerHTML=`<div class="vhead"><h1>「${escapeHTML(S.q)}」<span>${n} 条</span></h1>
    </div>
    ${hit.length?hit.map(rowHTML).join(''):''}
    ${kept.length?`<div class="gtitle" style="margin:${hit.length?'22px':'2px'} 0 9px">备忘<span class="n">${kept.length}</span></div>`+kept.map(keepRowHTML).join(''):''}
    ${n?'':`<div class="nextline"><span>没搜到。换个词，或者它已经完成了。</span></div>`}`;
}

/* ---------- 右栏 ---------- */
const HEALTH={
  ok:{cls:'',txt:'● <b>监听中</b>'},
  warn:{cls:'warn',txt:'● <b>有积压</b>'},
  bad:{cls:'bad',txt:'● <b>离线</b>'}
};

/* 剪贴板监听：真开关。状态来自 /api/settings（capture / running / queued），开关写 capture */
const CAP={capture:true,running:true,queued:0,intervalMinutes:30};
function paintCapMeta(){
  const meta=$('#capMeta'),st=$('#capState'),btn=$('#capToggle');
  if(!meta)return;
  const off=CAP.capture===false,dead=!off&&!CAP.running;
  meta.textContent=off?'已暂停 · 不抄':dead?'没在跑':'监听中';
  meta.classList.toggle('warn',off);
  meta.classList.toggle('bad',dead);
  st.textContent=off?'已暂停':dead?'捕获器掉线了':'监听中';
  st.className=off?'warn':dead?'bad':'ok';
  btn.textContent=off?'开始监听':dead?'重新拉起':'暂停监听';
  btn.classList.toggle('on',off);
  const q=$('#capQueued'),iv=$('#capInterval');
  if(q)q.textContent=`${CAP.queued||0} 条`;
  if(iv)iv.textContent='复制后即时（几秒内）';
}
async function paintCapSetting(){
  try{Object.assign(CAP,await window.DDG.get('/api/settings'))}catch(e){}
  paintCapMeta();
  try{paintRail()}catch(e){}
}
$('#capToggle').onclick=async()=>{
  const btn=$('#capToggle'),target=CAP.capture===false;
  btn.disabled=true;
  try{
    Object.assign(CAP,await window.DDG.post('/api/settings',{capture:target}));
    toast(target?'剪贴板监听已打开，开始抄了':'剪贴板监听已暂停，新复制的不会进队列');
  }catch(err){toast(err.message)}
  btn.disabled=false;
  paintCapMeta();paintRail();
};
function paintRail(){
  const paused=CAP.capture===false;
  const h=paused?{cls:'warn',txt:'● <b>已暂停</b>'}:HEALTH[S.health];
  $('#liveBtn').className='live '+h.cls;
  $('#liveBtn').innerHTML=h.txt;
  const sup=[...S.supInfo.entries()].filter(([k,st])=>{
    const id=Number(String(k).split(':')[0]);
    return st&&st.exists&&!S.gone.has(id)&&T.some(t=>t.id===id);
  });
  $('#supList').innerHTML=sup.length
    ?sup.map(([k,st])=>{
      const t=T.find(x=>x.id===Number(k))||{title:'这条任务'};
      return `<div class="drow"><span class="dt">${escapeHTML(t.title)}</span><span class="dw">${escapeHTML(st.name||st.email||'等邀请')}</span>
        <button data-unsub="${k}" title="撤销监督">撤销</button></div>`;
    }).join('')
    :`<div class="mini" style="margin-top:0">还没有。</div>`;
  if(typeof supList==='function'&&Date.now()-supAllAt>20000)loadSupAll();

  const L=live();
  $('#nToday').textContent=L.filter(t=>t.g==='over'||t.g==='today').length;
  $('#nAll').textContent=L.length;

  /* 今天的进度：已完成 / 今天该清的总数；条上只分绿（已完成）与灰（还没到点的），逾期不占条 */
  const todayL=L.filter(t=>t.g==='over'||t.g==='today');
  // 已完成的任务已经不在 T 里了，所以要用后端给的「今天完成数」
  const doneToday=(window.DDG&&window.DDG.stats&&window.DDG.stats.todayN!=null)
    ? window.DDG.stats.todayN
    : T.filter(t=>S.done.has(t.id)&&(t.g==='over'||t.g==='today')).length;
  const leftN=todayL.length,overN=todayL.filter(t=>t.g==='over').length,total=doneToday+leftN;
  const w=n=>total?n/total*100:0;
  $('#kvDone').textContent=doneToday;
  $('#kvTotal').textContent=`/ ${total} 件`;
  $('#kvPct').textContent=total?Math.round(doneToday/total*100)+'%':'—';
  $('#progBar').innerHTML=[['p-done',doneToday],['p-todo',leftN]]
    .filter(([,n])=>n>0).map(([c,n])=>`<i class="${c}" style="width:${w(n)}%"></i>`).join('');
  $('#progToggle').innerHTML=leftN
    ?`还剩 <b>${leftN}</b> 件${overN?` · <b class="r">${overN}</b> 件逾期`:' · 都还没到点'}`
    :'今天的都清完了，没有欠账';
  const nxT=[...todayL].filter(t=>t.g==='today').sort(byDue)[0];
  const nxO=[...todayL].filter(t=>t.g==='over').sort(byDue)[0];
  $('#progNext').innerHTML=nxT
    ?`下一件 <b>${escapeHTML(nxT.due.replace('今天 ',''))}</b> · ${escapeHTML(nxT.title)}`
    :nxO?`最该补的：<b class="r">${escapeHTML(nxO.title)}</b>`:'';
}

/* ---------- 抽屉 ---------- */
/* ================= 详情页：大任务 / 小任务 两种 ================= */

/* ---------- 人话时间：截止点一下就定，不用翻日历 ---------- */
const T_NOW=Date.now();
const DUE_HUMAN=[['tonight','今晚'],['tomorrowpm','明天下午'],['tomorroweve','明晚'],['thisweek','这周内'],['nextmon','下周一'],['none','无截止']];
const dueChipsHTML=()=>DUE_HUMAN.map(x=>`<button type="button" data-due-in="${x[0]}">${x[1]}</button>`).join('');
const dueInputValue=t=>{const ms=dueMs(t);if(!isFinite(ms))return '';
  const d=new Date(ms);return `${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`};
function humanDueMs(k){
  const n=new Date(T_NOW),y=n.getFullYear(),mo=n.getMonth(),dd=n.getDate(),dow=n.getDay();
  const at=(add,h,mi)=>+new Date(y,mo,dd+add,h,mi,0,0);
  if(k==='tonight')return at(0,20,0);
  if(k==='tomorrowpm')return at(1,14,0);
  if(k==='tomorroweve')return at(1,23,59);
  if(k==='thisweek')return at((7-dow)%7,23,59);
  if(k==='nextmon'){let a=(1-dow+7)%7;if(!a)a=7;return at(a,23,59)}
  return null;
}
function relFromNow(ms){
  const diff=ms-T_NOW;
  if(diff<0){const a=-diff,dd=Math.floor(a/864e5),hh=Math.floor(a%864e5/36e5);
    return '已逾期 '+(dd?dd+' 天'+(hh?' '+hh+' 小时':''):hh+' 小时')}
  if(diff<36e5)return '还剩 '+Math.max(1,Math.round(diff/6e4))+' 分钟';
  if(diff<864e5)return '还剩 '+Math.round(diff/36e5)+' 小时';
  return '还剩 '+Math.round(diff/864e5)+' 天';
}
function putDue(t,ms){
  if(ms==null||!isFinite(ms)){t.due='无截止时间';t.rel='刚记下';t.g='none';delete t.age;return}
  const d=new Date(ms);
  t.due=`${d.getMonth()+1}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const dd=Math.floor((ms-DAY0)/864e5);
  t.g=ms<T_NOW?'over':dd<=0?'today':dd===1?'tomorrow':dd<=7?'week':'later';
  t.rel=relFromNow(ms);
  if(t.g==='over'){const h=Math.round((T_NOW-ms)/36e5);t.age=h>=24?`${Math.floor(h/24)} 天 ${h%24} 小时`:`${h} 小时`}
  else delete t.age;
}
function applyDuePreset(k){
  const t=T.find(x=>x.id===curDrawerId);if(!t)return;
  const before={due:t.due,rel:t.rel,g:t.g,age:t.age};
  putDue(t,k==='none'?null:humanDueMs(k));
  paint();paintRail();openDrawer(t.id,null,curDrawerKid);
  const ms=dueMs(t),slot=document.querySelector('[data-crash-for="due"]');
  if(slot)slot.innerHTML=isFinite(ms)?crashHTML(ms):'';
  toast(k==='none'?`「${t.title}」改成没有截止了`:`「${t.title}」改到 ${t.due}，提醒和追杀时刻跟着重排`,
    ()=>{Object.assign(t,before);delete t.warn;paint();paintRail();if($('#drawer').classList.contains('on'))openDrawer(t.id,null,curDrawerKid)});
}

/* ---------- 说一句时间：所有要填时刻的地方都用这一个 ---------- */
const CN_NUM={'零':0,'一':1,'二':2,'两':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9,'十':10};
function cnNum(x){
  const s=String(x==null?'':x).trim();
  if(!s)return NaN;
  if(s==='半')return 0.5;
  if(/^\d+(\.\d+)?$/.test(s))return Number(s);
  if(s.length===1)return CN_NUM[s]!==undefined?CN_NUM[s]:NaN;
  let m;
  if(m=/^十([一二三四五六七八九])?$/.exec(s))return 10+(m[1]?CN_NUM[m[1]]:0);
  if(m=/^([一二三四五六七八九])十([一二三四五六七八九])?$/.exec(s))return CN_NUM[m[1]]*10+(m[2]?CN_NUM[m[2]]:0);
  return NaN;
}
const WHEN_WD={'一':1,'二':2,'三':3,'四':4,'五':5,'六':6,'日':0,'天':0};
/* 返回 {ok, kind:'abs'|'off', ms|offMin, phrase}；认不出来就 ok:false，绝不猜 */
function parseWhenText(raw,opt){
  opt=opt||{};
  const mode=opt.mode==='rem'?'rem':'due';
  const base=opt.base||T_NOW;
  const s=String(raw||'').replace(/\s+/g,'').trim();
  if(!s)return {ok:false};
  /* 相对量：提前两小时 / 半小时前（只对提醒节点有意义） */
  let m=/(?:提前|早)\s*([0-9一二两三四五六七八九十半]+)\s*(分钟|分|小时|钟头|天)/.exec(s)
       ||/([0-9一二两三四五六七八九十半]+)\s*(分钟|分|小时|钟头|天)\s*(?:以前|之前|前)/.exec(s);
  if(m&&mode==='rem'){
    const v=cnNum(m[1]),u=m[2];
    if(!isFinite(v))return {ok:false};
    const mins=u==='天'?v*1440:(u==='分钟'||u==='分')?v:v*60;
    return {ok:true,kind:'off',offMin:-mins,phrase:s};
  }
  /* 日期 */
  const n=new Date(base),y=n.getFullYear(),mo=n.getMonth(),dd=n.getDate();
  let day=null,weekday=false,fwd=false;
  if(m=/(这|本|下下|下)?(?:周|星期|礼拜)([一二三四五六日天])/.exec(s)){
    const tg=WHEN_WD[m[2]];
    const weeks=m[1]==='下下'?2:m[1]==='下'?1:0;
    fwd=weeks>0;
    const mon=new Date(y,mo,dd-((n.getDay()+6)%7));
    day=new Date(mon.getFullYear(),mon.getMonth(),mon.getDate()+(tg===0?6:tg-1)+weeks*7);
    weekday=true;
  }else if(/大后天/.test(s))day=new Date(y,mo,dd+3);
  else if(/后天/.test(s))day=new Date(y,mo,dd+2);
  else if(/明[天早晚上儿]/.test(s))day=new Date(y,mo,dd+1);
  else if(/今[天早晚上儿]/.test(s))day=new Date(y,mo,dd);
  else if(m=/([0-9一二两三四五六七八九十]+)\s*天\s*(?:以后|之后|后)/.exec(s)){
    const v=cnNum(m[1]);if(isFinite(v))day=new Date(y,mo,dd+v);
  }
  else if(m=/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/.exec(s))day=new Date(y,+m[1]-1,+m[2]);
  else if(m=/(\d{1,2})\s*[日号]/.exec(s))day=new Date(y,mo,+m[1]);
  /* 时刻 */
  let h=null,mi=0;
  if(m=/(\d{1,2})\s*[:：点时]\s*(\d{1,2})?\s*分?/.exec(s)){h=+m[1];mi=m[2]?+m[2]:0}
  else if(m=/([一二两三四五六七八九十]+)\s*点\s*(半|[一二三四五六七八九十]+)?\s*分?/.exec(s)){
    h=cnNum(m[1]);mi=!m[2]?0:m[2]==='半'?30:cnNum(m[2]);
  }
  if(h!=null&&h<12){
    if(/下午|傍晚/.test(s)&&!/上午/.test(s))h+=12;
    else if(/晚上|夜里|晚/.test(s)&&!/上午|中午/.test(s))h+=12;
    else if(/凌晨/.test(s)&&h===12)h=0;
  }
  if(h!=null&&(!isFinite(h)||h>23||h<0||!isFinite(mi)||mi>59))h=null;
  if(h==null){
    if(!day)return {ok:false};
    if(/早/.test(s)){h=8;mi=0}
    else if(/中午/.test(s)){h=12;mi=0}
    else if(/下午/.test(s)){h=14;mi=0}
    else if(/晚/.test(s)){h=mode==='due'?23:20;mi=mode==='due'?59:0}
    else {h=mode==='due'?23:9;mi=mode==='due'?59:0}
  }
  let target;
  if(day){
    target=new Date(day.getFullYear(),day.getMonth(),day.getDate(),h,mi,0,0);
    if(weekday&&!fwd&&+target<base)target=new Date(+target+7*864e5);
  }else{
    target=new Date(y,mo,dd,h,mi,0,0);
    if(+target<base){
      if(h<=12&&h+12<=23)target=new Date(y,mo,dd,h+12,mi,0,0);
      if(+target<base)target=new Date(y,mo,dd+1,h,mi,0,0);
    }
  }
  if(!isFinite(+target))return {ok:false};
  return {ok:true,kind:'abs',ms:+target,phrase:s};
}
/* 设置页只要「几点」：16:30 / 下午四点半 / 8 点 */
function parseHM(raw){
  let s=String(raw||'').replace(/\s+/g,'').trim();
  if(!s)return '';
  if(/^\d{3,4}$/.test(s)){const h=+s.slice(0,-2),mi=+s.slice(-2);return (h<24&&mi<60)?pad2(h)+':'+pad2(mi):''}
  let h=null,mi=0,m;
  if(m=/(\d{1,2})[:：点时](\d{1,2})?/.exec(s)){h=+m[1];mi=m[2]?+m[2]:0}
  else if(m=/([一二两三四五六七八九十]+)点?(半|[一二三四五六七八九十]+)?分?/.exec(s)){h=cnNum(m[1]);mi=!m[2]?0:m[2]==='半'?30:cnNum(m[2])}
  else if(/^\d{1,2}$/.test(s))h=+s;
  if(h==null||!isFinite(h)||h>23||!isFinite(mi)||mi>59)return '';
  if(h<12&&/下午|晚上|傍晚|夜/.test(s)&&!/上午/.test(s))h+=12;
  if(h===12&&/凌晨/.test(s))h=0;
  if(h>23)return '';
  return pad2(h)+':'+pad2(mi);
}
function whenFieldHTML(o){
  o=o||{};
  return `<div class="when">
      <input class="field when-in"${o.id?` id="${o.id}"`:''}${o.attrs?' '+o.attrs:''} type="text" value="${o.val||''}" placeholder="${o.ph||'明晚八点'}" autocomplete="off" data-when data-when-mode="${o.mode||'due'}">
      <button class="when-go" type="button" data-when-go>定</button>
      <div class="when-out" data-when-out></div>
    </div>`;
}
/* 后端那一份：认得「七点四十五」「十一点二十」，本地那套只认整点半点 */
let whenRefSeq=0,whenRefTimer=null;
async function whenResolve(inp){
  const raw=inp.value.trim();
  const mode=inp.dataset.whenMode||'due';
  if(!raw)return null;
  try{
    const res=await fetch('/api/when',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({raw,mode,ai:true,anchor_ms:Number(inp.dataset.whenDue||0)||0})});
    const d=await res.json();
    if(d&&d.ok)return {ok:true,ms:d.ms,kind:d.kind||'',offMin:Number(d.offMin||0),phrase:d.text||raw};
  }catch{}
  return parseWhenText(raw,{mode});
}
function paintWhenOut(inp,r){
  const out=inp.parentElement.querySelector('[data-when-out]');
  if(!out)return null;
  const mode=inp.dataset.whenMode||'due';
  inp.classList.remove('bad');
  if(!r||!r.ok){
    if(r){
      inp.classList.add('bad');
      out.innerHTML=`<span class="pchip miss">没听懂 · 试试「明晚八点」「周五 17:30」${mode==='rem'?'「提前两小时」':''}</span>`;
    }else out.innerHTML='';
    return null;
  }
  let ms=r.ms;
  if(r.kind==='off'){
    const base=Number(inp.dataset.whenDue||0);
    if(!base||!isFinite(base)){
      out.innerHTML=`<span class="pchip miss">这条还没有截止时间</span>`;
      return null;
    }
    ms=base+r.offMin*60000;
  }
  if(!ms||!isFinite(ms)){out.innerHTML='';return null}
  if(mode==='kid'){
    const kd=new Date(ms);
    out.innerHTML=`<span class="pchip">这一步 <b>${pad2(kd.getHours())}:${pad2(kd.getMinutes())}</b> 到期</span>`;
    r.ms=ms;return r;
  }
  out.innerHTML=`<span class="pchip">${r.kind==='off'?'截止前':'落成'}<b>${escapeHTML(fmtAt(ms))}</b></span>`
    +`<span class="pchip${ms<T_NOW?' bad':''}">${escapeHTML(ms<T_NOW?'已经过去了':relFromNow(ms))}</span>`;
  r.ms=ms;
  return r;
}
/* 边打边解析：先出本地结果，本地认不出就显示「在想…」等后端；
   后端认的时间始终可以覆盖本地（它带本校校历，能算「第13周周五」这种） */
function paintWhen(inp){
  const out=inp.parentElement.querySelector('[data-when-out]');
  if(!out)return null;
  const raw=inp.value.trim();
  inp.classList.remove('bad');
  if(!raw){out.innerHTML='';return null}
  const mode=inp.dataset.whenMode||'due';
  const r=parseWhenText(raw,{mode});
  const act=inp.dataset.whenAct||'';
  if(r&&r.ok){
    paintWhenOut(inp,r);
    // 本地认出来的也立刻写进弹窗状态：否则「再补充」里填了截止，
    // 预览和提交都以为没截止（后端慢一步就白填了）
    if(Number.isFinite(r.ms)){
      if(act==='add'){ADD_DUE_MS=r.ms;paintAddChase();paintAddCrash()}
      else if(act==='addchase'){ADD_CHASE_MS=r.ms;paintAddChase()}
    }
  } else out.innerHTML='<span class="pchip">在想…</span>';
  const seq=++whenRefSeq;
  clearTimeout(whenRefTimer);
  whenRefTimer=setTimeout(async()=>{
    const d=await whenResolve(inp);
    if(seq!==whenRefSeq||inp.value.trim()!==raw)return;
    if(!d||!d.ok||!d.ms){
      if(!r||!r.ok)paintWhenOut(inp,{ok:false});
      return;
    }
    if(!r||!r.ok){
      paintWhenOut(inp,{ok:true,kind:d.kind||'abs',offMin:d.offMin||0,ms:d.ms});
    }else if(d.ms!==r.ms){
      paintWhenOut(inp,{...r,ms:d.ms,kind:d.kind||r.kind,offMin:d.offMin||0});
    }
    if(act==='add'){ADD_DUE_MS=d.ms;paintAddChase();paintAddCrash()}
    else if(act==='addchase'){ADD_CHASE_MS=d.ms;paintAddChase()}
  },300);
  return r&&r.ok?r:null;
}
/* 手动加的提醒节点：直接读库里的 remind_plan（kind:"custom"），页面不另存一份 */
function curRemKey(){return curDrawerKid!=null?curDrawerId+':'+curDrawerKid:String(curDrawerId)}
function remPlanOf(key){
  const s=String(key).split(':');
  const t=T.find(x=>String(x.id)===String(s[0]));
  if(!t)return {plan:[],due:null};
  if(s.length>1){
    const k=(t.kids||[])[Number(s[1])];
    return k?{plan:k.remindPlan||[],due:k.dueMs}:{plan:[],due:null};
  }
  return {plan:t.remindPlan||[],due:t.dueMs};
}
function remRowsHTML(key){
  const {plan}=remPlanOf(key);
  const rows=(plan||[]).filter(n=>n&&n.kind==='custom'&&n.at)
    .map(n=>({at:n.at,ms:Date.parse(n.at),label:n.label||'',sent:!!n.sent}))
    .filter(n=>isFinite(n.ms)).sort((a,b)=>a.ms-b.ms);
  return rows.map(n=>`<div class="ri mine${n.sent?' off':''}">
      <span class="tag2 man">${n.sent?'已响':'手动'}</span>
      <b class="num">${escapeHTML(fmtAt(n.ms))}</b>
      ${n.label?`<span class="note2">${escapeHTML(n.label)}</span>`:''}
      <button class="x" type="button" data-rem-at="${escapeHTML(n.at)}" aria-label="删除这条提醒">×</button>
    </div>`).join('');
}
function refreshDrawer(){
  const d=$('#drawer');
  if(!d||!d.classList.contains('on'))return;
  const sc=d.scrollTop;
  openDrawer(curDrawerId,null,curDrawerKid);
  $('#drawer').scrollTop=sc;
}
/* 真实现由 api.js 覆盖（写库 + 重新拉数据）；这里只在数据层没起来时兜底 */
let delReminder=null,setAutoRemind=null,persistConfState=null;
let supGet=null,supList=null,supSave=null,supCancel=null;
let aiSteps=null,aiSplit=null;
let supFullFor=null,supAllAt=0;
function addReminder(ms,phrase){
  if(!ms||!isFinite(ms)){toast('那个时间没听懂，比如「今晚八点」「提前两小时」');return}
  toast('数据接口还没就绪，刷新一下再试');
}
const atToday=(h,mi)=>{const n=new Date(T_NOW);return +new Date(n.getFullYear(),n.getMonth(),n.getDate(),h,mi,0,0)};
const atTomorrow=(h,mi)=>{const n=new Date(T_NOW);return +new Date(n.getFullYear(),n.getMonth(),n.getDate()+1,h,mi,0,0)};
function commitDueInput(inp){
  const r=paintWhen(inp);
  if(!r){toast('没听懂，换种说法：明晚八点 / 周五 17:30');return}
  const t=T.find(x=>x.id===curDrawerId);
  if(!t)return;
  const before={due:t.due,rel:t.rel,g:t.g,age:t.age};
  putDue(t,r.ms);
  paint();paintRail();refreshDrawer();
  toast(`「${t.title}」改到 ${fmtAt(r.ms)}，分组、提醒、追杀时刻跟着重排`,
    ()=>{Object.assign(t,before);paint();paintRail();refreshDrawer()});
}
async function commitKidInput(inp){
  const r=await whenResolve(inp);
  if(!r||!r.ok)return paintWhen(inp);
  paintWhenOut(inp,r);
  const t=T.find(x=>x.id===curDrawerId);
  const k=t&&t.kids?t.kids[curDrawerKid]:null;
  if(!k)return;
  const d=new Date(r.ms);
  k.dueMs=+d;
  k.at=`${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  refreshDrawer();
  toast(`这一步改到 ${kidWhen(k)}，它自己的提醒跟着重排`);
}
async function commitRemInput(inp){
  const r=await whenResolve(inp);
  if(!r||!r.ok){paintWhen(inp);toast('没听懂，比如「今晚八点」「提前两小时」');return}
  const base=Number(inp.dataset.whenDue||0);
  const ms=r.kind==='off'?(base?base+r.offMin*60000:NaN):r.ms;
  if(!base&&r.kind==='off'){toast('这条还没有截止时间，先说个截止');return}
  addReminder(ms,r.phrase,r.kind);
}

/* ---------- 一句话记一条：从这一句里读出标题、截止、要不要进待确认 ---------- */
const SAY_WD={'一':1,'二':2,'三':3,'四':4,'五':5,'六':6,'日':0,'天':0};
function parseSay(raw){
  const s=(raw||'').trim();if(!s)return null;
  const n=new Date(T_NOW),y=n.getFullYear(),mo=n.getMonth(),dd=n.getDate();
  let title=s,day=null,when='',m;
  let nextWeek=false;
  if(m=/(下)?(?:周|星期)([一二三四五六日天])/.exec(s)){
    const tg=SAY_WD[m[2]];nextWeek=!!m[1];
    const mon=new Date(y,mo,dd-((n.getDay()+6)%7));
    const off=(tg===0?6:tg-1)+(nextWeek?7:0);
    day=new Date(mon.getFullYear(),mon.getMonth(),mon.getDate()+off);when=m[0];
  }else if(/大后天/.test(s)){day=new Date(y,mo,dd+3);when='大后天'}
  else if(/后天/.test(s)){day=new Date(y,mo,dd+2);when='后天'}
  else if(/明[天早晚]/.test(s)){day=new Date(y,mo,dd+1);when=/明晚/.test(s)?'明晚':'明天'}
  else if(/今[天早晚]/.test(s)){day=new Date(y,mo,dd);when=/今晚/.test(s)?'今晚':'今天'}
  else if(m=/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/.exec(s)){day=new Date(y,+m[1]-1,+m[2]);when=m[0]}
  else if(m=/(\d{1,2})\s*[日号]/.exec(s)){day=new Date(y,mo,+m[1]);when=m[0]}
  let ms=null;
  if(day){
    let h=null,mi=0,tm=/(\d{1,2})\s*[:：点]\s*(\d{1,2})?/.exec(s);
    if(tm){h=+tm[1];mi=tm[2]?+tm[2]:0}
    // 中文数字的点数也得认：「下午四点钟」「十一点半」「八点二十」。
    // 只认阿拉伯数字的话会掉进下面的默认值，把 16:00 变成 18:00 —— 这就是
    // 「预览是对的、写进面板却差两个小时」的根源：AI 那条路给 16:00，本地兜底给 18:00。
    if(h==null){
      const cn=/([0-9零〇一二两三四五六七八九十]{1,3})\s*[点时時]\s*(半|[0-9零〇一二三四五六七八九十]{0,3})\s*分?/.exec(s);
      if(cn){
        const ch=hanNumLocal(cn[1]);
        if(Number.isFinite(ch)){
          h=ch;
          mi=cn[2]==='半'?30:(cn[2]?(hanNumLocal(cn[2])||0):0);
        }
      }
    }
    if(h==null){
      // 和输入框那套（when.mjs）对齐口径：傍晚 18:00、下午 14:00、上午 9:00、中午 12:00、只说日期 23:59
      if(/傍晚/.test(s))h=18;
      else if(/下午/.test(s)&&!/晚/.test(s))h=14;
      else if(/上午|早上/.test(s))h=9;
      else if(/中午/.test(s))h=12;
      else {h=23;mi=59}
    }else if(h<12&&/下午|晚上|晚|傍晚|夜/.test(s)&&!/上午/.test(s))h+=12;
    day.setHours(h,mi,0,0);
    if(!nextWeek&&+day<T_NOW)day=new Date(+day+7*864e5);
    ms=+day;
  }
  if(when)title=title.replace(when,'');
  // 兜底标题常留下「截止时间」「下午」「钟」这类残渣，清干净再用
  title=title.replace(/\s*(截止时间|截止|时间)\s*/g,' ')
             .replace(/(上午|下午|中午|晚上|早上|凌晨|傍晚|夜里|今晚|明晚|今天|明天|后天|大后天)\s*/g,' ')
             .replace(/(^|\s)[点时時钟](\s|$)/g,' ')
             .replace(/\s+/g,' ').trim();
  title=title.replace(/^\s*(的|前|之前|以前|截止|到)+/,'').replace(/^\s*\d{1,2}\s*[:：点]\s*\d{0,2}\s*(半|分)?/,'').replace(/[0-9零〇一二两三四五六七八九十]{1,3}\s*[点时時]\s*(半|[0-9零〇一二三四五六七八九十]{0,3})?\s*分?/g,' ').replace(/^\s*(上午|下午|中午|晚上|早上|凌晨|傍晚|夜里)+/,'').replace(/(之前|以前|前)\s*$/,'').replace(/(^|\s)[点时時钟]\s*$/,'').trim();
  const deliver=/交|提交|上传|发|寄|报名|预约|打卡/.test(s);
  let ch='';
  if(/纸质|打印/.test(s))ch='纸质';
  else if(/学习通/.test(s))ch='学习通';
  else if(/雨课堂/.test(s))ch='雨课堂';
  else if(/微信/.test(s))ch='微信';
  else if(/QQ/i.test(s))ch='QQ';
  else if(/群/.test(s))ch='群';
  else if(/邮件|邮箱/.test(s))ch='邮件';
  else if(/当面|交给老师|交到教室/.test(s))ch='当面';
  return {title:title||s,ms,deliver,ch,when};
}
let addParseSeq=0,addParseTimer=null;
let ADD_PARSED=null;
let ADD_CHK_EXTRA=[];
/* 核对项有两个来源：那句话自己抽出来的、以及「核对项」那一栏手填的，去重后最多 3 条 */
function mergeChecks(...lists){
  const out=[];
  for(const l of lists)for(const c of (l||[])){
    const s=String(c||'').trim().slice(0,40);
    if(s&&!out.includes(s)&&out.length<3)out.push(s);
  }
  return out;
}
function paintAddParsed(){
  const el=$('#addParsed');if(!el)return;
  const v=$('#addSay').value.trim();
  if(!v){el.innerHTML='';ADD_PARSED=null;return}
  const local=parseSay(v);
  const fld=$('#addDue');
  const manual=!!(fld&&fld.value.trim());
  const render=(p,busy)=>{
    const cks=mergeChecks(p.checks,ADD_CHK_EXTRA);
    const parts=[`<span class="pchip">标题<b>${escapeHTML(p.title)}</b></span>`];
    if(p.detail)parts.push(`<span class="pchip">说明<b>${escapeHTML(p.detail.length>22?p.detail.slice(0,22)+'…':p.detail)}</b></span>`);
    const ms=manual?ADD_DUE_MS:p.ms;
    parts.push(`<span class="pchip${ms?'':' miss'}">截止<b>${busy?'识别中…':(ms?fmtAt(ms):'没提到')}</b></span>`);
    if(cks.length)parts.push(`<span class="pchip">核对<b>${cks.length} 项</b></span>`);
    if(p.chase_minutes)parts.push(`<span class="pchip">追杀<b>截止前 ${chaseMinText(p.chase_minutes)}</b></span>`);
    // 温和提醒：说「提前两小时提醒我」→ 距截止多久；说「今晚八点叫我」→ 具体时刻
    const remTxt=(()=>{
      if(p.remind_at){const m=Date.parse(p.remind_at);return isFinite(m)?fmtAt(m):''}
      if(p.remind_offset_minutes)return '截止前 '+chaseMinText(p.remind_offset_minutes);
      return '';
    })();
    if(remTxt)parts.push(`<span class="pchip">提醒<b>${escapeHTML(remTxt)}</b></span>`);
    el.innerHTML=parts.join('');
  };
  // 已经有模型给的截止就别用本地回退盖掉（本地只认「今晚/明天」这类粗粒度，会退成 23:59）
  if(!manual&&!(ADD_PARSED&&ADD_PARSED.ms)){ADD_DUE_MS=local.ms||null;paintAddChase();paintAddCrash()}
  render({title:local.title,ms:local.ms},true);
  // 本地那套只认得整点半点；标题/说明/核对项/截止全部交给后端
  clearTimeout(addParseTimer);
  const seq=++addParseSeq;
  addParseTimer=setTimeout(async()=>{
    try{
      const res=await fetch('/api/parse',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({say:v})});
      const d=await res.json();
      if(seq!==addParseSeq||!d||!d.ok)return;
      if($('#addSay').value.trim()!==v)return;
      const ms=d.due_at?+new Date(d.due_at):null;
      if(!manual&&ms){ADD_DUE_MS=ms;paintAddChase();paintAddCrash()}
      ADD_PARSED={title:d.title,action:d.action,checks:d.checks||[],ms,chase_minutes:d.chase_minutes||null,remind_offset_minutes:d.remind_offset_minutes||null,remind_at:d.remind_at||null};
      if(d.chase_minutes&&S.addChase==='def'&&ms){ADD_CHASE_MS=ms-d.chase_minutes*60000;paintAddChase()}
      if(d.action&&!$('#addNote').value.trim())$('#addNote').value=d.action;
      render({title:d.title,detail:d.action,ms,checks:d.checks,chase_minutes:d.chase_minutes,remind_offset_minutes:d.remind_offset_minutes,remind_at:d.remind_at},false);
    }catch{}
  },260);
}
/* 核对项那一栏：说一句 → 同一套理解引擎抽出「漏了就白做」的硬条件 */
let chkSayBusy=false;
async function addChkFromSay(){
  const inp=$('#addChkSay');
  if(!inp||chkSayBusy)return;
  const raw=inp.value.trim();
  if(!raw){toast('说一句要核对什么：要盖章、只交电子版');inp.focus();return}
  const out=inp.parentElement.querySelector('[data-chk-out]');
  const btn=document.querySelector('[data-chk-go]');
  chkSayBusy=true;
  if(out)out.innerHTML='<span class="pchip">在想…</span>';
  if(btn)btn.disabled=true;
  try{
    const res=await fetch('/api/understand',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({text:raw,want:['checks']})});
    const d=await res.json();
    const got=d&&d.ok&&Array.isArray(d.checks)?d.checks:[];
    if(got.length){
      ADD_CHK_EXTRA=mergeChecks(ADD_CHK_EXTRA,got);
      inp.value='';
      paintAddParsed();
      if(out)out.innerHTML=`<span class="pchip">核对<b>${ADD_CHK_EXTRA.length} 项</b></span>`;
    }else if(out){
      out.innerHTML='<span class="pchip miss">没听出要核对什么，换个说法</span>';
    }
  }catch{
    if(out)out.innerHTML='<span class="pchip miss">没连上，再试一次</span>';
  }finally{
    chkSayBusy=false;
    if(btn)btn.disabled=false;
  }
}
document.addEventListener('click',e=>{
  const go=e.target.closest?e.target.closest('[data-chk-go]'):null;
  if(!go)return;
  e.preventDefault();e.stopPropagation();
  addChkFromSay();
},true);
document.addEventListener('keydown',e=>{
  if(e.key!=='Enter')return;
  const el=e.target;
  if(!el||el.id!=='addChkSay')return;
  e.preventDefault();addChkFromSay();
});
function commitSay(){
  const raw=$('#addSay').value.trim();
  if(!raw){toast('先写一句，日期时间直接说就行：周五下午交实验报告');$('#addSay').focus();return}
  const r=parseSay(raw);
  const manual=ADD_DUE_MS;
  const id=Math.max.apply(null,T.map(t=>t.id))+1;
  const t={id,g:'none',title:r.title,sub:$('#addNote').value.trim(),src:'',snip:'',due:'无截止时间',rel:'刚记下',added:'今天'};
  putDue(t,manual||r.ms||null);
  T.unshift(t);
  $('#addModal').classList.remove('on');
  $('#addSay').value='';$('#addNote').value='';ADD_DUE_MS=null;ADD_CHASE_MS=null;
  const ad2=$('#addDue');if(ad2){ad2.value='';const o2=ad2.parentElement.querySelector('[data-when-out]');if(o2)o2.innerHTML=''}
  const ac2=$('#addChaseAt');if(ac2){ac2.value='';const o3=ac2.parentElement.querySelector('[data-when-out]');if(o3)o3.innerHTML=''}
  $('#addParsed').innerHTML='';$('#addMore').classList.add('hide');
  $('#addMoreBtn').setAttribute('aria-expanded','false');$('#addMoreBtn').textContent='再补充 ›';
  S.view='today';S.q='';$('#q').value='';paint();paintRail();window.scrollTo(0,0);
  const GNAME={today:'今天',tomorrow:'明天',week:'本周',later:'以后',over:'逾期',none:'没截止'};
  toast(`记下了：${t.title}${isFinite(dueMs(t))?' · '+t.due+' 截止':''} · 放在「${GNAME[t.g]||'没截止'}」${r.deliver?' · 完成后会问你要不要记进待确认':''}`,
    ()=>{const i=T.indexOf(t);if(i>=0)T.splice(i,1);paint();paintRail()});
}

function openDrawer(id,jump,ki){
  const t=T.find(x=>x.id===Number(id));if(!t)return;
  const kids=t.kids||[];
  const kIdx=(ki==null||!kids[Number(ki)])?null:Number(ki);
  const d=$('#drawer');
  const same=d.classList.contains('on')&&curDrawerId===t.id&&curDrawerKid===kIdx;
  const keepTop=same?d.scrollTop:0;
  curDrawerId=t.id;curDrawerKid=kIdx;
  d.innerHTML=`<button class="d-x" id="dX" aria-label="关闭">×</button>`
    +(kIdx!=null?kidDrawerHTML(t,kIdx):taskDrawerHTML(t));
  d.classList.add('on');$('#mask').classList.add('on');
  d.scrollTop=keepTop;
  $('#dX').onclick=closeDrawer;
  if(supFullFor!==String(t.id)&&typeof supGet==='function')loadSup(t,true);
  if(jump){const el=$('#d-'+jump);if(el)setTimeout(()=>el.scrollIntoView({block:'center',behavior:'smooth'}),80)}
}

/* AI：三个起步步骤（纯文字，不建任务） / 拆成小任务（真入库，各自带提醒） */
async function runAiSteps(tid,force){
  const fill=html=>{const b=$('#aiOut');if(b)b.innerHTML=html};
  fill('<div class="aio-h">在想三条能立刻动手的…</div><div class="aio-i busy"><b>·</b></div>');
  try{
    const r=await aiSteps(tid,force);
    S.ai[tid]={steps:r.steps};
    S.aiOpen.add(tid);
    refreshDrawer();
    if(r.cached)toast('这三条是之前想好的，想换就点「换一组」');
  }catch(e){
    fill(`<div class="aio-h">没想出来</div><div class="aio-i"><b>!</b><span>${escapeHTML(e.message)}</span></div><div class="aio-f"><button class="wide" data-ai-steps="${tid}">再试一次</button></div>`);
  }
}
async function runAiSplit(tid,force){
  const fill=html=>{const b=$('#aiOut');if(b)b.innerHTML=html};
  fill('<div class="aio-h">正在按倒排工期拆…</div><div class="aio-i busy"><b>·</b></div>');
  try{
    const r=await aiSplit(tid,force);
    if(r.cached){
      S.aiOpen.add(tid);
      fill(`<div class="aio-h">已经拆过了</div><div class="aio-i"><b>·</b><span>${r.subtasks.length} 条小任务在下面；要重排就点下面这个按钮（会删掉没做完的）</span></div><div class="aio-f"><button class="wide" data-ai-split="${tid}" data-ai-force="1">重排：删掉没做完的，按现在重新推一遍</button></div>`);
      toast('已经拆过了：'+r.subtasks.length+' 条小任务');
      return;
    }
    S.aiOpen.add(tid);
    await window.DDG.reload();
    refreshDrawer();
    toast('拆好了：'+r.subtasks.length+' 条小任务，各到自己时间点头会响');
  }catch(e){
    const soft=/不像|不用拆|不需要拆|没有可用的子任务|拆不了/.test(e.message||'');
    fill(soft
      ?`<div class="aio-h">这条不用拆</div><div class="aio-i"><b>·</b><span>模型觉得一次就能做完。</span></div><div class="aio-f"><button class="wide" data-ai-split="${tid}" data-ai-force="1">还是想拆，再试一次</button></div>`
      :`<div class="aio-h">没拆成</div><div class="aio-i"><b>!</b><span>${escapeHTML(e.message)}</span></div><div class="aio-f"><button class="wide" data-ai-split="${tid}">再试一次</button></div>`);
  }
}

/* 监督模块：大任务 / 小任务 / 普通任务共用，只有两个输入框 */
function supStateOf(t,ki){
  const st=S.supInfo.get(String(t.id));
  if(!st)return null;
  if(ki==null)return st.exists?st:null;
  const kid=(t.kids||[])[ki];
  const c=kid&&Array.isArray(st.childSups)?st.childSups.find(x=>String(x.id)===String(kid.uid)):null;
  return c?{...c,exists:true}:null;
}
const supMain=t=>{const st=S.supInfo.get(String(t.id));return st&&st.exists?st:null};
async function loadSup(t,redraw){
  if(!t)return;
  if(!t.uid){
    S.supInfo.set(String(t.id),{unavailable:true,error:'这条还没落库'});
    if(redraw&&curDrawerId!=null&&$('#drawer').classList.contains('on'))refreshSup();
    return;
  }
  try{
    const st=await supGet(t.id);
    S.supInfo.set(String(t.id),st);
    supFullFor=String(t.id);
    if(redraw&&curDrawerId!=null&&$('#drawer').classList.contains('on'))refreshSup();
  }catch(e){
    // 以前这里静默吞掉：本地测试任务会一直卡在「读取中…」。
    S.supInfo.set(String(t.id),{unavailable:true,error:e.message||'监督读取失败',exists:false});
    if(redraw&&curDrawerId!=null&&$('#drawer').classList.contains('on'))refreshSup();
  }
}
async function loadSupAll(force){
  if(!force&&Date.now()-supAllAt<20000)return;
  supAllAt=Date.now();
  try{
    const r=await supList();
    (r.list||[]).forEach(x=>{
      const t=T.find(y=>String(y.uid)===String(x.id));
      if(!t)return;
      const cur=S.supInfo.get(String(t.id))||{};
      if(cur.exists&&Array.isArray(cur.childSups))return;
      S.supInfo.set(String(t.id),{...cur,exists:true,name:x.name||'',email:x.email||'',token:x.token||'',notified:!!x.notified});
    });
    paintRail();
  }catch(e){/* 没网就按空算 */}
}
function supBlockHTML(t,ki){
  const kids=t.kids||[],kid=ki!=null?kids[ki]:null;
  const st=S.supInfo.get(String(t.id))||null;
  const unavailable=!!(st&&st.unavailable);
  const mine=kid?supStateOf(t,ki):supMain(t);
  const main=supMain(t);
  const inherited=!!kid&&!mine&&!!main;
  const eff=mine||main;
  const nm=eff?eff.name||'':'',ml=eff?eff.email||'':'';
  const state=unavailable?'不可用':(!st?'读取中…':(mine?'监督中':(inherited?'跟整件事一样':'未开启')));
  const note=unavailable
    ? `这条暂时不能创建监督：${escapeHTML(st.error||'监督接口不可用')}。监督需要正式面板连接 Supabase，测试面板里的本地任务不支持。`
    : mine
    ? `已经在盯着${kid?'这一步':'这一条'}了；${ml?'到期还没勾，会再发一封邮件提醒他。':'但没填邮箱，到期不会自动发信。'}`
    : inherited
      ? `现在跟整件事一样：${escapeHTML(main.name||main.email||'')}。填了就只改${kid?'这一步':'这一条'}。`
      : `填个称呼和邮箱，到期没做完，邮件发到他那儿。他只看得到${kid?'这一步':'这一条'}，看不到你别的任务。`;
  const scope=kid
    ? (mine?'只作用到第 '+(ki+1)+' 步 —— 整件事和其他步骤照旧。':'')
    : kids.length
      ? '对全部 '+kids.filter(k=>!k.skip).length+' 个小任务一起生效；某一小步想换个人，点进那一步单独填。'
      : '';
  const url=eff&&eff.token?(st&&st.url?st.url:(st&&st.extBase?st.extBase+'/#t='+eff.token:'')):'';
  const linkBox=url?`<div class="suplink">
        <div class="sl-h"><span>监督链接</span>${eff.notified?'<i class="sbadge">已经提醒过一次</i>':''}</div>
        <div class="sl-row"><input class="field slim" id="supUrl" readonly value="${escapeHTML(url)}"><button class="wide mini" type="button" data-copy-url>复制</button></div>
        ${st&&st.note?`<div class="hintline"><span class="warn">${escapeHTML(st.note)}</span></div>`:''}
      </div>`:'';
  return `<div class="d-sec collapsible" id="d-sup" data-tone="violet">
     <div class="sec-h"><span class="ico">⇗</span><h4>监督</h4><span class="smeta ${unavailable?'warn':''}">${state}</span></div>
     <div class="sec-b">
       ${linkBox}
       <label class="flabel" for="fSupName">怎么称呼对方</label>
       <input class="field" id="fSupName" data-sup-name value="${escapeHTML(nm)}" placeholder="比如 老王"${unavailable?' disabled':''}>
       <label class="flabel gap" for="fSupMail">对方邮箱</label>
       <input class="field" id="fSupMail" type="email" data-sup-mail value="${escapeHTML(ml)}" placeholder="比如 laowang@qq.com"${unavailable?' disabled':''}>
       <button class="pri" style="width:100%;margin-top:12px" data-sup-save="${t.id}"${kid&&kid.uid?' data-sup-target="'+kid.uid+'"':''}${kid!=null?' data-sup-ki="'+ki+'"':''}${unavailable?' disabled':''}>${unavailable?'监督不可用':mine?'保存':(inherited?'改成只盯这一步':(kid?'只给这一步拉人':'发送监督邀请'))}</button>
       ${mine?`<button class="wide" style="margin-top:8px" data-sup-cancel="${supKey(t,ki)}">${kid?'撤掉这一步的监督':'撤销监督'}</button>`:''}
       ${scope?`<div class="hintline" style="margin-top:8px">${scope}</div>`:''}
       <div class="hintline" style="margin-top:8px">${note}</div>
     </div>
   </div>`;
}

/* ---------- 大任务：进度 → 这条任务本身 → 小任务 → 红线 → 监督 → 放弃 ---------- */
function taskDrawerHTML(t){
  const kids=t.kids||[];
  if(!kids.length)return plainDrawerHTML(t);
  const over=t.g==='over';
  const active=activeKids(t);
  const doneN=active.filter(k=>k.done).length;
  const allDone=active.length>0&&doneN===active.length;
  const skipped=kids.length-active.length;
  const cur=curKidIdx(t,kids);
  const hero=`<div class="d-hero">
     <div class="d-eyebrow">任务详情<span class="dotline"></span><span>拆成了 ${kids.length} 步</span></div>
     <h2 class="d-title">${escapeHTML(t.title)}</h2>
     <div class="d-tags">
       ${over?`<span class="tg red">● 已逾期 ${escapeHTML(t.age)}</span>`
         :t.g==='today'?`<span class="tg amber">● ${escapeHTML(t.rel)}</span>`
         :t.g==='none'?`<span class="tg grey">● 不排自动提醒</span>`
         :`<span class="tg brand">● ${escapeHTML(t.rel)}</span>`}
       <span class="tg grey">整件事截止 ${escapeHTML(t.due)}</span>
     </div>
   </div>`;

  const prog=`<div class="d-prog">
    <div class="dp-h"><b class="num">${doneN}</b><span class="num">/ ${active.length} 步</span>
      <em>${allDone?'全部走完':`还差 ${active.length-doneN} 步`}</em></div>
    <div class="dp-bar"><i style="width:${active.length?Math.round(doneN/active.length*100):0}%"></i></div>
    <div class="dp-f">${allDone
      ?'每一步都勾掉了。'
      :`${skipped?`跳过 ${skipped} 步 · `:''}整件事 ${escapeHTML(t.due)} 到期`}</div>
  </div>`;

  const content=`<div class="d-sec" id="d-content">
     <div class="sec-h"><span class="ico">✎</span><h4>内容</h4></div>
     <div class="sec-b">
       <label class="flabel" for="fTitle">名称</label>
       <input class="field" id="fTitle" value="${escapeHTML(t.title)}">
       <label class="flabel gap" for="fSub">详细说明</label>
       <textarea class="field ta2" id="fSub" rows="2" placeholder="从原文提炼的一句话：做什么、交给谁、什么要求">${escapeHTML(t.sub)}</textarea>
       ${(t.src||ORIGINALS[t.id])?`<div class="d-origin-row"><button class="d-origin" type="button" data-show-original="${t.id}">显示原文</button></div>`:''}
     </div>
   </div>`;

  const list=`<div class="d-sec" id="d-kids" data-tone="brand">
     <div class="sec-h"><span class="ico">☑</span><h4>步骤</h4><span class="smeta">${doneN}/${active.length} 做完</span></div>
     <div class="sec-b">
       <div class="kidlist">
         ${kids.map((k,i)=>{
           const st=kidState(k), isNow=!k.skip&&!k.done&&i===cur;
           return `<div class="krow ${st.cls}${isNow?' now':''}${k.done?' done':''}" data-kid-detail="${t.id}" data-ki="${i}" role="button" tabindex="0">
             ${k.skip
               ?`<button class="stick skip" data-kid-unskip="${t.id}" data-ki="${i}" aria-label="恢复这一步">↺</button>`
               :`<button class="stick" data-kid="${t.id}" data-ki="${i}" aria-label="${k.done?'取消勾选这一步':'勾掉这一步'}">${k.done?'✓':''}</button>`}
             <span class="snum num">${i+1}</span>
             <div class="kmain">
               <div class="ktitle">${isNow?'<span class="nowtag">现在做这段</span>':''}<span class="ktt">${escapeHTML(k.t)}</span><span class="ktime num">${kidWhen(k)}</span></div>
               <div class="knote">${escapeHTML(st.note)}</div>
             </div>
             <span class="kgo" aria-hidden="true">›</span>
           </div>`}).join('')}
       </div>
       <div class="chips" style="margin-top:10px"><button data-kid-add="${t.id}">＋ 再加一步</button></div>
     </div>
   </div>`;

  const due=`<div class="d-sec" id="d-due" data-tone="amber">
     <div class="sec-h"><span class="ico">◷</span><h4>截止</h4><span class="smeta ${over?'bad':''}">${over?'已逾期 '+escapeHTML(t.age):escapeHTML(t.rel)}</span></div>
     <div class="sec-b">
       <div class="dtime-big num">${escapeHTML(t.due)}</div>
       ${whenFieldHTML({id:'fDue',mode:'due',ph:'说一句：明晚八点 / 周五 17:30',attrs:'data-when-act="due"'})}
       <div class="crash-slot" data-crash-for="due"></div>
     </div>
   </div>`;

  const sup=supBlockHTML(t,null);

  const danger=`<div class="d-sec danger collapsible" id="d-danger">
     <div class="sec-h"><span class="ico">!</span><h4>删除</h4></div>
     <div class="sec-b">
       <button class="wide" data-del="${t.id}">删除这条任务（含 ${kids.length} 个小任务）</button>
       <div class="hintline" style="margin:-2px 0 0">移入回收站，留 30 天。</div>
     </div>
   </div>`;

  return hero+prog+content+checkBlockHTML(t)+list+due+chaseBlockHTML(t,{big:true})+sup+danger;
}

/* ---------- 小任务：就是一张普通的任务页 ---------- */
function kidDrawerHTML(t,i){
  const k=t.kids[i];
  const total=t.kids.length;
  const st=kidState(k);
  const rows=kidTierRows(k);
  const passed=rows.filter(r=>r.passed).length;
  const tagText=st.note;
  const tone=st.cls==='late'?'red':st.cls==='soon'?'amber':st.cls==='wait'?'brand':'grey';

  const hero=`<div class="d-hero">
     <button class="d-back" data-back-big="${t.id}">← ${escapeHTML(t.title)}</button>
     <div class="d-eyebrow">小任务<span class="dotline"></span><span>第 ${i+1} / ${total} 步</span></div>
     <h2 class="d-title">${escapeHTML(k.t)}</h2>
     <div class="d-tags">
       <span class="tg ${tone}">● ${escapeHTML(tagText)}</span>
       <span class="tg grey">这一步 ${kidWhen(k)} 到期</span>
     </div>
   </div>`;

  const content=`<div class="d-sec" id="d-content">
     <div class="sec-h"><span class="ico">✎</span><h4>内容</h4></div>
     <div class="sec-b">
       <label class="flabel" for="fKTitle">这一步的名称</label>
       <input class="field" id="fKTitle" value="${escapeHTML(k.t)}">
       <label class="flabel gap" for="fKSub">做到什么算完 <b>（可不填）</b></label>
       <input class="field" id="fKSub" value="${escapeHTML(k.sub||'')}" placeholder="写到哪一节、交给谁">
       ${(t.src||ORIGINALS[t.id])?`<div class="d-origin-row"><button class="d-origin" type="button" data-show-original="${t.id}">显示原文</button></div>`:''}
     </div>
   </div>`;

  const due=`<div class="d-sec" id="d-due" data-tone="amber">
     <div class="sec-h"><span class="ico">◷</span><h4>截止</h4><span class="smeta ${st.cls==='late'?'bad':''}">${escapeHTML(tagText)}</span></div>
     <div class="sec-b">
       <div class="dtime-big num">${kidWhen(k)}</div>
       ${whenFieldHTML({id:'fDue',mode:'kid',ph:'说一句：下午六点 / 18:30',val:'',attrs:'data-when-act="kid"'})}
     </div>
   </div>`;

  const rem=`<div class="d-sec" id="d-rem" data-tone="brand">
     <div class="sec-h"><span class="ico">◔</span><h4>提醒</h4><span class="smeta ${k.skip?'':S.autoRemind?'':'warn'}">${k.skip?'已跳过':S.autoRemind?`按 ${kidWhen(k)} 往前排`:'自动提醒已关'}</span></div>
     <div class="sec-b">
       ${S.autoRemind?rows.map(r=>`<div class="ri${k.done?' off':''}">
         <span class="tag2 auto">自动</span><b class="num">${r.hm}</b><span class="note2">${r.label}</span>
         <em class="kwhen">${r.passed?(k.done?'提醒已停':'响过了'):'还没到'}</em></div>`).join(''):''}
       ${remRowsHTML(t.id+':'+i)}
       ${whenFieldHTML({id:'remWhen',mode:'rem',ph:'说一句：今晚八点 / 提前半小时',attrs:`data-when-act="rem" data-when-due="${kidDueMs(k)}"`})}
     </div>
   </div>`;

  const ai=`<div class="d-sec collapsible" id="d-ai" data-tone="brand">
     <div class="sec-h"><span class="ico">✦</span><h4>AI</h4></div>
     <div class="sec-b">
       <div class="two">
         <button class="aic"><b>✦ 再拆成 3 个小动作</b><span>只出文字，不建任务。从最小的那一下开始。</span></button>
         <button class="aic"><b>⏱ 先干 25 分钟</b><span>开个计时，到点问你要不要接着干。</span></button>
       </div>
     </div>
   </div>`;

  const sup=supBlockHTML(t,i);

  const danger=`<div class="d-sec danger collapsible" id="d-danger">
     <div class="sec-h"><span class="ico">!</span><h4>放弃</h4><span class="smeta">${k.skip?'已跳过':'从大任务里拿掉'}</span></div>
     <div class="sec-b">
       ${k.skip
         ?`<button class="wide" data-kid-unskip="${t.id}" data-ki="${i}">恢复这一步</button>`
         :`<button class="wide" data-kid-skip="${t.id}" data-ki="${i}">跳过这一步</button>`}
     </div>
   </div>`;

  const act=k.skip?`<div class="d-act">
     <button class="pri" data-kid-unskip="${t.id}" data-ki="${i}">↺ 恢复这一步</button>
   </div>`:`<div class="d-act">
     <button class="pri" data-kid="${t.id}" data-ki="${i}">${k.done?'✓ 这一步勾掉了 · 点一下撤销':'✓ 勾掉这一步'}</button>
   </div>`;

  return hero+act+content+due+rem+chaseBlockHTML(k)+ai+sup+danger;
}

/* ---------- 没拆过的任务：原来的七块 ---------- */
function plainDrawerHTML(t){
  const kids=t.kids||[];
  const over=t.g==='over';
  const hero=`<div class="d-hero">
     <div class="d-eyebrow">任务详情</div>
     <h2 class="d-title">${escapeHTML(t.title)}</h2>
     <div class="d-tags">
       ${over?`<span class="tg red">● 已逾期 ${escapeHTML(t.age)}</span>`
         :t.g==='today'?`<span class="tg amber">● ${escapeHTML(t.rel)}</span>`
         :t.g==='none'?`<span class="tg grey">● 不排自动提醒</span>`
         :`<span class="tg brand">● ${escapeHTML(t.rel)}</span>`}
        <span class="tg grey">截止 ${escapeHTML(t.due)}</span>
        ${t.snoozed?'<span class="tg grey">延后中</span>':''}
     </div>
   </div>`;

  const origin=(t.src||ORIGINALS[t.id])?`<div class="d-origin-row"><button class="d-origin" type="button" data-show-original="${t.id}">显示原文</button></div>`:'';

  const content=`<div class="d-sec" id="d-content">
     <div class="sec-h"><span class="ico">✎</span><h4>内容</h4></div>
     <div class="sec-b">
       <label class="flabel" for="fTitle">名称</label>
       <input class="field" id="fTitle" value="${escapeHTML(t.title)}">
       <label class="flabel gap" for="fSub">详细说明</label>
       <textarea class="field ta2" id="fSub" rows="2" placeholder="从原文提炼的一句话：做什么、交给谁、什么要求">${escapeHTML(t.sub)}</textarea>
       ${origin}
     </div>
   </div>`;

  const due=`<div class="d-sec" id="d-due" data-tone="amber">
     <div class="sec-h"><span class="ico">◷</span><h4>截止</h4><span class="smeta ${over?'bad':''}">${over?'已逾期 '+escapeHTML(t.age):escapeHTML(t.rel)}</span></div>
     <div class="sec-b">
       <div class="dtime-big num">${escapeHTML(t.due)}</div>
       ${whenFieldHTML({id:'fDue',mode:'due',ph:'说一句：明晚八点 / 周五 17:30',attrs:'data-when-act="due"'})}
       <div class="crash-slot" data-crash-for="due"></div>
     </div>
   </div>`;

  const autoOff=(t.remindPlan||[]).some(n=>n&&n.kind==='muted');
  const allMuted=(t.remindPlan||[]).some(n=>n&&n.kind==='muted'&&n.all);
  const noDue=t.g==='none'||!isFinite(dueMs(t));
  const overdue=t.g==='over';
  const soon=!noDue&&!overdue&&(dueMs(t)-Date.now()<3*3600e3);
  const NODE_SKIP=['chase','shape','muted','custom','supervise','promise']; // final 是真实提醒，不能跳过
  const autoNodes=(t.remindPlan||[])
    .filter(n=>n&&n.at&&!NODE_SKIP.includes(n.kind))
    .map(n=>({ms:Date.parse(n.at),label:n.label||'',sent:!!n.sent,kind:n.kind,disabled:!!n.disabled}))
    .filter(n=>isFinite(n.ms)&&n.ms>0)
    .sort((a,b)=>a.ms-b.ms);
  const nowTick=Date.now();
  const autoRows=autoNodes.length
    ? autoNodes.map(n=>{
        const past=n.ms<=nowTick;
        return `<div class="ri${n.sent||n.disabled?' off':''}">`
          +`<span class="tag2 auto">自动</span>`
          +`<b class="num">${escapeHTML(fmtAt(n.ms))}</b>`
          +(n.label?`<span class="note2">${escapeHTML(n.label)}</span>`:'')
          +`<em class="kwhen">${n.disabled?'已关':n.sent?'响过了':past?'马上弹':'还没到'}</em>`
          +`<button class="x" type="button" data-rem-node="${escapeHTML(n.kind)}" data-rem-node-on="${n.disabled?'1':'0'}" aria-label="${n.disabled?'打开':'关闭'}这一档">${n.disabled?'开':'关'}</button></div>`;
      }).join('')
    : S.autoTiers.map(tt=>`<div class="ri off"><span class="tag2 auto">自动</span><b class="num">${tierLabel(tt)}</b><em class="kwhen">${noDue?'没截止':(overdue||soon)?'已过':'待排'}</em></div>`).join('');
  const autoNote=autoNodes.length?''
    :noDue?'没写截止时间，不排自动提醒'
    :overdue?'截止已过，四档自动提醒都在过去；改一个未来截止时间会重新排'
    :soon?'截止不到 3 小时，四档都在过去；到点前按追杀时刻直接拦'
    :'四档都在未来，但还没生成节点';
  const autoMeta=allMuted?'本条提醒已关闭'
    :autoOff?'自动提醒已关'
    :!S.autoRemind?'自动提醒已关'
    :overdue?'已逾期'
    :autoNodes.length?`已排 ${autoNodes.length} 个节点`
    :noDue?'没写截止'
    :soon?'自动档已过'
    :'还没排上';
  const rem=`<div class="d-sec" id="d-rem" data-tone="brand">
     <div class="sec-h"><span class="ico">◔</span><h4>提醒</h4><span class="smeta ${(allMuted||autoOff||!S.autoRemind||noDue||overdue||soon)?'warn':''}">${autoMeta}</span></div>
     <div class="sec-b">
       ${allMuted
         ?`<div class="ri off"><span class="tag2 auto">提醒</span><b class="num">已关闭</b><span class="note2">自动和手动提醒都不响；追杀时刻仍由它自己的开关控制</span></div>`
         :`${autoOff?`<div class="ri off"><span class="tag2 auto">自动</span><b class="num">已关</b><span class="note2">自动节点不响，只弹下面这几条</span></div>`
           :!S.autoRemind?`<div class="ri off"><span class="tag2 auto">自动</span><b class="num">已关闭</b><span class="note2">自动节点不响；追杀时刻按它自己的开关</span></div>`
           :autoRows+(autoNote?`<div class="mini" style="color:var(--faint);line-height:1.7;margin:2px 0 6px">${autoNote}</div>`:'')}
           ${remRowsHTML(t.id)}
           ${whenFieldHTML({id:'remWhen',mode:'rem',ph:'说一句：今晚八点 / 提前半小时',attrs:`data-when-act="rem" data-when-due="${isFinite(dueMs(t))?dueMs(t):''}"`})}`}
       <div style="margin-top:8px"><button class="wide mini" type="button" style="width:100%" data-rem-mute="${allMuted?'off':'on'}">${allMuted?'重新打开本条提醒':'关闭本条提醒'}</button></div>
     </div>
   </div>`;

  const aiOut=(S.ai[t.id]&&S.ai[t.id].steps)||null;
  const ai=`<div class="d-sec collapsible${S.aiOpen.has(t.id)?' open':''}" id="d-ai" data-tone="brand">
     <div class="sec-h"><span class="ico">✦</span><h4>AI</h4><span class="smeta">${(t.kids||[]).length?'已拆成 '+(t.kids||[]).length+' 步':'模型现想'}</span></div>
     <div class="sec-b">
       <div class="two">
         <button class="aic" data-ai-steps="${t.id}"><b>✦ 给我 3 个起步步骤</b><span>只出文字，不建任务。</span></button>
         <button class="aic" data-ai-split="${t.id}"><b>⏱ 拆成带提醒的小任务</b><span>会建 2~5 条小任务，各自到点提醒。</span></button>
       </div>
       <div class="ai-out${aiOut?' on':''}" id="aiOut">
         ${aiOut?`<div class="aio-h">先做这三件，别想整件事</div>${aiOut.map((s,i)=>`<div class="aio-i"><b>${i+1}</b><span>${escapeHTML(s)}</span></div>`).join('')}<div class="aio-f"><button class="wide" data-ai-steps="${t.id}" data-ai-force="1">换一组</button></div>`:''}
       </div>
     </div>
   </div>`;

  const sup=supBlockHTML(t,null);

  const danger=`<div class="d-sec danger collapsible" id="d-danger">
     <div class="sec-h"><span class="ico">!</span><h4>删除</h4></div>
     <div class="sec-b">
       <button class="wide" data-del="${t.id}">删除这条任务</button>
       <div class="hintline" style="margin:-2px 0 0">移入回收站，留 30 天。</div>
     </div>
   </div>`;

  return hero+content+checkBlockHTML(t)+due+rem+chaseBlockHTML(t)+ai+sup+danger;
}

function closeDrawer(){
  $('#drawer').classList.remove('on');$('#mask').classList.remove('on');
  if(curConfId!=null){curConfId=null;paint()}
  else if(chkDirty){chkDirty=false;paint()}
}
/* 抽屉次级分区（AI/监督/删除）默认折叠成标题条，点标题展开/收起 */
document.addEventListener('click',e=>{
  const h=e.target.closest('.d-sec.collapsible .sec-h');
  if(h){
    const sec=h.parentElement;
    sec.classList.toggle('open');
    if(sec.id==='d-ai'&&curDrawerId!=null){
      if(sec.classList.contains('open'))S.aiOpen.add(curDrawerId);
      else S.aiOpen.delete(curDrawerId);
    }
  }
});

/* ---------- 复制原文 ---------- */
let originalReturnFocus=null;
function openOriginal(id){
  const ref=String(id);
  const isPend=ref.startsWith('pending:'),isKeep=ref.startsWith('keep:');
  const p=isPend?PENDING.find(x=>x.id===ref.slice('pending:'.length)):null;
  const k=isKeep?KEEP.find(x=>x.id===ref.slice('keep:'.length)):null;
  const t=(isPend||isKeep)?null:T.find(x=>x.id===Number(id));
  const raw=p?p.raw:(k?k.raw:(t&&ORIGINALS[t.id]));
  const noRaw=!raw; if(noRaw)raw=''; // 取不到也要开层说明：静默 return 就是「点了没反应」
  originalReturnFocus=document.activeElement;
  $('#originalMeta').textContent=((p?p.src:k?k.src:t.src)||'原文')+' · 复制时保存';
  $('#originalTask').textContent=p?'尚未提取 · 这条仍在待处理队列':k?'备忘 · 不进今天，也不提醒':t.title;
  $('#originalText').textContent=noRaw?'（这条没有存原文）':raw;
  $('#originalNote').textContent=p
    ?'这条还没有经过解析。你现在看到的是复制时保存的原文，可以返回后手动补成任务。'
    :k
      ?'这是当时存下来的原文，标题和摘要都从里面抽，没有改写过。备忘不会催你，想动手再变成任务。'
      :'这是你复制时保存的内容，保留原始换行，未经过 AI 改写。任务标题、截止时间和详细说明都是后来从里面提取的。';
  if(noRaw)$('#originalNote').textContent=/手动/.test(String((t&&t.src)||''))
    ?'这条是手动记的，当时只把标题和说明存进了库，你打的那句话没留下来。之后的都会存；想补就把原话贴进「详细说明」。'
    :'这条入库时没有保存原文（早于本次修复）。之后的都会存；想看原话请补一句「详细说明」。';
  if(t&&/手动/.test(String(t.src||'')))$('#originalMeta').textContent=String($('#originalMeta').textContent).replace('复制时保存','记下时保存');
  $('#originalBack').textContent=p?'返回待处理':k?'返回备忘':'返回任务';
  $('#copyOriginal').textContent='复制原文';
  $('#originalModal').classList.add('on');
  requestAnimationFrame(()=>$('#originalClose').focus());
}
function closeOriginal(){
  const wasOpen=$('#originalModal').classList.contains('on');
  $('#originalModal').classList.remove('on');
  if(wasOpen&&originalReturnFocus&&originalReturnFocus.isConnected)originalReturnFocus.focus();
}
async function copyOriginalText(){
  const raw=$('#originalText').textContent;
  const button=$('#copyOriginal');
  let copied=false;
  try{
    if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(raw);copied=true}
  }catch{}
  if(!copied){
    const area=document.createElement('textarea');
    area.value=raw;area.style.position='fixed';area.style.opacity='0';
    document.body.appendChild(area);area.focus();area.select();
    try{copied=document.execCommand('copy')}catch{}
    area.remove();
  }
  button.textContent=copied?'已复制 ✓':'请手动选择原文复制';
  setTimeout(()=>{button.textContent='复制原文'},copied?1800:3000);
}
$('#originalClose').onclick=closeOriginal;
$('#originalBack').onclick=closeOriginal;
$('#copyOriginal').onclick=copyOriginalText;
$('#originalModal').addEventListener('click',e=>{if(e.target===e.currentTarget)closeOriginal()});

/* ---------- 待处理 ---------- */
let pendingEditId=null,pendingReturnFocus=null;

function pendingHTML(p){
  const editing=pendingEditId===p.id;
  return `<div class="pending-item${editing?' editing':''}" data-pending-item="${p.id}">
    <div class="pending-meta"><span>📍${escapeHTML(p.src)}</span><span>·</span><span>${escapeHTML(p.age)}</span><span class="pending-state">未解析</span></div>
    <div class="pending-preview">${escapeHTML(p.raw)}</div>
    ${editing?`<div class="pending-edit">
      <label class="flabel" for="p-title-${p.id}">任务名称</label>
      <input class="field" id="p-title-${p.id}" data-pending-title="${p.id}" value="${escapeHTML(p.title||'')}" placeholder="做什么，比如：提交心理健康课程心得" aria-label="任务名称">
      <label class="flabel gap">截止时间 <b>（不填也能存）</b></label>
      ${whenFieldHTML({id:`p-due-${p.id}`,mode:'due',ph:'说一句：明晚八点 / 周五 17:30',attrs:`data-pending-due="${p.id}"`})}
      <label class="flabel gap" for="p-note-${p.id}">详细说明 <b>（可不填）</b></label>
      <input class="field" id="p-note-${p.id}" data-pending-note="${p.id}" placeholder="交到哪、要注意什么">
      <div class="pending-actions" style="margin-top:0">
        <button class="pri" data-pending-save="${p.id}">保存为草稿</button>
        <button data-pending-cancel>取消</button>
      </div>
    </div>`:`<div class="pending-actions">
      <button data-pending-original="${p.id}">查看原文</button>
      <button data-pending-edit="${p.id}">补成任务</button>
      <button data-pending-keep="${p.id}">留着备忘</button>
      <button class="pending-ignore" data-pending-ignore="${p.id}">不是任务</button>
    </div>`}
  </div>`;
}

function paintPending(){
  if(!$('#pendingList'))return;
  $('#pendingTitle').textContent=PENDING.length?`待处理 ${PENDING.length} 条`:'没有待处理';
  $('#pendingDone').textContent=PENDING.length?'先放着':'返回';
  $('#pendingList').innerHTML=PENDING.length
    ?PENDING.map(pendingHTML).join('')
    :`<div class="pending-empty">都处理完了。</div>`;
}

/* ---------- 每日盘点 ---------- */
let digestReturnFocus=null;

const dgWhen=t=>t.g==='over'
  ?`已逾期 <b>${escapeHTML(t.age)}</b> · 截止 ${escapeHTML(t.due)}`
  :t.g==='none'
    ?`没写截止时间 · ${escapeHTML(t.rel)}`
    :`截止 ${escapeHTML(t.due)}${t.rel?` · ${escapeHTML(t.rel)}`:''}`;

function digestRow(t){
  return `<div class="dg-row" data-dg-open="${t.id}" role="button" tabindex="0" aria-label="打开 ${escapeHTML(t.title)}">
    <div class="dg-main">
      <div class="dg-t">${escapeHTML(t.title)}</div>
      <div class="dg-s">${dgWhen(t)}</div>
    </div>
    <span class="dg-arrow">›</span>
  </div>`;
}

function paintDigest(){
  const dp=digestPlan();
  $('#digestEyebrow').textContent=`每日盘点 · ${S.digestAt}`;
  $('#digestTitle').textContent = dp.freshN
    ? `${dp.date}，今天新进来 ${dp.freshN} 件`
    : `${dp.date}，今天没有新任务`;
  $('#digestMeta').textContent = '只列今天入库、还没做完的 · 点标题看详情';

  const freshSec=`<div class="dg-sec" data-tone="brand">
    <div class="dg-h"><span>＋</span>今天新进来 <b>${dp.freshN}</b> 件<span class="dg-note">只算今天入库、还没做完的 · 点标题看详情</span></div>
    ${dp.freshN?dp.fresh.map(digestRow).join(''):'<div class="dg-empty">今天没有新任务进到列表里。</div>'}
    ${dp.pendingN?`<div class="dg-pending">另有 ${dp.pendingN} 条断网时先收进来的原文（还没解析），联网后会自动变成任务 —— <button type="button" data-dg-pending>看待处理</button></div>`:''}
  </div>`;

  $('#digestBody').innerHTML=freshSec;
}
document.addEventListener('click',e=>{
  const open=e.target.closest('[data-dg-open]');
  if(!open)return;
  e.stopPropagation();
  const id=Number(open.getAttribute('data-dg-open'));
  closeDigest();
  openDrawer(id,null,null);
});

function openDigest(){
  digestReturnFocus=document.activeElement;
  paintDigest();
  $('#digestModal').classList.add('on');
  const sheet=$('#digestModal .digest-sheet');
  sheet.setAttribute('tabindex','-1');
  requestAnimationFrame(()=>sheet.focus({preventScroll:true}));
}
function closeDigest(){
  const was=$('#digestModal').classList.contains('on');
  $('#digestModal').classList.remove('on');
  if(was&&digestReturnFocus&&digestReturnFocus.isConnected)digestReturnFocus.focus();
}
function dgComplete(id){
  const t=T.find(x=>x.id===Number(id));if(!t)return;
  S.done.add(t.id);paint();paintRail();paintDigest();
  toast(`已完成「${t.title}」`,()=>{S.done.delete(t.id);paint();paintRail();paintDigest()});
}
function dgDrop(btn,id){
  if(!btn.dataset.armed){
    btn.dataset.armed='1';btn.classList.add('arm');btn.textContent='确认不做？';
    setTimeout(()=>{if(btn.dataset.armed&&btn.isConnected){btn.dataset.armed='';btn.classList.remove('arm');btn.textContent='不做了'}},4000);
    return;
  }
  const n=Number(id),t=T.find(x=>x.id===n);
  S.gone.add(n);paint();paintRail();paintDigest();
  toast(`已归档「${t?t.title:''}」，不再提醒`,()=>{S.gone.delete(n);paint();paintRail();paintDigest()});
}

/* 每日盘点的时刻设置：改完立刻生效，右栏、窗口、列表里的「X 点点名」全跟着变 */
function paintDigestSetting(){
  const t=S.digestAt,preset=['21:00','22:00','23:00'].includes(t),night=dgNight();
  $('#dgSetBig').textContent=t;
  $('#dgSetWhen').textContent=night?'今晚':'每天';
  const meta=$('#dgSetMeta');
  meta.textContent=S.dnd?'勿扰中 · 顺延':'每天一次';
  meta.classList.toggle('warn',S.dnd);
  $$('#dgSetChips [data-at]').forEach(b=>{
    const key=b.dataset.at;
    b.classList.toggle('sel',key===t||(key==='custom'&&!preset));
  });
  $('#dgSetCustom').classList.toggle('hide',preset);
  if(!preset)$('#dgAtInput').value=t;
}

function paintAutoSetting(){
  const box=$('#autoChips');if(!box)return;
  const on=S.autoRemind,meta=$('#autoMeta'),btn=$('#autoToggle');
  if(meta){meta.textContent=on?`开着 · ${S.autoTiers.length} 档`:'已关闭';meta.classList.toggle('warn',!on)}
  if(btn){btn.textContent=on?'一键关闭':'重新打开';btn.classList.toggle('on',!on);btn.style.display=''}
  if(btn){const row=btn.closest('.set-row');if(row)row.style.display=''}
  const sorted=[...S.autoTiers].map((t,i)=>({t,i})).sort((a,b)=>tierMin(b.t)-tierMin(a.t));
  box.classList.toggle('off',!on);
  box.innerHTML=sorted.map(({t,i})=>`<button data-tier="${i}" ${on?'':'disabled'}>${tierLabel(t)}</button>`).join('')
    +`<button data-tier="custom" class="${S.autoCustom&&on?'sel':''}" ${on?'':'disabled'}>自定义</button>`;
  const showCustom=on&&S.autoCustom;
  const custom=$('#autoCustom');if(custom)custom.classList.toggle('hide',!showCustom);
  if(showCustom){
    $('#autoTiers').innerHTML=S.autoTiers.map((t,i)=>`<div class="tier-row${t.u==='小时'?' is-hour':''}">
      <span class="tn">${i+1}</span>
      <input type="number" min="1" max="30" value="${t.n}" data-i="${i}" data-k="n" aria-label="第 ${i+1} 档提前数量">
      <span class="unit"><select data-i="${i}" data-k="u" aria-label="第 ${i+1} 档单位"><option${t.u==='天'?' selected':''}>天</option><option${t.u==='小时'?' selected':''}>小时</option></select></span>
      <span class="tw"><span class="tl">那天的</span><input type="text" value="${t.u==='天'?t.at:''}" placeholder="16:30" data-i="${i}" data-k="at" ${t.u==='天'?'':'disabled'} aria-label="第 ${i+1} 档时刻"></span>
    </div>`).join('');
  }
  paintChaseSetting();
  if(curDrawerId&&$('#drawer').classList.contains('on')){
    const sc=$('#drawer').scrollTop;openDrawer(curDrawerId,null,curDrawerKid);$('#drawer').scrollTop=sc;
  }
}

/** 自动提醒设置落盘：开关 + 四档，服务端顺手重排所有未完成任务 */
async function saveAutoSettings(msg){
  try{
    const r=await DDG.post('/api/settings',{autoRemind:S.autoRemind,autoTiers:S.autoTiers});
    if(r&&Array.isArray(r.autoTiers)&&r.autoTiers.length)S.autoTiers=r.autoTiers;
    if(r&&typeof r.autoRemind==='boolean')S.autoRemind=r.autoRemind;
    paintAutoSetting();
    if(msg)toast(msg);
  }catch(e){
    toast('自动提醒没保存：'+e.message);
  }
}

function paintChaseSetting(){
  const btn=$('#chaseToggle'),meta=$('#chaseMeta'),box=$('#chaseChips'),cus=$('#chaseCustom');
  if(!btn)return;
  const on=S.chaseOn,preset=!S.chaseCustom&&CHASE_PRESET.includes(+S.chaseMin);
  btn.textContent=on?'一键关闭':'重新打开';
  btn.classList.toggle('on',!on);
  meta.textContent=on?`开着 · 截止前 ${chaseMinText(S.chaseMin)}`:'已关闭';
  meta.classList.toggle('warn',!on);
  box.classList.toggle('off',!on);
  $$('#chaseChips [data-min]').forEach(b=>{
    const k=b.dataset.min;
    b.disabled=!on;
    b.classList.toggle('sel',k==='custom'?!preset:(preset&&+k===+S.chaseMin));
  });
  cus.classList.toggle('hide',!(on&&!preset));
  if(!preset)$('#chaseMinInput').value=S.chaseMin;
  paintAddChase();
}

function paintDndSetting(){
  const btn=$('#dndSetBtn'),meta=$('#dndSetMeta'),sel=$('#dndSetCustom');
  if(!btn)return;
  const until=dndUntil(),preset=DND_PRESET.includes(+S.dndFor);
  btn.textContent=S.dnd?'关掉勿扰':'打开勿扰';
  btn.classList.toggle('on',S.dnd);
  meta.textContent=S.dnd?`开着 · 到 ${until}`:'关着';
  meta.classList.toggle('warn',S.dnd);
  $$('#dndSetChips [data-for]').forEach(b=>{
    const k=b.dataset.for;
    b.classList.toggle('sel',k==='custom'?!preset:(preset&&+k===+S.dndFor));
  });
  sel.classList.toggle('hide',preset);
  if(!preset)$('#dndHours').value=S.dndFor;
}

function setDigestAt(v){
  if(!/^\d{1,2}:\d{2}$/.test(v))return;
  S.digestAt=v.length===4?'0'+v:v;
  paintDigestSetting();paintRail();paintDigest();paint();
  toast(`每日盘点改到 ${S.digestAt}`);
}

$('#digestClose').onclick=closeDigest;
$('#digestDone').onclick=closeDigest;
$('#digestModal').addEventListener('click',e=>{if(e.target===e.currentTarget)closeDigest()});

/* ---------- 追杀时刻：整屏硬拦 ---------- */
/* 蟑螂素材：一张真实俯视摄影的抠图（去白背、去水印、边缘羽化），四档色差当四只不同的虫 */
const RZ=[
'data:image/webp;base64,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',
'data:image/webp;base64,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',
'data:image/webp;base64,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',
'data:image/webp;base64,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'
];
const RZ_RATIO=640/433;

/* 满屏乱爬：三层景深（远景 / 中景 / 贴脸），每只一条闭合爬行回路，改用 WAAPI 走 transform */
let swarmBuilt=false;
function buildSwarm(){
  const box=$('#roachSwarm');if(!box||swarmBuilt)return;
  const W=box.clientWidth||innerWidth,H=box.clientHeight||innerHeight;if(!W||!H)return;
  swarmBuilt=true;
  const area=W*H,mob=W<620;
  const calm=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rnd=(a,b)=>a+Math.random()*(b-a);
  /* 四张素材只写进样式表一次（不塞进 190 个行内样式，省内存），元素只挂 .v0–.v3 */
  if(!document.getElementById('rzCss')){
    const st=document.createElement('style');st.id='rzCss';
    st.textContent=RZ.map((d,i)=>`.roach .spr.v${i}{background-image:url("${d}")}`).join('\n');
    document.head.appendChild(st);
  }
  /* 小只的远景挑深色那两张，不然缩到 30px 会被反光冲成灰木屑 */
  const pickIdx=k=>k==='far'?(Math.random()<.7?(Math.random()<.5?1:2):0):Math.floor(Math.random()*RZ.length);
  /* 密度按面积走：远景铺底最密，中景压一层，贴脸的几只负责"大" */
  const layers=[
    {k:'far', n:Math.max(26,Math.min(280,Math.round(area/(mob?4200:4600)))), w:[mob?16:19,mob?29:36], op:[.58,.88], dur:[7,15], reach:.5},
    {k:'mid', n:Math.max(14,Math.min(110,Math.round(area/(mob?9500:10000)))), w:[mob?34:40,mob?56:74], op:[.82,1], dur:[10,20], reach:.8},
    {k:'near',n:Math.max(3, Math.min(26,Math.round(area/(mob?40000:48000)))), w:[mob?66:84,mob?112:162],op:[.94,1],  dur:[13,26], reach:1}
  ];
  const put=(w,l,t,op,cls)=>{
    const h=Math.round(w/RZ_RATIO);
    const el=document.createElement('div');
    el.className='roach '+cls;
    el.style.cssText=`width:${w}px;height:${h}px;left:${l}%;top:${t}%;margin-left:${-w/2}px;margin-top:${-h/2}px;opacity:${op}`;
    el.innerHTML='<div class="spr"></div>';
    el.firstChild.className='spr v'+pickIdx(cls);
    box.appendChild(el);
    return {el,h};
  };
  for(const L of layers){
    for(let i=0;i<L.n;i++){
      const w=Math.round(rnd(L.w[0],L.w[1]));
      const {el,h}=put(w,rnd(-7,107).toFixed(2),rnd(-7,107).toFixed(2),rnd(L.op[0],L.op[1]).toFixed(2),L.k);
      if(L.k==='near')
        el.style.filter=Math.random()<.42
          ? `blur(${rnd(1.1,2.6).toFixed(2)}px)`
          : `drop-shadow(0 ${Math.max(2,Math.round(h*.035))}px ${Math.max(3,Math.round(h*.05))}px rgba(56,34,14,.28))`;
      else if(L.k==='mid'&&Math.random()<.55)   /* 中景给一半加接触阴影，不然像贴纸浮着 */
        el.style.filter=`drop-shadow(0 ${Math.max(1,Math.round(h*.04))}px ${Math.max(2,Math.round(h*.05))}px rgba(56,34,14,.22))`;
      if(calm)continue;
      el.classList.add('crawl');
      /* 爬行回路：先按当前朝向一段一段往前走（边走边小幅转向），再原路折回起点，
         首尾重合所以循环没有跳帧 */
      const a0=Math.round(rnd(0,360));
      const pts=[{x:0,y:0,a:a0}];
      let cx=0,cy=0,ang=a0;
      const steps=3+Math.floor(Math.random()*4);
      for(let k=0;k<steps;k++){
        ang+=rnd(-64,64);
        const d=rnd(20,76)*L.reach;
        cx+=Math.cos(ang*Math.PI/180)*d;
        cy+=Math.sin(ang*Math.PI/180)*d;
        pts.push({x:cx,y:cy,a:ang});
      }
      const back=pts.slice(0,-1).reverse().slice(1);
      el.style.transform=`translate(0px,0px) rotate(${a0}deg)`;
      el.animate(pts.concat(back).map(p=>({transform:`translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) rotate(${p.a.toFixed(0)}deg)`})),
        {duration:rnd(L.dur[0],L.dur[1])*1000,iterations:Infinity,easing:'ease-in-out',delay:-rnd(0,9000)});
    }
  }
  /* 贴脸的那几只：只在大屏上出现，一半身子探出画外 + 重度虚化，当前景用 */
  if(W>=900&&!calm){
    const spots=[[-6,-4,32],[104,-2,26],[-5,103,30],[103,102,34],[46,-9,24]];
    for(const [l,t,w] of spots){
      const px=Math.round(W*w/100);
      const {el,h}=put(px,l,t,'1','near');
      el.style.filter=`blur(${(px/70).toFixed(1)}px)`;
    }
  }
}

const ROACH={id:null,today:2};
const roachAtOf=t=>{const ms=dueMs(t);if(!isFinite(ms))return '—';
  const d=new Date(ms-S.chaseMin*60000);return pad2(d.getHours())+':'+pad2(d.getMinutes())};
function openRoach(id){
  const t=T.find(x=>x.id===Number(id))||T.find(x=>x.g==='today');
  if(!t)return;
  ROACH.id=t.id;
  $('#roachAt').textContent=roachAtOf(t);
  $('#roachCount').textContent=`今天第 ${ROACH.today} 次`;
  $('#roachTitle').textContent=t.title;
  $('#roachSub').textContent=[t.sub,t.src||'手动记的'].filter(Boolean).join(' · ');
  $('#roachRule').innerHTML=`你给自己定的：<b>截止前 ${chaseMinFull(S.chaseMin)}</b>还没打勾，就得被它拦一次。`;
  const m=S.chaseMin,over=t.g==='over',big=$('#roachClock');
  big.classList.toggle('late',over);
  if(over){big.textContent=t.age||'已经过点';$('#roachClockUnit').textContent=''}
  else{
    const v=m>=1440?[Math.round(m/1440*10)/10,'天后截止']:m>=120?[Math.round(m/60*10)/10,'小时后截止']:[m,'分钟后截止'];
    big.textContent=v[0];$('#roachClockUnit').textContent=v[1];
  }
  $('#roachDue').innerHTML=over
    ?`${escapeHTML(t.due)} 截止 · <span class="shut">提交口已经关了，补交得找老师</span>`
    :`${escapeHTML(t.due)} 截止 · 提交口还开着`;
  $('#roachModal').classList.add('on');
  document.body.style.overflow='hidden';
  buildSwarm();
  $('#roachSwarm').getAnimations({subtree:true}).forEach(an=>an.play());
  setTimeout(()=>$('#roachSheet').focus(),60);
}
function closeRoach(){
  $('#roachModal').classList.remove('on');
  document.body.style.overflow='';
  /* 关掉就把爬行冻住，不占着 CPU 空转 */
  $('#roachSwarm').getAnimations({subtree:true}).forEach(an=>an.pause());
}
function roachNudge(){
  const sh=$('#roachSheet');
  sh.classList.remove('shake');void sh.offsetWidth;sh.classList.add('shake');
  toast('这个关不掉 —— 只有「现在就去做」这一条路');
}
$('#roachModal').addEventListener('click',e=>{if(e.target===$('#roachModal'))roachNudge()});
/* 现在就去做：撤掉拦截，把人送回列表并高亮那一条（不替用户打勾） */
$('#roachDone').onclick=()=>{
  const n=Number(ROACH.id),t=T.find(x=>x.id===n);
  closeRoach();
  const row=document.querySelector(`.row[data-id="${n}"]`);
  if(row){
    row.scrollIntoView({block:'center'});
    row.classList.remove('flash');void row.offsetWidth;row.classList.add('flash');
    setTimeout(()=>row.classList.remove('flash'),2100);
  }
  toast(t?`去干「${t.title}」—— 做完回来打勾`:'去干吧 —— 做完回来打勾');
};
$('#roachSetLink').onclick=()=>{
  closeRoach();openSet();document.querySelector('#setModal .tabs [data-s="rem"]').click();
  setTimeout(()=>$('#chaseSec').scrollIntoView({block:'center'}),80);
};
$('#roachPreview').onclick=()=>{
  const off=!S.chaseOn;
  $('#setModal').classList.remove('on');
  openRoach(3);
  if(off)toast('追杀时刻现在关着 —— 这是预览，真到点不会弹');
};

function openPending(){
  if(!$('#pendingModal'))return;
  pendingReturnFocus=document.activeElement;
  pendingEditId=null;
  paintPending();
  $('#pendingModal').classList.add('on');
  requestAnimationFrame(()=>$('#pendingClose').focus());
}

function closePending(){
  const m=$('#pendingModal');if(!m)return;
  const wasOpen=m.classList.contains('on');
  m.classList.remove('on');
  pendingEditId=null;
  if(wasOpen&&pendingReturnFocus&&pendingReturnFocus.isConnected)pendingReturnFocus.focus();
}

function editPending(id){
  pendingEditId=id;
  paintPending();
  requestAnimationFrame(()=>{const input=$(`[data-pending-title="${id}"]`);if(input)input.focus()});
}

function savePendingDraft(id){
  const p=PENDING.find(x=>x.id===id);
  const item=$(`[data-pending-item="${id}"]`);
  if(!p||!item)return;
  const titleInput=item.querySelector('[data-pending-title]');
  const dueInput=item.querySelector('[data-pending-due]');
  const noteInput=item.querySelector('[data-pending-note]');
  const title=titleInput.value.trim();
  if(!title){
    titleInput.style.borderColor='var(--red)';
    titleInput.focus();
    toast('先写一个任务名称，再存草稿');
    return;
  }
  const rawDue=(dueInput.value||'').trim();
  const note=noteInput.value.trim();
  const index=PENDING.findIndex(x=>x.id===id);
  const taskId=Math.max(0,...T.map(x=>x.id))+1;
  let due='无截止时间',rel='草稿 · 24 小时后问你一次',g='none';
  if(rawDue){
    const pr=parseWhenText(rawDue,{mode:'due'});
    if(!pr.ok){dueInput.classList.add('bad');dueInput.focus();toast('那个时间没听懂，比如「明晚八点」');return}
    const d=new Date(pr.ms);
    due=`${d.getMonth()+1}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    rel='草稿 · 按你说的时间提醒';
    const dayGap=Math.floor((pr.ms-DAY0)/864e5);
    g=pr.ms<T_NOW?'over':dayGap<=0?'today':dayGap===1?'tomorrow':dayGap<=7?'week':'later';
  }
  const task={
    id:taskId,g,title,
    sub:note||'手动补全 · 待联网核对原文',
    src:p.src,snip:p.raw.replace(/\s+/g,' ').slice(0,34)+(p.raw.length>34?'…':''),
    due,rel,draft:true,added:'今天'
  };
  T.push(task);
  ORIGINALS[taskId]=p.raw;
  PENDING.splice(index,1);
  pendingEditId=null;
  paint();paintRail();paintPending();
  toast(`已保存为草稿「${title}」`,()=>{
    const i=T.findIndex(x=>x.id===taskId);
    if(i>=0)T.splice(i,1);
    delete ORIGINALS[taskId];
    PENDING.splice(index,0,p);
    paint();paintRail();paintPending();
  });
}

function ignorePending(id){
  const index=PENDING.findIndex(x=>x.id===id);
  if(index<0)return;
  const [p]=PENDING.splice(index,1);
  if(pendingEditId===id)pendingEditId=null;
  paintPending();paintRail();
  toast('已标记为不是任务，原文已归档',()=>{
    PENDING.splice(index,0,p);
    paintPending();paintRail();
  });
}

function keepPending(id){
  const index=PENDING.findIndex(x=>x.id===id);
  if(index<0)return;
  const [p]=PENDING.splice(index,1);
  if(pendingEditId===id)pendingEditId=null;
  const item={
    id:'k'+(++keepSeq),
    title:p.title||keepTitle(p.raw),
    src:(p.src||'手动存').split('·')[0].trim(),
    snip:p.raw.replace(/\s+/g,' ').trim().slice(0,64),
    raw:p.raw,at:KEEP_BASE
  };
  KEEP.unshift(item);
  paintPending();paintRail();paint();
  toast('已留在备忘 · 不进今天，也不提醒',()=>{
    const i=KEEP.findIndex(x=>x.id===item.id);
    if(i>=0)KEEP.splice(i,1);
    PENDING.splice(index,0,p);
    paintPending();paintRail();paint();
  });
}

function saveKeepAsTask(id){
  const i=KEEP.findIndex(x=>x.id===id);
  if(i<0)return;
  const k=KEEP[i],row=$(`[data-keep-item="${id}"]`);
  if(!row)return;
  const ti=row.querySelector('[data-keep-title]'),du=row.querySelector('[data-keep-due]');
  const title=(ti.value||'').trim();
  if(!title){ti.style.borderColor='var(--red)';ti.focus();toast('写个任务名称，再放进去');return}
  const rawDue=(du.value||'').trim();
  const taskId=Math.max(0,...T.map(x=>x.id))+1;
  let due='无截止时间',rel='刚放进 · 24 小时后问你一次',g='none';
  if(rawDue){
    const pr=parseWhenText(rawDue,{mode:'due'});
    if(!pr.ok){du.classList.add('bad');du.focus();toast('那个时间没听懂，比如「明晚八点」');return}
    const d=new Date(pr.ms);
    due=`${d.getMonth()+1}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    rel='刚放进 · 按你说的时间提醒';
    const dayGap=Math.floor((pr.ms-DAY0)/864e5);
    g=pr.ms<T_NOW?'over':dayGap<=0?'today':dayGap===1?'tomorrow':dayGap<=7?'week':'later';
  }
  T.push({id:taskId,g,title,sub:'',src:k.src,snip:k.snip,due,rel,added:'今天'});
  ORIGINALS[taskId]=k.raw;
  KEEP.splice(i,1);keepEditId=null;
  paint();paintRail();
  toast(`已变成任务「${title}」`,()=>{
    const j=T.findIndex(x=>x.id===taskId);
    if(j>=0)T.splice(j,1);
    delete ORIGINALS[taskId];
    KEEP.splice(i,0,k);
    paint();paintRail();
  });
}

function delKeep(id){
  const i=KEEP.findIndex(x=>x.id===id);
  if(i<0)return;
  const [k]=KEEP.splice(i,1);
  if(keepEditId===id)keepEditId=null;
  paint();paintRail();
  toast('已删掉这条记录',()=>{KEEP.splice(i,0,k);paint();paintRail()});
}

if($('#pendingClose'))$('#pendingClose').onclick=closePending;
if($('#pendingDone'))$('#pendingDone').onclick=closePending;
if($('#pendingModal'))$('#pendingModal').addEventListener('click',e=>{if(e.target===e.currentTarget)closePending()});

/* ---------- 动作 ---------- */
function cfFlash(id){
  const s=$('#cf-saved-'+id);if(!s)return;
  s.classList.add('on');clearTimeout(s._t);
  s._t=setTimeout(()=>s.classList.remove('on'),1500);
}
function cfSetState(id,state,msg){
  const c=CONF.find(x=>x.id===id);if(!c)return;
  const before=c.state;c.state=state;
  if(state==='wait')c.waited=0;
  if(curConfId===id){closeDrawer();paint()}else{paint();paintRail()}
  if(msg)toast(msg,()=>{
    c.state=before;paint();paintRail();
    if(typeof persistConfState==='function')persistConfState(id,before);
  });
}
async function completeTask(id){
  const t=T.find(x=>x.id===Number(id));if(!t)return;
  if(!t.uid){toast('这条还没落库，刷新一下再试');return}
  S.done.add(t.id);paint();paintRail();
  try{
    // 以前这里只改内存：勾完刷新就回来了。必须写库后再重拉。
    await DDG.post('/api/action',{id:t.uid,type:'done'});
    await DDG.reload();
  }catch(e){
    S.done.delete(t.id);paint();paintRail();
    toast('没勾上：'+e.message);
    return;
  }
  queueDeliver(t);
}
/* 删除 = 移入回收站。它本身就是可逆的，所以不再弹二次确认，也不进撤销条 */
function trashTask(id){
  const t=T.find(x=>x.id===Number(id));if(!t)return;
  S.gone.add(t.id);
  S.trash.unshift({t,at:T_NOW});
  clearUndo();
  closeDrawer();paint();paintRail();
  toast(`已移入回收站：「${t.title}」`);
}
function restoreTask(id){
  const sid=String(id);
  if(sid.startsWith('keep:')){
    DDG.post('/api/keep',{restore:sid.slice(5)}).then(()=>DDG.reload()).then(()=>toast('已恢复，回到备忘')).catch(e=>toast(e.message));
    return;
  }
  const i=S.trash.findIndex(x=>x.t.id===Number(id));if(i<0)return;
  const rec=S.trash.splice(i,1)[0];
  S.gone.delete(rec.t.id);
  if(!T.some(x=>x.id===rec.t.id))T.unshift(rec.t);
  paint();paintRail();
  toast(`已恢复「${rec.t.title}」`);
}

/* ---------- 事件 ---------- */
document.addEventListener('click',e=>{
  /* AI：起步步骤 / 拆解 */
  const aiGo=e.target.closest('[data-ai-steps],[data-ai-split]');
  if(aiGo){e.stopPropagation();
    const force=Boolean(aiGo.dataset.aiForce);
    const stepsId=aiGo.dataset.aiSteps!=null?Number(aiGo.dataset.aiSteps):null;
    const splitId=aiGo.dataset.aiSplit!=null?Number(aiGo.dataset.aiSplit):null;
    if(stepsId!=null)runAiSteps(stepsId,force);
    else if(splitId!=null)runAiSplit(splitId,force);
    return}

  /* 监督：两个输入框 → 发邀请 / 撤销；链接和状态都来自后端 */
  const supSaveBtn=e.target.closest('[data-sup-save]');
  if(supSaveBtn){e.stopPropagation();
    const t=T.find(x=>x.id===Number(supSaveBtn.dataset.supSave));if(!t)return;
    const sec=supSaveBtn.closest('.d-sec');
    const nmIn=sec.querySelector('[data-sup-name]'),mlIn=sec.querySelector('[data-sup-mail]');
    const name=(nmIn.value||'').trim(),email=(mlIn.value||'').trim();
    if(!name){toast('先填个称呼 —— 他收到邮件才知道是谁拉的');nmIn.focus();return}
    if(email&&!mailOK(email)){toast('邮箱看着不对，检查一下 @ 前后');mlIn.focus();return}
    const target=supSaveBtn.dataset.supTarget||null;
    const ki=supSaveBtn.dataset.supKi==null?null:Number(supSaveBtn.dataset.supKi);
    supSaveBtn.disabled=true;supSaveBtn.textContent='发送中…';
    supSave(t.id,name,email,target).then(async()=>{
      await loadSup(t,true);
      toast(email?`邀请已生成 —— 到期还没勾，就发到 ${email}`:(ki!=null?'这一步盯着了，但没填邮箱，到期不会自动发信':'盯着了，但没填邮箱，到期不会自动发信'));
    }).catch(async()=>{
      await loadSup(t,true);
      toast('没发出去，稍后再试一次');
    });
    return}

  const supCancelBtn=e.target.closest('[data-sup-cancel]');
  if(supCancelBtn){e.stopPropagation();
    const key=supCancelBtn.dataset.supCancel||'';
    const t=T.find(x=>String(x.id)===String(key).split(':')[0]);
    if(!t)return;
    const ki=String(key).includes(':')?Number(String(key).split(':')[1]):null;
    const kid=ki!=null?(t.kids||[])[ki]:null;
    supCancelBtn.disabled=true;supCancelBtn.textContent='撤销中…';
    supCancel(t.id,kid&&kid.uid).then(async()=>{
      await loadSup(t,true);
      toast(ki!=null?'这一步改回跟整件事一样了':'已撤销监督，他收不到后续邮件了');
    }).catch(async()=>{
      await loadSup(t,true);
      toast('没撤掉，稍后再试一次');
    });
    return}

  const copyBtn=e.target.closest('[data-copy-url]');
  if(copyBtn){e.stopPropagation();
    const inp=document.getElementById('supUrl');
    const v=inp?inp.value:'';
    if(!v)return;
    const ok=()=>toast('链接已复制');
    const fallback=()=>{try{inp.select();document.execCommand('copy');ok()}catch{toast('复制失败，手动选中吧')}};
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(v).then(ok).catch(fallback);
    else fallback();
    return}

  const at=e.target.closest('#dgSetChips [data-at]');
  if(at){e.stopPropagation();
    if(at.dataset.at==='custom'){
      $$('#dgSetChips [data-at]').forEach(b=>b.classList.toggle('sel',b===at));
      $('#dgSetCustom').classList.remove('hide');$('#dgAtInput').focus();return}
    setDigestAt(at.dataset.at);return}

  const openD=e.target.closest('[data-open-digest]');
  if(openD){e.stopPropagation();openDigest();return}

  const dgDone=e.target.closest('[data-dg-done]');
  if(dgDone){e.stopPropagation();dgComplete(dgDone.dataset.dgDone);return}

  const dgDue=e.target.closest('[data-dg-due]');
  if(dgDue){e.stopPropagation();closeDigest();openDrawer(dgDue.dataset.dgDue,'due');return}

  const dgDropBtn=e.target.closest('[data-dg-drop]');
  if(dgDropBtn){e.stopPropagation();dgDrop(dgDropBtn,dgDropBtn.dataset.dgDrop);return}

  const dgPend=e.target.closest('[data-dg-pending]');
  if(dgPend){e.stopPropagation();closeDigest();openPending();return}

  const openP=e.target.closest('[data-open-pending]');
  if(openP){e.stopPropagation();openPending();return}

  const pOriginal=e.target.closest('[data-pending-original]');
  if(pOriginal){e.stopPropagation();openOriginal('pending:'+pOriginal.dataset.pendingOriginal);return}

  const pEdit=e.target.closest('[data-pending-edit]');
  if(pEdit){e.stopPropagation();editPending(pEdit.dataset.pendingEdit);return}

  const pSave=e.target.closest('[data-pending-save]');
  if(pSave){e.stopPropagation();savePendingDraft(pSave.dataset.pendingSave);return}

  const pCancel=e.target.closest('[data-pending-cancel]');
  if(pCancel){e.stopPropagation();pendingEditId=null;paintPending();return}

  const pIgnore=e.target.closest('[data-pending-ignore]');
  if(pIgnore){e.stopPropagation();ignorePending(pIgnore.dataset.pendingIgnore);return}

  const pKeep=e.target.closest('[data-pending-keep]');
  if(pKeep){e.stopPropagation();keepPending(pKeep.dataset.pendingKeep);return}

  const kTask=e.target.closest('[data-keep-task]');
  if(kTask){e.stopPropagation();keepEditId=kTask.dataset.keepTask;paint();
    requestAnimationFrame(()=>{const inp=$(`[data-keep-title="${kTask.dataset.keepTask}"]`);if(inp){inp.focus();inp.select()}});return}

  const kSave=e.target.closest('[data-keep-save]');
  if(kSave){e.stopPropagation();saveKeepAsTask(kSave.dataset.keepSave);return}

  const kCancel=e.target.closest('[data-keep-cancel]');
  if(kCancel){e.stopPropagation();keepEditId=null;paint();return}

  const kOrigin=e.target.closest('[data-keep-origin]');
  if(kOrigin){e.stopPropagation();openOriginal('keep:'+kOrigin.dataset.keepOrigin);return}

  const kDel=e.target.closest('[data-keep-del]');
  if(kDel){e.stopPropagation();delKeep(kDel.dataset.keepDel);return}

  const kAdd=e.target.closest('[data-keep-add]');
  if(kAdd){e.stopPropagation();openKeepAdd();return}

  /* 待确认：列表行 → 详情页 */
  const cfOpen=e.target.closest('[data-cf-open]');
  if(cfOpen){e.stopPropagation();openConfDrawer(cfOpen.dataset.cfOpen);return}

  const cfAddBtn=e.target.closest('[data-conf-add]');
  if(cfAddBtn){e.stopPropagation();openConfAdd();return}

  /* 完成后那条询问 */
  const dvYes=e.target.closest('[data-dv-yes]');
  if(dvYes){e.stopPropagation();
    const cur=DELIVER.shift();
    if(cur){
      const rec={id:'c'+(++confSeq),title:cur.title,src:'完成时补记',due:cur.due,doneAt:'刚刚',
        waited:0,state:'wait',to:'',ch:'',shot:'',shotSrc:'',note:''};
      CONF.unshift(rec);paint();paintRail();
      (async()=>{
        try{
          const saved=await window.DDG.post('/api/conf',{
            title:rec.title,due:rec.due,taskId:cur.uid||null,src:rec.src,doneAt:rec.doneAt,
          });
          if(saved&&saved.item&&saved.item.id)rec.id=saved.item.id;
        }catch(e){
          CONF.splice(CONF.indexOf(rec),1);paint();paintRail();
          toast('待确认没记上：'+e.message);
        }
      })();
      toast('已记进「待确认」。渠道、交给谁在那条里补',
        ()=>{CONF.splice(CONF.indexOf(rec),1);S.done.delete(cur.id);paint();paintRail();
          window.DDG.post('/api/conf',{del:rec.id}).catch(()=>{});});
    }
    paintDeliver();return}

  const dvSkip=e.target.closest('[data-dv-skip]');
  if(dvSkip){e.stopPropagation();
    const cur=DELIVER.shift();paintDeliver();
    if(cur)toast(`已完成「${cur.title}」`,()=>{S.done.delete(cur.id);paint();paintRail()});
    return}

  const dvUndo=e.target.closest('[data-dv-undo]');
  if(dvUndo){e.stopPropagation();
    const id=Number(dvUndo.dataset.dvUndo);
    S.done.delete(id);
    const i=DELIVER.findIndex(x=>x.id===id);if(i>=0)DELIVER.splice(i,1);
    paint();paintRail();paintDeliver();
    toast('已经改回待办');return}

  const cfCh=e.target.closest('[data-cf-ch]');
  if(cfCh){e.stopPropagation();
    const c=CONF.find(x=>x.id===cfCh.dataset.cfCh);if(!c)return;
    c.ch=c.ch===cfCh.dataset.ch?'':cfCh.dataset.ch;
    if(curConfId===c.id)refreshConfDrawer();
    paint();cfFlash(c.id);return}

  const cfOk=e.target.closest('[data-cf-ok]');
  if(cfOk){e.stopPropagation();cfSetState(cfOk.dataset.cfOk,'ok','记下了：收进「应该没事了」，不再提醒');return}

  const cfBack=e.target.closest('[data-cf-back]');
  if(cfBack){e.stopPropagation();cfSetState(cfBack.dataset.cfBack,'back','被退回了 —— 已经放回「今天」，原文和截止时间都还在');return}

  const cfAgain=e.target.closest('[data-cf-again]');
  if(cfAgain){e.stopPropagation();
    const c=CONF.find(x=>x.id===cfAgain.dataset.cfAgain);if(!c)return;
    c.state='wait';c.waited=0;
    if(curConfId===c.id)refreshConfDrawer();
    paint();paintRail();
    toast('重新进「等你确认」。3 天没动静它自己归档');return}

  const cfUndo=e.target.closest('[data-cf-undo]');
  if(cfUndo){e.stopPropagation();cfSetState(cfUndo.dataset.cfUndo,'wait','撤回「待确认」了');return}

  const cfShot=e.target.closest('[data-cf-shot-del]');
  if(cfShot){e.stopPropagation();
    const c=CONF.find(x=>x.id===cfShot.dataset.cfShotDel);if(!c)return;
    const old=c.shot,oldSrc=c.shotSrc;c.shot='';c.shotSrc='';
    if(curConfId===c.id)refreshConfDrawer();else paint();
    toast('截图已移除',()=>{c.shot=old;c.shotSrc=oldSrc;
      if(curConfId===c.id)refreshConfDrawer();else paint()});return}

  /* 手动记一笔：渠道 / 移除截图 */
  const addCh=e.target.closest('[data-cfadd-ch]');
  if(addCh){e.stopPropagation();
    confDraft.ch=confDraft.ch===addCh.dataset.cfaddCh?'':addCh.dataset.cfaddCh;
    paintConfAddCh();return}

  const addShotDel=e.target.closest('[data-cfadd-shotdel]');
  if(addShotDel){e.stopPropagation();confDraft.shot='';confDraft.shotSrc='';paintConfAddShot();return}

  /* 撞车预警：一键提前一天 */
  const ce=e.target.closest('[data-crash-early]');
  if(ce){e.stopPropagation();
    const ms=Number(ce.dataset.crashEarly),add=$('#addDue');
    const asText=x=>{const d=new Date(x);return `${d.getMonth()+1}月${d.getDate()}日 ${pad2(d.getHours())}:${pad2(d.getMinutes())}`};
    if(add&&$('#addModal').classList.contains('on')){
      ADD_DUE_MS=ms;add.value=asText(ms);paintWhen(add);paintAddChase();paintAddCrash();
      toast('提前了一天，那天还空着');return}
    const fd=$('#fDue');
    if(fd){
      fd.value=asText(ms);
      if(document.querySelector('#drawer.on')){commitDueInput(fd)}
      else{const sl=document.querySelector('[data-crash-for="due"]');if(sl)sl.innerHTML=crashHTML(ms)}
      return}
  }

  const original=e.target.closest('[data-show-original]');
  if(original){e.stopPropagation();openOriginal(original.dataset.showOriginal);return}

  const tick=e.target.closest('[data-tick]');
  if(tick){e.stopPropagation();completeTask(tick.dataset.tick);return}

  const back=e.target.closest('[data-back-big]');
  if(back){e.preventDefault();e.stopPropagation();openDrawer(back.dataset.backBig);return}

  const kid=e.target.closest('[data-kid]');
  if(kid){e.stopPropagation();
    const t=T.find(x=>x.id===Number(kid.dataset.kid));if(!t||!t.kids)return;
    const i=Number(kid.dataset.ki), k=t.kids[i];if(!k)return;
    const redo=()=>{if($('#drawer').classList.contains('on'))openDrawer(t.id,null,curDrawerKid)};
    k.done=k.done?0:1;
    if(k.done)S.kidCur[t.id]=i;
    const allDone=recomputeDone(t);
    paint();paintRail();redo();
    if(k.done){
      toast(allDone
        ?`${activeKids(t).length} 步都勾完了 —— 「${t.title}」也跟着算完了`
        :`勾掉一步：${k.t}`,
        ()=>{k.done=0;recomputeDone(t);paint();paintRail();redo()});
    }else{
      toast(`这一步又挂回去了：${k.t}`,
        ()=>{k.done=1;recomputeDone(t);paint();paintRail();redo()});
    }
    return}

  const kSkip=e.target.closest('[data-kid-skip]');
  if(kSkip){e.stopPropagation();
    const t=T.find(x=>x.id===Number(kSkip.dataset.kidSkip));
    const i=Number(kSkip.dataset.ki);
    if(!t||!t.kids||!t.kids[i])return;
    if(activeKids(t).length<=1){toast('只剩这一步了 —— 整条不想做的话，去下面「放弃」');return}
    const k=t.kids[i];
    k.skip=1;k.done=0;recomputeDone(t);paint();paintRail();
    openDrawer(t.id);
    toast(`跳过这一步：${k.t}`,()=>{k.skip=0;recomputeDone(t);paint();paintRail();openDrawer(t.id,null,i)});
    return}

  const kUnskip=e.target.closest('[data-kid-unskip]');
  if(kUnskip){e.stopPropagation();
    const t=T.find(x=>x.id===Number(kUnskip.dataset.kidUnskip));
    const i=Number(kUnskip.dataset.ki);
    if(!t||!t.kids||!t.kids[i])return;
    const k=t.kids[i];
    k.skip=0;recomputeDone(t);paint();paintRail();
    if($('#drawer').classList.contains('on'))openDrawer(t.id,null,curDrawerKid);
    toast(`这一步恢复了：${k.t} · ${kidWhen(k)} 前勾掉`);
    return}

  const kidSnooze=e.target.closest('[data-kid-snooze]');
  if(kidSnooze){e.stopPropagation();
    const t=T.find(x=>x.id===Number(kidSnooze.dataset.kidSnooze));
    const i=Number(kidSnooze.dataset.ki);
    if(!t||!t.kids||!t.kids[i])return;
    const k=t.kids[i], oldDue=kidDueMs(k), oldAt=k.at;
    const nextDue=oldDue+Number(kidSnooze.dataset.min)*60000;
    k.dueMs=nextDue;
    if(Number.isFinite(nextDue)){const nd=new Date(nextDue);k.at=`${pad2(nd.getHours())}:${pad2(nd.getMinutes())}`}
    paint();paintRail();
    if($('#drawer').classList.contains('on'))openDrawer(t.id,null,curDrawerKid);
    const past=Number.isFinite(nextDue)&&Number.isFinite(t.dueMs)&&nextDue>t.dueMs;
    toast(`「${k.t}」挪到 ${kidWhen(k)}（原来 ${fmtAt(oldDue)}）${past?` · 已经越过整件事 ${t.due} 的红线`:''}`,
      ()=>{k.dueMs=oldDue;k.at=oldAt;paint();paintRail();if($('#drawer').classList.contains('on'))openDrawer(t.id,null,curDrawerKid)});
    return}

  const kidDetail=e.target.closest('[data-kid-detail]');
  if(kidDetail){e.stopPropagation();
    const t=T.find(x=>x.id===Number(kidDetail.dataset.kidDetail));
    const i=Number(kidDetail.dataset.ki);
    if(!t||!t.kids||!t.kids[i])return;
    S.kidCur[t.id]=i;
    paint();
    openDrawer(t.id,null,i);
    return}

  const kidAdd=e.target.closest('[data-kid-add]');
  if(kidAdd){e.stopPropagation();
    toast('加一步：会插在最后一段后面，时间自动排开，各自提醒');
    return}

  const next=e.target.closest('[data-kid-next]');
  if(next){e.stopPropagation();
    const t=T.find(x=>x.id===Number(next.dataset.kidNext));
    if(!t)return;
    const k=t.kids&&t.kids.find(x=>!x.done);
    if(k){
      k.done=1;paint();paintRail();
      if(k.uid){
        DDG.post('/api/action',{id:k.uid,type:'done'})
          .then(()=>DDG.reload())
          .catch(e=>{k.done=0;paint();paintRail();toast('没勾上：'+e.message)});
      }
      toast(`完成一段：${k.t}`,()=>{
        k.done=0;paint();paintRail();
        if(k.uid)DDG.post('/api/action',{id:k.uid,type:'undone'}).then(()=>DDG.reload()).catch(()=>{});
      });
    }
    else completeTask(t.id);   /* 没拆段，或每一段都做完了 → 整件完成 */
    return}

  const ai=e.target.closest('[data-ai]');
  if(ai){e.stopPropagation();openDrawer(ai.dataset.ai,ai.dataset.jump||'ai');return}

  const rs=e.target.closest('[data-restore]');
  if(rs){e.stopPropagation();restoreTask(rs.dataset.restore);return}

  const dl=e.target.closest('[data-del]');
  if(dl){e.stopPropagation();trashTask(dl.dataset.del);return}

  const un=e.target.closest('[data-unsub]');
  if(un){e.stopPropagation();
    const key=un.dataset.unsub;
    const tid=Number(String(key).split(':')[0]);
    const t=T.find(x=>x.id===tid);if(!t)return;
    const ki=String(key).includes(':')?Number(String(key).split(':')[1]):null;
    const kid=ki!=null?(t.kids||[])[ki]:null;
    supCancel(t.id,kid&&kid.uid).then(async()=>{
      await loadSup(t,true);
      await loadSupAll(true);
      toast('已撤销监督，他收不到后续邮件了');
    }).catch(()=>toast('没撤掉，稍后再试一次'));
    return}

  const exp=e.target.closest('[data-expand]');
  if(exp){e.stopPropagation();S.expandOver=!S.expandOver;paint();return}

  const go=e.target.closest('[data-go]');
  if(go){e.preventDefault();if($('#digestModal').classList.contains('on'))closeDigest();S.view=go.dataset.go;S.q='';$('#q').value='';paint();window.scrollTo(0,0);return}

  const f=e.target.closest('[data-f]');
  if(f){e.stopPropagation();S.filter=f.dataset.f;paint();return}

  const dIn=e.target.closest('[data-due-in]');
  if(dIn){e.stopPropagation();applyDuePreset(dIn.dataset.dueIn);return}

  const dMore=e.target.closest('[data-due-more]');
  if(dMore){e.stopPropagation();
    const body=document.querySelector('#drawer .dmore-body');
    if(body){const hid=body.classList.toggle('hide');
      dMore.setAttribute('aria-expanded',hid?'false':'true');
      dMore.textContent=hid?'说个具体时间 ›':'收起 ‹';
      if(!hid)setTimeout(()=>{const f=$('#fDue');if(f)f.focus()},60)}
    return}

  const rAdd=e.target.closest('[data-rem-add]');
  if(rAdd){e.stopPropagation();
    const box=document.querySelector('#drawer .rem-when');
    if(box){const hid=box.classList.toggle('hide');
      if(!hid)setTimeout(()=>{const i=box.querySelector('input');if(i)i.focus()},60)}
    return}

  const rQuick=e.target.closest('[data-rem-quick]');
  if(rQuick){e.stopPropagation();
    const ton=rQuick.dataset.remQuick==='tonight';
    addReminder(ton?atToday(22,0):atTomorrow(8,0),rQuick.textContent.trim());
    return}

  const rMute=e.target.closest('[data-rem-mute]');
  if(rMute){e.stopPropagation();
    const t=T.find(x=>x.id===Number(curDrawerId));
    if(!t||!t.uid){toast('这条还没落库');return}
    const on=rMute.dataset.remMute==='on';
    rMute.disabled=true;
    DDG.post('/api/remind',{id:t.uid,muteAll:on})
      .then(()=>DDG.reload())
      .then(()=>refreshDrawer())
      .then(()=>toast(on?'本条提醒已关闭：自动和手动都不响':'本条提醒已重新打开'))
      .catch(err=>{rMute.disabled=false;toast(err.message)});
    return}

  const rAuto=e.target.closest('[data-rem-auto]');
  if(rAuto){e.stopPropagation();
    const on=rAuto.dataset.remAuto==='on';
    if(typeof setAutoRemind==='function')setAutoRemind(on);
    return}

  const rNode=e.target.closest('[data-rem-node]');
  if(rNode){e.stopPropagation();
    const t=T.find(x=>x.id===Number(curDrawerId));
    if(!t||!t.uid){toast('这条还没落库');return}
    const on=rNode.dataset.remNodeOn==='1';
    const body={id:t.uid};
    if(on)body.nodeOn=rNode.dataset.remNode;else body.nodeOff=rNode.dataset.remNode;
    rNode.disabled=true;
    DDG.post('/api/remind',body)
      .then(()=>DDG.reload())
      .then(()=>refreshDrawer())
      .then(()=>toast(on?'这一档已打开':'这一档已关，其他档照旧'))
      .catch(err=>{rNode.disabled=false;toast(err.message)});
    return}

  const rDel=e.target.closest('[data-rem-at]');
  if(rDel){e.stopPropagation();
    const at=rDel.dataset.remAt;
    if(at&&typeof delReminder==='function')delReminder(at);
    return}

  const off=e.target.closest('[data-off]');
  if(off){e.preventDefault();if(typeof setAutoRemind==='function')setAutoRemind(false);return}

  const os=e.target.closest('[data-open-set]');
  if(os){e.preventDefault();openSet();document.querySelector('#setModal .tabs [data-s="rem"]').click();return}

  if(e.target.closest('.stick')||e.target.closest('a')||e.target.closest('button'))return;
  const r=e.target.closest('[data-id]');if(r)openDrawer(r.dataset.id);
});

$('#drawer').addEventListener('keydown',e=>{
  if(e.key!=='Enter'&&e.key!==' ')return;
  const r=e.target.closest('[data-kid-detail]');
  if(r){e.preventDefault();r.click()}
});

$('#main').addEventListener('keydown',e=>{
  if(e.key!=='Enter')return;
  const cf=e.target.closest('[data-cf-open]');
  if(cf){e.preventDefault();openConfDrawer(cf.dataset.cfOpen);return}
  const r=e.target.closest('[data-id]');if(r)openDrawer(r.dataset.id);
});

$('#nav').addEventListener('click',e=>{
  const b=e.target.closest('.nav');if(!b||!b.dataset.v)return;
  S.view=b.dataset.v;S.q='';keepQ='';$('#q').value='';paint();window.scrollTo(0,0);
});

function paint(){
  // 首屏遮罩只揭一次：真正画过内容之后才把「正在读任务…」拿掉
  try{if(!document.body.classList.contains('ddg-ready'))document.body.classList.add('ddg-ready')}catch{}
  const m=$('#main');
  m.classList.toggle('cf-page',S.view==='confirm');
  $$('.nav',$('#nav')).forEach(n=>n.classList.toggle('on',n.dataset.v===S.view));
  $('#nKeep').textContent=KEEP.length;
  $('#nConf').textContent=CONF.filter(c=>c.state==='wait').length;
  $('#nav [data-v="habit"] b').textContent=HABITS.length;
  $('#nTrash').textContent=S.trash.length;
  $('#shell').classList.toggle('no-rail',S.view==='habit'||S.view==='done'||S.view==='keep'||S.view==='confirm'||S.view==='trash');
  $('#nav').querySelector('[data-v="today"]').classList.toggle('hot',live().some(t=>t.g==='over'));
  if(S.q.trim())return paintSearch(m);
  if(S.view==='keep')return paintKeep(m);
  if(S.view==='confirm')return paintConfirm(m);
  if(S.view==='habit')return paintHabit(m);
  if(S.view==='done')return paintDone(m);
  if(S.view==='trash')return paintTrash(m);
  if(S.view==='timeline')return paintTimeline(m);
  return paintToday(m);
}

$('#mask').onclick=closeDrawer;
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
    if($('#roachModal').classList.contains('on')){e.preventDefault();roachNudge();return}
    if($('#originalModal').classList.contains('on')){closeOriginal();return}
    if($('#digestModal').classList.contains('on')){closeDigest();return}
    if($('#pendingModal')&&$('#pendingModal').classList.contains('on')){closePending();return}
    closeDrawer();
    ['addModal','setModal','confAddModal','habitAddModal','keepAddModal'].forEach(k=>$('#'+k).classList.remove('on'));
    if(document.activeElement===$('#q')){$('#q').value='';S.q='';paint()}
  }
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();$('#q').focus()}
});
$('#q').addEventListener('input',e=>{S.q=e.target.value;paint()});
document.addEventListener('input',e=>{
  const cfTo=e.target.closest('[data-cf-to]');
  if(cfTo){const c=CONF.find(x=>x.id===cfTo.dataset.cfTo);if(c){c.to=cfTo.value;cfFlash(c.id)}return}
  const cfChIn=e.target.closest('[data-cf-ch-in]');
  if(cfChIn){const c=CONF.find(x=>x.id===cfChIn.dataset.cfChIn);if(c){c.ch=cfChIn.value;cfFlash(c.id)}return}
  const cfNote=e.target.closest('[data-cf-note]');
  if(cfNote){const c=CONF.find(x=>x.id===cfNote.dataset.cfNote);if(c){c.note=cfNote.value;cfFlash(c.id)}return}
  if(e.target.id==='fDue'){
    const slot=document.querySelector('[data-crash-for="due"]');
    if(slot)slot.innerHTML=e.target.value?crashHTML(Date.parse(e.target.value)):'';
    return;
  }
  if(e.target.dataset.keepQ==null)return;
  keepQ=e.target.value;paint();
  const inp=$('#keepQ');
  if(inp){inp.focus();inp.setSelectionRange(keepQ.length,keepQ.length)}
});
/* 待确认：贴截图。不传服务器，只在本地显示一张缩略 */
document.addEventListener('change',e=>{
  /* 提交前核对：只打勾，不改任务状态，不拦完成 */
  if(e.target.dataset&&e.target.dataset.chk!=null){
    const uid=e.target.dataset.chk,i=Number(e.target.dataset.ci);
    const t=T.find(x=>String(x.uid)===String(uid));if(!t)return;
    const key=chkKey(uid,i);
    if(e.target.checked)S.chk.add(key);else S.chk.delete(key);
    saveChk();
    const lab=e.target.closest('.chk');if(lab)lab.classList.toggle('on',e.target.checked);
    const left=chkLeft(t),cnt=document.getElementById('d-chk-count');
    if(cnt){cnt.textContent=left?`还有 ${left} 项没核对`:'都核对过了';cnt.classList.toggle('warn',!!left)}
    chkDirty=true;
    return;
  }
  /* 内容：改名称 / 详细说明 → 立即生效，并留一条十分钟可撤 */
  if(e.target.id==='fTitle'||e.target.id==='fSub'){
    const t=T.find(x=>x.id===Number(curDrawerId));if(!t)return;
    const key=e.target.id==='fTitle'?'title':'sub';
    const v=e.target.value.trim();
    if(key==='title'&&!v){toast('名称不能空着');e.target.value=t.title;return}
    const before=t[key];
    if(v===before)return;
    t[key]=v;
    refreshDrawer();paint();paintRail();
    toast(`已改${key==='title'?'名称':'说明'}：「${v}」`,()=>{t[key]=before;refreshDrawer();paint();paintRail()});
    return;
  }
  if(e.target.id==='cfAddFile'){
    const fl=e.target.files&&e.target.files[0];if(!fl)return;
    if(!/^image\//.test(fl.type)){toast('这个不是图片。截图或拍照都行；PDF 就先在下面写一句文件名');e.target.value='';return}
    const rd=new FileReader();
    rd.onload=()=>{confDraft.shot=fl.name;confDraft.shotSrc=rd.result;paintConfAddShot()};
    rd.readAsDataURL(fl);return;
  }
  const f=e.target.closest('[data-cf-file]');if(!f)return;
  const file=f.files&&f.files[0];if(!file)return;
  const c=CONF.find(x=>x.id===f.dataset.cfFile);if(!c)return;
  if(!/^image\//.test(file.type)){toast('这个不是图片。截图或拍照都行；PDF 就先在下面写一句文件名');f.value='';return}
  const r=new FileReader();
  r.onload=()=>{c.shot=file.name;c.shotSrc=r.result;
    if(curConfId===c.id)refreshConfDrawer();else paint();cfFlash(c.id)};
  r.readAsDataURL(file);
});

const openSet=()=>{$('#setModal').classList.add('on');paintCapSetting();paintDigestSetting();paintDndSetting();paintAutoSetting()};
let chkDirty=false;
/* 顶栏胶囊不再演示三态循环：点它直接到设置里的剪贴板开关 */
$('#liveBtn').onclick=()=>{openSet();document.querySelector('#setModal .tabs [data-s="cap"]').click()};
if($('#pendBtn'))$('#pendBtn').onclick=openPending;
if($('#offlineFix'))$('#offlineFix').onclick=openSet;
const paintDndButton=()=>{
  const b=$('#dndBtn');if(!b)return;
  b.classList.toggle('on',S.dnd);
  b.setAttribute('aria-pressed',String(S.dnd));
  b.textContent=S.dnd?`勿扰 · 到 ${dndUntil()}`:'勿扰';
};
const setDnd=v=>{
  const before={dnd:S.dnd,until:S.dndUntil};
  S.dnd=v;
  if(!v)S.dndUntil=0;
  paintDndButton();paintRail();paintDigestSetting();paintDndSetting();
  if(window.DDG&&typeof DDG.post==='function'){
    DDG.post('/api/dnd',v?{minutes:Math.round((+S.dndFor||3)*60)}:{off:true})
      .then(r=>{
        if(!r)return;
        S.dnd=!!r.on;
        S.dndUntil=r.on?Date.parse(r.until)||0:0;
        if(r.minutes)S.dndFor=Number(r.minutes)||S.dndFor;
        paintDndButton();paintRail();paintDigestSetting();paintDndSetting();
      })
      .catch(e=>{S.dnd=before.dnd;S.dndUntil=before.until;paintDndButton();paintRail();paintDigestSetting();paintDndSetting();toast('勿扰没保存：'+e.message)});
  }
};
$('#dndBtn').onclick=()=>setDnd(!S.dnd);
$('#dndSetBtn').onclick=()=>{setDnd(!S.dnd);toast(S.dnd?`勿扰已打开，到 ${dndUntil()} 自动恢复`:'勿扰已关掉')};
$$('#dndSetChips [data-for]').forEach(b=>b.onclick=()=>{
  const k=b.dataset.for;
  if(k==='custom'){$('#dndSetCustom').classList.remove('hide');$('#dndHours').focus();paintDndSetting();return}
  S.dndFor=+k;S.dndCustom=false;
  if(S.dnd)setDnd(true);else paintDndSetting();
  toast(S.dnd?`这次只关 ${k} 小时，到 ${dndUntil()} 恢复`:`以后开勿扰默认关 ${k} 小时`);
});
$('#autoToggle').onclick=()=>{
  S.autoRemind=!S.autoRemind;
  if(!S.autoRemind)S.autoCustom=false;
  paintAutoSetting();
  saveAutoSettings(S.autoRemind?`自动提醒已打开：按 ${S.autoTiers.length} 档重排`:'自动提醒已全部关掉，只留你手动加的时间');
};
$('#autoChips').addEventListener('click',e=>{
  const b=e.target.closest('[data-tier]');if(!b)return;
  if(!S.autoRemind){toast('自动提醒现在是关着的，先点「重新打开」');return}
  const k=b.dataset.tier;
  S.autoCustom=k==='custom'?!S.autoCustom:true;
  paintAutoSetting();
  if(S.autoCustom)$('#autoCustom').scrollIntoView({block:'nearest'});
});
$('#autoTiers').addEventListener('change',e=>{
  const el=e.target.closest('[data-i]');if(!el)return;
  const i=+el.dataset.i,k=el.dataset.k,t=S.autoTiers[i];if(!t)return;
  if(k==='n')t.n=Math.max(1,Math.min(30,Math.round(+el.value||1)));
  else if(k==='u')t.u=el.value;
  else if(el.value)t.at=el.value;
  paintAutoSetting();
  saveAutoSettings(`第 ${i+1} 档：${tierLabel(t)}`);
});
$('#autoReset').onclick=()=>{S.autoTiers=JSON.parse(AUTO_DEFAULT);paintAutoSetting();saveAutoSettings('已恢复默认四档')};

/* 追杀时刻（全局） */
$('#chaseToggle').onclick=async()=>{
  const next=!S.chaseOn;
  S.chaseOn=next;paintChaseSetting();
  try{
    const r=await DDG.saveChaseDefault({enabled:next});
    if(r&&r.chase){S.chaseOn=!!r.chase.enabled;S.chaseMin=r.chase.minutes;paintChaseSetting()}
    toast(next?`追杀时刻已打开：默认截止前 ${chaseMinText(S.chaseMin)} 弹一次`:'追杀时刻已全局关掉：到点不再全屏拦，温和提醒照旧');
  }catch(e){S.chaseOn=!next;paintChaseSetting();toast(e.message)}
};
$('#chaseChips').addEventListener('click',e=>{
  const b=e.target.closest('[data-min]');if(!b)return;
  if(!S.chaseOn){toast('追杀时刻现在是关着的，先点「重新打开」');return}
  const k=b.dataset.min;
  if(k==='custom'){
    S.chaseCustom=true;paintChaseSetting();
    $('#chaseMinInput').focus();$('#chaseMinInput').select();
    return;
  }
  const prev=S.chaseMin;
  S.chaseCustom=false;S.chaseMin=+k;paintChaseSetting();
  DDG.saveChaseDefault({minutes:+k})
    .then(r=>{if(r&&r.chase){S.chaseMin=r.chase.minutes;paintChaseSetting()}toast(`默认改成截止前 ${chaseMinText(S.chaseMin)} 弹一次，没单独设过的任务都跟着变`)})
    .catch(e=>{S.chaseMin=prev;paintChaseSetting();toast(e.message)});
});
$('#chaseMinInput').addEventListener('change',e=>{
  const v=Math.max(5,Math.min(4320,Math.round(+e.target.value||60)));
  const prev=S.chaseMin;
  e.target.value=v;S.chaseMin=v;S.chaseCustom=true;paintChaseSetting();
  DDG.saveChaseDefault({minutes:v})
    .then(r=>{if(r&&r.chase){S.chaseMin=r.chase.minutes;paintChaseSetting()}toast(`默认改成截止前 ${chaseMinText(S.chaseMin)} 弹一次，没单独设过的任务都跟着变`)})
    .catch(err=>{S.chaseMin=prev;paintChaseSetting();toast(err.message)});
});
$('#dndHours').addEventListener('change',e=>{
  const v=Math.max(1,Math.min(24,Math.round(+e.target.value||3)));
  e.target.value=v;S.dndFor=v;S.dndCustom=true;
  if(S.dnd)setDnd(true);else paintDndSetting();
  toast(S.dnd?`这次只关 ${v} 小时，到 ${dndUntil()} 恢复`:`以后开勿扰默认关 ${v} 小时`);
});
/* ---------- 记一条：追杀时刻 ---------- */
let ADD_DUE_MS=null,ADD_CHASE_MS=null;
const chaseAt=()=>{
  if(S.addChase==='at')return ADD_CHASE_MS||0;
  if(!S.chaseOn)return 0;
  const due=ADD_DUE_MS||0;
  return due?due-(S.addChase==='def'?S.chaseMin:CHASE_MIN[S.addChase])*60000:0;
};
function paintAddChase(){
  const when=$('#addChaseWhen'),box=$('#addChaseBox');
  if(box)box.classList.toggle('hide',S.addChase!=='at');
  $$('#addChaseChips button').forEach(b=>b.classList.toggle('on',b.dataset.c===S.addChase));
  const defBtn=$('#addChaseChips button[data-c="def"]');
  defBtn.textContent=S.chaseOn?`跟默认 · 前 ${chaseMinText(S.chaseMin)}`:'不拦（全局已关）';
  const ms=chaseAt();
  when.classList.remove('warn');
  if(S.addChase==='def'&&!S.chaseOn){
    when.innerHTML='设置里「追杀时刻」是<b>关着</b>的，「跟默认」等于这条不会拦你。想拦就选下面某一档，或说一个钟点。';
    when.classList.add('warn');return;
  }
  if(S.addChase==='at'&&!ADD_CHASE_MS){
    when.textContent='说一个具体的日子和钟点 —— 到点还没打勾，全屏拦你一次。';return;
  }
  if(!ms){
    when.innerHTML='这条还没填截止时间 —— 追杀时刻是从截止时间往前推的。先填上截止时间，或者点「自定义」挑个钟点。';
    when.classList.add('warn');return;
  }
  if(ms<=T_NOW){
    when.innerHTML='按 <b>'+fmtAt(ms)+'</b> 算已经过了 —— 记下之后会立刻拦你一次。';
    when.classList.add('warn');return;
  }
  when.innerHTML='到 <b>'+fmtAt(ms)+'</b> 还没打勾，全屏拦你一次。只拦这一条，勿扰也挡不住。';
}
$('#addChaseChips').addEventListener('click',e=>{
  const b=e.target.closest('button[data-c]');if(!b)return;
  S.addChase=b.dataset.c;
  if(S.addChase==='at'&&!ADD_CHASE_MS&&ADD_DUE_MS){
    const d=ADD_DUE_MS-S.chaseMin*60000;
    if(d>0){
      ADD_CHASE_MS=d;
      const x=new Date(d),inp=$('#addChaseAt');
      if(inp){inp.value=`${x.getMonth()+1}月${x.getDate()}日 ${pad2(x.getHours())}:${pad2(x.getMinutes())}`;paintWhen(inp)}
    }
  }
  paintAddChase();
});
function paintAddCrash(){
  const cr=document.querySelector('[data-crash-for="add"]');if(!cr)return;
  cr.innerHTML=ADD_DUE_MS?crashHTML(ADD_DUE_MS):'';
}

$('#addBtn').onclick=()=>{
  S.addChase='def';ADD_CHASE_MS=null;ADD_DUE_MS=null;
  ADD_CHK_EXTRA=[];
  const cs=$('#addChkSay');if(cs){cs.value='';const co=cs.parentElement.querySelector('[data-chk-out]');if(co)co.innerHTML=''}
  const ac=$('#addChaseAt');if(ac){ac.value='';const ao=ac.parentElement.querySelector('[data-when-out]');if(ao)ao.innerHTML=''}
  const ad=$('#addDue');if(ad){ad.value='';const ao=ad.parentElement.querySelector('[data-when-out]');if(ao)ao.innerHTML=''}
  paintAddChase();
  const cr=$('#addCrash');if(cr)cr.innerHTML='';
  $('#addSay').value='';$('#addParsed').innerHTML='';
  $('#addMore').classList.add('hide');$('#addMoreBtn').setAttribute('aria-expanded','false');
  $('#addMoreBtn').textContent='再补充 ›';
  $('#addModal').classList.add('on');setTimeout(()=>$('#addSay').focus(),40);
};
$('#addCancel').onclick=()=>$('#addModal').classList.remove('on');
$('#cfAddOk').onclick=submitConfAdd;
$('#cfAddCancel').onclick=()=>$('#confAddModal').classList.remove('on');
$('#cfAddSay').addEventListener('input',paintConfAddParsed);
$('#cfAddSay').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();submitConfAdd()}});
$('#confAddModal').addEventListener('click',e=>{if(e.target===e.currentTarget)$('#confAddModal').classList.remove('on')});
$('#addSay').addEventListener('input',paintAddParsed);
$('#addSay').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();commitSay()}});
$('#addMoreBtn').onclick=()=>{
  const open=$('#addMore').classList.toggle('hide');
  $('#addMoreBtn').setAttribute('aria-expanded',open?'false':'true');
  $('#addMoreBtn').textContent=open?'再补充 ›':'收起 ‹';
};
$('#addOk').onclick=()=>commitSay();
/* ---------- 说一句时间：边打边解析，回车或「定」落定 ---------- */
async function commitWhen(inp){
  const act=inp.dataset.whenAct||'';
  if(act==='due')return commitDueInput(inp);
  if(act==='rem')return commitRemInput(inp);
  if(act==='kid')return commitKidInput(inp);
  if(act==='chase'){
    const id=inp.dataset.whenTarget||'';
    if(!id){toast('先打开一条任务');return}
    const raw0=inp.value.trim();
    const rel=chaseRelMinutes(raw0);
    const done=(r)=>{
      if(!r)return;
      toast(r.note||'追杀时刻改好了');
      DDG.reload().then(()=>typeof refreshDrawer==='function'&&refreshDrawer());
    };
    if(rel){
      paintWhenOut(inp,{ok:true,text:'截止前 '+chaseMinText(rel)});
      DDG.setChase(id,{minutes:rel}).then(done).catch(e=>toast(e.message));
      return;
    }
    const r=await whenResolve(inp);
    if(!r||!r.ok){toast('没听懂这个时间');return paintWhen(inp)}
    paintWhenOut(inp,r);
    DDG.setChase(id,{at:new Date(r.ms).toISOString()}).then(done).catch(e=>toast(e.message));
    return;
  }
  const r=await whenResolve(inp);
  if(!r||!r.ok)return paintWhen(inp);
  paintWhenOut(inp,r);
  if(act==='addchase'){ADD_CHASE_MS=r.ms;paintAddChase()}
  else if(act==='add'){ADD_DUE_MS=r.ms;paintAddChase();paintAddCrash()}
}
document.addEventListener('input',e=>{
  const inp=e.target.closest?e.target.closest('[data-when]'):null;
  if(!inp)return;
  const r=paintWhen(inp);
  const act=inp.dataset.whenAct||'';
  if(act==='add'){ADD_DUE_MS=r?r.ms:null;paintAddChase();paintAddCrash()}
  else if(act==='addchase'){ADD_CHASE_MS=r?r.ms:null;paintAddChase()}
});
document.addEventListener('keydown',e=>{
  if(e.key!=='Enter'||!e.target.closest)return;
  const inp=e.target.closest('[data-when]');
  if(!inp)return;
  e.preventDefault();commitWhen(inp);
});
document.addEventListener('click',e=>{
  const go=e.target.closest?e.target.closest('[data-when-go]'):null;
  if(!go)return;
  e.preventDefault();e.stopPropagation();
  const inp=go.parentElement.querySelector('[data-when]');
  if(inp)commitWhen(inp);
},true);
/* 设置里只填「几点」：16:30 / 下午四点半 / 晚上十点 */
document.addEventListener('change',e=>{
  const el=e.target;
  if(!el||!el.dataset)return;
  if(el.id==='dgAtInput'||el.dataset.k==='at'){
    const hm=parseHM(el.value);
    if(hm)el.value=hm;
    else if(el.dataset.k==='at'){const t=S.autoTiers[+el.dataset.i];if(t)el.value=t.at}
  }
},true);
$('#setBtn').onclick=openSet;
$('#setClose').onclick=()=>$('#setModal').classList.remove('on');
$('#dgAtInput').addEventListener('change',e=>{if(e.target.value)setDigestAt(e.target.value)});
$$('#setModal .tabs button').forEach(b=>b.onclick=()=>{
  $$('#setModal .tabs button').forEach(x=>x.classList.toggle('on',x===b));
  ['cap','rem','dnd','misc'].forEach(k=>$('#set-'+k).classList.toggle('hide',k!==b.dataset.s));
});
(()=>{const p=$('#purgeArm');let armed=false;
  p.onclick=()=>{
    if(!armed){armed=true;p.textContent='确认清除 2 件？再点一次';p.style.background='var(--red)';p.style.color='#fff';
      setTimeout(()=>{if(armed){armed=false;p.textContent='清除全部逾期（2 件）';p.style.background='';p.style.color='var(--red)'}},4000);return}
    armed=false;p.textContent='清除全部逾期（2 件）';p.style.background='';p.style.color='var(--red)';
    toast('原型：真面板里会要求输入任务数量再确认');
  };})();

/* 改动清单 */
/* 改动记录：不在页面上显示，只作为《新增功能》《后端判断设计》两份文档的事实来源 */
const REV=[
 ['F 可控性','追杀时刻能按任务单独设','之前设置页那个是全局的，详情页只有一行「截止前 1 小时（在设置里改）」的灰字，单条任务改不了。现在每条任务（普通任务和小步骤）的详情页都有独立一块：说一句「提前两小时」「今晚十点」就落到这条上，也能「恢复跟随默认」或「这条不拦」；自己设过的带 custom，之后改全局默认不会覆盖它。加一条时那句话里说「提前三小时追杀我」，AI 直接读成这条的追杀时刻。'],
 ['D 交互','时间选择器全部拆掉，改成说一句','原来要填时刻的地方都是日期 / 时间选择器：任务截止、这一步几点、提醒节点、存着和待处理转成任务、设置里的四档时刻和盘点时间。日历控件要求先把「明晚」换算成几月几号星期几，这一步纯属替控件着想。v3 全部换成一句话：说「明晚八点」「周五 17:30」「三天后」「提前两小时」，边打边在下面显示落成几点、还剩多久，认不出来就明说没听懂，回车或「定」落定。'],
 ['D 交互','提醒节点能加能删了','原来「＋ 加一个时间」和「今晚 22:00」只是两个按钮，点了什么都不发生，手动提醒是写死的假数据。v3 里它们真加：点一下就往这条任务的提醒列表里插一行，能直接说「今晚八点」，也能说「提前两小时」这种相对量（从这条的截止往前推，推穿了就拦下来说已经过了）；每一行右边有 ×，删掉能撤销。'],
 ['D 交互','截止改成点一下就定','原稿的截止是个日期选择器：心里想的是「明晚」，手上要先算成几月几号、星期几。v3 换成五个相对量按钮（今晚 / 明天下午 / 明晚 / 这周内 / 下周一），点完当场显示填出来的具体时刻；五个按钮都不合意，就展开说一句「周五 17:30」，边打边显示落成几点。改完截止，分组、提醒档、硬拦时刻、撞车预警一起重排 —— 原来那几个按钮只会亮一下，什么都不改。'],
 ['D 交互','「＋ 记一条」先说话，不再先填表','原来记一条要面对五个字段：名称、截止、补充说明、硬拦档、硬拦时间，每个字段都在问「这个要不要填」。v3 只留一个输入框，写「周五前交实验报告」回车就成一条：标题、截止、要不要进待确认、渠道都从这一句里读出来，读到的结果摆在下面一行小标签上，读错了展开「再补充」改。表格从入口降级成补充。'],
 ['G 文案','删掉所有解释性灰字','原来每个分区标题下、每个输入框下、每个开关旁边都有一句说明：这个模块管什么、为什么这么设计、改了会怎样。v3 把这些全删了，只留模块名和事实（状态、数量、时间、不可撤销）。判断标准：只在解释「这个模块是干嘛的」，删；删了会让人做错事，压成四个字以内。'],
 ['A 逻辑','焦点卡与顶部文案打架','原稿文案说「先把有机化学处理掉」，焦点卡却是数据结构大作业。v2 的焦点卡取逾期里最久的那件，文案跟着焦点走，两者永远同源，不会再各说各的。'],
 ['A 逻辑','逾期卡上的「帮我动手」','对一个提交口已经关了的任务说「帮你动手」没有意义。v2 把逾期和无期卡片上的按钮换成「⏰ 补个时间」—— 这才是它真正缺的东西。'],
 ['A 逻辑','「完成这一段」','原稿没说哪一段。v2 写成「✓ 完成这一段：写需求分析章节」，按钮自己回答「点了会发生什么」。'],
 ['B 危险','「清除全部逾期」退出主路径','清已完成是删历史，清逾期是删你还没做的事，原稿两者视觉权重几乎一样。v2 把它移到 设置 → 其他，并要连点两次。'],
 ['B 假承诺','右栏「下次解析 16:00」','定时唤醒会被平台跳过（实测约一半），任何「下次 X 点」都是做不到的承诺。v2 只报事实：上次几点、最老一条积压多久。'],
 ['B 假承诺','设置里的全局「自动提醒改档」','原稿提供了一个全局改档入口，但重排只认固定四档，改了根本不生效 —— 那是最坏的体验（假设置）。v2 先把假开关删掉、只留单条任务的入口；这一轮又把它做成真的：一键关闭 + 四档可改，改完立即重排，抽屉里的 [自动] 行也跟着变，而且关掉后每个受影响的地方都会说明「已关闭」。'],
 ['B 假承诺','「没有截止时间」的文案','原稿写「不提醒，但一直在」。v2 改成：不排自动提醒，但入库 24 小时后问你一次要不要补 —— 否则这类任务永远静默。'],
 ['C 缺失','离线 / 积压 三态','连不上云端时原稿毫无提示，用户会以为「今天没事」。v2：顶栏状态灯三态 + 离线细条 + 右栏待同步条数。点状态灯可切三种态。'],
 ['C 缺失','「不做这个了」','原稿唯一的出口是「删除」：真删、连历史一起没。v2 增加归档动作，做完还能撤销。'],
 ['C 缺失','周期任务进「今天」','原稿里习惯是独立世界，今天页看不到。v2 在首屏加一条：今天还有 2 个周期任务，几点，做了几个。'],
 ['C 缺失','逾期组显示「欠了多久」','原稿只有一个「已逾期 2」的数字。v2 补「共欠 2 件 · 最久 2 天 6 小时 · 每晚 22:00 一起点名，不逐个弹」。'],
 ['C 缺失','22:00 的欠账单','原稿的汇总弹窗报「今天新增 N 条」，对防漏是最没用的信息 —— 逾期一旦过了追杀窗口就再也不会提醒。v2 把它做成一张能当场处置的欠账单：欠着的（逾期 + 没写截止时间，这两类没有下一次提醒）、今天新进来还没做完的、明天最早一件；每行都能「做完了 / 补个时间 / 不做了」，零欠账就不弹。右栏预告和窗口读同一个 digestPlan()，不会再出现「说的」和「弹的」不一样。'],
 ['C 缺失','明天预览','今天页底部一行：明天 2 件，最早 18:00 那场考试。避免「今天清完了，明天一睁眼又炸」。'],
 ['C 缺失','周复盘','已完成页顶部：本周完成 6 件、平均提前 4.2 小时、最常拖的是高数作业。这是让人第二周还愿意打开它的东西。'],
 ['C 缺失','监督可撤销 / 会发邮件','原稿只能生成不能撤销，监督人永远收不到「他做完了」。v2 在详情页和右栏都能撤销，并写明他收邮件的时机。'],
 ['C 缺失','详情页可查看复制原文','任务详情顶部增加「显示原文」，保留复制时的原始换行与来源，不改写通知；可以复制原文，关闭原文层时仍停留在任务详情。'],
 ['C 缺失','待处理原文有了查看页','断网时复制的内容不只会躺在硬盘里。右栏只在有积压时露出一行「待处理 N 条」，点开能看原文、补标题和截止时间存成草稿，或标记为不是任务；后两种都可撤销。'],
 ['D 工程','窄屏、搜索、勾选','原稿是固定三栏，窄屏直接横溢出；搜索框只是装饰，Ctrl K 没反应；勾选点了没动静。v2 做了 1180 / 820 两档折叠，搜索真能过滤，勾选真能完成并可撤销。'],
 ['E 层级','每个框都能看出是干什么的','详情页七个分区统一成「图标 + 深色标题 + 右侧一句状态」的标题条，并用颜色分族：内容中性、截止时间琥珀、提醒品牌绿、监督紫、危险红；标题一度被写成「这条要做什么 / 什么时候提醒你 / 卡住了？让 AI 开个头」这种整句，第三轮又全部收回到两个字：内容 / 截止 / 提醒 / 监督 / 放弃 / AI —— 模块名直白到不用再补一句解释。输入框补上字段名标签。右栏四个模块加同色系竖条，周期任务、明天、周复盘、小任务都补了用途标签。'],
 ['F 可控性','自动提醒能一键关，也能改档','原稿四档写死，最多只能逐条任务关。v2 在设置里加了一键关闭：关掉后四档不响（到点硬拦另有开关，不受这里影响），抽屉里对应的 [自动] 行变成「已关闭」，底部提示改成「去设置打开」，不会出现「设置里关了、详情里还写着固定档」的矛盾。四档本身可改：点任一时间胶囊展开编辑，改数字、切天/小时、指定那天的几点，小时档按截止时间精确往前数；改完立即重排，还能一键恢复默认四档。'],
 ['F 可控性','设置里每个框都写清「管什么」','原稿四页设置是平铺的若干行，页首只有一句说明，看的人分不清「这行是状态还是开关」「这框改了会发生什么」。v2 每页开头一句「这页管什么」，每个框都有带图标的标题条，右侧直接标可动性：只看 / 开着 · 到几点 / 已关闭 / 删了找不回来；字段名改成问句（每天几点念、一次关多久）；术语换成日常话：自动档→自动提醒、最老一条积压→最早一条等了、本地镜像→本机留一份。勿扰页补了真正的开关和时长选择，和顶栏、右栏三处同步。'],
 ['F 可控性','每日盘点的时间能自己改','原稿的 22:00 写死在五个地方，你几点睡它不管。v2 在 设置 → 提醒 里加了一块「每日盘点」：21:00 / 22:00 / 23:00 三个常用点，或自定义任意时间。改完立刻生效 —— 右栏标题、盘点窗口抬头、今天页的「X 点点名」、逾期卡提示全部跟着变，因为读的是同一份设置，而不是五处手写。开着勿扰时到点不弹，顺延到勿扰结束后念一次；到点没开机就开机后补一次，内容按当时重算。'],
 ['F 可控性','追杀时刻单独成块：可一键关、可改默认','原稿把「到点硬拦」写成自动提醒块末尾的一句话，60 分钟写死，也没有开关 —— 想只关硬拦、留温和提醒就做不到。v2 在 设置 → 提醒 里给它单独一块（红色系，和温和提醒分开）：一键关闭；默认提前量五档预设（30 分 / 60 分 / 2 小时 / 3 小时 / 1 天）+ 自定义分钟数，改完作用到全局所有没单独调过的任务。「记一条」里的「跟默认」、详情页的「跟全局」都读同一份值，改完文案跟着变；全局关掉只影响没单独设过的任务，单条设过的照拦。'],
 ['E 层级','「今天的进度」改成能读出完成度的','原稿这块只有「已完成 2 件 / 连续打卡 6 天」两行，读完不知道今天还剩多少、欠几件、下一步该动哪件 —— 等于没说话。v2 换成能一眼读的量：大号「已完成 / 今天该清」分数 + 百分比，一条进度条（绿=已完成、灰=还没到点；逾期不占条，只在下面那行报数，免得红色填满看着像做了很多），下面「还剩 5 件 · 3 件逾期」和「下一件 20:00 · 体育打卡」；勾掉任何一件立刻重算、撤销也跟着回退，全清时条变整条绿并写「今天的都清完了」。原稿那行「连续打卡 6 天」直接去掉 —— 跟今天做完多少没关系，留着只会分心。'],
 ['C 缺失','追杀时刻真有页面：整屏占满，把决定逼出来','原稿只写了「到点硬拦」四个字，没有任何界面 —— 真到点要么什么都不发生，要么弹个随手能点掉的提醒，等于没拦。v2 补了一整屏硬拦页（不是小窗，是连顶栏带底部整屏铺满、下面什么都点不到）：顶部说清是哪一档到点、今天第几次；正文只回答三件事（拦的是哪条、为什么现在弹——你自己定的规矩、还剩多少缓冲）。出口只有一个：「现在就去做」—— 撤掉拦截、滚回列表并高亮那一条，等你自己回来打勾（不替你标完成）。没有「补个新时间」，也没有「不做这个了」「再给 10 分钟」：硬拦页不接受议价，想让它撤只有一条路，就是真去干。点遮罩、按 Esc 都关不掉，会抖一下并提示选出口。设置 → 提醒 → 追杀时刻 底部有「看看弹出来长什么样 →」入口。'],
 ['E 层级','满屏蟑螂在爬：把「被拦」变成看得见的压力','原稿只在文案里说「硬拦」，界面上一只虫都没有 —— 拦的威慑全靠想象。v2 让整屏铺满真蟑螂：素材是一张俯拍实拍图（去白背、去水印、边缘羽化）抠出来的透明图，四档色差当四只不同的虫，缩到 20px 还有甲壳反光；按面积密度分三层撒 300 只上下（远景 190 铺底、中景 90 压一层、贴脸 23 只负责「大」），每只自己一条闭合爬行回路（沿朝向一段段往前爬、边走边转，再原路折回起点，首尾重合所以循环不跳帧，7–26 秒一圈），脚下再叠 0.19 秒碎步；小的不做虚化、靠缩小自然变柔，中景一半加接触阴影不浮，贴脸的几只重度虚化当前景、一半身子探出画外。内容区半透明磨砂板（blur 8px）压在上面，蟑螂从板下爬过会虚掉一片 —— 满屏乱爬，又不至于让字压在虫子上看不清。四张素材只写进样式表一次、元素只挂 class，不当成 300 个行内 base64 塞进 DOM。减少动态偏好下只摆位置不做动画。'],
  ['A 逻辑','拆过的任务，详情页只留进度和入口','一个任务拆成 3 步之后，你实际面对的是「写需求分析章节」，不是「数据结构大作业」。原稿把父任务摆在最前：标题、父截止、父任务自己的四档提醒、三步缩在最下面一小块 —— 读一堆用不上的东西才看见今天要干的那段；上一版又在抽屉里原地展开每一步的提醒，抽屉里套抽屉，越滚越长。v2 把两层彻底拆开：大任务页只放大任务该管的六块 —— 进度条、内容、步骤清单（一行一个入口）、截止、监督（填个称呼和邮箱，撤销监督）、放弃；步骤清单里每行只有序号、标题、时间、状态和「›」，点进去才是它自己的任务页 —— 内容、截止、提醒、原文、AI、监督、放弃。小任务页和普通任务页长得一样，因为它本来就算一条任务。勾掉任何一步，进度条和父任务完成状态立刻跟着变；勾满全部，父任务自动算完成；跳过某步则分母跟着减。'],
  ['C 缺失','监督只要两个输入框，不弹窗也不进「设置」','原稿和上一版把监督做成一堆开关：盯哪几步、多久发一次、他能看到什么、他能做什么、有效期几天，还套了一层弹窗。v2 全砍掉，只在任务详情页的监督模块里留两个输入框 —— 对方怎么称呼、对方邮箱。填完点「发送监督邀请」就生效，到期没做完系统替他发信；已经填过就显示「监督中」，改完点保存，或者直接撤销。'],
  ['A 逻辑','拆过的任务，监督两层都能填，范围写清楚','监督挂在整件事上，但真正被催的是某一步。v2 让两层用同一套表单：大任务里填的，对全部小任务一起生效（模块里直接写明「对全部 N 个小任务一起生效」）；小任务里填的只作用到这一步，且不覆盖整件事那套 —— 没单独填时显示「跟整件事一样：老王 · xx@qq.com」，填了就只改这一步，随时可以「撤掉这一步的监督」回到继承。'],
  ['C 缺失','多一条出口：只存着','原稿和上一版的待处理页只有两个去处 —— 补成任务，或者不是任务（扔掉）。但学生收到的东西里，一大半不需要动手、却要留个底：考试范围、调课通知、闭馆时间、补办流程。做成任务会让今天直接爆掉，扔掉以后又查不到。v2 加了第三个去处「只存着」，并给它一个独立视图：不进今天、不提醒、按时间列着；存满 30 天的沉到最下面，但不删；搜索能直接命中；真要动手了点「变成任务」，原文跟着走，做过还能撤回。'],
  ['C 缺失','完成之后还有一段：待确认','原稿里「勾掉」就是终点：进已完成、再也不出现。但学生真正的焦虑在勾完之后 —— 文件进了系统，不知道算不算交；纸质交到讲台，不知道老师收没收到。v2 把完成拆成两段，但没有替用户做决定：勾掉之后不自动塞进待确认，只在底部浮出一句询问：是否记入「待确认」。选「是」就记进去，渠道和交给谁在那条详情里补；选「否」就结束，提示里带撤销，点错了还能改回待办。完成的那一刻不再让人挑渠道，只问一个是非；右边留一个「点错了」，勾错了当场改回待办。待确认页自己也有「＋ 记一笔」，当面交给老师、纸质投进箱子这种没经过系统的事，也能手动补一条。对方收到了就归档，被退回了它带着原文和截止时间跳回「今天」；3 天没人说话自动收进「应该没事了」。'],
  ['E 层级','待确认的列表只放核心信息','第一版把四个字段平铺在每张卡片上：交给谁、渠道、截图、备注各占一行，一屏只看得下两条，而用户扫这一页时只想回答一个问题 —— 这条到底交到没有。v2 按主任务列表的思路重做：每行只有标题、一行摘要（交给谁 · 什么渠道 · 有截图 · 等多久）、状态标签和一个箭头，输入框一个都不留；四个字段全部收进点开的详情页，按「交付 / 备注 / 结果」三块摆。列表用来看，详情用来改。'],
  ['G 文案','模块名一律两个字','「谁在盯着我」改成「监督」、「这条要做什么」改成「内容」、「整件事最晚什么时候完」改成「截止」、「交到哪了」改成「交付」、「还想记点什么」改成「备注」、「这条怎么收尾」改成「结果」、「卡住了？让 AI 开个头」改成「AI」、「这条不想做了」改成「放弃」。凡是得读完一整句才明白的，都压成两个字；右栏和设置页一起改（进度 / 监督 / 状态 / 盘点 / 剪贴板 / 提醒 / 硬拦 / 离线 / 清除），导航「全部任务」也并成「任务」。'],
  ['E 层级','卡片上不再带来源、添加时间和摘要','原来标题底下挂三样：📍渠道 · 添加时间、一句「原文摘要」、以及和标题几乎重复的摘要引文。扫一屏时这三样都不参与「这件要不要现在做」的判断，只是多一行灰字。现在卡片只留标题、补充说明、时间和进度；来源只在「显示原文」弹层里 —— 想知道是哪个应用、什么时候复制来的，点开原文，抬头那行就写着（应用 · 接收时间 · 复制时保存）；详情页正文不再重复一遍。'],
  ['A 逻辑','不再统计「第 N 次」','标题后面原来会挂「（第 2 次）」，表示同一件事被加了几次。这是把采集端的重复计数漏到了用户面前：一条实验报告被加两次，用户看到的不该是一个要理解一下的序号，而是根本不出现第二条。去重已经在采集端做掉，界面不再显示次数。'],
  ['C 缺失','设截止时间时顺带告诉你那天挤不挤','排期难不在单件事，在几件撞在同一天。原稿的截止输入是一个裸的时间框，填完不知道那天已经压了几件。v2 在「记一条」和详情页改期两处都加了一行判断：那天 0 件就说「还空着」，1 件说不算挤，两件以上直接列出来 —— 「11 月 25 日已经有 3 件到期了，这是第 4 件」，右侧再给一个「提前到 11 月 24 日」，点一下日期改过去、提醒跟着重排。不多一个日历视图，也不做拖拽。'],
  ['E 层级','内容块先给一句读法，主谓宾加粗（已撤回，见本轮最后一条）','详情页的「内容」原来只有两个输入框：名称、补充说明。名称是名词短语（「大学物理实验报告」），读完还是得自己拼出「谁、做什么、交给谁」。现在上面多一行从原文抽出来的句子 ——「11 月 16 日前，交 大学物理实验报告 的打印稿，命名「班级-姓名-学号」」—— 动作和它的对象用黑体加粗、字号抬半级，时间、渠道、地点、形态保持次级灰。加粗的位置由后端给（和第十二节那套 evidence 是同一份字符区间），前端只渲染、不自己判主谓宾；一句话短到只有动词和宾语（「交实验报告」）时，加粗等于全黑，那就不加粗，原样显示。'],
 ['B 交互','撤销留十分钟，删除进回收站','原来撤销躲在提示条里，三秒就没了 —— 改个截止时间想反悔，手慢一点就没机会。现在带撤销的动作（改截止、改名称和说明、勾完成、删提醒、改监督）都写进底部一条常驻条：「已改到明天 20:00 · 撤销」，留十分钟，下一次操作覆盖上一次；纯提示仍然只闪一下，不占这条。删除则单独走：全局去掉「不做这个了」，危险区只留「删除」，删掉的不弹二次确认、也不进撤销条，直接移入侧边栏「回收站」，写清「几分钟前删的 · 还剩几天」，点「恢复」原样回来（30 天后才真清）。删除本身就是可逆的，再叠一层「确认删除？再点一次」，等于让用户为一件能反悔的事多按一次。'],
  ['E 层级','「内容」不再挂来源灰字','内容块下面原来一直吊着一行灰字：📍微信 · 今天 10:12 · 「今天内收齐」—— 它跟你正在填的「名称」「补充说明」两个框说的不是一回事，读它不帮你改这一条，只是把「这条从哪来」又说了一遍；旁边还并着一个「显示原文」，等于同一件事开两个口。现在灰字整行去掉（手动记的那条连「手动记录 · 没有复制原文」一起去掉，不留一个点不动的空按钮），只留「显示原文」一个按钮；来源和复制时间进弹层再说：抬头一行「微信 · 今天 10:12 · 复制时保存」，想看再点。拆过的任务页、单步页、没拆过的任务页三处一起改，口径统一。'],
  ['E 层级','加粗那句删掉，「详细说明」收下提炼后的文字','「内容」上面原来单吊一行从原文抽出来的句子：主谓宾加粗、时间和渠道降成灰。本意是省掉「自己拼主谓宾」，三处问题却绕不过去 —— 加粗位置全靠后端给的 evidence 区间，同一段通知换个抽法，加粗的地方就变；这行字只读，读着想改一个字都改不了，还得回到下面两个框里重打一遍；一份信息在同一个模块里说两遍。现在这行整个去掉（说辞函数、样式、六条样例上的字段一起删），提炼结果直接落进「详细说明」：原来叫「补充说明」，改名单行输入改成两行高的文本框，默认值就是提炼出来的那句话 —— 做什么、交给谁、什么要求，一个字段说清，想改当场改，改完十分钟可撤。名称只留名词短语，说明负责说清这件事怎么办。'],
  ['E 层级','任务页只剩一条时间线','原来「任务」页按已逾期 / 今天 / 明天 / 本周 / 以后分成五段，每段各自为政：想回答「下一个到点的是哪件」得先把五段的头各看一遍。段内也没排序 —— 本周那四条是 11/25、11/22、11/25、11/25，乱着。现在默认视图就是一条线，只有一种顺序：按截止时间从早到晚。逾期的截止时间本来就在过去，自然排在最前面，不用再单开一段（红色左边线还在，一眼认得出）；没写截止时间的沉最后。分组标题条只在你点上面那几个筛选时出现。'],
  ['E 层级','下一步提醒：红的框是欠着的，黄的框是还没到的','今天页并排两张卡，一张「先补这个 · 已经逾期了」一张「接着做这个」，原来两副皮一模一样 —— 卡上面那枚小标签一红一黄，卡片本身没区别，扫一眼分不出哪张是欠账。现在逾期那张整个框是红的、底子带一点暖色，待完成那张整个框是黄的、底子偏米。只改这两张卡，下面列表行不动：行有自己的红左边线，再套一层框就糊了。顺手删掉逾期卡时间下面那半句「提交口已经关了，补交得另找老师」—— 那是替老师说话，系统并不知道这个口关没关、能不能补交。'],
  ['G 文案','顶栏只报状态，不报队列','那个绿点按钮原来写「● 监听中 · 队列 0 · 上次 15:32」：状态词、队列条数、上次处理时间挤在一枚 12px 的胶囊里，三种信息三种刷新频率，用户扫这一眼只想知道「它在不在干活」。现在只留「监听中」三个字（有积压就「有积压」，断开就「离线」）。队列几条、最老一条多久、上次几点处理，右栏列表里本来就有，不放两遍。'],
  ['C 缺失','「交之前」：三个错一次就白做的客观项','命名规则、要不要打印、交到哪 —— 这些现在混在详细说明和原文里，每交一次都要重读一遍，漏一个的代价是整件事重做。详情页标题下面加一条核对：最多三项，从原文抽，勾不勾都能完成，只在旁边写还差几项。抽的是「能勾的」客观项（命名格式、份数、交到哪、要不要手写、带什么），不抽「认真做」「注意质量」这种勾不了的；超过三项按「错了就白做」排序取前三。这一整块只在抽得出的时候出现，抽不出来就不显示空框。'],
  ['B 交互','卡片标题先摆动词','今天页的标题是「有机化学第三章作业」「体育打卡截图发给体委」—— 前者是名词短语，每次都得自己补个动词才知道要干什么。现在标题按「动词 + 对象」写：交 有机化学第三章作业、发 体育打卡截图、还《深入理解计算机系统》。动词由后端从原文那句话里抽，抽不到才退回原样的名词短语。名词短语仍留在数据库里，搜索、回收站、每日点名这些地方照旧用它 —— 那儿需要的正是一个名字，不是一句命令。'],
  ['E 层级','右栏「状态」整卡撤掉，待处理搬到顶栏','右栏那张「状态」卡列了六行：剪贴板捕获器、待解析队列、上次处理、最老一条、本地镜像、勿扰，底下还挂一条「待处理 2 条 · 查看 →」。六行里五行是运维信息 —— 捕获器在不在跑、上次几点处理、本地镜像开没开，用户一年也不需要看一次；他真正要动的只有最底下那一条，却做成了全卡最小的一行灰字。现在整卡撤掉，状态只在顶栏留一个字：监听中 / 有积压 / 离线。等他动手的那件事单独拿出来，做成顶栏第二枚胶囊「待处理 2」，队列空了它自己消失，点开就是那两条原文 —— 该看的推到眼前，不该看的不占地方。右栏剩进度、监督、盘点三块。'],
  ['G 文案','「存着」改名「备忘」','这个词说的是系统在干什么（把东西存起来），不是用户面对的是什么东西，所以看不出这一栏该往里放什么。改成「备忘」：备着查，不是备着做 —— 收到、知道了、但不用动手的放这儿。名字后面跟事实不跟解释：「备忘 5 条 · 不进今天」；空态写「空的。收到、但不用动手的通知，在「待处理」里点「留着备忘」放这儿。」待处理页那个按钮也从「只存着」改成「留着备忘」，跟「补成任务」「不是任务」凑成三个四字短语；行尾「微信 · 存于 2 天前」改成「微信 · 2 天前收到」—— 存是动作，收到是事实。'],
  ['G 文案','焦点卡两个「时间」按钮统一叫「修改时间」','逾期卡写「补个新时间」、待完成卡写「换个时间」，说的是同一件事，却因为状态不同给了两个名字 —— 用户得先分辨「我这个是补还是换」才知道点哪个，而不管哪种，点下去都是改截止时间。现在两处都叫「修改时间」。顺带把待完成卡的「完成整件」改成「完成」：整件 / 部分本来就不是用户在想的事，那是系统拆过任务之后才有的区分；没拆过的任务上写「完成整件」，等于让他先想一想自己有几步。'],
  ['C 缺失','列表行也标出还差几项没核对','「还有 3 项没核对」原来只在今天页那两张焦点卡上出现，一滚到下面的列表就没了 —— 同一件事，进卡片有提示、进列表没提示，用户会以为只有卡片那两条有核对项。现在每个任务行都在标题下面挂一枚小标签：还有 N 项没核对，勾完了它自己消失。只数抽出来的项，没抽出核对项的任务一枚标签都没有（不写「0 项」，也不写「暂无」）——硬凑一个数字出来，用户点进详情页发现没什么可勾，下次就不信这个标签了。'],
  ['G 文案','「交之前」改名「提交前核对」','「交之前」三个字只说了时点，没说这一块是干什么的 —— 读起来像「交之前要做什么」的一个章节标题，而它实际是一张可以勾的清单。改成「提交前核对」：提交是学生自己的说法（发群、上传、交给学委都叫提交），核对说明这是一串能勾的项。标题右侧的「还有 N 项没核对」跟着这句话走，两处用同一个动词。'],
  ['C 减法','焦点卡撤掉「帮我开个头」','待完成的任务卡上原来并排三颗按钮：完成、帮我开个头、修改时间。中间那颗点下去是让 AI 先起草一段开头，可它正卡在两件真事中间 —— 用户扫一眼按钮组，第一个和最后一个才是他真正要做的，中间那颗反而是最容易误点的。现在删掉，卡片上只留动作。列表行上的「帮我动手」是另一回事，不动。'],
 ['C 缺失','温和提醒有了真页面：右下角一块，不拦人','原来「温和提醒」只有设置里一句话，没有一个属于自己的界面 —— 到点要么什么都不发生，要么只能借用追杀时刻那套整屏硬拦，而温和提醒的本意恰恰是「说一声就好，别挡路」。现在它是右下角一块轻提示：不占整页、不是模态、没有遮罩，底下的东西照样能点，不想看直接 × 掉，看完点「知道了」收起，两条出口没有区别。同一 10 分钟窗口里到点的几条不再一条弹一次，统一在窗口里最早的那个节点一起弹，合进同一块面板：按每条自己的下一提醒节点算，谁的节点落在最早节点的 10 分钟以内就算同一批；面板抬头写清这是几点那一批、一共几件，下面按截止时间从早到晚排，截止在前的在上面，截止时间一样就保持原顺序。每行一个勾选框、动词加粗的任务名，再跟两行「下一提醒节点：」和「截止时间：」，两行都是具体的今天 / 明天加时分，不写「提前两小时」这种还要自己换算的说法。勾选只用来排先后：勾上整行变绿加粗，取消就恢复原样，不勾也照常提醒，勾了也不会把它提前或推后 —— 这一条是刻意的，勾选是给自己看「先做哪件」，不是给提醒计划看的，后端不读它。底部实时写「已勾 N / 共 M」。为了汇报时能当场演示，右下角常驻一颗「预览温和提醒」按钮：按冻结时钟取最早那一批弹出来，正式版不保留这个入口。']
];


