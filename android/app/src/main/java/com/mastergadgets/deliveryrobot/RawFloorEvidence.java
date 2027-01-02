package com.mastergadgets.deliveryrobot;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Independent floor-height estimate based only on confidence-filtered measured depth.
 * No interpolated cells, no floor claim based on camera height alone. */
final class RawFloorEvidence {
 private final FloorStability stability=new FloorStability();
 void reset(){stability.reset();}
 static Double candidate(List<float[]> points,double expected){
  if(!Double.isFinite(expected))return null;
  List<Double> ys=new ArrayList<>();
  for(float[] p:points)if(p.length>=3&&Float.isFinite(p[0])&&Float.isFinite(p[1])&&Float.isFinite(p[2])&&Math.abs(p[1]-expected)<=.055)ys.add((double)p[1]);
  if(ys.size()<24)return null;Collections.sort(ys);
  double mid=ys.get(ys.size()/2);
  Set<String> cells=new HashSet<>();double x0=Double.POSITIVE_INFINITY,x1=Double.NEGATIVE_INFINITY,z0=x0,z1=x1;
  for(float[] p:points)if(p.length>=3&&Float.isFinite(p[0])&&Float.isFinite(p[2])&&Math.abs(p[1]-mid)<=.025){cells.add((int)Math.floor(p[0]/.12)+","+(int)Math.floor(p[2]/.12));x0=Math.min(x0,p[0]);x1=Math.max(x1,p[0]);z0=Math.min(z0,p[2]);z1=Math.max(z1,p[2]);}
  return cells.size()>=12&&x1-x0>=.40&&z1-z0>=.40?mid:null;
 }
 boolean observe(Double y,double x,double py,double z,long now,boolean stationary){return stability.observe(y==null?null:"measured-raw-depth",y==null?Double.NaN:y,x,py,z,now,stationary);}
}
