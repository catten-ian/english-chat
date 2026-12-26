/* Explicit adapter for the local native scheduler. */
'use strict';

const { validateLocalSchedulerConfig } = require('./scheduler-config');
const { createClient } = require('./scheduler');

function createNativeAnkiAdapter(config) {
  const validated = validateLocalSchedulerConfig(config);
  if (!validated.enabled) {
    return { enabled: false, reason: validated.reason };
  }
  const client = createClient(validated);
  // During migration the existing package converter can stay on its own
  // loopback port and open the same shards. Never fork review state.
  const transfer = config?.transferUrl ? createClient({...validated, url:config.transferUrl}) : client;
  return {
    enabled: true,
    config: validated,
    health: () => client.health(),
    listDecks: (userId) => client.listDecks(userId),
    createNote: (userId, payload) => client.createNote(userId, payload),
    dueCards: (userId, payload) => client.dueCards(userId, payload),
    allCards: (userId, payload) => client.allCards(userId, payload),
    recordLearning: client.recordLearning,
    paceEstimate: client.paceEstimate,
    crossScenarioMastery: client.crossScenarioMastery,
    browseCards: client.browseCards,
    updateCard: client.updateCard,
    suspendCard: client.suspendCard,
    deckOptions: client.deckOptions,
    saveDeckOptions: client.saveDeckOptions,
    optimizeDeckOptions: client.optimizeDeckOptions,
    preview: (userId, payload) => client.preview(userId, payload),
    answer: (userId, cardId, payload) => client.answer(userId, cardId, payload),
    importPreview: (userId, payload) => transfer.importPreview(userId, payload),
    importCommit: (userId, payload) => transfer.importCommit(userId, payload),
    importSnapshot: (userId, payload) => transfer.importSnapshot(userId, payload),
    validateSnapshot: (userId, payload) => transfer.validateSnapshot(userId, payload),
    exportPackage: (userId) => transfer.exportPackage(userId),
    exportOfficialPackage: (userId) => transfer.exportOfficialPackage(userId),
    importPackage: (userId, payload) => transfer.importPackage(userId, payload),
    importOfficialPackage: (userId, payload) => transfer.importOfficialPackage(userId, payload),
    exportSnapshot: (userId) => transfer.exportSnapshot(userId)
  };
}

module.exports = { createNativeAnkiAdapter };

