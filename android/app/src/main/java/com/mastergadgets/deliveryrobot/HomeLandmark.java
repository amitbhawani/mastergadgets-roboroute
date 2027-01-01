package com.mastergadgets.deliveryrobot;

import com.google.ar.core.*;
import java.util.Collection;

/** One fixed, measured wall image defines a gravity-aligned, metric map frame.
 * No pose is accepted from an image which is only last-known or paused.
 * The ARCore anchor is used after initial observed alignment.
 */
final class HomeLandmark {
 static final String FRAME="mg-home-landmark-v1";
 static final float WIDTH=.18f;
 private Pose candidate;
 private long candidateAt=0,shiftAt=0;
 Anchor anchor;
 boolean invalid=false;
 void reset(){if(anchor!=null){try{anchor.detach();}catch(Exception ignored){}}anchor=null;candidate=null;candidateAt=shiftAt=0;invalid=false;}
 private static Pose horizontal(Pose p){
  float[] right=p.rotateVector(new float[]{1,0,0}),normal=p.rotateVector(new float[]{0,1,0}),down=p.rotateVector(new float[]{0,0,1});
  // Image is printed upright on a vertical wall; reject other orientations.
  if(Math.abs(right[1])>.22||Math.abs(normal[1])>.22||down[1]>-.94)return null;
  float yaw=(float)Math.atan2(-right[2],right[0]);
  return Pose.makeTranslation(p.tx(),p.ty(),p.tz()).compose(Pose.makeRotation(0,(float)Math.sin(yaw/2),0,(float)Math.cos(yaw/2)));
 }
 private static double distance(Pose a,Pose b){return Math.sqrt(Math.pow(a.tx()-b.tx(),2)+Math.pow(a.ty()-b.ty(),2)+Math.pow(a.tz()-b.tz(),2));}
 private static double angle(Pose a,Pose b){
  float[] x=a.rotateVector(new float[]{1,0,0}),y=b.rotateVector(new float[]{1,0,0});return Math.acos(Math.max(-1,Math.min(1,x[0]*y[0]+x[2]*y[2])));
 }
 String update(Collection<AugmentedImage> images,long now){
  if(invalid)return "landmark-shifted";
  AugmentedImage found=null;Pose measured=null;
  for(AugmentedImage im:images){
   if(!FRAME.equals(im.getName())||im.getTrackingState()!=TrackingState.TRACKING||im.getTrackingMethod()!=AugmentedImage.TrackingMethod.FULL_TRACKING)continue;
   Pose q=horizontal(im.getCenterPose());if(q!=null){found=im;measured=q;break;}
  }
  if(anchor!=null){
   if(anchor.getTrackingState()==TrackingState.STOPPED){invalid=true;return "landmark-anchor-lost";}
   if(anchor.getTrackingState()!=TrackingState.TRACKING)return "landmark-anchor-paused";
   if(measured!=null&&(distance(anchor.getPose(),measured)>.15||angle(anchor.getPose(),measured)>.20)){
    if(shiftAt==0)shiftAt=now;
    if(now-shiftAt>=500){invalid=true;return "landmark-shifted";}
    return "landmark-checking";
   }
   shiftAt=0;return "landmark-locked";
  }
  if(measured==null){candidate=null;candidateAt=0;return "landmark-waiting";}
  if(candidate==null||distance(candidate,measured)>.035||angle(candidate,measured)>.08){candidate=measured;candidateAt=now;return "landmark-checking";}
  if(now-candidateAt<700)return "landmark-checking";
  try{anchor=found.createAnchor(measured);return anchor.getTrackingState()==TrackingState.TRACKING?"landmark-locked":"landmark-anchor-paused";}
  catch(RuntimeException e){candidate=null;return "landmark-waiting";}
 }
}
