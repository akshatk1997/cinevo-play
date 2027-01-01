import { RtcIceCandidateInit, VoicePeerState, WireMsg } from './types';
import {
  callLimits,
  ICE_SERVERS,
  VoiceController,
  VoiceSendFn,
  VoiceStateSnapshot,
  VoiceUpdateFn,
} from './voice.types';

interface WebPeerSlot {
  pc: RTCPeerConnection;
  remoteDescSet: boolean;
  pendingIce: RtcIceCandidateInit[];
  pendingNegotiation: boolean;
  audioEl: HTMLAudioElement | null;
  remoteVideoStream: MediaStream | null;
  videoSender: RTCRtpSender | null;
  analyser: AnalyserNode | null;
  sourceNode: MediaStreamAudioSourceNode | null;
  connected: boolean;
  speaking: boolean;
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
  let localAudioStream: MediaStream | null = null;
  let localVideoStream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let localAnalyser: AnalyserNode | null = null;
  let localSource: MediaStreamAudioSourceNode | null = null;
  let meterTimer: ReturnType<typeof setInterval> | null = null;

  const peerMeta = new Map<string, { joined: boolean; muted: boolean; camOn: boolean; facing?: 'user' | 'environment' }>();
  const conns = new Map<string, WebPeerSlot>();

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
        webStream: meta.camOn ? (slot?.remoteVideoStream ?? null) : null,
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
      localStreamUrl: null,
      localWebStream: camOn ? localVideoStream : null,
      error,
      peers,
    });
  };

  const broadcastState = (): void => {
    if (!joined) return;
    send({ t: 'voice-state', from: me, joined: true, muted, cam: camOn, facing });
  };

  const ensureAudioCtx = (): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    if (audioCtx) {
      if (audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    }
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    try {
      audioCtx = new Ctx();
      return audioCtx;
    } catch {
      return null;
    }
  };

  const createAnalyser = (
    stream: MediaStream
  ): { analyser: AnalyserNode; source: MediaStreamAudioSourceNode } | null => {
    const ctx = ensureAudioCtx();
    if (!ctx || stream.getAudioTracks().length === 0) return null;
    try {
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      return { analyser, source };
    } catch {
      return null;
    }
  };

  const measureSpeaking = (analyser: AnalyserNode | null, buf: Uint8Array<ArrayBuffer>): boolean => {
    if (!analyser) return false;
    analyser.getByteFrequencyData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i];
    return sum / buf.length > 14;
  };

  const startMeter = (): void => {
    if (meterTimer) clearInterval(meterTimer);
    const buf = new Uint8Array(new ArrayBuffer(128));
    meterTimer = setInterval(() => {
      if (!joined) return;
      let changed = false;
      const locNow = !muted && measureSpeaking(localAnalyser, buf);
      if (locNow !== localSpeaking) {
        localSpeaking = locNow;
        changed = true;
      }
      for (const slot of conns.values()) {
        const peerNow = !deafened && measureSpeaking(slot.analyser, buf);
        if (peerNow !== slot.speaking) {
          slot.speaking = peerNow;
          changed = true;
        }
      }
      if (changed) emit();
    }, 180);
  };

  const stopMeter = (): void => {
    if (meterTimer) {
      clearInterval(meterTimer);
      meterTimer = null;
    }
    localSpeaking = false;
  };

  const closePeer = (peerId: string): void => {
    const slot = conns.get(peerId);
    if (!slot) return;
    conns.delete(peerId);
    try {
      slot.sourceNode?.disconnect();
      if (slot.audioEl) {
        slot.audioEl.pause();
        slot.audioEl.srcObject = null;
        slot.audioEl.remove();
      }
      slot.pc.onicecandidate = null;
      slot.pc.ontrack = null;
      slot.pc.onconnectionstatechange = null;
      slot.pc.close();
    } catch {
      /* ignore */
    }
  };

  const applyBitrateToPc = (pc: RTCPeerConnection): void => {
    const limits = callLimits(dataSaver);
    try {
      for (const sender of pc.getSenders()) {
        const kind = sender.track?.kind;
        if (kind !== 'audio' && kind !== 'video') continue;
        const params = sender.getParameters();
        if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
        params.encodings[0].maxBitrate = kind === 'audio' ? limits.audioBitrate : limits.videoBitrate;
        void sender.setParameters(params).catch(() => {});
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

  const ensurePeer = (peerId: string): WebPeerSlot | null => {
    const existing = conns.get(peerId);
    if (existing) return existing;
    if (typeof RTCPeerConnection === 'undefined' || (!localAudioStream && !localVideoStream)) return null;

    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const slot: WebPeerSlot = {
      pc,
      remoteDescSet: false,
      pendingIce: [],
      pendingNegotiation: false,
      audioEl: null,
      remoteVideoStream: null,
      videoSender: null,
      analyser: null,
      sourceNode: null,
      connected: false,
      speaking: false,
    };
    conns.set(peerId, slot);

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

    pc.onicecandidate = (ev) => {
      if (!ev.candidate?.candidate || !joined) return;
      send({
        t: 'rtc',
        from: me,
        to: peerId,
        kind: 'ice',
        candidate: {
          candidate: ev.candidate.candidate,
          sdpMid: ev.candidate.sdpMid,
          sdpMLineIndex: ev.candidate.sdpMLineIndex,
        },
      });
    };

    pc.ontrack = (ev) => {
      if (ev.track.kind === 'video') {
        slot.remoteVideoStream = new MediaStream([ev.track]);
      } else {
        const audioStream = new MediaStream([ev.track]);
        if (typeof document !== 'undefined') {
          if (!slot.audioEl) {
            const el = document.createElement('audio');
            el.autoplay = true;
            el.setAttribute('playsinline', 'true');
            el.style.display = 'none';
            document.body.appendChild(el);
            slot.audioEl = el;
          }
          slot.audioEl.srcObject = audioStream;
          slot.audioEl.muted = deafened;
          void slot.audioEl.play().catch(() => {});
        }
        slot.sourceNode?.disconnect();
        const node = createAnalyser(audioStream);
        if (node) {
          slot.analyser = node.analyser;
          slot.sourceNode = node.source;
        }
      }
      slot.connected = true;
      emit();
    };

    pc.onconnectionstatechange = () => {
      slot.connected = pc.connectionState === 'connected';
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        slot.speaking = false;
      }
      if (pc.connectionState === 'failed' && me < peerId && joined) {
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

  const stopLocalCamera = (): void => {
    try {
      localVideoStream?.getTracks().forEach((tr) => tr.stop());
    } catch {
      /* ignore */
    }
    localVideoStream = null;
    camOn = false;
  };

  const acquireWebCamera = async (nextFacing: 'user' | 'environment'): Promise<MediaStream | null> => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      error = 'Camera access requires HTTPS or a supported browser.';
      return null;
    }
    const limits = callLimits(dataSaver);
    return navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: nextFacing },
        width: { ideal: limits.width },
        height: { ideal: limits.height },
        frameRate: { ideal: limits.frameRate },
      },
    });
  };

  const attachOrReplaceVideoTrack = async (vTrack: MediaStreamTrack, stream: MediaStream): Promise<void> => {
    for (const [peerId, meta] of peerMeta.entries()) {
      if (!meta.joined) continue;
      const slot = conns.get(peerId);
      if (!slot) {
        if (me < peerId) void initiateOffer(peerId);
        continue;
      }
      if (slot.videoSender) {
        await slot.videoSender.replaceTrack(vTrack).catch(() => {});
        applyBitrateToPc(slot.pc);
      } else {
        slot.videoSender = slot.pc.addTrack(vTrack, stream);
        applyBitrateToPc(slot.pc);
        void renegotiatePeer(peerId);
      }
    }
  };

  const join = async (): Promise<void> => {
    if (joined || joining) return;
    joining = true;
    error = null;
    emit();

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      joining = false;
      error = 'Microphone access requires HTTPS or a supported browser.';
      emit();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      localAudioStream = stream;
      const node = createAnalyser(stream);
      if (node) {
        localAnalyser = node.analyser;
        localSource = node.source;
      }
      joined = true;
      joining = false;
      muted = false;
      error = null;
      emit();

      broadcastState();
      startMeter();

      for (const [peerId, meta] of peerMeta.entries()) {
        if (meta.joined && me < peerId) {
          void initiateOffer(peerId);
        }
      }
    } catch (err: any) {
      joining = false;
      joined = false;
      error =
        err?.name === 'NotAllowedError'
          ? 'Microphone permission denied.'
          : 'Could not access microphone.';
      emit();
    }
  };

  const setCameraEnabled = async (enabled: boolean): Promise<void> => {
    if (camBusy || enabled === camOn) return;
    camBusy = true;
    error = null;
    emit();

    try {
      if (!enabled) {
        stopLocalCamera();
        for (const slot of conns.values()) {
          if (slot.videoSender) {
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
          if (typeof MediaStream !== 'undefined') {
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

      const stream = await acquireWebCamera(facing);
      const vTrack = stream?.getVideoTracks()[0];
      if (!stream || !vTrack) {
        camBusy = false;
        if (!error) error = 'Camera unavailable.';
        emit();
        return;
      }

      localVideoStream = stream;
      camOn = true;
      camBusy = false;
      broadcastState();
      emit();

      await attachOrReplaceVideoTrack(vTrack, stream);
    } catch (err: any) {
      stopLocalCamera();
      camBusy = false;
      error = err?.name === 'NotAllowedError' ? 'Camera permission denied.' : 'Could not start camera.';
      emit();
    }
  };

  const toggleCamera = async (): Promise<void> => {
    await setCameraEnabled(!camOn);
  };

  const flipCamera = async (): Promise<void> => {
    const nextFacing: 'user' | 'environment' = facing === 'user' ? 'environment' : 'user';
    facing = nextFacing;
    if (!camOn || camBusy) {
      broadcastState();
      emit();
      return;
    }
    camBusy = true;
    emit();
    try {
      const oldStream = localVideoStream;
      const newStream = await acquireWebCamera(nextFacing);
      const newTrack = newStream?.getVideoTracks()[0];
      if (newStream && newTrack) {
        localVideoStream = newStream;
        await attachOrReplaceVideoTrack(newTrack, newStream);
        oldStream?.getTracks().forEach((tr) => tr.stop());
      }
    } catch {
      /* keep current camera if device lacks secondary camera */
    } finally {
      camBusy = false;
      broadcastState();
      emit();
    }
  };

  const leave = (): void => {
    if (!joined && !joining && !localAudioStream && !localVideoStream) return;
    stopMeter();
    for (const peerId of [...conns.keys()]) {
      send({ t: 'rtc', from: me, to: peerId, kind: 'bye' });
      closePeer(peerId);
    }
    stopLocalCamera();
    try {
      localSource?.disconnect();
      localSource = null;
      localAnalyser = null;
      localAudioStream?.getTracks().forEach((tr) => tr.stop());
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
    localAudioStream?.getAudioTracks().forEach((tr) => {
      tr.enabled = !nextMuted;
    });
    broadcastState();
    emit();
  };

  const setDeafened = (nextDeafened: boolean): void => {
    deafened = nextDeafened;
    for (const slot of conns.values()) {
      if (slot.audioEl) slot.audioEl.muted = deafened;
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
    if (audioCtx) {
      void audioCtx.close().catch(() => {});
      audioCtx = null;
    }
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
