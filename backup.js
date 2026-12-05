import {validate} from './storage.js';

export function serializeBackup(state) {
  return JSON.stringify({format:'datastructure-online-study',version:1,exportedAt:new Date().toISOString(),state},null,2);
}

export function parseBackup(text,bank) {
  if (text.length>8_000_000) throw new Error('备份文件过大。');
  let item;
  try { item=JSON.parse(text); } catch { throw new Error('这不是有效的 JSON 备份。'); }
  if (item?.format!=='datastructure-online-study' || item.version!==1) throw new Error('不支持此备份格式。');
  return validate(item.state,bank);
}

export function downloadBackup(state) {
  const url=URL.createObjectURL(new Blob([serializeBackup(state)],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url;
  link.download=`datastructure-study-${new Date().toISOString().slice(0,10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
