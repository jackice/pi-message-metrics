import type { ExtensionAPI, SessionBoundaryDraft } from '@earendil-works/pi-coding-agent';
import { TYPE, log } from './provider.ts';

export default function (pi: ExtensionAPI) {
  pi.on('turn_end', (e) => {
    const mode = process.env.F2_CASE;
    log('other-in', { assistant: e.messageEntryId, continue: e.continue, drafts: e.entries.map(d => d.type) });
    const drafts: SessionBoundaryDraft[] = [
      { type: 'custom', customType: 'f2.other.a' },
      { type: 'custom', customType: 'f2.other.b' },
    ];
    if (mode === 'rows') {
      drafts.push({ type: 'custom', customType: TYPE, data: { version: 2, messageEntryId: e.messageEntryId, output: 222 } },
        { type: 'custom', customType: TYPE, data: { version: 1, messageEntryId: e.messageEntryId, output: -333 } });
      drafts.push({ type: 'custom_message', customType: 'f2.rows-tail', content: 'TAIL', display: true });
    }
    if (mode === 'duplicate') drafts.push({ type: 'custom', customType: TYPE,
      data: { version: 1, messageEntryId: e.messageEntryId, output: 123 } });
    const shouldContinue = ['main', 'duplicate', 'replace', 'repeat'].includes(mode ?? '') &&
      e.message.role === 'assistant' && e.message.content.some(c => c.type === 'text' && c.text === 'FIRSTANSWER');
    if (shouldContinue) drafts.push({ type: 'custom_message', customType: 'f2.continuation', display: false, content: 'LOCALFOLLOWUP' });
    if ((mode === 'invalid' || mode === 'repair') && e.toolResultEntryIds.length) drafts.push({
      type: 'context_edit', targetId: 'nonexistent-entry', replacement: null,
    });
    return { entries: [...(mode === 'replace' ? [] : e.entries), ...drafts], ...(shouldContinue ? { continue: true } : {}) };
  });
}
