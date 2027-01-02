// Independent implementation of the likelihood-field search used by OOMWOO.
// Reference and adaptations are documented in docs/MAP-FIRST-RESEARCH.md.
// Fields have a halo for all rotations plus the largest translation tile.
export function translationSearch(scores,floor,stride,centres,offset,threshold){
 // Sliding (not subsampled) max fields. An obstacle or floor endpoint can
 // land anywhere in the square, so the bound never penalizes conflicts.
 const levels=[{scores,floor}];
 for(const d of [1,2,4]){
  const src=levels.at(-1),next={scores:new Float32Array(scores.length),floor:new Uint8Array(scores.length)};
  for(const key of ['scores','floor']){
   const a=src[key],b=next[key],shift=d*stride;
   for(let k=0;k<a.length-shift-d;k++)b[k]=Math.max(a[k],a[k+d],a[k+shift],a[k+shift+d]);
  }
  levels.push(next);
 }
 // Only verified centre cells are searchable. Keep the input order for ties.
 const roots=new Map();
 centres.forEach((p,index)=>{
  let parent=roots;
  for(let level=3;level>0;level--){
   const i=(p.i>>level)<<level,j=(p.j>>level)<<level,id=offset(i,j);
   if(!parent.has(id))parent.set(id,{id,level,children:new Map(),leaves:[]});
   const node=parent.get(id);
   if(level===1)node.leaves.push(index);
   parent=node.children;
  }
 });
 return function visit(obs,free,score){
  const hits=obs.map(([i,j])=>i*stride+j),clear=free.map(([i,j])=>i*stride+j);
  const kept=[];
  function walk(node){
   const field=levels[node.level];
   let total=0;
   for(const k of hits)total+=field.scores[node.id+k];
   const first=.74*total/hits.length;
   if(first+.26+1e-9<threshold)return;
   total=0;
   for(const k of clear)total+=field.floor[node.id+k];
   if(first+.26*total/clear.length+1e-9<threshold)return;
   if(node.level===1){for(const i of node.leaves)kept.push(i);}
   else for(const child of node.children.values())walk(child);
  }
  for(const node of roots.values())walk(node);
  kept.sort((a,b)=>a-b);
  for(const i of kept)score(centres[i]);
  return kept.length;
 };
}
