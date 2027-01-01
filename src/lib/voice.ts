import { PermissionsAndroid, Platform } from 'react-native';
import { RtcIceCandidateInit, VoicePeerState, WireMsg } from './types';
import {
  callLimits,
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
  pendingNegotiation: boolean;
  remoteAudioStream: any | null;
  remoteVideoStream: any | null;
  remoteStreamUrl: string | null;
  videoSender: any | null;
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
  let camOn = false;
  let camBusy = false;
  let facing: 'user' | 'environment' = 'user';
  let dataSaver = false;
  let localSpeaking = false;
  let error: string | null = null;
  let localAudioStream: any | null = null;
  let localVideoStream: any | null = null;
  let localStreamUrl: string | null = null;
  let statsTimer: ReturnType<typeof setInterval> | null = null;

  const peerMeta = new Map<string, { joined: boolean; muted: boolean; camOn: boolean; facing?: 'user' | 'environment' }>();
  const conns = new Map<string, NativePeerSlot>();

  const emit = (): void => {
    const peers: Record<string, VoicePeerState> = {};
    for (const [id, meta] of peerMeta.entries()) {
      if (!meta.joined) continue;
      const slot = conns.get(id);
      peers[id] = {
        joined: true,
        muted: meta.muted,
        camOn: meta.camOn,
        facing: meta.facing,
        speaking: slot?.speaking ?? false,
        connected: slot?.connected ?? false,
        streamUrl: meta.camOn ? (slot?.remoteStreamUrl ?? null) : null,
      };
    }
    onUpdate({
      joined,
      joining,
      muted,
      deafened,
      camOn,
      camBusy,
      facing,
      localSpeaking,
      localStreamUrl: camOn ? localStreamUrl : null,
      localWebStream: null,
      error,
      peers,
    });
  };

  const broadcastState = (): void => {
    if (!joined) return;
    send({ t: 'voice-state', from: me, joined: true, muted, cam: camOn, facing });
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
    const limits = callLimits(dataSaver);
    try {
      const senders = pc.getSenders?.() ?? [];
      for (const sender of senders) {
        const kind = sender.track?.kind;
        if (kind !== 'audio' && kind !== 'video') continue;
        const params = sender.getParameters?.();
        if (!params) continue;
        if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
        params.encodings[0].maxBitrate = kind === 'audio' ? limits.audioBitrate : limits.videoBitrate;
        void sender.setParameters(params).catch(() => {});
      }
    } catch {
      /* ignore */
    }
  };

  const applyDeafenToSlot = (slot: NativePeerSlot): void => {
    try {
      const tracks = slot.remoteAudioStream?.getAudioTracks?.() ?? [];
      for (const tr of tracks) {
        tr.enabled = !deafened;
      }
    } catch {
      /* ignore */
    }
  };

  const renegotiatePeer = async (peerId: string): Promise<void> => {
    const slot = conns.get(peerId);
    if (!joined || !slot) return;
    if (slot.pc.signalingState !== 'stable') {
      slot.pendingNegotiation = true;
      return;
    }
    try {
      const offer = await slot.pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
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

  const ensurePeer = (peerId: string): NativePeerSlot | null => {
    const existing = conns.get(peerId);
    if (existing) return existing;
    const webrtc = loadWebRtc();
    if (!webrtc || (!localAudioStream && !localVideoStream)) return null;

    const { RTCPeerConnection, MediaStream } = webrtc;
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

    const slot: NativePeerSlot = {
      pc,
      remoteDescSet: false,
      pendingIce: [],
      pendingNegotiation: false,
      remoteAudioStream: null,
      remoteVideoStream: null,
      remoteStreamUrl: null,
      videoSender: null,
      connected: false,
      speaking: false,
    };
    conns.set(peerId, slot);

    try {
      if (localAudioStream) {
        for (const track of localAudioStream.getAudioTracks()) {
          pc.addTrack(track, localAudioStream);
        }
      }
      if (camOn && localVideoStream) {
        for (const track of localVideoStream.getVideoTracks()) {
          slot.videoSender = pc.addTrack(track, localVideoStream);
        }
      }
      applyBitrateToPc(pc);
    } catch {
      /* ignore */
    }

    pc.onicecandidate = (ev: any) => {
      if (!ev?.candidate?.candidate || !joined) return;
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
      const track = ev?.track;
      const incoming = ev?.streams?.[0] ?? null;
      if (track?.kind === 'video') {
        const vStream = MediaStream ? new MediaStream([track]) : incoming;
        slot.remoteVideoStream = vStream;
        slot.remoteStreamUrl = vStream?.toURL?.() ?? null;
      } else {
        const aStream = incoming ?? (MediaStream && track ? new MediaStream([track]) : null);
        if (aStream) {
          slot.remoteAudioStream = aStream;
          applyDeafenToSlot(slot);
        }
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
      if (st === 'failed' && me < peerId && joined) {
        try {
          pc.restartIce?.();
          void renegotiatePeer(peerId);
        } catch {
          /* ignore */
        }
      }
      emit();
    };

    return slot;
  };

  const initiateOffer = async (peerId: string): Promise<void> => {
    if (!joined) return;
    const slot = ensurePeer(peerId);
    if (!slot) return;
    await renegotiatePeer(peerId);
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

  const stopLocalCamera = (): void => {
    try {
      const tracks = localVideoStream?.getTracks?.() ?? [];
      for (const tr of tracks) tr.stop();
      localVideoStream?.release?.();
    } catch {
      /* ignore */
    }
    localVideoStream = null;
    localStreamUrl = null;
    camOn = false;
  };

  const join = async (): Promise<void> => {
    if (joined || joining) return;
    joining = true;
    error = null;
    emit();

    const webrtc = loadWebRtc();
    if (!webrtc) {
      joining = false;
      error = 'Voice & video chat require the installed Cinevo app build.';
      emit();
      return;
    }

    try {
      if (Platform.OS === 'android') {
        const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
          title: 'Microphone access',
          message: 'Cinevo needs microphone access for room voice and video chat.',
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

      localAudioStream = stream;
      joined = true;
      joining = false;
      muted = false;
      error = null;
      emit();

      broadcastState();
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

  const setCameraEnabled = async (enabled: boolean): Promise<void> => {
    if (camBusy || enabled === camOn) return;
    camBusy = true;
    error = null;
    emit();

    const webrtc = loadWebRtc();
    if (!webrtc) {
      camBusy = false;
      error = 'Video call requires the installed Cinevo app build.';
      emit();
      return;
    }

    try {
      if (!enabled) {
        stopLocalCamera();
        for (const slot of conns.values()) {
          if (slot.videoSender?.replaceTrack) {
            void slot.videoSender.replaceTrack(null).catch(() => {});
          }
        }
        camBusy = false;
        broadcastState();
        emit();
        return;
      }

      if (!joined) {
        await join();
        if (!joined) {
          // Graceful fallback: create an empty audio-muted MediaStream so camera-only still connects
          const { MediaStream } = webrtc;
          if (MediaStream) {
            localAudioStream = new MediaStream();
            joined = true;
            muted = true;
            error = null;
          } else {
            camBusy = false;
            emit();
            return;
          }
        }
      }

      if (Platform.OS === 'android') {
        const camRes = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA, {
          title: 'Camera access',
          message: 'Cinevo needs camera access to share your live video with friends in the room.',
          buttonPositive: 'Allow',
          buttonNegative: 'Cancel',
        });
        if (camRes !== PermissionsAndroid.RESULTS.GRANTED) {
          camBusy = false;
          error = 'Camera permission denied.';
          emit();
          return;
        }
      }

      const limits = callLimits(dataSaver);
      const stream = await webrtc.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: facing,
          width: limits.width,
          height: limits.height,
          frameRate: limits.frameRate,
        },
      });
      const vTrack = stream.getVideoTracks?.()[0];
      if (!vTrack) {
        camBusy = false;
        error = 'Camera stream unavailable.';
        emit();
        return;
      }

      localVideoStream = stream;
      localStreamUrl = stream.toURL?.() ?? null;
      camOn = true;
      camBusy = false;
      broadcastState();
      emit();

      for (const [peerId, meta] of peerMeta.entries()) {
        if (!meta.joined) continue;
        const slot = conns.get(peerId);
        if (!slot) {
          if (me < peerId) void initiateOffer(peerId);
          continue;
        }
        if (slot.videoSender?.replaceTrack) {
          await slot.videoSender.replaceTrack(vTrack).catch(() => {});
          applyBitrateToPc(slot.pc);
        } else {
          slot.videoSender = slot.pc.addTrack(vTrack, stream);
          applyBitrateToPc(slot.pc);
          void renegotiatePeer(peerId);
        }
      }
    } catch {
      stopLocalCamera();
      camBusy = false;
      error = 'Could not start camera.';
      emit();
    }
  };

  const toggleCamera = async (): Promise<void> => {
    await setCameraEnabled(!camOn);
  };

  const flipCamera = async (): Promise<void> => {
    const nextFacing: 'user' | 'environment' = facing === 'user' ? 'environment' : 'user';
    facing = nextFacing;
    const vTrack = localVideoStream?.getVideoTracks?.()[0];
    if (camOn && vTrack?._switchCamera) {
      try {
        vTrack._switchCamera();
      } catch {
        /* ignore switch error */
      }
    }
    broadcastState();
    emit();
  };

  const leave = (): void => {
    if (!joined && !joining && !localAudioStream && !localVideoStream) return;
    stopStatsPolling();
    for (const peerId of [...conns.keys()]) {
      send({ t: 'rtc', from: me, to: peerId, kind: 'bye' });
      closePeer(peerId);
    }
    stopLocalCamera();
    try {
      const tracks = localAudioStream?.getTracks?.() ?? [];
      for (const tr of tracks) tr.stop();
      localAudioStream?.release?.();
    } catch {
      /* ignore */
    }
    localAudioStream = null;
    const wasJoined = joined;
    joined = false;
    joining = false;
    muted = false;
    camBusy = false;
    if (wasJoined) {
      send({ t: 'voice-state', from: me, joined: false, muted: true, cam: false, facing });
    }
    emit();
  };

  const setMuted = (nextMuted: boolean): void => {
    muted = nextMuted;
    if (nextMuted) localSpeaking = false;
    try {
      const tracks = localAudioStream?.getAudioTracks?.() ?? [];
      for (const tr of tracks) tr.enabled = !nextMuted;
    } catch {
      /* ignore */
    }
    broadcastState();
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
    broadcastState();
  };

  const handleSignal = (msg: WireMsg): void => {
    if (msg.t === 'voice-state') {
      const prev = peerMeta.get(msg.from);
      if (!msg.joined) {
        peerMeta.set(msg.from, { joined: false, muted: true, camOn: false });
        closePeer(msg.from);
        emit();
        return;
      }
      peerMeta.set(msg.from, {
        joined: true,
        muted: msg.muted,
        camOn: Boolean(msg.cam),
        facing: msg.facing,
      });
      if (joined) {
        if (!prev?.joined) {
          broadcastState();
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

    if (!joined || (!localAudioStream && !localVideoStream)) return;
    const webrtc = loadWebRtc();
    if (!webrtc) return;
    const { RTCSessionDescription, RTCIceCandidate } = webrtc;

    if (msg.kind === 'offer' && msg.sdp) {
      const slot = ensurePeer(msg.from);
      if (!slot) return;
      void (async () => {
        try {
          const offerCollision = slot.pc.signalingState !== 'stable';
          if (offerCollision && me < msg.from) {
            slot.pendingNegotiation = true;
            return;
          }
          if (offerCollision) {
            await slot.pc.setLocalDescription({ type: 'rollback' });
          }
          await slot.pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: msg.sdp }));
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
          if (slot.pendingNegotiation) {
            slot.pendingNegotiation = false;
            void renegotiatePeer(msg.from);
          }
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
          await slot.pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: msg.sdp }));
          slot.remoteDescSet = true;
          while (slot.pendingIce.length > 0) {
            const c = slot.pendingIce.shift()!;
            await slot.pc.addIceCandidate(new RTCIceCandidate(c));
          }
          if (slot.pendingNegotiation) {
            slot.pendingNegotiation = false;
            void renegotiatePeer(msg.from);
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
    setCameraEnabled,
    toggleCamera,
    flipCamera,
    setDataSaver,
    broadcastStateIfJoined,
    handleSignal,
    syncParticipants,
    destroy,
  };
}
