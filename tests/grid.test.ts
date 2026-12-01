import test from 'node:test';
import assert from 'node:assert/strict';
import { expandRange, gridKindsFor, planGrid, runOrder, splitValues, gridFolderName, type GridBase, type GridLine } from '../src/lib/grid.ts';
import { buildManifest, cellAt, cellFileName, exportedManifest, gridHtml, gridImageLayout, gridPages, type GridCellResult } from '../src/lib/gridExport.ts';

const h3 = { name: 'MiniMaxH3/h3_turbo.safetensors', path: '/m/h3', family: 'minimax-h3' };
const h3b = { name: 'MiniMaxH3/h3_base.safetensors', path: '/m/h3b', family: 'minimax-h3' };
const krea = { name: 'krea2.safetensors', path: '/m/krea', family: 'krea-2' };
const base: GridBase = {
  pipeline: 't2i', media: 'image', model: h3, models: [h3, h3b, krea],
  positive: 'a red car in the rain', negative: 'blurry', seed: 42, wildcardSeed: 7,
  steps: 8, cfg: 1, sampler: 'euler', scheduler: 'simple', width: 1024, height: 768,
  loras: [{ name: 'MiniMaxH3/turbo.safetensors', strength: 1 }],
  samplers: ['euler', 'er_sde', 'res_multistep'], schedulers: ['simple', 'beta'],
  loraNames: ['MiniMaxH3/turbo.safetensors', 'MiniMaxH3/style.safetensors', 'krea/detail.safetensors'],
};
const line = (kind: GridLine['kind'], values: string, find?: string, n = 0): GridLine => ({ id: `l${n}`, kind, values, ...(find !== undefined ? { find } : {}) });

test('Swarm value syntax: commas, `||` when values hold commas, numeric ranges with an optional step', () => {
  assert.deepEqual(splitValues('a, b ,,c'), ['a', 'b', 'c']);
  assert.deepEqual(splitValues('red, glossy || blue, matte'), ['red, glossy', 'blue, matte']);
  assert.deepEqual(expandRange('4..8'), [4, 5, 6, 7, 8]);
  assert.deepEqual(expandRange('1..2..0.5'), [1, 1.5, 2]);
  assert.deepEqual(expandRange('3..1'), [3, 2, 1]);
  assert.equal(expandRange('euler'), undefined);
});

test('a grid is the Cartesian product of its lines; X varies fastest, the seed is pinned and SKIP cells stay in place', () => {
  const plan = planGrid(base, [line('steps', '4..6'), line('sampler', 'euler, SKIP:er_sde', undefined, 1)]);
  assert.equal(plan.cells.length, 6);
  assert.deepEqual(plan.cells.map(c => c.key), ['0-0', '1-0', '2-0', '0-1', '1-1', '2-1']);
  assert.deepEqual([plan.runnable, plan.skipped, plan.invalid], [3, 3, 0]);
  assert.deepEqual(plan.cells[1].handoff, { model: h3, loras: base.loras, positive: base.positive, negative: base.negative, seed: 42, wildcardSeed: 7, steps: 5, sampler: 'euler' });
  assert.deepEqual(plan.cells[4].labels, ['5', 'SKIP:er_sde'.slice(5)]);
});

test('values are checked against what Generate offers: models of this pipeline, installed LoRAs, backend samplers, the model\'s pixel multiple', () => {
  const plan = planGrid(base, [line('model', 'h3_base, unknown_model'), line('sampler', 'euler, dpmpp_9m', undefined, 1)]);
  assert.equal(plan.cells[0].error, undefined);
  assert.deepEqual([plan.cells[1].error, plan.cells[1].param], ['grid.value.model', 'unknown_model']);
  assert.deepEqual([plan.cells[2].error, plan.cells[2].param], ['grid.value.sampler', 'dpmpp_9m']);
  const sizes = planGrid(base, [line('size', '1024x768, 1000x768')]);
  assert.equal(sizes.cells[0].error, undefined);
  assert.deepEqual([sizes.cells[1].error, sizes.cells[1].param], ['grid.value.multiple', '32']);
  assert.equal(planGrid(base, [line('lora', 'missing:0.5')]).cells[0].error, 'grid.value.lora');
});

