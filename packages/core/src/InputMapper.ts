// Physical inputs (key codes, gamepad buttons, touch zones: any string id) → a button bitmask.
// Several physical inputs may map to the same button; a button is held while any of them is.
// It also records, in order, every button change and host command since the last
// `sampleFrame()`, so a tap shorter than one frame is not lost.
import { FrameInput, InputEdge } from './FrameInput.js';

class InputMapper {
  private readonly held = new Set<string>();
  private edges: InputEdge[] = [];
  private commands: string[] = [];

  constructor(private bindings: Readonly<Record<string, number>>) {}

  // Changing bindings while keys are held records the resulting button changes.
  rebind(bindings: Readonly<Record<string, number>>): void {
    const before = this.mask;
    this.bindings = bindings;
    this.recordChange(before);
  }
  press(id: string): void {
    const before = this.mask;
    this.held.add(id);
    this.recordChange(before);
  }
  release(id: string): void {
    const before = this.mask;
    this.held.delete(id);
    this.recordChange(before);
  }
  // For focus loss: browsers do not send key-up events to a hidden page.
  releaseAll(): void {
    const before = this.mask;
    this.held.clear();
    this.recordChange(before);
  }
  // Host command for the next sampled frame (e.g. 'reset').
  command(name: string): void {
    if (!name) throw new RangeError('command name');
    this.commands.push(name);
  }
  // The frame's input: current held mask plus the changes and commands since the last call.
  sampleFrame(): FrameInput {
    const frame: FrameInput = { held: this.mask };
    if (this.edges.length) frame.edges = this.edges;
    if (this.commands.length) frame.commands = this.commands;
    this.edges = [];
    this.commands = [];
    return frame;
  }
  private recordChange(before: number) {
    const after = this.mask;
    const changed = (before ^ after) >>> 0;
    for (let bit = 1; bit !== 0 && bit <= changed; bit = (bit << 1) >>> 0)
      if (changed & bit) this.edges.push({ button: bit, down: (after & bit) !== 0 });
  }
  get mask(): number {
    let m = 0;
    for (const id of this.held) m |= this.bindings[id] ?? 0;
    return m >>> 0;
  }
}

function inputEdges(previous: number, current: number) {
  return { pressed: current & ~previous, released: previous & ~current };
}

// Drops both directions of an opposing pair held together (e.g. left+right).
function cancelOpposites(mask: number, pairs: readonly (readonly [number, number])[]): number {
  for (const [a, b] of pairs) if (mask & a && mask & b) mask &= ~(a | b);
  return mask;
}

export { InputMapper, inputEdges, cancelOpposites };
