// Re-read every stored ZIP entry and compare it with the corresponding source.
// This is a local provenance ledger, never an asset of the published site.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const dst=fs.readFileSync(0,'utf8');
const read=p=>fs.readFileSync(path.join(dst,p));
const digest=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
const archive=read('dist-web/source.zip'),records=new Map();
let i=0;
while(archive.readUInt32LE(i)===0x04034b50){
  assert.equal(archive.readUInt16LE(i+8),0);
  const length=archive.readUInt32LE(i+18),n=archive.readUInt16LE(i+26),x=archive.readUInt16LE(i+28);
  const name=archive.toString('utf8',i+30,i+30+n);i+=30+n+x;
  assert(name.startsWith('737-800/'));
  const file=name.slice(8);
  assert(file&&!path.isAbsolute(file)&&!file.includes('\\')&&!file.includes(':'));
  assert(!file.split('/').some((k)=>['.','..','','target','node_modules','dist-web','dist','references','__pycache__','背面与近景验收'].includes(k)||k.endsWith('阶段验收')||/^\.(?:git$|openai|wrangler|stage|phase|env|codex)/.test(k)));
  assert(!records.has(file));
  const item=archive.subarray(i,i+length);i+=length;
  assert(item.equals(fs.readFileSync(file)),'source.zip differs at '+file);
  records.set(file,{name:file,bytes:length,sha256:digest(item)});
}
assert.equal(archive.readUInt32LE(i),0x02014b50);
assert.equal(archive.readUInt16LE(archive.length-12),records.size);
for(const key of ['Cargo.toml','Cargo.lock','.cargo/config.toml','xtask/src/main.rs','LICENSE','NOTICE','README.md','THIRD_PARTY_NOTICES.md','assets/liveries/NOTICE.md'])assert(records.has(key),key);
const license=read('dist-web/LICENSE.txt').toString();
assert(license.length>32000&&/GNU AFFERO GENERAL PUBLIC LICENSE/.test(license)&&license.includes('Version 3'));
const notice=read('dist-web/NOTICE.txt').toString(),third=read('dist-web/THIRD_PARTY_NOTICES.md').toString();
for(const key of ['AGPL-3.0','Boeing','CFM56-7B','B-5701','JA05RK'])assert(notice.includes(key),key);
for(const key of ['CC BY-SA 2.0','byeangel','Steven Byles','CC0','HDR'])assert(third.includes(key),key);
for(const html of ['index.html','engine.html']){
  const page=read('dist-web/'+html).toString();
  assert(page.includes('href="source.zip"')&&page.includes('AGPL-3.0'),'Source link '+html);
}
const lock=fs.readFileSync('Cargo.lock','utf8');
assert(!/^(?:source|checksum)\s*=/m.test(lock),'Audit third-party cargo dependencies before publishing');
const packages=lock.split('[[package]]').slice(1).map(r=>r.match(/^name\s*=\s*"([^"]+)"/m)[1]);
const runtimeJs=[...records.keys()].filter(n=>/^(crates|web)\//.test(n)&&n.endsWith('.js'));
const report={releaseId:read('release-id.txt').toString().trim(),sha256:digest(archive),sourceBytes:archive.length,
  entries:records.size,checkedAgainst:'workspace',licenses:['AGPL-3.0-only','CC BY-SA 2.0','CC0 1.0'],packages,runtimeJs,
  files:[...records.values()]};
fs.writeFileSync(path.join(dst,'source-inventory.json'),JSON.stringify(report,null,2));
