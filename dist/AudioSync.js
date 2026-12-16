class AudioSync {
    constructor(sink, fps) {
        this.sink = sink;
        this.fps = fps;
        this.track = null;
        this.playing = false;
        this.lastFrame = -1;
        this.lastPosition = 0;
        this.sfxKey = null;
        this.muted = 0;
        if (!(fps > 0))
            throw new RangeError('fps');
    }
    apply(audio) {
        const m = audio.music;
        const wantTrack = m?.track ?? null, wantPlaying = !!m?.playing;
        // Continuous playback: same frame or the next one, with the position following it.
        // Anything else (restore, seek, skipped frames) restarts the music at the new position.
        const step = audio.frame - this.lastFrame;
        const jumped = !!m &&
            m.playing &&
            this.playing &&
            (step < 0 || step > 1 || m.position !== this.lastPosition + step);
        if (wantTrack !== this.track || wantPlaying !== this.playing || jumped) {
            if (this.playing)
                this.sink.stopMusic();
            if (m && wantPlaying)
                this.sink.startMusic(m.track, m.position / this.fps);
        }
        this.track = wantTrack;
        this.playing = wantPlaying;
        this.lastFrame = audio.frame;
        this.lastPosition = m?.position ?? 0;
        const s = audio.sfx;
        const key = s ? `${s.id}@${s.end}` : null;
        if (key !== this.sfxKey) {
            if (this.sfxKey !== null)
                this.sink.stopSfx();
            if (s)
                this.sink.playSfx(s.id, (s.end - audio.frame) / this.fps);
            this.sfxKey = key;
        }
        const muted = audio.mutedChannels;
        if (muted !== this.muted) {
            this.sink.setMutedChannels(muted);
            this.muted = muted;
        }
    }
    // Forget what was sent (after the sink was recreated).
    reset() {
        this.track = null;
        this.playing = false;
        this.lastFrame = -1;
        this.lastPosition = 0;
        this.sfxKey = null;
        this.muted = 0;
    }
}
export { AudioSync };
