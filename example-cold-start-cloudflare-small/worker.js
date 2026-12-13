export default {
  async fetch(request, env) {
    const greeting = await env.CACHE.get("greeting");
    await env.JOBS.send({ path: new URL(request.url).pathname });
    return new Response(`${greeting} (${env.ENV})\n`);
  },
  async queue(batch, env) {
    for (const message of batch.messages) {
      await env.DB.prepare("select 1").run();
      message.ack();
    }
  },
};
