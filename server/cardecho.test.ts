// Codex's echoes of a card (cardecho.ts): an agent message that only repeats the question or the done summary is
// left out; a message with new content after a card still shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardTexts, echoesCard } from './cardecho.ts';

test('the question of the card asked in the same turn, said again, is an echo', () => {
  const cards = cardTexts({ question: 'What would you like Taskdesk to help you with first?' }, null);
  assert.equal(echoesCard('What would you like Taskdesk to help you with first?', cards), true);
  assert.equal(echoesCard('  **What would you like Taskdesk to help you with first?**\n', cards), true);
  assert.equal(echoesCard('What would you like Taskdesk to help you with first? Pick one on the card.', cards), true);
});

test('the question with its context counts too', () => {
  const cards = cardTexts({ question: 'Which repo?', context: 'I found two clones under ~/Source.' }, null);
  assert.equal(echoesCard('Which repo?\n\nI found two clones under ~/Source.', cards), true);
  assert.equal(echoesCard('I found two clones under ~/Source.', cards), true);
});

test('the done summary in slightly other words is an echo', () => {
  const cards = cardTexts(null, { summary: 'Wrote the coffee poem to poem.txt and verified that it contains exactly two lines. Nothing else changed.' });
  assert.equal(echoesCard('Wrote the coffee poem to poem.txt and verified it has exactly two lines.', cards), true);
  assert.equal(echoesCard('Wrote the coffee poem to poem.txt and verified that it contains exactly two lines. Nothing else changed.', cards), true);
});

test('new content after a card still shows', () => {
  const cards = cardTexts({ question: 'Shall I book the Lisbon trip?' }, { summary: 'Planned the Lisbon trip: flights, hotel and a day plan.' });
  const itinerary = [
    'Here is the full itinerary:',
    '',
    '| Day | Morning | Afternoon | Evening |',
    '| --- | --- | --- | --- |',
    '| Fri | Flight LH1172 lands 10:05 | Check in at Hotel Lumiares | Dinner in Bairro Alto |',
    '| Sat | Tram 28 to Alfama | Castelo de São Jorge | Fado at Clube de Fado |',
    '| Sun | Belém, Pastéis de Belém | MAAT | Flight back 19:40 |',
  ].join('\n');
  assert.equal(echoesCard(itinerary, cards), false);
  assert.equal(echoesCard('The hotel only has rooms from Saturday, so I moved the first night to Hotel Avenida.', cards), false);
  assert.equal(echoesCard('Shall I book the Lisbon trip? Before that: the Friday flight is sold out, the next one is Saturday 07:10 and costs 80 € more, and the hotel needs a card on file.', cards), false);
  assert.equal(echoesCard('', cards), false);
  assert.equal(echoesCard('Anything', []), false);
});
