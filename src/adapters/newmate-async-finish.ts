export type NativeRouteState = 'pending' | 'new' | 'attach' | 'ignore';
export type NativeWorkState =
  | 'pending'
  | 'ready'
  | 'dropped'
  | 'failed'
  | 'none';
export type ReceiptState =
  | 'pending'
  | 'sent'
  | 'rejected'
  | 'failed'
  | 'cancelled';

export interface NativeRunObservation {
  readonly runId: string;
  /** Monotonic seconds since the first received event. */
  readonly elapsedSeconds: number;
  readonly inputsComplete: boolean;
  readonly route: NativeRouteState;
  readonly routingComplete: boolean;
  readonly work: NativeWorkState;
  readonly workComplete: boolean;
  readonly executionSettledAtSeconds: number | null;
  /** The host reports the expected channel/message inventory for this run. */
  readonly deliveryInventoryComplete: boolean;
  readonly receipts: readonly ReceiptState[];
  readonly evidenceComplete: boolean;
  readonly invalidatingIncident?: string;
}

export type NativeFinishState =
  | 'wait-execution'
  | 'wait-delivery'
  | 'freeze'
  | 'execution-timeout'
  | 'delivery-timeout'
  | 'indeterminate'
  | 'abort-invalid';

export interface NativeFinishOptions {
  readonly runId: string;
  readonly executionBudgetSeconds: number;
  readonly deliveryWindowSeconds: number;
  /** Returns a bounded, read-only observation using the controller's run clock. */
  readonly observe: () => NativeRunObservation;
  readonly shouldStop: () => boolean;
  readonly pollMilliseconds?: number;
}

export interface NativeFinishResult {
  readonly state: Exclude<
    NativeFinishState,
    'wait-execution' | 'wait-delivery'
  >;
  readonly observations: number;
  readonly elapsedSeconds: number;
}

export function classifyNativeObservation(
  observation: NativeRunObservation,
  options: Pick<
    NativeFinishOptions,
    'runId' | 'executionBudgetSeconds' | 'deliveryWindowSeconds'
  >,
): NativeFinishState {
  if (observation.invalidatingIncident) return 'abort-invalid';
  const { elapsedSeconds: elapsed, executionSettledAtSeconds: settled } =
    observation;
  const { executionBudgetSeconds: execution, deliveryWindowSeconds: delivery } =
    options;
  if (
    !options.runId ||
    observation.runId !== options.runId ||
    [elapsed, execution, delivery].some(
      (value) => !Number.isFinite(value) || value < 0,
    ) ||
    (settled !== null &&
      (!Number.isFinite(settled) || settled < 0 || settled > elapsed))
  )
    return 'indeterminate';

  const terminalRoute =
    observation.route === 'ignore'
      ? observation.work === 'none'
      : (observation.route === 'new' || observation.route === 'attach') &&
        (observation.work === 'ready' ||
          observation.work === 'dropped' ||
          observation.work === 'failed');
  const executionComplete =
    observation.inputsComplete &&
    observation.routingComplete &&
    observation.workComplete &&
    terminalRoute;
  if (!executionComplete || settled === null || settled > execution) {
    if (elapsed < execution) return 'wait-execution';
    return observation.inputsComplete &&
      observation.evidenceComplete &&
      !(executionComplete && settled === null)
      ? 'execution-timeout'
      : 'indeterminate';
  }

  const deadline = settled + delivery;
  const pending = observation.receipts.includes('pending');
  const complete =
    observation.deliveryInventoryComplete && observation.evidenceComplete;
  if (complete && !pending && elapsed <= deadline) return 'freeze';
  if (elapsed < deadline) return 'wait-delivery';
  return complete ? 'delivery-timeout' : 'indeterminate';
}

/** Wait for terminal work and delivery before the runner captures evidence. */
export async function waitForNativeRun(
  options: NativeFinishOptions,
): Promise<NativeFinishResult | null> {
  const poll = options.pollMilliseconds ?? 1000;
  if (!Number.isFinite(poll) || poll <= 0)
    throw new Error('invalid poll interval');
  const started = performance.now();
  let previousElapsed = -1;
  let settledAt: number | null = null;
  let observations = 0;
  for (;;) {
    if (options.shouldStop()) return null;
    const observation = options.observe();
    observations += 1;
    const elapsedSeconds = (performance.now() - started) / 1000;
    const clockRegressed =
      observation.elapsedSeconds < previousElapsed ||
      (settledAt !== null &&
        observation.executionSettledAtSeconds !== settledAt);
    const hardLimit =
      options.executionBudgetSeconds + options.deliveryWindowSeconds;
    const state = observation.invalidatingIncident
      ? 'abort-invalid'
      : clockRegressed
        ? 'indeterminate'
        : classifyNativeObservation(observation, options);
    if (options.shouldStop() && state !== 'abort-invalid') return null;
    if (elapsedSeconds > hardLimit && state === 'freeze') {
      return { state: 'indeterminate', observations, elapsedSeconds };
    }
    if (state !== 'wait-execution' && state !== 'wait-delivery') {
      return { state, observations, elapsedSeconds };
    }
    // Bound polling even if the observer stops advancing its clock.
    if (elapsedSeconds >= hardLimit) {
      return { state: 'indeterminate', observations, elapsedSeconds };
    }
    previousElapsed = observation.elapsedSeconds;
    settledAt = observation.executionSettledAtSeconds;
    const deadline =
      state === 'wait-execution'
        ? options.executionBudgetSeconds
        : (settledAt ?? 0) + options.deliveryWindowSeconds;
    await new Promise<void>((resolve) =>
      setTimeout(
        resolve,
        Math.min(
          poll,
          (deadline - previousElapsed) * 1000,
          (hardLimit - elapsedSeconds) * 1000,
        ),
      ),
    );
  }
}
