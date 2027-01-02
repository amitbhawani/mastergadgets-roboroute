package com.mastergadgets.deliveryrobot;

import android.os.SystemClock;
import android.media.AudioManager;
import android.media.ToneGenerator;
import com.hoho.android.usbserial.driver.UsbSerialPort;
import org.json.*;
import okhttp3.*;
import java.util.*;
import java.util.concurrent.*;
import java.nio.charset.StandardCharsets;

/** Only this single executor writes to USB. Phone does not trust the Mac to stop on network loss. */
final class RobotLink {
 interface UI {void status(String s);void navigationStatus(String usb,String map);int battery();void announce(String slot);void persistLocalStop(boolean locked);}
 final ScheduledExecutorService io=Executors.newSingleThreadScheduledExecutor();
 final UI ui;
 final OkHttpClient client=new OkHttpClient.Builder().pingInterval(4,TimeUnit.SECONDS).build();
 private volatile UsbSerialPort port;
 private volatile WebSocket ws;
 private volatile String connectedUrl="",stopReason="";
 private final BumperMonitor impacts=new BumperMonitor();
 private volatile boolean socketReady=false,enabled=false,active=false;
 private volatile boolean localLocked=false,receivedDisarm=false;
 private long retryAt=0,connectingAt=0,retryDelay=500;
 private volatile boolean closed=false;
 private volatile long rx=0,lastSeq=-1,sonarAt=0,voltageAt=0,sonarSeq=0,voltageSample=0,rpmAt=0;
 private volatile double sonar=Double.NaN,voltage=Double.NaN,low=9;
 private volatile double rpmL=Double.NaN,rpmR=Double.NaN;

