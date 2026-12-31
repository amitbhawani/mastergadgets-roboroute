import test from 'node:test';
import assert from 'node:assert/strict';
import {lanAddresses,pairingLines,isPrivateIPv4} from '../network.mjs';
test('Mac LAN detection accepts both family formats, ignores loopback and link-local',()=>{
 const list={en0:[{family:4,address:'192.168.86.250',internal:false}],en1:[{family:'IPv4',address:'10.0.0.7',internal:false}],lo0:[{family:'IPv4',address:'127.0.0.1',internal:true}],other:[{family:'IPv4',address:'169.254.1.2',internal:false}]};
 assert.deepEqual(lanAddresses(list),['192.168.86.250','10.0.0.7']);
 assert.equal(isPrivateIPv4('192.168.1.999'),false);
 assert.equal(lanAddresses({},'192.168.1.20')[0],'192.168.1.20');
});
test('live pairing URL always shown even without detected address, simulator never prints secret',()=>{
 const key='a'.repeat(48),fallback=pairingLines([],8081,key,false).join('\n');
 assert.match(fallback,/No private Wi-Fi IPv4/);assert.match(fallback,/ws:\/\/MAC_WIFI_IP:8081\/robot\//);
 assert.match(pairingLines(['192.168.1.20'],8081,key,false).join('\n'),/ws:\/\/192.168.1.20:8081\/robot\//);
 assert.doesNotMatch(pairingLines(['192.168.1.20'],8081,key,true).join('\n'),/ws:\/\//);assert.doesNotMatch(pairingLines([],8081,key,true).join('\n'),new RegExp(key));
});
