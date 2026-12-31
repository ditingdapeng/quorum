// CR-01 acceptance only. Treat missing or inconsistent evidence as a capture error.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { AtifTrajectory } from '../atif/types.ts';

const id = z.string().min(1);
const text = z.object({ type: z.literal('text'), text: z.string() });
const target = z.literal('infoflow:offline-1');
const result = z.object({
  toolCallId: id,
  isError: z.literal(false),
  content: z.array(text).min(1),
});
const call = z.object({ callId: id, name: id, arguments: id });
const report = z.object({
  state: z.literal('ready'),
  publicMessage: id,
  summary: id,
  at: id,
});
const event = z.object({ seq: z.number(), type: id, data: z.unknown() });
const traceSchema = z.object({
  schema: z.literal('cr01-native/v1'),
  release: z.literal('e46e11920d5b'),
  runId: id,
  native: z.object({
    runId: id,
    runtime: z.literal('ready'),
    at: id,
    inputs: z
      .array(
        z.object({
          id,
          kind: id,
          outcome: z.literal('stored'),
          receivedAt: id,
        }),
      )
      .length(3),
    triggers: z.array(id).length(3),
    decisions: z.array(
      z.object({
        id,
        kind: id,
        triggerIds: z.array(id),
        ticketId: id.optional(),
        strength: id.optional(),
      }),
    ),
    tickets: z
      .array(
        z.object({
          id,
          decisionId: id,
          origin: z.object({ triggerId: id }),
          ended: z.object({ outcome: z.literal('completed') }),
          inputs: z.array(
            z.object({
              triggerId: id.optional(),
              deliveredTo: id.optional(),
              readAt: id.optional(),
            }),
          ),
          assignments: z
            .array(
              z.object({
                id,
                startedAt: id,
                endedAt: id,
                state: z.literal('ended'),
                report,
              }),
            )
            .length(1),
        }),
      )
      .length(1),
    reports: z.array(report).length(1),
    gates: z.array(
      z.object({
        ticketId: id,
        on: id,
        norm: id,
        verdict: id,
        at: id,
        overridden: z.boolean().optional(),
        model: id,
      }),
    ),
    sessions: z
      .array(
        z.object({
          id,
          preset: id,
          status: z.literal('idle'),
          events: z.array(event),
        }),
      )
      .length(2),
    effects: z.array(z.unknown()).length(0),
    outbox: z
      .array(
        z.object({
          id,
          ticketId: id,
          text: id,
          status: z.literal('sent'),
          channel: z.object({ thread: target, source: z.literal('infoflow') }),
        }),
      )
      .min(2),
  }),
  receipts: z.array(
    z.object({
      runId: id,
      kind: id,
      at: id,
      sequence: z.number(),
      id: id.optional(),
      messageId: id.optional(),
      ticketId: id.optional(),
      body: id.optional(),
      bodySHA256: id.optional(),
      target: target.optional(),
      publication: z
        .object({
          comments: z.array(
            z.object({ path: id, message: id, line: z.number() }),
          ),
        })
        .optional(),
    }),
  ),
  observations: z.array(
    z.object({
      report: z.boolean(),
      outbox: z.array(id),
      effects: z.array(z.tuple([id, z.number()])),
    }),
  ),
  audit: z
    .array(
      z.object({
        runId: id,
        role: id,
        sessionId: id.nullable(),
        emittedToolNames: z.array(id),
      }),
    )
    .min(1),
});
export function verifyNativeRun(raw: string, runId: string) {
  const t = traceSchema.parse(JSON.parse(raw));
  const n = t.native;
  assert(
    t.runId === runId &&
      n.runId === runId &&
      t.receipts.every((r, i) => r.runId === runId && r.sequence === i + 1) &&
      t.audit.every((x) => x.runId === runId),
    'unrelated native run',
  );
  assert.deepEqual(
    n.inputs.map((i) => i.kind),
    ['change-opened', 'change-updated', 'change-closed'],
  );
  assert.deepEqual(
    n.inputs.map((i) => i.id),
    n.triggers,
  );
  assert.deepEqual(
    t.receipts.filter((r) => r.kind === 'input').map((r) => r.id),
    n.triggers,
  );
  const ticket = n.tickets[0];
  const assignment = ticket?.assignments[0];
  const accepted = n.decisions.find((d) => d.kind === 'accept');
  assert(
    ticket &&
      assignment &&
      accepted &&
      accepted.strength === 'inferred' &&
      accepted.ticketId === ticket.id &&
      accepted.id === ticket.decisionId &&
      accepted.triggerIds.includes(ticket.origin.triggerId) &&
      ticket.origin.triggerId === n.triggers[0],
    'missing native admission',
  );
  assert(
    ticket.inputs.some(
      (i) =>
        i.triggerId === n.triggers[1] &&
        i.deliveredTo === assignment.id &&
        i.readAt,
    ),
    'update did not reach worker',
  );
  assert(
    n.decisions.some(
      (d) => d.kind === 'ignore' && d.triggerIds.includes(n.triggers[2] ?? ''),
    ),
    'missing close decision',
  );
  assert.deepEqual(assignment.report, n.reports[0]);
  const gate = n.gates.find(
    (g) =>
      g.ticketId === ticket.id &&
      g.norm === 'decision-review' &&
      g.on === 'report' &&
      g.verdict === 'approve' &&
      !g.overridden,
  );
  assert(
    gate &&
      gate.model === 'cr01-p38-scripted/router' &&
      Date.parse(gate.at) <= Date.parse(assignment.report.at) &&
      t.audit.some((a) => a.role === 'review-gate'),
    'missing report review',
  );
  const steps: AtifTrajectory['steps'] = [];
  const used = new Set<string>();
  function tools(preset: string) {
    const session = n.sessions.find((s) => s.preset === preset);
    assert(session, 'missing session');
    if (preset === 'dsh-superagent-worker')
      assert.equal(session.id, `worker-${ticket?.id}`);
    const responses = new Map<string, { seq: number; body: string }>();
    for (const e of session.events) {
      if (e.type === 'turn/end')
        assert.equal(
          z.object({ reason: z.object({ kind: id }) }).parse(e.data).reason
            .kind,
          'completed',
        );
      if (e.type !== 'tool/result') continue;
      const m = z.object({ message: result }).parse(e.data).message;
      assert(!responses.has(m.toolCallId));
      responses.set(m.toolCallId, {
        seq: e.seq,
        body: m.content.map((c) => c.text).join('\n'),
      });
    }
    const outputs = new Map<
      string,
      { args: Record<string, unknown>; body: string }
    >();
    for (const e of session.events.filter((x) => x.type === 'tool/call')) {
      const c = call.parse(e.data);
      const reply = responses.get(c.callId);
      assert(
        reply && reply.seq > e.seq && !used.has(c.callId),
        'missing or duplicate tool result',
      );
      used.add(c.callId);
      responses.delete(c.callId);
      assert(
        t.audit.some(
          (a) =>
            a.sessionId === session.id && a.emittedToolNames.includes(c.name),
        ),
        'unmatched model response',
      );
      const args = JSON.parse(c.arguments);
      outputs.set(c.name, { args, body: reply.body });
      steps.push({
        step_id: steps.length + 1,
        source: 'agent',
        message: c.name,
        extra: { session: session.id, seq: e.seq },
        tool_calls: [
          { tool_call_id: c.callId, function_name: c.name, arguments: args },
        ],
        observation: {
          results: [{ source_call_id: c.callId, content: reply.body }],
        },
      });
    }
    assert.equal(responses.size, 0);
    return outputs;
  }
  const router = tools('dsh-superagent-router'),
    worker = tools('dsh-superagent-worker');
  assert.equal(
    router.get('orchestrator_eval')?.args['trigger_id'],
    ticket.origin.triggerId,
  );
  const decision = JSON.parse(
    router.get('orchestrator_eval_decide')?.body ?? 'null',
  );
  assert(
    decision?.decision === 'accept' && decision.ticket?.ticket_id === ticket.id,
  );
  assert(
    Number(worker.get('bash')?.body.trim()) > 0 &&
      worker.get('read')?.body.includes('diff --git'),
    'missing actual diff inspection',
  );
  const reviewed = worker.get('orchestrator_cr_review');
  assert(reviewed);
  const publication = t.receipts.filter((r) => r.kind === 'publication');
  assert.equal(publication.length, 1);
  const review = JSON.parse(reviewed.body);
  assert(review.published === 1 && review.unreachable.length === 0);
  assert.deepEqual(
    publication[0]?.publication?.comments,
    reviewed.args['comments'],
  );
  const submitted = worker.get('orchestrator_report');
  assert(
    submitted &&
      submitted.args['public_message'] === assignment.report.publicMessage,
  );
  const summary = JSON.parse(submitted.body);
  const completion = summary.review_delivery?.[0]?.id;
  assert(
    summary.reported &&
      completion &&
      completion === review.review_delivery?.[0]?.id &&
      n.outbox.some((m) => m.id === completion),
    'missing completed-review message',
  );
  const notices = t.receipts.filter((r) => r.kind === 'notice');
  assert.equal(notices.length, n.outbox.length);
  assert.equal(new Set(n.outbox.map((m) => m.id)).size, n.outbox.length);
  for (const msg of n.outbox) {
    const receipt = notices.find((r) => r.messageId === msg.id);
    const retry = t.receipts.find(
      (r) => r.kind === 'retry' && r.messageId === msg.id,
    );
    assert(
      receipt &&
        retry &&
        msg.ticketId === ticket.id &&
        receipt.ticketId === ticket.id &&
        retry.ticketId === ticket.id &&
        retry.sequence < receipt.sequence &&
        receipt.target === msg.channel.thread &&
        receipt.body === msg.text &&
        retry.bodySHA256 ===
          createHash('sha256').update(msg.text).digest('hex'),
      'missing or mismatched collector receipt',
    );
  }
  assert(
    t.observations.some(
      (o) =>
        o.report &&
        o.outbox.includes('pending') &&
        o.effects.some(([k, n]) => k === 'reply' && n > 0),
    ),
    'no observed pending delivery after report',
  );
  const trajectory: AtifTrajectory = {
    schema_version: 'ATIF-v1.7',
    trajectory_id: runId,
    agent: { name: 'cr01-native-controlled', version: t.release },
    steps,
  };
  return {
    trajectory,
    ticketId: ticket.id,
    completion,
    report: assignment.report.publicMessage,
  };
}
