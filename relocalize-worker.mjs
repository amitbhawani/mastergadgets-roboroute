import {parentPort,workerData} from 'node:worker_threads';
import {findLocation} from './relocalize.mjs';
try{parentPort.postMessage(findLocation(workerData.entries,workerData.radius,workerData.points));}
catch{parentPort.postMessage({status:'match-error'});}
