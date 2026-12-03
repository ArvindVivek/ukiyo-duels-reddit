// One card, in Ukiyo's anatomy. Ported from the Ukiyo Duels web game (client/ui/card/Card.tsx at
// 06c398c): the frame in its kind's color, the picture on that color's glow, the big number on a
// corner badge, the rest sweep, the USED band. Local changes: no sound, no mastery frames or
// unowned lock (this game has no collection), and the box sizes live in app.css (`cs-<size>`)
// instead of Tailwind variants. Everything it shows comes from a CardFace (cardModel.ts).
import type { CSSProperties } from 'react';
import { Hourglass, Lock, Power, Snowflake } from 'lucide-react';
import { artDataUri, itemArtSvg } from '../../shared/itemArt';
import { kindOf, restCover, type CardFace, type CardState } from './cardModel';
import { Glyph } from './Glyph';
import './card.css';

export type CardSize = 'hand' | 'tile' | 'reveal' | 'draft';

export type CardProps = {
  face: CardFace;
  state?: CardState;
  size?: CardSize;
  /** Makes it a button. Left out, the card is a picture. */
  onTap?: () => void;
  className?: string;
};

/** The name is printed only where the card is the subject. */
const NAMED: ReadonlySet<CardSize> = new Set(['draft']);

function GildSeam() {
  // A kintsugi crack mended in gold, across the glow behind the picture.
  return (
    <svg viewBox="0 0 60 84" preserveAspectRatio="none" className="uc-seam" aria-hidden="true">
      <path d="M-2 22 L 12 27 L 18 22 L 30 34 L 37 31 L 46 44 L 62 47" fill="none" stroke="#ffd25e" strokeWidth="2.4" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <path d="M30 34 L 27 46 L 33 52" fill="none" stroke="#ffd25e" strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function label(face: CardFace, state: CardState): string {
  const bits = [face.name];
  if (face.level !== null) bits.push(`level ${face.level}`);
  if (face.gilded) bits.push('Gilded');
  if (state === 'locked') bits.push('locked in');
  bits.push(face.preview);
  return bits.join('. ');
}

export function Card({ face, state = 'ready', size = 'hand', onTap, className }: CardProps) {
  const tile = size === 'tile';
  const cover = restCover(face.rest, face.restTotal);
  const resting = face.rest > 0;
  const band = face.spent ? 'used' : face.frozen ? 'ice' : face.passive ? 'auto' : null;
  const restAfter = !band && !resting && face.restTotal > 0 && !tile;

  const body = (
    <span className="uc-lift">
      <span className="uc-body">
        <span className="uc-pic">
          <span className="uc-glow" />
          {face.gilded && <GildSeam />}
          <img className="uc-art" src={artDataUri(itemArtSvg(face.art))} alt="" draggable={false} />
          {face.gilded && <span className="uc-shine" />}
          <span className="uc-veil" data-partial={cover > 0 && cover < 1 ? '' : undefined} />
          {resting && <span className="uc-wait">{face.rest}</span>}
          {face.spent && (
            <>
              <span className="uc-burn" />
              <span className="uc-strike" />
            </>
          )}
          {band && !tile && (
            <span className="uc-band" data-band={band}>
              {band === 'used' ? (
                'USED'
              ) : band === 'ice' ? (
                <>
                  <Snowflake className="uc-band-icon" strokeWidth={3} aria-hidden="true" />
                  <span className="uc-band-word">Frozen</span>
                </>
              ) : (
                <>
                  <Power className="uc-band-icon" strokeWidth={3} aria-hidden="true" />
                  <span className="uc-band-word">Always on</span>
                </>
              )}
            </span>
          )}
          {restAfter && (
            <span className="uc-pill">
              <Hourglass className="uc-pill-icon" strokeWidth={3} aria-hidden="true" />
              {face.restTotal}
            </span>
          )}
        </span>
        {NAMED.has(size) && (
          <span className="uc-plate">
            <span className="uc-name">{face.name}</span>
          </span>
        )}
      </span>
      {!tile && (
        <span className="uc-badge">
          {face.value !== null ? <span className="uc-num">{face.value}</span> : <Glyph kind={face.glyph} className="uc-badge-glyph" />}
        </span>
      )}
      {!tile && face.value !== null && (
        <span className="uc-kind">
          <Glyph kind={face.glyph} className="uc-kind-glyph" />
        </span>
      )}
      {face.level !== null && !tile && <span className="uc-level">{face.level}</span>}
      {state === 'locked' && (
        <span className="uc-lock">
          <Lock className="uc-lock-icon" strokeWidth={3} aria-hidden="true" />
        </span>
      )}
    </span>
  );

  const shared = ['uc-card', `cs-${size}`, className].filter(Boolean).join(' ');
  const style = { '--cover': cover } as CSSProperties;
  const data = {
    'data-size': size,
    'data-kind': kindOf(face.glyph),
    'data-rarity': face.rarity ?? 'move',
    'data-state': state,
    'data-gilded': face.gilded ? '' : undefined,
    'data-rested': resting ? '' : undefined,
    'data-spent': face.spent ? '' : undefined,
    'data-cover': cover > 0 ? cover.toFixed(3) : undefined,
  };

  if (!onTap) {
    return (
      <span role="img" aria-label={label(face, state)} title={face.name} className={shared} style={style} {...data}>
        {body}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onTap}
      aria-label={label(face, state)}
      aria-pressed={state === 'lifted'}
      className={shared}
      style={style}
      {...data}
    >
      {body}
    </button>
  );
}

/** A card face down: the rival's pick in flight, before its reveal. */
export function CardBack({ size = 'reveal' }: { size?: CardSize }) {
  return <span className={`uc-back cs-${size}`} role="img" aria-label="A card, face down" />;
}

/** An empty hand slot in the draft tray. */
export function EmptySlot({ ability, size = 'tile' }: { ability: boolean; size?: CardSize }) {
  return <span className={`uc-empty cs-${size}`} data-ability={ability ? '' : undefined} aria-label={ability ? 'Empty ability slot' : 'Empty card slot'} role="img" />;
}
