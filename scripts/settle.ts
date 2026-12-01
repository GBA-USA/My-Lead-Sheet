export type Evaluate = <T>(expression: string) => Promise<T>;
export type Box = { x: number; y: number; width: number; height: number };
export type Settled = { box: Box | null; frames: number; waitedMs: number; at: number };

export async function settle(evaluate: Evaluate, selector: string, options: { capMs?: number } = {}): Promise<Settled> {
  void selector;
  void options;
  return evaluate<Settled>("({ box: null, frames: 0, waitedMs: 0, at: performance.now() })");
}
