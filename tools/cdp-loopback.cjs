const fs=require('node:fs/promises');
const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');

// Edge can hand off to its browser process and let the launcher exit with 0.
// This file belongs to the verifier's unique, initially empty profile.
module.exports=async function connectLoopback(profile,onMessage,onClose){
  const file=path.join(profile,'DevToolsActivePort');
  const deadline=Date.now()+30000;
  while(Date.now()<deadline){
    let contents='';
    try{contents=await fs.readFile(file,'utf8');}
    catch(error){if(error.code!=='ENOENT'&&error.code!=='EBUSY')throw error;}
    const [port,route]=contents.trim().split(/\r?\n/);
    if(/^\d{1,5}$/.test(port)&&Number(port)>0&&Number(port)<=65535&&/^\/devtools\/browser\/[\w-]+$/.test(route)){
      const socket=new WebSocket('ws://127.0.0.1:'+port+route);
      await new Promise((resolve,reject)=>{
        socket.addEventListener('open',resolve,{once:true});
        socket.addEventListener('error',()=>reject(Error('Could not connect to the profile’s loopback CDP socket')),{once:true});
      });
      socket.addEventListener('message',event=>onMessage(JSON.parse(event.data)));
      socket.addEventListener('close',()=>onClose(Error('Browser CDP socket closed')));
      return socket;
    }
    await delay(100);
  }
  throw Error('Timed out waiting for this profile’s DevToolsActivePort: '+file);
};
