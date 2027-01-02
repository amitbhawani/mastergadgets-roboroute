package com.mastergadgets.deliveryrobot;

import java.nio.ByteBuffer;
import java.util.*;
import com.google.ar.core.Pose;
import org.json.JSONArray;

/** Associate repeatable FAST corners with recent local raw depth, or
 * triangulate them from two translated camera poses. No image persistence. */
final class MetricCorners {
 private static final int[] X={0,1,2,3,3,3,2,1,0,-1,-2,-3,-3,-3,-2,-1};
 private static final int[] Y={-3,-3,-2,-1,0,1,2,3,3,3,2,1,0,-1,-2,-3};
 private record Point(int x,int y,int score){}
 private record Corner(int x,int y,float[] ray,String hex,long hi,long lo){}
 private record View(long time,float[] centre,List<Corner> features){}
 private final Deque<View> prior=new ArrayDeque<>();
 private List<float[]> depth=Collections.emptyList();
 private long time=-1;
 void reset(){prior.clear();depth=Collections.emptyList();time=-1;}
 void depth(List<float[]> points,long t){depth=points;time=t;}
 private static int fast(byte[] image,int w,int i){
  int c=image[i]&255,b=0,d=0,peak=0;
  for(int k=0;k<24;k++){
   int j=k&15,l=(image[i+Y[j]*w+X[j]]&255)-c;
   b=l>18?b+1:0;d=l< -18?d+1:0;peak+=Math.abs(l);
   if(b>=9||d>=9)return peak*24/(k+1);
   if(k==15&&b==0&&d==0)break;
  }
  return 0;
 }
 private static float dot(float[] a,float[] b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
 private static float[] delta(float[] a,float[] b){return new float[]{a[0]-b[0],a[1]-b[1],a[2]-b[2]};}
 private static float[] at(float[] p,float[] d,double s){return new float[]{(float)(p[0]+s*d[0]),(float)(p[1]+s*d[1]),(float)(p[2]+s*d[2])};}
 private static Corner nearest(Corner a,List<Corner> items){
  int best=129,next=129;Corner chosen=null;
  for(Corner b:items){
   int n=Long.bitCount(a.hi^b.hi)+Long.bitCount(a.lo^b.lo);
   if(n<best){next=best;best=n;chosen=b;}else if(n<next)next=n;
  }
  return best<=25&&best<.76*next?chosen:null;
 }
 private static float[] triangulate(Corner a,View view,View prev){
  float[] base=delta(prev.centre,view.centre);
  double d2=dot(base,base);
  if(d2<.0144||d2>1.44)return null;
  Corner b=nearest(a,prev.features);
  if(b==null||nearest(b,view.features)!=a)return null;
  double c=dot(a.ray,b.ray),det=1-c*c;if(det<.005||c<.4)return null;
  double u=dot(a.ray,base),v=dot(b.ray,base),s=(u-c*v)/det,t=(c*u-v)/det;
  if(s<.35||t<.35||s>5||t>5)return null;
  float[] p=at(view.centre,a.ray,s),q=at(prev.centre,b.ray,t),gap=delta(p,q);
  if(dot(gap,gap)>.000625)return null;
  return p;
 }
 void supplement(long now,Pose camera,ByteBuffer raw,android.media.Image.Plane plane,int width,int height,
                 double fx,double fy,double cx,double cy,double scale,JSONArray out,List<int[]> occupied)throws Exception{
  int stride=Math.max(1,(int)Math.round(scale)),w=width/stride,h=height/stride;
  if(w<48||h<48||fx<=0||fy<=0)return;
  byte[] data=new byte[w*h];
  int row=plane.getRowStride(),pixel=plane.getPixelStride();
  for(int y=0;y<h;y++)for(int x=0;x<w;x++)data[y*w+x]=raw.get(stride*(y*row+x*pixel));
  List<Point> peaks=new ArrayList<>();
  int edge=(int)Math.ceil(12*scale/stride);
  for(int y=edge;y<h-edge;y+=16)for(int x=edge;x<w-edge;x+=16){
   int best=0,px=0,py=0;
   for(int j=y;j<Math.min(h-edge,y+16);j++)for(int i=x;i<Math.min(w-edge,x+16);i++){
    int score=fast(data,w,j*w+i);if(score>best){best=score;px=i;py=j;}
   }
   if(best>0)peaks.add(new Point(px*stride,py*stride,best));
  }
  peaks.sort(Comparator.comparingInt(Point::score).reversed());
  List<Corner> list=new ArrayList<>();
  for(Point p:peaks){
   if(list.size()>=220)break;
   String hash=NaturalLandmarks.descriptor(raw,plane,p.x,p.y,scale);if(hash==null)continue;
   float[] ray=camera.rotateVector(new float[]{(float)((p.x-cx)/fx),(float)((cy-p.y)/fy),-1});
   float n=(float)Math.sqrt(dot(ray,ray));for(int j=0;j<3;j++)ray[j]/=n;
   list.add(new Corner(p.x,p.y,ray,hash,Long.parseUnsignedLong(hash.substring(0,16),16),Long.parseUnsignedLong(hash.substring(16),16)));
  }
  View current=new View(now,camera.getTranslation(),list);
  while(!prior.isEmpty()&&(now-prior.getFirst().time>2400||prior.size()>3))prior.removeFirst();
  List<float[]> projected=new ArrayList<>();Pose inv=camera.inverse();
  if(time>=0&&now>=time&&now-time<=260)for(float[] point:depth){
   float[] p=inv.transformPoint(point);
   if(p[2]<-.35f&&p[2]>-4)projected.add(new float[]{(float)(cx-fx*p[0]/p[2]),(float)(cy+fy*p[1]/p[2]),-p[2]});
  }
  for(Corner k:list){
   if(out.length()>=96)break;
   boolean close=false;for(int[] q:occupied)if(Math.hypot(q[0]-k.x,q[1]-k.y)<12*scale){close=true;break;}
   if(close)continue;
   float near=10,far=0,z=0;double best=6*scale;
   for(float[] p:projected){
    double d=Math.hypot(p[0]-k.x,p[1]-k.y);
    if(d<=8*scale){near=Math.min(near,p[2]);far=Math.max(far,p[2]);}
    if(d<best){z=p[2];best=d;}
   }
   float[] xyz=null;
   if(z>0&&far-near<.12)xyz=camera.transformPoint(new float[]{(float)((k.x-cx)*z/fx),(float)((cy-k.y)*z/fy),-z});
   if(xyz==null)for(View old:prior){xyz=triangulate(k,current,old);if(xyz!=null)break;}
   if(xyz==null)continue;
   JSONArray item=new JSONArray();for(float n:xyz)item.put(Math.round(n*1000)/1000.0);
   out.put(item.put(k.hex));occupied.add(new int[]{k.x,k.y});
  }
  prior.addLast(current);
 }
}
