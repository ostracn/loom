import{writeFileSync}from'node:fs';import{join,dirname}from'node:path';import{fileURLToPath}from'node:url';
import{renderMap}from'./role-tools.mjs';
const out=join(dirname(fileURLToPath(import.meta.url)),'..','hooks','role-tools.ts');writeFileSync(out,renderMap());console.log('wrote',out);
