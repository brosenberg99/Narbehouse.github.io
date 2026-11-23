/* Benny's Sumo Stars: the opponents.
   Data plus the two decisions an opponent makes each exchange: what they intend to do, and what they show.
   Ring names are made up. Each wrestler has a habit the player can learn, which is what makes reading them a skill. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rng.js'));
  else (root.SUMO = root.SUMO || {}).opponents = factory(root.SUMO.rng);
})(typeof self !== 'undefined' ? self : this, function (rng) {
  'use strict';

  const MOVES = ['push', 'throw', 'side'];

  // power: 1.0 is the player's starting strength. habits: how often they reach for each move.
  const CAST = [
    { id: 'mochi',   name: 'Mochi Mountain', power: 0.90, habits: { push: 6, throw: 2, side: 2 }, trait: 'Loves to push.' },
    { id: 'crane',   name: 'Windy Crane',    power: 0.95, habits: { push: 2.5, throw: 2.5, side: 5 }, trait: 'Quick on the side-step.' },
    { id: 'drum',    name: 'Thunder Drum',   power: 1.00, habits: { push: 4.5, throw: 4, side: 1.5 }, trait: 'Pushes, then throws.' },
    { id: 'kettle',  name: 'Iron Kettle',    power: 1.10, habits: { push: 3, throw: 5.5, side: 1.5 }, trait: 'Goes for the belt.' },
    { id: 'tsunami', name: 'Grand Tsunami',  power: 1.20, habits: { push: 3.5, throw: 3.5, side: 3 }, trait: 'The champion. Hard to read.' },
  ];

  function byId(id) {
    return CAST.find(o => o.id === id) || null;
  }

  // What the opponent means to do this exchange. Habits, bent a little by where the bout stands.
  // pos > 0 is good for the player; `bal.you` is the player's Balance.
  function intent(opp, state, holder) {
    const w = { push: opp.habits.push, throw: opp.habits.throw, side: opp.habits.side };
    if (state.pos >= 3) w.side *= 1.6;          // backed up to their own edge: slip away
    if (state.pos <= -3) w.push *= 1.6;         // the player is at the edge: finish it
    if (state.bal.you === 1) w.throw *= 1.5;    // the player is wobbling: tip them over
    return rng.weighted(holder, w);
  }

  // What the opponent shows. Usually the truth; sometimes a feint that looks like another move.
  function shown(intended, honesty, holder) {
    if (rng.roll(holder) < honesty) return intended;
    return rng.pick(holder, MOVES.filter(m => m !== intended));
  }

  return { MOVES, CAST, byId, intent, shown };
});
