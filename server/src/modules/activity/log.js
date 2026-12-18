import { Activity } from '../../models/index.js';

export async function logActivity(req, action, extra = {}) {
  try {
    await Activity.create({
      userId: req.user?._id,
      action,
      ip: req.ip,
      userAgent: req.get('user-agent')?.slice(0, 200),
      ownerId: extra.ownerId ?? req.user?._id,
      ...extra,
    });
  } catch (e) {
    console.error('activity log failed', e.message); // logging must never break a request
  }
}
