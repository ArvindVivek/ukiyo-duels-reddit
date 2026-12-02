// A card kind's icon, the same lucide marks Ukiyo's cards wear (../ukiyo components/ui/CardSymbols.tsx
// at ukiyo@1db0272): crossed swords, a shield, a pulse, a bolt, dice. Each is a different silhouette,
// so they read apart without color.
import { Dices, HeartPulse, Shield, Swords, Zap, type LucideIcon } from "lucide-react";
import type { Glyph as GlyphKind } from "./cardModel";

const ICON: Record<GlyphKind, LucideIcon> = { weapon: Swords, shield: Shield, mend: HeartPulse, ability: Zap, dice: Dices };

export function Glyph({ kind, size = 24, className }: { kind: GlyphKind; size?: number; className?: string }) {
  const Icon = ICON[kind];
  return <Icon size={size} strokeWidth={2.75} aria-hidden="true" className={className} />;
}
