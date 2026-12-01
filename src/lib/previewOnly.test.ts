import { expect, test } from 'vitest';
import { compileRecipe, maxRunLoras } from './execution';

const base = { recipeId: 'checkpoint-text-to-image-diagnostic', version: 1, positivePrompt: 'forest', negativePrompt: 'blur', checkpoint: 'fixture.safetensors', seed: 42, width: 512, height: 512, steps: 1, cfg: 1, sampler: 'euler', scheduler: 'normal', outputPrefix: 'DEAS/test' } as const;
const core = ['CheckpointLoaderSimple', 'CLIPTextEncode', 'EmptyLatentImage', 'KSampler', 'VAEDecode', 'SaveImage', 'PreviewImage', 'LoraLoader'];
const saver = [...core, 'DaSiWa_MetadataConfig', 'DaSiWa_MetadataImageSaver'];
const allow = (nodes: string[], loras: string[] = []) => ({ nodes, checkpoints: ['fixture.safetensors'], samplers: ['euler'], schedulers: ['normal'], loras });

test('Preview only swaps the core saver for PreviewImage and keeps the DaSiWa saver with save_output off', () => {
  expect(compileRecipe(base, allow(core)).graph['7'].class_type).toBe('SaveImage');
  expect(compileRecipe({ ...base, previewOnly: true }, allow(core)).graph['7']).toEqual({ class_type: 'PreviewImage', inputs: { images: ['6', 0] } });
  const kept = compileRecipe({ ...base, previewOnly: true }, allow(saver)).graph['7'];
  expect(kept.class_type).toBe('DaSiWa_MetadataImageSaver');
  expect(kept.inputs.save_output).toBe(false);
  expect(compileRecipe(base, allow(saver)).graph['7'].inputs.save_output).toBe(true);
});

test('Preview only accepts only true and fails when Refine would lose its post-save output', () => {
  for (const bad of [false, 'yes', 1]) expect(() => compileRecipe({ ...base, previewOnly: bad } as never, allow(core))).toThrow(/preview-only/i);
  expect(() => compileRecipe({ ...base, previewOnly: true }, allow(core.filter(n => n !== 'PreviewImage')))).toThrow();
});

test('a run chains every LoRA, well beyond the old limits of 8 and 20', () => {
  const list = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `l${i}.safetensors`, strength: 1 }));
  const graph = compileRecipe({ ...base, loras: list(40) }, allow(core, list(40).map(l => l.name))).graph;
  expect(Object.values(graph).filter(n => n.class_type === 'LoraLoader')).toHaveLength(40);
  expect(() => compileRecipe({ ...base, loras: list(maxRunLoras + 1) }, allow(core, []))).toThrow(/Invalid LoRA list/);
});
