package com.mastergadgets.deliveryrobot;

import com.google.ar.core.Camera;
import com.google.ar.core.Frame;
import com.google.ar.core.PointCloud;
import com.google.ar.core.Pose;
import org.json.JSONArray;
import org.json.JSONObject;
import java.nio.FloatBuffer;

/** Read-only snapshots of the AR camera. Never supply a drive pose or floor. */
final class SurveyCamera {
 private long previous=-1,lastAt=-1;
 private final RobotLink link;
 SurveyCamera(RobotLink r){link=r;}
 void observe(Frame frame,Camera c,double height,long t){
  Pose p=c.getPose();
  float[] dir=p.rotateVector(new float[]{0,0,-1});
  if(Math.hypot(dir[0],dir[2])<.65){link.clearSurveyCamera();return;}
  link.surveyPose=new RobotLink.PoseSample(p.tx(),p.tz(),Math.atan2(dir[2],dir[0]),t);
  if(t-lastAt<320)return;
  lastAt=t;
  try(PointCloud cloud=frame.acquirePointCloud()){
   long stamp=cloud.getTimestamp();
   if(stamp<=previous||stamp<=0||Math.abs(stamp-frame.getTimestamp())>500_000_000L)return;
   previous=stamp;
   FloatBuffer points=cloud.getPoints();
   JSONArray out=new JSONArray();
   int step=4*Math.max(1,points.remaining()/(4*450));
   for(int i=points.position();i+3<points.limit()&&out.length()<450;i+=step){
    float x=points.get(i),y=points.get(i+1),z=points.get(i+2),quality=points.get(i+3);
    double h=y-p.ty()+height;
    if(!Float.isFinite(x)||!Double.isFinite(h)||!Float.isFinite(z)||!Float.isFinite(quality)||quality<.5f||quality>1||h<-.22||h>3.5||Math.hypot(x-p.tx(),z-p.tz())>5)continue;
    out.put(new JSONArray().put(Math.round(x*100)).put(Math.round(h*100)).put(Math.round(z*100)).put(Math.round(quality*100)));
   }
   if(out.length()>0)link.surveyCloud=new RobotLink.DepthSample(stamp,t,out);
  }catch(Exception ignored){/* Pose stream is independent of missing point clouds. */}
 }
}
