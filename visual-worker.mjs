import {parentPort,workerData} from 'node:worker_threads';
import {matchVisual} from './visual-localization.mjs';
parentPort.postMessage(matchVisual(workerData.probe,workerData.frames));
