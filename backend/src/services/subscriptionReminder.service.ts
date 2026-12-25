import { SubscriptionModel, UserModel } from '../models';
import { env } from '../config/env';
import { escapeHtml, isEmailConfigured, sendTransactionalEmail } from '../utils/email';

const DAY = 24 * 60 * 60 * 1000;

/**
 * Emails merchants 7 days and 1 day before a paid plan expires. Each reminder is
 * claimed by storing the period end it was sent for, so it goes out once per
 * period, even with two server instances, and re-arms after a renewal.
 */
export async function sendPlanExpiryReminders(
  now = new Date(),
  send: typeof sendTransactionalEmail = sendTransactionalEmail,
  configured = isEmailConfigured(),
): Promise<number> {
  if (!configured) return 0;
  const at = (days: number) => new Date(now.getTime() + days * DAY);
  const windows = [
    { days: 1, field: 'reminder1SentFor' as const, from: now, to: at(1) },
    { days: 7, field: 'reminder7SentFor' as const, from: at(1), to: at(7) },
  ];
  let sent = 0;

  for (const w of windows) {
    const due = await SubscriptionModel.find({
      status: 'active',
      planId: { $ne: 'free' },
      currentPeriodEnd: { $gt: w.from, $lte: w.to },
      $expr: { $ne: [`$${w.field}`, '$currentPeriodEnd'] },
    }).exec();

    for (const sub of due) {
      const claim = await SubscriptionModel.updateOne(
        { _id: sub._id, currentPeriodEnd: sub.currentPeriodEnd, [w.field]: { $ne: sub.currentPeriodEnd } },
        { $set: { [w.field]: sub.currentPeriodEnd } },
      );
      if (claim.modifiedCount !== 1) continue;

      try {
        const user = await UserModel.findById(sub.ownerId).select('email').lean().exec();
        if (!user?.email) continue;
        const date = sub.currentPeriodEnd!.toLocaleDateString('en-IN', {
          dateStyle: 'long',
          timeZone: 'Asia/Kolkata',
        });
        const plan = sub.planId.charAt(0).toUpperCase() + sub.planId.slice(1);
        const when = w.days === 1 ? 'within 1 day' : 'within 7 days';
        const link = `${(env.APP_URL || env.CORS_ORIGIN.split(',')[0]!).replace(/\/$/, '')}/subscriptions`;
        const text = `Your STORVA ${plan} plan expires ${when}, on ${date}. Renew here: ${link}`;
        await send({
          to: user.email,
          subject: `Your STORVA ${plan} plan expires on ${date}`,
          text,
          html: `<p>Your STORVA ${escapeHtml(plan)} plan expires ${when}, on ${escapeHtml(date)}.</p><p><a href="${escapeHtml(link)}">Renew your plan</a></p>`,
        });
        sent += 1;
      } catch (err) {
        // Release the claim so the next run retries.
        await SubscriptionModel.updateOne({ _id: sub._id }, { $set: { [w.field]: null } });
        console.error('[STORVA API] Plan expiry email failed:', (err as Error).message);
      }
    }
  }
  return sent;
}
