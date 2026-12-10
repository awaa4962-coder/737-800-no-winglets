// Exercise the shipped page's capability detection before Three.js creates
// its renderer. 2D canvases remain available, as on a device without WebGL.
module.exports=async function checkUnavailable({call,run,errors},urls){
  const script=await call('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{
    const native=HTMLCanvasElement.prototype.getContext;
    window.failedWebGLProbes=0;
    HTMLCanvasElement.prototype.getContext=function(type,...args){
      if(type==='webgl'||type==='webgl2'||type==='experimental-webgl'){
        window.failedWebGLProbes++;return null;
      }
      return native.call(this,type,...args);
    };
  })()`});
  const results=[];
  try{
    for(const [entry,url] of Object.entries(urls)){
      const navigation=await call('Page.navigate',{url});
      if(navigation.errorText)throw Error(navigation.errorText);
      const deadline=Date.now()+30000;
      let observation;
      do{
        observation=await run(`(()=>{
          const el=document.querySelector('.webgl-unavailable[role=status]');
          return {url:location.href,probes:window.failedWebGLProbes??0,
            text:el?.innerText,visible:!!el?.getClientRects().length&&!el.hidden,
            imageNodes:document.querySelectorAll('#viewport img,#stage img,.webgl-unavailable img,#cad,#cad-note').length,
            ready:!!document.querySelector('canvas[data-ready]'),
            drawingRequests:performance.getEntriesByType('resource').map(r=>r.name)
              .filter(url=>/cad-drawing|drawing\\.png|data:image\\//i.test(url))};
        })()`);
        if(errors.length)throw Error(errors.join('\n'));
        if(observation.url===url&&observation.visible&&observation.probes)break;
        await new Promise(done=>setTimeout(done,60));
      }while(Date.now()<deadline);
      if(observation.url!==url||!observation.visible||!observation.probes||!/WebGL/i.test(observation.text)
          ||observation.ready||observation.imageNodes||observation.drawingRequests.length)
        throw Error('Missing text-only graphics fallback: '+entry+' '+JSON.stringify(observation));
      delete observation.url;results.push({entry,...observation});
    }
  }finally{await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:script.identifier});}
  return results;
};
