import aceData from './aceStepData.json' with { type: 'json' };
import type { NativeSegment } from './forge.ts';
import type { AceStepSettings } from './musicIntent.ts';

/** ACE-Step time signatures as the model's numerator code (`4/4` → `4`, `6/8` → `6`). */
const SIGNATURE: Record<string, AceStepSettings['timeSignature']> = { '2/4': '2', '3/4': '3', '4/4': '4', '6/8': '6' };

/**
 * The song settings an ACE-Step 1.5 Prompt Forge `Metadata` segment names: only values the model accepts
 * (BPM inside DEAS's bounds, a listed key, signature and language). Anything else is left out, never guessed.
 */
export function parseAceMetadata(text: string): Partial<Pick<AceStepSettings, 'bpm' | 'timeSignature' | 'keyScale' | 'language'>> {
  const out: ReturnType<typeof parseAceMetadata> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z ]+?)\s*:\s*(.+?)\s*$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase().replace(/\s+/g, ' '), value = m[2];
    if (key === 'bpm') {
      const n = Number(value.match(/\d+(?:\.\d+)?/)?.[0]), [lo, hi] = aceData.bounds.bpm as [number, number, boolean];
      if (Number.isFinite(n) && Math.round(n) >= lo && Math.round(n) <= hi) out.bpm = Math.round(n);
    } else if (key === 'key' || key === 'key scale' || key === 'keyscale') {
      const found = aceData.keyScales.find(k => k.toLowerCase() === value.toLowerCase());
      if (found) out.keyScale = found;
    } else if (key === 'time signature' || key === 'timesignature') {
      const sig = SIGNATURE[value.replace(/\s+/g, '')];
      if (sig) out.timeSignature = sig;
    } else if (key === 'language') {
      const code = value.toLowerCase();
      if (aceData.languages.includes(code)) out.language = code;
    }
  }
  return out;
}

/** The body of a result segment, case-insensitive on the label. */
export const segmentBody = (segments: NativeSegment[] | undefined, label: string) =>
  segments?.find(s => s.label.toLowerCase() === label.toLowerCase())?.body.trim() ?? '';

/** `[Instrumental]` alone (or only structure tags) is no lyrics to sing. */
export const isInstrumentalLyrics = (lyrics: string) => lyrics.replace(/\[[^\]]*\]/g, '').trim() === '';
