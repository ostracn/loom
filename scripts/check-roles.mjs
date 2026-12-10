import{readFileSync,existsSync}from'node:fs';import{join,dirname}from'node:path';import{fileURLToPath}from'node:url';
import{FAMILIES,loadRoles}from'./lib.mjs';import{ROLE_TOOLS,renderMap}from'./role-tools.mjs';
const WRITE=['Edit','Write','Bash','NotebookEdit'];const FILES=['Edit','Write','NotebookEdit'];
export function check(root,expected=64,map=ROLE_TOOLS){const e=[];const roles=loadRoles(join(root,'agents'));
const fam=Object.fromEntries(Object.entries(FAMILIES).flatMap(([f,ids])=>ids.map(i=>[i,f])));
const seen=new Set();
for(const r of roles){for(const k of['name','description','model'])if(!r[k])e.push(r.file+': missing '+k);if(r.description&&r.description.length>60)e.push(r.file+': description over 60 chars');
if(r.tools)e.push(r.file+': tools belong in scripts/role-tools.mjs, not frontmatter');if(r.name&&!map[r.name]?.length)e.push(r.name+': no tools in scripts/role-tools.mjs');
if(r.name){if(seen.has(r.name))e.push('duplicate name '+r.name);seen.add(r.name);
const noCode=/Do not[^\n]*\bchange code\b/.test(readFileSync(join(root,'agents',r.file),'utf8'))&&!/\bcomment/.test(r.description||'');const own=map[r.name]||[];const has=own.filter(t=>FILES.includes(t));if(noCode&&has.length)e.push(r.name+': body says do not change code but has '+has.join(','));
if(['Reviewers','Researchers'].includes(fam[r.name])){const bad=own.filter(t=>WRITE.includes(t));if(bad.length)e.push(r.name+': read-only family has '+bad.join(','));}}}
if(roles.length!==expected)e.push('expected '+expected+' roles, found '+roles.length);for(const n of Object.keys(map))if(!seen.has(n))e.push('role-tools has unknown role '+n);const gen=join(root,'hooks','role-tools.ts');if(existsSync(gen)&&readFileSync(gen,'utf8')!==renderMap())e.push('hooks/role-tools.ts is stale: run node scripts/gen-role-tools.mjs');return e;}
if(process.argv[1]===fileURLToPath(import.meta.url)){const e=check(join(dirname(fileURLToPath(import.meta.url)),'..'));if(e.length){console.error(e.join('\n'));process.exit(1);}console.log('ok: 64 roles');}
