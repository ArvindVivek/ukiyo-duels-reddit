// Catches anything the 3D stage throws (a shader that will not compile, a lost GPU) so the duel
// keeps going over a quiet painted backdrop. The error goes to the console; players see the fallback.
import { Component, type ReactNode } from "react";
import { PIGMENT } from "./palette";

interface Props {
  children: ReactNode;
  /** What to show instead when the stage fails; the painted sky if left out. */
  fallback?: ReactNode;
}

export class StageBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown): void {
    console.error("[stage] the 3D stage stopped", error);
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return this.props.fallback !== undefined ? this.props.fallback : <StageFallback />;
  }
}

/**
 * The print's sky without the scene: shown when the stage breaks mid-duel (a lost GPU). No words
 * on it: the duel HUD over it still shows both cards, every number and the captions.
 */
export function StageFallback() {
  return (
    <div
      role="img"
      aria-label="The duel stage"
      className="h-full w-full"
      style={{ background: `linear-gradient(to bottom, ${PIGMENT.prussianDeep} 0%, ${PIGMENT.prussian} 30%, ${PIGMENT.prussianLight} 58%, ${PIGMENT.washi} 100%)` }}
    />
  );
}

/** The same sky, empty: shown for the moment before the stage knows it can start. */
export function StageBackdrop() {
  return <div className="h-full w-full" style={{ background: `linear-gradient(to bottom, ${PIGMENT.prussianDeep} 0%, ${PIGMENT.prussian} 30%, ${PIGMENT.prussianLight} 58%, ${PIGMENT.washi} 100%)` }} />;
}
