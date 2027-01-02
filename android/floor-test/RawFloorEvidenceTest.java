package com.mastergadgets.deliveryrobot;
import java.util.*;
final class RawFloorEvidenceTest {
 static void require(boolean x){if(!x)throw new AssertionError("raw floor evidence failed");}
 public static void main(String[] args){
  List<float[]> floor=new ArrayList<>();
  for(int x=0;x<7;x++)for(int z=0;z<7;z++)floor.add(new float[]{x*.12f,(x%2)*.006f,z*.12f});
  Double c=RawFloorEvidence.candidate(floor,0);require(c!=null&&Math.abs(c)<.01);
  require(RawFloorEvidence.candidate(floor,.25)==null);
  List<float[]> sparse=new ArrayList<>();for(int n=0;n<40;n++)sparse.add(new float[]{.01f,0,.01f});require(RawFloorEvidence.candidate(sparse,0)==null);
  RawFloorEvidence evidence=new RawFloorEvidence();
  for(int i=0;i<5;i++)require(!evidence.observe(c,0,.25,0,i*200,true));require(evidence.observe(c,0,.25,0,1000,true));require(!evidence.observe(c,0,.25,0,1100,false));
  System.out.println("Raw floor evidence regression passed");
 }
}
