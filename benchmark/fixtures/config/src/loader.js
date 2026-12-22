'use strict';
// Seeded coupling bug: reads env directly with no defaults or interface.
function getConfig(env) {
  return {
    host: env.HOST,
    port: env.PORT,
  };
}
module.exports = { getConfig };
