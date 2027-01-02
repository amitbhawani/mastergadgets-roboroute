package com.mastergadgets.deliveryrobot;
public class DepthFramesTest {
 public static void main(String[] args){
  DepthFrames d=new DepthFrames();
  if(d.ageMillis(1_000_000_000L,960_000_000L)!=40)throw new AssertionError("recent raw frame lost");
  if(d.ageMillis(1_030_000_000L,960_000_000L)!=-1)throw new AssertionError("duplicate clearance");
  if(d.ageMillis(1_300_000_000L,1_010_000_000L)!=-1||d.ageMillis(1_300_000_000L,1_400_000_000L)!=-1)throw new AssertionError("stale/future frame");
  if(d.ageMillis(1_300_000_000L,1_300_000_000L)!=0||d.accepted!=2)throw new AssertionError("same timestamp");
 }
}
