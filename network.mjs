import {isIPv4} from 'node:net';
export function isPrivateIPv4(ip){return typeof ip==='string'&&isIPv4(ip)&&/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(ip);}
export function lanAddresses(interfaces={},override=''){
 const found=new Set();
 if(isPrivateIPv4(override))found.add(override);
 for(const list of Object.values(interfaces||{}))for(const i of list||[])if((i.family==='IPv4'||i.family===4)&&!i.internal&&isPrivateIPv4(i.address))found.add(i.address);
 return [...found];
}
export function pairingLines(addresses,port,key,sim){
 const lines=[];
 if(sim)lines.push('SIMULATOR ONLY — no phone pairing. To connect a robot, quit and open Start-Live-Robot.command.');
 for(const ip of addresses){lines.push('iPad: http://'+ip+':'+port);if(!sim)lines.push('Android pairing URL: ws://'+ip+':'+port+'/robot/'+key);}
 if(!sim&&!addresses.length)lines.push('No private Wi-Fi IPv4 address detected. On the Mac, open System Settings > Wi-Fi > Details > TCP/IP and read IPv4 Address.','Android pairing URL (replace MAC_WIFI_IP with that address): ws://MAC_WIFI_IP:'+port+'/robot/'+key);
 return lines;
}
