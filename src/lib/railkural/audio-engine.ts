const AMBIENCE_GAIN = 0.26;
const SLAPBACK_FEEDBACK_MAX = 0.25;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function clampSample(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-0.98, Math.min(0.98, value));
}

function normalizeBufferRms(data: Float32Array, targetRms: number): void {
  let sumSquares = 0;
  for (let i = 0; i < data.length; i++) {
    const sample = data[i] ?? 0;
    sumSquares += sample * sample;
  }
  const rms = Math.sqrt(sumSquares / Math.max(1, data.length));
  if (rms <= 1e-6) return;
  const scale = targetRms / rms;
  for (let i = 0; i < data.length; i++) {
    data[i] = clampSample((data[i] ?? 0) * scale);
  }
}

function getAudioContextConstructor(): typeof AudioContext | undefined {
  if (typeof window === "undefined") return undefined;
  return (
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  );
}

/** Progressive soft-clipping curve simulating classic PA horn/transformer saturation. */
function createPaSaturationCurve(drive = 2.4, samples = 1024): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const denom = Math.tanh(drive);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(x * drive) / denom;
  }
  return curve;
}

/** Procedural stereo impulse response evoking a covered Indian railway platform concourse. */
function createPlatformImpulseResponse(ctx: AudioContext): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const durationSeconds = 1.35;
  const length = Math.max(1, Math.floor(sampleRate * durationSeconds));
  const preDelaySamples = Math.floor(sampleRate * 0.024);
  const buffer = ctx.createBuffer(2, length, sampleRate);

  const earlyTaps = [
    { offset: 0.028, gain: 0.24 },
    { offset: 0.047, gain: 0.2 },
    { offset: 0.073, gain: 0.15 },
    { offset: 0.109, gain: 0.11 },
  ];

  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    let lpState = 0;
    let seed = (channel + 1) * 133791;

    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed / 0xffffffff) * 2 - 1;
    };

    for (const tap of earlyTaps) {
      const idx = Math.floor((tap.offset + channel * 0.004) * sampleRate);
      if (idx < length) {
        data[idx] = (data[idx] ?? 0) + tap.gain * (channel === 0 ? 1 : -0.95);
      }
    }

    for (let i = preDelaySamples; i < length; i++) {
      const t = (i - preDelaySamples) / sampleRate;
      const decay = Math.exp(-3.4 * t);
      const raw = nextRand();
      // Balanced concrete/air absorption leaving a natural diffuse concourse tail
      lpState = lpState * 0.58 + raw * 0.42;
      data[i] = (data[i] ?? 0) + lpState * decay * 0.34;
    }
  }

  return buffer;
}

/** Procedural platform crowd murmur loop focused in the audible mid-chatter band (~0.27 RMS). */
function createCrowdMurmurBuffer(ctx: AudioContext): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const duration = 5;
  const length = Math.max(1, Math.floor(sampleRate * duration));
  const buffer = ctx.createBuffer(2, length, sampleRate);

  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    let pink = 0;
    let prevPink = 0;
    let hpState = 0;
    let lpState = 0;
    let seed = (channel + 7) * 918273;

    for (let i = 0; i < length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const white = (seed / 0xffffffff) * 2 - 1;
      pink = pink * 0.78 + white * 0.22;
      // High-pass out sub-bass rumble (~250 Hz), then softly tame bright edge for vocal murmur
      hpState = 0.96 * (hpState + pink - prevPink);
      prevPink = pink;
      lpState = lpState * 0.48 + hpState * 0.52;

      const t = i / sampleRate;
      const phase = (i / length) * Math.PI * 2;
      const chatterCadence =
        0.65 +
        0.2 * Math.sin(2 * Math.PI * 2.4 * t + channel * 1.1) +
        0.15 * Math.cos(2 * Math.PI * 3.9 * t + channel * 0.6);
      const crowdSwell = 0.78 + 0.14 * Math.sin(phase * 3 + channel) + 0.08 * Math.cos(phase * 5);
      const edgeFade = Math.min(1, i / (sampleRate * 0.15), (length - 1 - i) / (sampleRate * 0.15));
      data[i] = lpState * chatterCadence * crowdSwell * edgeFade;
    }

    normalizeBufferRms(data, 0.27);
  }

  return buffer;
}

