
import {CHAPTERS,TYPES,startSession,submitSlot,finish,answered} from './study.js';
import {openStore} from './storage.js';
import {downloadBackup,parseBackup} from './backup.js';

const main=document.querySelector('#main'), dialog=document.querySelector('#dialog'), notice=document.querySelector('#warning');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=v=>new Date(v).toLocaleString('zh-CN');
const btn=(text,action,extra='',cls='')=>`<button type="button" data-action="${action}" class="${cls}" ${extra}>${text}</button>`;
const panel=content=>`<section class="panel">${content}</section>`;
const link=(text,href,cls='')=>`<a class="button ${cls}" href="${href}">${text}</a>`;
const options=(all,values,sel)=>`<option value="">${all}</option>`+values.map(([val,label])=>`<option value="${esc(val)}" ${sel===String(val)?'selected':''}>${esc(label)}</option>`).join('');
const format=v=>Array.isArray(v)?v.join('；'):String(v??'');
let bank, store, pendingRestore;
const route=()=>new URLSearchParams(location.hash.slice(1).split('?')[1]||'');
const view=()=>location.hash.slice(1).split('?')[0]||'home';
const active=()=>store.value.sessions[route().get('id')];
const sessionLink=id=>`#session?id=${encodeURIComponent(id)}`;
const answerCount = session => Object.values(session.answers).filter(answered).length;
const error=e=>{notice.hidden=false;notice.textContent=e.message;};
function updateNotice(){notice.textContent=store.warning;notice.hidden=!store.warning;}
function change(fn){store.change(fn);updateNotice();}
function changeSession(fn){const s=active(); if (!s) return; change(d=>fn(d,d.sessions[s.id]));}
function stats(){
  const attempts=store.value.attempts, graded=attempts.filter(a=>a.mark!==null);
  return {total:attempts.length,done:new Set(attempts.map(a=>a.itemId)).size,
          rate:graded.length ? Math.round(graded.reduce((n,a)=>n+a.mark,0)*100/graded.length) : 0,
          wrong:new Set(graded.filter(a=>a.mark<1 && !store.value.flags[a.itemId]?.dismissed).map(a=>a.itemId)).size};
}
function home(){
  const s=stats(), recent=Object.values(store.value.sessions).filter(x=>x.completed===null).sort((a,b)=>b.created-a.created)[0];
  return `<section class="panel hero"><h1>数据结构训练台</h1><p>按章节复习，或用一套标准模拟卷检查进度。</p><div class="row">${link('开始练习','#practice','primary')}${link('模拟考试','#exam')}${recent?link('继续上次答题',sessionLink(recent.id)):''}</div></section>
  <div class="grid">${[['正式题',bank.questions.length],['可计分题',bank.manifest.eligible],['已练习题',s.done],['正确率',s.rate+'%']].map(([k,v])=>panel(`<h2>${v}</h2><p>${k}</p>`)).join('')}</div>
  ${panel(`<h2>按章节练习</h2><div class="row">${CHAPTERS.map((c,i)=>link(esc(c),`#practice?chapter=${i+1}`)).join('')}</div>`)}`;
}
function practice(){
  const p=route();
  return panel(`<h1>练习</h1><form id="start" class="row">
    <label class="field">章节<select name="chapter">${options('全部章节',CHAPTERS.map((v,i)=>[i+1,v]),p.get('chapter'))}</select></label>
    <label class="field">题型<select name="type">${options('全部题型',TYPES.map(v=>[v,v]),p.get('type'))}</select></label>
    <label class="field">知识点<select name="topic">${topicOptions(p.get('chapter'),p.get('type'),p.get('topic'))}</select></label>
    <label class="field">题量<input name="limit" type="number" min="1" max="60" value="12"></label>
    <label class="field">题目范围<select name="mode"><option value="">随机练习</option><option value="wrong">错题重练</option><option value="favorite">收藏</option><option value="doubt">疑问题</option></select></label>
    <button class="primary">开始练习</button></form>`);
}
function topicOptions(chapter, type, selected) {
  const topics = new Set();
  for (const question of bank.questions) {
    if (chapter && question.chapter !== Number(chapter) || type && question.type !== type) continue;
    topics.add(question.topic);
  }
  return options('全部知识点', [...topics].sort((a, b) => a.localeCompare(b, 'zh-CN')).map(topic => [topic, topic]), selected);
}
function exam(){
  return panel(`<h1>模拟考试</h1><p>45 题 · 100 分。33 道选择题、5 道判断题、4 道填空题和 3 道程序填空题。</p><form id="start" class="row"><input type="hidden" name="kind" value="exam"><label class="field">限时（分钟）<input name="minutes" type="number" min="1" max="480" value="120"></label><button class="primary">生成试卷</button></form>`);
}
function figures(q){
  return (q.assets||[]).map(n=>`<figure class="figure"><a href="./question-images/${encodeURIComponent(n)}" target="_blank" rel="noopener"><img class="question-image" loading="lazy" src="./question-images/${encodeURIComponent(n)}" alt="题图"></a><figcaption role="status" hidden>题图暂时无法加载，请刷新重试。</figcaption></figure>`).join('');
}
function detail(q){
  const s=bank.sources.get(q.sourceId), l=q.locator||{};
  return `<p class="muted">${[q.type,CHAPTERS[q.chapter-1],q.topic,'难度 '+q.difficulty,s?.name,l.page ? '第 '+l.page+' 页':'',l.number ? '题 '+l.number:''].filter(Boolean).map(esc).join(' · ')}</p><p class="stem">${esc(q.text)}</p>${figures(q)}${q.code?`<pre class="code" tabindex="0"><code>${esc(q.code)}</code></pre>`:''}`;
}
function solution(q,result,answer=''){
  const title=result===undefined?'参考答案':result===null?'参考答案 · 人工判定':result===1?'答案正确':result===0?'答错了':'部分正确';
  const standards=q.blanks?.length?q.blanks.map((v,i)=>`第 ${i+1} 空：${v.join(' / ')}`).join('\n'):q.answer;
  return `<section class="panel result ${result!==null && result<1?'wrong':''}"><h2>${title}</h2>${answered(answer)?`<p>你的答案：${esc(format(answer))}</p>`:''}<p class="explanation">参考答案：${esc(standards)}</p><p class="explanation">${esc(q.explanation)}</p>${q.solution_code?`<pre class="code"><code>${esc(q.solution_code)}</code></pre>`:''}</section>`;
}
function practiceSummary(session) {
  const marks = Object.values(session.results).filter(mark => mark !== null);
  const total = Math.round(marks.reduce((sum, mark) => sum + mark, 0) * 100) / 100;
  const score = marks.length ? `自动计分 ${total} / ${marks.length}` : '本次没有自动计分结果';
  return panel(`<h2>练习结果</h2><p>已作答 ${answerCount(session)} / ${session.questions.length} 题 · ${score}</p>`);
}
function inputs(q,answer,disabled){
  if(q.type==='选择题'||q.type==='判断题'){
    const choice=q.type==='选择题', multi=choice&&(q.multiple||String(q.answer).length>1), list=choice?q.options:['正确','错误'];
    return `<fieldset ${disabled?'disabled':''}><legend>${multi?'选择所有正确选项':'请选择答案'}</legend>${list.map((text,i)=>{
      const val=choice?String.fromCharCode(65+i):text;
      return `<label class="choice"><input data-answer type="${multi?'checkbox':'radio'}" name="choice" value="${val}" ${multi?String(answer).includes(val)?'checked':'':answer===val?'checked':''}>${choice?val+'．':''}${esc(text)}</label>`;
    }).join('')}</fieldset>`;
  }
  if(q.blanks?.length) return q.blanks.map((_,i)=>`<label class="field">第 ${i+1} 空<input data-answer data-blank inputmode="text" autocomplete="off" value="${esc(Array.isArray(answer)?answer[i]:'')}" ${disabled?'disabled':''}></label>`).join('');
  return `<label class="field">作答<textarea data-answer ${disabled?'disabled':''}>${esc(answer)}</textarea></label>`;
}
function session(s){
  if(!s) return panel('找不到该练习记录。');
  const i=s.cursor, q=bank.byId.get(s.questions[i].itemId);
  if (!q) return panel('题目在本版题库中不可用。');
  const examMode=s.kind==='exam', done=s.completed!==null, graded=Object.hasOwn(s.results,i);
  const lock=done||graded, answer=s.answers[i]??'', flag=store.value.flags[q.id]||{};
  return `<div class="row between"><h1>${examMode?'模拟考试':'练习'}</h1>${examMode&&!done?'<span class="timer" id="clock" aria-label="剩余时间"></span>':''}${done&&examMode?`<strong>${s.score} / 100 分</strong>`:''}</div>
  ${panel(`<div class="row between"><strong>第 ${i+1} / ${s.questions.length} 题</strong>${examMode?`<span>${s.questions[i].points} 分</span>`:''}</div>
    <h2>题目</h2>${detail(q)}${inputs(q,answer,lock)}
    <div class="row controls"><button type="button" data-action="flag" data-flag="favorite" aria-pressed="${!!flag.favorite}">收藏</button><button type="button" data-action="flag" data-flag="doubt" aria-pressed="${!!flag.doubt}">疑问题</button>${btn('标记本题','mark',s.marked.includes(i)?'aria-pressed="true"':'aria-pressed="false"')}</div>`)}
    ${done&&!examMode?practiceSummary(s):''}
    ${(graded&&!examMode)||done?solution(q,s.results[i],answer):''}
    <div class="row controls">${btn('上一题','step',`data-slot="${i-1}" ${i===0?'disabled':''}`)}${btn('答题卡','card')}${btn('下一题','step',`data-slot="${i+1}" ${i+1===s.questions.length?'disabled':''}`)}
    ${!lock&&!examMode?btn(q.manual_grade?'查看参考解析':'提交答案','submit','','primary'):''}${!done?btn(examMode?'交卷':'结束练习','finish', '', examMode?'primary':''):''}</div>`;
}
function learning(){
  const tab=route().get('tab')||'wrong', flags=store.value.flags;
  const wrong=new Set(store.value.attempts.filter(a=>a.mark!==null&&a.mark<1&&!flags[a.itemId]?.dismissed).map(a=>a.itemId));
  const ids=tab==='wrong'?[...wrong]:Object.keys(flags).filter(id=>flags[id][tab]);
  return panel(`<h1>错题与收藏</h1><div class="row">${link('错题本','#learning')}${link('收藏','#learning?tab=favorite')}${link('疑问题','#learning?tab=doubt')}${btn('开始重练','retry',`data-mode="${['favorite','doubt'].includes(tab)?tab:'wrong'}" ${ids.length?'':'disabled'}`,'primary')}</div>
    <ul class="log">${ids.map(id=>{const q=bank.byId.get(id);return q?`<li>${esc(q.text.slice(0,110))} <div class="row">${btn('查看解析','view',`data-id="${id}"`)}${btn('练习此题','retry',`data-id="${id}"`)}${tab==='wrong'?btn('移出错题本','dismiss',`data-id="${id}"`):''}</div></li>`:'';}).join('')||'<li>暂无记录。</li>'}</ul>`);
}
function history(){
  const s=stats();
  const list=Object.values(store.value.sessions).sort((a,b)=>b.created-a.created);
  return panel(`<h1>学习与考试记录</h1><p>已练习 ${s.done} 道 · 作答 ${s.total} 次 · 正确率 ${s.rate}% · 错题 ${s.wrong} 道</p><ul class="log">${list.map(x=>`<li class="row between"><span>${x.kind==='exam'?'模拟考试':'练习'} · ${esc(date(x.created))} · ${x.score!==null?x.score+' / 100 分':x.completed!==null?'已结束':'进行中'}</span>${link(x.completed!==null?'查看':'继续',sessionLink(x.id))}</li>`).join('')||'<li>还没有学习记录。</li>'}</ul>`);
}
function backup(){
  return panel(`<h1>备份与恢复</h1><p>学习记录仅保存在当前浏览器。下载 JSON 可以手动转移到另一台设备。</p><div class="row">${btn('导出学习记录','export','','primary')}</div><form id="restore"><label class="field">选择 JSON 备份<input type="file" name="file" accept=".json,application/json" required></label><button>检查并恢复</button></form>`);
}
function showDialog(html){
  dialog.innerHTML=html+`<div class="row">${btn('关闭','close')}</div>`;
  if(!dialog.open) dialog.showModal();
}
function render(){
  updateNotice();
  const v=view();
  main.innerHTML=v==='practice'?practice():v==='exam'?exam():v==='session'?session(active()):v==='learning'?learning():v==='history'?history():v==='backup'?backup():home();
  updateTimer();
}
function updateTimer(){
  const now = Date.now();
  const currentView = view();
  const s = currentView === 'session' ? active() : null;
  const expired = Object.values(store.value.sessions)
    .filter(session => session.kind === 'exam' && session.completed === null && session.deadline <= now);
  if (expired.length) {
    try {
      change(state => {
        for (const exam of expired) finish(bank, state, state.sessions[exam.id], now);
      });
      if (expired.some(exam => exam.id === s?.id) || ['home','history'].includes(currentView)) {
        if (dialog.open) dialog.close();
        render();
        return;
      }
    } catch (err) { error(err); }
  }
  const clock = document.querySelector('#clock');
  if (clock && s) {
    const left = Math.max(0, Math.ceil((s.deadline - now) / 1000));
    clock.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  }
}
function start(settings){
  const s=startSession(bank,store.value,settings);
  change(d=>{d.sessions[s.id]=s;});
  location.hash=sessionLink(s.id);
}
function saveAnswer(){
  const s=active();
  if(!s||s.completed!==null||Object.hasOwn(s.results,s.cursor)||s.deadline!==null&&Date.now()>=s.deadline) return;
  const inputs=[...main.querySelectorAll('[data-answer]')], first=inputs[0];
  if(!first) return;
  const answer=first.hasAttribute('data-blank')?inputs.map(x=>x.value):first.type==='checkbox'?inputs.filter(x=>x.checked).map(x=>x.value).join(''):first.type==='radio'?inputs.find(x=>x.checked)?.value||'':first.value;
  if(answer.length>10000||Array.isArray(answer)&&answer.some(x=>x.length>2000)) throw new Error('答案过长，请缩短后再保存。');
  changeSession((_,q)=>{q.answers[q.cursor]=answer;});
}
document.addEventListener('error',e=>{
  if(e.target instanceof HTMLImageElement&&e.target.classList.contains('question-image')){
    e.target.parentElement.hidden=true;
    e.target.closest('figure').querySelector('figcaption').hidden=false;
  }
},true);
function saveAnswerInput(event) {
  if (!event.target.matches('[data-answer]') || event.isComposing) return;
  try { saveAnswer(); } catch (err) { error(err); }
}
main.addEventListener('input', saveAnswerInput);
main.addEventListener('compositionend', saveAnswerInput);
main.addEventListener('change', event => {
  if (!event.target.matches('#start select[name="chapter"], #start select[name="type"]')) return;
  const {chapter, type, topic} = event.target.form.elements;
  topic.innerHTML = topicOptions(chapter.value, type.value, topic.value);
});
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-action]'); if(!b||!store) return;
  const {action,slot,id,mode,flag}=b.dataset;
  try{
    const s=view()==='session'?active():null;
    if(s&&s.completed===null&&s.deadline!==null&&Date.now()>=s.deadline){updateTimer();return;}
    if(action==='close'){dialog.close();return;}
    if(action==='export'){downloadBackup(store.value);return;}
    if(action==='confirm-restore'&&pendingRestore&&view()==='backup'){
      store.restore(pendingRestore);
      dialog.close();
      render();
      return;
    }
    if(action==='retry'){start({mode,id,limit:id?1:12});return;}
    if(action==='dismiss'){change(d=>{(d.flags[id]??={}).dismissed=true;});render();return;}
    if(action==='view'){const q=bank.byId.get(id);showDialog(`<h2>题目解析</h2>${detail(q)}${solution(q)}`);return;}
    if(!s) return;
    if(action==='card'){
      showDialog(`<h2>答题卡</h2><p class="muted">未作答 ${s.questions.length-answerCount(s)} 题。绿色为已答，边框表示标记。</p><div class="card-grid">${s.questions.map((_,i)=>btn(String(i+1),'step',`data-slot="${i}" aria-label="第 ${i+1} 题${answered(s.answers[i])?'，已作答':'，未作答'}" aria-current="${i===s.cursor}"`,`${answered(s.answers[i])?'done':''} ${s.marked.includes(i)?'marked':''}`)).join('')}</div>`);return;
    }
    if(action==='step'&&Number.isInteger(+slot)&&+slot>=0&&+slot<s.questions.length){changeSession((_,q)=>{q.cursor=+slot;});if(dialog.open)dialog.close();}
    if(action==='mark')changeSession((_,q)=>{q.marked=q.marked.includes(q.cursor)?q.marked.filter(i=>i!==q.cursor):q.marked.concat(q.cursor);});
    if(action==='flag'&&['favorite','doubt'].includes(flag)){
      const qid=s.questions[s.cursor].itemId;
      change(d=>{const f=d.flags[qid]??={};f[flag]=!f[flag];});
    }
    if(action==='submit'){
      if(s.kind!=='practice'||s.completed!==null||Object.hasOwn(s.results,s.cursor))return;
      if(!answered(s.answers[s.cursor])&&!bank.byId.get(s.questions[s.cursor].itemId).manual_grade) throw new Error('请先填写答案。');
      changeSession((d,q)=>submitSlot(bank,d,q,q.cursor));
    }
    if(action==='finish'){
      if(s.completed!==null) return;
      if(s.kind==='exam'){showDialog(`<h2>确认交卷</h2><p>未作答 ${s.questions.length-answerCount(s)} 题，按零分计算。交卷后无法修改答案。</p>${btn('确认交卷','confirm-finish','','primary')}`);return;}
      changeSession((d,q)=>finish(bank,d,q));
    }
    if(action==='confirm-finish'&&s.kind==='exam'&&s.completed===null){changeSession((d,q)=>finish(bank,d,q));dialog.close();}
    render();
  }catch(err){error(err);}
});
main.addEventListener('submit',async e=>{
  e.preventDefault();
  try {
    const fields=new FormData(e.target);
    if(e.target.id==='start')start(Object.fromEntries(fields));
    if(e.target.id==='restore'){
      const file=fields.get('file');
      if(!file?.size||file.size>8_000_000)throw new Error('请选择不超过 8 MB 的 JSON 备份。');
      const next=parseBackup(await file.text(),bank);
      if (!e.target.isConnected) return;
      pendingRestore = next;
      showDialog(`<h2>确认恢复备份</h2><p>恢复会替换当前浏览器的学习记录。</p>${btn('确认恢复','confirm-restore','','primary')}`);
    }
  } catch(err){error(err);}
});
window.addEventListener('hashchange',()=>{if(dialog.open)dialog.close();if(store)render();});
dialog.addEventListener('close', () => {
  if (!dialog.open) pendingRestore = null;
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&store)updateTimer();});
window.addEventListener('storage',e=>{if(e.key?.endsWith('/study'))error(new Error('另一标签页更新了学习记录，刷新后可查看。'));});
async function load(){
  try {
    const [questions,sources,weights,manifest,folds]=await Promise.all(['questions','sources','weights','manifest','casefold'].map(async name=>{
      try {
        const response=await fetch(new URL(`./data/${name}.json`,document.baseURI));
        if(response.ok) return await response.json();
      } catch {
        // A failed request and invalid JSON both prevent the app from loading.
      }
      throw new Error('题库加载失败，请刷新重试。');
    }));
    if(!manifest||manifest.schemaVersion!==1||![questions,sources,weights].every(Array.isArray)
      ||!folds||typeof folds!=='object'||Array.isArray(folds)
      ||questions.length!==manifest.questions||questions.filter(q=>q.eligible).length!==manifest.eligible
      ||sources.length!==manifest.sources||weights.length!==manifest.weights) throw new Error('题库文件格式或数量不一致，请刷新后重试。');
    bank={questions,sources:new Map(sources.map(s=>[s.id,s])),weights:new Map(weights.map(w=>[w.kind+'\0'+w.name,w.value])),byId:new Map(questions.map(q=>[q.id,q])),version:manifest.version,manifest,folds};
    if(bank.byId.size!==questions.length)throw new Error('题库包含重复 ID。');
    store=openStore(bank);
    render();
    setInterval(updateTimer,1000);
  }catch(err){main.textContent=err.message;}
}
load();

