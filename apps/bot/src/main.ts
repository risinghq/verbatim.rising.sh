import { Call } from "./call";
import { readConfig } from "./config";
import { createServer } from "./server";

const config = readConfig(process.env);

const server = createServer({
  secret: config.secret,
  origins: config.origins,
  start(request, gone) {
    const call = new Call(request, config, gone);
    void call.run();
    return { end: () => call.leave("ended") };
  },
});

Bun.serve({ port: config.port, fetch: server.fetch });
console.log(`verbatim bot listening on ${config.port}`);
