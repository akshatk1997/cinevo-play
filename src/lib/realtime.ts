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

  static topicFor(code: string, pin?: string): string {
    return `cinevo/v1/${code.toUpperCase()}${pin ? `-${pin}` : ''}`;
  }

  connect(opts: { broker: string; code: string; me: string; pin?: string; handlers: RoomMessageHandlers }): void {
    this.disconnect();
    this.me = opts.me;
    this.pin = opts.pin;
    this.handlers = opts.handlers;
    this.topic = RoomChannel.topicFor(opts.code, opts.pin);
    opts.handlers.onStatus('connecting');
    try {
      this.client = mqtt.connect(opts.broker, {
        clientId: `cinevo_${opts.me.slice(-8)}_${Math.floor(Math.random() * 1e5)}`,
        clean: true,
        keepalive: 30,
        reconnectPeriod: 4000,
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
      c.subscribe(this.topic, { qos: 0 });
      this.handlers?.onStatus('online');
    });
    c.on('reconnect', () => this.handlers?.onStatus('offline'));
    c.on('close', () => {
      if (!c.connected) this.handlers?.onStatus('offline');
    });
    c.on('error', () => {
      /* reconnect loop handles it */
    });
    c.on('message', (_topic: string, payload: Uint8Array) => {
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

  publish(msg: OutMsg): void {
    if (!this.client) return;
    try {
      this.client.publish(this.topic, JSON.stringify({ ...msg, pin: this.pin }), { qos: 0 });
    } catch {
      /* dropped while reconnecting */
    }
  }

  disconnect(): void {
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
