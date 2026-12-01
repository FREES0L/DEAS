import { evidence, heldJob } from './Workbench.testHarness';
import { render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { Workbench } from './Workbench';
import { I18nProvider } from '../../i18n/I18nProvider';
import { runWorkbenchJob } from '../../lib/jobs';
import { scanModels } from '../../lib/models';
import type { GridBase, GridCellHandoff } from '../../lib/grid';
import type { WizardHandoff } from '../../lib/wizards';

const scanned = [
  { category: 'checkpoints', name: 'a.safetensors', family: 'sdxl', path: '/m/a', size: 1, info: null },
  { category: 'checkpoints', name: 'b.safetensors', family: 'sdxl', path: '/m/b', size: 1, info: null },
  { category: 'loras', name: 'style.safetensors', family: 'sdxl', path: '/m/style', size: 1, info: null },
];
const prompt = () => (screen.getByRole('textbox', { name: 'Prompt' }) as HTMLTextAreaElement).value;

test('Generate reports its draft to the Grid wizard, runs a cell with only that cell\'s overrides, and restore brings the draft back', async () => {
  vi.mocked(runWorkbenchJob).mockResolvedValue(heldJob('grid-1', 'running'));
  vi.mocked(scanModels).mockResolvedValue(scanned);
  localStorage.setItem('deas.pref.studio.run.positive', '"a red car"');
  localStorage.setItem('deas.pref.studio.run.steps', '20');
  localStorage.setItem('deas.pref.studio.run.cfg', '6');
  localStorage.setItem('deas.pref.studio.run.seedMode', '"random"');
  const applied = vi.fn(), bases: GridBase[] = [];
  const props = { endpoint: evidence.baseUrl, roots: { models: '/m' }, onWizardApplied: applied, onGridBase: (b: GridBase) => bases.push(b) };
  const view = render(<I18nProvider><Workbench {...props}/></I18nProvider>);
  await waitFor(() => expect(bases.at(-1)?.model?.name).toBe('a.safetensors'));
  const base = bases.at(-1)!;
  expect(base).toMatchObject({ pipeline: 't2i', media: 'image', positive: 'a red car', steps: 20, cfg: 6, loras: [], loraNames: ['style.safetensors'] });
  expect(base.models.map(m => m.name)).toEqual(['a.safetensors', 'b.safetensors']);
  expect(base.samplers).toContain('er_sde');
  const other = base.models[1];
  const cell: GridCellHandoff = { model: other, loras: [{ name: 'style.safetensors', strength: 0.5 }], positive: 'a blue car', negative: '', seed: 7, wildcardSeed: 3, steps: 12, sampler: 'er_sde', width: 768, height: 512 };
  const run: WizardHandoff = { n: 1, wizard: 'grid', strategy: 'grid', pipeline: 't2i', source: 'grid', model: { name: other.name, path: other.path }, positive: cell.positive, grid: { cell }, run: true };
  view.rerender(<I18nProvider><Workbench {...props} wizard={run}/></I18nProvider>);
  await waitFor(() => expect(runWorkbenchJob).toHaveBeenCalledTimes(1));
  const intent = vi.mocked(runWorkbenchJob).mock.calls[0][1] as unknown as Record<string, unknown>;
  // Overrides go on top; everything else (CFG here) stays the draft's; the seed is pinned even though the draft rolls seeds.
  expect(intent).toMatchObject({ checkpoint: 'b.safetensors', positivePrompt: 'a blue car', seed: 7, steps: 12, cfg: 6, sampler: 'er_sde', width: 768, height: 512, loras: [{ name: 'style.safetensors', strength: 0.5 }] });
  await waitFor(() => expect(applied).toHaveBeenCalledWith(1, undefined, expect.objectContaining({ state: 'running' })));
  view.rerender(<I18nProvider><Workbench {...props} wizard={{ ...run, n: 2, run: undefined, grid: { restore: true } }}/></I18nProvider>);
  await waitFor(() => expect(applied).toHaveBeenCalledWith(2, undefined, { state: 'succeeded' }));
  expect(prompt()).toBe('a red car');
  expect((screen.getByRole('combobox', { name: 'Checkpoint' }) as HTMLSelectElement).value).toBe('a.safetensors');
  await waitFor(() => expect(bases.at(-1)).toMatchObject({ steps: 20, cfg: 6, positive: 'a red car', loras: [], model: { name: 'a.safetensors' } }));
  expect(runWorkbenchJob).toHaveBeenCalledTimes(1);
});

test('the Grid wizard is refused in Beginner mode', async () => {
  vi.mocked(scanModels).mockResolvedValue(scanned);
  const applied = vi.fn(), bases: GridBase[] = [];
  const props = { endpoint: evidence.baseUrl, roots: { models: '/m' }, onWizardApplied: applied, onGridBase: (b: GridBase) => bases.push(b), beginner: true };
  const view = render(<I18nProvider><Workbench {...props}/></I18nProvider>);
  await waitFor(() => expect(bases.at(-1)?.blocked).toBe('grid.run.beginner'));
  const model = bases.at(-1)!.model ?? { name: 'a.safetensors', path: '' };
  const cell: GridCellHandoff = { model, loras: [], positive: 'x', negative: '', seed: 1, wildcardSeed: 1 };
  view.rerender(<I18nProvider><Workbench {...props} wizard={{ n: 1, wizard: 'grid', strategy: 'grid', pipeline: 't2i', source: 'grid', model, positive: 'x', grid: { cell }, run: true }}/></I18nProvider>);
  await waitFor(() => expect(applied).toHaveBeenCalledWith(1, 'The Grid wizard needs Advanced mode.'));
  expect(runWorkbenchJob).not.toHaveBeenCalled();
});
