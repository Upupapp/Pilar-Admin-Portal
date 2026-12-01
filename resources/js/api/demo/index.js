// The demo backend's entry: core + every module's handlers. Loaded only when
// VITE_DEMO_MODE=true (see ../client.js), as its own chunk.
import './modules/auth';
import './modules/tulong';
import './modules/admin';
import './modules/constituents';
import './modules/dashboard';
import './modules/sakuna';
import './modules/dokyu';

export { handle } from './core';
