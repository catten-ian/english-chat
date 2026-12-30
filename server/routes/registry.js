'use strict';

/* 集中声明 API 路由，保留原有处理器签名和鉴权边界。 */
const health = require('./health');
const music = require('./music');
const auth = require('./auth');
const userData = require('./user-data');
const conversation = require('./conversation-sync');
const gaokao = require('./gaokao');
const backup = require('./backup');
const usage = require('./usage');
const keys = require('./keys');
const proxy = require('./proxy');
const transcription = require('./transcription');
const admin = require('./admin');
const feedback = require('./feedback');
const providers = require('./providers');
const speaking = require('./speaking');
const languageGames = require('./language-games');
const { learningRoute } = require('./learning');

const routeKey = (method, pathname) => method + ' ' + pathname;
const mapOf = entries => new Map(entries.map(([method, pathname, handler]) => [routeKey(method, pathname), handler]));

const publicRoutes = mapOf([
  ['GET', '/api/health', health.healthGet],
  ['GET', '/api/health/anki', health.healthAnki],
  ['GET', '/api/music/list', music.musicList],
  ['POST', '/api/auth/login', auth.login],
  ['GET', '/api/auth/register-challenge', auth.issueRegisterChallenge],
  ['POST', '/api/auth/register', auth.register],
  ['POST', '/api/sync/conversations', conversation.peer]
]);

const authenticatedRoutes = mapOf([
  ['GET', '/api/auth/me', auth.me], ['POST', '/api/auth/logout', auth.logout],
  ['GET', '/api/auth/sessions', auth.sessions], ['POST', '/api/auth/revoke-others', auth.revokeOthers],
  ['POST', '/api/auth/change-password', auth.changePassword], ['POST', '/api/auth/delete', auth.deleteAccount],
  ['GET', '/api/admin/dashboard', admin.adminDashboard], ['GET', '/api/admin/users', admin.listUsers],
  ['POST', '/api/admin/users/update', admin.updateUser], ['GET', '/api/admin/feedback', feedback.adminList],
  ['POST', '/api/admin/feedback/update', feedback.adminUpdate], ['GET', '/api/feedback', feedback.list],
  ['POST', '/api/feedback', feedback.create], ['POST', '/api/speaking/score', speaking.score],
  ['POST', '/api/speaking/recording', speaking.uploadRecording], ['GET', '/api/providers', providers.status],
  ['POST', '/api/providers', providers.save], ['POST', '/api/conversations/delete', conversation.remove],
  ['GET', '/api/gaokao/exams', gaokao.gaokaoExams], ['GET', '/api/gaokao/pushed', gaokao.gaokaoPushed],
  ['POST', '/api/gaokao/push-to-anki', gaokao.gaokaoPushToAnki], ['POST', '/api/backup', backup.backup],
  ['GET', '/api/usage', usage.usageGet], ['DELETE', '/api/usage', usage.usageClear],
  ['GET', '/api/privacy', usage.privacyGet], ['GET', '/api/keys/status', keys.keysStatus],
  ['POST', '/api/keys/rotate', keys.keysRotate], ['POST', '/api/keys/rotate-base', keys.keysRotateBase],
  ['POST', '/api/proxy/chat', proxy.chat], ['POST', '/api/proxy/chat/stream', proxy.chatStream],
  ['POST', '/api/proxy/websearch', proxy.websearch], ['POST', '/api/proxy/transcribe', transcription.transcribe],
  ['POST', '/api/language-games/start', languageGames.start],
  ['POST', '/api/language-games/turn', languageGames.turn],
  ['POST', '/api/language-games/finish', languageGames.finish],
  ['POST', '/api/language-games/voice-sdp', languageGames.voiceSdp],
  ['POST', '/api/language-games/dispatch-command', languageGames.dispatchCommand],
  ['GET', '/api/language-games/leaderboard', languageGames.leaderboard],
  ['POST', '/api/proxy/anki', proxy.ankiProxy]
]);

const dynamicRoutes = [
  ['GET', /^\/api\/speaking\/recording\/([A-Za-z0-9_-]{8,80})$/, (req,res,m) => speaking.downloadRecording(req,res,m[1])],
  ['GET', /^\/api\/db\/(\w+)$/, (req,res,m) => userData.dbKey(req,res,m[1])],
  ['POST', /^\/api\/db\/(\w+)$/, (req,res,m) => userData.dbKey(req,res,m[1])],
  ['GET', /^\/api\/gaokao\/exam\/(.+)$/, (req,res,m) => gaokao.gaokaoExam(req,res,m[1])],
  ['GET', /^\/api\/gaokao\/question\/(\d+)$/, (req,res,m) => gaokao.gaokaoQuestion(req,res,m[1])],
  ['POST', /^\/api\/keys\/test\/(\w+)$/, (req,res,m) => keys.keysTest(req,res,m[1])],
  ['POST', /^\/api\/proxy\/tts\/([\w-]+)$/, (req,res,m) => proxy.tts(req,res,m[1])]
];

async function dispatch(map, method, pathname, req, res) {
  const handler = map.get(routeKey(method, pathname));
  if (!handler) return false;
  await handler(req, res);
  return true;
}

async function dispatchPublic(method, pathname, req, res) {
  return dispatch(publicRoutes, method, pathname, req, res);
}

async function dispatchAuthenticated(method, pathname, req, res) {
  const learning = learningRoute(method, pathname);
  if (learning) { await learning(req, res); return true; }
  if (await dispatch(authenticatedRoutes, method, pathname, req, res)) return true;
  const route = dynamicRoutes.find(([m, pattern]) => m === method && pattern.test(pathname));
  if (!route) return false;
  await route[2](req, res, route[1].exec(pathname));
  return true;
}

module.exports = { dispatchPublic, dispatchAuthenticated, publicRoutes, authenticatedRoutes, dynamicRoutes };
