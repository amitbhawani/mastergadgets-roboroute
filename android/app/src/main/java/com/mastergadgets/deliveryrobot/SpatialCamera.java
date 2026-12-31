package com.mastergadgets.deliveryrobot;

import android.graphics.ImageFormat;
import android.graphics.YuvImage;
import android.graphics.Rect;
import android.media.Image;
import android.opengl.GLES11Ext;
import android.opengl.GLES20;
import android.opengl.GLSurfaceView;
import com.google.ar.core.*;
import com.google.ar.core.exceptions.NotYetAvailableException;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import javax.microedition.khronos.egl.EGLConfig;
import javax.microedition.khronos.opengles.GL10;
import org.json.*;

/** The only camera owner. ARCore pose + fresh confidence-filtered Raw Depth + camera JPEG. */
final class SpatialCamera implements GLSurfaceView.Renderer {
 interface Preview {void show(byte[] jpeg);}
 private final RobotLink robot;private final Preview preview;
 private volatile Session session;
 private volatile double mountHeight=.25;
 private int texture=-1;private long lastPreview=0,lastDepthAt=0,lastDepthTs=-1,depthId=0,lastFrameTs=-1,lastFloorScanAt=0,lastLumaAt=0;
 private Float floorY=null;
 private Anchor origin;
 SpatialCamera(RobotLink robot,Preview preview){this.robot=robot;this.preview=preview;}
 void configure(Session s,double height){if(origin!=null){try{origin.detach();}catch(Exception ignored){}origin=null;}session=s;mountHeight=height;floorY=null;lastDepthTs=-1;lastFrameTs=-1;lastDepthAt=0;lastFloorScanAt=0;lastLumaAt=0;}
 @Override public void onSurfaceCreated(GL10 gl,EGLConfig config){int[] t=new int[1];GLES20.glGenTextures(1,t,0);texture=t[0];GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES,texture);GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES,GLES20.GL_TEXTURE_MIN_FILTER,GLES20.GL_LINEAR);GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES,GLES20.GL_TEXTURE_MAG_FILTER,GLES20.GL_LINEAR);}
 @Override public void onSurfaceChanged(GL10 gl,int width,int height){GLES20.glViewport(0,0,width,height);}
 @Override public void onDrawFrame(GL10 gl){
  GLES20.glClearColor(0,0,0,1);GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
  Session s=session;if(s==null||texture<0)return;
  try{
   s.setCameraTextureName(texture);Frame f=s.update();long t=RobotLink.now();
   if(f.getTimestamp()==0||f.getTimestamp()==lastFrameTs)return;lastFrameTs=f.getTimestamp();
   Camera c=f.getCamera();
   boolean show=robot.previewRequested()&&t-lastPreview>=400;
   if(show||t-lastLumaAt>=1000){try(Image image=f.acquireCameraImage()){
    if(t-lastLumaAt>=1000){lastLumaAt=t;int luma=sceneLuma(image);if(luma>=0)robot.sceneLuma(luma,t);}
    if(show){lastPreview=t;byte[] jpg=toJpeg(image);if(jpg!=null){robot.jpeg(jpg);preview.show(jpg);}}
   }catch(NotYetAvailableException ignored){}}
   if(c.getTrackingState()!=TrackingState.TRACKING){robot.trackingLost();return;}
   // ARCore world coordinates may change between frames. All pose, floor,
   // and depth coordinates must be relative to a single tracked anchor.
   Pose worldCamera=c.getPose();
   if(origin==null)origin=s.createAnchor(Pose.makeTranslation(worldCamera.tx(),worldCamera.ty(),worldCamera.tz()));
   if(origin.getTrackingState()!=TrackingState.TRACKING){robot.trackingLost();return;}
   Pose worldToOrigin=origin.getPose().inverse();
   Pose p=worldToOrigin.compose(worldCamera);float[] forward=p.rotateVector(new float[]{0,0,-1});
   if(Math.hypot(forward[0],forward[2])<.65){robot.trackingLost();return;}
   if(floorY!=null&&Math.abs(p.ty()-floorY-mountHeight)>.14){robot.trackingLost();return;}
   robot.setPose(new RobotLink.PoseSample(p.tx(),p.tz(),Math.atan2(forward[2],forward[0]),t));
   if(t-lastDepthAt>=180)updateDepth(s,f,c,p,worldToOrigin,t);

  }catch(Exception e){robot.trackingLost();}
 }
 private void updateDepth(Session s,Frame f,Camera c,Pose pose,Pose worldToOrigin,long now){
  boolean supported=s.isDepthModeSupported(Config.DepthMode.AUTOMATIC);robot.setDepthSupported(supported);if(!supported){robot.depthState("unsupported");return;}
  // Select a tracked horizontal upward-facing plane close to the physically measured camera height.
  // A countertop/table cannot be treated as floor if its height disagrees with the mounting measurement.
  if(floorY==null){if(now-lastFloorScanAt<250)return;lastFloorScanAt=now;double min=.10;Float best=null;for(Plane plane:s.getAllTrackables(Plane.class)){
    if(plane.getTrackingState()!=TrackingState.TRACKING||plane.getType()!=Plane.Type.HORIZONTAL_UPWARD_FACING||plane.getSubsumedBy()!=null||plane.getExtentX()<.35||plane.getExtentZ()<.35)continue;
    float py=worldToOrigin.compose(plane.getCenterPose()).ty();double err=Math.abs(pose.ty()-py-mountHeight);if(err<min){min=err;best=py;}
   }if(best!=null)floorY=best;
  }
  if(floorY==null){robot.depthState("floor-not-recognized");return;}
  try(Image d=f.acquireRawDepthImage16Bits();Image conf=f.acquireRawDepthConfidenceImage()){
   // A reprojected old depth image or duplicate timestamp does not refresh the watchdog.
   if(d.getTimestamp()!=f.getTimestamp()||d.getTimestamp()==lastDepthTs||d.getTimestamp()!=conf.getTimestamp()){if(now-lastDepthAt>1600)robot.depthState("waiting-fresh-depth");return;}
   lastDepthTs=d.getTimestamp();
   int w=d.getWidth(),h=d.getHeight();if(conf.getWidth()!=w||conf.getHeight()!=h||w<4||h<4)return;
   CameraIntrinsics in=c.getTextureIntrinsics();float[] focal=in.getFocalLength(),principal=in.getPrincipalPoint();int[] dims=in.getImageDimensions();
   double fx=focal[0]*w/dims[0],fy=focal[1]*h/dims[1],cx=principal[0]*w/dims[0],cy=principal[1]*h/dims[1];
   if(fx<=0||fy<=0)return;
   Image.Plane dp=d.getPlanes()[0],cp=conf.getPlanes()[0];
   ByteBuffer db=dp.getBuffer().duplicate().order(ByteOrder.LITTLE_ENDIAN),cb=cp.getBuffer().duplicate();
   int stride=Math.max(1,(int)Math.ceil(Math.sqrt(w*h/2200.0))),floorCount=0;
   JSONArray points=new JSONArray();
   for(int y=0;y<h;y+=stride)for(int x=0;x<w;x+=stride){
    int di=y*dp.getRowStride()+x*dp.getPixelStride(),ci=y*cp.getRowStride()+x*cp.getPixelStride();if(di+1>=db.limit()||ci>=cb.limit())continue;
    int confidence=cb.get(ci)&255;int mm=db.getShort(di)&65535;if(confidence<145||mm<180||mm>4000)continue;
    float z=mm*.001f;float[] world=pose.transformPoint(new float[]{(float)((x-cx)*z/fx),(float)(-(y-cy)*z/fy),-z});
    double relative=world[1]-floorY;String kind;
    if(Math.abs(relative)<=.035){kind="floor";floorCount++;}else if(relative>=.06&&relative<=1.1){kind="obstacle";}else continue;
    if(!Float.isFinite(world[0])||!Float.isFinite(world[2]))continue;
    points.put(new JSONArray().put(Math.round(world[0]*100)/100.0).put(Math.round(world[2]*100)/100.0).put(kind));
   }
   if(points.length()>=20&&floorCount>=8){robot.setDepth(new RobotLink.DepthSample(++depthId,now,points));lastDepthAt=now;robot.depthState("ready");}else robot.depthState("sparse-depth");
  }catch(NotYetAvailableException ignored){if(now-lastDepthAt>1600)robot.depthState("waiting-fresh-depth");}catch(Exception ignored){robot.depthState("depth-error");}
 }
 private static int sceneLuma(Image image){
  try{Image.Plane y=image.getPlanes()[0];ByteBuffer b=y.getBuffer();long sum=0;int n=0,w=image.getWidth(),h=image.getHeight();
   for(int row=h/4;row<3*h/4;row+=Math.max(1,h/12))for(int col=w/8;col<7*w/8;col+=Math.max(1,w/14)){
    int i=row*y.getRowStride()+col*y.getPixelStride();if(i<b.limit()){sum+=b.get(i)&255;n++;}
   }return n>0?(int)(sum/n):-1;
  }catch(Exception e){return -1;}
 }
 private static byte[] toJpeg(Image src){
  try{if(src.getFormat()!=ImageFormat.YUV_420_888)return null;int w=src.getWidth(),h=src.getHeight();if(w<2||h<2||w%2!=0||h%2!=0)return null;
   byte[] nv=new byte[w*h*3/2];Image.Plane[] planes=src.getPlanes();
   ByteBuffer yb=planes[0].getBuffer(),ub=planes[1].getBuffer(),vb=planes[2].getBuffer();
   for(int y=0;y<h;y++)for(int x=0;x<w;x++)nv[y*w+x]=yb.get(y*planes[0].getRowStride()+x*planes[0].getPixelStride());
   int i=w*h;for(int y=0;y<h/2;y++)for(int x=0;x<w/2;x++){
    nv[i++]=vb.get(y*planes[2].getRowStride()+x*planes[2].getPixelStride());nv[i++]=ub.get(y*planes[1].getRowStride()+x*planes[1].getPixelStride());}
   ByteArrayOutputStream out=new ByteArrayOutputStream();YuvImage ni=new YuvImage(nv,ImageFormat.NV21,w,h,null);if(!ni.compressToJpeg(new Rect(0,0,w,h),50,out))return null;return out.toByteArray();
  }catch(RuntimeException e){return null;}
 }
}
