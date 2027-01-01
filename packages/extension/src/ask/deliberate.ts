export const DELIBERATE_AFTER_MS = 400;

export type PointerKind = 'mouse' | 'touch' | 'keyboard';

export const pointerKind = (pointerType: string | undefined): PointerKind => {
  if (!pointerType) return 'keyboard';
  return pointerType === 'mouse' ? 'mouse' : 'touch';
};

export class DeliberateInput {
  private readonly shownAt: number;
  private focusedAt: number;
  private pointerInsideSince: number | undefined;

  constructor(private readonly now: () => number) {
    this.shownAt = now();
    this.focusedAt = this.shownAt;
  }

  focused() {
    this.focusedAt = this.now();
  }

  pointerSeen() {
    this.pointerInsideSince ??= this.now();
  }

  pointerLeft() {
    this.pointerInsideSince = undefined;
  }

  accepts(kind: PointerKind): boolean {
    const since = { mouse: this.pointerInsideSince, touch: this.shownAt, keyboard: this.focusedAt }[kind];
    return since !== undefined && this.now() - Math.max(since, this.shownAt) >= DELIBERATE_AFTER_MS;
  }
}
