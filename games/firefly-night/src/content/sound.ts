// Sound effects as data. Plain shapes; the host hands them to a chip sink
// (@rosie-engine/web ChipAudioSink). No music yet.

type Wave = 'square' | 'triangle' | 'noise';
type Note = {
  wave: Wave;
  freq?: number;
  to?: number;
  at?: number;
  duration: number;
  volume: number;
};

const SFX: Record<string, Note[]> = {
  jump: [{ wave: 'square', freq: 260, to: 620, duration: 0.12, volume: 0.08 }],
  catch: [
    { wave: 'square', freq: 1175, duration: 0.05, volume: 0.07 },
    { wave: 'square', freq: 1568, at: 0.05, duration: 0.1, volume: 0.07 },
  ],
  start: [
    { wave: 'triangle', freq: 392, duration: 0.12, volume: 0.3 },
    { wave: 'triangle', freq: 523, at: 0.12, duration: 0.2, volume: 0.3 },
  ],
  swarm: [
    { wave: 'square', freq: 880, to: 1320, duration: 0.2, volume: 0.05 },
    { wave: 'square', freq: 1320, to: 1760, at: 0.2, duration: 0.2, volume: 0.04 },
  ],
  dawn: [
    { wave: 'triangle', freq: 523, duration: 0.15, volume: 0.3 },
    { wave: 'triangle', freq: 659, at: 0.15, duration: 0.15, volume: 0.3 },
    { wave: 'triangle', freq: 784, at: 0.3, duration: 0.3, volume: 0.3 },
  ],
  hit: [
    { wave: 'noise', duration: 0.12, volume: 0.25 },
    { wave: 'square', freq: 520, to: 140, duration: 0.3, volume: 0.08 },
  ],
  end: [
    { wave: 'square', freq: 784, duration: 0.15, volume: 0.07 },
    { wave: 'square', freq: 659, at: 0.15, duration: 0.15, volume: 0.07 },
    { wave: 'square', freq: 523, at: 0.3, duration: 0.4, volume: 0.07 },
  ],
};

export { SFX };
