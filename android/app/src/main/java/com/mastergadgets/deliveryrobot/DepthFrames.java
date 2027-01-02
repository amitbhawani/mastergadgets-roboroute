package com.mastergadgets.deliveryrobot;

/** A raw measurement may first be delivered on a later camera frame.
 * Accept a recent timestamp once, always preserve the actual measurement age.
 * A camera reprojection of an already consumed sample cannot renew clearance. */
final class DepthFrames {
 long last=-1,attempts,accepted,repeated,unavailable,invalid,errors,sparse,waitingFloor,ready;
 int confident;
 long ageMillis(long frameNs,long depthNs){
  if(frameNs<=0||depthNs<=0||depthNs>frameNs||frameNs-depthNs>150_000_000L){invalid++;return -1;}
  if(depthNs<=last){repeated++;return -1;}
  last=depthNs;accepted++;
  return (frameNs-depthNs+999_999L)/1_000_000L;
 }
 long[] counts(){return new long[]{attempts,accepted,repeated,unavailable,invalid,errors,sparse,waitingFloor,ready,confident};}
}
