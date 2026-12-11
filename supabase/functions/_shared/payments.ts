/**
 * Turning a confirmed Razorpay payment into a host plan. Used by
 * razorpay-webhook (Razorpay tells us) and razorpay-reconcile (we ask Razorpay),
 * so both paths behave the same. activate_host_subscription is idempotent per
 * payment id, so both arriving for one payment gives one plan.
 */

// deno-lint-ignore no-explicit-any
type Db = any;

export type Settled =
  | { status: "activated" | "duplicate"; subscription_id: string }
  | { status: "already_paid" | "needs_admin"; problem: string };

/** Throws only on errors worth retrying (network, database down). */
export async function settlePayment(
  db: Db, application: string, paymentId: string, amountPaise: number, paidAt: string | null, source: string,
): Promise<Settled> {
  const { data, error } = await db.rpc("activate_host_subscription", {
    p_application: application, p_payment_id: paymentId, p_amount_paise: amountPaise, p_paid_at: paidAt,
  });
  if (error) {
    // P0001 = wrong amount or unknown checkout: retrying won't fix it, a person must look
    if (error.code === "P0001") {
      await report(db, application, paymentId, `${source}: ${error.message}`);
      return { status: "needs_admin", problem: error.message };
    }
    throw new Error(`activate_host_subscription: ${error.message}`);
  }
  if (data?.status === "already_paid") {
    const problem = `${source}: a second payment (${paymentId}) arrived for a checkout that was already paid. Refund it in Razorpay.`;
    await report(db, application, paymentId, problem);
    return { status: "already_paid", problem };
  }
  return data as Settled;
}

/** Records the problem once and emails the admins (repeat calls are ignored). */
export async function report(db: Db, application: string | null, paymentId: string, problem: string) {
  console.error("payment issue", application, paymentId, problem);
  const { error } = await db.rpc("report_payment_issue", {
    p_application: isUuid(application) ? application : null, p_payment_id: paymentId, p_problem: problem,
  });
  if (error) console.error("report_payment_issue failed", error.message);
}

export const isUuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Razorpay gives unix seconds. */
export const fromUnix = (s: unknown): string | null =>
  typeof s === "number" && s > 0 ? new Date(s * 1000).toISOString() : null;
