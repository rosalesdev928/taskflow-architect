import { loadDbConfig } from './config.js';
import { createDb } from './shared/infrastructure/database.js';
import { migrate } from './shared/infrastructure/migrations.js';

const config = loadDbConfig(process.env, 'taskflow_migrator', 'DB_MIGRATOR_PASSWORD');
const db = createDb(config, (error) => console.error(error));
try {
  const applied = await migrate(db);
  console.log(JSON.stringify({ msg: 'migrations finished', applied }));
} finally {
  await db.destroy();
}
