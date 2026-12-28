/* Minimal runtime shims so the MQTT-over-WebSocket bundle runs everywhere
 * (Hermes on iOS/Android + browser on web). Safe no-ops when the real APIs exist. */
type G = Record<string, any>;
const g = globalThis as unknown as G;

if (!g.setImmediate) g.setImmediate = (fn: (...a: any[]) => void, ...a: any[]) => setTimeout(fn, 0, ...a);
if (!g.clearImmediate) g.clearImmediate = (id: any) => clearTimeout(id);
if (typeof g.process !== 'object' || g.process === null) g.process = {} as any;
if (typeof g.process.env !== 'object' || g.process.env === null) g.process.env = {};
if (typeof g.process.nextTick !== 'function') {
  g.process.nextTick = (fn: (...a: any[]) => void, ...a: any[]) =>
    Promise.resolve().then(() => fn(...a));
}

import mqtt from 'mqtt/dist/mqtt.esm.js';
import { ChannelStatus, MediaSource, OutMsg, WireMsg } from './types';

interface MqttLikeClient {
  on(event: string, cb: (...args: any[]) => void): void;
  publish(topic: string, payload: string, opts?: any): void;
  subscribe(topic: string, opts?: any, cb?: (err: any) => void): void;
  end(force?: boolean): void;
  connected: boolean;
}

export interface RoomMessageHandlers {
  onMessage: (m: WireMsg) => void;
  onStatus: (s: ChannelStatus) => void;
}

export const DEFAULT_BROKER = 'wss://broker.emqx.io:8084/mqtt';

const RELIABLE_TYPES = new Set<OutMsg['t']>(['action', 'state', 'hello', 'bye', 'rtc', 'local-rtc']);

/**
 * A room is one MQTT topic on an open-source broker (EMQX / Mosquitto, both free
 * and self-hostable). The host is the single source of truth for playback state;
 * everyone else subscribes. No accounts, no server code to run.
 */
export class RoomChannel {
  private client: MqttLikeClient | null = null;
  private topic = '';
  private me = '';
  private pin?: string;
  private handlers: RoomMessageHandlers | null = null;
  private ready = false;
  private outbox: OutMsg[] = [];

  static topicFor(code: string, pin?: string): string {
    return `cinevo/v1/${code.toUpperCase()}${pin ? `-${pin}` : ''}`;
  }

  setHandlers(handlers: RoomMessageHandlers): void {
    this.handlers = handlers;
  }

  connect(opts: { broker: string; code: string; me: string; pin?: string; handlers: RoomMessageHandlers }): void {
    this.disconnect();
    this.me = opts.me;
    this.pin = opts.pin;
    this.handlers = opts.handlers;
    this.topic = RoomChannel.topicFor(opts.code, opts.pin);
    this.ready = false;
    opts.handlers.onStatus('connecting');
    try {
      this.client = mqtt.connect(opts.broker, {
        clientId: `cinevo_${opts.me.slice(-8)}_${Math.floor(Math.random() * 1e5)}`,
        clean: true,
        keepalive: 25,
        reconnectPeriod: 3000,
        connectTimeout: 10000,
        protocolVersion: 4,
        resubscribe: true,
      }) as unknown as MqttLikeClient;
    } catch {
      opts.handlers.onStatus('offline');
      return;
    }
    const c = this.client;
    c.on('connect', () => {
      c.subscribe(this.topic, { qos: 1 }, (err: any) => {
        if (this.client !== c) return;
        if (err) {
          this.handlers?.onStatus('offline');
          return;
        }
        this.ready = true;
        this.handlers?.onStatus('online');
        this.flushOutbox();
      });
    });
    c.on('reconnect', () => {
      this.ready = false;
      this.handlers?.onStatus('offline');
    });
    c.on('offline', () => {
      this.ready = false;
      this.handlers?.onStatus('offline');
    });
    c.on('close', () => {
      if (!c.connected) {
        this.ready = false;
        this.handlers?.onStatus('offline');
      }
    });
    c.on('error', () => {
      /* reconnect loop handles it */
    });
    c.on('message', (_topic: string, payload: Uint8Array | string) => {
      let msg: WireMsg | null = null;
      try {
        msg = JSON.parse(typeof payload === 'string' ? payload : new TextDecoder().decode(payload)) as WireMsg;
      } catch {
        return;
      }
      if (!msg || typeof msg.t !== 'string') return;
      if (msg.from === this.me) return; // broker echoes our own publishes
      if (this.pin && msg.pin !== this.pin) return; // wrong room pin
      this.handlers?.onMessage(msg);
    });
  }

  private flushOutbox(): void {
    if (!this.client || !this.ready || this.outbox.length === 0) return;
    const queued = this.outbox.splice(0, this.outbox.length);
    for (const msg of queued) {
      this.publishImmediate(msg);
    }
  }

  private publishImmediate(msg: OutMsg): void {
    if (!this.client) return;
    try {
      const qos = RELIABLE_TYPES.has(msg.t) ? 1 : 0;
      this.client.publish(this.topic, JSON.stringify({ ...msg, pin: this.pin }), { qos });
    } catch {
      /* dropped while reconnecting */
    }
  }

  publish(msg: OutMsg): void {
    if (!this.client) return;
    if (!this.ready || !this.client.connected) {
      // Queue critical signaling & playback commands until SUBACK completes
      if (RELIABLE_TYPES.has(msg.t) || msg.t === 'voice-state') {
        if (this.outbox.length > 40) this.outbox.shift();
        this.outbox.push(msg);
      }
      return;
    }
    this.publishImmediate(msg);
  }

  disconnect(): void {
    this.ready = false;
    this.outbox = [];
    try {
      this.client?.end(true);
    } catch {
      /* ignore */
    }
    this.client = null;
    this.handlers = null;
  }
}

export type { MediaSource };
