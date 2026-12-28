'use strict';
require('./helpers/icon-rule').run(1280, '/create').catch((error) => { console.error(error); process.exitCode = 1; });
