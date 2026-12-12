// Level meter for a MediaStream. Never connects to the speakers, so it cannot cause feedback.

const FFT_SIZE = 1024;

/** RMS below this on a whole track means "nothing was heard", so we skip the transcription. */
export const SILENCE_RMS = 0.004;

/**
 * @param {MediaStream} stream
 * @param {(rms: number) => void} onLevel called on every animation frame
 */
export function createMeter(stream, onLevel) {
  const context = new AudioContext();
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = FFT_SIZE;
  source.connect(analyser);
  context.resume().catch(() => {});

  const samples = new Float32Array(FFT_SIZE);
  let peak = 0;
  let frame = 0;

  const tick = () => {
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (const value of samples) sum += value * value;
    const rms = Math.sqrt(sum / samples.length);
    peak = Math.max(peak, rms);
    onLevel(rms);
    frame = requestAnimationFrame(tick);
  };
  tick();

  return {
    get peak() {
      return peak;
    },
    stop() {
      cancelAnimationFrame(frame);
      source.disconnect();
      context.close().catch(() => {});
    },
  };
}

/** Converts an RMS value to a 0-100 bar width on a -60 dB .. 0 dB scale. */
export function levelToPercent(rms) {
  if (rms <= 0) return 0;
  const db = 20 * Math.log10(rms);
  return Math.min(100, Math.max(0, ((db + 60) / 60) * 100));
}

/** Peak level in dB for display, or null when there is no signal at all. */
export function peakToDb(peak) {
  return peak > 0 ? Math.round(20 * Math.log10(peak)) : null;
}
