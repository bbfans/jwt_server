import { createApp } from "./app.js";
import { loadConfig } from "./config.js";

const config = loadConfig();
const { app, database } = await createApp(config);
const server = app.listen(config.port, config.host, () => {
  console.log(`JWT learning server listening at ${config.issuer}`);
});

function shutdown(): void {
  server.close(() => {
    database.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
