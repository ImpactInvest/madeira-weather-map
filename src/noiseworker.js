// Makes the cloud and sea textures off the main thread while the page loads.
import { noiseData } from './noise.js';
const d = noiseData();
self.postMessage(d, [d.shape.buffer, d.detail.buffer, d.water.buffer]);
