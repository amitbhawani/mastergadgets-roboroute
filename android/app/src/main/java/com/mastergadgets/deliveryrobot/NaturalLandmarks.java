package com.mastergadgets.deliveryrobot;

import android.media.Image;
import com.google.ar.core.*;
import java.nio.ByteBuffer;
import java.nio.FloatBuffer;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import org.json.JSONArray;

/** Appearance descriptors attached only to actual high-confidence ARCore metric points.
 * No JPEGs are saved; no synthetic depth or descriptor-only location. */
final class NaturalLandmarks {
 private static final int MAX=96;
 private static final int[][] PATTERN=new int[128][4];
 static {java.util.Random r=new java.util.Random(0x524f424fL);for(int[] p:PATTERN)for(int n=0;n<4;n++)p[n]=r.nextInt(19)-9;}
 private final MetricCorners corners=new MetricCorners();
 void depth(List<float[]> points,long t){corners.depth(points,t);}
 private long lastCloud=-1,lastFrame=-1;
 void reset(){corners.reset();lastCloud=-1;lastFrame=-1;}
 private static int sample(ByteBuffer b,Image.Plane p,int x,int y){return b.get(y*p.getRowStride()+x*p.getPixelStride())&255;}
 static String descriptor(ByteBuffer b,Image.Plane plane,int x,int y,double scale){
  double sum=0,sq=0;int n=0;
  for(int i=-8;i<=8;i+=4)for(int j=-8;j<=8;j+=4){int q=sample(b,plane,x+(int)Math.round(i*scale),y+(int)Math.round(j*scale));sum+=q;sq+=q*q;n++;}
  if(sq/n-(sum/n)*(sum/n)<100)return null;
  byte[] bits=new byte[16];
  for(int k=0;k<PATTERN.length;k++){int[] p=PATTERN[k];int a=sample(b,plane,x+(int)Math.round(p[0]*scale),y+(int)Math.round(p[1]*scale)),c=sample(b,plane,x+(int)Math.round(p[2]*scale),y+(int)Math.round(p[3]*scale));if(a<c)bits[k/8]|=(byte)(1<<(k%8));}
  StringBuilder s=new StringBuilder(32);for(byte v:bits){s.append(Character.forDigit((v&255)>>4,16));s.append(Character.forDigit(v&15,16));}return s.toString();
 }
 private record Candidate(float[] local,int x,int y,float confidence){}
 JSONArray capture(Frame f,Camera c,Pose worldToOrigin,Image image,long now){
  if(image==null||f.getTimestamp()==lastFrame)return null;
  try(PointCloud cloud=f.acquirePointCloud()){
   long ts=cloud.getTimestamp();boolean fresh=ts>lastCloud&&ts>0&&Math.abs(f.getTimestamp()-ts)<=250_000_000L;
   lastCloud=ts;lastFrame=f.getTimestamp();
   CameraIntrinsics in=c.getImageIntrinsics();float[] focal=in.getFocalLength(),principal=in.getPrincipalPoint();int[] dims=in.getImageDimensions();
   int w=image.getWidth(),h=image.getHeight();if(dims[0]<=0||dims[1]<=0||w<160||h<100)return null;
   double scale=Math.max(1,w/640.0),fx=focal[0]*w/dims[0],fy=focal[1]*h/dims[1],cx=principal[0]*w/dims[0],cy=principal[1]*h/dims[1];
   Pose inv=c.getPose().inverse();FloatBuffer b=cloud.getPoints();List<Candidate> list=new ArrayList<>();int margin=(int)Math.ceil(11*scale);
   for(int i=0;fresh&&i+3<b.limit();i+=4){
    float conf=b.get(i+3);if(conf<.65f)continue;
    float[] world={b.get(i),b.get(i+1),b.get(i+2)},pt=inv.transformPoint(world);
    if(pt[2]>-.35f||pt[2]<-5f)continue;
    int x=(int)Math.round(cx-fx*pt[0]/pt[2]),y=(int)Math.round(cy+fy*pt[1]/pt[2]);
    if(x<margin||x>=w-margin||y<margin||y>=h-margin)continue;
    float[] local=worldToOrigin.transformPoint(world);if(!Float.isFinite(local[0])||!Float.isFinite(local[1])||!Float.isFinite(local[2]))continue;
    list.add(new Candidate(local,x,y,conf));
   }
   list.sort(Comparator.comparingDouble(Candidate::confidence).reversed());
   JSONArray result=new JSONArray();List<Candidate> used=new ArrayList<>();Image.Plane plane=image.getPlanes()[0];ByteBuffer data=plane.getBuffer();double min=16*scale;
   for(Candidate p:list){if(result.length()>=MAX)break;boolean close=false;for(Candidate q:used)if(Math.hypot(p.x-q.x,p.y-q.y)<min){close=true;break;}if(close)continue;
    String d=descriptor(data,plane,p.x,p.y,scale);if(d==null)continue;used.add(p);result.put(new JSONArray().put(round(p.local[0])).put(round(p.local[1])).put(round(p.local[2])).put(d));
   }
   List<int[]> usedPixels=new ArrayList<>();
   for(Candidate q:used)usedPixels.add(new int[]{q.x,q.y});
   if(result.length()<MAX)corners.supplement(now,worldToOrigin.compose(c.getPose()),data,plane,w,h,fx,fy,cx,cy,scale,result,usedPixels);
   return result.length()>=12?result:null;
  }catch(Exception ignored){return null;}
 }
 private static double round(float x){return Math.round(x*1000)/1000.0;}
}
