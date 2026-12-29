import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { stopTelemetry } from './telemetry.js';

const config = loadConfig(process.env);
const app = await createApp(config);
app.getHttpAdapter().getInstance().addHook('onClose', stopTelemetry);
await app.listen(config.port, '0.0.0.0');