test('LoRA values add to the base LoRAs (the same file takes the new strength); a model of another family starts without them', () => {
  const plan = planGrid(base, [line('lora', 'none || style:0.6 + turbo:0.5'), line('model', 'h3_turbo, krea2', undefined, 1)]);
  assert.deepEqual(plan.cells[0].handoff.loras, [{ name: 'MiniMaxH3/turbo.safetensors', strength: 1 }]);
  assert.deepEqual(plan.cells[1].handoff.loras, [{ name: 'MiniMaxH3/turbo.safetensors', strength: 0.5 }, { name: 'MiniMaxH3/style.safetensors', strength: 0.6 }]);
  assert.deepEqual(plan.cells[2].handoff.loras, []);
  assert.equal(plan.cells[1].labels[0], 'style:0.6 + turbo:0.5');
});

test('prompt replace needs its find text in the prompt and replaces every occurrence; wildcard tokens work as find text', () => {
  const plan = planGrid({ ...base, positive: 'a __color__ car, __color__ rims' }, [line('prompt', 'red || deep blue, glossy', '__color__')]);
  assert.deepEqual(plan.cells.map(c => c.handoff.positive), ['a red car, red rims', 'a deep blue, glossy car, deep blue, glossy rims']);
  assert.equal(planGrid(base, [line('prompt', 'x', 'truck')]).cells[0].error, 'grid.line.findMissing');
  assert.equal(planGrid(base, [line('prompt', 'x', '')]).cells[0].error, 'grid.line.find');
});

test('execution runs one model\'s cells together; cell coordinates never change', () => {
  const plan = planGrid(base, [line('steps', '4, 8'), line('model', 'h3_turbo, krea2', undefined, 1)]);
  assert.deepEqual(runOrder(plan).map(c => c.key), ['0-0', '1-0', '0-1', '1-1']);
  const byModelX = planGrid(base, [line('model', 'h3_turbo, krea2'), line('steps', '4, 8', undefined, 1)]);
  assert.deepEqual(runOrder(byModelX).map(c => c.key), ['0-0', '0-1', '1-0', '1-1']);
});

test('caps: no model or no grid support stops the plan; more than the hard cap is refused', () => {
  assert.equal(planGrid({ ...base, model: null }, [line('steps', '4')]).error, 'grid.noModel');
  assert.equal(planGrid({ ...base, media: null }, [line('steps', '4')]).error, 'grid.noMedia');
  assert.equal(planGrid(base, [line('seed', '0..99'), line('steps', '1..11', undefined, 1)]).error, 'grid.tooManyCells');
  assert.deepEqual(gridKindsFor({ media: 'video', pipeline: 't2v' }).includes('seconds'), true);
  assert.deepEqual(gridKindsFor({ media: 'image', pipeline: 't2i' }).includes('denoise'), false);
  assert.equal(gridFolderName('My grid: steps/cfg?'), 'My-grid-steps-cfg');
});

test('export: manifest with relative cell files, pages beyond X/Y, image layout and an HTML viewer that cannot be broken by prompts', () => {
  const plan = planGrid(base, [line('steps', '4, 8'), line('cfg', '1, 2', undefined, 1), line('seed', '1, 2', undefined, 2)]);
  const results = new Map<string, GridCellResult>([['1-0-1', { key: '1-0-1', coords: [1, 0, 1], labels: ['8', '1', '2'], state: 'done', file: '/out/job/a_00001_.PNG' }]]);
  const m = buildManifest('Test', base, plan, results, '2026-12-01T00:00:00Z');
  assert.equal(m.cells.length, 8);
  assert.equal(m.cells.find(c => c.key === '0-0-0')?.state, 'pending');
  assert.equal(exportedManifest(m).cells.find(c => c.key === '1-0-1')?.file, 'cells/c1-0-1.png');
  assert.equal(cellFileName('0-1', '/x/y.mp4'), 'cells/c0-1.mp4');
  assert.deepEqual(gridPages(m), [[0], [1]]);
  assert.equal(cellAt(m, 1, 0, [1])?.state, 'done');
  const layout = gridImageLayout(m, 4 / 3, 300);
  assert.deepEqual([layout.width, layout.height, layout.cell.height], [200 + 2 * 300, 96 + 2 * 225, 225]);
  const html = gridHtml({ ...m, base: { ...m.base, positive: '</script><img src=x onerror=alert(1)>' } }, { xAxis: 'X' });
  assert.ok(html.includes('<script id="grid-data" type="application/json">'));
  assert.equal(html.split('</script>').length - 1, 2);
});
