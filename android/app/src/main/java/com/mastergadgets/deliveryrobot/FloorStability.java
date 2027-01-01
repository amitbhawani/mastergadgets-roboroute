package com.mastergadgets.deliveryrobot;

/** A refinement does not become navigable from one ARCore estimate.
 * Require a stationary camera, consistent tracked plane identity/height, and
 * multiple observations over a full second. No stale depth is reused. */
final class FloorStability {
 private Object plane;
 private double y,x,z,cameraY;
 private long since;
 private int count;
 void reset(){plane=null;since=0;count=0;}
 boolean observe(Object candidate,double planeY,double px,double py,double pz,long now,boolean stationary){
  if(candidate==null||!stationary||!Double.isFinite(planeY)||!Double.isFinite(px)||!Double.isFinite(py)||!Double.isFinite(pz)){reset();return false;}
  if(plane==null||!plane.equals(candidate)||Math.abs(planeY-y)>.025||Math.abs(py-cameraY)>.025||Math.hypot(px-x,pz-z)>.035||now<since){
   plane=candidate;y=planeY;x=px;cameraY=py;z=pz;since=now;count=1;return false;
  }
  count++;return count>=5&&now-since>=1000;
 }
}
