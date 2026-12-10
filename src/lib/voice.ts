import { PermissionsAndroid, Platform } from 'react-native';
import { RtcIceCandidateInit, VoicePeerState, WireMsg } from './types';
import {
  ICE_SERVERS,
  VoiceController,
  VoiceSendFn,
  VoiceStateSnapshot,
  VoiceUpdateFn,
} from './voice.types';

interface NativePeerSlot {
  pc: any;
  remoteDescSet: boolean;
  pendingIce: RtcIceCandidateInit[];
  remoteStream: any | null;
  connected: boolean;
  speaking: boolean;
}

function loadWebRtc(): any | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native-webrtc');
  } catch {
    return null;
  }
}

export function createVoiceController(
  me: string,
  send: VoiceSendFn,
  onUpdate: VoiceUpdateFn
): VoiceController {
  let joined = false;
  let joining = false;
  let muted = false;
  let deafened = false;
  let dataSaver = false;
  let localSpeaking = false;
  let error: string | null = null;
  let localStream: any | null = null;
  let statsTimer: ReturnType<typeof setInterval> | null = null;

  const peerMeta = new Map<string, { joined: boolean; muted: boolean }>();
  const conns = new Map<string, NativePeerSlot>();

  const emit = (): void => {
    const peers: Record<string, VoicePeerState> = {};
    for (const [id, meta] of peerMeta.entries()) {
      if (!meta.joined) continue;
      const slot = conns.get(id);
      peers[id] = {
        joined: true,
        muted: meta.muted,
        speaking: slot?.speaking ?? false,
        connected: slot?.connected ?? false,
      };
    }
    onUpdate({
      joined,
      joining,
      muted,
      deafened,
      localSpeaking,
      error,
      peers,
    });
  };

  const closePeer = (peerId: string): void => {
    const slot = conns.get(peerId);
    if (!slot) return;
    conns.delete(peerId);
    try {
      slot.pc.onicecandidate = null;
      slot.pc.ontrack = null;
      slot.pc.onconnectionstatechange = null;
      slot.pc.close();
    } catch {
      /* ignore */
    }
  };

  const applyBitrateToPc = (pc: any): void => {
    try {
      const senders = pc.getSenders?.() ?? [];
      for (const sender of senders) {
        if (sender.track?.kind !== 'audio') continue;
        const params = sender.getParameters?.();
        if (!params) continue;
        if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
        params.encodings[0].maxBitrate = dataSaver ? 24000 : 64000;
        void sender.setParameters(params).catch(() => {});
      }
    } catch {
      /* ignore */
    }
  };

  const applyDeafenToSlot = (slot: NativePeerSlot): void => {
    try {
      const tracks = slot.remoteStream?.getAudioTracks?.() ?? [];
      for (const tr of tracks) {
        tr.enabled = !deafened;
      }
    } catch {
      /* ignore */
    }
  };

  const ensurePeer = (peerId: string): NativePeerSlot | null => {
    const existing = conns.get(peerId);
    if (existing) return existing;
    const webrtc = loadWebRtc();
    if (!webrtc || !localStream) return null;

    const { RTCPeerConnection, RTCIceCandidate } = webrtc;
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

    const slot: NativePeerSlot = {
      pc,
      remoteDescSet: false,
      pendingIce: [],
      remoteStream: null,
      connected: false,
      speaking: false,
    };
    conns.set(peerId, slot);

    try {
      for (const track of localStream.getAudioTracks()) {
        pc.addTrack(track, localStream);
      }
      applyBitrateToPc(pc);
    } catch {
      /* ignore */
    }

    pc.onicecandidate = (ev: any) => {
      if (!ev?.candidate || !joined) return;
      send({
        t: 'rtc',
        from: me,
        to: peerId,
        kind: 'ice',
        candidate: {
          candidate: ev.candidate.candidate,
          sdpMid: ev.candidate.sdpMid ?? null,
          sdpMLineIndex: ev.candidate.sdpMLineIndex ?? null,
        },
      });
    };

    pc.ontrack = (ev: any) => {
      const stream = ev?.streams?.[0] ?? null;
      if (stream) {
        slot.remoteStream = stream;
        applyDeafenToSlot(slot);
      }
      slot.connected = true;
      emit();
    };

    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      slot.connected = st === 'connected';
      if (st === 'failed' || st === 'closed') {
        slot.speaking = false;
      }
      emit();
    };

    // Keep reference for ICE flushing
    void RTCIceCandidate;
    return slot;
  };

  const initiateOffer = async (peerId: string): Promise<void> => {
    if (!joined || !localStream) return;
    const slot = ensurePeer(peerId);
    if (!slot) return;
    try {
      if (slot.pc.signalingState !== 'stable') return;
      const offer = await slot.pc.createOffer({ offerToReceiveAudio: true });
      await slot.pc.setLocalDescription(offer);
      send({
        t: 'rtc',
        from: me,
        to: peerId,
        kind: 'offer',
        sdp: offer.sdp,
      });
    } catch {
      /* ignore transient offer error */
    }
  };

  const startStatsPolling = (): void => {
    if (statsTimer) clearInterval(statsTimer);
    statsTimer = setInterval(async () => {
      if (!joined) return;
      let changed = false;
      for (const [, slot] of conns.entries()) {
        try {
          const stats = await slot.pc.getStats();
          let level = 0;
          stats?.forEach?.((report: any) => {
            if (report.type === 'inbound-rtp' && report.kind === 'audio' && typeof report.audioLevel === 'number') {
              level = Math.max(level, report.audioLevel);
            }
            if (report.type === 'media-source' && report.kind === 'audio' && typeof report.audioLevel === 'number') {
              const speakingNow = !muted && report.audioLevel > 0.015;
              if (speakingNow !== localSpeaking) {
                localSpeaking = speakingNow;
                changed = true;
              }
            }
          });
          const peerSpeak = !deafened && level > 0.015;
          if (peerSpeak !== slot.speaking) {
            slot.speaking = peerSpeak;
            changed = true;
          }
        } catch {
          /* stats unsupported on older devices */
        }
      }
      if (changed) emit();
    }, 350);
  };

  const stopStatsPolling = (): void => {
    if (statsTimer) {
      clearInterval(statsTimer);
      statsTimer = null;
    }
    localSpeaking = false;
  };

  const join = async (): Promise<void> => {
    if (joined || joining) return;
    joining = true;
    error = null;
    emit();

    const webrtc = loadWebRtc();
    if (!webrtc) {
      joining = false;
      error = 'Voice chat requires the installed Cinevo app build.';
      emit();
      return;
    }

    try {
      if (Platform.OS === 'android') {
        const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
          title: 'Microphone access',
          message: 'Cinevo needs microphone access for room voice chat.',
          buttonPositive: 'Allow',
          buttonNegative: 'Cancel',
        });
        if (res !== PermissionsAndroid.RESULTS.GRANTED) {
          joining = false;
          error = 'Microphone permission denied.';
          emit();
          return;
        }
      }

      const stream = await webrtc.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      localStream = stream;
      joined = true;
      joining = false;
      muted = false;
      error = null;
      emit();

      send({ t: 'voice-state', from: me, joined: true, muted: false });
      startStatsPolling();

      for (const [peerId, meta] of peerMeta.entries()) {
        if (meta.joined && me < peerId) {
          void initiateOffer(peerId);
        }
      }
    } catch {
      joining = false;
      joined = false;
      error = 'Could not access microphone.';
      emit();
    }
  };

  const leave = (): void => {
    if (!joined && !joining && !localStream) return;
    stopStatsPolling();
    for (const peerId of [...conns.keys()]) {
      send({ t: 'rtc', from: me, to: peerId, kind: 'bye' });
      closePeer(peerId);
    }
    try {
      const tracks = localStream?.getTracks?.() ?? [];
      for (const tr of tracks) tr.stop();
      localStream?.release?.();
    } catch {
      /* ignore */
    }
    localStream = null;
    const wasJoined = joined;
    joined = false;
    joining = false;
    muted = false;
    if (wasJoined) {
      send({ t: 'voice-state', from: me, joined: false, muted: true });
    }
    emit();
  };

  const setMuted = (nextMuted: boolean): void => {
    muted = nextMuted;
    if (nextMuted) localSpeaking = false;
    try {
      const tracks = localStream?.getAudioTracks?.() ?? [];
      for (const tr of tracks) tr.enabled = !nextMuted;
    } catch {
      /* ignore */
    }
    if (joined) {
      send({ t: 'voice-state', from: me, joined: true, muted });
    }
    emit();
  };

  const setDeafened = (nextDeafened: boolean): void => {
    deafened = nextDeafened;
    for (const slot of conns.values()) {
      applyDeafenToSlot(slot);
      if (deafened) slot.speaking = false;
    }
    emit();
  };

  const setDataSaver = (enabled: boolean): void => {
    dataSaver = enabled;
    for (const slot of conns.values()) {
      applyBitrateToPc(slot.pc);
    }
  };

  const broadcastStateIfJoined = (): void => {
    if (!joined) return;
    send({ t: 'voice-state', from: me, joined: true, muted });
  };

  const handleSignal = (msg: WireMsg): void => {
    if (msg.t === 'voice-state') {
      const prev = peerMeta.get(msg.from);
      if (!msg.joined) {
        peerMeta.set(msg.from, { joined: false, muted: true });
        closePeer(msg.from);
        emit();
        return;
      }
      peerMeta.set(msg.from, { joined: true, muted: msg.muted });
      if (joined) {
        if (!prev?.joined) {
          send({ t: 'voice-state', from: me, joined: true, muted });
        }
        if (!conns.has(msg.from) && me < msg.from) {
          void initiateOffer(msg.from);
        }
      }
      emit();
      return;
    }

    if (msg.t !== 'rtc' || msg.to !== me) return;

    if (msg.kind === 'bye') {
      closePeer(msg.from);
      emit();
      return;
    }

    if (!joined || !localStream) return;
    const webrtc = loadWebRtc();
    if (!webrtc) return;
    const { RTCSessionDescription, RTCIceCandidate } = webrtc;

    if (msg.kind === 'offer' && msg.sdp) {
      const slot = ensurePeer(msg.from);
      if (!slot) return;
      void (async () => {
        try {
          if (slot.pc.signalingState !== 'stable') {
            if (me < msg.from) return; // impolite peer wins glare
            await slot.pc.setLocalDescription({ type: 'rollback' });
          }
          await slot.pc.setRemoteDescription(
            new RTCSessionDescription({ type: 'offer', sdp: msg.sdp })
          );
          slot.remoteDescSet = true;
          while (slot.pendingIce.length > 0) {
            const c = slot.pendingIce.shift()!;
            await slot.pc.addIceCandidate(new RTCIceCandidate(c));
          }
          const answer = await slot.pc.createAnswer();
          await slot.pc.setLocalDescription(answer);
          send({
            t: 'rtc',
            from: me,
            to: msg.from,
            kind: 'answer',
            sdp: answer.sdp,
          });
        } catch {
          /* ignore signaling race */
        }
      })();
      return;
    }

    if (msg.kind === 'answer' && msg.sdp) {
      const slot = conns.get(msg.from);
      if (!slot) return;
      void (async () => {
        try {
          if (slot.pc.signalingState !== 'have-local-offer') return;
          await slot.pc.setRemoteDescription(
            new RTCSessionDescription({ type: 'answer', sdp: msg.sdp })
          );
          slot.remoteDescSet = true;
          while (slot.pendingIce.length > 0) {
            const c = slot.pendingIce.shift()!;
            await slot.pc.addIceCandidate(new RTCIceCandidate(c));
          }
        } catch {
          /* ignore */
        }
      })();
      return;
    }

    if (msg.kind === 'ice' && msg.candidate) {
      const slot = conns.get(msg.from);
      if (!slot) return;
      if (!slot.remoteDescSet) {
        slot.pendingIce.push(msg.candidate);
        return;
      }
      void slot.pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
    }
  };

  const syncParticipants = (activeIds: string[]): void => {
    const active = new Set(activeIds);
    let changed = false;
    for (const id of [...peerMeta.keys()]) {
      if (!active.has(id)) {
        peerMeta.delete(id);
        closePeer(id);
        changed = true;
      }
    }
    if (changed) emit();
  };

  const destroy = (): void => {
    leave();
    peerMeta.clear();
  };

  return {
    join,
    leave,
    setMuted,
    setDeafened,
    setDataSaver,
    broadcastStateIfJoined,
    handleSignal,
    syncParticipants,
    destroy,
  };
}
