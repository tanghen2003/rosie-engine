type SoundRequest<Id> = {
    id: Id;
    priority: number;
    mask: number;
    duration: number;
};
type ActiveSound<Id> = {
    id: Id;
    priority: number;
    mask: number;
    end: number;
};
type SoundDecision<Id> = {
    accepted: false;
} | {
    accepted: true;
    replaced: ActiveSound<Id> | null;
    voice: ActiveSound<Id>;
};
declare class SoundArbiter<Id> {
    private current;
    get active(): ActiveSound<Id> | null;
    refresh(now: number): ActiveSound<Id> | null;
    request(request: SoundRequest<Id>, now: number): SoundDecision<Id>;
    stop(only?: Id): ActiveSound<Id> | null;
    restore(voice: ActiveSound<Id> | null): void;
    ownedChannels(now: number): number;
}
type GainStep = {
    time: number;
    gain: number;
};
declare function channelGainSchedule(mask: number, end: number, now: number, channels: number, openGain: number): GainStep[][];
declare function ownershipSeconds(fps: number, durationSeconds: number, frames?: number): number;
export { SoundRequest, ActiveSound, SoundDecision, SoundArbiter, GainStep, channelGainSchedule, ownershipSeconds, };
