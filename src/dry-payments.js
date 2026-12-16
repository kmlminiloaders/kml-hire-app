// Existing jobs have no deposit. Keep invoice face value and settled income intact.
export function hireBalance(job) {
  return job.paid ? 0 : (Math.round(job.total * 100) - (job.depositCents ?? 0)) / 100;
}

export function validDryAmounts(job) {
  const valid = cents => Number.isSafeInteger(cents) && cents >= 0 && cents <= 100000000;
  if (job.depositCents === undefined && job.bondDueCents === undefined) return true;
  return job.type === 'dry' && valid(job.depositCents ?? 0) && valid(job.bondDueCents ?? 0)
    && (job.depositCents ?? 0) <= Math.round(job.total * 100)
    && (!job.depositCents || job.paid || hireBalance(job) > 0);
}

export function checkPayments(previous, incoming, restricted) {
  const old = new Map(previous.map(job => [job.id, job]));
  const changed = [];
  for (const job of incoming) {
    if (!validDryAmounts(job)) return null;
    const before = old.get(job.id);
    old.delete(job.id);
    if (before?.depositCents && (job.depositCents !== before.depositCents ||
        job.total !== before.total || (before.paid && !job.paid))) return null;
    if ((before?.depositCents ?? 0) !== (job.depositCents ?? 0)) {
      if (restricted || before?.paid) return null;
      changed.push(job.id);
    }
  }
  return [...old.values()].some(job => job.depositCents) ? null : changed;
}
