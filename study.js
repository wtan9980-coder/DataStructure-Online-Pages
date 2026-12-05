import {isPythonUnassigned, pythonCasefold, pythonNfkc, pythonUpper} from './python_unicode.js';

export const EXAM = [['选择题',33,2],['判断题',5,2],['填空题',4,3],['程序填空题',3,4]];
export const TYPES = ['选择题','填空题','判断题','程序填空题','程序片段题','综合题'];
export const CHAPTERS = ['绪论（算法）','线性表','栈和队列','串','数组和广义表','树和二叉树','图','动态存储管理','查找','排序'];

const pythonWhitespace = '[\\u0009-\\u000d\\u001c-\\u0020\\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]+';
const whitespaceRuns = new RegExp(pythonWhitespace, 'gu');
const edgeWhitespace = new RegExp(`^${pythonWhitespace}|${pythonWhitespace}$`, 'gu');
const pythonStrip = text => text.replace(edgeWhitespace, '');

function pythonString(value) {
  if (value === null) return 'None';
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  if (Array.isArray(value)) return `[${value.map(pythonRepr).join(', ')}]`;
  return String(value);
}

function pythonRepr(value) {
  if (typeof value !== 'string') return pythonString(value);
  const quote = value.includes("'") && !value.includes('"') ? '"' : "'";
  const escaped = Array.from(value, char => {
    if (char === quote || char === '\\') return '\\' + char;
    if (char === '\t') return '\\t';
    if (char === '\n') return '\\n';
    if (char === '\r') return '\\r';
    if (char === ' ' || (!/[\p{C}\p{Z}]/u.test(char) && !isPythonUnassigned(char))) return char;
    const code = char.codePointAt(0);
    if (code <= 0xff) return '\\x' + code.toString(16).padStart(2, '0');
    if (code <= 0xffff) return '\\u' + code.toString(16).padStart(4, '0');
    return '\\U' + code.toString(16).padStart(8, '0');
  }).join('');
  return quote + escaped + quote;
}

export function normalize(value, folds) {
  const text = pythonStrip(pythonNfkc(pythonString(value)));
  return pythonStrip(pythonCasefold(text, folds)).replace(whitespaceRuns, ' ');
}

function choiceKey(value) {
  return Array.from(pythonUpper(pythonStrip(pythonString(value))), char => char.codePointAt(0))
    .sort((left, right) => left - right);
}

export function mark(q, answer, folds) {
  const hasAnswer = q.answer != null && pythonStrip(pythonString(q.answer)) !== '';
  if (q.manual_grade || (!hasAnswer && (['选择题','判断题'].includes(q.type) || !q.blanks?.length))) return null;
  if (q.type === '选择题') {
    const expected = choiceKey(q.answer);
    const actual = choiceKey(answer);
    return Number(actual.length === expected.length && actual.every((point, index) => point === expected[index]));
  }
  const rules = q.blanks?.length ? q.blanks : [[pythonString(q.answer)]];
  const values = Array.isArray(answer) ? answer : [answer];
  if (values.length !== rules.length) return 0;
  const compare = q.matching === 'strict' ? pythonString : value => normalize(value, folds);
  const correct = rules.filter((accepted, index) => {
    const submitted = compare(values[index]);
    return accepted.some(value => compare(value) === submitted);
  }).length;
  return q.scoring === 'partial' ? correct / rules.length : Number(correct === rules.length);
}

export function eligible(q) {
  return q.eligible === true && !q.manual_grade && q.chapter !== 8;
}

