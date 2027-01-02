package com.mastergadgets.deliveryrobot;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.hardware.usb.*;
import android.opengl.GLSurfaceView;
import android.os.*;
import android.view.*;
import android.widget.*;
import com.google.ar.core.*;
import com.hoho.android.usbserial.driver.*;
import com.hoho.android.usbserial.util.SerialInputOutputManager;
import java.util.*;

public final class MainActivity extends Activity implements RobotLink.UI {
 private static final String USB_PERMISSION="com.mastergadgets.deliveryrobot.mapper161.USB_PERMISSION";
 private RobotLink robot;private PhoneInertial inertial;private SpatialCamera camera;private GLSurfaceView gl;private EditText url,height;private TextView status,usbStatus,mapStatus;private CheckBox persistent;private ImageView preview;
 private UsbManager usbManager;private UsbDeviceConnection connection;private volatile UsbSerialPort port;private SerialInputOutputManager reader;private UsbDevice device;
 private final Handler prepareHandler=new Handler(Looper.getMainLooper());private boolean usbPermissionDenied=false;private long usbRequestAt=0;private int pendingDeviceId=-1;
 private android.speech.tts.TextToSpeech tts;private volatile boolean ttsReady=false;
 private Session session;private boolean installRequested=false,resumed=false,usbRequested=false;
 private final BroadcastReceiver usbEvents=new BroadcastReceiver(){
  @Override public void onReceive(Context c,Intent i){String action=i.getAction();
   if(USB_PERMISSION.equals(action)){
    UsbDevice d=i.getParcelableExtra(UsbManager.EXTRA_DEVICE);
    if(d==null||d.getDeviceId()!=pendingDeviceId)return;
    usbRequested=false;pendingDeviceId=-1;
    if(i.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED,false)&&usbManager.hasPermission(d)){usbPermissionDenied=false;if(resumed)openUsb();}
    else{usbPermissionDenied=true;usbDescription("USB permission denied. Tap Connect to retry.");}
   }
   else if(UsbManager.ACTION_USB_DEVICE_ATTACHED.equals(action)){usbPermissionDenied=false;usbRequested=false;pendingDeviceId=-1;if(resumed)openUsb();}
   else if(UsbManager.ACTION_USB_DEVICE_DETACHED.equals(action)){UsbDevice d=i.getParcelableExtra(UsbManager.EXTRA_DEVICE);if(d!=null&&d.getDeviceId()==pendingDeviceId){usbRequested=false;pendingDeviceId=-1;}if(device!=null&&device.equals(d))closeUsb();usbPermissionDenied=false;usbDescription("USB disconnected — reconnect the data/OTG cable.");}
  }
 };
 @Override public void onCreate(Bundle b){
  super.onCreate(b);getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
  usbManager=(UsbManager)getSystemService(Context.USB_SERVICE);
  robot=new RobotLink(this,getPreferences(MODE_PRIVATE).getBoolean("localStop",true));inertial=new PhoneInertial(this);robot.setInertial(inertial);
  tts=new android.speech.tts.TextToSpeech(this,result->{ttsReady=result==android.speech.tts.TextToSpeech.SUCCESS;});
  LinearLayout root=new LinearLayout(this);root.setPadding(16,12,16,12);root.setOrientation(LinearLayout.HORIZONTAL);root.setBackgroundColor(Color.rgb(16,25,35));
  ScrollView scroll=new ScrollView(this);root.addView(scroll,new LinearLayout.LayoutParams(0,-1,1.3f));LinearLayout controls=new LinearLayout(this);controls.setOrientation(LinearLayout.VERTICAL);controls.setPadding(0,0,14,0);scroll.addView(controls,new ScrollView.LayoutParams(-1,-2));
  TextView title=new TextView(this);title.setText("RoboRoute · Nord CE5 · 1.6.1");title.setTextSize(20);title.setTextColor(Color.WHITE);controls.addView(title);
  connect=new Button(this);connect.setText("Connect");connect.setOnClickListener(v->prepareRobot());
  impacts=new TextView(this);impacts.setTextSize(15);impacts.setTextColor(Color.WHITE);controls.addView(impacts);
  inspect=new Button(this);inspect.setEnabled(false);inspect.setText("Waiting for robot");controls.addView(inspect);
  inspect.setOnClickListener(v->{
   if(!robot.needsInspection()||!robot.resetBlock().isEmpty())return;
   if(!robot.prepareAfterInspection()){refreshPanel();return;}
   refreshPanel();status("Cleared. Waiting for a fresh connection. Drive stays off.");
  });
  usbStatus=new TextView(this);usbStatus.setText("USB: waiting for serial device");usbStatus.setTextColor(Color.WHITE);controls.addView(usbStatus);
  mapStatus=new TextView(this);mapStatus.setText("Map: waiting for camera");mapStatus.setTextColor(Color.WHITE);controls.addView(mapStatus);
  Button stop=new Button(this);stop.setText("STOP");stop.setBackgroundColor(Color.rgb(161,34,54));stop.setTextColor(Color.WHITE);stop.setOnClickListener(v->{robot.stop("Phone emergency stop.");});controls.addView(stop);
  Button settingsButton=new Button(this);settingsButton.setText("Connection and camera settings");controls.addView(settingsButton);
  LinearLayout settings=new LinearLayout(this);settings.setOrientation(LinearLayout.VERTICAL);controls.addView(settings);
  TextView hint=new TextView(this);hint.setText("Copy the private ws:// address from Mac Terminal. Measure lens height from the floor.");settings.addView(hint);
  url=new EditText(this);url.setSingleLine(true);url.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_URI);url.setHint("ws://192.168…/robot/…");url.setText(getPreferences(MODE_PRIVATE).getString("url",""));settings.addView(url,new LinearLayout.LayoutParams(-1,-2));
  LinearLayout heights=new LinearLayout(this);TextView label=new TextView(this);label.setText("Lens height above floor (cm)");heights.addView(label);height=new EditText(this);height.setSingleLine(true);height.setInputType(android.text.InputType.TYPE_CLASS_NUMBER|android.text.InputType.TYPE_NUMBER_FLAG_DECIMAL);height.setText(getPreferences(MODE_PRIVATE).getString("height","25"));heights.addView(height,new LinearLayout.LayoutParams(0,-2,1));settings.addView(heights);
  persistent=new CheckBox(this);persistent.setText("Record room geometry");persistent.setTextColor(Color.WHITE);persistent.setChecked(getPreferences(MODE_PRIVATE).getBoolean("persistent",true));settings.addView(persistent);
  persistent.setOnCheckedChangeListener((v,checked)->{getPreferences(MODE_PRIVATE).edit().putBoolean("persistent",checked).apply();stopAr();startAr();});
  Button floor=new Button(this);floor.setText("Recheck floor (keep map)");floor.setOnClickListener(v->{
   try{double cm=Double.parseDouble(height.getText().toString());if(cm<8||cm>100||!Double.isFinite(cm))throw new IllegalArgumentException();
    new android.app.AlertDialog.Builder(this).setTitle("Recheck floor without restarting").setMessage("Keep the robot stopped on the same level floor, confirm the camera lens is "+cm+" cm above it, and keep an adult by the power switch. This will preserve the current camera frame.").setNegativeButton("Cancel",null).setPositiveButton("Confirm floor and height",(d,w)->{
     robot.recover("Floor recheck — stopped.");getPreferences(MODE_PRIVATE).edit().putString("height",height.getText().toString()).apply();gl.queueEvent(()->camera.recheckFloor(cm/100));status("Rechecking floor. Keep robot stationary.");
    }).show();
   }catch(Exception ex){status("Measure actual lens height (8–100 cm) first.");}
  });settings.addView(floor);
  Button ar=new Button(this);ar.setText("Restart tracking / find saved map");ar.setOnClickListener(v->{stopAr();startAr();});settings.addView(ar);
  settings.addView(connect);
  settings.setVisibility(url.getText().toString().trim().isEmpty()?View.VISIBLE:View.GONE);
  settingsButton.setOnClickListener(v->settings.setVisibility(settings.getVisibility()==View.VISIBLE?View.GONE:View.VISIBLE));
  status=new TextView(this);status.setText("Waiting for USB and Mac. Saved connection reconnects automatically.");status.setTextSize(13);controls.addView(status);
  LinearLayout view=new LinearLayout(this);view.setOrientation(LinearLayout.VERTICAL);root.addView(view,new LinearLayout.LayoutParams(0,-1,1));
  preview=new ImageView(this);preview.setScaleType(ImageView.ScaleType.FIT_CENTER);view.addView(preview,new LinearLayout.LayoutParams(-1,0,1));
  gl=new GLSurfaceView(this);gl.setEGLContextClientVersion(2);camera=new SpatialCamera(robot,jpeg->runOnUiThread(()->{if(resumed)preview.setImageBitmap(BitmapFactory.decodeByteArray(jpeg,0,jpeg.length));}));gl.setRenderer(camera);gl.setRenderMode(GLSurfaceView.RENDERMODE_CONTINUOUSLY);view.addView(gl,new LinearLayout.LayoutParams(2,2));
  setContentView(root);
  IntentFilter filter=new IntentFilter(USB_PERMISSION);filter.addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED);filter.addAction(UsbManager.ACTION_USB_DEVICE_DETACHED);
  if(Build.VERSION.SDK_INT>=33)registerReceiver(usbEvents,filter,Context.RECEIVER_NOT_EXPORTED);else registerReceiver(usbEvents,filter);
 }
 @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);if(UsbManager.ACTION_USB_DEVICE_ATTACHED.equals(intent.getAction())){usbPermissionDenied=false;usbRequested=false;pendingDeviceId=-1;if(resumed)openUsb();}}
 @Override protected void onResume(){
  super.onResume();resumed=true;inertial.start();robot.setActive(true);
  String saved=getPreferences(MODE_PRIVATE).getString("url","");
  if(!saved.isEmpty())robot.connect(saved);
  openUsb();startAr();prepareHandler.removeCallbacks(panelRefresh);prepareHandler.post(panelRefresh);prepareHandler.removeCallbacks(usbRetry);prepareHandler.postDelayed(usbRetry,3000);
 }
 @Override protected void onPause(){resumed=false;prepareHandler.removeCallbacks(panelRefresh);inertial.stop();prepareHandler.removeCallbacks(usbRetry);if(tts!=null)tts.stop();robot.setActive(false);stopAr();closeUsb();super.onPause();}
 @Override protected void onDestroy(){prepareHandler.removeCallbacksAndMessages(null);try{unregisterReceiver(usbEvents);}catch(Exception ignored){}closeUsb();robot.close();if(tts!=null){tts.stop();tts.shutdown();}super.onDestroy();}
 private long terminalFailureSince=0,lastArRecovery=0,healthySince=0;private int arRecoveryCount=0;
 private final Runnable usbRetry=new Runnable(){public void run(){
  if(!resumed)return;
  if(port!=null&&!robot.hasUsbPort())closeUsb();
  if(port==null&&usbRequested){boolean present=false;for(UsbDevice d:usbManager.getDeviceList().values())if(d.getDeviceId()==pendingDeviceId){present=true;if(usbManager.hasPermission(d)){usbRequested=false;pendingDeviceId=-1;usbPermissionDenied=false;}break;}if(!present){usbRequested=false;pendingDeviceId=-1;usbPermissionDenied=false;}else if(usbRequested&&RobotLink.now()-usbRequestAt>30000){usbRequested=false;pendingDeviceId=-1;usbPermissionDenied=true;usbDescription("USB permission timed out. Tap Connect to retry.");}}
  if(port==null&&!usbPermissionDenied)openUsb();
  // Restart bounded, prolonged anchor failures, never chase ordinary texture/lighting
  // pauses. Both sides disarm and require a verified new-map alignment.
  long now=RobotLink.now();
  if(session!=null&&robot.terminalTrackingFailure()&&robot.stoppedForRecovery()){
   healthySince=0;if(terminalFailureSince==0)terminalFailureSince=now;
   if(now-terminalFailureSince>=6000&&now-lastArRecovery>=30000&&arRecoveryCount<2){arRecoveryCount++;lastArRecovery=now;terminalFailureSince=0;stopAr();startAr();}
  }else{terminalFailureSince=0; if(robot.trackingHealthy()){if(healthySince==0)healthySince=now; if(now-healthySince>=60000)arRecoveryCount=0;}else healthySince=0;}
  prepareHandler.postDelayed(this,3000);
 }};
 private TextView impacts;
 private Button inspect,connect;
 private final Runnable panelRefresh=new Runnable(){
  public void run(){if(resumed){refreshPanel();prepareHandler.postDelayed(this,250);}}
 };
 private void refreshPanel(){
  boolean locked=robot.needsInspection();
  String block=robot.resetBlock();
  boolean saved=!getPreferences(MODE_PRIVATE).getString("url","").isEmpty();
  impacts.setText(robot.bumperStatus()+"\n"+robot.trackingStatus());
  impacts.setTextColor(locked?Color.rgb(255,204,126):Color.rgb(152,235,208));
  inspect.setEnabled(locked&&saved&&block.isEmpty());
  inspect.setText(!saved?"Enter the Mac address and tap Connect":locked?
   (block.isEmpty()?"I checked the robot · Reset stop":block):
   !robot.linked()?"Reconnecting to Mac":!robot.prepared()?"Waiting for robot":
   !robot.trackingHealthy()?"Parked · waiting for tracking":"Connected · use Mac for iPad control");
 }
 private void prepareRobot(){
  if(!resumed)return;
  String u=url.getText().toString().trim();
  double cm;
  try{cm=Double.parseDouble(height.getText().toString());if(!Double.isFinite(cm)||cm<8||cm>100)throw new IllegalArgumentException();}
  catch(Exception ex){status("Enter the measured lens height, 8 to 100 cm.");return;}
  if(!robot.connect(u)){url.setError("Paste the complete ws:// address from Mac Terminal.");return;}
  String measurement=height.getText().toString();
  if(!measurement.equals(getPreferences(MODE_PRIVATE).getString("height","25"))){
   getPreferences(MODE_PRIVATE).edit().putString("height",measurement).apply();
   if(session!=null){robot.recover("Applying measured camera height.");gl.queueEvent(()->camera.recheckFloor(cm/100));}
   else startAr();
  }
  getPreferences(MODE_PRIVATE).edit().putString("url",u).apply();
  usbPermissionDenied=false;usbRequested=false;pendingDeviceId=-1;
  // Pairing and edits never acknowledge a bumper or emergency stop.
  openUsb();
  status("Keep the robot stationary. Check the bumper status above.");
 }
 private void openUsb(){
  if(port!=null||usbRequested||usbPermissionDenied||!resumed)return;
  List<UsbSerialDriver> list=UsbSerialProber.getDefaultProber().findAllDrivers(usbManager);
  // The official RTR front USB board is CH340G or CP2102N. Refuse all other USB devices.
  UsbSerialDriver chosen=null;for(UsbSerialDriver d:list){int vid=d.getDevice().getVendorId();if(vid==0x1a86||vid==0x10c4){if(chosen!=null){status("More than one serial device: connect only RTR-520.");return;}chosen=d;}}
  if(chosen==null){usbDescription("No serial data device. Connect a data-capable OTG cable; if the OnePlus shows charging only, replug and allow USB. Close OpenBot.");return;}
  UsbDevice d=chosen.getDevice();
  if(!usbManager.hasPermission(d)){usbRequested=true;usbRequestAt=RobotLink.now();pendingDeviceId=d.getDeviceId();usbDescription("Serial board detected — approve Android USB access.");Intent intent=new Intent(USB_PERMISSION).setPackage(getPackageName());int flags=PendingIntent.FLAG_UPDATE_CURRENT|(Build.VERSION.SDK_INT>=31?PendingIntent.FLAG_MUTABLE:0);usbManager.requestPermission(d,PendingIntent.getBroadcast(this,d.getDeviceId(),intent,flags|PendingIntent.FLAG_ONE_SHOT));return;}
  try{
   connection=usbManager.openDevice(d);if(connection==null)throw new IllegalStateException("USB permission/open failed");
   device=d;port=chosen.getPorts().get(0);port.open(connection);port.setParameters(115200,8,UsbSerialPort.STOPBITS_1,UsbSerialPort.PARITY_NONE);
   final UsbSerialPort opened=port;
   reader=new SerialInputOutputManager(port,new SerialInputOutputManager.Listener(){
    @Override public void onNewData(byte[] data){if(port==opened)robot.serialBytes(data);}
    @Override public void onRunError(Exception e){runOnUiThread(()->{if(port==opened){closeUsb();status("USB serial error. Reconnect cable.");}});}
   });
   robot.serial(port);reader.start();usbDescription("USB serial data open — waiting for RTR-520 firmware.");
  }catch(Exception e){closeUsb();usbDescription("USB serial open failed. Close OpenBot; unplug and reconnect.");}
 }
 private void closeUsb(){
  if(port==null&&connection==null)return;robot.serial(null);
  if(reader!=null){reader.stop();reader=null;}
  if(port!=null){try{port.write("c0,0\n".getBytes(java.nio.charset.StandardCharsets.US_ASCII),100);}catch(Exception ignored){}try{port.close();}catch(Exception ignored){}port=null;}
  if(connection!=null){connection.close();connection=null;}device=null;
 }
 private void startAr(){
  if(!resumed||session!=null)return;
  if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED){requestPermissions(new String[]{Manifest.permission.CAMERA},7);return;}
  try{
   double cm=Double.parseDouble(height.getText().toString());if(!Double.isFinite(cm)||cm<8||cm>100){status("Measure the lens height and enter 8–100 cm.");return;}
   if(ArCoreApk.getInstance().requestInstall(this,!installRequested)==ArCoreApk.InstallStatus.INSTALL_REQUESTED){installRequested=true;return;}
   session=new Session(this);Config config=new Config(session);config.setFocusMode(Config.FocusMode.AUTO);config.setPlaneFindingMode(Config.PlaneFindingMode.HORIZONTAL);
   config.setUpdateMode(Config.UpdateMode.LATEST_CAMERA_IMAGE);boolean full=session.isDepthModeSupported(Config.DepthMode.AUTOMATIC);boolean depth=full||session.isDepthModeSupported(Config.DepthMode.RAW_DEPTH_ONLY);if(depth)config.setDepthMode(full?Config.DepthMode.AUTOMATIC:Config.DepthMode.RAW_DEPTH_ONLY);boolean usePersistent=persistent.isChecked();
   session.configure(config);
   getPreferences(MODE_PRIVATE).edit().putString("height",height.getText().toString()).apply();
   robot.newSession(usePersistent);robot.setDepthSupported(depth);camera.configure(session,cm/100,usePersistent);session.resume();gl.onResume();status(depth?"ARCore started. Move slowly to observe textured floor.":"ARCore started; depth unavailable, autonomous mode disabled.");
  }catch(Exception e){stopAr();status("ARCore could not start. Install/update Google Play Services for AR and allow camera.");}
 }
 private void stopAr(){robot.trackingLost();robot.recover("Tracking paused — stopped.");gl.onPause();camera.configure(null,.25,false);if(session!=null){try{session.pause();session.close();}catch(Exception ignored){}session=null;}}
 @Override public void onRequestPermissionsResult(int requestCode,String[] permissions,int[] results){super.onRequestPermissionsResult(requestCode,permissions,results);if(requestCode==7&&results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED)startAr();}
 private void usbDescription(String text){robot.usbDescription(text);runOnUiThread(()->{if(usbStatus!=null)usbStatus.setText(text);});}
 @Override public void navigationStatus(String u,String m){runOnUiThread(()->{if(usbStatus!=null)usbStatus.setText(u);if(mapStatus!=null)mapStatus.setText(m);});}
 @Override public void status(String text){runOnUiThread(()->{if(status!=null)status.setText(text);if(preview!=null)preview.setVisibility(robot.previewRequested()?View.VISIBLE:View.INVISIBLE);});}
 @Override public void announce(String slot){runOnUiThread(()->{if(resumed&&ttsReady&&tts!=null)tts.speak("kitchen".equals(slot)?"Kitchen waypoint reached. Please check delivery.":"Living room waypoint reached. Please check delivery.",android.speech.tts.TextToSpeech.QUEUE_FLUSH,null,"delivery");});}
 @Override public void persistLocalStop(boolean locked){getPreferences(MODE_PRIVATE).edit().putBoolean("localStop",locked).apply();}
 @Override public int battery(){BatteryManager b=(BatteryManager)getSystemService(BATTERY_SERVICE);return b!=null?b.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY):-1;}
}
