import standaloneConfig from './server/standalone/vite.config.js';
import { withOlivConfig } from './server/oliv/viteConfig.mjs';

export default (env, options) =>
  withOlivConfig(standaloneConfig(env, options), env);
