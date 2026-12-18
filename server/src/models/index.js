import mongoose from 'mongoose';
const { Schema, model } = mongoose;

const User = model('User', new Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true, lowercase: true },
  passwordHash: { type: String, required: true },
  failedLogins: { type: Number, default: 0 },
  lockUntil: { type: Date, default: null },
}, { timestamps: true }));

const Session = model('Session', new Schema({
  tokenHash: { type: String, required: true, unique: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } }, // TTL cleanup
  ip: String,
  userAgent: String,
}, { timestamps: true }));

const File = model('File', new Schema({
  ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  originalName: { type: String, required: true },
  storageKey: { type: String, required: true, unique: true }, // random UUID, never the user's filename
  size: { type: Number, required: true },                     // plaintext size
  wrappedDek: { type: String, required: true },
  kekVersion: { type: Number, required: true },
}, { timestamps: true }));

const Share = model('Share', new Schema({
  fileId: { type: Schema.Types.ObjectId, ref: 'File', required: true, index: true },
  ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  passwordHash: { type: String, default: null },
  expiresAt: { type: Date, required: true },
  maxDownloads: { type: Number, required: true },
  downloadCount: { type: Number, default: 0 },
  revokedAt: { type: Date, default: null },
}, { timestamps: true }));

const Activity = model('Activity', new Schema({
  userId: { type: Schema.Types.ObjectId, index: true },
  ownerId: { type: Schema.Types.ObjectId, index: true },
  fileId: Schema.Types.ObjectId,
  shareId: Schema.Types.ObjectId,
  action: { type: String, required: true },
  ip: String,
  userAgent: String,
  ts: { type: Date, default: Date.now, index: true },
}));

export { User, Session, File, Share, Activity };
