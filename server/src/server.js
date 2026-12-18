import mongoose from 'mongoose';
import { app } from './app.js';
import { env } from './config/env.js';
import { getKek } from './crypto/keys.js';

getKek(env.KEK_CURRENT_VERSION); // fail fast if the KEK is missing/invalid
await mongoose.connect(env.MONGO_URI);
app.listen(env.PORT, () => console.log(`SecureVault API on :${env.PORT}`));
