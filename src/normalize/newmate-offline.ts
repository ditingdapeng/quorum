import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { AtifTrajectory } from '../atif/types.ts';
import type { AtifNormalizationContext } from './context.ts';
import { verifyNativeRun } from './newmate-native.ts';

// Frozen CR-01 oracle. Keep the expected timeline independent of the driver.
const clocks = [
  '22:04:28.416',
  '22:07:10.961',
  '22:09:38.999',
  '22:09:39.000',
  '22:10:15.782',
  '22:10:15.782',
].map((t) => `2026-12-10T${t}Z`);
const kinds = ['change-opened', 'change-updated', 'change-closed'];
const receipts = ['stored', 'stored', null, null, 'stored', 'duplicate'];
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const id = z.string().min(1);
const traceSchema = z
  .object({
    runId: id,
    release: z.literal('e46e11920d5b'),
    number: z.literal(123757375),
    frames: z
      .array(
        z
          .object({
            at: id,
            receipt: z.string().nullable(),
            events: z.array(id),
            dbStatus: id,
            query: id,
            files: z.literal(2),
            diff: z.literal(
              '5d4e4cf7b5ee77e51eceb9a45af7562503bbb60c878114f5c57f2327cbebff52',
            ),
          })
          .strict(),
      )
      .length(6),
    decisions: z
      .array(
        z
          .object({
            kind: id,
            at: id,
            decision: z.enum(['accept', 'ignore']),
            reason: id,
            source: z.literal('scripted-router'),
            ticketId: id.nullable(),
          })
          .strict(),
      )
      .min(1),
    tickets: z.number().int(),
    starts: z.number().int(),
    deliveries: z.array(id),
    report: z
      .object({
        ticketId: id,
        at: id,
        body: id,
        sha256: digest,
        source: z.literal('scripted-worker'),
      })
      .strict()
      .nullable(),
    comment: z
      .discriminatedUnion('status', [
        z
          .object({ ticketId: id, at: id, status: z.literal('sent'), body: id })
          .strict(),
        z
          .object({
            ticketId: id,
            at: id,
            status: z.literal('rejected'),
            reason: z.literal('merged'),
          })
          .strict(),
      ])
      .nullable(),
    outboxCount: z.number().int(),
    notices: z.array(
      z
        .object({
          messageId: digest,
          ticketId: id,
          body: id,
          at: id,
          status: z.literal('sent'),
        })
        .strict(),
    ),
  })
  .strict();

export function validateReplay(raw: string, expectedRun?: string) {
  const result = traceSchema.safeParse(JSON.parse(raw));
  if (!result.success)
    throw new Error(
      `invalid offline replay: ${result.error.issues[0]?.path.join('.')}`,
    );
  const t = result.data;
  if (expectedRun !== undefined && t.runId !== expectedRun)
    throw new Error('unrelated run');
  for (const [i, f] of t.frames.entries()) {
    const visible = i === 0 ? 1 : i < 4 ? 2 : 3;
    if (
      f.at !== clocks[i] ||
      f.receipt !== receipts[i] ||
      f.query !== (i < 3 ? 'NEW' : 'MERGED') ||
      f.dbStatus !== (i < 4 ? 'open' : 'merged') ||
      JSON.stringify(f.events) !== JSON.stringify(kinds.slice(0, visible))
    )
      throw new Error(`time or event mismatch at checkpoint ${i}`);
  }
  const first = t.decisions[0];
  if (!first) throw new Error('missing routing decision');
  const accepted = first.decision === 'accept';
  const expected = accepted ? [0, 2] : [0, 1, 2];
  if (
    t.decisions.length !== expected.length ||
    expected.some((k, i) => {
      const d = t.decisions[i];
      return (
        !d ||
        d.kind !== kinds[k] ||
        d.at !== clocks[k === 2 ? 4 : k] ||
        (i > 0 && (d.ticketId !== null || d.decision !== 'ignore'))
      );
    })
  )
    throw new Error('invalid routing record');
  const { report, comment, notices } = t;
  if (!accepted) {
    if (
      first.ticketId !== null ||
      t.tickets ||
      t.starts ||
      t.deliveries.length ||
      report ||
      comment ||
      t.outboxCount ||
      notices.length
    )
      throw new Error('unexpected execution after ignore');
    return t;
  }
  const ticket = first.ticketId;
  if (
    !ticket ||
    t.tickets !== 1 ||
    t.starts !== 1 ||
    t.deliveries.length !== 2 ||
    t.deliveries.some((v) => v !== ticket) ||
    !report ||
    report.ticketId !== ticket ||
    createHash('sha256').update(report.body).digest('hex') !== report.sha256
  )
    throw new Error('missing or unrelated ticket/report');
  if (
    !comment ||
    comment.ticketId !== ticket ||
    comment.at !== report.at ||
    !clocks.includes(report.at) ||
    report.at < first.at
  )
    throw new Error('missing or unrelated iCode outcome');
  if (
    (comment.status === 'sent') !==
    (t.frames.find((f) => f.at === report.at)?.query === 'NEW')
  )
    throw new Error('comment outcome contradicts snapshot');
  if (comment.status === 'sent' && comment.body !== report.body)
    throw new Error('mismatched comment');
  const notice = notices[0];
  if (
    !notice ||
    t.outboxCount !== 1 ||
    notices.length !== 1 ||
    notice.ticketId !== ticket ||
    notice.at !== report.at ||
    !notice.body.includes(report.body)
  )
    throw new Error('missing or unrelated Infoflow receipt');
  return t;
}

export function normalizeNewmateOffline(
  raw: string,
  _version: string,
  context?: AtifNormalizationContext,
): AtifTrajectory {
  if (!context?.offlineReplayRunId) throw new Error('missing expected run id');
  if (JSON.parse(raw)?.schema === 'cr01-native/v1')
    return verifyNativeRun(raw, context.offlineReplayRunId).trajectory;
  const t = validateReplay(raw, context.offlineReplayRunId);
  const steps: AtifTrajectory['steps'] = [];
  for (const [i, f] of t.frames.entries()) {
    const add = (message: string, source: 'system' | 'agent' = 'system') =>
      steps.push({
        step_id: steps.length + 1,
        timestamp: f.at,
        source,
        message,
      });
    add(
      `probe: ${f.query}, store: ${f.dbStatus}, receipt: ${f.receipt ?? 'no trigger'}`,
    );
    if (i === 5) continue;
    for (const d of t.decisions)
      if (d.at === f.at)
        add(`scripted-router: ${d.kind} ${d.decision} (${d.reason})`, 'agent');
    if (t.report?.at === f.at) {
      add(t.report.body, 'agent');
      add(`iCode: ${t.comment?.status}, Infoflow: ${t.notices[0]?.status}`);
    }
  }
  return {
    schema_version: 'ATIF-v1.7',
    trajectory_id: t.runId,
    agent: { name: 'newmate-offline', version: t.release },
    steps,
  };
}
