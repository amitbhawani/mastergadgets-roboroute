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
 interface UI {void status(String s);int battery();void announce(String slot);}
 final ScheduledExecutorService io=Executors.newSingleThreadScheduledExecutor();
 final UI ui;
 final OkHttpClient client=new OkHttpClient.Builder().pingInterval(1,TimeUnit.SECONDS).build();
 private volatile UsbSerialPort port;
 private volatile WebSocket ws;
 private volatile String connectedUrl="",stopReason="";
 private volatile long bumperEvents=0;
 private volatile boolean socketReady=false,enabled=false,active=false;
 private volatile long rx=0,lastSeq=-1,sonarAt=0,voltageAt=0,sonarSeq=0,voltageSample=0,rpmAt=0;
 private volatile double sonar=Double.NaN,voltage=Double.NaN,low=9;
 private volatile double rpmL=Double.NaN,rpmR=Double.NaN;
 private volatile boolean bumper=false;
 private volatile String board="";
 private volatile Set<String> parts=Collections.emptySet();
 private volatile String session=UUID.randomUUID().toString();
 private volatile PoseSample pose;
 private volatile DepthSample depth;
 private volatile boolean depthSupported=false,previewRequested=true;
 private volatile String depthState="waiting"; private volatile int sceneLuma=-1; private volatile long sceneAt=0;
 private volatile Command command=Command.ZERO;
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
 static final class Command{
  final double l,r,front,back;final String mode,status;final int indicator;final long tone;
  static final Command ZERO=new Command(0,0,"disarmed",0,0,0,"idle",0);
  Command(double l,double r,String mode,int i,double f,double b,String s,long t){this.l=l;this.r=r;this.mode=mode;indicator=i;front=f;back=b;status=s;tone=t;}
  boolean moving(){return l!=0||r!=0;}
 }
 RobotLink(UI ui){this.ui=ui;try{speaker=new ToneGenerator(AudioManager.STREAM_MUSIC,65);}catch(RuntimeException ignored){}io.scheduleAtFixedRate(this::loopSafe,0,100,TimeUnit.MILLISECONDS);}
 void newSession(){session=UUID.randomUUID().toString();pose=null;depth=null;lastDepthSent=-1;depthSupported=false;stop("New AR session; control disabled.");}
 void setActive(boolean v){active=v;if(!v)stop("Phone paused — stopped.");}
 void setPose(PoseSample p){pose=p;}
 void setDepth(DepthSample d){depth=d;}
 void setDepthSupported(boolean b){depthSupported=b;}
 void depthState(String state){depthState=state;}
 boolean previewRequested(){return previewRequested;}
 void sceneLuma(int value,long at){sceneLuma=value;sceneAt=at;}
 void trackingLost(){pose=null;depth=null;if(command.moving()&&!command.mode.equals("bench")&&!command.mode.equals("direct"))stop("Tracking lost.");}
 public void serial(UsbSerialPort p){
  stop("USB changed; control disabled.");synchronized(writeLock){port=p;}board="";parts=Collections.emptySet();sonarAt=voltageAt=0;sonar=voltage=Double.NaN;rpmL=rpmR=Double.NaN;rpmAt=0;bumper=false;lastProbe=0;
  synchronized(serialBuffer){serialBuffer.setLength(0);}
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
   else if(s.matches("w-?[0-9]+(\\.[0-9]+)?,-?[0-9]+(\\.[0-9]+)?")){String[] v=s.substring(1).split(",");rpmL=Double.parseDouble(v[0]);rpmR=Double.parseDouble(v[1]);rpmAt=t;}
   else if(s.matches("b([a-z]{2}|\\?\\?)")){synchronized(this){bumper=true;bumperEvents++;stop("Bumper activated. Inspect robot.");}}
  }catch(Exception ignored){}
 }
 boolean connect(String url){
  // No arbitrary transport: only the locally printed private IPv4 pairing URL.
  if(!url.matches("ws://(10\\.[0-9.]+|192\\.168\\.[0-9.]+|172\\.(1[6-9]|2[0-9]|3[01])\\.[0-9.]+):[0-9]{1,5}/robot/[a-f0-9]{48}")){ui.status("Enter the exact Huawei pairing URL from Mac Terminal.");return false;}
  stop("Connecting to Mac.");WebSocket previous=ws;ws=null;socketReady=false;if(previous!=null)previous.cancel();lastSeq=-1;lastAnnouncement=-1;rx=0;
  try{
   Request request=new Request.Builder().url(url).build();connectedUrl=url;
   ws=client.newWebSocket(request,new WebSocketListener(){
    @Override public void onOpen(WebSocket socket,Response response){if(socket!=ws){socket.cancel();return;}socketReady=true;rx=now();ui.status("Mac connected. Enable control after checking hardware.");}
    @Override public void onMessage(WebSocket socket,String text){if(socket==ws&&socketReady)receive(text);}
    @Override public void onClosed(WebSocket socket,int code,String reason){if(socket==ws)lost();}
    @Override public void onClosing(WebSocket socket,int code,String reason){if(socket==ws)lost();socket.close(1000,null);}
    @Override public void onFailure(WebSocket socket,Throwable t,Response response){if(socket==ws)lost();}
   });return true;
  }catch(Exception e){lost();return false;}
 }
 private void lost(){socketReady=false;stop("Mac link lost. Reconnect.");}
 private static double bounded(JSONObject j,String key,double min,double max)throws JSONException{double v=j.getDouble(key);if(!Double.isFinite(v)||v<min||v>max)throw new JSONException("Invalid command");return v;}
 private synchronized void receive(String text){
  try{
   JSONObject j=new JSONObject(text);if(!"command".equals(j.optString("type")))return;long n=j.getLong("seq");if(n<=lastSeq)return;
   String mode=j.getString("mode");if(!Arrays.asList("disarmed","bench","floor","auto","rc","direct").contains(mode))throw new JSONException("Mode");
   double cap=(mode.equals("bench")||mode.equals("rc")||mode.equals("direct"))?.8:.65,l=bounded(j,"l",-cap,cap),r=bounded(j,"r",-cap,cap);
   if(mode.equals("disarmed")&&(l!=0||r!=0))throw new JSONException("Disarmed motion");
   int i=j.getInt("indicator");if(i<-1||i>1)throw new JSONException("Indicator");
   String status=j.getString("status");if(!Arrays.asList("idle","stop","ready","record","mission","blocked").contains(status))throw new JSONException("Status");
   previewRequested=j.optBoolean("preview",true);
   command=new Command(l,r,mode,i,bounded(j,"front",0,1),bounded(j,"back",0,1),status,j.getLong("tone"));lastSeq=n;rx=now();
   String announcement=j.optString("announcement","");long announcementSeq=j.optLong("announcementSeq",-1);
   if(active&&mode.equals("disarmed")&&l==0&&r==0&&announcementSeq>lastAnnouncement&&("home".equals(announcement)||"kitchen".equals(announcement))){lastAnnouncement=announcementSeq;ui.announce(announcement);}
  }catch(Exception e){stop("Invalid controller frame.");}
 }
 boolean connectedTo(String url){return socketReady&&connectedUrl.equals(url);}
 long bumperEvents(){return bumperEvents;}
 boolean isEnabled(){return enabled;}
 synchronized boolean enableIfNoNewBumper(long expected){if(bumperEvents!=expected){ui.status("Bumper triggered. Inspect before restarting.");return false;}return enable();}
 boolean readyForPrepare(){return active&&socketReady&&port!=null&&board.equals("RTR_520")&&now()-rx<=500&&command.mode.equals("disarmed")&&!command.moving();}
 synchronized boolean enable(){
  if(!active||!socketReady||port==null||!board.equals("RTR_520")||now()-rx>500||!command.mode.equals("disarmed")||command.moving()){ui.status("Stop on Mac, then connect Mac and RTR-520 USB first.");return false;}
  bumper=false;enabled=true;stopReason="";command=Command.ZERO;ui.status("Remote control enabled, motors disarmed.");return true;
 }
 synchronized void stop(String reason){
  enabled=false;command=Command.ZERO;stopReason=reason;ui.status(reason);
  try{io.execute(()->{write("c0,0\n");wasMoving=false;});}catch(RejectedExecutionException ignored){}
 }
 private void write(String s){synchronized(writeLock){
  UsbSerialPort p=port;if(p==null)return;
  try{p.write(s.getBytes(StandardCharsets.US_ASCII),100);}catch(Exception e){if(port==p){port=null;enabled=false;board="";command=Command.ZERO;stopReason="USB write failed. Cut physical power if necessary.";ui.status(stopReason);}}
 }}
 private void loopSafe(){try{loop();}catch(Throwable e){stop("Actuator watchdog failure — stopped.");}}
 private void loop(){
  long t=now();UsbSerialPort p=port;
  if(p!=null){
   if(t-lastProbe>=2000&&!board.equals("RTR_520")){lastProbe=t;write("c0,0\nh600\nf\ns100\nv250\nw250\n");}
   
  }
  Command c=command;boolean safe=active&&enabled&&socketReady&&port!=null&&board.equals("RTR_520")&&!bumper&&t-rx<=500;
  if(!safe&&enabled){enabled=false;command=Command.ZERO;stopReason="Control watchdog stopped. Re-enable after reconnecting.";ui.status(stopReason);}
  if(safe&&c.moving()&&c.mode.equals("direct")){
   String problem=null;
   if(!parts.contains("v")||t-voltageAt>1500||!(voltage>low+.15))problem="Low or stale battery reading.";
   else if(!parts.contains("b"))problem="Bumper feature unavailable.";
   else if(ui.battery()>=0&&ui.battery()<=5)problem="Phone battery low.";
   else if(c.l+c.r>0&&(!parts.contains("s")||t-sonarAt>550||!(sonar>=45)))problem="Front sonar close or unavailable — stopped.";
   if(problem!=null){stop(problem);safe=false;}
  }
  if(safe&&c.moving()&&!c.mode.equals("bench")&&!c.mode.equals("direct")){
   PoseSample a=pose;DepthSample d=depth;
   boolean floor=parts.contains("v")&&t-voltageAt<=1500&&voltage>low+.15&&a!=null&&t-a.time<=700;
   if(c.mode.equals("rc"))floor=floor&&parts.contains("b"); // supervised RC only; sonar keeps reporting, but is advisory
   else floor=floor&&parts.contains("s")&&t-sonarAt<=550&&sonar>=45;
   if(c.mode.equals("auto"))floor=floor&&d!=null&&t-d.time<=1600;
   if(!floor){stop("Local sensor interlock stopped motion.");safe=false;}
  }
  // Send zero before any auxiliary messages; no heartbeat can carry an old motion command.
  if(safe&&c.moving()&&c.mode.equals("bench")&&(t-voltageAt>1500||!Double.isFinite(voltage)||voltage<=low+.15)){stop("Low or stale battery reading.");safe=false;}
  boolean moving=safe&&c.moving();synchronized(writeLock){moving=moving&&enabled&&active&&socketReady&&port==p&&p!=null&&command==c&&now()-rx<=500;if(port!=null){write("c"+(moving?(int)Math.round(c.l*255):0)+","+(moving?(int)Math.round(c.r*255):0)+"\n");}}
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
  if(t-lastUi>1000){lastUi=t;ui.status((socketReady?"Mac ✓":"Mac offline")+" | "+(port!=null?board.isEmpty()?"USB detecting":"RTR-520 USB ✓":"USB offline")+" | "+(enabled?"Control enabled":"Disarmed")+" | sonar "+(t-sonarAt<550?Math.round(sonar)+" cm":"—"));}
 }
 private void telemetry(long t){
  WebSocket socket=ws;if(!socketReady||socket==null||socket.queueSize()>250000)return;
  try{
   long sampleSonarAt=sonarAt,sampleVoltageAt=voltageAt,sampleRpmAt=rpmAt;double sampleSonar=sonar,sampleVoltage=voltage;long sampleNow=now();JSONObject j=new JSONObject();j.put("type","telemetry").put("session",session).put("seq",++telemetrySeq).put("usb",port!=null).put("enabled",enabled).put("board",board).put("parts",new JSONArray(parts)).put("bumper",bumper).put("sonarAge",sampleNow-sampleSonarAt).put("sonarSample",sonarSeq).put("voltageAge",sampleNow-sampleVoltageAt).put("low",low);
   if(Double.isFinite(sampleSonar))j.put("sonar",sampleSonar);if(Double.isFinite(sampleVoltage))j.put("voltage",sampleVoltage);
   if(Double.isFinite(rpmL)&&Double.isFinite(rpmR))j.put("rpm",new JSONArray().put(rpmL).put(rpmR)).put("rpmAge",sampleNow-sampleRpmAt);
   PoseSample p=pose;j.put("tracking",p!=null&&sampleNow-p.time>=0&&sampleNow-p.time<700).put("depthSupported",depthSupported).put("depthState",depthState).put("stopReason",stopReason).put("directManualSupported",true).put("rcManualSupported",true).put("rcPower80Supported",true).put("anchoredPoseSupported",true).put("previewControl",true).put("previewEnabled",previewRequested);if(sceneLuma>=0&&sampleNow-sceneAt<2000)j.put("sceneLuma",sceneLuma);
   if(p!=null)j.put("pose",new JSONObject().put("x",p.x).put("z",p.z).put("yaw",p.yaw)).put("poseAge",Math.max(0,sampleNow-p.time)).put("poseCaptureMs",p.time);
   DepthSample d=depth;if(d!=null&&d.id!=lastDepthSent&&t-d.time<1600){j.put("depthId",d.id).put("depthAge",Math.max(0,t-d.time)).put("points",d.points);lastDepthSent=d.id;}
   int b=ui.battery();if(b>=0&&b<=100)j.put("phoneBattery",b);
   if(!socket.send(j.toString()))lost();
  }catch(Exception ignored){}
 }
 void jpeg(byte[] b){WebSocket socket=ws;if(previewRequested&&socketReady&&socket!=null&&socket.queueSize()<100000&&b.length<250000)socket.send(okio.ByteString.of(b));}
 void close(){stop("Closing");active=false;WebSocket socket=ws;if(socket!=null)socket.cancel();socketReady=false;io.shutdown();client.dispatcher().executorService().shutdown();if(speaker!=null)speaker.release();}
}
