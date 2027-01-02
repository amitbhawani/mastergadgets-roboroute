// Explicit software-only simulation. Cannot connect to a robot.
import {CELL,wrap} from './navigation.mjs';
import {SensorWorld} from './sensor-model.mjs';
export class Simulator{
 constructor(engine,{realistic=false,idealObstacle={x0:1.4,x1:2.1,z0:-.30,z1:.30}}={}){this.realistic=realistic;this.idealObstacle=idealObstacle;this.world=new SensorWorld();this.e=engine;this.pose={x:0,z:0,yaw:0};this.seq=0;this.depthId=0;this.c={l:0,r:0};this.block=false;this.ms=0;this.session='11111111111111111111111111111111';}
 start(){this.e.newPhone();this.timer=setInterval(()=>this.tick(),100);}
 close(){clearInterval(this.timer);}
 command(c){this.c=c;}
 obstacle(v){this.block=v;this.world.walls=v?[{x0:1.4,x1:2.1,z0:-.30,z1:.30}]:[];}
 tick(){
 const l=this.c.l||0,r=this.c.r||0;const mapNav=this.c.mode==='map-nav';this.pose.yaw=wrap(this.pose.yaw+(l-r)*(mapNav?.035:.25));const v=(l+r)*(mapNav?.0125:.025);this.pose.x+=Math.cos(this.pose.yaw)*v;this.pose.z+=Math.sin(this.pose.yaw)*v;this.ms+=100;let points=[];
 // Explicit artificial training area (not a real sensed map).
 if(this.realistic)points=this.world.depth(this.pose,{frame:this.seq,dropEvery:13});
 else for(let i=-10;i<=32;i++)for(let j=-10;j<10;j++){const x=(i+.5)*CELL,z=(j+.5)*CELL;if(Math.hypot(x-this.pose.x,z-this.pose.z)>2.2)continue;const w=this.idealObstacle,hit=this.block&&x>w.x0&&x<w.x1&&z>w.z0&&z<w.z1;points.push([x,z,hit?'obstacle':'floor']);}
 this.e.report({type:'telemetry',seq:++this.seq,session:this.session,enabled:true,usb:true,board:'RTR_520',parts:['s','v','i','b','wf','wb','lf','lb','ls'],sonar:this.realistic?this.world.sonar(this.pose):this.ms<500?24:250,sonarAge:0,sonarSample:this.seq,voltage:12,voltageAge:0,low:9,rpm:[l*100,r*100],rpmAge:0,rpmCaptureMs:this.ms,tracking:true,pose:{...this.pose},poseAge:0,depthSupported:true,depthAge:0,depthId:++this.depthId,points,phoneBattery:100,bumper:this.realistic&&this.world.collides(this.pose,.32),directManualSupported:true,rcManualSupported:true,rcPower80Supported:true,anchoredPoseSupported:true,poseCaptureMs:this.ms,persistentRequested:true,mapFrame:"mg-home-landmark-v1",landmarkState:"landmark-locked",mapNavigationSupported:true,depthState:"ready",floorSource:"measured-raw-depth",exploreSupported:true});
 }
}
