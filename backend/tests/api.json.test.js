'use strict';
// API tests against the default JSON-file database.
require('./helpers/env')({ DB_DRIVER: 'json' });
require('./helpers/apiSuite')('JSON file database');
