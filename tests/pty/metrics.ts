import type { ExtensionAPI, ExtensionContext, TurnEndEvent } from '@earendil-works/pi-coding-agent';
import { TYPE, log } from './provider.ts';

interface FixtureRecord { version: number; messageEntryId: string; output: number }
function valid(data: FixtureRecord | undefined): data is FixtureRecord {
  return data?.version === 1 && typeof data.messageEntryId === 'string' && Number.isInteger(data.output) && data.output >= 0;
}

export function draft(e: TurnEndEvent, ctx: ExtensionContext) {
  log('metrics-in', { assistant: e.messageEntryId, continue: e.continue, canContinue: e.context.canContinue,
    drafts: e.entries.map(d => d.type) });
  if (ctx.mode !== 'tui' || !e.messageEntryId || e.message.role !== 'assistant') return;
  if (e.entries.some(d => d.type === 'custom' && d.customType === TYPE && valid(d.data as FixtureRecord)
    && (d.data as FixtureRecord).messageEntryId === e.messageEntryId)) return;
  return { entries: [...e.entries, { type: 'custom' as const, customType: TYPE,
    data: { version: 1, messageEntryId: e.messageEntryId, output: 123 } }] };
}

export default function (pi: ExtensionAPI) {
  const state = process.env.F2_METRICS;
  if (state !== 'write-only') pi.registerEntryRenderer<FixtureRecord>(TYPE, (entry, _options, theme) => {
    const data = entry.data;
    if (!valid(data) || state === 'disabled') return undefined;
    const component = {
      invalidate() { log('invalidate', { id: entry.id }); },
      render(width: number) {
        const field = `METRIC${data.output}`;
        const row = width >= field.length ? [theme.fg('dim', field)] : [];
        log('render', { id: entry.id, width, rows: row.length });
        return row;
      },
    };
    if (process.env.F2_CASE === 'rows') {
      if (component.render(0).length !== 0) throw new Error('Width 0 must render no rows');
    }
    return component;
  });
  if (state === 'disabled' || state === 'read-only') return;
  pi.on('turn_end', draft);
  if (process.env.F2_CASE === 'repeat') pi.on('turn_end', draft);
}
