import test from 'node:test';
import assert from 'node:assert/strict';
import { isInstrumentalLyrics, parseAceMetadata, segmentBody } from '../src/lib/aceMeta.ts';
import { musicForgeBrief, musicFromForge, musicWriterApplies } from '../src/lib/movieMusicForge.ts';
import { newItem, newMovie, setBrief } from '../src/lib/movieManifest.ts';

test('the Metadata segment yields only values ACE-Step accepts', () => {
  assert.deepEqual(parseAceMetadata('BPM: 72\nKey: A minor\nTime signature: 4/4\nLanguage: en'), { bpm: 72, keyScale: 'A minor', timeSignature: '4', language: 'en' });
  assert.deepEqual(parseAceMetadata('bpm: 120 beats\nkey: eb major\ntime signature: 6/8\nlanguage: DE'), { bpm: 120, keyScale: 'Eb major', timeSignature: '6', language: 'de' });
  // Out-of-range or unlisted values are left out, never guessed.
  assert.deepEqual(parseAceMetadata('BPM: 5\nKey: H minor\nTime signature: 7/8\nLanguage: klingon'), {});
  assert.deepEqual(parseAceMetadata('Language: unknown'), { language: 'unknown' });
  assert.deepEqual(parseAceMetadata(''), {});
});

test('instrumental lyrics are tags only', () => {
  assert.equal(isInstrumentalLyrics('[Instrumental]'), true);
  assert.equal(isInstrumentalLyrics('[Intro - ambient]\n\n[Outro - fade out]'), true);
  assert.equal(isInstrumentalLyrics('[Verse]\nwalking home'), false);
  assert.equal(segmentBody([{ label: 'Caption', body: ' lo-fi ' }], 'caption'), 'lo-fi');
});

const withMusic = (vocals: boolean) => {
  const m = setBrief(newMovie('m1', 'Film'), { story: 'A lighthouse keeper learns to sing.' });
  return { ...m, items: [...m.items, { ...newItem('music', 'music', 'Music', ['brief']), vocals, enabled: true as const }] };
};
const result = { segments: [{ label: 'Caption', body: 'female vocal, folk ballad, warm acoustic guitar' }, { label: 'Lyrics', body: '[Verse]\nThe lamp is low\nThe sea says go' }, { label: 'Metadata', body: 'BPM: 84\nKey: D major\nTime signature: 4/4\nLanguage: en' }] };

test('the movie takes caption, tempo and — only for a song — the lyrics from the writer', () => {
  const song = withMusic(true), bed = withMusic(false);
  assert.deepEqual(musicFromForge(song, result), { music: 'female vocal, folk ballad, warm acoustic guitar', musicLyrics: '[Verse]\nThe lamp is low\nThe sea says go', musicBpm: 84 });
  assert.deepEqual(musicFromForge(bed, result), { music: 'female vocal, folk ballad, warm acoustic guitar', musicBpm: 84 });
  assert.deepEqual(musicFromForge(song, { segments: [{ label: 'Lyrics', body: '[Instrumental]' }] }), {});
});

test('the brief says what the track is for, its length and the planner seed', () => {
  const song = musicForgeBrief(withMusic(true), { music: 'folk, guitar', musicBpm: 84, musicLyrics: 'draft words' }, 95.4);
  assert.match(song, /Film: A lighthouse keeper/);
  assert.match(song, /with sung lyrics/);
  assert.match(song, /about 95 seconds/);
  assert.match(song, /Style seed \(keep its intent\): folk, guitar/);
  assert.match(song, /Tempo: 84 BPM/);
  assert.match(song, /Lyric draft/);
  const bed = musicForgeBrief(withMusic(false), { music: 'ambient' }, 30);
  assert.match(bed, /exactly \[Instrumental\]/);
  assert.doesNotMatch(bed, /Lyric draft/);
});

test('only ACE-Step 1.5 models use the writer', () => {
  const m = withMusic(true);
  assert.equal(musicWriterApplies(m, 'ace-step-1-5-turbo'), true);
  assert.equal(musicWriterApplies(m, 'ace-step-1-5-xl-sft'), true);
  assert.equal(musicWriterApplies(m, 'ace-step-1-0'), false);
  assert.equal(musicWriterApplies(m, 'yue2'), false);
  assert.equal(musicWriterApplies(m, undefined), false);
});
