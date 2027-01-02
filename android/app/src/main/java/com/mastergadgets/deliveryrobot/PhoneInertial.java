package com.mastergadgets.deliveryrobot;

import android.content.Context;
import android.hardware.*;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import org.json.JSONObject;

/** Gravity-aligned gyroscope integration and linear acceleration. Acceleration
 * is used as a movement-quality signal, not double-integrated into position.
 * Magnetic north/GPS are deliberately not substituted for indoor coordinates. */
final class PhoneInertial implements SensorEventListener {
 private final SensorManager sm;private HandlerThread thread;
 private final Sensor gyro,gravity,linear;
 private long gravityTime,linearTime,gyroTime;private final float[] g=new float[3],base=new float[3];
 private boolean baseSet;private double yaw,rate,accel,tilt;private int epoch;
 PhoneInertial(Context c){sm=(SensorManager)c.getSystemService(Context.SENSOR_SERVICE);gyro=sm==null?null:sm.getDefaultSensor(Sensor.TYPE_GYROSCOPE);gravity=sm==null?null:sm.getDefaultSensor(Sensor.TYPE_GRAVITY);linear=sm==null?null:sm.getDefaultSensor(Sensor.TYPE_LINEAR_ACCELERATION);}
 synchronized void start(){if(thread!=null||gyro==null||gravity==null||linear==null)return;epoch++;gravityTime=linearTime=gyroTime=0;baseSet=false;yaw=rate=accel=tilt=0;thread=new HandlerThread("roboroute-imu");thread.start();Handler h=new Handler(thread.getLooper());boolean a=sm.registerListener(this,gyro,SensorManager.SENSOR_DELAY_GAME,h),b=sm.registerListener(this,gravity,SensorManager.SENSOR_DELAY_GAME,h),c=sm.registerListener(this,linear,SensorManager.SENSOR_DELAY_GAME,h);if(!a||!b||!c)stop();}
 synchronized void stop(){if(thread==null)return;sm.unregisterListener(this);thread.quitSafely();thread=null;gyroTime=0;epoch++;}
 @Override public synchronized void onSensorChanged(SensorEvent e){
  if(thread==null)return;long t=e.timestamp;float[] v=e.values;if(v.length<3)return;
  double mag=Math.sqrt(v[0]*v[0]+v[1]*v[1]+v[2]*v[2]);if(!Double.isFinite(mag))return;
  if(e.sensor.getType()==Sensor.TYPE_GRAVITY){if(mag<5||mag>15)return;gravityTime=t;for(int j=0;j<3;j++)g[j]=(float)(v[j]/mag);if(!baseSet&&linearTime>0&&Math.abs(t-linearTime)<200_000_000L&&accel<.5){System.arraycopy(g,0,base,0,3);baseSet=true;}if(baseSet)tilt=Math.acos(Math.max(-1,Math.min(1,g[0]*base[0]+g[1]*base[1]+g[2]*base[2])));}
  else if(e.sensor.getType()==Sensor.TYPE_LINEAR_ACCELERATION){linearTime=t;accel=mag;}
  else if(e.sensor.getType()==Sensor.TYPE_GYROSCOPE){if(gravityTime<=0||Math.abs(t-gravityTime)>150_000_000L){gyroTime=0;return;}double r=-(v[0]*g[0]+v[1]*g[1]+v[2]*g[2]);double dt=(t-gyroTime)/1e9;if(gyroTime>0&&dt>0&&dt<=.15)yaw+=(rate+r)*dt/2;else{epoch++;yaw=0;}rate=r;gyroTime=t;}
 }
 @Override public void onAccuracyChanged(Sensor s,int accuracy){}
 synchronized JSONObject snapshot(long now){if(thread==null||!baseSet||gyroTime<=0||linearTime<=0||gravityTime<=0)return null;long capture=gyroTime/1_000_000L,age=now-capture;if(age<0||age>250||Math.abs(gyroTime-linearTime)>250_000_000L||Math.abs(gyroTime-gravityTime)>250_000_000L)return null;try{return new JSONObject().put("capture",capture).put("age",age).put("epoch",epoch).put("yaw",yaw).put("rate",rate).put("accel",accel).put("tilt",tilt);}catch(Exception e){return null;}}
}
