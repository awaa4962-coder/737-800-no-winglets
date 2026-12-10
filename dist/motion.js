// Short, reversible motions share the same frame budget. A newly requested
// destination always visits t=0, even if a long resource upload preceded it.
export function travel(initial, duration){
  let value=initial,from=initial,to=initial,time=0,first=false;
  return {
    set(next,instant=false){
      if(instant){value=from=to=next;time=0;first=false;return;}
      if(next===to)return;
      from=value;to=next;time=0;first=true;
    },
    step(dt,instant=false){
      const previous=value;
      if(value===to)return false;
      if(instant){value=to;first=false;}
      else if(first)first=false;
      else{
        time+=Math.max(0,Math.min(1/30,dt||0));
        const t=Math.min(1,time/(duration*Math.max(.22,Math.abs(to-from))));
        value=t===1?to:from+(to-from)*t*t*(3-2*t);
      }
      return previous!==value;
    },
    get value(){return value},get target(){return to},get moving(){return value!==to}
  };
}
