// Web and API both use dictionary-backed forms. The second word of a phrasal verb
// constrains the first, so a whole sentence never gets reduced as a phrase.
export function createLemmatizer({verbs, nouns, adjectives, participles, irregular}) {
  const participle = new Set(participles.split(' '));
  const verb = new Set((verbs + ' study use carry stop plan travel organise realise practise').split(' '));
  const noun = new Set((nouns + ' apple cat dog book city bus child student opportunity').split(' '));
  const adjective = new Set((adjectives + ' interesting interested excited exciting boring bored tired amazing surprised surprising confusing confused disappointed fascinating exhausted promising outstanding talented gifted married worried relaxed crowded broken known lost').split(' '));
  const unchanged = new Set('news series species means physics mathematics politics economics scissors clothes glasses trousers savings surroundings headquarters goods remains thanks people data media business analysis class status focus this his its thus'.split(' '));
  const plural = new Map(Object.entries({children:'child',men:'man',women:'woman',mice:'mouse',feet:'foot',teeth:'tooth',geese:'goose',indices:'index',analyses:'analysis',criteria:'criterion',phenomena:'phenomenon'}));
  const phraseVerbs = {
    down: 'break bring calm call close cut get go hand keep let live look pass play pull put run slow take turn write',
    up: 'add back blow bring build call catch cheer clean come cut do dress end fill find get give grow hang keep look make pick put set show shut speak stand take think throw turn wake work',
    off: 'break call carry cut drop get give go head lay let live make pay put set show sleep take tell wear',
    out: 'back break bring call carry check come cut eat find figure fill get give go hand help leave look make pass point put read run sell set sort take try turn wear work',
    on: 'carry come count get go hold keep move put take turn',
    away: 'give go put run take throw', back: 'call come cut give get go hold pay put take turn',
    over: 'come get go look put run take think turn', through: 'break get go look pull put read run see talk',
    after: 'ask call go look take', into: 'break bump come get go look run turn',
    around: 'bring come look turn', for: 'account care go look pay stand wait',
    in: 'break bring call check come fill get hand let log move plug put run sign take turn',
    forward: 'look', across: 'come get run', to: 'adapt add belong lead listen look refer stick turn',
    with: 'agree come deal go put', together: 'bring come get go hold put work'
  };
  const phraseBases = new Map(Object.entries(phraseVerbs).map(([particle, verbs]) =>
    [particle, new Set(verbs.split(' '))]));

  function candidate(word, allowed, isVerb) {
    if (isVerb && Object.hasOwn(irregular,word)) {
      const base = irregular[word];
      if (allowed === verb || allowed.has(base)) return base;
    }
    if (!isVerb && plural.has(word)) return plural.get(word);
    const candidates = [];
    if (/[^aeiou]ies$/.test(word)) candidates.push(word.slice(0,-3)+'y');
    if (/(?:ch|sh|x|z|ss|o|us)es$/.test(word)) candidates.push(word.slice(0,-2));
    if (/[^s]s$/.test(word)) candidates.push(word.slice(0,-1));
    if (isVerb && /ied$/.test(word)) candidates.push(word.slice(0,-3)+'y');
    if (isVerb && /(?:ed|ing)$/.test(word)) {
      const stem = word.replace(/(?:ed|ing)$/,'');
      if (/([bcdfghjklmnpqrstvwxyz])\1$/.test(stem)) candidates.push(stem.slice(0,-1));
      if (stem.endsWith('y') && word.endsWith('ing')) candidates.push(stem.slice(0,-1)+'ie');
      candidates.push(stem+'e',stem);
    }
    return candidates.find(x => allowed.has(x));
  }
  const matchCase = (lemma,text) => {
    if (!lemma) return text;
    return /^[A-Z]/.test(text) && !/^[A-Z]{2,}/.test(text)
      ? lemma[0].toUpperCase()+lemma.slice(1) : lemma;
  };

  return function normalizeVocabLemma(value, context = '', enabled = true) {
    const text = String(value ?? '').trim();
    if (!enabled || !/^[A-Za-z]+(?:\s+[A-Za-z]+)*$/.test(text)) return text;
    const [word,...tail] = text.toLowerCase().split(/\s+/);
    if (tail.length) {
      const particle = tail[0];
      if (tail.length > 1 && !(tail.length === 2 && /^(?:down on|up with|out of|up to|back on|on to|away with|in for|forward to)$/.test(tail.join(' ')))) return text;
      const allowed = phraseBases.get(particle);
      const base = allowed && candidate(word,allowed,true);
      return base ? [matchCase(base,text),...tail].join(' ') : text;
    }
    if (unchanged.has(word) || /^[A-Z]{2,}/.test(text) || (word.length < 3 && !['am','is'].includes(word))) return text;
    const source = String(context || '').toLowerCase();
    const at = source.search(new RegExp('\\b'+word+'\\b'));
    const before = at < 0 ? '' : source.slice(Math.max(0,at-80),at);
    const after = at < 0 ? '' : source.slice(at+word.length).trimStart();
    const subject = /\b(?:i|you|we|they|he|she|it|who|everyone|somebody|someone)(?:\s+(?:really|often|usually|never|still|also|just|always|already|recently))*\s+$/.test(before);
    const perfect = /\b(?:have|has|had)(?:\s+(?:just|already|never|recently|been))*\s+$/.test(before);
    const progressive = /\b(?:am|is|are|was|were|been|be)\s+$/.test(before);
    const determiner = /\b(?:the|a|an|my|his|her|our|their|your|its|some|these|those|many|two|three)\s+$/.test(before);
    const particle = phraseBases.get(after.split(/\W/)[0]);
    if (particle && !determiner) {
      const base = candidate(word,particle,true);
      if (base) return matchCase(base,text);
    }
    if (word === 'interesting' || (adjective.has(word) && !perfect && !subject)) return text;
    if (participle.has(word) && (determiner || progressive) && !/^by\b/.test(after)) return text;
    if (word.endsWith('ing') && !progressive && !perfect) return text;
    const base = candidate(word,verb,true);
    const singular = candidate(word,noun,false);
    if (subject || perfect || progressive) return matchCase(base || singular,text);
    if (determiner) return singular && !['cuts','leaves','lives'].includes(word) ? matchCase(singular,text) : text;
    if (['saw','left','found','rose','lay','fell','bound','bore','leaves','wound','read','present','better'].includes(word)) return text;
    if (base && singular && base !== singular) return text;
    return matchCase(base || singular,text);
  };
}
