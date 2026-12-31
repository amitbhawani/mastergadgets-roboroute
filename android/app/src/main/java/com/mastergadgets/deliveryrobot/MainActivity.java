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
 private static final String USB_PERMISSION="com.mastergadgets.deliveryrobot.USB_PERMISSION";
 private RobotLink robot;private SpatialCamera camera;private GLSurfaceView gl;private EditText url,height;private TextView status;private ImageView preview;
 private UsbManager usbManager;private UsbDeviceConnection connection;private volatile UsbSerialPort port;private SerialInputOutputManager reader;private UsbDevice device;
 private Session session;private boolean installRequested=false,resumed=false,usbRequested=false;
 private final BroadcastReceiver usbEvents=new BroadcastReceiver(){
  @Override public void onReceive(Context c,Intent i){String action=i.getAction();
   if(USB_PERMISSION.equals(action)){usbRequested=false;if(i.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED,false)&&resumed)openUsb();else status("USB permission not granted.");}
   else if(UsbManager.ACTION_USB_DEVICE_ATTACHED.equals(action)){if(resumed)openUsb();}
   else if(UsbManager.ACTION_USB_DEVICE_DETACHED.equals(action)){UsbDevice d=i.getParcelableExtra(UsbManager.EXTRA_DEVICE);if(device!=null&&device.equals(d)){closeUsb();status("Robot USB detached.");}}
  }
 };
 @Override public void onCreate(Bundle b){
  super.onCreate(b);getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
  usbManager=(UsbManager)getSystemService(Context.USB_SERVICE);
  robot=new RobotLink(this);
  LinearLayout root=new LinearLayout(this);root.setPadding(16,12,16,12);root.setOrientation(LinearLayout.HORIZONTAL);root.setBackgroundColor(Color.rgb(16,25,35));
  ScrollView scroll=new ScrollView(this);root.addView(scroll,new LinearLayout.LayoutParams(0,-1,1.3f));LinearLayout controls=new LinearLayout(this);controls.setOrientation(LinearLayout.VERTICAL);controls.setPadding(0,0,14,0);scroll.addView(controls,new ScrollView.LayoutParams(-1,-2));
  TextView title=new TextView(this);title.setText("MG Delivery Robot · V2.0 RC1");title.setTextSize(20);title.setTextColor(Color.WHITE);controls.addView(title);
  TextView hint=new TextView(this);hint.setText("Enter the private Huawei pairing URL from your Mac. Keep this app visible.");controls.addView(hint);
  url=new EditText(this);url.setSingleLine(true);url.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_URI);url.setHint("ws://192.168…/robot/…");url.setText(getPreferences(MODE_PRIVATE).getString("url",""));controls.addView(url,new LinearLayout.LayoutParams(-1,-2));
  Button connect=new Button(this);connect.setText("Connect Mac");connect.setOnClickListener(v->{String u=url.getText().toString().trim();if(robot.connect(u))getPreferences(MODE_PRIVATE).edit().putString("url",u).apply();openUsb();});controls.addView(connect);
  LinearLayout heights=new LinearLayout(this);TextView label=new TextView(this);label.setText("Lens height above floor (cm)");heights.addView(label);height=new EditText(this);height.setSingleLine(true);height.setInputType(2);height.setText(getPreferences(MODE_PRIVATE).getString("height","25"));heights.addView(height,new LinearLayout.LayoutParams(0,-2,1));controls.addView(heights);
  Button ar=new Button(this);ar.setText("Start / reset tracking");ar.setOnClickListener(v->{stopAr();startAr();});controls.addView(ar);
  LinearLayout actions=new LinearLayout(this);Button enable=new Button(this);enable.setText("Enable control");enable.setOnClickListener(v->{if(resumed)robot.enable();});actions.addView(enable,new LinearLayout.LayoutParams(0,-2,1));Button stop=new Button(this);stop.setText("STOP");stop.setBackgroundColor(Color.rgb(161,34,54));stop.setTextColor(Color.WHITE);stop.setOnClickListener(v->robot.stop("Phone emergency stop."));actions.addView(stop,new LinearLayout.LayoutParams(0,-2,1));controls.addView(actions);
  status=new TextView(this);status.setText("Disarmed. Connect USB and Mac.");status.setTextSize(13);controls.addView(status);
  LinearLayout view=new LinearLayout(this);view.setOrientation(LinearLayout.VERTICAL);root.addView(view,new LinearLayout.LayoutParams(0,-1,1));
  preview=new ImageView(this);preview.setScaleType(ImageView.ScaleType.FIT_CENTER);view.addView(preview,new LinearLayout.LayoutParams(-1,0,1));
  gl=new GLSurfaceView(this);gl.setEGLContextClientVersion(2);camera=new SpatialCamera(robot,jpeg->runOnUiThread(()->{if(resumed)preview.setImageBitmap(BitmapFactory.decodeByteArray(jpeg,0,jpeg.length));}));gl.setRenderer(camera);gl.setRenderMode(GLSurfaceView.RENDERMODE_CONTINUOUSLY);view.addView(gl,new LinearLayout.LayoutParams(2,2));
  setContentView(root);
  IntentFilter filter=new IntentFilter(USB_PERMISSION);filter.addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED);filter.addAction(UsbManager.ACTION_USB_DEVICE_DETACHED);
  if(Build.VERSION.SDK_INT>=33)registerReceiver(usbEvents,filter,Context.RECEIVER_NOT_EXPORTED);else registerReceiver(usbEvents,filter);
 }
 @Override protected void onResume(){super.onResume();resumed=true;robot.setActive(true);openUsb();startAr();}
 @Override protected void onPause(){resumed=false;robot.setActive(false);stopAr();closeUsb();super.onPause();}
 @Override protected void onDestroy(){try{unregisterReceiver(usbEvents);}catch(Exception ignored){}closeUsb();robot.close();super.onDestroy();}
 private void openUsb(){
  if(port!=null||usbRequested||!resumed)return;
  List<UsbSerialDriver> list=UsbSerialProber.getDefaultProber().findAllDrivers(usbManager);
  // The official RTR front USB board is CH340G or CP2102N. Refuse all other USB devices.
  UsbSerialDriver chosen=null;for(UsbSerialDriver d:list){int vid=d.getDevice().getVendorId();if(vid==0x1a86||vid==0x10c4){if(chosen!=null){status("More than one serial device: connect only RTR-520.");return;}chosen=d;}}
  if(chosen==null){status("Connect RTR-520 via USB OTG. Close the official OpenBot app first.");return;}
  UsbDevice d=chosen.getDevice();
  if(!usbManager.hasPermission(d)){usbRequested=true;Intent intent=new Intent(USB_PERMISSION).setPackage(getPackageName());int flags=PendingIntent.FLAG_UPDATE_CURRENT|(Build.VERSION.SDK_INT>=31?PendingIntent.FLAG_MUTABLE:0);usbManager.requestPermission(d,PendingIntent.getBroadcast(this,0,intent,flags));return;}
  try{
   connection=usbManager.openDevice(d);if(connection==null)throw new IllegalStateException("USB permission/open failed");
   device=d;port=chosen.getPorts().get(0);port.open(connection);port.setParameters(115200,8,UsbSerialPort.STOPBITS_1,UsbSerialPort.PARITY_NONE);
   final UsbSerialPort opened=port;
   reader=new SerialInputOutputManager(port,new SerialInputOutputManager.Listener(){
    @Override public void onNewData(byte[] data){if(port==opened)robot.serialBytes(data);}
    @Override public void onRunError(Exception e){runOnUiThread(()->{if(port==opened){closeUsb();status("USB serial error. Reconnect cable.");}});}
   });
   robot.serial(port);reader.start();status("USB open; detecting RTR-520 firmware.");
  }catch(Exception e){closeUsb();status("Unable to open robot USB: close stock OpenBot and reconnect.");}
 }
 private void closeUsb(){
  robot.stop("USB stopped.");robot.serial(null);
  if(reader!=null){reader.stop();reader=null;}
  if(port!=null){try{port.write("c0,0\n".getBytes(java.nio.charset.StandardCharsets.US_ASCII),100);}catch(Exception ignored){}try{port.close();}catch(Exception ignored){}port=null;}
  if(connection!=null){connection.close();connection=null;}device=null;
 }
 private void startAr(){
  if(!resumed||session!=null)return;
  if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED){requestPermissions(new String[]{Manifest.permission.CAMERA},7);return;}
  try{
   double cm=Double.parseDouble(height.getText().toString());if(cm<8||cm>100){status("Measure the lens height and enter 8–100 cm.");return;}
   if(ArCoreApk.getInstance().requestInstall(this,!installRequested)==ArCoreApk.InstallStatus.INSTALL_REQUESTED){installRequested=true;return;}
   session=new Session(this);Config config=new Config(session);config.setFocusMode(Config.FocusMode.AUTO);config.setPlaneFindingMode(Config.PlaneFindingMode.HORIZONTAL);
   config.setUpdateMode(Config.UpdateMode.LATEST_CAMERA_IMAGE);boolean depth=session.isDepthModeSupported(Config.DepthMode.AUTOMATIC);if(depth)config.setDepthMode(Config.DepthMode.AUTOMATIC);session.configure(config);
   getPreferences(MODE_PRIVATE).edit().putString("height",height.getText().toString()).apply();
   robot.newSession();robot.setDepthSupported(depth);camera.configure(session,cm/100);session.resume();gl.onResume();status(depth?"ARCore started. Move slowly to observe textured floor.":"ARCore started; depth unavailable, autonomous mode disabled.");
  }catch(Exception e){stopAr();status("ARCore could not start. Install/update Google Play Services for AR and allow camera.");}
 }
 private void stopAr(){robot.trackingLost();robot.stop("Tracking paused; control disabled.");gl.onPause();camera.configure(null,.25);if(session!=null){try{session.pause();session.close();}catch(Exception ignored){}session=null;}}
 @Override public void onRequestPermissionsResult(int requestCode,String[] permissions,int[] results){super.onRequestPermissionsResult(requestCode,permissions,results);if(requestCode==7&&results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED)startAr();}
 @Override public void status(String text){runOnUiThread(()->{if(status!=null)status.setText(text);});}
 @Override public int battery(){BatteryManager b=(BatteryManager)getSystemService(BATTERY_SERVICE);return b!=null?b.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY):-1;}
}
