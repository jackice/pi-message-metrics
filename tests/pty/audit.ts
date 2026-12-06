import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { draft } from './metrics.ts';
import { TYPE, log } from './provider.ts';

export default function (pi: ExtensionAPI) {
  pi.on('turn_end', (e, ctx) => {
    log('audit', { assistant: e.messageEntryId, continue: e.continue, canContinue: e.context.canContinue,
      drafts: e.entries.map(d => d.type === 'custom' || d.type === 'custom_message' ? d.customType : d.type) });
    if (process.env.F2_CASE === 'repair' && e.entries.some(d => d.type === 'context_edit')) {
      // Remove the rejected preview and its tentative metrics; retry the same assistant ID before commit.
      const entries = e.entries.filter(d => d.type !== 'context_edit' && !(d.type === 'custom' && d.customType === TYPE));
      return draft({ ...e, entries }, ctx);
    }
  });
}
