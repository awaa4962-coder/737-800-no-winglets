// The two C-duct doors hinge upwards for maintenance. Their carriage travel
// during thrust reversal remains in the engine's separate operating mechanism.
export function cowlPanelEntries(assemblies,maintenance){
  const entries=[];
  for(const {id,group} of assemblies){
    if(id!=='engine')continue;
    const side=group.userData.engineSide,isLeft=side===1;
    for(const [kind,mechanism,zh,en] of [
      ['fan-cowl',group.userData.fanCowls,'风扇包皮','fan cowl doors'],
      ['core-cowl',group.userData.coreCowls,'反推 C 型罩维修开盖','thrust reverser C-duct access']
    ]){
      const leaf=mechanism.leaves[0],outline=leaf.userData.panelOutline;
      leaf.updateMatrix();
      const frameOutline=outline.map(p=>p.clone().applyMatrix4(leaf.matrix));
      let guard,version=0;
      const entry={
        id:kind+(isLeft?'-left':'-right'),region:'engine',cowlKind:kind,engineSide:side,
        label:(isLeft?'1 号左发 · ':'2 号右发 · ')+zh,en:(isLeft?'No. 1 ':'No. 2 ')+en,
        leaf,outline,frame:leaf.parent,frameOutline,large:true,
        companionLeaf:mechanism.leaves[1],companionOutline:mechanism.leaves[1].userData.panelOutline,
        read:()=>mechanism.lift.value,target:()=>mechanism.lift.target,
        ensure:()=>maintenance.prepare(kind,side),
        bindOpeningGuard(fn){guard=fn;},
        async command(value,instant){
          const ticket=++version;
          const waiting=value>0&&guard?.();
          if(waiting)await waiting;
          if(ticket===version)maintenance.setCowlOpening(kind,side,value,instant);
        }
      };
      entries.push(entry);
    }
    for(const entry of [...group.userData.fanCowls.serviceDoors,...group.userData.lockoutEntries]){
      const half=entry.id.endsWith('inboard')?'内侧':entry.id.endsWith('outboard')?'外侧':'';
      entries.push({...entry,engineSide:side,
        label:(isLeft?'1 号左发 · ':'2 号右发 · ')+half+entry.label,
        en:(isLeft?'No. 1 ':'No. 2 ')+(half?(half==='内侧'?'inboard ':'outboard '):'')+entry.en});
    }
  }
  return entries;
}
