import { appendFileSync } from 'node:fs';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';

export const TYPE = 'jackice.message-metrics.v1';
function publicAnchors(session: ExtensionContext['sessionManager']) {
  const leaf = session.getLeafId();
  const metrics = [];
  // The test chain has at most 8 entries between successive assistant anchors.
  for (let id = leaf, n = 0; id && n < 8; n++) {
    const entry = session.getEntry(id);
    if (!entry) break;
    if (entry.type === 'custom' && entry.customType === TYPE) metrics.push(entry.id);
    id = entry.parentId;
  }
  return { leaf, metrics };
}

export function log(event: string, fields: object = {}) {
  appendFileSync(process.env.F2_LOG!, JSON.stringify({ event, ...fields }) + '\n');
}

export default function (pi: ExtensionAPI) {
  const mode = process.env.F2_CASE;
  if (mode === 'resume-perf') pi.on('session_start', () => log('startup', { pid: process.pid }));
  const ends = new WeakSet();
  pi.on('message_end', (e, ctx) => {
    ends.add(e.message);
    log('message_end', { role: e.message.role, stop: e.message.role === 'assistant' ? e.message.stopReason : undefined,
      leaf: ctx.sessionManager.getLeafId() });
  });
  pi.on('turn_end', (e, ctx) => {
    log('boundary', { mode: ctx.mode, stop: e.message.role === 'assistant' ? e.message.stopReason : undefined,
      outcome: e.outcome, assistant: e.messageEntryId,
      tools: e.toolResultEntryIds, sameObject: ends.has(e.message), leaf: ctx.sessionManager.getLeafId(),
      anchorRole: ctx.sessionManager.getEntry(e.messageEntryId)?.type, at: mode === 'long' ? performance.now() : undefined });
  });
  pi.on('agent_settled', (e, ctx) => log('settled', {
    at: mode === 'long' ? performance.now() : undefined, aborted: e.aborted, ...publicAnchors(ctx.sessionManager),
  }));
  pi.on('session_tree', (e) => log('tree', { from: e.oldLeafId, to: e.newLeafId, extension: e.fromExtension }));
  pi.on('session_before_compact', (e) => {
    if (mode !== 'compact') return;
    return { compaction: {
      summary: 'F2_COMPACTED',
      firstKeptEntryId: e.preparation.firstKeptEntryId,
      tokensBefore: e.preparation.tokensBefore,
    } };
  });
  pi.on('session_compact', (e) => log('compacted', { fromExtension: e.fromExtension }));
  const faux = fauxProvider({ provider: 'f2-pty-local', models: [{ id: 'local' }] });
  const replies = ['main', 'duplicate', 'invalid', 'repair', 'replace', 'repeat'].includes(mode ?? '') ? [
    fauxAssistantMessage(fauxToolCall('bash', { command: 'printf TOOLPROBE' }, { id: 'f2-fixed-tool' }), { stopReason: 'toolUse' }),
    fauxAssistantMessage('FIRSTANSWER'), fauxAssistantMessage('FINALANSWER'),
  ] : mode === 'error' ? [fauxAssistantMessage('', { stopReason: 'error', errorMessage: 'PROBE_FATAL' })]
    : mode === 'abort' ? [fauxAssistantMessage('ABORTRUN')]
    : mode === 'disk-fail' ? [fauxAssistantMessage('FIRSTDISK'), fauxAssistantMessage('RETRYDISK')]
    : mode === 'long' ? Array.from({ length: 31 }, () => fauxAssistantMessage('LONGANSWER'))
    : [fauxAssistantMessage('ROWANSWER')];
  faux.setResponses(replies.map((reply, i) => async (context, options) => {
    log('request', mode === 'long' ? { number: i + 1 } : { number: i + 1, context, activeTools: pi.getActiveTools() });
    if (mode === 'abort' && options?.signal && !options.signal.aborted) {
      const { promise, resolve } = Promise.withResolvers<void>();
      options.signal.addEventListener('abort', () => resolve(), { once: true });
      await promise;
    }
    return reply;
  }));
  pi.registerProvider(faux.provider);
}
