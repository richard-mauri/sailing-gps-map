// Cloudflare adapter. Expose only the internal HTTP interface to the Worker.
import {DurableObject} from 'cloudflare:workers';
import {TrafficState,serve} from './traffic.mjs';

export class Corridor extends DurableObject {
  constructor(ctx,env) {
    super(ctx,env);
    this.stateService=new TrafficState(ctx);
  }
  fetch() { return this.stateService.snapshot(); }
}
export default {fetch:serve};