export function select(bank, history, flags, filters = {}, exam = false, random = Math.random, now = Date.now()) {
  const recent = new Map(), topics = new Map();
  for (const attempt of history) {
    if (attempt.mark === null) continue;
    const q = bank.byId.get(attempt.itemId);
    if (!q) continue;
    if (!recent.has(q.id)) recent.set(q.id, []);
    recent.get(q.id).push(attempt);
    if (!topics.has(q.topic)) topics.set(q.topic, []);
    topics.get(q.topic).push(attempt.mark);
  }
  const candidates = [];
  for (const q of bank.questions) {
    if (exam ? !eligible(q) : q.chapter === 8 && +filters.chapter !== 8 && !filters.id) continue;
    if (filters.chapter && q.chapter !== +filters.chapter ||
        filters.type && q.type !== filters.type ||
        filters.topic && q.topic !== filters.topic ||
        filters.id && q.id !== filters.id) continue;
    const attempts = recent.get(q.id) || [];
    const flag = flags[q.id] || {};
    if (filters.mode === 'wrong' && (flag.dismissed || !attempts.some(a => a.mark < 1))) continue;
    if (filters.mode === 'favorite' && !flag.favorite) continue;
    if (filters.mode === 'doubt' && !flag.doubt) continue;
    const topic = (topics.get(q.topic) || []).slice(-20);
    const rate = topic.length ? topic.reduce((a,b)=>a+b,0)/topic.length : .6;
    let streak = 0;
    for (let i=attempts.length-1;i>=0 && attempts[i].mark!==1;i--) streak++;
    const w = (kind, name, fallback) => bank.weights.get(`${kind}\0${name}`) ?? fallback;
    const teacher = w('重点',q.grade,3);
    const days = attempts.length ? (now - attempts.at(-1).created) / 86400000 : null;
    const spacing = days === null ? 1.25 : days < .01 ? .22 : 1 + Math.min(days,30)/30;
    const mastery = attempts.length >= 3 && attempts.slice(-3).every(a=>a.mark===1) ? .55 : 1;
    let priority = Math.max(.001,w('来源',bank.sources.get(q.sourceId)?.level,1)*(teacher+w('知识点',q.topic,teacher))*w('考纲重点',q.topic,1)*(1+(1-rate)*.8)*(1+Math.min(streak,5)*.45)*spacing*mastery*(1+(q.difficulty-3)*.08));
    if (exam && (q.publication?.status || 'verified')==='verified') priority *= 1.5;
    candidates.push([q,-Math.log(Math.max(Number.MIN_VALUE,random()))/priority]);
  }
  candidates.sort((a,b)=>a[1]-b[1]);
  const seen = new Set();
  return candidates.map(x=>x[0]).filter(q=>{
    const key=q.fingerprint || q.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function startSession(bank, state, options, now=Date.now(), random=Math.random) {
  const exam = options.kind==='exam';
  const candidates=select(bank,state.attempts,state.flags,exam ? {} : options,exam,random,now);
  const chosen=[],coverage=new Map();
  if (exam) {
    for (const [type,count,points] of EXAM) {
      const group=candidates.filter(q=>q.type===type);
      if (group.length<count) throw new Error(`可计分的${type}不足`);
      for (let i=0;i<count;i++) {
        const choices=group.slice(0,12);
        const q=choices.reduce((a,b)=>(coverage.get(b.chapter)||0)<(coverage.get(a.chapter)||0)?b:a);
        group.splice(group.indexOf(q),1);
        coverage.set(q.chapter,(coverage.get(q.chapter)||0)+1);
        chosen.push({itemId:q.id,points});
      }
    }
  } else {
    for (const q of candidates.slice(0,Math.max(1,Math.min(60,Number(options.limit)||12)))) chosen.push({itemId:q.id,points:0});
  }
  if (!chosen.length) throw new Error('没有符合条件的题目，请调整筛选。');
  return {id:crypto.randomUUID(),kind:exam?'exam':'practice',created:now,deadline:exam? now+Math.max(1,Math.min(480,Number(options.minutes)||120))*60000:null,
          completed:null,cursor:0,questions:chosen,answers:{},results:{},marked:[],score:null};
}

export function answered(value) {
  const hasText = text => typeof text === 'string' && pythonStrip(text) !== '';
  return Array.isArray(value) ? value.some(hasText) : hasText(value);
}

export function submitSlot(bank,state,s,slot,now=Date.now()) {
  if (Object.hasOwn(s.results,slot)) return;
  const entry=s.questions[slot], q=bank.byId.get(entry.itemId);
  if (!q) throw new Error('当前题库缺少这道题，无法提交。');
  const savedAnswer = s.answers[slot];
  const hasAnswer = answered(savedAnswer);
  const answer = hasAnswer ? savedAnswer : '';
  const result=mark(q,answer,bank.folds);
  s.results[slot]=result;
  if (hasAnswer) {
    state.attempts.push({id:`${s.id}:${slot}`,sessionId:s.id,slot,itemId:q.id,answer,mark:result,created:now});
    if (result !== null && result<1 && state.flags[q.id]) state.flags[q.id].dismissed=false;
  }
}

export function finish(bank,state,s,now=Date.now()) {
  if (s.completed!==null) return;
  if (s.kind==='exam') {
    s.questions.forEach((_,i)=>submitSlot(bank,state,s,i,now));
    s.score=Math.round(s.questions.reduce((sum,x,i)=>sum+(s.results[i]??0)*x.points,0)*100)/100;
  } else {
    s.questions.forEach((_, index) => {
      if (answered(s.answers[index])) submitSlot(bank, state, s, index, now);
    });
  }
  s.completed=now;
}
