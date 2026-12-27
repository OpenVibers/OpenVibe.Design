'use strict';
require('./helpers/icon-rule').run(390, '/create').catch((error) => { console.error(error); process.exitCode = 1; });
