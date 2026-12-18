import { env } from '../config/env.js';
import { LocalStorage } from './localStorage.js';

export const storage = new LocalStorage(env.STORAGE_DIR);
