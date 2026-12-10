const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {actions} = require('./preload-fixture.cjs');

module.exports = async function inspectDeployment(ctx) {
  const {publicBase, call, run, failedRequests, remoteRequests, errors, webRoot} = ctx;
  const expected = JSON.parse(fs.readFileSync(path.join(webRoot, 'manifest.json')));
  const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
  const evidence = {origin: new URL(publicBase).origin, entries: [], files: [], interactions: []};
  const wait = async (expression, label) => {
    const deadline = Date.now() + 140000;
    while (Date.now() < deadline) {
      if (await run(expression)) return;
      if (errors.length || failedRequests.length) throw Error(label + ': ' + JSON.stringify([...errors, ...failedRequests]));
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    throw Error('Timed out: ' + label);
  };
  await call('Network.setCacheDisabled', {cacheDisabled: true});
  for (const [page, file, route] of [['', 'index.html', 'airframe'], ['engine.html', 'engine.html', 'engine']]) {
    const nav = await call('Page.navigate', {url: new URL(page, publicBase).href});
    assert.ok(!nav.errorText, nav.errorText);
    await wait(`window.studyModules?.warm.route===${JSON.stringify(route)} && document.querySelector('#load')?.hidden`, file);
    await wait("studyModules.warm.status==='complete'", file + ' prewarm');
    const status = await run(`({route:studyModules.warm.route,readyMs:studyModules.warm.readyMs,
      warm:studyModules.warm.steps.map(({key,status})=>({key,status})),
      initial:performance.getEntriesByType('resource').filter(r=>r.name.startsWith(location.origin+'/packs/')&&r.startTime<studyModules.warm.readyMs).map(r=>new URL(r.name).pathname.slice(1)),
      webgl:!!document.querySelector('canvas')?.getContext('webgl2'),
      overlays:!!document.querySelector('#cad,.source-modal')})`);
    assert.ok(status.webgl && !status.overlays && status.readyMs > 0);
    assert.deepEqual([...new Set(status.initial)].sort(),
      expected.pages[route==='airframe'?'viewer':'engine-viewer'].map(k=>expected.packs[k].path).sort(), file+' startup');
    assert.ok(status.warm.every(step=>step.status==='ready'));
    if (route==='airframe') {
      assert.ok(status.warm.length>=6);
      for(const [key, selector, completed] of actions) {
        await run(`document.querySelector(${JSON.stringify(selector)}).click()`);
        await wait(completed,key);
        evidence.interactions.push(key);
      }
    }
    evidence.entries.push({file, ...status});
  }
  const hashes = new Map();
  for (const rel of ['index.html','engine.html','manifest.json','source.zip','LICENSE.txt','NOTICE.txt','THIRD_PARTY_NOTICES.md']) {
    const data = fs.readFileSync(path.join(webRoot,rel));
    hashes.set(rel,{bytes:data.length,sha256:digest(data)});
  }
  for (const file of [...Object.values(expected.packs), ...Object.values(expected.assets)]) hashes.set(file.path,file);
  for (const [file, local] of hashes) {
    const result = await run(`(async()=>{
      const r=await fetch(${JSON.stringify(new URL(file,publicBase).href)}, {cache:'reload'}), b=await r.arrayBuffer();
      return {status:r.status, bytes:b.byteLength, sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),n=>n.toString(16).padStart(2,'0')).join(''),
        encoding:r.headers.get('content-encoding'),cache:r.headers.get('cache-control'),type:r.headers.get('content-type'),magic:Array.from(new Uint8Array(b,0,2))};
    })()`);
    assert.equal(result.status,200,file);
    assert.equal(result.bytes,local.bytes,file+' content length');
    assert.equal(result.sha256,local.sha256,file+' SHA-256');
    if(file.startsWith('packs/')) {
      assert.ok(!result.encoding || result.encoding==='identity',file+' has Content-Encoding '+result.encoding);
      assert.deepEqual(result.magic,[31,139],file+' gzip signature');
      assert.match(result.cache,/max-age=31536000/);
      assert.match(result.cache,/immutable/);
    } else if(file.endsWith('.html')||file==='manifest.json') {
      assert.match(result.cache,/must-revalidate/);
    }
    evidence.files.push({file,...result});
  }
  assert.equal(errors.length,0,JSON.stringify(errors));
  assert.equal(failedRequests.length,0,JSON.stringify(failedRequests));
  return {...evidence, requests:remoteRequests.length, failedRequests:[], consoleErrors:[]};
};
