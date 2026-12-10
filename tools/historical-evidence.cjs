// Archived releases are represented by measured evidence, never by executable
// copies of the viewer. A source-only checkout can run all current assertions.
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const project=path.resolve(__dirname,'..');
const root13='第十三阶段验收';

function readVerified(file,sha){
  const data=fs.readFileSync(path.join(project,file));
  if(createHash('sha256').update(data).digest('hex')!==sha)
    throw Error('Archived measurement fingerprint mismatch: '+file);
  return data;
}

function copyFrame(root,name,hash,folder){
  const src=path.join(root,name),data=readVerified(src,hash);
  const filename=path.basename(name),out=path.join(folder,filename);
  if(path.resolve(out)!==path.resolve(project,src))fs.writeFileSync(out,data);
  return filename;
}

function phase13Frames(subdir,names,folder){
  if(!fs.existsSync(path.join(project,root13)))return [];
  const {photoEvidence}=JSON.parse(readVerified(root13+'/回归结果.json',
    'd01e9afa7ac9cac58a484556dbe748df865b3d01c718325b86e3c2b01a05d42f'));
  const frames=new Map(photoEvidence.map(r=>[r.before.path,r.before.sha256]));
  return names.map(name=>{
    const file=subdir+'/'+name;
    if(!frames.has(file))throw Error('Frame absent from Phase 13 evidence: '+file);
    return copyFrame(root13,file,frames.get(file),folder);
  });
}

function wingBaseline(folder){
  if(!fs.existsSync(path.join(project,root13)))return {tests:[],screens:[],webSeam:{}};
  const measured=JSON.parse(readVerified(root13+'/翼面/wing-fit13.json',
    'faebeaf2dd6326b171c6eda56f80c073cb55e522c79f8d311e8a22ab356384a3'));
  const tests=measured.tests.filter(r=>r.stage==='before');
  return {tests,screens:phase13Frames('翼面',tests.map(r=>`before-${r.part}-${r.angle}.png`),folder),
    webSeam:{before:measured.webSeam.before}};
}

// Earlier galleries recorded PNG names but not their byte hashes. These pins
// were computed from the archived original files when their viewers retired.
const fitHashes={
  'before-grille.png':'1c013dd7b302c7b1c3e22fe2fcf2e08c786b86efa83ca078df733173e352f763',
  'before-oil.png':'9ca0a08b99bb8e9f39e6988e7e3df3c865cd7ac2b31b7645007d5b6213bd698b',
  'before-static.png':'3fae6b7ecaa7f8dca299a31d67ba9b73048aca1cca478946b21672adc70651ec',
  'before-walkway.png':'1efca3c48f219d8e87acd28c2c3277612f741f88b31c958aeb7961e6d30d73e1'
};
function earlyFrames(kind,folder){
  const ui=kind==='fit',root=ui?'第十二阶段验收':'第十一阶段验收';
  if(!fs.existsSync(path.join(project,root)))return [];
  const files=ui?fitHashes:{'seam-before.png':'115ba16d2eb2f675dfd5fe16592363ab662463c555b6d476a512d95f3700a405'};
  const dir=ui?'界面实测/':'外观特写/';
  return Object.entries(files).map(([name,sha])=>copyFrame(root,dir+name,sha,folder));
}

module.exports={wingBaseline,phase13Frames,earlyFrames};