 private volatile String board="";
 private volatile Set<String> parts=Collections.emptySet();
 private volatile String session=UUID.randomUUID().toString();
 private volatile PoseSample pose;
 private volatile long[] depthCounters=new long[10];
 void depthDiagnostics(long[] v){depthCounters=v;}
 private volatile DepthSample depth;
 private volatile LocalizationProbe localizationProbe;
 private volatile DepthSample room;private long sentRoom=-1;
 volatile PoseSample surveyPose;
 volatile DepthSample surveyCloud;
 private long lastCloudSent=-1;
 void clearSurveyCamera(){surveyPose=null;surveyCloud=null;}
 void setRoom(DepthSample sample){room=sample;}
 private volatile DepthSample spatialSample;private long lastSpatialSent=-1;
 private volatile VisualKeyframe visualKeyframe;private long lastVisualSent=-1;private volatile PhoneInertial inertial;
 private long lastProbeSent=-1;
 private volatile boolean depthSupported=false,previewRequested=true;
 private volatile String depthState="waiting",trackingState="waiting",floorSource="waiting";
 private volatile boolean persistentRequested=false;private volatile String landmarkState="temporary",usbDescription="USB: waiting for serial device"; private volatile int depthPoints=0,depthFloorPoints=0; private volatile int sceneLuma=-1; private volatile long sceneAt=0;
 private volatile Command command=Command.ZERO;
 private volatile boolean directHold=false,mapHold=false;
 private volatile PoseSample navSpeedBase;private volatile boolean navOverspeed=false;
 private long lastAnnouncement=-1;
 private long telemetrySeq=0,lastDepthSent=-1,lastHeartbeat=0,lastProbe=0,lastUi=0,lastTone=-1;
 private int lastIndicator=99,lastFront=-1,lastBack=-1;private String lastStatus="";
 private final Object writeLock=new Object();
 private final StringBuilder serialBuffer=new StringBuilder();
 private ToneGenerator speaker;
 private boolean wasMoving=false;
 static long now(){return SystemClock.elapsedRealtime();}
 static final class PoseSample {
  final double x,z,yaw;final long time;
  PoseSample(double x,double z,double yaw,long time){this.x=x;this.z=z;this.yaw=yaw;this.time=time;}
 }
 static final class DepthSample {
  final long id,time;final JSONArray points;
  DepthSample(long id,long time,JSONArray points){this.id=id;this.time=time;this.points=points;}
 }
 static final class LocalizationProbe{
  final long id,time;final PoseSample local;final JSONArray points;
  LocalizationProbe(long id,long time,PoseSample local,JSONArray points){this.id=id;this.time=time;this.local=local;this.points=points;}
 }
 static final class VisualKeyframe{
  final long id,time;final PoseSample pose;final JSONArray features;
  VisualKeyframe(long id,long time,PoseSample pose,JSONArray features){this.id=id;this.time=time;this.pose=pose;this.features=features;}
 }
 void setVisualKeyframe(VisualKeyframe k){visualKeyframe=k;}
 void clearVisualKeyframe(){visualKeyframe=null;}
 void setInertial(PhoneInertial i){inertial=i;}
 boolean trackingHealthy(){PoseSample p=pose;return p!=null&&now()-p.time<500&&"tracking".equals(trackingState);}
 // Camera-only recovery cannot acknowledge a physical stop or enable motion.
 boolean stoppedForRecovery(){
  Command c=command;
  return active&&c.mode.equals("disarmed")&&!c.moving()&&floorRecoveryStationary()&&impacts.parked(now());
 }
 private boolean boardFresh(long t){
  return port!=null&&"RTR_520".equals(board)&&parts.contains("b")&&parts.contains("v")&&
         voltageAt>0&&t>=voltageAt&&t-voltageAt<=1500&&voltage>low+.15;
 }
 private boolean neutral(){Command c=command;return c.mode.equals("disarmed")&&!c.moving();}
 synchronized String resetBlock(){
  long t=now();
  if(!boardFresh(t))return "Waiting for USB, RTR-520 and battery";
  if(!neutral())return "Stop the controller before resetting";
  if(impacts.recent(t))return "Bumper reported. Check contact and wiring";
  if(!impacts.canInspect(t))return "Wait for 2.2 seconds of stationary wheel readings";
  return "";
 }
 boolean needsInspection(){return localLocked||impacts.locked();}
 String bumperStatus(){return impacts.summary(now());}
 String trackingStatus(){return trackingHealthy()?"Tracking":"Waiting for position · "+trackingState.replace('-',' ');}
 boolean linked(){return socketReady;}
 boolean prepared(){return enabled&&socketReady&&!needsInspection();}
 boolean terminalTrackingFailure(){return trackingState.equals("camera-bad_state")||trackingState.equals("anchor-stopped")||trackingState.equals("anchor-paused")||trackingState.equals("anchor-disagreement");}
 void setLocalizationProbe(LocalizationProbe p){localizationProbe=p;}
 void clearLocalizationProbe(){localizationProbe=null;}
 static final class Command{
  final double l,r,front,back;final String mode,status;final int indicator,frontStop;final long tone;
  static final Command ZERO=new Command(0,0,"disarmed",0,0,0,"idle",0,100);
  Command(double l,double r,String mode,int i,double f,double b,String s,long t,int stopCm){this.l=l;this.r=r;this.mode=mode;indicator=i;front=f;back=b;status=s;tone=t;frontStop=stopCm;}
  boolean moving(){return l!=0||r!=0;}
 }
 RobotLink(UI ui,boolean initiallyLocked){this.ui=ui;localLocked=initiallyLocked;if(initiallyLocked)stopReason="Local STOP still latched. Inspect robot." ;try{speaker=new ToneGenerator(AudioManager.STREAM_MUSIC,65);}catch(RuntimeException ignored){}io.scheduleAtFixedRate(this::loopSafe,0,100,TimeUnit.MILLISECONDS);}
 synchronized void newSession(boolean persistent){clearSurveyCamera();lastCloudSent=-1;room=null;sentRoom=-1;spatialSample=null;lastSpatialSent=-1;visualKeyframe=null;lastVisualSent=-1;localizationProbe=null;lastProbeSent=-1;navSpeedBase=null;navOverspeed=false;pose=null;depth=null;persistentRequested=persistent;landmarkState=persistent?"local-waiting":"temporary";session=UUID.randomUUID().toString();pose=null;depth=null;trackingState="waiting";depthState="waiting";floorSource="waiting";depthPoints=depthFloorPoints=0;lastDepthSent=-1;depthSupported=false;recover("New AR session; reconnecting safely.");}
 void setActive(boolean v){active=v;if(!v)recover("Phone paused — stopped.");}
 void setPose(PoseSample p){
  PoseSample base=navSpeedBase;
  if(base==null||p.time<=base.time||p.time-base.time>700){navSpeedBase=p;navOverspeed=false;}
  else if(p.time-base.time>=200){double seconds=(p.time-base.time)/1000.0;double angle=Math.atan2(Math.sin(p.yaw-base.yaw),Math.cos(p.yaw-base.yaw));navOverspeed=Math.hypot(p.x-base.x,p.z-base.z)/seconds>.42||Math.abs(angle)/seconds>.80;navSpeedBase=p;}
  pose=p;trackingState="tracking";
 }
 void landmarkState(String s){landmarkState=s;}
 void usbDescription(String s){usbDescription=s;}
 void setDepth(DepthSample d){depth=d;}
 void setSpatialSample(DepthSample d){spatialSample=d;}
 void setDepthSupported(boolean b){depthSupported=b;}
 void depthState(String state){depthState=state;}
 void floorSource(String source){floorSource=source;}
 // A bad plane invalidates depth immediately, not the visual-inertial pose.
 void depthUnavailable(String state){depth=null;depthState=state;depthPoints=depthFloorPoints=0;if(command.moving()&&(command.mode.equals("auto")||command.mode.equals("explore")||command.mode.equals("map-nav")))recover("Floor clearance unavailable — stopped.");}
 void depthCounts(int points,int floor){depthPoints=points;depthFloorPoints=floor;}
 boolean previewRequested(){return previewRequested;}
 boolean floorRecoveryStationary(){long t=now();Command c=command;return !c.moving()&&port!=null&&rpmAt>0&&t-rpmAt<=1200&&Math.abs(rpmL)<3&&Math.abs(rpmR)<3;}
 void sceneLuma(int value,long at){sceneLuma=value;sceneAt=at;}
 void trackingLost(){trackingLost("camera-paused");}
 void trackingLost(String reason){room=null;spatialSample=null;visualKeyframe=null;trackingState=reason;depthState="tracking-lost";pose=null;depth=null;if(command.moving()&&!command.mode.equals("bench")&&!command.mode.equals("direct"))recover("Tracking lost — stopped.");}
 public void serial(UsbSerialPort p){
  recover("USB changed; waiting for hardware.");synchronized(writeLock){port=p;}board="";parts=Collections.emptySet();sonarAt=voltageAt=0;sonar=voltage=Double.NaN;rpmL=rpmR=Double.NaN;rpmAt=0;lastProbe=0;
  synchronized(serialBuffer){serialBuffer.setLength(0);impacts.linkChanged();}
 }
 void serialBytes(byte[] b){
  synchronized(serialBuffer){
   serialBuffer.append(new String(b,StandardCharsets.US_ASCII));
   if(serialBuffer.length()>8192){serialBuffer.setLength(0);stop("Malformed USB telemetry.");return;}
   int n;while((n=serialBuffer.indexOf("\n"))>=0){String line=serialBuffer.substring(0,n).trim();serialBuffer.delete(0,n+1);parseLine(line);}
  }
 }
 private void parseLine(String s){
  try{
   long t=now();
   if(s.startsWith("fRTR_520:")){board="RTR_520";Set<String> p=new HashSet<>(Arrays.asList(s.substring(9).split(":")));parts=Collections.unmodifiableSet(p);}
   else if(s.startsWith("f")&&s.contains(":")){board="";parts=Collections.emptySet();stop("Unknown robot firmware.");}
   else if(s.matches("s[0-9]{1,3}")){double cm=Double.parseDouble(s.substring(1));if(cm<=300){sonar=cm;sonarAt=t;sonarSeq++;}else sonarAt=0;}
   else if(s.matches("v[0-9]{1,2}(\\.[0-9]{1,3})?")){double v=Double.parseDouble(s.substring(1));if(v<=20){voltage=v;voltageAt=t;voltageSample++;}}
   else if(s.matches("vlow:[0-9]{1,2}(\\.[0-9]+)?")){double v=Double.parseDouble(s.substring(5));if(v>=6&&v<=12.6)low=v;}
   else if(s.matches("w-?[0-9]+(\\.[0-9]+)?,-?[0-9]+(\\.[0-9]+)?")){String[] v=s.substring(1).split(",");rpmL=Double.parseDouble(v[0]);rpmR=Double.parseDouble(v[1]);rpmAt=t;impacts.wheels(t,rpmL,rpmR);}
   else if(s.matches("b([a-z]{2}|\\?\\?)")){synchronized(this){impacts.collision(s.substring(1),t);stop(impacts.label()+" bumper ("+impacts.code()+") #"+impacts.count()+". Inspect and reset on phone.");}}
  }catch(Exception ignored){}
 }
 // A saved private URL stays selected across transient Wi-Fi failures. Reconnect
 // to that exact endpoint only; do not resume motor commands on a new socket.
 synchronized boolean connect(String url){
  if(!url.matches("ws://(10\\.[0-9.]+|192\\.168\\.[0-9.]+|172\\.(1[6-9]|2[0-9]|3[01])\\.[0-9.]+):[0-9]{1,5}/robot/[a-f0-9]{48}")){ui.status("Paste the private ws:// pairing address from Mac Terminal.");return false;}
  if(!connectedUrl.equals(url)){connectedUrl=url;recover("Connecting to Mac.");retryAt=0;}
  return true;
 }
 synchronized boolean prepareAfterInspection(){
  // Only a deliberate local action can clear a phone STOP or bumper latch.
  if(!needsInspection())return true;
  long t=now();
  if(!active||!impacts.acknowledge(t,boardFresh(t),neutral()))return false;
  // Drop every old socket, press and arming command before lifting the local lock.
  recover("Inspection confirmed. Waiting for a new Mac connection.");
  localLocked=false;ui.persistLocalStop(false);retryAt=0;
  return true;
 }
 private synchronized void maintainTransport(long t){
  if(closed||!active||connectedUrl.isEmpty())return;
  if(ws!=null){
   if(socketReady&&t-rx>(enabled?500:1200)){recover("Command link timed out — reconnecting.");}
   else if(!socketReady&&t-connectingAt>6000){recover("Mac connection timed out — retrying.");}
   return;
  }
  if(t<retryAt)return;
  connectingAt=t;
  try{
   Request request=new Request.Builder().url(connectedUrl).build();
   ws=client.newWebSocket(request,new WebSocketListener(){
    @Override public void onOpen(WebSocket socket,Response response){synchronized(RobotLink.this){if(socket!=ws||!active||closed){socket.cancel();return;}socketReady=true;receivedDisarm=false;rx=now();retryDelay=500;ui.status("Mac connected — waiting for hardware.");}}
    @Override public void onMessage(WebSocket socket,String text){synchronized(RobotLink.this){if(socket==ws&&socketReady)receive(text);}}
    @Override public void onClosed(WebSocket socket,int code,String reason){lost(socket);}
    @Override public void onClosing(WebSocket socket,int code,String reason){lost(socket);socket.close(1000,null);}
    @Override public void onFailure(WebSocket socket,Throwable t,Response response){lost(socket);}
   });
  }catch(Exception e){recover("Mac unavailable — retrying.");}
 }
 private synchronized void lost(WebSocket socket){if(socket==ws)recover("Mac link lost — reconnecting.");}
 synchronized void recover(String reason){
  // The Mac disarms on every new socket. No cached command survives a reconnect.
  halt(reason);socketReady=false;receivedDisarm=false;
  WebSocket previous=ws;ws=null;lastSeq=-1;lastAnnouncement=-1;rx=0;
  retryAt=now()+retryDelay;retryDelay=Math.min(4000,retryDelay*2);
  if(previous!=null)previous.cancel();
 }
 boolean hasUsbPort(){return port!=null;}
 private static double bounded(JSONObject j,String key,double min,double max)throws JSONException{double v=j.getDouble(key);if(!Double.isFinite(v)||v<min||v>max)throw new JSONException("Invalid command");return v;}
 private synchronized void receive(String text){
  try{
   JSONObject j=new JSONObject(text);if(!"command".equals(j.optString("type")))return;long n=j.getLong("seq");if(n<=lastSeq)return;
   String mode=j.getString("mode");if(!Arrays.asList("disarmed","bench","floor","auto","straight-test","explore","map-nav","rc","direct").contains(mode))throw new JSONException("Mode");
   double cap=(mode.equals("bench")||mode.equals("rc")||mode.equals("direct"))?.8:.65,l=bounded(j,"l",-cap,cap),r=bounded(j,"r",-cap,cap);
   if((mode.equals("explore")||mode.equals("map-nav"))&&(l+r<-.001||Math.abs(Math.abs(l)-Math.abs(r))>.001))throw new JSONException("Explore must move forward or pivot");
   if(mode.equals("map-nav")&&l*r<0&&Math.max(Math.abs(l),Math.abs(r))>.48001)throw new JSONException("Map pivot cap");
   if(mode.equals("straight-test")&&(l<0||r<0||Math.abs(l-r)>.001))throw new JSONException("Straight test must drive forward equally");
   if(mode.equals("disarmed")&&(l!=0||r!=0))throw new JSONException("Disarmed motion");
   int i=j.getInt("indicator");if(i<-1||i>1)throw new JSONException("Indicator");
   String status=j.getString("status");if(!Arrays.asList("idle","stop","ready","record","mission","blocked").contains(status))throw new JSONException("Status");
   previewRequested=j.optBoolean("preview",true);
   int stopCm=j.optInt("frontStop",100);if(stopCm<45||stopCm>125)throw new JSONException("Front clearance");
   if(l==0&&r==0){directHold=false;mapHold=false;}
   command=new Command(l,r,mode,i,bounded(j,"front",0,1),bounded(j,"back",0,1),status,j.getLong("tone"),stopCm);lastSeq=n;rx=now();if(mode.equals("disarmed")&&l==0&&r==0)receivedDisarm=true;
   String announcement=j.optString("announcement","");long announcementSeq=j.optLong("announcementSeq",-1);
   if(active&&mode.equals("disarmed")&&l==0&&r==0&&announcementSeq>lastAnnouncement&&("home".equals(announcement)||"kitchen".equals(announcement))){lastAnnouncement=announcementSeq;ui.announce(announcement);}
  }catch(Exception e){stop("Invalid controller frame.");}
 }
 private boolean readyForPrepare(){
  long t=now();
  int battery=ui.battery();
  return active&&!localLocked&&!impacts.locked()&&socketReady&&receivedDisarm&&port!=null&&board.equals("RTR_520")&&parts.contains("v")&&parts.contains("b")&&t-rx<=500&&voltageAt>0&&t-voltageAt<=1500&&Double.isFinite(voltage)&&voltage>low+.15&&(battery<0||battery>5)&&command.mode.equals("disarmed")&&!command.moving();
 }
 private synchronized void prepareIfReady(){
  if(!enabled&&readyForPrepare()){
   enabled=true;stopReason="";
   ui.status("Connected and ready. Start driving on Mac.");
  }
 }
 synchronized void stop(String reason){localLocked=true;stopReason=reason;ui.persistLocalStop(true);halt(reason);}
 private synchronized void halt(String reason){
  enabled=false;command=Command.ZERO;directHold=false;mapHold=false;
  if(!localLocked||stopReason.isEmpty())stopReason=reason;
  ui.status(stopReason);
  try{io.execute(()->{write("c0,0\n");wasMoving=false;});}catch(RejectedExecutionException ignored){}
 }
 private void write(String s){synchronized(writeLock){
  UsbSerialPort p=port;if(p==null)return;
  try{p.write(s.getBytes(StandardCharsets.US_ASCII),100);}catch(Exception e){if(port==p){port=null;enabled=false;board="";command=Command.ZERO;stopReason="USB write failed. Cut physical power if necessary.";ui.status(stopReason);}}
 }}
 private void loopSafe(){try{loop();}catch(Throwable e){stop("Actuator watchdog failure — stopped.");}}
 private void loop(){
  long t=now();maintainTransport(t);prepareIfReady();UsbSerialPort p=port;
  if(p!=null){
   if(t-lastProbe>=2000&&!board.equals("RTR_520")){lastProbe=t;write("c0,0\nh600\nf\ns100\nv250\nw250\n");}
   
  }
  Command c=command;boolean safe=active&&enabled&&socketReady&&port!=null&&board.equals("RTR_520")&&!needsInspection()&&t-rx<=500;
  if(!safe&&enabled){recover("Control watchdog stopped — reconnecting.");safe=false;}
  if(safe&&c.moving()&&c.mode.equals("direct")){
   String problem=null;
   if(!parts.contains("v")||t-voltageAt>1500||!(voltage>low+.15))problem="Low or stale battery reading.";
   else if(!parts.contains("b"))problem="Bumper feature unavailable.";
   else if(ui.battery()>=0&&ui.battery()<=5)problem="Phone battery low.";
   if(problem!=null){recover(problem);safe=false;}
   else {
    // A local obstacle or temporary recording sensor hold cuts motor output
    // without dropping Wi-Fi or USB. A neutral command is required before
    // accepting a new move, so no held motion silently resumes.
    PoseSample a=pose;
    boolean sonarLive=parts.contains("s")&&sonarAt>0&&t-sonarAt<=550&&Double.isFinite(sonar);
    boolean frontBlocked=c.l+c.r>0&&(!sonarLive||sonar<=c.frontStop);
    boolean teachBlocked=c.status.equals("record")&&(!sonarLive||a==null||t-a.time>700||(persistentRequested&&!"local-tracking".equals(landmarkState)));
    if(frontBlocked||teachBlocked)directHold=true;
    if(directHold)safe=false;
   }
  }
  if(safe&&c.moving()&&!c.mode.equals("bench")&&!c.mode.equals("direct")){
   PoseSample a=pose;DepthSample d=depth;
   boolean floor=parts.contains("v")&&t-voltageAt<=1500&&voltage>low+.15&&a!=null&&t-a.time<=700;
   if(c.mode.equals("rc"))floor=floor&&parts.contains("b"); // supervised RC only; sonar keeps reporting, but is advisory
   else floor=floor&&parts.contains("s")&&t-sonarAt<=550&&sonar>=45;
   if(c.mode.equals("straight-test"))floor=floor&&persistentRequested&&"local-tracking".equals(landmarkState)&&parts.contains("b")&&(parts.contains("wf")||parts.contains("wb"))&&rpmAt>0&&t-rpmAt<=700&&Double.isFinite(rpmL)&&Double.isFinite(rpmR)&&sonar>=100&&c.l>=0&&c.r>=0&&Math.abs(c.l-c.r)<.001;
   if(c.mode.equals("explore"))floor=floor&&d!=null&&t-d.time<=1600&&persistentRequested&&"local-tracking".equals(landmarkState)&&sonar>=100&&parts.contains("b")&&(parts.contains("wf")||parts.contains("wb"))&&rpmAt>0&&t-rpmAt<=700&&Double.isFinite(rpmL)&&Double.isFinite(rpmR);
   if(c.mode.equals("map-nav"))floor=floor&&d!=null&&t-d.time<=1600&&persistentRequested&&"local-tracking".equals(landmarkState)&&!navOverspeed&&parts.contains("b")&&(parts.contains("wf")||parts.contains("wb"))&&rpmAt>0&&t-rpmAt<=700&&Double.isFinite(rpmL)&&Double.isFinite(rpmR);
   if(c.mode.equals("auto"))floor=floor&&d!=null&&t-d.time<=1600&&(!persistentRequested||"local-tracking".equals(landmarkState));
   if(!floor){recover("Local sensor interlock stopped motion.");safe=false;}
   else if(c.mode.equals("map-nav")){
    // Valid close sonar is a motion hold, not a Wi-Fi reconnect. The Mac
    // receives the reading and must send neutral before a new planned move.
    if(sonar<(c.l+c.r>0?100:75))mapHold=true;
    if(mapHold)safe=false;
   }
  }
  // Send zero before any auxiliary messages; no heartbeat can carry an old motion command.
  if(safe&&c.moving()&&c.mode.equals("bench")&&(t-voltageAt>1500||!Double.isFinite(voltage)||voltage<=low+.15)){recover("Low or stale battery reading.");safe=false;}
  boolean moving=safe&&c.moving();synchronized(writeLock){moving=moving&&enabled&&!needsInspection()&&active&&socketReady&&port==p&&p!=null&&command==c&&now()-rx<=500;if(port!=null){write("c"+(moving?(int)Math.round(c.l*255):0)+","+(moving?(int)Math.round(c.r*255):0)+"\n");}}
  wasMoving=moving;
  if(port!=null&&t-lastHeartbeat>=200){lastHeartbeat=t;write("h600\n");}
  if(safe&&port!=null){
   int front=(int)Math.round(c.front*255),back=(int)Math.round(c.back*255),indicator=moving?c.indicator:0;
   if((parts.contains("lf")||parts.contains("lb"))&&(front!=lastFront||back!=lastBack)){write("l"+front+","+back+"\n");lastFront=front;lastBack=back;}
   if(parts.contains("i")&&indicator!=lastIndicator){write(indicator==-1?"i1,0\n":indicator==1?"i0,1\n":"i0,0\n");lastIndicator=indicator;}
   if(parts.contains("ls")&&!c.status.equals(lastStatus)){write("ny,"+(c.status.equals("blocked")||c.status.equals("stop")?1:0)+"\nng,"+(c.status.equals("ready")||c.status.equals("mission")?1:0)+"\nnb,"+(c.status.equals("record")?1:0)+"\n");lastStatus=c.status;}
   if(c.tone>0&&lastTone!=c.tone&&speaker!=null){lastTone=c.tone;speaker.startTone(ToneGenerator.TONE_PROP_BEEP,160);}
  }else if(port!=null){if((parts.contains("lf")||parts.contains("lb"))&&(lastFront!=0||lastBack!=38)){write("l0,38\n");lastFront=0;lastBack=38;}if(lastIndicator!=0&&parts.contains("i")){write("i0,0\n");lastIndicator=0;}if(!lastStatus.equals("stop")&&parts.contains("ls")){write("ng,0\nnb,0\nny,1\n");lastStatus="stop";}}
  telemetry(t);
  if(t-lastUi>1000){lastUi=t;ui.navigationStatus(port!=null&&board.equals("RTR_520")?"USB serial data ✓ — RTR-520":usbDescription,persistentRequested?"Map: "+landmarkState.replace("-"," "):"Map: temporary session");ui.status((socketReady?"Mac ✓":connectedUrl.isEmpty()?"Enter pairing URL":"Mac reconnecting…")+" | "+(port!=null?board.isEmpty()?"USB detecting":"RTR-520 USB ✓":"USB offline")+" | "+(enabled?"Ready on Mac":localLocked?"STOP · inspect before reset":"Waiting safely")+" | sonar "+(t-sonarAt<550?Math.round(sonar)+" cm":"—"));}
 }
 private synchronized void telemetry(long t){
  WebSocket socket=ws;if(!socketReady||socket==null||socket.queueSize()>250000)return;
  try{
   long sampleSonarAt=sonarAt,sampleVoltageAt=voltageAt,sampleRpmAt=rpmAt;double sampleSonar=sonar,sampleVoltage=voltage;long sampleNow=now();JSONObject j=new JSONObject();j.put("type","telemetry").put("phoneModel",android.os.Build.MODEL).put("session",session).put("seq",++telemetrySeq).put("usb",port!=null).put("enabled",enabled).put("board",board).put("parts",new JSONArray(parts)).put("bumper",impacts.locked()).put("bumperCode",impacts.code()).put("bumperEvents",impacts.count()).put("bumperAge",impacts.age(sampleNow)).put("bumperRecent",impacts.recent(sampleNow)).put("sonarAge",sampleNow-sampleSonarAt).put("sonarSample",sonarSeq).put("voltageAge",sampleNow-sampleVoltageAt).put("low",low);
   if(Double.isFinite(sampleSonar))j.put("sonar",sampleSonar);if(Double.isFinite(sampleVoltage))j.put("voltage",sampleVoltage);
   if(Double.isFinite(rpmL)&&Double.isFinite(rpmR))j.put("rpm",new JSONArray().put(rpmL).put(rpmR)).put("rpmAge",sampleNow-sampleRpmAt).put("rpmCaptureMs",sampleRpmAt);
   PoseSample p=pose;j.put("tracking",p!=null&&sampleNow-p.time>=0&&sampleNow-p.time<700).put("depthSupported",depthSupported).put("depthState",depthState).put("floorSource",floorSource).put("trackingState",trackingState).put("persistentRequested",persistentRequested).put("landmarkState",landmarkState).put("mapFrame",persistentRequested&&"local-tracking".equals(landmarkState)?"mg-home-local-v1":"").put("usbDescription",usbDescription).put("depthPoints",depthPoints).put("depthFloorPoints",depthFloorPoints).put("stopReason",impacts.locked()?impacts.summary(sampleNow)+". Inspect and reset on phone.":stopReason).put("autoReconnectSupported",true).put("localStop",localLocked).put("directManualSupported",true).put("rcManualSupported",true).put("rcPower80Supported",true).put("straightTestSupported",true).put("exploreSupported",true).put("mapNavigationSupported",true).put("markerlessSupported",true).put("directHold",directHold).put("anchoredPoseSupported",true).put("previewControl",true).put("previewEnabled",previewRequested);if(sceneLuma>=0&&sampleNow-sceneAt<2000)j.put("sceneLuma",sceneLuma);
   if(p!=null)j.put("pose",new JSONObject().put("x",p.x).put("z",p.z).put("yaw",p.yaw)).put("poseAge",Math.max(0,sampleNow-p.time)).put("poseCaptureMs",p.time);
   j.put("depthCounters",new JSONArray(depthCounters));
   DepthSample d=depth;boolean sendDepth=d!=null&&d.id!=lastDepthSent&&sampleNow-d.time>=0&&sampleNow-d.time<1600;if(sendDepth){j.put("depthId",d.id).put("depthAge",sampleNow-d.time).put("points",d.points);}
   LocalizationProbe probe=localizationProbe;boolean sendProbe=probe!=null&&probe.id!=lastProbeSent&&sampleNow-probe.time>=0&&sampleNow-probe.time<1200&&floorRecoveryStationary();
   j.put("localizationProbeSupported",true).put("localizationProbeLive",probe!=null&&sampleNow-probe.time>=0&&sampleNow-probe.time<1200&&floorRecoveryStationary());
   if(sendProbe)j.put("localizationProbe",new JSONObject().put("id",probe.id).put("age",sampleNow-probe.time).put("local",new JSONObject().put("x",probe.local.x).put("z",probe.local.z).put("yaw",probe.local.yaw)).put("points",probe.points));
   DepthSample spatial=spatialSample;boolean sendSpatial=spatial!=null&&spatial.id!=lastSpatialSent&&sampleNow-spatial.time>=0&&sampleNow-spatial.time<800&&p!=null;
   if(sendSpatial)j.put("spatialId",spatial.id).put("spatialAge",sampleNow-spatial.time).put("spatialPoints",spatial.points);
   VisualKeyframe k=visualKeyframe;boolean sendVisual=k!=null&&k.id!=lastVisualSent&&p!=null&&sampleNow-k.time>=0&&sampleNow-k.time<800;
   if(sendVisual)j.put("visualKeyframe",new JSONObject().put("id",k.id).put("age",sampleNow-k.time).put("pose",new JSONObject().put("x",k.pose.x).put("z",k.pose.z).put("yaw",k.pose.yaw)).put("features",k.features));
   PhoneInertial sensor=inertial;JSONObject imu=sensor==null?null:sensor.snapshot(sampleNow);if(imu!=null)j.put("imu",imu);
   int b=ui.battery();if(b>=0&&b<=100)j.put("phoneBattery",b);
   DepthSample scan=room;
   boolean sendRoom=scan!=null&&scan.id!=sentRoom&&p!=null&&sampleNow-scan.time>=0&&sampleNow-scan.time<350&&socket.queueSize()<32000;
   if(sendRoom)j.put("sceneId",scan.id).put("sceneAge",sampleNow-scan.time).put("sceneCm",scan.points);
   j.put("roomMapper",15);
   PoseSample sp=surveyPose;DepthSample cloud=surveyCloud;
   boolean surveyFresh=sp!=null&&sampleNow>=sp.time&&sampleNow-sp.time<=300;
   if(surveyFresh)j.put("surveyCamera",new JSONObject().put("x",sp.x).put("z",sp.z).put("yaw",sp.yaw).put("ms",sp.time).put("age",sampleNow-sp.time));
   boolean sendCloud=surveyFresh&&cloud!=null&&cloud.id!=lastCloudSent&&sampleNow>=cloud.time&&sampleNow-cloud.time<=350&&socket.queueSize()<32000;
   if(sendCloud)j.put("surveyCloud",cloud.points).put("surveyCloudMs",cloud.time);
   if(!socket.send(j.toString()))lost(socket);else {if(sendCloud)lastCloudSent=cloud.id;if(sendRoom)sentRoom=scan.id;if(sendDepth)lastDepthSent=d.id;if(sendProbe)lastProbeSent=probe.id;if(sendVisual)lastVisualSent=k.id;if(sendSpatial)lastSpatialSent=spatial.id;}
  }catch(Exception ignored){}
 }
 void jpeg(byte[] b){WebSocket socket=ws;if(previewRequested&&socketReady&&socket!=null&&socket.queueSize()<100000&&b.length<250000)socket.send(okio.ByteString.of(b));}
 void close(){closed=true;recover("Closing");active=false;WebSocket socket=ws;if(socket!=null)socket.cancel();socketReady=false;io.shutdown();client.dispatcher().executorService().shutdown();if(speaker!=null)speaker.release();}
}
