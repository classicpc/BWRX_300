// The instrument tones and background hum are synthesized so they can track the live simulation.
export function createPlantAudio() {
  // Web Audio setup is intentionally small: one low hum for plant power and one
  // alarm tone for emergency states. The UI polls this object from Simulator.tsx.
  const context = new AudioContext();
  const master = context.createGain();
  const compressor = context.createDynamicsCompressor();
  const analyser = context.createAnalyser();
  master.gain.value = 0.18;
  compressor.threshold.value = -12;
  master.connect(compressor); compressor.connect(analyser); analyser.connect(context.destination);
  const hum = context.createOscillator();
  const humGain = context.createGain();
  const alarm = context.createOscillator();
  const alarmGain = context.createGain();
  hum.type = 'sine'; alarm.type = 'sine'; alarm.frequency.value = 660;
  humGain.gain.value = 0; alarmGain.gain.value = 0;
  hum.connect(humGain); humGain.connect(master);
  alarm.connect(alarmGain); alarmGain.connect(master);
  hum.start(); alarm.start();
  return {
    update(power: number, emergency: boolean) {
      const now = context.currentTime;
      const audible = !document.hidden;
      hum.frequency.setTargetAtTime(48 + Math.min(power, 1) * 38, now, 0.25);
      humGain.gain.setTargetAtTime(audible ? 0.12 + power * 0.12 : 0, now, 0.15);
      alarmGain.gain.setTargetAtTime(audible && emergency && Math.floor(now * 2) % 2 === 0 ? 0.22 : 0, now, 0.02);
    },
    peak() {
      const samples = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(samples);
      return samples.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0);
    },
    close() { hum.stop(); alarm.stop(); void context.close(); },
  };
}