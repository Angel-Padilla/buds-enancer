// Loads the app's ES modules in Node, with the given replacements for native packages.
const path = require('node:path');
const babel = require('@babel/core');

exports.makeLoader = function makeLoader(mocks = {}) {
  const loaded = new Map();
  return function load(relativePath) {
    const filename = path.resolve(__dirname, '..', relativePath);
    if (loaded.has(filename)) return loaded.get(filename);
    const { code } = babel.transformFileSync(filename, {
      babelrc: false,
      configFile: false,
      plugins: ['@babel/plugin-transform-modules-commonjs'],
    });
    const module = { exports: {} };
    const resolve = (id) => {
      if (mocks[id]) return mocks[id];
      const target = path.resolve(path.dirname(filename), id);
      return id.endsWith('.json') ? require(target) : load(path.relative(path.resolve(__dirname, '..'), `${target}.js`));
    };
    new Function('module', 'exports', 'require', code)(module, module.exports, resolve);
    loaded.set(filename, module.exports);
    return module.exports;
  };
};
