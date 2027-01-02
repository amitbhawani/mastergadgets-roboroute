package com.mastergadgets.deliveryrobot;
import java.util.ArrayList;
public final class RollingAnchorsTest {
 record P(double x,double z,double yaw){}
 static class A {P p;RollingAnchors.State s=RollingAnchors.State.TRACKING;boolean detached;
  A(P p){this.p=p;}}
 static class Adapter implements RollingAnchors.Adapter<A,P> {
  final ArrayList<A> anchors=new ArrayList<>();
  public A createNear(P c){A a=new A(new P(c.x,c.z,0));anchors.add(a);return a;}
  public RollingAnchors.State state(A a){return a.s;}
  public P pose(A a){if(a.s!=RollingAnchors.State.TRACKING||a.detached)throw new AssertionError("untracked pose read");return a.p;}
  public P identity(){return new P(0,0,0);}
  public P compose(P a,P b){return new P(a.x+Math.cos(a.yaw)*b.x-Math.sin(a.yaw)*b.z,a.z+Math.sin(a.yaw)*b.x+Math.cos(a.yaw)*b.z,a.yaw+b.yaw);}
  public P inverse(P a){return new P(-Math.cos(a.yaw)*a.x-Math.sin(a.yaw)*a.z,Math.sin(a.yaw)*a.x-Math.cos(a.yaw)*a.z,-a.yaw);}
  public double distance(P a,P b){return Math.hypot(a.x-b.x,a.z-b.z);}
  public double angle(P a,P b){return Math.abs(Math.atan2(Math.sin(a.yaw-b.yaw),Math.cos(a.yaw-b.yaw)));}
  public void detach(A a){a.detached=true;}
 }
 static void check(boolean pass,String error){if(!pass)throw new AssertionError(error);}
 static P camera(double t){return new P(1.1*Math.sin(t),1.1*(1-Math.cos(t)),t);}
 public static void main(String[] args){
  Adapter a=new Adapter();RollingAnchors<A,P> r=new RollingAnchors<>(a);
  for(int i=0;i<=128;i++){
   P c=camera(i*2*Math.PI/128);P tr=r.update(c,i*100L);
   check(tr!=null,"circle tracking lost at "+i);check(a.distance(a.compose(tr,c),c)<.001,"home frame shifted");
   if(i==25)a.anchors.get(0).s=RollingAnchors.State.PAUSED;
   check(r.count()<=5,"reference limit exceeded");
  }
  check(a.anchors.size()>5,"no rolling anchors");
  A current=a.anchors.stream().filter(x->!x.detached).reduce((x,y)->y).orElseThrow();
  current.s=RollingAnchors.State.PAUSED;
  P c=camera(2*Math.PI);check(r.update(c,12900)!=null,"overlapping fallback failed");
  for(A x:a.anchors)if(!x.detached)x.s=RollingAnchors.State.PAUSED;
  check(r.update(c,13000)==null,"all paused accepted");current.s=RollingAnchors.State.TRACKING;check(r.update(c,15800)==null,"stale map accepted after long pause");r.reset();
  check(a.anchors.stream().allMatch(x->x.detached),"anchors leaked");
  Adapter b=new Adapter();RollingAnchors<A,P> q=new RollingAnchors<>(b);
  q.update(new P(0,0,0),0);
  for(int i=1;i<=9;i++)q.update(new P(i*.09,0,0),i*100);
  check(b.anchors.size()==2,"expected pending anchor");
  A pending=b.anchors.get(1);pending.p=new P(12,0,0);
  q.update(new P(.9,0,0),1000);
  check(pending.detached,"disagreeing reference qualified");
  b.anchors.get(0).s=RollingAnchors.State.PAUSED;
  check(q.update(new P(.91,0,0),1100)==null,"unverified backup accepted");
  System.out.println("RollingAnchors: continuous full-circle frame, anchor fallback, disagreement, pause and cleanup verified");
 }
}
