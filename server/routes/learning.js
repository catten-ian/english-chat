'use strict';
// Resolved only after the main API has authenticated the request.
const game = require('./world-game');
const {nativeAnki} = require('./native-anki');
const {addSelection} = require('./vocabulary');
const {weakPointsCluster} = require('./weak-points');
const {sources} = require('./reading-sources');
const {learning} = require('./proxy');
const {learningExtract} = require('./learning-web');
const {learningAnalysis} = require('./learning-analysis');
const get = new Map([
  ['/api/learning', learning],
  ['/api/reading/sources', sources],
  ['/api/world-game/state', game.state],
  ['/api/world-game/feedback', game.feedback]
]);
const post = new Map([
  ['/api/learning', learning],
  ['/api/learning/extract', learningExtract],
  ['/api/learning/analysis', learningAnalysis],
  ['/api/weak-points/cluster', weakPointsCluster],
  ['/api/vocabulary/add', addSelection],
  ['/api/world-game/npc', game.npc],
  ['/api/world-game/move', game.move],
  ['/api/world-game/questions', game.questions],
  ['/api/world-game/answer', game.answer],
  ['/api/world-game/settle', game.settle],
  ['/api/world-game/feedback', game.feedback],
  ['/api/world-game/feedback/retry', game.retryFeedback],
  ['/api/world-game/state', game.state]
]);
function learningRoute(method,pathname) {
  if (pathname.startsWith('/api/native-anki/')) return nativeAnki;
  return (method === 'GET' ? get : method === 'POST' ? post : null)?.get(pathname);
}
module.exports = {learningRoute};