/** Procedural distant train rumble & rhythmic rail-joint atmosphere in the 120–380 Hz speaker band. */
function createDistantTrainBuffer(ctx: AudioContext): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const duration = 6;
  const length = Math.max(1, Math.floor(sampleRate * duration));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  let fastLp = 0;
  let slowLp = 0;
  let clatterLp = 0;
  let seed = 482711;

  for (let i = 0; i < length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const white = (seed / 0xffffffff) * 2 - 1;
    // Band-shaped difference targets ~120-380 Hz so laptop speakers reproduce distant rail roll
    fastLp = fastLp * 0.92 + white * 0.08;
    slowLp = slowLp * 0.975 + white * 0.025;
    const railBand = fastLp - slowLp;

    clatterLp = clatterLp * 0.84 + white * 0.16;
    const t = i / sampleRate;
    const phase = (i / length) * Math.PI * 2;
    const bogiePulse =
      Math.pow(Math.abs(Math.sin(Math.PI * t * 1.6)), 10) +
      0.7 * Math.pow(Math.abs(Math.sin(Math.PI * (t - 0.13) * 1.6)), 12);
    const arc = 0.62 + 0.38 * Math.sin(phase);
    const edgeFade = Math.min(1, i / (sampleRate * 0.2), (length - 1 - i) / (sampleRate * 0.2));
    data[i] = (railBand * 1.2 + clatterLp * bogiePulse * 0.45) * arc * edgeFade;
  }

  normalizeBufferRms(data, 0.26);
  return buffer;
}

/** Procedural gentle PA amplifier carrier hiss loop normalized to ~0.22 RMS. */
function createPaHissBuffer(ctx: AudioContext): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const duration = 3;
  const length = Math.max(1, Math.floor(sampleRate * duration));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  let prev = 0;
  let seed = 772319;
  for (let i = 0; i < length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const white = (seed / 0xffffffff) * 2 - 1;
    const pinkApprox = prev * 0.55 + white * 0.45;
    prev = pinkApprox;
    const edgeFade = Math.min(1, i / (sampleRate * 0.08), (length - 1 - i) / (sampleRate * 0.08));
    data[i] = pinkApprox * edgeFade;
  }

  normalizeBufferRms(data, 0.22);
  return buffer;
}

