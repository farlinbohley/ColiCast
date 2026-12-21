'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ref = require('../reference/full_dry.json');
const data = require('./data.js')(ref,require('./base.js'),require('../reference/merge.js'));
const protocol = require('./protocol.js')(data);
const learner = require('./learning.js')(protocol);
const trial = require('./trial.js')(data,protocol,learner);
function archive() {
  return Object.fromEntries(trial.members.map(key=>[key,fs.readFileSync(path.join(__dirname,'../examples',key+'.csv'),'utf8')]));
}
module.exports = {data,protocol,learner,trial,archive};
