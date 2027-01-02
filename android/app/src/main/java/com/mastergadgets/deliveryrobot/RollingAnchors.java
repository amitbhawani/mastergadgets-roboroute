package com.mastergadgets.deliveryrobot;

import java.util.ArrayList;
import java.util.List;

/**
 * Local reference continuity across a room. A new anchor is usable only after
 * independently tracking it in overlap with an already aligned reference.
 * Never read a PAUSED/STOPPED anchor pose; never silently rebase the saved map.
 * Pure adapter permits deterministic dropout, disagreement and handover tests.
 */
final class RollingAnchors<A,P> {
 enum State { TRACKING, PAUSED, STOPPED }
 interface Adapter<A,P> {
  A createNear(P camera);
  State state(A a);
  P pose(A a);
  P identity();
  P compose(P a,P b);
  P inverse(P a);
  double distance(P a,P b);
  double angle(P a,P b);
  void detach(A a);
 }
 private final Adapter<A,P> a;
 private static final int MAX_REFS=5;
 private static final double SPACING=.65, OVERLAP_METRES=.10, OVERLAP_RADIANS=.14;
 private final class Ref {
  final A anchor;
  P localFromAnchor;
  long lastGood;
  Ref(A v,P p){anchor=v;localFromAnchor=p;}
  P localFromWorld(){return a.compose(localFromAnchor,a.inverse(a.pose(anchor)));}
 }
 private final List<Ref> refs=new ArrayList<>();
 private Ref active,pending;
 private P lastCamera;
 private long lastAt=-1,lastCreate=-10000,pendingStarted=-1,pendingCheck=-1;
 private int overlap;
 private boolean initialized=false;
 private String loss="anchor-paused";
 RollingAnchors(Adapter<A,P> adapter){a=adapter;}
 private boolean tracked(Ref r){return r!=null&&a.state(r.anchor)==State.TRACKING;}
 String loss(){return loss;}
 int count(){return refs.size();}
 void reset(){
  for(Ref r:refs)try{a.detach(r.anchor);}catch(RuntimeException ignored){}
  if(pending!=null)try{a.detach(pending.anchor);}catch(RuntimeException ignored){}
  if(!initialized&&active!=null)try{a.detach(active.anchor);}catch(RuntimeException ignored){}
  refs.clear();active=null;pending=null;lastCamera=null;lastAt=-1;lastCreate=-10000;pendingStarted=-1;pendingCheck=-1;overlap=0;initialized=false;loss="anchor-paused";
 }
 private void discardPending(){if(pending!=null)try{a.detach(pending.anchor);}catch(RuntimeException ignored){}pending=null;overlap=0;pendingStarted=-1;pendingCheck=-1;}
 private boolean agrees(P x,P y,double d,double r){return a.distance(x,y)<=d&&a.angle(x,y)<=r;}
 private void remember(Ref r,long now){r.lastGood=now;refs.add(r);
  while(refs.size()>MAX_REFS){Ref remove=null;for(Ref q:refs)if(q!=active&&q!=r&&(remove==null||q.lastGood<remove.lastGood))remove=q;
   if(remove==null)break;refs.remove(remove);try{a.detach(remove.anchor);}catch(RuntimeException ignored){}}
 }
 /** Returns current world-to-original-map transform, or null when unavailable. */
 P update(P camera,long now){
  loss="anchor-paused";
  if(!initialized){
   if(active==null)try{active=new Ref(a.createNear(camera),a.identity());}catch(RuntimeException ex){return null;}
   if(!tracked(active)){if(a.state(active.anchor)==State.STOPPED){try{a.detach(active.anchor);}catch(RuntimeException ignored){}active=null;loss="anchor-stopped";}return null;}
   initialized=true;remember(active,now);
  }
  if(lastAt>=0&&(now<lastAt||now-lastAt>1800)){
   discardPending();loss="anchor-disagreement";return null;
  }
  // A backup is previously aligned, never freshly established without overlap.
  if(!tracked(active)){
   Ref alternate=null;
   if(lastCamera!=null&&lastAt>=0&&now-lastAt<=2000){
    double dt=Math.max(0,now-lastAt)/1000.0;
    for(Ref r:refs)if(r!=active&&tracked(r)&&now-r.lastGood<=2000){
     P candidate=a.compose(r.localFromWorld(),camera);
     if(!agrees(candidate,lastCamera,.13+1.1*dt,.22+2.0*dt))continue;
     if(alternate==null||r.lastGood>alternate.lastGood)alternate=r;
    }
   }
   if(alternate==null){discardPending();if(active!=null&&a.state(active.anchor)==State.STOPPED)loss="anchor-stopped";return null;}
   active=alternate;
  }
  P transform=active.localFromWorld(),localCamera=a.compose(transform,camera);
  // Reject implausible frame jumps; no new observations may join the old map
  // simply because ARCore resumed. A genuine large relocation needs matching.
  if(lastCamera!=null&&lastAt>=0&&now-lastAt<=2000){
   double dt=Math.max(0,now-lastAt)/1000.0;
   if(!agrees(localCamera,lastCamera,.15+1.2*dt,.30+2.2*dt)){loss="anchor-disagreement";discardPending();return null;}
  }
  active.lastGood=now;
  // Renew a fallback only while it agrees with the currently tracked pose.
  for(Ref r:refs)if(r!=active&&tracked(r)&&agrees(a.compose(r.localFromWorld(),camera),localCamera,OVERLAP_METRES,OVERLAP_RADIANS))r.lastGood=now;
  if(pending!=null){
   if(now-pendingStarted>4000||a.state(pending.anchor)==State.STOPPED)discardPending();
   else if(tracked(pending)&&now-pendingCheck>=80){
    if(pending.localFromAnchor==null){pending.localFromAnchor=a.compose(transform,a.pose(pending.anchor));overlap=1;}
    else {
     P candidate=a.compose(pending.localFromWorld(),camera);
     if(!agrees(candidate,localCamera,OVERLAP_METRES,OVERLAP_RADIANS))discardPending();
     else if(++overlap>=3){
      Ref ready=pending;pending=null;remember(ready,now);active=ready;
      transform=ready.localFromWorld();localCamera=a.compose(transform,camera);
      overlap=0;
     }
    }
    pendingCheck=now;
   }
  }
  // Maintain a nearby reference as the phone travels. Retain recently aligned
  // anchors until handover, so the original Home remains in the same frame.
  if(pending==null&&now-lastCreate>=500&&a.distance(camera,a.pose(active.anchor))>=SPACING){
   lastCreate=now;try{pending=new Ref(a.createNear(camera),null);pendingStarted=now;pendingCheck=-1;overlap=0;}catch(RuntimeException ignored){}
  }
  lastCamera=localCamera;lastAt=now;loss="";return transform;
 }
}