export class StationAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private voiceInput: GainNode | null = null;
  private ambienceBus: GainNode | null = null;

  private activeVoiceSource: AudioBufferSourceNode | null = null;
  private ambienceSources: AudioScheduledSourceNode[] = [];
  private ambienceRunning = false;

  private crowdBuffer: AudioBuffer | null = null;
  private trainBuffer: AudioBuffer | null = null;
  private hissBuffer: AudioBuffer | null = null;

  private volume = 0.8;

  isSupported(): boolean {
    return typeof getAudioContextConstructor() !== "undefined";
  }

  setVolume(normalized: number): void {
    this.volume = clamp01(normalized);
    if (!this.masterGain || !this.ctx) return;
    if (typeof this.masterGain.gain.setTargetAtTime === "function") {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.015);
    } else {
      this.masterGain.gain.value = this.volume;
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = getAudioContextConstructor();
    if (!Ctor) return null;

    const ctx = new Ctor();
    const masterGain = ctx.createGain();
    masterGain.gain.value = this.volume;
    masterGain.connect(ctx.destination);

    // Classic Indian Railway PA Voice Chain:
    // Cascaded High-pass (440 Hz, 24 dB/oct) -> Boxiness Cut (380 Hz) -> Horn Presence (1650 Hz, +7.5 dB)
    // -> Cascaded Low-pass (2750 Hz, 24 dB/oct) -> Compensated Horn Saturation -> Compressor
    // -> Dry + Platform Reverb + Stable Multi-Speaker Slapback Delay
    const voiceInput = ctx.createGain();
    voiceInput.gain.value = 1;

    const voiceBus = ctx.createGain();
    voiceBus.gain.value = 0.88;
    voiceBus.connect(masterGain);

    const highpassA = ctx.createBiquadFilter();
    highpassA.type = "highpass";
    highpassA.frequency.value = 440;
    highpassA.Q.value = 0.707;

    const highpassB = ctx.createBiquadFilter();
    highpassB.type = "highpass";
    highpassB.frequency.value = 440;
    highpassB.Q.value = 0.707;

    const boxCut = ctx.createBiquadFilter();
    boxCut.type = "peaking";
    boxCut.frequency.value = 380;
    boxCut.Q.value = 1.0;
    boxCut.gain.value = -2.5;

    const presence = ctx.createBiquadFilter();
    presence.type = "peaking";
    presence.frequency.value = 1650;
    presence.Q.value = 1.5;
    presence.gain.value = 7.5;

    const lowpassA = ctx.createBiquadFilter();
    lowpassA.type = "lowpass";
    lowpassA.frequency.value = 2750;
    lowpassA.Q.value = 0.707;

    const lowpassB = ctx.createBiquadFilter();
    lowpassB.type = "lowpass";
    lowpassB.frequency.value = 2750;
    lowpassB.Q.value = 0.707;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 10;
    compressor.ratio.value = 4.5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.15;

    voiceInput.connect(highpassA);
    highpassA.connect(highpassB);
    highpassB.connect(boxCut);
    boxCut.connect(presence);
    presence.connect(lowpassA);
    lowpassA.connect(lowpassB);

    let chainTail: AudioNode = lowpassB;
    if (typeof ctx.createWaveShaper === "function") {
      const preDrive = ctx.createGain();
      preDrive.gain.value = 1.85;
      const shaper = ctx.createWaveShaper();
      shaper.curve = createPaSaturationCurve(2.4);
      shaper.oversample = "2x";
      const postTrim = ctx.createGain();
      postTrim.gain.value = 0.62;

      chainTail.connect(preDrive);
      preDrive.connect(shaper);
      shaper.connect(postTrim);
      chainTail = postTrim;
    }

    chainTail.connect(compressor);

    const dryGain = ctx.createGain();
    dryGain.gain.value = 0.74;
    compressor.connect(dryGain);
    dryGain.connect(voiceBus);

    if (typeof ctx.createConvolver === "function") {
      const convolver = ctx.createConvolver();
      convolver.buffer = createPlatformImpulseResponse(ctx);
      const reverbGain = ctx.createGain();
      reverbGain.gain.value = 0.34;
      compressor.connect(convolver);
      convolver.connect(reverbGain);
      reverbGain.connect(voiceBus);
    }

    if (typeof ctx.createDelay === "function") {
      const slapDelay = ctx.createDelay(0.5);
      slapDelay.delayTime.value = 0.135;
      const slapFilter = ctx.createBiquadFilter();
      slapFilter.type = "lowpass";
      slapFilter.frequency.value = 2200;
      slapFilter.Q.value = 0.7;
      const slapFeedback = ctx.createGain();
      slapFeedback.gain.value = Math.min(SLAPBACK_FEEDBACK_MAX, 0.18);
      const slapGain = ctx.createGain();
      slapGain.gain.value = 0.16;

      compressor.connect(slapDelay);
      slapDelay.connect(slapFilter);
      slapFilter.connect(slapFeedback);
      slapFeedback.connect(slapDelay);
      slapFilter.connect(slapGain);
      slapGain.connect(voiceBus);
    }

    const ambienceBus = ctx.createGain();
    ambienceBus.gain.value = 0;
    ambienceBus.connect(masterGain);

    this.ctx = ctx;
    this.masterGain = masterGain;
    this.voiceInput = voiceInput;
    this.ambienceBus = ambienceBus;
    return ctx;
  }

  async ensureRunning(): Promise<AudioContext | null> {
    const ctx = this.ensureContext();
    if (!ctx) return null;
    if (ctx.state === "suspended") {
      try {
        await ctx.resume();
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        console.warn("[RailKural Audio] AudioContext resume failed:", detail);
        throw new Error(`AudioContext could not resume playback: ${detail}`);
      }
    }
    if (ctx.state === "closed") {
      throw new Error("AudioContext is closed and cannot play audio.");
    }
    return ctx;
  }

  async decodeAudio(arrayBuffer: ArrayBuffer): Promise<AudioBuffer> {
    const ctx = await this.ensureRunning();
    if (!ctx) {
      throw new Error("Web Audio API is not supported in this browser.");
    }
    return ctx.decodeAudioData(arrayBuffer.slice(0));
  }

  async startAmbience(): Promise<void> {
    const ctx = await this.ensureRunning();
    if (!ctx || !this.ambienceBus) return;
    if (this.ambienceRunning) return;

    this.crowdBuffer ??= createCrowdMurmurBuffer(ctx);
    this.trainBuffer ??= createDistantTrainBuffer(ctx);
    this.hissBuffer ??= createPaHissBuffer(ctx);

    const sources: AudioScheduledSourceNode[] = [];

    // 1. Platform crowd murmur in mid-chatter band
    const crowdSource = ctx.createBufferSource();
    crowdSource.buffer = this.crowdBuffer;
    crowdSource.loop = true;
    const crowdFilter = ctx.createBiquadFilter();
    crowdFilter.type = "bandpass";
    crowdFilter.frequency.value = 750;
    crowdFilter.Q.value = 0.65;
    const crowdGain = ctx.createGain();
    crowdGain.gain.value = 0.55;
    crowdSource.connect(crowdFilter);
    crowdFilter.connect(crowdGain);
    crowdGain.connect(this.ambienceBus);
    crowdSource.start();
    sources.push(crowdSource);

    // 2. Distant train movement & rail-joint clatter (speaker-audible 120-380 Hz band)
    const trainSource = ctx.createBufferSource();
    trainSource.buffer = this.trainBuffer;
    trainSource.loop = true;
    const trainFilter = ctx.createBiquadFilter();
    trainFilter.type = "lowpass";
    trainFilter.frequency.value = 420;
    trainFilter.Q.value = 0.7;
    const trainGain = ctx.createGain();
    trainGain.gain.value = 0.55;
    trainSource.connect(trainFilter);
    trainFilter.connect(trainGain);
    trainGain.connect(this.ambienceBus);
    trainSource.start();
    sources.push(trainSource);

    // 3. Gentle PA amplifier hiss + very subtle 100 Hz transformer hum
    const hissSource = ctx.createBufferSource();
    hissSource.buffer = this.hissBuffer;
    hissSource.loop = true;
    const hissFilter = ctx.createBiquadFilter();
    hissFilter.type = "bandpass";
    hissFilter.frequency.value = 2600;
    hissFilter.Q.value = 0.65;
    const hissGain = ctx.createGain();
    hissGain.gain.value = 0.2;
    hissSource.connect(hissFilter);
    hissFilter.connect(hissGain);
    hissGain.connect(this.ambienceBus);
    hissSource.start();
    sources.push(hissSource);

    if (typeof ctx.createOscillator === "function") {
      const humOsc = ctx.createOscillator();
      humOsc.type = "sine";
      humOsc.frequency.value = 100;
      const humGain = ctx.createGain();
      humGain.gain.value = 0.014;
      humOsc.connect(humGain);
      humGain.connect(this.ambienceBus);
      humOsc.start();
      sources.push(humOsc);
    }

    this.ambienceSources = sources;
    this.ambienceRunning = true;

    const now = ctx.currentTime;
    if (typeof this.ambienceBus.gain.setValueAtTime === "function") {
      this.ambienceBus.gain.cancelScheduledValues(now);
      this.ambienceBus.gain.setValueAtTime(0.0001, now);
      this.ambienceBus.gain.linearRampToValueAtTime(AMBIENCE_GAIN, now + 0.18);
    } else {
      this.ambienceBus.gain.value = AMBIENCE_GAIN;
    }
  }

  stopAmbience(): void {
    if (this.ambienceBus && this.ctx) {
      const now = this.ctx.currentTime;
      if (typeof this.ambienceBus.gain.setValueAtTime === "function") {
        this.ambienceBus.gain.cancelScheduledValues(now);
        this.ambienceBus.gain.setValueAtTime(0, now);
      } else {
        this.ambienceBus.gain.value = 0;
      }
    }

    for (const source of this.ambienceSources) {
      try {
        source.stop();
      } catch {
        // Ignore already-stopped source
      }
      try {
        source.disconnect();
      } catch {
        // Ignore already-disconnected source
      }
    }
    this.ambienceSources = [];
    this.ambienceRunning = false;
  }

  private stopVoiceSource(): void {
    const source = this.activeVoiceSource;
    if (!source) return;
    this.activeVoiceSource = null;
    source.onended = null;
    try {
      source.stop();
    } catch {
      // Ignore already-stopped source
    }
    try {
      source.disconnect();
    } catch {
      // Ignore already-disconnected source
    }
  }

  async playVoiceBuffer(
    buffer: AudioBuffer,
    options: { signal?: AbortSignal; onStart?: () => void } = {},
  ): Promise<void> {
    if (options.signal?.aborted) {
      throw new DOMException("Playback aborted", "AbortError");
    }

    const ctx = await this.ensureRunning();
    if (!ctx || !this.voiceInput) {
      throw new Error("Web Audio API is not supported in this browser.");
    }
    if (ctx.state !== "running") {
      throw new Error(`AudioContext is not running (state: ${ctx.state}).`);
    }

    this.stopVoiceSource();
    await this.startAmbience();

    if (options.signal?.aborted) {
      this.stopAmbience();
      throw new DOMException("Playback aborted", "AbortError");
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.voiceInput);
    this.activeVoiceSource = source;

    return new Promise<void>((resolve, reject) => {
      let settled = false;

      const cleanup = () => {
        options.signal?.removeEventListener("abort", handleAbort);
        if (this.activeVoiceSource === source) {
          this.activeVoiceSource = null;
        }
        source.onended = null;
        try {
          source.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      };

      const handleAbort = () => {
        if (settled) return;
        settled = true;
        try {
          source.stop();
        } catch {
          // Ignore stop errors
        }
        cleanup();
        reject(new DOMException("Playback aborted", "AbortError"));
      };

      source.onended = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };

      options.signal?.addEventListener("abort", handleAbort, { once: true });

      try {
        options.onStart?.();
        source.start(0);
      } catch (error) {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  async pause(): Promise<void> {
    if (!this.ctx) return;
    if (this.ctx.state === "running") {
      await this.ctx.suspend();
    }
  }

  async resume(): Promise<void> {
    if (!this.ctx) return;
    if (this.ctx.state === "suspended") {
      await this.ctx.resume();
    }
  }

  stopAll(): void {
    this.stopVoiceSource();
    this.stopAmbience();
  }

  dispose(): void {
    this.stopAll();
    if (this.ctx && typeof this.ctx.close === "function") {
      void this.ctx.close().catch((error) => {
        const detail = error instanceof Error ? error.message : String(error);
        console.warn("[RailKural Audio] AudioContext close error:", detail);
      });
    }
    this.ctx = null;
    this.masterGain = null;
    this.voiceInput = null;
    this.ambienceBus = null;
  }
}
