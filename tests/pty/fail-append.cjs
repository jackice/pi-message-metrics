// Fault injection only: fail exactly the first metrics append using a real EISDIR.
const fs = require('node:fs');
const { syncBuiltinESMExports } = require('node:module');
const { dirname } = require('node:path');
const append = fs.appendFileSync;
fs.appendFileSync = function (path, data, options) {
  if (path === process.env.F2_SESSION && typeof data === 'string' &&
      data.startsWith('{"type":"custom","customType":"jackice.message-metrics.v1"')) {
    fs.appendFileSync = append;
    syncBuiltinESMExports();
    append(process.env.F2_LOG, '{"event":"inject-eisdir"}\n');
    return append(dirname(path), data, options);
  }
  return append(path, data, options);
};
syncBuiltinESMExports();
