package com.mastergadgets.deliveryrobot;
public class BumperMonitorTest {
 private static void check(boolean v){if(!v)throw new AssertionError();}
 public static void main(String[] args){
  BumperMonitor m=new BumperMonitor();
  check(!m.canInspect(0));
  String[] codes={"lf","rf","cf","bf","af","lb","rb","bb","??","zz"};
  String[] labels={"Front left","Front right","Front centre","Front left + right","All front","Rear left","Rear right","Both rear","Unidentified bumper","Unidentified bumper"};
  long t=0;
  for(int i=0;i<codes.length;i++){
   m.collision(codes[i],t);
   check(m.label().equals(labels[i])&&m.locked()&&m.count()==i+1);
   for(int k=0;k<3;k++){m.wheels(t,0,0);t+=250;}
   check(!m.acknowledge(t,true,true));
  }
  // Phone can re-establish a stationary frame while motion stays locked.
  m.wheels(t,0,0);check(m.parked(t)&&m.locked());
  for(int k=0;k<15;k++){m.wheels(t,0,0);t+=250;}
  check(m.locked()&&!m.recent(t)&&m.canInspect(t));
  check(!m.acknowledge(t,true,false)&&!m.acknowledge(t,false,true));
  check(!m.acknowledge(t+1000,true,true)); // stale feedback
  m.linkChanged();check(m.locked()&&!m.acknowledge(t,true,true));
  for(int k=0;k<15;k++){m.wheels(t,0,0);t+=250;}
  m.wheels(t,0,11);check(!m.acknowledge(t,true,true));
  for(int k=0;k<15;k++){m.wheels(t,0,0);t+=250;}
  check(m.acknowledge(t,true,true)&&!m.locked()&&m.count()==10);
  m.collision("cf",t);check(m.locked()&&!m.acknowledge(t,true,true));
  System.out.println("Contact bursts, parked recovery, USB interruption, stale and rolling wheels, local reset and retrigger verified.");
 }
}
