import { json, requireUser, env } from './_lib.js';

export default {
  fetch: requireUser(async (request, user) =>
    json({ user, plugin: env.searchPlugin, maxOutputTokens: env.maxOutputTokens })),
};
