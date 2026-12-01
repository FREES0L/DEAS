/**
 * Movie Maker music through Prompt Forge: the planner (or the music-only request) decides what the music is for — a seed style, a tempo,
 * lyrics when the movie asks for a sung song — and, for ACE-Step 1.5, the Caption, Lyrics and tempo the track is generated with are then
 * written by the native ACE-Step 1.5 Prompt Forge writer, the same one the Prompt Forge tab and the Style/Lyrics hammers use.
 */
import { nativeForgeWrite, nativeWriteModel, type NativeResult } from './forge.ts';
import { isInstrumentalLyrics, parseAceMetadata, segmentBody } from './aceMeta.ts';
import { MUSIC_TEXT_LIMITS, musicOn, type MovieManifest } from './movieManifest.ts';
import { aceMusicProfile } from './musicIntent.ts';
import type { StoryPlan } from './movieStory.ts';

export type MusicPart = Pick<StoryPlan, 'music' | 'musicLyrics' | 'musicBpm'>;

/** ACE-Step 1.5 writes this track's text (YuE2 and ACE-Step 1.0 keep the planner's text). */
export const musicWriterApplies = (m: MovieManifest, family: string | null | undefined) => musicOn(m) && aceMusicProfile(family ?? undefined)?.version === '1.5';

/** What the ACE-Step writer is told: the film, what the track is for, the seed the planner or user gave, and the length. */
export function musicForgeBrief(m: MovieManifest, seed: MusicPart, seconds: number): string {
  const story = m.items.find(i => i.id === 'brief')?.text.trim().slice(0, 1500) ?? '';
  const mu = m.items.find(i => i.kind === 'music');
  const sung = !!mu?.vocals;
  const own = (mu?.text ?? '').trim();
  return [
    story ? `Film: ${story}` : '',
    sung ? 'Write a song for this film, with sung lyrics.' : 'Write an instrumental music bed for this film: no vocals, and the Lyrics segment is exactly [Instrumental].',
    `Track length: about ${Math.round(seconds)} seconds.`,
    (seed.music ?? own) ? `Style seed (keep its intent): ${(seed.music ?? own).slice(0, 600)}` : '',
    seed.musicBpm ? `Tempo: ${seed.musicBpm} BPM.` : '',
    sung && seed.musicLyrics ? `Lyric draft (improve it, keep its subject):\n${seed.musicLyrics.slice(0, 2000)}` : '',
  ].filter(Boolean).join('\n');
}

/** The usable parts of a writer result for the movie: Caption, lyrics (only when the movie asks for a song) and a whole tempo. */
export function musicFromForge(m: MovieManifest, r: Pick<NativeResult, 'segments'>): MusicPart {
  const out: MusicPart = {};
  const caption = segmentBody(r.segments, 'Caption').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
  if (caption && caption.length <= 2000) out.music = caption;
  const lyrics = segmentBody(r.segments, 'Lyrics').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
  if (m.items.find(i => i.kind === 'music')?.vocals && lyrics && !isInstrumentalLyrics(lyrics) && lyrics.length <= MUSIC_TEXT_LIMITS.lyrics) out.musicLyrics = lyrics;
  const bpm = parseAceMetadata(segmentBody(r.segments, 'Metadata')).bpm;
  if (bpm) out.musicBpm = bpm;
  return out;
}

/** One ACE-Step 1.5 Prompt Forge write for the movie's music; the planner's `seed` stands wherever the writer gave nothing usable. */
export async function forgeMusic(root: string, model: { provider: string; id: string }, m: MovieManifest, seed: MusicPart, seconds: number, settings: { detail: number; creativity: number }): Promise<{ music: MusicPart; warnings: string[] }> {
  const out = await nativeForgeWrite(root, { target: 'ace_step', brief: musicForgeBrief(m, seed, seconds), model: nativeWriteModel(`${model.provider}:${model.id}`), controls: { detail: settings.detail, creativity: settings.creativity } });
  if (out.refused) throw new Error('The ACE-Step 1.5 prompt writer declined this one.');
  const got = musicFromForge(m, out);
  return { music: { ...seed, ...got }, warnings: got.music ? out.warnings : [...out.warnings, 'Prompt Forge returned no caption; the planner\'s music text is used.'] };
}
