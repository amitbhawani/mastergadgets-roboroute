package com.mastergadgets.deliveryrobot;

/**
 * RTR-520 sends collision events, not a released switch level. Quiet time
 * only permits a local inspection acknowledgement. It never clears a stop.
 * All calls use elapsedRealtime, including the USB reader thread.
 */
final class BumperMonitor {
 static final long QUIET_MS=2200, MAX_SAMPLE_GAP=600;
 private long since=-1, lastSample=-1, lastHit=-1, count;
 private String code="";
 private boolean pending;
 synchronized void linkChanged(){
  since=lastSample=-1;
 }
 synchronized void wheels(long now,double l,double r){
  if(!Double.isFinite(l)||!Double.isFinite(r)||Math.abs(l)>=3||Math.abs(r)>=3){
   linkChanged();return;
  }
  if(lastSample<0||now<lastSample||now-lastSample>MAX_SAMPLE_GAP)since=now;
  lastSample=now;
 }
 synchronized void collision(String id,long now){
  code=id;lastHit=now;count++;pending=true;linkChanged();
 }
 synchronized boolean locked(){return pending;}
 synchronized String code(){return code;}
 synchronized long count(){return count;}
 synchronized long age(long t){return lastHit<0?-1:Math.max(0,t-lastHit);}
 synchronized boolean recent(long t){return lastHit>=0&&t-lastHit<QUIET_MS;}
 synchronized boolean parked(long t){
  return since>=0&&lastSample<=t&&t-lastSample<=MAX_SAMPLE_GAP&&t-since>=600;
 }
 synchronized boolean canInspect(long t){
  return parked(t)&&t-since>=QUIET_MS&&!recent(t);
 }
 synchronized boolean acknowledge(long t,boolean freshBoard,boolean disarmed){
  if(!freshBoard||!disarmed||!canInspect(t))return false;
  pending=false;
  return true;
 }
 synchronized String label(){
  switch(code){
   case "lf": return "Front left";
   case "rf": return "Front right";
   case "cf": return "Front centre";
   case "bf": return "Front left + right";
   case "af": return "All front";
   case "lb": return "Rear left";
   case "rb": return "Rear right";
   case "bb": return "Both rear";
   case "": return "No bumper reports";
   default: return "Unidentified bumper";
  }
 }
 synchronized String summary(long t){
  if(count==0)return label();
  String state=recent(t)?"Recent hit":pending?"Stopped":"Last hit";
  return state+" · "+label()+" ("+code+") · #"+count+" · "+age(t)/1000+"s ago";
 }
}
