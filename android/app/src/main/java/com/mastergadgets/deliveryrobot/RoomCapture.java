package com.mastergadgets.deliveryrobot;

import android.media.Image;
import com.google.ar.core.Camera;
import com.google.ar.core.CameraIntrinsics;
import com.google.ar.core.Frame;
import com.google.ar.core.Pose;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import org.json.JSONArray;

/** Appearance only. Full depth is interpolated. Never submit it to the drive grid. */
final class RoomCapture {
 private long previous=-1;
 private static int clip(int n){return Math.min(255,Math.max(0,n));}
 private static int sample(Image.Plane p,ByteBuffer b,int x,int y){
  return b.get(b.position()+y*p.getRowStride()+x*p.getPixelStride())&255;
 }
 private static int rgb(Image.Plane[] p,ByteBuffer[] b,int x,int y){
  int l=298*(sample(p[0],b[0],x,y)-16),u=sample(p[1],b[1],x/2,y/2)-128,v=sample(p[2],b[2],x/2,y/2)-128;
  return (clip((l+409*v+128)>>8)<<16)|(clip((l-100*u-208*v+128)>>8)<<8)|clip((l+516*u+128)>>8);
 }
 JSONArray capture(Frame f,Camera c,Pose localCamera,Image image,double floor){
  if(image.getTimestamp()!=f.getTimestamp()||image.getPlanes().length!=3)return null;
  try(Image d=f.acquireDepthImage16Bits()){
   long ts=d.getTimestamp();
   if(ts<=previous||ts<=0||ts>f.getTimestamp()||f.getTimestamp()-ts>100_000_000L)return null;
   previous=ts;
   CameraIntrinsics ti=c.getTextureIntrinsics(),ii=c.getImageIntrinsics();
   int[] size=ti.getImageDimensions(),cpu=ii.getImageDimensions();
   float[] fc=ti.getFocalLength(),pc=ti.getPrincipalPoint(),fi=ii.getFocalLength(),pi=ii.getPrincipalPoint();
   if(cpu[0]!=image.getWidth()||cpu[1]!=image.getHeight()||fc[0]<=0||fc[1]<=0)return null;
   Image.Plane dp=d.getPlanes()[0];ByteBuffer data=dp.getBuffer().duplicate().order(ByteOrder.LITTLE_ENDIAN);
   Image.Plane[] planes=image.getPlanes();ByteBuffer[] colors={planes[0].getBuffer(),planes[1].getBuffer(),planes[2].getBuffer()};
   int w=d.getWidth(),h=d.getHeight(),step=Math.max(1,(int)Math.ceil(Math.sqrt(w*h/1152.0)));
   JSONArray points=new JSONArray();
   for(int y=step/2;y<h&&points.length()<1200;y+=step)for(int x=step/2;x<w&&points.length()<1200;x+=step){
    int mm=data.getShort(data.position()+y*dp.getRowStride()+x*dp.getPixelStride())&65535;
    if(mm<300||mm>4700)continue;
    float u=((x+.5f)*size[0]/w-.5f-pc[0])/fc[0],v=((y+.5f)*size[1]/h-.5f-pc[1])/fc[1];
    int col=Math.round(u*fi[0]+pi[0]),row=Math.round(v*fi[1]+pi[1]);
    if(col<0||row<0||col>=cpu[0]||row>=cpu[1])continue;
    float z=.001f*mm;float[] q=localCamera.transformPoint(new float[]{u*z,-v*z,-z});
    double height=q[1]-floor;
    if(!Double.isFinite(height)||height<-.25||height>3.5||!Float.isFinite(q[0])||!Float.isFinite(q[2]))continue;
    points.put(new JSONArray().put(Math.round(q[0]*100)).put(Math.round(height*100)).put(Math.round(q[2]*100)).put(rgb(planes,colors,col,row)));
   }
   return points.length()>=24?points:null;
  }catch(Exception unavailable){return null;}
 }
}
