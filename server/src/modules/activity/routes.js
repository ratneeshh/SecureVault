import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { ah } from '../../middleware/errors.js';
import { Activity } from '../../models/index.js';

const r = Router();
r.get('/', requireAuth, ah(async (req, res) => {
  const items = await Activity.find({ $or: [{ userId: req.user._id }, { ownerId: req.user._id }] }).sort({ ts: -1 }).limit(100);
  res.json({ items });
}));
export default r;
