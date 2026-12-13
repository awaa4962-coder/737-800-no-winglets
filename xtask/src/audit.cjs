const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const hash=x=>require('node:crypto').createHash('sha256').update(x).digest('hex');
const root=fs.readFileSync(0,'utf8'),read=name=>fs.readFileSync(path.join(root,name));
const id=read('release-id.txt').toString().trim();
const manifest=JSON.parse(read('dist-web/manifest.json'));
const entries=Object.entries({...manifest.packs,...manifest.assets});
const expected=['index.html','engine.html','manifest.json','_headers','source.zip','LICENSE.txt','NOTICE.txt','THIRD_PARTY_NOTICES.md',...entries.map(([,item])=>item.path)];
function files(folder){
 const tree=path.join(root,folder);
 assert(!fs.lstatSync(tree).isSymbolicLink());
 return fs.readdirSync(tree,{withFileTypes:true}).flatMap(f=>{
   assert(!f.isSymbolicLink()&&(f.isFile()||f.isDirectory()),'unexpected filesystem entry');
   const p=folder+'/'+f.name;
   return f.isDirectory()?files(p):p;
 });
}
const wanted=expected.map(p=>'dist-web/'+p).sort();
assert.deepEqual(files('dist-web').sort(),wanted,'unexpected site file or missing pack');
const hashes=read('SHA-256.txt').toString().trim().split(/\r?\n/).map(r=>r.split('  ')[1]);
assert.deepEqual(hashes.sort(),[...wanted,'737-800 三维研习室.html','CFM56-7B 发动机剖视.html'].sort());
const modules={};
for(const [key,item] of entries){
 if(item.mime!=='application/wasm')continue;
 const module=new WebAssembly.Module(require('node:zlib').gunzipSync(read('dist-web/'+item.path)));
 const imports=WebAssembly.Module.imports(module);
 assert(imports.every(i=>['host','gfx'].includes(i.module)&&i.kind==='function'));
 modules[key]={bytes:item.bytes,raw:item.uncompressedBytes,imports,exports:WebAssembly.Module.exports(module)};
}
fs.writeFileSync(path.join(root,'wasm-inventory.json'),JSON.stringify({releaseId:id,modules},null,2));
const headers=read('dist-web/_headers').toString();
assert(headers.includes('/packs/*')&&headers.includes('! Content-Encoding')&&headers.includes('immutable'));
for(const [route,name,key,max] of [['index.html','737-800 三维研习室.html','core',2936012],['engine.html','CFM56-7B 发动机剖视.html','engine-core',419430]]){
 const local=read(name),remote=read('dist-web/'+route),catalog=read('dist-web/manifest.json');
 const manifest=JSON.parse(catalog);
 assert.equal(manifest.releaseId,id);
 assert.equal(manifest.format,2);
 assert(local.length<=max);
 assert(remote.length+catalog.length+manifest.packs[key].bytes<=512000);
 // Check the actual minified code and its pinned manifest, including
 // the gzip-packed web module as well as its plain outer bootstrap.
 const bridge=remote.toString().match(/Uint8Array\.from\(atob\("([A-Za-z0-9+/=]+)"\)/);
 const unpacked=bridge?require('node:zlib').gunzipSync(Buffer.from(bridge[1],'base64')).toString():remote.toString();
 assert(unpacked.includes(hash(catalog)));
 const html=local.toString('utf8');
 const embedded=id=>html.split('id="'+id+'">')[1].split('</script>')[0];
 const meta=embedded('embedded-manifest'),data=JSON.parse(embedded('embedded-packs'));
 assert(html.includes(hash(meta)));
 assert.equal(JSON.parse(meta).releaseId,id);
 assert.deepEqual(Object.keys(data).sort(),[key,...(key==='core'?Object.keys(manifest.assets):[])].sort());
 for(const [slot,bytes] of Object.entries(data)){
   const item=manifest.packs[slot]||manifest.assets[slot];
   assert(/^packs\/[a-z0-9-]+\.[0-9a-f]{12}\.bin$/.test(item.path));
   const pack=read('dist-web/'+item.path);
   assert.equal(pack.length,item.bytes);
   assert.equal(hash(pack),item.sha256);
   assert.deepEqual(pack,Buffer.from(bytes,'base64'));
   const plain=require('node:zlib').gunzipSync(pack);
   assert.equal(plain.length,item.uncompressedBytes);
   if(item.mime==='application/wasm')assert(WebAssembly.validate(plain));
 }
 if(bridge){
   const offlineCode=html.split('<script>\n(()=>{\n').at(-1).split('\n})();\n</script>')[0];
   assert.equal(hash(unpacked.replace(hash(catalog),'@')),hash(offlineCode.replace(hash(meta),'@')));
 }
 for(const code of [remote.toString()+'\n'+unpacked,html]){
   assert(!/THREE\.|three\.module|OrbitControls|drawing\.png|loadDrawing|cad\.views|new Function\s*\(|\beval\s*\(/.test(code));
   assert(!/<script\b[^>]*\bsrc=|<link\b[^>]*\bhref=["']https?:/i.test(code));
   assert(code.includes('WebAssembly.instantiate'));
 }
}
