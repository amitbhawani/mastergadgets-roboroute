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
import java.util.ArrayList;
import java.util.List;
import javax.microedition.khronos.egl.EGLConfig;
import javax.microedition.khronos.opengles.GL10;
import org.json.*;

/** The only camera owner. ARCore pose + fresh confidence-filtered Raw Depth + camera JPEG. */
final class SpatialCamera implements GLSurfaceView.Renderer {
 interface Preview {void show(byte[] jpeg);}
 private final RobotLink robot;private final Preview preview;
 private volatile Session session;
 private volatile double mountHeight=.25;
 private int texture=-1;private long lastPreview=0,lastDepthAt=0,depthId=0,lastFrameTs=-1,lastFloorScanAt=0,lastLumaAt=0;
 private Float floorY=null;
 private final RollingAnchors<Anchor,Pose> references=new RollingAnchors<>(new RollingAnchors.Adapter<Anchor,Pose>(){
  public Anchor createNear(Pose camera){return session.createAnchor(Pose.makeTranslation(camera.tx(),camera.ty(),camera.tz()));}
  public RollingAnchors.State state(Anchor anchor){return RollingAnchors.State.valueOf(anchor.getTrackingState().name());}
  public Pose pose(Anchor anchor){return anchor.getPose();}
  public Pose identity(){return Pose.IDENTITY;}
  public Pose compose(Pose a,Pose b){return a.compose(b);}
  public Pose inverse(Pose a){return a.inverse();}
  public double distance(Pose a,Pose b){return Math.sqrt(Math.pow(a.tx()-b.tx(),2)+Math.pow(a.ty()-b.ty(),2)+Math.pow(a.tz()-b.tz(),2));}
  public double angle(Pose a,Pose b){float[] x=a.getRotationQuaternion(),y=b.getRotationQuaternion();double dot=0;for(int i=0;i<4;i++)dot+=x[i]*y[i];return 2*Math.acos(Math.min(1,Math.abs(dot)));}
  public void detach(Anchor anchor){anchor.detach();}
 });
 private final NaturalLandmarks naturalLandmarks=new NaturalLandmarks();private long lastVisualAt=0,visualId=0,lastSpatialAt=0,spatialId=0;
 private final HomeLandmark landmark=new HomeLandmark();
 private boolean persistentMode;
 private Plane floorPlane;
 private SurveyCamera survey;private long lostSince=-1,lastRestart=-10000;
 private boolean depthEnabled,fullDepth;private RoomCapture room=new RoomCapture();private long lastRoomAt=0,roomId=0;
 private DepthFrames depthFrames=new DepthFrames();
 private final FloorStability floorStability=new FloorStability();
 private boolean floorRecheck=false;
 private final RawFloorEvidence rawFloorEvidence=new RawFloorEvidence();
 private final RawFloorEvidence probeFloor=new RawFloorEvidence();
 private long probeId=0, lastProbeTs=-1, lastProbeAt=0;
 SpatialCamera(RobotLink robot,Preview preview){this.robot=robot;this.preview=preview;}
 void configure(Session s,double height,boolean persistent){survey=new SurveyCamera(robot);robot.clearSurveyCamera();lostSince=-1;lastRestart=-10000;naturalLandmarks.reset();robot.clearVisualKeyframe();lastVisualAt=0;lastSpatialAt=0;landmark.reset();persistentMode=persistent;references.reset();session=s;mountHeight=height;floorY=null;floorPlane=null;floorRecheck=false;floorStability.reset();rawFloorEvidence.reset();probeFloor.reset();lastProbeTs=-1;lastProbeAt=0;robot.clearLocalizationProbe();robot.floorSource("waiting");room=new RoomCapture();lastRoomAt=0;fullDepth=s!=null&&s.getConfig().getDepthMode()==Config.DepthMode.AUTOMATIC;depthEnabled=s!=null&&s.getConfig().getDepthMode()!=Config.DepthMode.DISABLED;depthFrames=new DepthFrames();robot.depthDiagnostics(depthFrames.counts());lastFrameTs=-1;lastDepthAt=0;lastFloorScanAt=0;lastLumaAt=0;}
 @Override public void onSurfaceCreated(GL10 gl,EGLConfig config){int[] t=new int[1];GLES20.glGenTextures(1,t,0);texture=t[0];GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES,texture);GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES,GLES20.GL_TEXTURE_MIN_FILTER,GLES20.GL_LINEAR);GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES,GLES20.GL_TEXTURE_MAG_FILTER,GLES20.GL_LINEAR);}
 @Override public void onSurfaceChanged(GL10 gl,int width,int height){GLES20.glViewport(0,0,width,height);}
 @Override public void onDrawFrame(GL10 gl){
  GLES20.glClearColor(0,0,0,1);GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
  Session s=session;if(s==null||texture<0)return;
  try{
   s.setCameraTextureName(texture);Frame f=s.update();long t=RobotLink.now();
   if(f.getTimestamp()==0||f.getTimestamp()==lastFrameTs)return;lastFrameTs=f.getTimestamp();
   Camera c=f.getCamera();
   // Capture pose and depth before JPEG work. A camera preview must not delay navigation samples.
   Pose visualOrigin=null;RobotLink.PoseSample visualPose=null;
   try{
    if(c.getTrackingState()!=TrackingState.TRACKING){robot.clearSurveyCamera();robot.clearLocalizationProbe();probeFloor.reset();robot.trackingLost("camera-"+c.getTrackingFailureReason().name().toLowerCase(java.util.Locale.ROOT));return;}
    Pose worldCamera=c.getPose();
    if(persistentMode)survey.observe(f,c,mountHeight,t);
    // Maintain overlapping, verified local references; do not freeze the
    // entire room map when the first Home anchor is no longer tracked.
    Pose worldToOrigin=references.update(worldCamera,t);
    if(worldToOrigin==null){robot.clearLocalizationProbe();probeFloor.reset();String why=references.loss();if(persistentMode)robot.landmarkState("anchor-stopped".equals(why)?"local-anchor-lost":"local-waiting");robot.trackingLost(why);
     if(lostSince<0)lostSince=t;
     // After a long gap the previous references cannot be safely re-used.
     // Restart *only* while parked. New identity forces a fresh map match.
     if(persistentMode&&t-lostSince>=2200&&t-lastRestart>=12000&&robot.stoppedForRecovery()){
      lastRestart=t;lostSince=-1;references.reset();floorY=null;floorPlane=null;
      // A fresh coordinate frame must not inherit points or confidence from the lost frame.
      floorRecheck=false;rawFloorEvidence.reset();floorStability.reset();naturalLandmarks.reset();
      room=new RoomCapture();survey=new SurveyCamera(robot);probeFloor.reset();
      lastProbeTs=-1;lastProbeAt=lastRoomAt=lastDepthAt=lastSpatialAt=lastVisualAt=0;
      depthFrames=new DepthFrames();robot.depthDiagnostics(depthFrames.counts());
      robot.newSession(true);robot.setDepthSupported(depthEnabled);
     }
     return;}
    lostSince=-1;
    if(persistentMode)robot.landmarkState("local-tracking");
    Pose p=worldToOrigin.compose(worldCamera);float[] forward=p.rotateVector(new float[]{0,0,-1});
    if(Math.hypot(forward[0],forward[2])<.65){robot.trackingLost("camera-angle");return;}
    // ARCore visual-inertial pose is independent of the floor plane. A
    // reflected/missing floor must never erase a valid home-frame position.
    // Actual loss of every aligned reference still invokes trackingLost above.
    visualOrigin=worldToOrigin;visualPose=new RobotLink.PoseSample(p.tx(),p.tz(),Math.atan2(forward[2],forward[0]),t);robot.setPose(visualPose);
    Plane original=trackedParent(floorPlane);
    if(original!=null&&floorY!=null){
     float py=worldToOrigin.compose(original.getCenterPose()).ty();
     if(Math.abs(py-floorY)<=.08&&Math.abs(p.ty()-py-mountHeight)<=.10){floorPlane=original;floorY=py;}
    }
    boolean mismatch=floorY!=null&&Math.abs(p.ty()-floorY-mountHeight)>.14;
    if(mismatch||floorRecheck){
     Plane replacement=null;
     if(original!=null&&floorMatches(original,p,worldToOrigin))replacement=original;
     else replacement=findFloor(s,p,worldToOrigin,floorRecheck?null:floorY);
     Float py=replacement==null?null:worldToOrigin.compose(replacement.getCenterPose()).ty();
     robot.depthUnavailable(replacement==null?"floor-not-recognized":"floor-recovering");
     if(py!=null&&floorStability.observe(replacement,py,p.tx(),p.ty(),p.tz(),t,robot.floorRecoveryStationary())){
      floorPlane=replacement;floorY=py;floorRecheck=false;floorStability.reset();rawFloorEvidence.reset();robot.floorSource("tracked-plane");lastDepthAt=0;robot.depthCounts(0,0);
     }else if(py==null){floorStability.reset();updateDepth(s,f,c,p,worldToOrigin,t,true);}
     return;
    }
    floorStability.reset();
    // Raw depth is only new on some camera frames. Poll each distinct frame;
    // skipping 180 ms before acquisition could miss the exact new-depth frame.
    updateDepth(s,f,c,p,worldToOrigin,t,false);
   }finally{previewFrame(f,c,t,visualOrigin,visualPose);}
  }catch(Exception e){robot.trackingLost("camera-exception");}
 }
 private void previewFrame(Frame f,Camera c,long t,Pose origin,RobotLink.PoseSample pose){
  boolean show=robot.previewRequested()&&t-lastPreview>=500;
  boolean learn=persistentMode&&origin!=null&&pose!=null&&t-lastVisualAt>=450;
  boolean capture=fullDepth&&persistentMode&&origin!=null&&pose!=null&&t-lastRoomAt>=450;
  if(!capture&&!show&&!learn&&t-lastLumaAt<1000)return;
  try(Image image=f.acquireCameraImage()){
   if(t-lastLumaAt>=1000){lastLumaAt=t;int luma=sceneLuma(image);if(luma>=0)robot.sceneLuma(luma,t);}
   if(learn){lastVisualAt=t;JSONArray features=naturalLandmarks.capture(f,c,origin,image,t);if(features!=null)robot.setVisualKeyframe(new RobotLink.VisualKeyframe(++visualId,t,pose,features));}
   if(capture){
    lastRoomAt=t;
    Pose local=origin.compose(c.getPose());
    double floor=floorY==null?local.ty()-mountHeight:floorY;
    JSONArray scan=room.capture(f,c,local,image,floor);
    if(scan!=null)robot.setRoom(new RobotLink.DepthSample(++roomId,t,scan));
   }
   if(show){lastPreview=t;byte[] jpg=toJpeg(image);if(jpg!=null){robot.jpeg(jpg);preview.show(jpg);}}
  }catch(NotYetAvailableException ignored){}catch(RuntimeException ignored){/* Preview failure is not tracking failure. */}
 }
 // Called only on the GL thread after the operator confirms actual floor
 // and camera measurement. Recheck does not reset the AR session/image anchor.
 void recheckFloor(double height){robot.clearLocalizationProbe();probeFloor.reset();mountHeight=height;floorRecheck=true;floorStability.reset();rawFloorEvidence.reset();robot.floorSource("waiting");robot.depthUnavailable("floor-recovering");}
 private static Plane trackedParent(Plane p){if(p==null)return null;while(p.getSubsumedBy()!=null)p=p.getSubsumedBy();return p.getTrackingState()==TrackingState.TRACKING?p:null;}
 private boolean floorMatches(Plane plane,Pose pose,Pose worldToOrigin){return plane!=null&&plane.getTrackingState()==TrackingState.TRACKING&&plane.getType()==Plane.Type.HORIZONTAL_UPWARD_FACING&&plane.getSubsumedBy()==null&&plane.getExtentX()>=.35&&plane.getExtentZ()>=.35&&Math.abs(pose.ty()-worldToOrigin.compose(plane.getCenterPose()).ty()-mountHeight)<.10;}
 private Plane findFloor(Session s,Pose pose,Pose worldToOrigin,Float mappedY){double min=.10;Plane best=null;for(Plane plane:s.getAllTrackables(Plane.class)){if(!floorMatches(plane,pose,worldToOrigin))continue;float py=worldToOrigin.compose(plane.getCenterPose()).ty();if(mappedY!=null&&Math.abs(py-mappedY)>.08)continue;double err=Math.abs(pose.ty()-py-mountHeight);if(err<min){min=err;best=plane;}}return best;}
 // Read-only, unanchored scan: never feeds setPose, setDepth or drive permission.
 private void localizationProbe(List<float[]> measured,Pose p,long now) throws org.json.JSONException{
  if(!persistentMode||!robot.floorRecoveryStationary()){probeFloor.reset();robot.clearLocalizationProbe();return;}
  if(now-lastProbeAt<300)return;lastProbeAt=now;
  float[] forward=p.rotateVector(new float[]{0,0,-1});
  if(Math.hypot(forward[0],forward[2])<.65){probeFloor.reset();robot.clearLocalizationProbe();return;}
  Double fy=RawFloorEvidence.candidate(measured,p.ty()-mountHeight);
  if(fy==null||floorY==null||Math.abs(fy-floorY)>.08||!probeFloor.observe(fy,p.tx(),p.ty(),p.tz(),now,true)){robot.clearLocalizationProbe();return;}
  double yaw=Math.atan2(forward[2],forward[0]),cos=Math.cos(yaw),sin=Math.sin(yaw);
  JSONArray pts=new JSONArray();java.util.HashMap<String,JSONArray> bins=new java.util.HashMap<>();
  for(float[] w:measured){
   double height=w[1]-fy;String kind=Math.abs(height)<=.035?"floor":height>=.06&&height<=1.1?"obstacle":null;
   if(kind==null)continue;double dx=w[0]-p.tx(),dz=w[2]-p.tz(),x=cos*dx+sin*dz,z=-sin*dx+cos*dz;
   if(x<.12||Math.hypot(x,z)>4)continue;
   String key=(int)Math.floor(x/.15)+","+(int)Math.floor(z/.15);
   if(!bins.containsKey(key)||kind.equals("obstacle"))bins.put(key,new JSONArray().put(x).put(z).put(kind));
  }
  for(JSONArray q:bins.values())pts.put(q);
  if(pts.length()>=22&&pts.length()<=2200)robot.setLocalizationProbe(new RobotLink.LocalizationProbe(++probeId,now,new RobotLink.PoseSample(p.tx(),p.tz(),yaw,now),pts));else robot.clearLocalizationProbe();
 }
 private List<float[]> readDepthPoints(Image d,Image conf,Camera c,Pose pose){
  int w=d.getWidth(),h=d.getHeight();if(conf.getWidth()!=w||conf.getHeight()!=h||w<4||h<4)throw new IllegalArgumentException("Depth dimensions");
  CameraIntrinsics in=c.getTextureIntrinsics();float[] focal=in.getFocalLength(),principal=in.getPrincipalPoint();int[] dims=in.getImageDimensions();
  double fx=focal[0]*w/dims[0],fy=focal[1]*h/dims[1],cx=principal[0]*w/dims[0],cy=principal[1]*h/dims[1];if(fx<=0||fy<=0)throw new IllegalArgumentException("Depth intrinsics");
  Image.Plane dp=d.getPlanes()[0],cp=conf.getPlanes()[0];ByteBuffer db=dp.getBuffer().duplicate().order(ByteOrder.LITTLE_ENDIAN),cb=cp.getBuffer().duplicate();
  // Raw depth is sparse. Probe every pixel before spatial decimation. Keep
  // the highest confidence observation per tile instead of a fixed lattice.
  int tile=Math.max(1,(int)Math.ceil(Math.sqrt(w*h/2200.0))),columns=(w+tile-1)/tile;
  int[] best=new int[columns*((h+tile-1)/tile)];java.util.Arrays.fill(best,-1);
  int confident=0;List<float[]> measured=new ArrayList<>();
  int stride=1;
  for(int y=0;y<h;y+=stride)for(int x=0;x<w;x+=stride){
   int di=y*dp.getRowStride()+x*dp.getPixelStride(),ci=y*cp.getRowStride()+x*cp.getPixelStride();if(di+1>=db.limit()||ci>=cb.limit())continue;
   int confidence=cb.get(ci)&255,mm=db.getShort(di)&65535;if(confidence<145||mm<180||mm>4000)continue;
   int k=(y/tile)*columns+x/tile;confident++;
   if(best[k]<0||confidence>(cb.get((best[k]/w)*cp.getRowStride()+(best[k]%w)*cp.getPixelStride())&255))best[k]=y*w+x;
  }
  depthFrames.confident=confident;
  for(int pixel:best){
   if(pixel<0)continue;
   int x=pixel%w,y=pixel/w,mm=db.getShort(y*dp.getRowStride()+x*dp.getPixelStride())&65535;
   float z=mm*.001f;float[] world=pose.transformPoint(new float[]{(float)((x-cx)*z/fx),(float)(-(y-cy)*z/fy),-z});
   if(Float.isFinite(world[0])&&Float.isFinite(world[1])&&Float.isFinite(world[2]))measured.add(world);
  }
  return measured;
 }
 private void updateDepth(Session s,Frame f,Camera c,Pose pose,Pose worldToOrigin,long now,boolean recoverFloor){
  if(!depthEnabled){robot.depthState("unsupported");return;}
  // Select a tracked horizontal upward-facing plane close to the physically measured camera height.
  // A countertop/table cannot be treated as floor if its height disagrees with the mounting measurement.
  if(floorY==null&&!recoverFloor&&now-lastFloorScanAt>=250){lastFloorScanAt=now;Plane best=findFloor(s,pose,worldToOrigin,null);if(best!=null){floorY=worldToOrigin.compose(best.getCenterPose()).ty();floorPlane=best;robot.floorSource("tracked-plane");}}
  depthFrames.attempts++;
  try(Image d=f.acquireRawDepthImage16Bits();Image conf=f.acquireRawDepthConfidenceImage()){
   long age=depthFrames.ageMillis(f.getTimestamp(),d.getTimestamp());
   if(age<0){if(now-lastDepthAt>1600)robot.depthState("waiting-fresh-depth");return;}
   now-=age;
   int floorCount=0;JSONArray points=new JSONArray();List<float[]> measured=readDepthPoints(d,conf,c,pose);
   if(persistentMode)naturalLandmarks.depth(measured,now);
   // Height-relative room geometry can arrive before a reliable navigation plane.
   if(persistentMode&&now-lastSpatialAt>=800){
    lastSpatialAt=now;JSONArray xyz=new JSONArray();int step=Math.max(1,(measured.size()+899)/900);
    for(int j=0;j<measured.size();j+=step){float[] w=measured.get(j);double h=w[1]-(floorY==null||recoverFloor?pose.ty()-mountHeight:floorY);if(h<-.3||h>3.5)continue;xyz.put(new JSONArray().put(Math.round(w[0]*100)/100.0).put(Math.round(h*100)/100.0).put(Math.round(w[2]*100)/100.0));}
    if(xyz.length()>=12)robot.setSpatialSample(new RobotLink.DepthSample(++spatialId,now,xyz));
   }

   if(floorY==null||recoverFloor){
    Double candidate=RawFloorEvidence.candidate(measured,pose.ty()-mountHeight);
    if(candidate!=null&&floorY!=null&&!floorRecheck&&Math.abs(candidate-floorY)>.08)candidate=null;
    if(!rawFloorEvidence.observe(candidate,pose.tx(),pose.ty(),pose.tz(),now,robot.floorRecoveryStationary())){depthFrames.waitingFloor++;robot.depthUnavailable(candidate==null?"floor-not-recognized":"floor-recovering");return;}
    floorY=candidate.floatValue();floorPlane=null;floorRecheck=false;rawFloorEvidence.reset();robot.floorSource("measured-raw-depth");
   }
   localizationProbe(measured,pose,now);
   for(float[] world:measured){
    double relative=world[1]-floorY;String kind;
    if(Math.abs(relative)<=.035){kind="floor";floorCount++;}else if(relative<=-.06||relative>=.06&&relative<=1.1){kind="obstacle";}else continue;
    if(!Float.isFinite(world[0])||!Float.isFinite(world[2]))continue;
    points.put(new JSONArray().put(Math.round(world[0]*100)/100.0).put(Math.round(world[2]*100)/100.0).put(kind));
   }
   robot.depthCounts(points.length(),floorCount);
   if(points.length()>=20&&floorCount>=8){robot.setDepth(new RobotLink.DepthSample(++depthId,now,points));lastDepthAt=now;depthFrames.ready++;robot.depthState("ready");}else{depthFrames.sparse++;robot.depthState("sparse-depth");}
  }catch(NotYetAvailableException ignored){depthFrames.unavailable++;if(now-lastDepthAt>1600)robot.depthState("waiting-fresh-depth");}catch(Exception ignored){depthFrames.errors++;robot.depthState("depth-error");}finally{robot.depthDiagnostics(depthFrames.counts());}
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
   int scale=Math.max(1,(w+639)/640),ow=(w/scale)&~1,oh=(h/scale)&~1;if(ow<2||oh<2)return null;
   byte[] nv=new byte[ow*oh*3/2];Image.Plane[] planes=src.getPlanes();ByteBuffer yb=planes[0].getBuffer(),ub=planes[1].getBuffer(),vb=planes[2].getBuffer();
   for(int y=0;y<oh;y++)for(int x=0;x<ow;x++)nv[y*ow+x]=yb.get(y*scale*planes[0].getRowStride()+x*scale*planes[0].getPixelStride());
   int i=ow*oh;for(int y=0;y<oh/2;y++)for(int x=0;x<ow/2;x++){
    nv[i++]=vb.get(y*scale*planes[2].getRowStride()+x*scale*planes[2].getPixelStride());nv[i++]=ub.get(y*scale*planes[1].getRowStride()+x*scale*planes[1].getPixelStride());
   }
   ByteArrayOutputStream out=new ByteArrayOutputStream();YuvImage ni=new YuvImage(nv,ImageFormat.NV21,ow,oh,null);if(!ni.compressToJpeg(new Rect(0,0,ow,oh),55,out))return null;return out.toByteArray();
  }catch(RuntimeException e){return null;}
 }
}
