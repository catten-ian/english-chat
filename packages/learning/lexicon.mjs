// Used by Vite and the API. Keep the full NLP data out of the browser.
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
const require = createRequire(import.meta.url)
const tags = require('wink-lexicon/src/lexicon.js')
const irregular = require('wink-lexicon/src/irregular-verbs.js')
const list = predicate => Object.keys(tags).filter(w => /^[a-z]+$/.test(w) && predicate(tags[w],w)).join(' ')

export const lexicon = {
  verbs: list(t => t.includes('VB') || t.includes('VBP')),
  nouns: list(t => t.includes('NN')),
  adjectives: list((t,w) => t[0] === 'JJ' && /(?:ed|ing|en|wn|nt|st)$/.test(w)),
  participles: list(t => t.includes('JJ') && t.includes('VBN')),
  irregular: {...irregular,has:'have',had:'have',been:'be',being:'be'}
}
export const notice = '/*!\n' + readFileSync(require.resolve('wink-lexicon/LICENSE'),'utf8') +
  '\nPortions derived from fnTBL, copyright Johns Hopkins University, Radu Florian and Grace Ngai.' +
  '\nwww.cs.jhu.edu/~rflorian/fntbl/license.html\n*/'
