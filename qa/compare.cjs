'use strict';
// Use a new browser per run. Never overlap either profile with another test.
const fs=require('node:fs'), path=require('node:path'), {spawnSync}=require('node:child_process');
const cwd=path.resolve(__dirname,'..'), stack=process.argv[3];
if(process.argv[2]!=='--stack'|| !['swiftshader','d3d11'].includes(stack))throw Error('Expected --stack d3d11|swiftshader');
const env={...process.env,NG_VERIFY_ANGLE:stack,NG_VERIFY_TRANSPORT:'socket'};
const frozen=path.join(cwd,'.stage17-qa','frozen');
const out=path.join('第十七阶段验收',stack,'frozen');
function run(args,settings={}){
 const r=spawnSync(process.execPath,args,{cwd,stdio:'inherit',env:{...env,...settings},timeout:420000});
 if(r.error)throw r.error;
 if(r.status!==0)process.exitCode=1;
}
if(fs.existsSync(path.join(frozen,'baseline.json'))&&fs.existsSync(path.join(cwd,'tools','verify.cjs'))){
 run(['tools/verify.cjs','--profile',out,path.join(frozen,'737-800 三维研习室.html'),'--baseline'],{NG_VERIFY_RELEASE:frozen});
}else{
 console.error('Frozen commit and matching legacy harness required for comparison');
 process.exitCode=1;
}
run(['qa/rust-browser.cjs'],{NG_PERF:'1'});
run(['qa/rust-browser.cjs'],{NG_PERF:'0'});
