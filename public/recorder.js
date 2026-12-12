import { createMeter } from './meter.js';

const PREFERRED_MIME = 'audio/webm;codecs=opus';
const AUDIO_BITS_PER_SECOND = 64_000;
const CHUNK_MS = 1000;

export class CaptureError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/**
 * Asks the browser to share the screen with system audio. Only the audio is recorded;
 * the video track is kept alive (stopping it can end the share) and stopped at the end.
 */
async function openSystemAudio() {
  const display = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    systemAudio: 'include',
  });
  const audioTracks = display.getAudioTracks();
  if (audioTracks.length === 0) {
    display.getTracks().forEach((t) => t.stop());
    throw new CaptureError(
      'NO_SYSTEM_AUDIO',
      'O Chrome não partilhou o áudio do sistema. Escolhe "Ecrã inteiro" e ativa "Partilhar áudio do sistema".',
    );
  }
  return { display, audio: new MediaStream(audioTracks) };
}

function openMicrophone(deviceId) {
  return navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: deviceId ? { exact: deviceId } : undefined,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
}

function createTrack({ source, meterKey, stream, onLevel }) {
  const mimeType = MediaRecorder.isTypeSupported(PREFERRED_MIME) ? PREFERRED_MIME : '';
  const recorder = new MediaRecorder(stream, {
    ...(mimeType && { mimeType }),
    audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
  });
  const track = {
    source,
    stream,
    recorder,
    chunks: [],
    startedAt: 0,
    meter: createMeter(stream, (rms) => onLevel(meterKey, rms)),
  };
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) track.chunks.push(event.data);
  };
  recorder.onstart = () => {
    track.startedAt = performance.now();
  };
  return track;
}

function stopRecorder(track) {
  return new Promise((resolve) => {
    if (track.recorder.state === 'inactive') return resolve();
    track.recorder.onstop = () => resolve();
    track.recorder.stop();
  });
}

/**
 * Starts recording.
 * - "whatsapp": system audio (the client) and the microphone (you), as two separate tracks.
 * - "speaker": only the microphone, as a single mixed track.
 *
 * @param {{mode: 'whatsapp'|'speaker', micDeviceId?: string, onLevel: (key: string, rms: number) => void, onSystemEnded: () => void}} options
 */
export async function startCapture({ mode, micDeviceId, onLevel, onSystemEnded }) {
  const opened = [];
  try {
    const specs = [];
    let display = null;

    if (mode === 'whatsapp') {
      const system = await openSystemAudio();
      display = system.display;
      opened.push(...display.getTracks());
      system.audio.getAudioTracks()[0].addEventListener('ended', onSystemEnded);
      specs.push({ source: 'system', meterKey: 'system', stream: system.audio });
    }

    const mic = await openMicrophone(micDeviceId);
    opened.push(...mic.getTracks());
    specs.push({ source: mode === 'whatsapp' ? 'mic' : 'mix', meterKey: 'mic', stream: mic });

    const tracks = specs.map((spec) => createTrack({ ...spec, onLevel }));
    tracks.forEach((t) => t.recorder.start(CHUNK_MS));

    return {
      session: crypto.randomUUID(),
      async stop() {
        await Promise.all(tracks.map(stopRecorder));
        tracks.forEach((t) => t.meter.stop());
        opened.forEach((t) => t.stop());
        const firstStart = Math.min(...tracks.map((t) => t.startedAt));
        return tracks.map((t) => ({
          source: t.source,
          blob: new Blob(t.chunks, { type: 'audio/webm' }),
          offsetSec: Math.max(0, (t.startedAt - firstStart) / 1000),
          peak: t.meter.peak,
        }));
      },
    };
  } catch (error) {
    opened.forEach((t) => t.stop());
    throw error;
  }
}

/** Lists audio inputs. Labels stay empty until the user has granted microphone access once. */
export async function listMicrophones() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications')
    .map((d, index) => ({ id: d.deviceId, label: d.label || `Microfone ${index + 1}` }));
}
