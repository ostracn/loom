import{readFileSync}from'node:fs';import{join,dirname}from'node:path';import{fileURLToPath}from'node:url';
import{FAMILIES,loadRoles}from'./lib.mjs';
const LOOM=['loom_post','loom_hive','loom_fork','loom_send','loom_inbox','loom_release'];const WRITE=['Edit','Write','Bash','NotebookEdit'];const FILES=['Edit','Write','NotebookEdit'];
export function check(root,expected=64){const e=[];const roles=loadRoles(join(root,'agents'));
const fam=Object.fromEntries(Object.entries(FAMILIES).flatMap(([f,ids])=>ids.map(i=>[i,f])));
const seen=new Set();
for(const r of roles){for(const k of['name','description','model','tools'])if(!r[k])e.push(r.file+': missing '+k);
if(r.tools){const have=r.tools.split(/,\s*/);for(const t of LOOM)if(!have.includes('mcp__loom__'+t))e.push((r.name||r.file)+': missing tool mcp__loom__'+t);}
if(r.name){if(seen.has(r.name))e.push('duplicate name '+r.name);seen.add(r.name);
const noCode=/Do not[^\n]*\bchange code\b/.test(readFileSync(join(root,'agents',r.file),'utf8'))&&!/\bcomment/.test(r.description||'');const has=(r.tools||'').split(/,\s*/).filter(t=>FILES.includes(t));if(noCode&&has.length)e.push(r.name+': body says do not change code but has '+has.join(','));
if(['Reviewers','Researchers'].includes(fam[r.name])){const bad=(r.tools||'').split(/,\s*/).filter(t=>WRITE.includes(t));if(bad.length)e.push(r.name+': read-only family has '+bad.join(','));}}}
if(roles.length!==expected)e.push('expected '+expected+' roles, found '+roles.length);return e;}
if(process.argv[1]===fileURLToPath(import.meta.url)){const e=check(join(dirname(fileURLToPath(import.meta.url)),'..'));if(e.length){console.error(e.join('\n'));process.exit(1);}console.log('ok: 64 roles');}
