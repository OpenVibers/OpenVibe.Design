'use strict';
require('./helpers/icon-rule').run(390).catch((error) => { console.error(error); process.exitCode = 1; });
