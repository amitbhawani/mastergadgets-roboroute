package com.mastergadgets.deliveryrobot;
final class FloorStabilityTest {
 static void require(boolean ok){if(!ok)throw new AssertionError("Floor recovery stability violated");}
 public static void main(String[] args){
  FloorStability f=new FloorStability();Object plane=new Object(),other=new Object();
  for(int i=0;i<5;i++)require(!f.observe(plane,.2,0,.45,0,i*200,true));
  require(f.observe(plane,.201,0,.45,0,1000,true));
  require(!f.observe(plane,.2,.08,.45,0,1100,true)); // changed camera position
  require(!f.observe(plane,.2,.08,.45,0,2100,false)); // moving wheels
  require(!f.observe(plane,.2,0,.45,0,2200,true));  // new window
  require(!f.observe(other,.2,0,.45,0,3300,true));  // changed plane
  require(!f.observe(other,.3,0,.45,0,4400,true));  // changed height
  require(!f.observe(null,.3,0,.45,0,5500,true));  // missing plane
  System.out.println("Floor stability regression passed");
 }
}
