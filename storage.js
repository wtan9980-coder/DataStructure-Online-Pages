const SCHEMA = 1;
const IDENTIFIER = /^[a-zA-Z0-9_-]{1,120}$/;
export const storageKey = 'wtan9980-coder/DataStructure-Online/study';

export function empty(version) {
  return {schema:SCHEMA,bankVersion:version,revision:0,sessions:{},attempts:[],flags:{}};
}

const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const finite = v => Number.isFinite(v) && v >= 0;
const validMark = v => v===null || finite(v) && v<=1;
const validAnswer = v => typeof v==='string' && v.length<=10000 || Array.isArray(v) && v.length<=100 && v.every(x=>typeof x==='string' && x.length<=2000);
const allowed = (obj,keys) => Object.keys(obj).every(k=>keys.includes(k));
const id = v => typeof v==='string' && IDENTIFIER.test(v) && !['__proto__','constructor','prototype'].includes(v);

export function validate(state, bank) {
  if (!record(state) || !allowed(state,['schema','bankVersion','revision','sessions','attempts','flags']) || state.schema!==SCHEMA || !id(state.bankVersion)) throw new Error('不支持此学习记录版本。');
  if (!Number.isSafeInteger(state.revision) || state.revision<0 || !record(state.sessions) || !record(state.flags) || !Array.isArray(state.attempts)) throw new Error('学习记录结构无效。');
  for (const [key,s] of Object.entries(state.sessions)) {
    if (!id(key) || !record(s) || !allowed(s,['id','kind','created','deadline','completed','cursor','questions','answers','results','marked','score']) || s.id!==key || !['exam','practice'].includes(s.kind) || !finite(s.created) || !(s.deadline===null || finite(s.deadline)) || !(s.completed===null || finite(s.completed)) || !(s.score===null || finite(s.score) && s.score<=100) || !Array.isArray(s.questions) || !s.questions.length || s.questions.length>60 || !Array.isArray(s.marked) || !record(s.answers) || !record(s.results)) throw new Error('练习或试卷记录无效。');
    const slot = n => Number.isInteger(n) && n>=0 && n<s.questions.length;
    if (!slot(s.cursor) || !s.marked.every(slot) || !s.questions.every(q=>record(q) && allowed(q,['itemId','points']) && id(q.itemId) && bank.byId.has(q.itemId) && finite(q.points))) throw new Error('备份包含当前题库无法识别的题目。');
    if (!Object.entries(s.answers).every(([n,v])=>String(+n)===n && slot(+n) && validAnswer(v)) || !Object.entries(s.results).every(([n,v])=>String(+n)===n && slot(+n) && validMark(v))) throw new Error('作答或得分结构无效。');
  }
  const unique = new Set();
  for (const a of state.attempts) {
    if (!record(a) || !allowed(a,['id','sessionId','slot','itemId','answer','mark','created']) || !id(a.sessionId) || !id(a.itemId) || !bank.byId.has(a.itemId) || !Number.isInteger(a.slot) || a.id!==`${a.sessionId}:${a.slot}` || unique.has(a.id) || state.sessions[a.sessionId]?.questions[a.slot]?.itemId!==a.itemId || !validAnswer(a.answer) || !validMark(a.mark) || !finite(a.created)) throw new Error('作答历史无效或重复。');
    unique.add(a.id);
  }
  for (const [key,flag] of Object.entries(state.flags)) {
    if (!id(key) || !bank.byId.has(key) || !record(flag) || !allowed(flag,['favorite','doubt','dismissed']) || Object.values(flag).some(v=>typeof v!=='boolean')) throw new Error('题目标记无效。');
  }
  return state;
}

export function openStore(bank, getStorage=()=>globalThis.localStorage) {
  let storage, value=empty(bank.version), disk=null, warning='';
  try {
    storage=getStorage();
    disk=storage.getItem(storageKey);
    if (disk!==null) value=validate(JSON.parse(disk),bank);
  } catch {
    warning='无法读取本地学习记录。当前会话可继续使用，请导出备份；已有存储不会被覆盖。';
    storage=null;
  }
  return {
    get value(){return value;}, get warning(){return warning;},
    change(edit) {
      const next=JSON.parse(JSON.stringify(value));
      edit(next);
      next.bankVersion=bank.version;
      next.revision=value.revision+1;
      const raw=JSON.stringify(next);
      if (storage) {
        try {
          if (storage.getItem(storageKey)!==disk) {
            const e=new Error('另一标签页已保存进度。请刷新后再继续，避免覆盖记录。');
            e.name='StudyConflict'; throw e;
          }
          storage.setItem(storageKey,raw);
          disk=raw;
          warning='';
        } catch(e) {
          if (e.name==='StudyConflict') throw e;
          warning='浏览器无法写入学习记录（可能已满或禁用）。本页保留进度，请立即导出备份。';
        }
      }
      value=next;
      return value;
    },
    restore(next) {
      validate(next,bank);
      return this.change(target=>Object.assign(target,JSON.parse(JSON.stringify(next))));
    }
  };
}
