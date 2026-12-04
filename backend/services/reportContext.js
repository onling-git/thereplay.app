const fs = require('fs');
const path = require('path');

function loadContext(name) {
  return fs.readFileSync(path.join(__dirname, '..', 'report-context', name), 'utf8').trim();
}

function renderContext(template, values) {
  return template.replace(/\{\{([a-zA-Z]+)\}\}/g, (_match, key) => {
    if (!Object.hasOwn(values, key)) throw new Error(`Missing report context value: ${key}`);
    return String(values[key]);
  });
}

module.exports = { loadContext, renderContext };
