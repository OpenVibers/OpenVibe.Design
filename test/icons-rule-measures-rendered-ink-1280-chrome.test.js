'use strict';
require('./helpers/icon-rule').run(1280).catch((error) => { console.error(error); process.exitCode = 1; });
